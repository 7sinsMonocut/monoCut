// Sound tools in the finished file: speed, volume, fades, pan, layers, loudness.
import { run, assert, ffmpeg, probe } from './helper.mjs'
import { join } from 'node:path'
await run(async (t, page, dir) => {
  await t.add(t.video('blue', 'blue', { d: 4, tone: 1000 }), 1)
  await page.locator('.clip').click()
  await t.set('Speed', 2)
  assert.match(await t.clock(), /00:02\.00$/)
  const hz = (file, at) => {
    const pcm = ffmpeg('-i', file, '-ss', String(at), '-t', '0.5', '-ac', '1', '-ar', '48000', '-f', 's16le', '-')
    let n = 0
    for (let i = 2; i < pcm.length; i += 2) if (pcm.readInt16LE(i - 2) < 0 && pcm.readInt16LE(i) >= 0) n++
    return n * 2
  }
  let file = await t.export('wav')
  assert.ok(Math.abs(Number(probe(file).format.duration) - 2) < 0.02)
  assert.ok(Math.abs(hz(file, 0.7) - 1000) < 40, 'pitch kept: ' + hz(file, 0.7))
  await page.getByLabel('Keep the pitch').uncheck()
  file = await t.export('wav')
  assert.ok(Math.abs(hz(file, 0.7) - 2000) < 40, 'pitch follows speed: ' + hz(file, 0.7))
  const sound = page.locator('.inspector details').filter({ has: page.locator('summary', { hasText: 'Sound' }) }).first()
  if ((await sound.getAttribute('open')) === null) await sound.locator('summary').click()
  await t.set('Pan value', -100)
  await t.set('Volume value', 50)
  file = await t.export('wav')
  const side = (n) => {
    const pcm = ffmpeg('-i', file, '-ss', '0.5', '-t', '0.5', '-af', `pan=mono|c0=c${n}`, '-f', 's16le', '-')
    let peak = 0
    for (let i = 0; i < pcm.length; i += 2) peak = Math.max(peak, Math.abs(pcm.readInt16LE(i)))
    return peak
  }
  assert.ok(side(1) < 20 && side(0) > 500, `panned left: ${side(0)} ${side(1)}`)
  // Match loudness, measured by an independent meter.
  await t.set('Pan value', 0)
  // Louder at 2 kHz to the ear and to the meter, so measure at the original pitch.
  await page.getByLabel('Keep the pitch').check()
  await t.click('Match loudness')
  await page.waitForTimeout(1500)
  file = await t.export('wav')
  let log = ''
  try { ffmpeg('-i', file, '-af', 'ebur128=framelog=quiet', '-f', 'null', '-') } catch {}
  const { spawnSync } = await import('node:child_process')
  log = spawnSync('ffmpeg', ['-hide_banner', '-i', file, '-af', 'ebur128', '-f', 'null', '-'], { encoding: 'utf8' }).stderr
  const lufs = Number(log.match(/Integrated loudness:\s+I:\s+(-?[\d.]+)/)[1])
  assert.ok(Math.abs(lufs + 14) < 1.5, 'loudness ' + lufs)
  console.log('Speed with and without pitch, pan, volume, −14 LUFS')

  // Music on its own track mixes in.
  const song = join(dir, 'song.wav')
  ffmpeg('-f', 'lavfi', '-i', 'sine=frequency=300:duration=2:sample_rate=44100', song)
  await t.seek(0)
  await t.add(song)
  await page.locator('.mt-sound .mt-bar').waitFor()
  assert.equal(await page.locator('.mt-sound .mt-bar').count(), 1)
  await page.locator('.clip').click({ button: 'right' })
  await page.locator('.menu').getByText('Mute or unmute').click()
  file = await t.export('wav')
  assert.ok(Math.abs(hz(file, 1) - 300) < 20, 'music only: ' + hz(file, 1))
  console.log('Music track')
})
