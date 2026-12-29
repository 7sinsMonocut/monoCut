// Timelines of Final Cut Pro, its older XML and edit lists, with a film that has a timecode of its own.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { assert, ffmpeg, probe, run } from './helper.mjs'
import { edl, fcpxml, xmeml } from './swap.mjs'

const near = (a, b, what, by = 40) => assert.ok(a.every((v, i) => Math.abs(v - b[i]) < by), `${what}: ${a} instead of ${b}`)
for (const [ending, words] of [['fcpxml', fcpxml], ['xml', xmeml], ['edl', edl.replaceAll('10:00:0', '01:00:0')]])
  await run(async (t, page, dir) => {
    // Red, blue and green, two seconds each. Its timecode begins two seconds before the hour in the edit list.
    const film = join(dir, 'film.mov'), cut = join(dir, 'swap.' + ending)
    ffmpeg(...['0xd02020', '0x2040d0', '0x20b040'].flatMap((c) => ['-f', 'lavfi', '-i', `color=c=${c}:s=640x360:r=25:d=2`]), '-f', 'lavfi', '-i', 'sine=f=440:d=6:r=48000', '-filter_complex', '[0][1][2]concat=n=3', '-c:v', 'libx264', '-g', '10', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-timecode', ending === 'edl' ? '00:59:58:00' : '01:00:00:00', film)
    writeFileSync(cut, words)
    await page.locator('input[type=file][accept*="fcpxml"]').first().setInputFiles(cut)
    const box = page.locator('dialog.sheet')
    await box.getByText('film.mov').waitFor()
    await page.locator('dialog.sheet input.files').setInputFiles(film)
    await box.getByText('Found').waitFor()
    await box.getByRole('button', { name: 'Open', exact: true }).click()
    await page.getByText('What came over').waitFor()
    await page.getByRole('button', { name: 'Start editing' }).click()
    await page.waitForFunction(() => document.querySelectorAll('.clip, .mt-bar').length > 0)
    if (ending === 'edl') {
      // Second 1 of the list is second 3 of the film.
      await t.seek(400)
      near(await t.color(), [38, 77, 250], 'the timecode of the film counts, and its color correction', 12)
      await t.seek(1600)
      near(await t.color(), [38, 211, 77], 'and goes on', 12)
      return
    }
    await t.seek(500)
    const [x, y] = [1500 / 1920, 270 / 1080]
    near(await t.color(x, y), [104, 16, 16], 'half as bright, at its place')
    near(await t.color(0.2, 0.8), [0, 0, 0], 'nothing beside it')
    await t.seek(1700)
    near(await t.color(x, y), [16, 32, 104], 'the film goes on')
    await t.seek(2400)
    near(await t.color(0.5, 0.5), [32, 64, 208], 'the second piece, twice as fast')
    await t.seek(2100)
    const made = await t.export('mp4')
    assert.ok(Math.abs(Number(probe(made).format.duration) - 3) < 0.1)
    near(t.pixel(made, 2.4, '40:40:iw/2:ih/2'), [32, 64, 208], 'the export')
    assert.ok(t.peak(made, 0.5) > 1000, 'its sound')
    if (ending === 'fcpxml') assert.equal(await page.locator('.mt-bar-text, .mt-bar', { hasText: 'Hello' }).count() > 0, true)
  }, { start: false })
console.log('Final Cut Pro, older XML and an edit list: places, speeds, timecode, export')
