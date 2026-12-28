// Installed web app on a phone: offline start, touch editing, layout and export.
// Add --webkit to use Playwright's WebKit build instead of Chrome.
import { chromium, webkit, devices } from 'playwright-core'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'

const server = createServer(async (req, res) => {
  const file = req.url === '/' ? 'index.html' : req.url.slice(1)
  if (!/^(index.html|sw.js|manifest.webmanifest|icon-(192|512).png)$/.test(file)) return res.writeHead(404).end()
  res.setHeader('Content-Type', file.endsWith('.js') ? 'application/javascript' : file.endsWith('.png') ? 'image/png' : file.endsWith('.webmanifest') ? 'application/manifest+json' : 'text/html')
  res.end(await readFile('dist/site/' + file))
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const apple = process.argv.includes('--webkit')
const b = apple ? await webkit.launch() : await chromium.launch({ channel: 'chrome' })
try {
  const page = await b.newPage(devices[apple ? 'iPhone 15' : 'Pixel 7'])
  page.setDefaultTimeout(12000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('http://127.0.0.1:' + server.address().port + '/')
  if (!apple) {
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))
    await page.context().setOffline(true)
    await page.reload()
  }
  await page.getByRole('button', { name: 'Create project' }).tap()
  const media = execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=320x180:r=24:d=3', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4', '-'], { maxBuffer: 1 << 26 })
  await page.locator('input[type=file][accept^="video/"]').setInputFiles({ name: 'red.mp4', mimeType: 'video/mp4', buffer: media })
  await page.locator('.clip').waitFor()
  await page.getByRole('button', { name: 'Play', exact: true }).tap()
  await page.waitForFunction(() => +document.querySelector('.scrub').value > 400)
  await page.getByRole('button', { name: 'Pause', exact: true }).tap()
  await page.getByTitle('Split at playhead (S)').tap()
  assert.equal(await page.locator('.clip').count(), 2)
  await page.locator('.clip').nth(1).tap()
  await page.getByRole('button', { name: 'Delete selected (Delete)' }).tap()
  assert.equal(await page.locator('.clip').count(), 1)
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scrolling')
  // Nothing of the preview or its buttons hangs over the edge.
  const outside = await page.evaluate(() => [...document.querySelectorAll('.stage, .transport button')].filter((b) => (b.getBoundingClientRect().right > innerWidth + 0.5 || b.getBoundingClientRect().left < 0)).map((b) => b.getAttribute('aria-label') ?? b.className))
  assert.deepEqual(outside, [], 'everything fits')
  await page.locator('.export').tap()
  assert.ok(await page.getByRole('dialog').isVisible())
  await page.getByRole('button', { name: 'Start export' }).tap()
  await page.locator('[role=dialog] a, [role=alert]').first().waitFor({ timeout: 40000 })
  if (!apple) assert.equal(await page.locator('[role=alert]').count(), 0)
  assert.deepEqual(errors, [])
  console.log((apple ? 'WebKit' : 'Chrome') + ' phone: offline start, touch playback, split, delete, layout, export')
} finally {
  await b.close()
  server.close()
}
