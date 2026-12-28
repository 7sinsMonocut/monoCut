// Matching a clip to a still, comparing them side by side, camera profiles, and how long a full grade takes.
import { join } from 'node:path'
import { ffmpeg, run, assert } from './helper.mjs'
await run(async (t, page, dir) => {
  // The same picture twice: once as it should be, once too blue and flat.
  const good = join(dir, 'good.png'), bad = join(dir, 'bad.png')
  ffmpeg('-f', 'lavfi', '-i', 'mandelbrot=s=640x360:maxiter=80', '-vf', "format=rgb24,curves=all='0/0.04 1/0.96'", '-frames:v', '1', good)
  ffmpeg('-i', good, '-vf', 'format=rgb24,colorchannelmixer=rr=0.6:gg=0.7:bb=0.8,lutrgb=r=val+20:g=val+28:b=val+46', bad)
  await t.add([good, bad], 2)
  await page.locator('.clip').first().click()
  await t.seek(300)
  await page.keyboard.press('Alt+2')
  await page.locator('#grade .node').waitFor()
  const picture = () => page.waitForTimeout(300).then(() => page.locator('#monitor').evaluate((c) => {
    const s = document.createElement('canvas')
    s.width = 64
    s.height = 36
    const x = s.getContext('2d')
    x.drawImage(c, 0, 0, 64, 36)
    return [...x.getImageData(0, 0, 64, 36).data]
  }))
  const apart = (a, b) => a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0) / (a.length * 0.75)
  const want = await picture()
  await t.click('Grab a still')
  await page.locator('.grade-stills figure').waitFor()
  await t.seek(5500)
  await page.locator('.clip').nth(1).click()
  const before = apart(await picture(), want)
  await page.locator('.grade-stills').getByRole('button', { name: 'Match', exact: true }).click()
  await page.locator('.toast', { hasText: 'Matched' }).waitFor()
  const after = apart(await picture(), want)
  assert.ok(after < before * 0.35, `closer to the still: ${before.toFixed(1)} to ${after.toFixed(1)}`)

  // The still lies over the left part of the preview; its border can be dragged.
  await page.locator('.grade-stills').getByRole('button', { name: 'Compare', exact: true }).click()
  const wipe = page.locator('#stage .wipe')
  await wipe.waitFor()
  const w = await wipe.boundingBox(), edge = await wipe.locator('i').boundingBox()
  await page.mouse.move(edge.x + edge.width / 2, edge.y + edge.height / 2)
  await page.mouse.down()
  await page.mouse.move(w.x + w.width * 0.25, w.y + w.height / 2, { steps: 3 })
  await page.mouse.up()
  const moved = await wipe.locator('i').boundingBox()
  assert.ok(Math.abs(moved.x + moved.width / 2 - (w.x + w.width * 0.25)) < 6, 'the border follows the pointer')
  await page.locator('.grade-stills').getByRole('button', { name: 'Hide', exact: true }).click()
  assert.equal(await wipe.count(), 0)

  // 18 % gray as each camera stores it becomes the usual middle gray.
  const stored = { slog3: 420 / 1023, logc3: 0.391, vlog: 0.423 }
  const files = Object.entries(stored).map(([id, v]) => t.image(id, '0x' + Math.round(v * 255).toString(16).padStart(2, '0').repeat(3)))
  await t.add(files, 5)
  const levels = []
  for (const [i, id] of Object.keys(stored).entries()) {
    await t.seek(10500 + i * 5000)
    await page.locator('.clip').nth(2 + i).click()
    await page.getByLabel('Camera').selectOption(id)
    const c = await t.color()
    assert.ok(Math.max(...c) - Math.min(...c) < 4, `${id} stays gray: ${c}`)
    levels.push(c[1])
  }
  assert.ok(levels.every((v) => v > 95 && v < 135), 'middle gray: ' + levels)
  assert.ok(Math.max(...levels) - Math.min(...levels) < 8, 'the cameras agree: ' + levels)
  console.log(`Matching (${before.toFixed(1)} to ${after.toFixed(1)} levels apart), comparing and camera profiles (${levels})`)
})
