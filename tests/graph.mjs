// The motion graph: keys and handles moved with the mouse, ready-made ways, the speed view, undo, reopening and export.
import { join } from 'node:path'
import { ffmpeg, run, assert } from './helper.mjs'
await run(async (t, page, dir) => {
  await t.add([t.video('blue', '0x2040a0', { d: 4 })], 1)
  await page.locator('.clip').first().click()
  await t.seek(0)
  const plane = page.locator('.graph-plane'), key = (n) => page.locator(`.graph-plane .knot[data-key="${n}"]`).first(), grip = (is, of) => page.locator(`.graph-plane .grip[data-grip=${is}][data-of="${of}"]`)
  const value = async () => Number(await page.getByLabel('Position X value', { exact: true }).inputValue())
  const set = async (v) => (await page.getByLabel('Position X value', { exact: true }).fill(String(v)), await page.getByLabel('Position X value', { exact: true }).press('Enter'))
  const middle = async (node) => { const b = await node.boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2] }
  const drag = async (node, dx, dy, hold) => {
    const [x, y] = await middle(node)
    if (hold) await page.keyboard.down(hold)
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 3 })
    await page.mouse.move(x + dx, y + dy, { steps: 3 })
    await page.mouse.up()
    if (hold) await page.keyboard.up(hold)
  }
  const time = async (n) => (await page.waitForTimeout(450), await key(n).click({ force: true }), Number(await page.getByLabel('Key time', { exact: true }).inputValue()))
  const at = async (ms) => (await t.seek(ms), await page.waitForTimeout(120), await value())

  // Nothing moves yet: the graph says how to begin, and can begin by itself.
  await page.keyboard.press('g')
  await page.locator('.graph-empty').waitFor()
  await page.getByLabel('Animate a setting', { exact: true }).focus()
  await page.getByLabel('Animate a setting', { exact: true }).selectOption('x')
  await key(0).waitFor()
  await t.seek(1000)
  await set(150)
  await key(1).waitFor()
  assert.equal(await at(500), 100, 'smooth is in the middle after half of the time')

  // A ready-made way.
  await key(0).click({ force: true })
  await page.getByRole('button', { name: 'Fast start', exact: true }).click()
  assert.ok((await at(500)) > 140, 'fast at first: ' + (await value()))
  assert.equal(await page.getByLabel('Motion between keyframes', { exact: true }).inputValue(), 'own')
  await page.getByRole('button', { name: 'Very strong', exact: true }).click()
  assert.ok((await at(300)) < 56, 'waits: ' + (await value()))
  assert.equal(await page.getByRole('button', { name: 'Very strong', exact: true }).getAttribute('aria-pressed'), 'true')

  // The handle of the first key, dragged up: the curve swings past the second key.
  await page.getByRole('button', { name: 'Smooth', exact: true }).click()
  await key(0).click({ force: true })
  await drag(grip('out', 0), 0, -150)
  const bent = await at(400)
  assert.ok(bent > 100, 'the curve is higher now: ' + bent)
  await page.keyboard.press('Control+z')
  assert.ok((await at(400)) < 90, 'one step takes the whole drag back')
  await page.keyboard.press('Control+Shift+z')
  assert.equal(await at(400), bent)

  // The second key later and lower, only one way at a time with Shift.
  const was = await time(1)
  assert.equal(was, 1)
  await drag(key(1), 200, 6, 'Shift')
  const later = await time(1)
  assert.ok(later > 1.3, 'moved to ' + later)
  assert.equal(await at(3500), 150, 'the value stayed')
  await page.getByLabel('Key time', { exact: true }).fill('2')
  await page.getByLabel('Key time', { exact: true }).press('Enter')
  await page.getByLabel('Key value', { exact: true }).fill('80')
  await page.getByLabel('Key value', { exact: true }).press('Enter')
  assert.equal(await at(2500), 80)
  // A key cannot pass its neighbor.
  await drag(key(1), -1500, 0)
  assert.equal(await time(1), 0.01)
  await page.keyboard.press('Control+z')
  await page.waitForTimeout(600)
  await key(1).dblclick({ force: true })
  await key(1).waitFor({ state: 'detached' })
  await page.keyboard.press('Control+z')
  await key(1).waitFor()

  // A new key on the curve by a double-click changes nothing, and Delete removes the key and not the clip.
  await page.getByRole('button', { name: 'Strong', exact: true }).click()
  const before = [await at(700), await at(1000), await at(1500)]
  const [x0, y0] = await middle(key(0)), [x1] = await middle(key(1))
  await page.mouse.dblclick(x0 + (x1 - x0) * 0.45, y0)
  await key(2).waitFor()
  const after = [await at(700), await at(1000), await at(1500)]
  assert.ok(before.every((v, i) => Math.abs(v - after[i]) < 0.6), `${before} became ${after}`)
  await key(1).click({ force: true })
  await page.keyboard.press('Delete')
  await key(2).waitFor({ state: 'detached' })
  assert.equal(await page.locator('.clip').count(), 1)

  // The speed view: raising the speed at the start moves the picture sooner.
  const calm = await at(300)
  await page.getByRole('button', { name: 'Speed', exact: true }).click()
  await key(0).click({ force: true })
  await drag(grip('out', 0), 0, -60)
  assert.ok((await at(300)) > calm + 0.5, `faster: ${calm} became ${await value()}`)
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })
  await page.getByRole('button', { name: 'Value', exact: true }).click()

  // The ruler moves the playhead, the wheel zooms.
  const box = await plane.boundingBox()
  await page.mouse.click(box.x + box.width * 0.6, box.y + 8)
  await page.waitForTimeout(150)
  assert.ok(Number(await page.locator('.scrub').inputValue()) > 1800)
  await page.mouse.move(x0, box.y + 100)
  const near = (await middle(key(1)))[0] - (await middle(key(0)))[0]
  await page.mouse.wheel(0, -200)
  await page.waitForTimeout(100)
  assert.ok((await middle(key(1)))[0] - (await middle(key(0)))[0] > near * 1.2, 'zoomed in')
  await page.getByRole('button', { name: 'Show all', exact: true }).click()

  // Everything is the same after saving and opening, and in the finished file.
  await t.seek(0)
  const want = [await at(400), await at(900), await at(1600)]
  await page.waitForTimeout(2500)
  await page.reload()
  await page.locator('.recent-open').first().click()
  await page.locator('.clip').first().click()
  assert.deepEqual([await at(400), await at(900), await at(1600)], want)
  const file = await t.export('mp4')
  for (const [i, ms] of [400, 900, 1600].entries()) {
    const row = ffmpeg('-ss', String(ms / 1000), '-i', file, '-frames:v', '1', '-vf', 'crop=iw:2:0:ih/2,scale=1000:1', '-pix_fmt', 'gray', '-f', 'rawvideo', '-')
    const edge = row.findIndex((v) => v > 30) / 10
    assert.ok(Math.abs(edge - (want[i] - 50)) < 2.5, `at ${ms} the picture begins at ${edge} % instead of ${want[i] - 50} %`)
  }
  console.log('Motion graph: keys, handles, ways, speed, undo, reopening, export')
})
