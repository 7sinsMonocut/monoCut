// Drawn characters: added from a card, redesigned, moved, brought into 3D, saved, opened and exported.
import { join } from 'node:path'
import { ffmpeg, run, assert } from './helper.mjs'

await run(async (t, page, dir) => {
  const see = async () => {
    await page.waitForTimeout(250)
    return page.locator('#monitor').evaluate((c) => {
      const s = document.createElement('canvas'); s.width = 160; s.height = 90
      const x = s.getContext('2d', { willReadFrequently: true }); x.drawImage(c, 0, 0, 160, 90)
      return [...x.getImageData(0, 0, 160, 90).data]
    })
  }
  const count = (p, is) => { let n = 0; for (let i = 0; i < p.length; i += 4) if (is(p[i], p[i + 1], p[i + 2])) n++; return n }
  const apart = (a, b) => a.reduce((n, v, i) => n + Math.abs(v - b[i]), 0) / a.length
  const green = (r, g, b) => g > 150 && r < 90 && b < 90
  const box = page.locator('#inspector')
  const open = (name) => box.locator('details', { has: page.locator('summary', { hasText: name }) }).first().evaluate((d) => (d.open = true))
  await page.locator('.shelf-tabs').getByText('Avatar', { exact: true }).click()
  await page.locator('#shelf .card', { hasText: 'Mika' }).click()
  await page.locator('.mt-bar', { hasText: 'Mika' }).waitFor()
  await open('Avatar'); await open('Design'); await open('Head and body')

  // Every part of every list can be drawn, and changes the picture.
  const tint = box.locator('.prop.tint', { hasText: 'Hair' }).first().locator('input')
  await tint.fill('#00d000')
  const first = await see(), hair = count(first, green)
  assert.ok(hair > 400, 'green hair: ' + hair)
  for (const part of ['Fringe', 'Hair', 'Eyes', 'Mouth', 'Top', 'Bottom', 'On the head', 'On the face']) {
    const menu = box.getByLabel(part, { exact: true }).and(page.locator('select')), was = await menu.inputValue()
    for (const v of await menu.locator('option').evaluateAll((o) => o.map((x) => x.value))) await menu.selectOption(v)
    await menu.selectOption(was)
  }
  assert.ok(apart(await see(), first) < 0.6, 'back to the first design')
  await box.getByLabel('Hair', { exact: true }).and(page.locator('select')).selectOption('short')
  assert.ok(count(await see(), green) < hair * 0.8, 'shorter hair')
  await page.keyboard.press('Control+z')
  assert.ok(apart(await see(), first) < 0.6, 'one undo step')

  // The own design is kept for other projects and comes in as a new avatar.
  await page.locator('#inspector').getByRole('button', { name: /preset/i }).first().click()
  await page.getByLabel('Preset name').fill('Greeny')
  await t.click('Save')
  await page.locator('.mt-ruler, .timeline').first().click({ position: { x: 5, y: 5 } }).catch(() => {})
  await page.keyboard.press('Escape')
  await page.locator('#shelf .card', { hasText: 'Greeny' }).click()
  await page.locator('.mt-bar', { hasText: 'Greeny' }).waitFor()
  await page.keyboard.press('Control+z')
  await page.locator('.mt-bar', { hasText: 'Mika' }).click()
  await open('Avatar')

  // The same gestures as other avatars. An arm in the air covers the empty place beside the head.
  await t.seek(0)
  await box.getByLabel('Gesture here').selectOption('cheer')
  await t.seek(700)
  const up = await see(), beside = (p) => { let n = 0; for (let y = 5; y < 40; y++) for (const x of [...Array(20).keys()].map((i) => 34 + i)) n += p[(y * 160 + x) * 4] > 60; return n }
  assert.ok(beside(up) > beside(first) + 30, `arm up: ${beside(first)} ${beside(up)}`)

  // Standing in space it looks the same as before.
  await open('3D')
  await page.getByLabel('Stand in 3D').check()
  assert.ok(apart(await see(), up) < 5, 'the same in 3D')
  await page.keyboard.press('Control+z')
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })

  const check = async (file) => {
    const raw = [...ffmpeg('-i', file, '-ss', '0.7', '-frames:v', '1', '-vf', 'scale=160:90', '-pix_fmt', 'rgba', '-f', 'rawvideo', '-')]
    assert.ok(apart(raw, up) < 6, 'exported picture: ' + apart(raw, up))
  }
  await check(await t.export('mp4'))
  await page.keyboard.press('Control+s')
  const wait = page.waitForEvent('download')
  await page.getByText('Download project').click()
  const saved = join(dir, 'doll.monocut')
  await (await wait).saveAs(saved)
  await page.reload()
  await page.locator('input[type=file][accept^=".monocut"]').first().setInputFiles(saved)
  await page.locator('.mt-bar', { hasText: 'Mika' }).waitFor()
  await t.seek(700)
  assert.ok(apart(await see(), up) < 0.6, 'after opening again')
  console.log('Card, every part, colors, undo, gesture, 3D, export and reopening')
})
