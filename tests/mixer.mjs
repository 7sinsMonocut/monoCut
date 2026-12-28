// The Audio workspace: faders, buses, equalizer, compressor, keyframes on a channel, reopening.
import { join } from 'node:path'
import { ffmpeg, run, assert } from './helper.mjs'
await run(async (t, page, dir) => {
  // Two tones in one song make the equalizer measurable: 100 Hz and 4 kHz, equally loud.
  const song = join(dir, 'song.wav'), talk = join(dir, 'talk.wav')
  ffmpeg('-f', 'lavfi', '-i', "aevalsrc='0.2*sin(2*PI*100*t)+0.2*sin(2*PI*4000*t)':d=4:s=48000", song)
  ffmpeg('-f', 'lavfi', '-i', "aevalsrc='0.2*sin(2*PI*900*t)':d=4:s=48000", talk)
  await t.add([t.video('gray', 'gray', { d: 4, tone: 0 })], 1)
  const load = async (file) => {
    const [pick] = await Promise.all([page.waitForEvent('filechooser'), (async () => (await page.locator('.shelf-tabs').getByText('Audio').click(), await t.click('Import music or sound')))()])
    await pick.setFiles(file)
  }
  await load(song)
  await page.locator('.mt-bar', { hasText: 'song' }).waitFor()
  await load(talk)
  await page.locator('.mt-bar', { hasText: 'talk' }).waitFor()
  const band = (wav, hz, at = 1, d = 1) => {
    const pcm = ffmpeg('-i', wav, '-ss', String(at), '-t', String(d), '-ac', '1', '-af', `bandpass=f=${hz}:width_type=q:w=6,bandpass=f=${hz}:width_type=q:w=6`, '-f', 's16le', '-')
    let e = 0
    for (let i = 0; i < pcm.length; i += 2) e += pcm.readInt16LE(i) ** 2
    return 10 * Math.log10(e / (pcm.length / 2) + 1e-9)
  }
  const near = (a, b, d, what) => assert.ok(Math.abs(a - b) <= d, `${what}: ${a.toFixed(2)} instead of ${b.toFixed(2)}`)
  const plain = await t.export('wav')

  await page.keyboard.press('Alt+4')
  const strip = (id) => page.locator(`.channel[data-id="${id}"]`)
  await strip('M').waitFor()
  assert.deepEqual(await page.locator('.channel').evaluateAll((n) => n.map((x) => x.dataset.id)), ['V1', 'A1', 'A2', 'M'])
  const db = async (id, v) => {
    const field = strip(id).locator('.channel-db')
    await field.fill(String(v))
    await field.press('Enter')
  }
  // A fader, and the song in a bus with a fader of its own.
  await db('A2', -12)
  assert.equal(await strip('A2').locator('.channel-db').inputValue(), '−12.0')
  await strip('A1').locator('select').selectOption('new')
  await strip('B1').waitFor()
  assert.equal(await strip('B1').locator('.channel-name').innerText(), 'Voice')
  await page.getByLabel('Channel name').fill('Songs')
  await page.getByLabel('Channel name').press('Tab')
  await strip('B1').getByText('Songs').waitFor()
  await db('B1', -6)
  let out = await t.export('wav')
  near(band(out, 900), band(plain, 900) - 12, 0.4, 'fader of A2')
  near(band(out, 4000), band(plain, 4000) - 6, 0.4, 'fader of the bus')

  // Equalizer on the bus: dragging dot 3 changes it, exact numbers set it.
  await strip('B1').locator('.channel-name').click()
  const eq = page.locator('.eq-graph')
  await eq.scrollIntoViewIfNeeded()
  const area = await eq.boundingBox(), x = (hz) => area.x + (Math.log(hz / 20) / Math.log(1000)) * area.width
  await page.mouse.move(x(2500), area.y + area.height / 2)
  await page.mouse.down()
  await page.mouse.move(x(3500), area.y + area.height * 0.7, { steps: 4 })
  await page.mouse.up()
  assert.ok(Number(await page.getByLabel('Band 3 gain value').inputValue()) < -5, 'dragged down')
  await t.set('Band 3 frequency value', 4000)
  await t.set('Band 3 gain value', -12)
  out = await t.export('wav')
  near(band(out, 4000), band(plain, 4000) - 18, 0.6, 'equalizer')
  near(band(out, 100), band(plain, 100) - 6, 0.6, 'the rest stays')
  // Live: meters move, loudness is measured, and the equalizer is heard while playing.
  await t.seek(300)
  await page.keyboard.press('Space')
  await page.waitForTimeout(2200)
  const shown = (await page.locator('.loudness').innerText()).replace(/\s+/g, ' ')
  const lit = await strip('B1').locator('canvas').evaluate((c) => { const d = c.getContext('2d').getImageData(2, Math.round(c.height * 0.6), 1, 1).data; return d[1] - d[0] })
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })
  await page.keyboard.press('Space')
  assert.match(shown, /Whole −\d+\.\d Peak −\d+\.\d/, 'loudness: ' + shown)
  assert.ok(lit > 60, 'the meter of the bus is lit')

  // Compressor on the whole mix: 10 dB over at 4:1 leaves 2.5 dB.
  await db('A2', '-inf')
  await t.click('Plain sound')
  await db('B1', 0)
  await strip('A1').locator('select').selectOption('')
  await page.getByRole('button', { name: 'Mute channel A1' }).click()
  await db('A2', 0)
  await strip('M').locator('.channel-name').click()
  await t.set('Threshold value', -24)
  await t.set('Ratio value', 4)
  await t.set('Soft knee value', 0)
  await t.set('Release value', 1000)
  out = await t.export('wav')
  assert.ok(band(out, 4000) < band(plain, 4000) - 40, 'muted ' + band(out, 4000))
  near(band(out, 900), band(plain, 900) - (20 * Math.log10(0.2) + 24) * 0.75, 0.6, 'compressor')
  await page.getByRole('button', { name: 'Reset' }).first().click()
  await t.click('Plain sound')

  // The level of a channel follows its keyframes.
  await t.seek(1000)
  await page.getByLabel('A2 level keyframe').click()
  await t.seek(3000)
  await db('A2', -20)
  out = await t.export('wav')
  near(band(out, 900, 0.3, 0.5), band(plain, 900), 0.5, 'before the first key')
  near(band(out, 900, 3.2, 0.5), band(plain, 900) - 20, 0.5, 'after the last key')

  // Undo, saving and reopening.
  await page.getByRole('button', { name: 'Solo channel A1' }).click()
  await page.keyboard.press('Control+z')
  await page.waitForFunction(() => document.querySelector('[aria-label="Solo channel A1"]').getAttribute('aria-pressed') === 'false')
  await page.keyboard.press('Control+s')
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByText('Download project').click()])
  const saved = join(dir, 'mix.monocut')
  await file.saveAs(saved)
  await page.reload()
  await page.locator('input[type=file][accept*="monocut"]').first().setInputFiles(saved)
  await strip('B1').getByText('Songs').waitFor()
  assert.equal(await page.getByRole('button', { name: 'Mute channel A1' }).getAttribute('aria-pressed'), 'true')
  const again = await t.export('wav')
  near(band(again, 900, 3.2, 0.5), band(out, 900, 3.2, 0.5), 0.1, 'the same after reopening')
  console.log('Faders, buses, equalizer, compressor, keyframes, undo, reopening')
})
