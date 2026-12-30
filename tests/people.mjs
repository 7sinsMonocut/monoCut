// Realistic people: the shapes are downloaded once after a question, then a person is added, moved, dressed, saved, reopened and exported.
import { readFile } from 'node:fs/promises'
import { ffmpeg, run, assert } from './helper.mjs'
import { join } from 'node:path'

await run(async (t, page, dir) => {
  const asked = []
  await page.route(/^https?:/, async (r) => {
    asked.push(r.request().url())
    await r.fulfill({ body: await readFile('docs/people-1.bin'), headers: { 'access-control-allow-origin': '*' } })
  })
  const pixels = () => page.locator('#monitor').evaluate((c) => {
    const s = document.createElement('canvas'); s.width = 320; s.height = 180
    const x = s.getContext('2d', { willReadFrequently: true }); x.drawImage(c, 0, 0, 320, 180)
    return [...x.getImageData(0, 0, 320, 180).data]
  })
  /** How much of a part of the picture looks like something, and where its middle is. */
  const find = (data, like, [x0, y0, x1, y1] = [0, 0, 1, 1]) => {
    let n = 0, x = 0, y = 0
    for (let py = Math.floor(y0 * 180); py < y1 * 180; py++)
      for (let px = Math.floor(x0 * 320); px < x1 * 320; px++) {
        const i = (py * 320 + px) * 4
        if (like(data[i], data[i + 1], data[i + 2])) n++, (x += px), (y += py)
      }
    return { n: n / (320 * 180), x: x / n / 320, y: y / n / 180 }
  }
  const skin = (r, g, b) => r > 105 && r > g * 1.18 && g > b * 1.02 && r - b > 38, red = (r, g, b) => r > 70 && r > g * 1.7 && r > b * 1.6, blue = (r, g, b) => b > 60 && b > r * 1.5
  const see = async (like, part) => { await page.waitForTimeout(300); return find(await pixels(), like, part) }
  const open = (name) => page.locator('#inspector details', { has: page.locator('summary', { hasText: name }) }).first().evaluate((d) => (d.open = true))
  await page.locator('.shelf-tabs').getByText('Avatar', { exact: true }).click()

  // Nothing is fetched before the answer, and a no adds nothing.
  await page.locator('#shelf .card', { hasText: 'Maya' }).click()
  await page.getByRole('button', { name: 'Download', exact: true }).waitFor()
  assert.equal(asked.length, 0)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(300)
  assert.equal(await page.locator('.mt-bar').count(), 0)
  assert.equal(await page.getByText('need an extra part').count(), 0, 'a no is not an error')
  await page.locator('#shelf .card', { hasText: 'Maya' }).click()
  await t.click('Download')
  await page.locator('.mt-bar').first().waitFor()
  assert.deepEqual(asked, ['https://7sinsmonocut.github.io/monoCut/people-1.bin'])
  // The second one needs no download.
  await page.keyboard.press('Control+z')
  await page.locator('#shelf .card', { hasText: 'Maya' }).click()
  await page.locator('.mt-bar').first().waitFor()
  assert.equal(asked.length, 1)

  const face = await see(skin, [0.3, 0, 0.7, 0.6]), top = await see(red, [0.2, 0.5, 0.8, 1])
  assert.ok(face.n > 0.015 && Math.abs(face.x - 0.5) < 0.04, `a face in the middle: ${JSON.stringify(face)}`)
  assert.ok(top.n > 0.05, `a red sweater: ${JSON.stringify(top)}`)

  // Dressed in another color, with other hair.
  await open('Design')
  await page.locator('#inspector').getByLabel('Sweater', { exact: true }).first().evaluate((e) => { e.value = '#1c3f9a'; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })) })
  const long = await see(blue)
  assert.ok(long.n > 0.05, 'a blue sweater')
  await page.locator('#inspector').getByLabel('Hair', { exact: true }).first().selectOption('buzz')
  // Long hair lies over the shoulders.
  const buzz = await see(blue)
  assert.ok(buzz.n > long.n * 1.05, `shorter hair: ${long.n} ${buzz.n}`)

  // The same gestures as every avatar.
  await t.click('Whole body')
  const calm = await see(blue, [0.3, 0, 0.7, 0.14])
  await open('Avatar')
  await t.seek(0)
  await page.locator('#inspector').getByLabel('Gesture here').selectOption({ label: 'Cheer' })
  await t.seek(700)
  const cheer = await see(blue, [0.3, 0, 0.7, 0.14])
  assert.ok(calm.n < 0.0005 && cheer.n > 0.004, `arms up: ${calm.n} ${cheer.n}`)

  // Saved, opened and exported it is the same person.
  const before = await pixels(), like = (a, b) => a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / a.length
  await page.keyboard.press('Control+s')
  const kept = page.waitForEvent('download'), file = join(dir, 'people.monocut')
  await page.getByText('Download project').click()
  await (await kept).saveAs(file)
  await page.reload()
  await page.locator('input[type=file][accept^=".monocut"]').first().setInputFiles(file)
  await page.locator('.mt-bar').first().waitFor()
  assert.equal(asked.length, 1, 'kept in this browser')
  await t.seek(700)
  await page.waitForTimeout(800)
  assert.ok(like(before, await pixels()) < 2.5, 'the same after opening: ' + like(before, await pixels()))
  const film = await t.export('mp4')
  const png = join(dir, 'f.raw')
  ffmpeg('-ss', '0.7', '-i', film, '-frames:v', '1', '-vf', 'scale=320:180,format=rgba', '-f', 'rawvideo', png)
  assert.ok(like(before, [...await readFile(png)]) < 6, 'the same in the film: ' + like(before, [...await readFile(png)]))
}, { network: true })
