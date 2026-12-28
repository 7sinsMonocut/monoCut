// The lyric bar and skyline layout: picture, sound picture, color split, words, reopening and export. Then the tape sound.
import { run, assert, ffmpeg, probe } from './helper.mjs'
import { join } from 'node:path'
await run(async (t, page, dir) => {
  const song = join(dir, 'song.wav'), art = join(dir, 'art.png')
  // Stripes show both blur and split; the sound has strong single notes, so towers must appear.
  ffmpeg('-f', 'lavfi', '-i', 'color=c=white:s=960x540', '-vf', "geq=lum='if(gt(mod(X,48),23),235,16)':cb=128:cr=128", '-frames:v', '1', art)
  ffmpeg('-f', 'lavfi', '-i', "aevalsrc='0.3*sin(2*PI*120*t)+0.25*sin(2*PI*1500*t)+0.12*sin(2*PI*9000*t)':d=5.6:s=48000", song)
  await t.click('Music video')
  const pick = async (label, file) => {
    const [c] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: label }).click()])
    await c.setFiles(file)
  }
  await pick(/Choose a song/, song)
  await page.getByLabel('Lyrics').waitFor()
  await pick(/Choose a picture|Change the picture/, art)
  await page.getByLabel('Title', { exact: true }).fill('Night drive')
  await page.getByLabel('Artist').fill('Test band')
  await page.getByLabel('Lyrics').fill('First line of words\nA second line that is so much longer than the others that it has to be made smaller to fit into the bar')
  const choice = (label) => page.locator('dialog label', { hasText: label }).first().locator('select')
  await choice('Layout').selectOption('skyline')
  assert.equal(await choice('Sound').inputValue(), 'nightcore', 'the layout brings its sound')
  assert.equal(await page.getByLabel('Speed', { exact: true }).inputValue(), '1.12')
  await page.getByLabel('Speed', { exact: true }).fill('1.4')
  await page.getByLabel('Speed', { exact: true }).press('Tab')
  await t.click('Build the music video')
  await page.locator('dialog').first().waitFor({ state: 'hidden', timeout: 25000 })
  await page.locator('.clip').waitFor()
  assert.match(await t.clock(), /00:04\.0\d$/, 'length follows the chosen speed')
  assert.equal(await page.locator('.mt-bar-text').count(), 4, 'two lines, artist and title')

  const look = async (canvasOnly) => {
    const { data, w, h } = await page.locator('#monitor').evaluate((c) => ({ w: c.width, h: c.height, data: [...c.getContext('2d').getImageData(0, 0, c.width, c.height).data] }))
    const at = (x, y) => { const i = (Math.floor(y * h) * w + Math.floor(x * w)) * 4; return data.slice(i, i + 3) }
    const row = (y) => Array.from({ length: w }, (_, x) => at(x / w + 1e-6, y))
    return { w, h, at, row }
  }
  const check = async (where) => {
    // Paused pictures use the sound at the playhead, which arrives a moment later.
    await t.seek(2000)
    await page.waitForTimeout(1200)
    const v = await look()
    const spread = (cells) => Math.max(...cells.map((c) => c[1])) - Math.min(...cells.map((c) => c[1]))
    assert.ok(spread(v.row(0.012)) < 120, where + ': the bar is blurred: ' + spread(v.row(0.012)))
    assert.ok(spread(v.row(0.4)) > 180, where + ': the picture is sharp')
    const fringe = v.row(0.4).filter((c) => Math.abs(c[0] - c[2]) > 40).length
    assert.ok(fringe > 6, where + ': red and cyan edges: ' + fringe)
    assert.ok(v.row(0.4).every((c) => Math.abs(c[1] - c[2]) < 30), where + ': green and blue stay together')
    const body = v.at(0.3, 0.985)
    assert.ok(Math.max(...body) < 90, where + ': dark body: ' + body)
    // The outline of the skyline: first dark run from the top in each column of the lower half.
    const tops = Array.from({ length: 60 }, (_, i) => { const x = (i + 0.5) / 60; for (let y = 0.5; y < 1; y += 0.004) if ([0, 0.01, 0.02, 0.03].every((d) => { const c = v.at(x, Math.min(0.995, y + d)); return Math.max(...c) < 90 && c[2] > c[0] + 12 })) return y; return 1 })
    assert.ok(Math.min(...tops) < 0.86, where + ': a note raises a tower: ' + Math.min(...tops))
    const uneven = tops.slice(0, 30).reduce((n, y, i) => n + Math.abs(y - tops[59 - i]), 0) / 30
    assert.ok(uneven < 0.03, where + ': mirrored: ' + uneven)
  }
  await check('built')
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })
  assert.equal(await page.getByText('could not be autosaved').count(), 0)
  await page.waitForTimeout(1500)
  await page.reload()
  await page.getByText('Night drive - Test band').first().click()
  await page.locator('.clip').waitFor()
  await check('reopened')

  const file = await t.export('webm')
  assert.ok(Math.abs(Number(probe(file).format.duration) - 4) < 0.15)
  const dark = t.pixel(file, 2, 'iw*0.1:ih*0.02:iw*0.25:ih*0.975')
  assert.ok(Math.max(...dark) < 90 && dark[2] > dark[0], 'skyline body in the export: ' + dark)

  // Tape sound on the same recording: dull top, extra noise, still loud.
  const band = (wav, hz, filter = `bandpass=f=${hz}:width_type=q:w=8`) => {
    const pcm = ffmpeg('-i', wav, '-ss', '1', '-t', '1', '-ac', '1', '-af', filter, '-ar', '48000', '-f', 's16le', '-')
    let e = 0
    for (let i = 0; i < pcm.length; i += 2) e += pcm.readInt16LE(i) ** 2
    return 10 * Math.log10(e / (pcm.length / 2) + 1e-9)
  }
  await page.locator('.mt-sound .mt-bar').first().click()
  await page.getByLabel('Sound preset').selectOption('normal')
  const plain = await t.export('wav')
  await page.getByLabel('Sound preset').selectOption('lofi')
  await page.waitForTimeout(300)
  const tape = await t.export('wav')
  assert.ok(band(tape, 120 * 0.92) > band(tape, 180), 'slower tape is lower')
  const drop = band(plain, 9000) - band(tape, 9000 * 0.92),
    kept = band(plain, 120) - band(tape, 120 * 0.92)
  assert.ok(drop > kept + 12, `treble is gone, bass is not: ${drop.toFixed(1)} dB and ${kept.toFixed(1)} dB`)
  await t.set('Vinyl crackle value', 100)
  const dusty = await t.export('wav')
  await t.set('Vinyl crackle value', 0)
  const clean = await t.export('wav')
  const top = Array(4).fill('highpass=f=15000').join()
  assert.ok(band(dusty, 0, top) > band(clean, 0, top) + 6, `dust: ${band(dusty, 0, top)} and ${band(clean, 0, top)}`)
  console.log('Lyric bar, split colors, skyline, reopening, export and tape sound')
})
