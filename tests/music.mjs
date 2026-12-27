// Beat finding, ducking under speech, recording and animation on an audio-led project.
import { run, assert, ffmpeg } from './helper.mjs'
import { join } from 'node:path'
await run(async (t, page, dir) => {
  const song = join(dir, 'song.wav'), voice = join(dir, 'voice.mp4')
  ffmpeg('-f', 'lavfi', '-i', "aevalsrc='0.7*sin(2*PI*90*t)*exp(-9*mod(t,0.5))+0.05*sin(2*PI*700*t)':d=8:s=44100", song)
  ffmpeg('-f', 'lavfi', '-i', 'color=black:s=320x180:r=24:d=8', '-f', 'lavfi', '-i', "aevalsrc='0.4*sin(2*PI*2500*t)*between(t,3,5)':d=8:s=48000", '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', voice)
  await t.add([voice], 1)
  await t.add([song])
  const bar = page.locator('.mt-sound .mt-bar')
  await bar.click()
  await page.locator('.shelf-tabs').getByText('Audio').click()
  await t.click('Mark the beats')
  await page.locator('.marker-pin').nth(8).waitFor()
  const note = await page.locator('.toast').innerText()
  assert.match(note, /(119|120|121) BPM/, note)
  await t.click('Lower music under speech')
  await page.locator('.toast', { hasText: 'dips' }).waitFor()
  const file = await t.export('wav')
  const low = (at) => {
    const pcm = ffmpeg('-i', file, '-ss', String(at), '-t', '0.6', '-af', 'lowpass=f=300,lowpass=f=300', '-ac', '1', '-f', 's16le', '-')
    let peak = 0
    for (let i = 0; i < pcm.length; i += 2) peak = Math.max(peak, Math.abs(pcm.readInt16LE(i)))
    return peak
  }
  assert.ok(low(4) < low(1) * 0.4, `music under speech ${low(4)} vs ${low(1)}`)
  assert.ok(low(6.5) > low(1) * 0.8, 'music comes back')
  console.log('Beat markers at the right tempo and ducking')
  await page.locator('.mt-video').first().click({ position: { x: 4, y: 4 } })
  await page.locator('.prop', { hasText: 'Sound picture' }).locator('select').selectOption('arc')
  const movie = await t.export('webm')
  assert.ok(t.pixel(movie, 4, '40:20:140:155')[0] > 20, 'arc is drawn over black')
  assert.ok(t.pixel(movie, 4, '40:20:140:20')[0] < 12)
  console.log('Sound picture in the export')
})
