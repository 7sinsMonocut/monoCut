// A long strip cut into slices becomes whole panels, then a silent vertical video with music.
import { run, assert, ffmpeg, probe } from './helper.mjs'
import { join } from 'node:path'
import { readFile } from 'node:fs/promises'
await run(async (t, page, dir) => {
  const strip = join(dir, 'strip.png'), music = join(dir, 'music.wav')
  // Four panels; the slice edges at 1800 and 3600 run through the second and third.
  const panels = [['red', 40, 1160], ['green', 1300, 1100], ['blue', 2500, 1400], ['orange', 4000, 1300]]
  ffmpeg('-f', 'lavfi', '-i', 'color=white:s=600x5400', ...panels.flatMap(([c, , h]) => ['-f', 'lavfi', '-i', `color=${c}:s=560x${h},noise=alls=40:allf=t`]),
    '-filter_complex', panels.map(([, y], i) => `[${i ? 'v' + i : '0'}][${i + 1}]overlay=20:${y}${i < 3 ? `[v${i + 1}]` : ''}`).join(';'), '-frames:v', '1', strip)
  const slices = [0, 1, 2].map((i) => {
    const file = join(dir, `slice ${i + 1}.png`)
    ffmpeg('-i', strip, '-vf', `crop=600:1800:0:${i * 1800}`, '-frames:v', '1', file)
    return file
  })
  ffmpeg('-f', 'lavfi', '-i', 'sine=frequency=330:duration=4:sample_rate=48000', music)

  await t.click('Manga recap')
  const [pages] = await Promise.all([page.waitForEvent('filechooser'), t.click('Add pages or a CBZ')])
  await pages.setFiles(slices)
  await page.locator('.page-edit').first().waitFor()
  await page.waitForFunction(() => document.querySelectorAll('.page-edit .box').length >= 4)
  assert.equal(await page.locator('.page-edit .box').count(), 4, 'panels cut by slice edges are whole again')
  assert.equal(await page.getByLabel('Reading order').inputValue(), 'top-to-bottom')
  await t.click('Next: script')
  const [text] = await Promise.all([page.waitForEvent('download'), t.click('Save the prompt')])
  await text.saveAs(join(dir, 'prompt.md'))
  const codes = [...new Set((await readFile(join(dir, 'prompt.md'), 'utf8')).match(/\b001_\d{3}_\d{2}\b/g))].sort()
  const said = ['The gate opens at dawn.', 'A guard waves them in.', 'The river has risen again.', 'They light a fire and wait.']
  await page.getByLabel('Answer from the AI').fill(JSON.stringify({ narration: { chapter: 'Chapter 1', problems: [], panels: Object.fromEntries(codes.slice(0, 4).map((c, i) => [c, said[i]])) } }))
  await t.click('Check the answer')
  await page.getByLabel('Narration for ' + codes[3]).waitFor()
  assert.equal(codes.length, 4, 'codes ' + codes)
  console.log('Slices joined, panels found, script accepted')

  await page.locator('.steps').getByText('Video').click()
  await page.locator('dialog label', { hasText: 'Frame shape' }).locator('select').selectOption('9:16')
  const [song] = await Promise.all([page.waitForEvent('filechooser'), t.click('Choose background music')])
  await song.setFiles(music)
  await t.click('Build the video')
  await page.locator('.wide-field input').first().waitFor()
  await t.click('Open the timeline')
  assert.equal(await page.locator('.clip').count(), 4)
  await page.waitForTimeout(300)
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT.replace('.png', '-timeline.png') })
  const file = await t.export('webm')
  const { streams } = probe(file)
  const v = streams.find((s) => s.codec_type === 'video')
  assert.ok(v.height > v.width * 1.7, `vertical ${v.width}x${v.height}`)
  const c = t.pixel(file, 0.8, `40:40:${v.width / 2 - 20}:${v.height / 2 - 20}`)
  assert.ok(c[0] > 150 && c[1] < 90 && c[2] < 90, 'red panel first: ' + c)
  const level = t.peak(file, 1)
  assert.ok(level > 200 && level < 12000, 'music is present and quiet: ' + level)
  console.log('Vertical frame, camera and music')
})
