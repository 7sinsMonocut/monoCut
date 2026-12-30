// Shared setup for browser checks: synthetic media, one page of the offline build, small shortcuts.
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

export { assert }
export const ffmpeg = (...args) => execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...args], { maxBuffer: 1 << 28 })
export const probe = (file) => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file]))

export async function run(work, { viewport = { width: 1440, height: 860 }, start = true, network = false, args = [], /** Messages of the browser that belong to the test. */ expected, ...context } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'monocut-'))
  const browser = await chromium.launch({ ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }), args: [...(process.env.CHROME_ARGS || '').split(' ').filter(Boolean), ...args] })
  const errors = []
  let page
  try {
    const ctx = await browser.newContext({ viewport, ...context })
    // LOOK=glass runs any check in the other look of the interface.
    if (process.env.LOOK) await ctx.addInitScript((look) => localStorage.getItem('monocut.settings.json') ?? localStorage.setItem('monocut.settings.json', JSON.stringify({ 'interface.look': look })), process.env.LOOK)
    page = await ctx.newPage()
    page.setDefaultTimeout(12000)
    page.on('pageerror', (e) => errors.push(e.stack || e.message))
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
    if (!network) page.on('request', (r) => r.url().startsWith('http') && errors.push('Unexpected network request ' + r.url()))
    const t = tools(page, dir)
    await page.goto(pathToFileURL(resolve('dist/monoCut.html')).href)
    if (start) await t.click('Create project')
    await work(t, page, dir)
    assert.deepEqual(errors.filter((e) => !expected?.test(e)), [])
  } catch (error) {
    if (page && process.env.SHOT) await page.screenshot({ path: process.env.SHOT }).catch(() => {})
    if (errors.length) console.error('Page errors:\n' + errors.join('\n'))
    throw error
  } finally {
    await browser.close()
    await rm(dir, { recursive: true, force: true })
  }
}

function tools(page, dir) {
  const t = {
    async menu(bar, item) {
      await page.locator('.menu-bar').getByRole('menuitem', { name: bar, exact: true }).click()
      await page.locator('.drop-menu button', { hasText: item }).click()
    },
    click: (name) => page.getByRole('button', { name, exact: true }).first().click(),
    /** Solid color clip with a tone, or silent when `tone` is 0. */
    video(name, color, { tone = 440, d = 2, s = '320x180', r = 24 } = {}) {
      const file = join(dir, name + '.mp4')
      ffmpeg('-f', 'lavfi', '-i', `color=c=${color}:s=${s}:r=${r}:d=${d}`,
        ...(tone ? ['-f', 'lavfi', '-i', `sine=frequency=${tone}:duration=${d}:sample_rate=48000`, '-c:a', 'aac'] : []),
        '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', file)
      return file
    },
    image(name, color, s = '320x180') {
      const file = join(dir, name + '.png')
      ffmpeg('-f', 'lavfi', '-i', `color=c=${color}:s=${s}`, '-frames:v', '1', file)
      return file
    },
    /** Click something that asks for a file, and choose from the computer even when the project offers its own media. */
    async pick(click, files) {
      const event = page.waitForEvent('filechooser'), other = page.getByRole('button', { name: 'From your computer…' })
      await click()
      if ((await Promise.race([event.then(() => 1), other.waitFor().then(() => 2, () => 1)])) === 2) await other.click()
      await (await event).setFiles(files)
    },
    async add(files, count) {
      await page.locator('input[type=file][accept^="video/"]').setInputFiles(files)
      if (count) await page.waitForFunction((n) => document.querySelectorAll('.clip').length === n, count)
    },
    seek: (ms) => page.locator('.scrub').evaluate((r, ms) => {
      r.value = String(ms)
      r.dispatchEvent(new Event('input', { bubbles: true }))
    }, ms),
    async set(label, value) {
      const field = page.getByLabel(label, { exact: true }).first()
      await field.fill(String(value))
      await field.press('Tab')
    },
    clock: () => page.locator('.clock').innerText(),
    /** Average color of the preview once it has settled. */
    async color(x = 0.5, y = 0.5) {
      await page.waitForTimeout(250)
      return page.locator('#monitor').evaluate((c, [x, y]) => [...c.getContext('2d').getImageData(Math.floor(c.width * x), Math.floor(c.height * y), 1, 1).data].slice(0, 3), [x, y])
    },
    async export(format, options = {}) {
      await t.click('Export')
      await page.getByLabel('Format').selectOption(format)
      for (const [label, value] of Object.entries(options)) await page.locator('[role=dialog] label', { hasText: label }).locator('select').selectOption(value)
      await t.click('Start export')
      await page.locator('[role=dialog] a, [role=alert]').first().waitFor({ timeout: 45000 })
      assert.equal((await page.locator('[role=alert]').allTextContents()).join(), '')
      const wait = page.waitForEvent('download')
      await page.getByText('Download video').click()
      const file = join(dir, `out-${Date.now()}.${format}`)
      await (await wait).saveAs(file)
      await t.click('Close')
      return file
    },
    /** One averaged RGB pixel of a file at a time in seconds. */
    pixel: (file, at, area = '') => [...ffmpeg('-i', file, '-ss', String(at), '-frames:v', '1', '-vf', (area ? `crop=${area},` : '') + 'scale=1:1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-')],
    peak(file, at, d = 0.4) {
      const pcm = ffmpeg('-i', file, '-ss', String(at), '-t', String(d), '-ac', '1', '-f', 's16le', '-')
      let peak = 0
      for (let i = 0; i + 1 < pcm.length; i += 2) peak = Math.max(peak, Math.abs(pcm.readInt16LE(i)))
      return peak
    },
  }
  return t
}
