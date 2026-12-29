// Music for every scene: scenes from an AI's answer, own songs, crossfades, a silence before a hard start, room for the voice.
import { join } from 'node:path'
import { ffmpeg, run, assert } from './helper.mjs'
await run(async (t, page, dir) => {
  // A voice (900 Hz) with pauses, and two songs that can be told apart: 300 Hz and 3000 Hz.
  const voice = join(dir, 'voice.wav'), low = join(dir, 'low.wav'), high = join(dir, 'high.wav')
  ffmpeg('-f', 'lavfi', '-i', "aevalsrc='0.3*sin(2*PI*900*t)*(between(t,0.5,8)+between(t,10,18)+between(t,20,29))':d=30:s=48000", voice)
  ffmpeg('-f', 'lavfi', '-i', 'sine=f=300:d=40:r=48000', low)
  ffmpeg('-f', 'lavfi', '-i', 'sine=f=3000:d=40:r=48000', high)
  await t.add([t.video('gray', 'gray', { d: 30, tone: 0 })], 1)
  await page.locator('.shelf-tabs').getByText('Audio').click()
  await t.pick(() => t.click('Import music or sound'), voice)
  await page.locator('.mt-bar', { hasText: 'voice' }).waitFor()
  await t.click('Music for every scene…')
  const box = page.getByRole('dialog', { name: 'Music for every scene' })
  await t.pick(() => t.click('Add songs of your own'), [low, high])
  await page.getByLabel('Answer from the AI').fill('Sure! {"scenes":[{"at":0,"name":"Calm start","mood":"calm","style":"harp","tempo":70,"join":"soft","level":0},{"at":10,"name":"The fight","mood":"battle","join":"cut","level":2},{"at":20,"name":"After it","mood":"hope","join":"blend","level":0}]}')
  await box.locator('.scene').nth(2).waitFor()
  assert.equal(await page.getByLabel('Mood of scene 2').inputValue(), 'battle')
  assert.equal(await page.getByLabel('Start of scene 2').inputValue(), 'cut')
  // Nothing makes new music here, and it says so.
  await t.click('Add the music')
  await box.getByText('Some scenes need new music').waitFor()
  for (const [i, name] of [[1, 'low'], [2, 'high'], [3, 'low']]) await page.getByLabel(`Mood of scene ${i}`).selectOption({ label: `♪ ${name}.wav` })
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })
  await t.click('Add the music')
  await page.getByText('Music for 3 scenes added').waitFor()
  assert.equal(await page.locator('.mt-bar', { hasText: 'Scene music' }).count(), 3)
  const wav = await t.export('wav')
  const band = (hz, at, d = 0.4) => {
    const pcm = ffmpeg('-i', wav, '-ss', String(at), '-t', String(d), '-ac', '1', '-af', `bandpass=f=${hz}:width_type=q:w=8,bandpass=f=${hz}:width_type=q:w=8`, '-f', 's16le', '-')
    let e = 0
    for (let i = 0; i < pcm.length; i += 2) e += pcm.readInt16LE(i) ** 2
    return 10 * Math.log10(e / (pcm.length / 2) + 1e-9)
  }
  assert.ok(band(300, 5) > band(3000, 5) + 20, 'the first song is alone at first')
  assert.ok(band(3000, 14) > band(300, 14) + 20, 'the second one replaces it')
  assert.ok(band(300, 9.5, 0.3) < band(300, 5) - 15 && band(3000, 9.5, 0.3) < band(3000, 14) - 15, `silence before the hard start: ${band(300, 9.5, 0.3)} ${band(3000, 9.5, 0.3)}`)
  assert.ok(band(300, 19.4) > band(300, 5) - 6 && band(3000, 18.9) > band(3000, 14) - 6, 'both are there while one flows into the other')
  assert.ok(band(300, 25) < band(900, 25) - 12, 'the voice stays on top')
  assert.ok(band(300, 29.35, 0.25) < band(300, 25), 'it fades out')
  // A second run takes the place of the first.
  await t.click('Music for every scene…')
  await t.click('Add the music')
  await page.waitForTimeout(1500)
  assert.equal(await page.locator('.mt-bar', { hasText: 'Scene music' }).count(), 3)
  console.log('Scenes, own songs, hard and soft changes, voice on top, second run')
})
