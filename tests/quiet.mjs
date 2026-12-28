// The lofi layout: a small upright picture on a flat color, handwriting, and an outline that follows the selection.
import { run, assert, ffmpeg } from './helper.mjs'
import { join } from 'node:path'
await run(async (t, page, dir) => {
  const song = join(dir, 'song.wav'), art = join(dir, 'art.png')
  ffmpeg('-f', 'lavfi', '-i', 'color=0xd02020:s=640x180', '-f', 'lavfi', '-i', 'color=0x2020d0:s=640x180', '-filter_complex', 'vstack', '-frames:v', '1', art)
  ffmpeg('-f', 'lavfi', '-i', 'sine=f=400:d=4:r=48000', song)
  await t.click('Music video')
  const pick = async (label, file) => {
    const [c] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: label }).click()])
    await c.setFiles(file)
  }
  await pick(/Choose a song/, song)
  await page.getByLabel('Lyrics').waitFor()
  await pick(/Choose a picture|Change the picture/, art)
  await page.getByLabel('Lyrics').fill('A Short Line,')
  const choice = (label) => page.locator('dialog label', { hasText: label }).first().locator('select')
  await choice('Sound').selectOption('tape')
  await choice('Layout').selectOption('quiet')
  assert.equal(await choice('Sound').inputValue(), 'tape', 'the layout leaves the chosen sound alone')
  await t.click('Build the music video')
  await page.locator('dialog').first().waitFor({ state: 'hidden', timeout: 25000 })
  await page.locator('.clip').waitFor()
  await t.seek(2000)
  const check = (top, bottom, corner, where) => {
    assert.ok(top[0] > top[2] + 60, where + ': red on top: ' + top)
    assert.ok(bottom[2] > bottom[0] + 60, where + ': blue below: ' + bottom)
    assert.ok(Math.max(...corner) - Math.min(...corner) > 15, where + ': a quiet color around it: ' + corner)
  }
  check(await t.color(0.5, 0.3), await t.color(0.5, 0.54), await t.color(0.1, 0.5), 'preview')
  const outline = () => page.evaluate(() => { const r = [...document.querySelectorAll('svg rect.frame')].at(-1)?.getBoundingClientRect(); return r ? [Math.round(r.width), Math.round(r.height)] : null })
  await page.locator('.clip').first().click()
  await page.waitForTimeout(250)
  const large = await outline()
  await page.locator('.mt-bar-text', { hasText: 'a short line' }).click()
  await page.waitForFunction((w) => { const r = [...document.querySelectorAll('svg rect.frame')].at(-1); return r && r.getBoundingClientRect().width < w / 2 }, large[0])
  const small = await outline()
  assert.ok(small[1] < large[1] / 4, `the outline moves to the caption: ${large} to ${small}`)
  const file = await t.export('webm')
  check(t.pixel(file, 2, '120:80:580:180'), t.pixel(file, 2, '120:80:580:360'), t.pixel(file, 2, '60:60:60:320'), 'export')
  // One tone lifts the line where that note lives, and nowhere else. White on a colored background.
  const lit = (x, y) => Math.min(...t.pixel(file, 2, `6:10:${x}:${y}`))
  const bump = Math.max(...[640, 646, 652, 658, 664].map((y) => lit(650, y))), calm = lit(1000, 672)
  assert.ok(bump > 190 && calm > 190, `the line: ${bump} at the note, ${calm} beside it`)
  assert.ok(lit(650, 672) < 170, 'the line leaves its resting place at the note')
  // Words come one by one, where they stay.
  const ink = (at) => t.pixel(file, at, '320:60:480:540').reduce((a, b) => a + b)
  assert.ok(ink(2.5) > ink(0.5) + 1, `more words later: ${ink(0.5)} to ${ink(2.5)}`)
  console.log('Lofi layout, chosen sound kept, outline follows the selection, export')
})
