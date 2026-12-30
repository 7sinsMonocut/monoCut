// Nothing is added that was not there: no false tones from sound at another rate, no clicks from the limiter, no patterns in a blurred background.
import { join } from 'node:path'
import { assert, ffmpeg, run } from './helper.mjs'

/** Level in dB between two frequencies. */
function level(file, low, high, at = 0.3, d = 1.2) {
  const pcm = ffmpeg('-i', file, '-ss', String(at), '-t', String(d), '-af', ['aresample=48000', 'pan=mono|c0=c0', ...Array(4).fill('highpass=f=' + low), ...Array(4).fill('lowpass=f=' + high)].join(), '-ar', '48000', '-f', 'f32le', '-')
  let sum = 0
  for (let i = 0; i < pcm.length; i += 4) sum += pcm.readFloatLE(i) ** 2
  return 10 * Math.log10(sum / (pcm.length / 4) + 1e-12)
}
/** Level in dB of one exact tone. */
function tone(file, hz) {
  const pcm = ffmpeg('-i', file, '-ss', '0.3', '-t', '1', '-af', 'aresample=48000,pan=mono|c0=c0', '-f', 'f32le', '-'), n = pcm.length / 4
  let a = 0, b = 0
  for (let i = 0; i < n; i++) {
    const v = pcm.readFloatLE(i * 4) * (1 - Math.cos((2 * Math.PI * i) / n)), w = (2 * Math.PI * hz * i) / 48000
    a += v * Math.cos(w)
    b += v * Math.sin(w)
  }
  return 20 * Math.log10((2 * Math.hypot(a, b)) / n + 1e-9)
}
await run(async (t, page, dir) => {
  const sound = join(dir, 'voice.wav')
  // A voice recorded at 24 kHz has nothing above 12 kHz.
  ffmpeg('-f', 'lavfi', '-i', 'aevalsrc=0.3*sin(2*PI*9000*t)+0.2*sin(2*PI*700*t):s=24000:d=2', sound)
  await t.add([t.video('quiet', 'gray', { tone: 0 })], 1)
  await t.add(sound)
  await page.waitForTimeout(1200)
  const plain = await t.export('wav')
  const real = tone(plain, 9000), wrong = tone(plain, 15000)
  assert.ok(Math.abs(real - tone(sound, 9000)) < 0.5, 'the real tone: ' + real)
  assert.ok(wrong < real - 60, `a false tone of ${wrong} dB beside the real one of ${real} dB`)
  console.log(`Sound at 24 kHz: real tone ${real.toFixed(1)} dB, false one ${wrong.toFixed(1)} dB`)
})
await run(async (t, page, dir) => {
  // Loud beats run into the limiter again and again.
  const file = join(dir, 'beats.wav')
  ffmpeg('-f', 'lavfi', '-i', "aevalsrc=(0.2+0.8*gt(mod(t\\,0.25)\\,0.12))*sin(2*PI*180*t)*min(1\\,abs(sin(PI*4*t))*3):s=48000:d=2", '-c:a', 'pcm_f32le', file)
  await t.add([t.video('quiet', 'gray', { tone: 0 })], 1)
  await t.add(file)
  await page.waitForTimeout(1200)
  const made = await t.export('wav'), sharp = level(made, 9000, 20000) - level(file, 9000, 20000)
  assert.ok(t.peak(made, 0, 2) <= 32767 * 0.87, 'peaks stay under the limit')
  assert.ok(sharp < 6, `the limiter adds ${sharp} dB of clicks`)
  console.log(`Limiter: ${sharp.toFixed(1)} dB more in the high tones`)
})
await run(async (t, page, dir) => {
  // Printed dots much finer than the result: they have to turn into even gray.
  const dots = join(dir, 'dots.png')
  ffmpeg('-f', 'lavfi', '-i', "color=black:s=2400x3600,format=gray,geq=lum='255*lt(hypot(mod(X\\,7)-3\\,mod(Y\\,7)-3)\\,2.6)'", '-frames:v', '1', dots)
  // The first clip gives the frame its shape.
  await t.add([t.image('wide', 'gray')], 1)
  await t.add([dots], 2)
  await page.locator('.clip').nth(1).click()
  await t.seek(6000)
  await page.locator('#inspector').getByLabel('Fit in frame').selectOption('blur')
  const spread = () => page.locator('#monitor').evaluate((c) => {
    const d = c.getContext('2d').getImageData(Math.round(c.width * 0.03), Math.round(c.height * 0.2), Math.round(c.width * 0.2), Math.round(c.height * 0.6)).data
    let low = 255, high = 0
    for (let i = 0; i < d.length; i += 4) (low = Math.min(low, d[i])), (high = Math.max(high, d[i]))
    if (c.width < c.height) throw Error('the frame is upright')
    return [low, high]
  })
  await page.waitForTimeout(600)
  for (const blur of [60, 25]) {
    await t.set('Blur of the background', blur)
    await page.waitForTimeout(400)
    const [low, high] = await spread()
    assert.ok(low > 20, 'the background is there: ' + low)
    assert.ok(high - low <= 4, `blur ${blur}: a pattern from ${low} to ${high}`)
  }
  console.log('Blurred background without a pattern')
})
await run(async (t, page, dir) => {
  // A panel cut in its own shape: the empty half must not leave a black hole in the soft background.
  const shape = join(dir, 'shape.png')
  ffmpeg('-f', 'lavfi', '-i', "color=black:s=800x1200,format=rgba,geq=r=200:g=120:b=60:a='255*gte(Y\\,600)'", '-frames:v', '1', shape)
  await t.add([t.image('wide', 'gray')], 1)
  await t.add([shape], 2)
  await page.locator('.clip').nth(1).click()
  await t.seek(6000)
  await page.locator('#inspector').getByLabel('Fit in frame').selectOption('blur')
  await page.waitForTimeout(800)
  const at = (y) => page.locator('#monitor').evaluate((c, y) => [...c.getContext('2d').getImageData(Math.round(c.width * 0.1), Math.round(c.height * y), 1, 1).data].slice(0, 3), y)
  const [top, bottom] = [await at(0.08), await at(0.92)]
  assert.ok(bottom[0] > 80, 'the background is there: ' + bottom)
  assert.ok(top.every((v, i) => Math.abs(v - bottom[i]) < 12), `the empty half is ${top}, the full one ${bottom}`)
  console.log('Blurred background without a hole:', top.join(), bottom.join())
})
