// The recorder inside the Android app: the app records the screen, the editor starts it and takes the file over.
import { readFileSync } from 'node:fs'
import { run, assert } from './helper.mjs'
await run(async (t, page) => {
  const film = readFileSync(t.video('screen', 'blue', { d: 3, s: '180x320' }))
  await page.addInitScript((data) => {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0)), made = []
    const tell = (n) => setTimeout(() => window.monocutScreen({ ms: 0, text: '', ...n }))
    window.asked = []
    delete MediaDevices.prototype.getDisplayMedia
    window.MonoCutScreen = {
      can: () => JSON.stringify({ width: 1080, height: 2400, fps: 120, inner: true, busy: false }),
      start: (wish) => (window.asked.push(JSON.parse(wish)), tell({ t: 'started' })),
      pause: () => tell({ t: (window.still = !window.still) ? 'paused' : 'going' }),
      mark: () => window.asked.push('mark'),
      stop: () => (made.push({ file: '5.mp4', at: Date.now(), ms: 3000, width: 180, height: 320, size: bytes.length, sound: true, marks: [1200] }), tell({ t: 'stopped' })),
      waiting: () => JSON.stringify(made),
      taken: (f) => (window.asked.push(f), made.splice(0)),
    }
    const real = window.fetch
    window.fetch = (url, how) => (url === '/recordings/5.mp4' ? Promise.resolve(new Response(new Blob([bytes], { type: 'video/mp4' }))) : real(url, how))
  }, film.toString('base64'))
  await page.reload()
  await page.locator('.home-card', { hasText: 'Record' }).getByRole('button').click()
  const box = page.locator('dialog')
  await box.locator('.rec-start', { hasText: 'The screen of this phone' }).click()
  await box.getByLabel('Pictures a second').selectOption('120')
  await box.getByLabel('Quality').selectOption('best')
  await box.getByLabel('Sound of games and videos').uncheck()
  await box.getByRole('button', { name: 'Start recording' }).click()
  await box.getByRole('button', { name: 'Pause' }).click()
  await box.getByRole('button', { name: 'Go on' }).click()
  await box.getByRole('button', { name: 'Marker' }).click()
  await box.getByRole('button', { name: 'Stop' }).click()
  const card = page.locator('.rec-take.fresh')
  await card.waitFor()
  assert.match(await card.locator('small').textContent(), /00:03 · 180 × 320 .* 1 marker/)
  const [wish, ...rest] = await page.evaluate(() => window.asked)
  assert.deepEqual([wish.fps, wish.mic, wish.inner, wish.short, Math.round(wish.bits * 100)], [120, true, false, 0 + 1080, 1350])
  assert.deepEqual(rest, ['mark', '5.mp4'], 'the app may delete its copy only after the editor has it')
  await card.getByRole('button', { name: 'Edit in monoCut' }).click()
  await page.waitForFunction(() => document.querySelectorAll('.clip').length === 1)
  assert.equal(await page.locator('.marker-pin').count(), 1)
}, { start: false, viewport: { width: 412, height: 860 }, hasTouch: true, isMobile: true })
