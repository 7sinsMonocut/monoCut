// Layers inside a layer: drawn as one picture, moved and colored together, exported, saved and taken apart again.
import { run, assert, ffmpeg } from './helper.mjs'
import { zipped } from './made.mjs'
import { join } from 'node:path'
await run(async (t, page, dir) => {
  const back = t.image('back', '0x2040c0', '640x360')
  // Red for a second, then green.
  const two = join(dir, 'two.mp4')
  ffmpeg('-f', 'lavfi', '-i', 'color=c=0xd02020:s=320x180:r=24:d=1', '-f', 'lavfi', '-i', 'color=c=0x20c040:s=320x180:r=24:d=1', '-filter_complex', '[0][1]concat', '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', two)
  const layer = (o) => ({ start: 0, from: 0, to: 3000, gain: 0, panel: '', locked: false, lane: 0, x: 50, y: 50, width: 100, opacity: 1, fade: 0, assetId: '', ...o })
  const box = (id, fill, v, o) => layer({ id, gen: 'rect', width: 25, look: { v: { ratio: 100, ...v }, s: { fill } }, ...o })
  const file = await zipped(dir, 'nest', {
    assets: [{ id: 'back', kind: 'image', file: back, durationMs: 5000 }, { id: 'two', kind: 'overlay', file: two, durationMs: 2000 }],
    clips: [{ id: 'c1', assetId: 'back', inMs: 0, outMs: 5000, muted: false }],
    studio: {
      tracks: [layer({ id: 'outer', gen: 'nest', start: 1000, from: 500, to: 2500, look: { v: { scale: 50, x: 25, y: 25 }, s: { nest: 'n1' } } })],
      nests: {
        n1: { name: 'Two things', width: 640, height: 360, length: 3000, tracks: [layer({ id: 'in', gen: 'nest', lane: 0, start: 0, to: 3000, look: { s: { nest: 'n2' } } }), box('sq', '#f0f0f0', { x: 50 }, { lane: 1, start: 1500, to: 1500 })] },
        n2: { name: 'The video', width: 640, height: 360, length: 3000, tracks: [layer({ id: 'v', assetId: 'two', start: 500, to: 2000 })] },
      },
    },
  })
  await page.locator('input[type=file][accept*=monocut]').first().setInputFiles(file)
  await page.locator('.clip').first().waitFor()
  const near = (a, b, what) => assert.ok(a.every((v, i) => Math.abs(v - b[i]) < 26), `${what}: ${a} instead of ${b}`)
  const BLUE = [32, 64, 192], RED = [208, 32, 32], GREEN = [32, 192, 64], WHITE = [240, 240, 240]
  const check = async (what) => {
    await t.seek(500)
    near(await t.color(0.25, 0.25), BLUE, what + ', before the nest')
    await t.seek(1500)
    near(await t.color(0.1, 0.1), RED, what + ', the video inside the nest inside')
    near(await t.color(0.75, 0.75), BLUE, what + ', beside the nest')
    await t.seek(2500)
    near(await t.color(0.1, 0.1), GREEN, what + ', later in the video')
    near(await t.color(0.25, 0.25), WHITE, what + ', the square above it')
    await t.seek(3500)
    near(await t.color(0.25, 0.25), BLUE, what + ', after the nest')
  }
  await check('preview')
  const film = await t.export('mp4')
  near(t.pixel(film, 1.5, '20:20:iw/10:ih/10'), RED, 'export')
  near(t.pixel(film, 2.5, '20:20:iw/4-10:ih/4-10'), WHITE, 'export of the square')
  near(t.pixel(film, 3.5, '20:20:iw/10:ih/10'), BLUE, 'export after the nest')
  // Taken apart nothing changes in the picture, and the nest inside it stays one.
  await page.locator('.mt-bar', { hasText: 'Two things' }).first().click()
  await t.click('Take it apart')
  await check('taken apart')
  await page.keyboard.press('Control+z')
  await check('undone')
}, { start: false })
