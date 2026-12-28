// Lip sync: a synthetic voice says A I U E O, a drawn mouth and a set of pictures follow it.
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { run, assert } from './helper.mjs'
import { held, Listener, vowel } from '../web/vowels.ts'

/** Vowels made from their resonances, each `d` seconds with a pause after it. */
const RESONANCE = { a: [800, 1250, 2600], i: [300, 2400, 3000], u: [340, 950, 2300], e: [500, 1950, 2600], o: [480, 850, 2500] }
function say(list, f0, d, gap) {
  const out = []
  for (const v of list) {
    const n = Math.round(48000 * d)
    for (let i = 0; i < n; i++) {
      let x = 0
      for (let h = 1; h * f0 < 5000; h++)
        x += (RESONANCE[v].reduce((g, f, k) => g + [1, 0.5, 0.25][k] / (1 + ((h * f0 - f) / (60 + f * 0.04)) ** 2), 0) / h ** 0.5) * Math.sin((2 * Math.PI * h * f0 * i) / 48000)
      out.push(0.3 * x * Math.min(1, i / 1500, (n - i) / 1500))
    }
    for (let i = 0; i < 48000 * gap; i++) out.push(0)
  }
  return Float32Array.from(out)
}
for (const f0 of [110, 150, 240]) {
  const x = say('aiueo', f0, 0.4, 0.2), ears = new Listener()
  for (let i = 0; i < x.length; i += 24000) ears.push(x.subarray(i, i + 24000), x.subarray(i, i + 24000))
  const m = ears.mouth(), at = (s) => vowel(m.open[Math.round(s * 100)], m.wide[Math.round(s * 100)])
  const heard = [0, 1, 2, 3, 4].map((i) => at(i * 0.6 + 0.2))
  assert.deepEqual([heard[0], heard[1], heard[3], heard[4]], ['A', 'I', 'E', 'O'], `${f0} Hz: ${heard}`)
  assert.ok('UO'.includes(heard[2]) && [0, 1, 2, 3].every((i) => at(i * 0.6 + 0.5) === ''), 'round U, closed pauses')
  assert.ok(held(m, 80).some((h) => h.open < 0.06))
}

await run(async (t, page, dir) => {
  const x = say('aiueo', 150, 0.4, 0.2), wav = Buffer.alloc(44 + x.length * 2), voice = join(dir, 'voice.wav')
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + x.length * 2, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(48000, 24); wav.writeUInt32LE(96000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(x.length * 2, 40)
  x.forEach((v, i) => wav.writeInt16LE(Math.max(-1, Math.min(1, v)) * 32767, 44 + i * 2))
  await writeFile(voice, wav)
  await t.add([t.video('white', 'white', { d: 4, tone: 0 })], 1)
  await page.locator('.shelf-tabs').getByText('Audio').click()
  const [pick] = await Promise.all([page.waitForEvent('filechooser'), t.click('Import music or sound')])
  await pick.setFiles(voice)
  await page.locator('.mt-bar', { hasText: 'voice' }).waitFor()

  // Nothing selected but the voice: a mouth is drawn.
  await t.menu('Clip', 'Lip sync')
  await t.click('Make it speak')
  await page.locator('.toast', { hasText: 'It speaks now' }).waitFor()
  await page.locator('.mt-bar', { hasText: 'Mouth' }).click()
  const open = async (ms) => (await t.seek(ms), await page.waitForTimeout(150), Number(await page.getByLabel('Mouth open value').inputValue()))
  const wide = () => page.getByLabel('Round or spread value').inputValue().then(Number)
  assert.ok((await open(200)) > 70, 'open for A')
  assert.ok((await open(500)) < 8, 'closed in the pause')
  assert.ok((await open(800)) < 50 && (await wide()) > 60, 'spread for I')
  assert.ok((await open(2600)) > 40 && (await wide()) < -60, 'round for O')
  await t.seek(200)
  const dark = await t.color(0.5, 0.5)
  await t.seek(500)
  const light = await t.color(0.5, 0.53)
  assert.ok(dark[1] < 140 && light[1] > 235, `drawn open and closed: ${dark} ${light}`)
  if (process.env.SHOT) await (await t.seek(220), await page.waitForTimeout(300), page.screenshot({ path: process.env.SHOT }))
  await page.keyboard.press('Delete')

  // A picture that changes: closed is gray, each vowel has a color, and the eyes blink by themselves.
  const face = t.image('closed', '0x808080'), set = [['a', 'red'], ['i', 'lime'], ['o', 'blue'], ['blink', 'black']].map(([n, c]) => t.image(n, c))
  await page.locator('.shelf-tabs').getByText('Shapes').click()
  await t.seek(0)
  const [layer] = await Promise.all([page.waitForEvent('filechooser'), page.getByText('Add a picture or video on top').click()])
  await layer.setFiles(face)
  await page.locator('.mt-bar', { hasText: 'closed' }).click()
  await t.set('Width value', 100)
  await t.menu('Clip', 'Lip sync')
  await page.getByLabel('How it speaks').selectOption('poses')
  const [many] = await Promise.all([page.waitForEvent('filechooser'), t.click('Choose the pictures')])
  await many.setFiles(set)
  await page.locator('.toast', { hasText: 'It speaks now' }).last().waitFor()
  const is = async (ms, want, what) => {
    await t.seek(ms)
    const c = await t.color(0.5, 0.5)
    assert.ok(c.every((v, i) => Math.abs(v - want[i]) < 14), `${what}: ${c}`)
  }
  await is(200, [255, 0, 0], 'A')
  await is(500, [128, 128, 128], 'pause')
  await is(800, [0, 255, 0], 'I')
  await is(2600, [0, 0, 255], 'O')
  const file = await t.export('mp4')
  for (const [at, want] of [[0.2, 0], [0.8, 1], [2.6, 2]]) {
    const c = t.pixel(file, at)
    assert.equal(c.indexOf(Math.max(...c)), want, `exported at ${at}: ${c}`)
  }
  // Blinking needs no keyframes. Somewhere in four seconds the eyes close.
  await page.locator('.mt-bar', { hasText: 'closed' }).click()
  await page.locator('.inspector summary', { hasText: 'Talking' }).click()
  await page.getByLabel('Blink by itself').check()
  if (process.env.SHOT) await page.locator('.poses').scrollIntoViewIfNeeded().then(() => page.screenshot({ path: process.env.SHOT.replace('.png', '2.png') }))
  const blinks = await t.export('mp4')
  let shut = 0
  for (let s = 0; s < 4; s += 0.05) if (Math.max(...t.pixel(blinks, s)) < 30) shut++
  assert.ok(shut >= 1 && shut < 12, 'blinks: ' + shut)
  console.log('Vowels at three pitches, drawn mouth, changing pictures, blinking, export')
})
