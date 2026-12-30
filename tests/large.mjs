// Large videos: the preview plays a light copy, stills and exports read the original, plain cuts go through undrawn, and phones ask their video chip.
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { devices } from 'playwright-core'
import { run, assert, ffmpeg, probe } from './helper.mjs'
const page = await readFile('dist/monoCut.html')
const server = createServer((q, a) => (q.url === '/' ? a.writeHead(200, { 'content-type': 'text/html' }).end(page) : a.writeHead(204).end()))
await new Promise((go) => server.listen(0, '127.0.0.1', go))
const home = `http://127.0.0.1:${server.address().port}/`
const near = (a, b, by = 14) => a.every((v, i) => Math.abs(v - b[i]) <= by)
/** 4K that is another color every half second, with fine lines that a small copy cannot hold. */
function film(dir, name, extra = []) {
  const file = join(dir, name + '.mp4')
  const parts = ['c03030', '30c030', '3030c0', 'c0c030']
  ffmpeg(...parts.flatMap((c) => ['-f', 'lavfi', '-i', `color=0x${c}:s=3840x2160:r=30:d=0.5`]), '-f', 'lavfi', '-i', 'sine=440:d=2:sample_rate=48000',
    '-filter_complex', `${parts.map((_, i) => `[${i}]`).join('')}concat=n=4,drawbox=x=1000:y=0:w=2:h=2160:color=white:t=fill,scale=out_color_matrix=bt709:out_range=tv,setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709[v]`,
    '-map', '[v]', '-map', '4:a', '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '60', '-pix_fmt', 'yuv420p', '-c:a', 'aac', ...extra, file)
  return file
}
/** Keeps every video element of the page, to see what plays. */
const watch = () => {
  window.seen = []
  const real = document.createElement
  document.createElement = function (name, ...r) { const e = real.call(this, name, ...r); if (name === 'video') window.seen.push(e); return e }
}
const sizes = (p) => p.evaluate(() => window.seen.filter((e) => e.src && e.videoWidth).map((e) => e.videoWidth + 'x' + e.videoHeight))

const copies = () => run(async (t, page, dir) => {
  const open = async () => { await page.goto(home); await t.click('Create project') }
  await page.addInitScript(watch)
  await page.addInitScript(() => localStorage.setItem('monocut.settings.json', '{ "playback.lightCopies": "always", "export.format": "mp4", "export.longEdge": 3840 }'))
  await open()
  const file = film(dir, 'big')
  await t.add(file, 1)
  await page.waitForFunction(() => window.seen.some((e) => e.src && e.videoWidth === 1280), undefined, { timeout: 30000 })
  await page.waitForFunction(() => !document.querySelector('#light-note'))
  assert.deepEqual(await sizes(page), ['1280x720'], 'only the copy plays')
  for (const [at, color] of [[250, [192, 48, 48]], [740, [48, 192, 48]], [1250, [48, 48, 192]], [1760, [192, 192, 48]]]) {
    await t.seek(at)
    assert.ok(near(await t.color(0.6, 0.5), color, 24), `the copy shows the same moment at ${at}: ${await t.color(0.6, 0.5)}`)
  }
  // A still comes from the original: its line is two dots wide and white.
  await t.seek(300)
  const wait = page.waitForEvent('download')
  await t.menu('File', 'Save this frame as a picture')
  const still = join(dir, 'still.png')
  await (await wait).saveAs(still)
  const [s] = probe(still).streams
  const line = [...ffmpeg('-i', still, '-vf', `crop=1:1:${Math.round((1000 * s.width) / 3840)}:500`, '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-')]
  assert.equal(s.width, 3840)
  assert.ok(line.every((v) => v > 225), 'sharp line in the still ' + line)
  // The copy stays on the disk and is there at once the next time.
  await open()
  const began = Date.now()
  await t.add(file, 1)
  await page.waitForFunction(() => window.seen.some((e) => e.src && e.videoWidth === 1280))
  assert.ok(Date.now() - began < 9000)
  assert.equal(await page.evaluate(async () => { let n = 0; for await (const _ of (await (await navigator.storage.getDirectory()).getDirectoryHandle('light')).keys()) n++; return n }), 1)
  console.log('Light copies in the preview, originals in stills')
}, { start: false, network: true })

const plain = () => run(async (t, page, dir) => {
  await t.add(film(dir, 'big'), 1)
  await t.seek(1000)
  await page.keyboard.press('s')
  await page.waitForFunction(() => document.querySelectorAll('.clip').length === 2)
  const draws = () => page.evaluate(() => window.drawn)
  await page.evaluate(() => { window.drawn = 0; const real = CanvasRenderingContext2D.prototype.drawImage; CanvasRenderingContext2D.prototype.drawImage = function (...a) { if (this.canvas.width === 3840) window.drawn++; return real.apply(this, a) } })
  const out = await t.export('mp4', { 'Longest side': '3840' }), v = probe(out).streams.find((x) => x.codec_type === 'video')
  assert.deepEqual([v.width, v.height, Number(v.nb_frames)], [3840, 2160, 60])
  assert.ok(Number(v.bit_rate) > 0)
  assert.equal(await draws(), 0, 'no picture was drawn')
  for (const [at, color] of [[0.25, [192, 48, 48]], [0.75, [48, 192, 48]], [1.25, [48, 48, 192]], [1.75, [192, 192, 48]]]) assert.ok(near(t.pixel(out, at, '400:400:2000:900'), color), at + ' ' + t.pixel(out, at, '400:400:2000:900'))
  assert.ok(t.peak(out, 0.5) > 1000, 'with its sound')
  // Anything that is seen has to be drawn.
  await page.locator('.clip').first().click()
  await page.getByLabel('Exposure', { exact: true }).first().evaluate((r) => { r.value = '1'; r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true })) })
  const bright = await t.export('mp4', { 'Longest side': '3840' })
  assert.ok((await draws()) > 0)
  assert.ok(t.pixel(bright, 0.25, '400:400:2000:900')[0] > 215)
  console.log('Plain cuts in 4K go straight from decoder to encoder')
})

const { defaultBrowserType, ...pixel } = devices['Pixel 7']
const chip = (about, expected) => run(async (t, page) => {
  await page.addInitScript(({ memory, top }) => {
    Object.defineProperty(Navigator.prototype, 'deviceMemory', { get: () => memory })
    Object.defineProperty(Navigator.prototype, 'hardwareConcurrency', { get: () => 8 })
    // This computer has no video chip for the browser, so its own encoder plays that part.
    const real = VideoEncoder.isConfigSupported, set = VideoEncoder.prototype.configure
    window.tries = 0
    VideoEncoder.isConfigSupported = async (c) => (c.hardwareAcceleration !== 'prefer-hardware' ? real.call(VideoEncoder, c) : { supported: c.codec.startsWith('avc') && c.width <= top, config: c })
    VideoEncoder.prototype.configure = function (c) { window.tries++; return set.call(this, { ...c, hardwareAcceleration: 'no-preference' }) }
  }, about)
  const offered = async () => {
    await page.reload()
    await t.click('Create project')
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('monocut.encoder') ?? '{"trying":1}').trying === undefined, undefined, { timeout: 20000 })
    await page.waitForTimeout(300)
    await t.add(t.video('small', 'red', { s: '640x360' }), 1)
    await t.click('Export')
    // Small devices start in low power, which has one size only.
    if (about.memory < 5) await page.getByRole('dialog').getByLabel('Low power').uncheck()
    await page.getByLabel('Longest side').waitFor()
    return (await page.getByLabel('Longest side').locator('option').allInnerTexts()).at(-1)
  }
  assert.equal(await offered(), expected)
  assert.ok((await page.evaluate(() => window.tries)) > 0)
  assert.equal(await offered(), expected)
  assert.equal(await page.evaluate(() => window.tries), 0, 'the chip is asked once')
}, { start: false, ...pixel })
const phones = async () => {
  await chip({ memory: 8, top: 3840 }, '3840 px (4K)')
  await chip({ memory: 8, top: 1920 }, '1920 px')
  await chip({ memory: 2, top: 3840 }, '1920 px')
  console.log('Phones offer what their video chip makes')
}
const parts = { copies, plain, phones }, only = process.argv.slice(2)
try {
  await Promise.all((only.length ? only : Object.keys(parts)).map((n) => parts[n]()))
} finally {
  server.close()
}
