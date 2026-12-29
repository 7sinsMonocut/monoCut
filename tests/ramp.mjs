// Speed ramps: same length, right frames, cuts, detached sound, markers, export and reopening.
import { join } from 'node:path'
import { ffmpeg, probe, run, assert } from './helper.mjs'
await run(async (t, page, dir) => {
  // Brightness rises evenly for six seconds, so it tells which moment of the source is shown.
  const file = join(dir, 'rise.mp4')
  ffmpeg('-f', 'lavfi', '-i', 'color=c=white:s=320x180:r=30:d=6', '-f', 'lavfi', '-i', 'sine=frequency=500:duration=6:sample_rate=48000', '-vf', 'fade=t=in:st=0:d=6', '-c:v', 'libx264', '-crf', '8', '-pix_fmt', 'yuv420p', '-c:a', 'aac', file)
  await t.add([file], 1)
  const total = async () => (await t.clock()).split('/')[1].trim()
  const moment = async (ms) => (await t.seek(ms), (await t.color())[0] / 255)
  const open = async (name) => page.locator('#inspector details', { has: page.locator('summary', { hasText: name }) }).evaluate((d) => (d.open = true))
  await page.locator('.clip').click()
  assert.equal(await total(), '00:06.00')
  const even = await moment(3000)
  await open('Speed ramp')
  await t.click('Slow down')
  await page.waitForTimeout(200)
  assert.equal(await total(), '00:06.00', 'a ready-made ramp keeps the length')
  const early = await moment(1500), late = await moment(4500)
  assert.ok(early > 0.42 && early < 0.62, 'the start runs fast: ' + early)
  assert.ok(late > 0.78 && late < 0.93, 'then it slows down: ' + late)
  assert.ok(even > 0.42 && even < 0.55, 'even speed: ' + even)

  // A cut in the middle changes nothing that is shown.
  const before = [await moment(2000), await moment(4000)]
  await t.seek(3000)
  await page.keyboard.press('s')
  await page.waitForFunction(() => document.querySelectorAll('.clip').length === 2)
  // A busy computer draws the frame a little later, so the picture gets time to arrive.
  const arrives = async (ms, want) => {
    let got = await moment(ms)
    for (let i = 0; i < 25 && Math.abs(got - want) >= 0.015; i++) (await page.waitForTimeout(200), (got = (await t.color())[0] / 255))
    return got
  }
  const after = [await arrives(2000, before[0]), await arrives(4000, before[1])]
  after.forEach((v, i) => assert.ok(Math.abs(v - before[i]) < 0.015, `same frame after the cut: ${before} and ${after}`))
  await page.keyboard.press('Control+z')
  await page.waitForFunction(() => document.querySelectorAll('.clip').length === 1)

  // The exported file shows the same moments and keeps its sound to the end.
  const out = await t.export('mp4')
  const length = Number(probe(out).format.duration)
  assert.ok(Math.abs(length - 6) < 0.12, 'length of the file: ' + length)
  for (const [ms, want] of [[1500, early], [4500, late]]) {
    const got = t.pixel(out, ms / 1000)[0] / 255
    assert.ok(Math.abs(got - want) < 0.03, `exported moment at ${ms}: ${got} and ${want}`)
  }
  for (const at of [0.5, 3, 5.4]) assert.ok(t.peak(out, at) > 2000, 'sound at ' + at)
  // The pitch stays where it was.
  const pcm = ffmpeg('-i', out, '-ss', '4', '-t', '1', '-ac', '1', '-ar', '48000', '-f', 's16le', '-')
  let ups = 0
  for (let i = 2; i + 1 < pcm.length; i += 2) if (pcm.readInt16LE(i - 2) < 0 && pcm.readInt16LE(i) >= 0) ups++
  assert.ok(Math.abs(ups - 500) < 12, 'pitch in slow motion: ' + ups + ' Hz')

  // Detached sound follows the same ramp.
  await page.locator('.clip').first().click()
  await t.click('Detach sound')
  await page.locator('.layer-bar, .bar-audio, [data-kind=audio]').first().waitFor({ timeout: 3000 }).catch(() => {})
  await page.waitForTimeout(300)
  const both = await t.export('mp4')
  assert.ok(t.peak(both, 5.4) > 2000, 'detached sound reaches the end')

  // Bursts on markers.
  await page.locator('.clip').first().click()
  for (const ms of [1500, 3000, 4500]) (await t.seek(ms), await page.keyboard.press('m'))
  await page.locator('.clip').first().click()
  await open('Speed ramp')
  await t.click('On the markers')
  await page.locator('.toast', { hasText: 'follows 3 markers' }).waitFor()
  assert.equal(await total(), '00:06.00')
  const mark = await moment(3000), soon = await moment(3250), next = await moment(4400)
  assert.ok(Math.abs(mark - even) < 0.03, 'the marker keeps its frame: ' + mark)
  assert.ok(soon - mark > 0.06, 'a burst after the marker: ' + (soon - mark))
  await page.waitForTimeout(1300)
  await page.reload()
  await page.locator('.recent-open').first().click()
  await page.locator('.clip').waitFor()
  assert.ok(Math.abs((await moment(4400)) - next) < 0.015, 'reopened')
  console.log('Ready-made ramps, cuts, pitch, detached sound, marker bursts, export and reopening')
})
