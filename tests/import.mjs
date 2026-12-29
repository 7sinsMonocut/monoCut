// A project of Premiere Pro: choosing it and its media, what comes over, how it looks and sounds, and saving it as our own.
import { run, assert } from './helper.mjs'
import { premiere } from './made.mjs'
import { join } from 'node:path'
import { writeFileSync } from 'node:fs'
await run(async (t, page, dir) => {
  const red = t.video('red', '0xd02020', { d: 4, r: 25 }), blue = t.video('blue', '0x2040d0', { d: 4, r: 25, tone: 0 }), green = t.image('green', '0x20c040', '160x90'), white = t.image('white', '0xf0f0f0', '640x360')
  const media = { red: { name: 'red.mp4', w: 320, h: 180, length: 4000, sound: true }, blue: { name: 'blue.mp4', w: 320, h: 180, length: 4000 }, green: { name: 'green.png', w: 160, h: 90 }, white: { name: 'white.png', w: 640, h: 360 }, lost: { name: 'lost.mov', w: 640, h: 360, length: 9000 } }
  const file = join(dir, 'trip.prproj'), dissolve = { match: 'AE.AE_Impact_Dissolve', name: 'Cross Dissolve', length: 1000, before: 0.5 }
  writeFileSync(file, premiere([
    {
      name: 'Main', w: 640, h: 360, fps: 25,
      video: [
        // Pictures of half the size are shown at 200 percent. The second begins a second into its file.
        [{ media: 'red', start: 0, end: 2000, motion: { 2: 200 } }, { media: 'blue', start: 2000, end: 4000, from: 1000, motion: { 2: 200 }, head: dissolve }, { media: 'lost', start: 4000, end: 5000 }],
        // A small picture that crosses the upper half, turned into its opposite color.
        [{ media: 'green', start: 1000, end: 3000, motion: { 1: [[0, [0.25, 0.25]], [2000, [0.75, 0.25]]] }, effects: [{ match: 'ADBE Invert', name: 'Invert', p: { 1: 1, 2: 0 } }] }],
        [{ line: 'Inside', start: 5000, end: 6000, motion: { 2: 50, 1: [0.75, 0.75] }, effects: [{ match: 'ADBE Unheard Of', name: 'Unheard Of' }] }],
      ],
      audio: [[{ media: 'red', start: 0, end: 2000 }], [{ media: 'red', start: 4500, end: 5500, from: 500 }]],
    },
    { name: 'Inside', w: 640, h: 360, fps: 25, video: [[{ media: 'white', start: 0, end: 3000 }]] },
  ], media))
  await page.locator('input[type=file][accept*=prproj]').first().setInputFiles(file)
  const dialog = page.getByRole('dialog')
  await dialog.locator('.need li').first().waitFor()
  assert.equal(await dialog.locator('.need .gone').count(), 5)
  assert.deepEqual(await dialog.locator('select option').allTextContents(), ['Main', 'Inside'])
  await dialog.locator('input.files').setInputFiles([red, blue, green, white])
  await dialog.getByRole('button', { name: 'Open without 1 file' }).click()
  // What happened is told as it is.
  const list = page.getByRole('dialog', { name: 'What came over' })
  await list.waitFor()
  const told = async (how) => (await list.locator(`.came.${how} li`).allTextContents()).join('\n')
  assert.match(await told('left'), /Unheard Of/)
  assert.match(await told('left'), /lost\.mov/)
  assert.match(await told('same'), /Invert/)
  assert.match(await told('same'), /Cross Dissolve/)
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT.replace('.png', '-list.png') })
  await list.getByRole('button', { name: 'Start editing' }).click()
  await page.locator('.clip').first().waitFor()
  const near = (a, b, what, by = 30) => assert.ok(a.every((v, i) => Math.abs(v - b[i]) < by), `${what}: ${a} instead of ${b}`)
  const RED = [208, 32, 32], BLUE = [32, 64, 208], PINK = [223, 63, 191], WHITE = [240, 240, 240], CARD = [38, 38, 43]
  const looks = async (what) => {
    await t.seek(300)
    near(await t.color(0.05, 0.05), RED, what + ', first clip in the corner')
    near(await t.color(0.25, 0.25), RED, what + ', before the small picture')
    await t.seek(1100)
    near(await t.color(0.27, 0.25), PINK, what + ', small picture at the start of its way')
    await t.seek(2000)
    near(await t.color(0.05, 0.9), [120, 48, 120], what + ', half way through the dissolve', 45)
    near(await t.color(0.5, 0.25), PINK, what + ', small picture in the middle')
    near(await t.color(0.25, 0.25), [120, 48, 120], what + ', where it was', 45)
    await t.seek(2900)
    near(await t.color(0.73, 0.25), PINK, what + ', small picture at the end')
    await t.seek(3600)
    near(await t.color(0.05, 0.05), BLUE, what + ', second clip')
    await t.seek(4500)
    near(await t.color(0.05, 0.2), CARD, what + ', a card for the missing file')
    await t.seek(5500)
    near(await t.color(0.75, 0.75), WHITE, what + ', the sequence inside')
    near(await t.color(0.25, 0.25), [0, 0, 0], what + ', nothing beside it')
  }
  await looks('preview')
  const film = await t.export('mp4')
  near(t.pixel(film, 0.4), RED, 'export')
  near(t.pixel(film, 3.6), BLUE, 'export, second clip')
  near(t.pixel(film, 5.5, '40:40:iw*3/4-20:ih*3/4-20'), WHITE, 'export, the sequence inside')
  assert.ok(t.peak(film, 1) > 1500, 'the sound of the first clip')
  assert.ok(t.peak(film, 3) < 300, 'silence after it')
  assert.ok(t.peak(film, 4.8) > 1500, 'the sound on the second track')
  // From here on it is a project like every other.
  const wait = page.waitForEvent('download')
  await page.keyboard.press('Control+s')
  await page.getByText('Download project').click({ timeout: 4000 }).catch(() => {})
  const own = join(dir, 'own.monocut')
  await (await wait).saveAs(own)
  await page.reload()
  await page.locator('input[type=file][accept*=prproj]').first().setInputFiles(own)
  await page.locator('.clip').first().waitFor()
  await looks('opened again')
}, { start: false })
