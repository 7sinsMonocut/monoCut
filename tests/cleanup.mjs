// The Clean up panel: noise, hum and clicks out, one level, nothing shifted in time, also on a mixer channel.
import { join } from 'node:path'
import { writeFileSync } from 'node:fs'
import { ffmpeg, run, assert } from './helper.mjs'
const rate = 48000
await run(async (t, page, dir) => {
  // Words of a voice-like buzz, every second one much quieter, in a noisy room with hum and clicks.
  let seed = 5
  const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) | 0) / 2147483648
  const x = new Float32Array(rate * 12), word = (i) => i % (2 * rate) >= 0.4 * rate && i % (2 * rate) < 1.9 * rate
  for (let i = 0; i < x.length; i++) {
    let v = rnd() * 0.012 + 0.012 * Math.sin((2 * Math.PI * 50 * i) / rate) + 0.006 * Math.sin((2 * Math.PI * 150 * i) / rate)
    if (word(i)) for (let h = 1; h < 12; h++) v += ((i / rate) % 4 < 2 ? 0.12 : 0.03) * Math.sin((2 * Math.PI * 170 * h * i) / rate + h * h) / h
    x[i] = v
  }
  for (let i = 5000; i < x.length; i += 31013) for (let k = 0; k < 9; k++) x[i + k] += 0.5 * Math.cos(k * 1.2) * Math.exp(-k / 3)
  const raw = join(dir, 'voice.f32'), voice = join(dir, 'voice.wav')
  writeFileSync(raw, Buffer.from(x.buffer))
  ffmpeg('-f', 'f32le', '-ar', String(rate), '-ac', '1', '-i', raw, voice)
  await t.add([t.video('gray', 'gray', { d: 12, tone: 0 })], 1)
  await page.locator('.shelf-tabs').getByText('Audio').click()
  await t.pick(() => t.click('Import music or sound'), voice)
  const bar = page.locator('.mt-bar', { hasText: 'voice' })
  await bar.waitFor()
  await bar.click()
  const read = (wav) => {
    const b = ffmpeg('-i', wav, '-ac', '1', '-ar', String(rate), '-f', 'f32le', '-')
    return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length))
  }
  const level = (y, a, b) => { let s = 0; for (let i = Math.round(a * rate); i < b * rate; i++) s += y[i] ** 2; return 10 * Math.log10(s / ((b - a) * rate) + 1e-12) }
  const tone = (y, hz, a, b) => { let c = 0, s = 0, n = 0; for (let i = Math.round(a * rate); i < b * rate; i++, n++) (c += y[i] * Math.cos((2 * Math.PI * hz * i) / rate)), (s += y[i] * Math.sin((2 * Math.PI * hz * i) / rate)); return 10 * Math.log10((4 * (c * c + s * s)) / n / n + 1e-12) }
  /** Shift in samples that fits best. */
  const shift = (a, b) => { let best = 0, top = -Infinity; for (let d = -3000; d <= 3000; d++) { let s = 0; for (let i = 4.3 * rate; i < 5.9 * rate; i += 3) s += a[i] * b[i + d]; if (s > top) (top = s), (best = d) } return best }
  const plain = read(await t.export('wav'))

  const fold = page.locator('.inspector details').filter({ has: page.locator('summary', { hasText: 'Clean up' }) }).first()
  if ((await fold.getAttribute('open')) === null) await fold.locator('summary').click()
  await page.locator('.inspector').getByRole('button', { name: 'Clean up a voice', exact: true }).click()
  await page.getByText(/50 Hz hum taken out, clicks mended/).waitFor()
  assert.equal(await page.getByLabel('Noise removal value').inputValue(), '45')
  await fold.getByText('Works with the noise of this recording.').waitFor()
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })
  let out = read(await t.export('wav'))
  assert.equal(out.length, plain.length)
  // The low cut turns the phase of deep tones a little; the cleaner itself would be 2560 samples.
  assert.ok(Math.abs(shift(plain, out)) < 12, 'nothing moves in time')
  const loud = level(out, 5, 5.8), soft = level(out, 7, 7.8), pause = level(out, 6.05, 6.35)
  assert.ok(loud - pause > level(plain, 5, 5.8) - level(plain, 6.05, 6.35) + 9, `pauses: ${pause} under ${loud}`)
  assert.ok(loud - soft < level(plain, 5, 5.8) - level(plain, 7, 7.8) - 4, `levels: ${loud} and ${soft}`)
  assert.ok(tone(out, 50, 6.05, 6.35) - loud < tone(plain, 50, 6.05, 6.35) - level(plain, 5, 5.8) - 12, 'hum')
  console.log('Noise, hum, clicks and level of a recording')

  // On a channel the sound is heard ahead of time, so a second track must stay in step.
  await fold.getByRole('button', { name: 'Reset' }).click()
  await page.keyboard.press('Alt+4')
  await page.locator('.channel[data-id="A1"] .channel-name').click()
  await t.set('Noise removal value', 60)
  await page.getByText('The noise is guessed while it plays.').waitFor()
  out = read(await t.export('wav'))
  assert.ok(Math.abs(shift(plain, out)) < 12, 'a channel stays in time')
  assert.ok(level(out, 6.05, 6.35) < level(plain, 6.05, 6.35) - 4, 'the channel removes noise')

  await page.keyboard.press('Control+s')
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByText('Download project').click()]), saved = join(dir, 'clean.monocut')
  await file.saveAs(saved)
  await page.reload()
  await page.locator('input[type=file][accept*="monocut"]').first().setInputFiles(saved)
  await page.locator('.channel[data-id="A1"] .channel-name').click()
  assert.equal(await page.getByLabel('Noise removal value').inputValue(), '60')
  // It plays: the worklet knows the cleaner too.
  await t.seek(6300)
  await page.keyboard.press('Space')
  await page.waitForTimeout(1500)
  const lit = await page.locator('.channel[data-id="A1"] canvas').evaluate((c) => [...c.getContext('2d').getImageData(0, 0, c.width, c.height).data].filter((v, i) => i % 4 === 1 && v > 120).length)
  assert.ok(lit > 20, 'the cleaned channel is heard while playing: ' + lit)
  console.log('A cleaned mixer channel, reopening, playing')
})
