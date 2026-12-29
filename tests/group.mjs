// Own layers put into a nest: the picture stays, links and sound come along, it moves as one, and it survives saving.
import { run, assert, ffmpeg } from './helper.mjs'
import { zipped } from './made.mjs'
import { join } from 'node:path'
await run(async (t, page, dir) => {
  const back = t.image('back', '0x2040c0', '640x360'), film = join(dir, 'film.mp4')
  ffmpeg('-f', 'lavfi', '-i', 'color=c=0xd02020:s=320x180:r=24:d=3', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3', '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', film)
  const layer = (o) => ({ start: 0, from: 0, to: 3000, gain: 0, panel: '', locked: false, lane: 0, x: 50, y: 50, width: 100, opacity: 1, fade: 0, assetId: '', ...o })
  const box = (id, name, fill, x, o, s = {}) => layer({ id, name, gen: 'rect', width: 10, x, look: { v: { ratio: 100 }, s: { fill, ...s } }, ...o })
  const file = await zipped(dir, 'group', {
    assets: [{ id: 'back', kind: 'image', file: back, durationMs: 5000 }, { id: 'film', kind: 'overlay', file: film, durationMs: 3000 }],
    clips: [{ id: 'c1', assetId: 'back', inMs: 0, outMs: 5000, muted: false }],
    studio: {
      tracks: [
        layer({ id: 'video', assetId: 'film', name: 'The film', start: 1000, width: 30, x: 25, gain: 1 }),
        // White follows the motion parent. Yellow lies between and is not chosen.
        box('white', 'White', '#f0f0f0', 60, { lane: 2, start: 1500, to: 2000 }, { parent: 'hold' }),
        layer({ id: 'hold', gen: 'null', name: 'Holder', lane: 3, start: 1000, width: 10, look: { v: { x: 60 } } }),
        box('yellow', 'Yellow', '#f0e020', 25, { lane: 1, start: 1000 }),
        box('green', 'Green', '#20c040', 90, { lane: 4, start: 0, to: 5000 }),
      ],
      trackFlags: { V6: { muted: true } },
    },
  })
  await page.locator('input[type=file][accept*=monocut]').first().setInputFiles(file)
  await page.locator('.clip').first().waitFor()
  const near = (a, b, what) => assert.ok(a.every((v, i) => Math.abs(v - b[i]) < 26), `${what}: ${a} instead of ${b}`)
  const BLUE = [32, 64, 192], RED = [208, 32, 32], GREEN = [32, 192, 64], WHITE = [240, 240, 240], YELLOW = [240, 224, 32]
  const bar = (name) => page.locator('.mt-bar', { hasText: name })
  await t.seek(2500)
  const places = [[0.14, 0.5], [0.25, 0.5], [0.5, 0.5], [0.6, 0.5], [0.7, 0.5], [0.8, 0.5], [0.9, 0.5]], look = async () => { const out = []; for (const [x, y] of places) out.push(await t.color(x, y)); return out }
  const before = await look()
  near(before[0], RED, 'the film'), near(before[1], YELLOW, 'yellow above the film'), near(before[6], GREEN, 'green')
  const lit = before.findIndex((c) => c.every((v) => v > 210))
  assert.ok(lit > 0, 'White can be seen: ' + before.join(' | '))

  // Ticking one ticks what it follows.
  await bar('White').click()
  await page.keyboard.press('Alt+g')
  const sheet = page.locator('dialog.sheet'), tick = (name) => sheet.locator('.nest-list label', { hasText: name }).locator('input')
  assert.deepEqual([await tick('White').isChecked(), await tick('Holder').isChecked(), await tick('Green').isChecked()], [true, true, false])
  await tick('Holder').uncheck()
  assert.equal(await tick('White').isChecked(), false, 'both go together')
  await sheet.getByRole('button', { name: 'At the same time' }).click()
  assert.equal(await sheet.locator('.nest-list input:checked').count(), 5)
  await sheet.getByRole('button', { name: 'None' }).click()
  assert.ok(await sheet.getByRole('button', { name: 'Make the nest' }).isDisabled())
  await tick('White').check()
  await sheet.getByLabel('Name').fill('Two in one')
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })
  await sheet.getByRole('button', { name: 'Make a nest of 2 items' }).click()
  await sheet.waitFor({ state: 'detached' })
  assert.deepEqual([await bar('Two in one').count(), await bar('White').count(), await bar('Holder').count()], [1, 0, 0])
  await t.seek(2500)
  ;(await look()).forEach((c, i) => near(c, before[i], 'nothing changes in the picture at ' + places[i]))
  await t.seek(1200)
  near(await t.color(...places[lit]), BLUE, 'before White begins')

  // The film with the nest above yellow: yellow must stay visible or covered as before, and the sound goes on.
  await page.keyboard.press('Control+z')
  await bar('White').waitFor()
  assert.equal(await bar('Two in one').count(), 0, 'undo gives the layers back')
  await bar('The film').click()
  await page.keyboard.press('Alt+g')
  await tick('White').check()
  assert.match(await sheet.locator('.warning').textContent(), /sound/)
  await sheet.getByRole('button', { name: 'Make a nest of 3 items' }).click()
  await sheet.waitFor({ state: 'detached' })
  assert.equal(await page.locator('.mt-sound .mt-bar', { hasText: 'The film' }).count(), 1, 'its sound is on an audio track')
  await t.seek(2500)
  near(await t.color(...places[0]), RED, 'the film in the nest')
  near(await t.color(...places[6]), GREEN, 'green stays above')
  await page.keyboard.press('Control+z')
  await bar('White').waitFor()
  assert.equal(await page.locator('.mt-sound .mt-bar').count(), 0, 'the sound is back in the film')
  await page.keyboard.press('Control+Shift+z')
  await bar('Nest').click()
  // Moved as one.
  await t.set('Position X value', 78)
  await t.seek(2501)
  near(await t.color(0.14, 0.5), BLUE, 'the film moved away')
  near(await t.color(0.42, 0.5), RED, 'the film moved along')
  const film2 = await t.export('mp4')
  near(t.pixel(film2, 2.5, '20:20:iw*0.42-10:ih/2-10'), RED, 'export')
  near(t.pixel(film2, 4.5, '20:20:iw*0.42-10:ih/2-10'), BLUE, 'export after the nest')
  const sound = (from, to) => { const b = ffmpeg('-i', film2, '-vn', '-af', `atrim=${from}:${to}`, '-ac', '1', '-f', 's16le', 'pipe:1'), v = new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length & ~1))); return Math.sqrt(v.reduce((n, x) => n + x * x, 0) / Math.max(1, v.length)) }
  assert.ok(sound(1.5, 3.5) > 1000 && sound(0, 0.8) < 50, `the film is still heard: ${sound(1.5, 3.5)}, before it ${sound(0, 0.8)}`)
  // Saved, opened again and taken apart.
  const saving = page.waitForEvent('download')
  await page.keyboard.press('Control+s')
  await page.getByText('Download project').click({ timeout: 4000 }).catch(() => {})
  const saved = join(dir, 'saved.monocut')
  await (await saving).saveAs(saved)
  await page.reload()
  await page.locator('input[type=file][accept*=monocut]').first().setInputFiles(saved)
  await bar('Nest').click()
  await t.seek(2500)
  near(await t.color(0.42, 0.5), RED, 'opened again')
  await t.click('Take it apart')
  await bar('White').waitFor()
  await t.seek(2500)
  near(await t.color(0.42, 0.5), RED, 'taken apart, the film stays where the nest was')
  near(await t.color(0.9, 0.5), GREEN, 'and green stays above')
}, { start: false })
