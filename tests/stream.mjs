// The avatar in a window of its own: one plain color, led by the mouse, keys and a voice, while the project stays as it is.
import { run, assert } from './helper.mjs'

await run(async (t, page) => {
  const box = page.locator('#inspector')
  await page.locator('.shelf-tabs').getByText('Avatar', { exact: true }).click()
  await page.locator('#shelf .card', { hasText: 'Yuki' }).click()
  await page.locator('.mt-bar', { hasText: 'Yuki' }).waitFor()
  const saved = () => page.locator('.mt-bar').count()
  // A voice that can be switched on and off stands in for the microphone.
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const c = new AudioContext(), o = c.createOscillator(), g = (globalThis.voice = c.createGain()), out = c.createMediaStreamDestination()
      g.gain.value = 0
      o.connect(g).connect(out)
      o.start()
      return out.stream
    }
  })
  const start = async (voice) => {
    await t.menu('Clip', 'Avatar window for streaming')
    await page.getByLabel('Background').selectOption('#00ff00')
    await page.getByLabel('Move the mouth with my voice').setChecked(voice)
    const wait = page.waitForEvent('popup')
    await t.click('Open')
    const win = await wait
    await win.locator('canvas').waitFor()
    await win.waitForTimeout(500)
    return win
  }
  const look = (win) => win.locator('canvas').evaluate((c) => {
    const s = c.ownerDocument.createElement('canvas'); s.width = 160; s.height = 90
    const x = s.getContext('2d', { willReadFrequently: true }); x.drawImage(c, 0, 0, 160, 90)
    return [...x.getImageData(0, 0, 160, 90).data]
  })
  const plain = (p, i) => p[i] < 12 && p[i + 1] > 243 && p[i + 2] < 12
  const body = (p) => { let n = 0; for (let i = 0; i < p.length; i += 4) n += !plain(p, i); return n }
  /** Where the character is, left to right, in the rows of the head. */
  const middle = (p) => { let n = 0, sum = 0; for (let y = 8; y < 40; y++) for (let x = 0; x < 160; x++) if (!plain(p, (y * 160 + x) * 4)) (n++, sum += x); return sum / n }
  const apart = (a, b) => a.reduce((n, v, i) => n + Math.abs(v - b[i]), 0) / a.length

  let win = await start(false)
  const size = win.viewportSize() ?? await win.evaluate(() => ({ width: innerWidth, height: innerHeight }))
  const first = await look(win)
  assert.ok(plain(first, 0) && plain(first, 159 * 4), 'plain color in the corners: ' + first.slice(0, 4))
  assert.ok(body(first) > 1500 && body(first) < 9000, 'the character is there: ' + body(first))
  assert.equal(await win.locator('body > *').count(), 1, 'nothing else in the window')
  // The head follows the mouse to both sides.
  const go = async (x) => { for (let i = 0; i < 12; i++) (await win.mouse.move(size.width * x, size.height / 2 + (i % 2)), await win.waitForTimeout(60)); return look(win) }
  const left = await go(0.02), right = await go(0.98)
  assert.ok(middle(right) - middle(left) > 1, `head to the mouse: ${middle(left)} ${middle(right)}`)
  await go(0.5)
  // Arms up covers more of the picture. A second gesture breaks the first one off, and both end at rest.
  const calm = body(await look(win))
  const press = async (name) => win.keyboard.press((await page.locator('.recording.stream .live-keys button', { hasText: name }).first().locator('kbd').innerText()).toLowerCase())
  await press('Cheer')
  await win.waitForTimeout(800)
  const up = body(await look(win))
  if (process.env.SHOT) await win.screenshot({ path: process.env.SHOT.replace('.png', '-up.png') })
  assert.ok(Math.abs(up - calm) > 60, `a gesture by key: ${calm} ${up}`)
  await press('Wave')
  await win.waitForTimeout(3300)
  const after = body(await look(win))
  assert.ok(Math.abs(after - calm) < Math.max(60, Math.abs(up - calm) / 2), `back at rest: ${calm} ${after}`)
  // Buttons in the editor do the same.
  const before = await look(win)
  await page.locator('.recording.stream .live-keys button', { hasText: 'Angry' }).click()
  await win.waitForTimeout(500)
  assert.ok(apart(await look(win), before) > 0.05, 'a mood from the editor')
  if (process.env.SHOT) await win.screenshot({ path: process.env.SHOT })
  await win.close()
  await page.locator('.recording').waitFor({ state: 'detached' })

  // Nothing of it is in the project.
  await box.locator('details', { has: page.locator('summary', { hasText: 'Head and body' }) }).first().evaluate((d) => (d.open = true))
  assert.equal(Number(await box.getByLabel('Head turn value', { exact: true }).inputValue()), 0)
  assert.equal(await page.locator('.mt-bar .key, .mt-bar .diamond').count(), 0)
  assert.equal(await saved(), 1)

  // With a voice the mouth opens, and closes when it is quiet.
  win = await start(true)
  const mouth = async () => {
    // The largest difference around the mouth against a quiet moment, over a few pictures.
    const q = await look(win)
    return q.filter((_, i) => { const x = (i >> 2) % 160, y = Math.floor((i >> 2) / 160); return x > 70 && x < 90 && y > 30 && y < 52 })
  }
  const quiet = await mouth(), idle = apart(await mouth(), quiet)
  await page.evaluate(() => (globalThis.voice.gain.value = 0.5))
  await win.waitForTimeout(500)
  const loud = apart(await mouth(), quiet)
  assert.ok(loud > 1 && loud > idle * 2, `mouth: ${idle} ${loud}`)
  await t.click('Stop')
  if (!win.isClosed()) await win.waitForEvent('close')
  assert.equal(await page.locator('.recording').count(), 0)
  console.log('Own window, plain color, mouse, keys, buttons, voice, project unchanged')
})
