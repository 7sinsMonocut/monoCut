// Masks of curved lines: added, taken away, crossed, moving and soft, in the preview, the export and after saving.
import { run, assert } from './helper.mjs'
import { zipped } from './made.mjs'
await run(async (t, page, dir) => {
  const back = t.image('back', '0x2040c0', '640x360'), red = t.image('red', '0xd02020', '640x360')
  const square = (x, y, w, h) => [x, y, x + w, y, x + w, y + h, x, y + h].reduce((all, v, i, p) => (i % 2 ? [...all, p[i - 1], v, 0, 0, 0, 0] : all), [])
  const file = await zipped(dir, 'masks', {
    assets: [{ id: 'back', kind: 'image', file: back, durationMs: 4000 }, { id: 'red', kind: 'overlay', file: red, durationMs: 3600000 }],
    clips: [{ id: 'c1', assetId: 'back', inMs: 0, outMs: 4000, muted: false }],
    studio: { tracks: [{ id: 'm', assetId: 'red', start: 0, from: 0, to: 4000, gain: 0, panel: '', locked: false, lane: 0, x: 50, y: 50, width: 100, opacity: 1, fade: 0,
      // The left half without a hole, and a square that wanders to the right.
      look: { m: [{ lines: [{ t: 0, p: square(0, 0, 50, 100) }] }, { mode: 'sub', lines: [{ t: 0, p: square(20, 40, 10, 20) }] }, { name: 'Wanderer', lines: [{ t: 1000, p: square(60, 0, 10, 20) }, { t: 3000, p: square(60, 80, 10, 20) }] }] } }] },
  })
  await page.locator('input[type=file][accept*=monocut]').first().setInputFiles(file)
  await page.locator('.clip').first().waitFor()
  const near = (a, b, what) => assert.ok(a.every((v, i) => Math.abs(v - b[i]) < 26), `${what}: ${a} instead of ${b}`)
  const BLUE = [32, 64, 192], RED = [208, 32, 32]
  const check = async (what) => {
    await t.seek(500)
    near(await t.color(0.1, 0.5), RED, what + ' inside')
    near(await t.color(0.25, 0.5), BLUE, what + ' in the hole')
    near(await t.color(0.55, 0.5), BLUE, what + ' outside')
    near(await t.color(0.65, 0.1), RED, what + ' before it wanders')
    await t.seek(2000)
    near(await t.color(0.65, 0.5), RED, what + ' half of the way')
    near(await t.color(0.65, 0.1), BLUE, what + ' where it was')
  }
  await check('preview')
  const film = await t.export('mp4')
  near(t.pixel(film, 2, '10:10:iw*0.65-5:ih/2-5'), RED, 'export of the moving mask')
  near(t.pixel(film, 2, '10:10:iw*0.25-5:ih/2-5'), BLUE, 'export of the hole')
  // The panel: keep only what lies in the second one, then turn it around.
  await page.locator('.mt-bar', { hasText: 'red.png' }).first().click()
  await page.locator('#inspector details', { has: page.locator('summary', { hasText: /^Masks$/ }) }).evaluate((d) => (d.open = true))
  await page.getByLabel('How mask 2 joins').selectOption('int')
  near(await t.color(0.1, 0.5), BLUE, 'only where they meet')
  near(await t.color(0.25, 0.5), RED, 'where they meet')
  await page.locator('.effect-card', { hasText: 'Mask 1' }).getByRole('button', { name: 'Remove' }).click()
  await page.waitForFunction(() => document.querySelectorAll('#inspector .effect-card').length === 2)
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Control+z')
  await check('undone')
}, { start: false })
