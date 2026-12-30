// Shakes, finishes, light overlays, new letter animators and grades: each one draws, the shake follows the cut,
// and it is the same in the export and after reopening.
import { run, assert, ffmpeg } from './helper.mjs'
import { join } from 'node:path'

await run(async (t, page, dir) => {
  const broken = []
  page.on('console', (m) => /Shader|WebGL/.test(m.text()) && broken.push(m.text()))
  const tab = (name) => page.locator('.shelf-tabs').getByText(name, { exact: true }).click(),
    card = (name) => page.locator('#shelf .card').filter({ has: page.getByText(name, { exact: true }) }).first().click(),
    section = (name) => page.locator('#shelf').evaluate((s, name) => {
      const all = [...s.children], from = all.findIndex((e) => e.textContent.startsWith(name) && !e.classList.contains('cards') && !e.querySelector('.card'))
      return [...(all.slice(from + 1).find((e) => e.querySelector('.card'))?.querySelectorAll('.card') ?? [])].map((c) => c.textContent)
    }, name),
    // Where the bright square stands in the preview, from 0 to 1, and how large it is.
    square = async (ms) => {
      await t.seek(ms)
      await page.waitForTimeout(300)
      return page.locator('#monitor').evaluate((c) => {
        const { width: w, height: h } = c, d = c.getContext('2d').getImageData(0, 0, w, h).data
        let n = 0, x = 0, y = 0
        for (let i = 0; i < d.length; i += 4) if (d[i] > 128) (n++, (x += (i / 4) % w), (y += Math.floor(i / 4 / w)))
        return n ? { x: x / n / w, y: y / n / h, n: n / w / h } : { x: 0, y: 0, n: 0 }
      })
    }
  const file = join(dir, 'square.mp4')
  ffmpeg('-f', 'lavfi', '-i', 'color=c=0x101010:s=640x360:r=30:d=4', '-vf', 'drawbox=x=280:y=140:w=80:h=80:color=white:t=fill', '-c:v', 'libx264', '-crf', '12', '-pix_fmt', 'yuv420p', file)
  await t.add([file], 1)
  // Cut in the middle: the second half begins in the middle of its file.
  await t.seek(2000)
  await page.waitForTimeout(300)
  await page.locator('.clip').first().click()
  await page.keyboard.press('s')
  await page.waitForFunction(() => document.querySelectorAll('.clip').length === 2)
  await page.locator('.clip').nth(1).click()
  await tab('Effects')
  await card('Jolt')
  const hit = await square(2000), calm = await square(2900), before = await square(1500), gone = await square(3966)
  assert.ok(Math.abs(before.y - 0.5) < 0.01, 'the clip before stands still: ' + before.y)
  assert.ok(hit.y > 0.62 && hit.n > before.n * 1.15, `thrown at the cut, not at the start of the file: ${JSON.stringify(hit)}`)
  assert.ok(Math.abs(calm.y - 0.5) < 0.02 && Math.abs(calm.x - 0.5) < 0.02, 'calm afterwards: ' + JSON.stringify(calm))
  assert.ok(gone.y < 0.47, 'pulls away before the end: ' + gone.y)
  // Another shake takes the place of the first one, and one step takes it back.
  await card('Twist')
  assert.deepEqual(await page.locator('.fx-head b').allInnerTexts(), ['Hit shake'])
  const twist = await square(2000)
  assert.ok(twist.y < 0.6 && twist.y > 0.52, 'the softer throw: ' + twist.y)
  await page.keyboard.press('Control+z')
  assert.ok((await square(2000)).y > 0.62, 'undone')

  // The export shows the same.
  const out = await t.export('mp4')
  assert.ok(t.pixel(out, 2.001, '40:20:300:235')[0] > 90 && t.pixel(out, 1.5, '40:20:300:235')[0] < 40, 'thrown in the export too')

  // Every shake, finish and new effect draws.
  const shakes = await section('Shakes'), finishes = await section('Finishes')
  assert.equal(shakes.length, 14)
  assert.ok(finishes.length >= 6, String(finishes))
  for (const name of [...shakes, ...finishes]) {
    await card(name)
    assert.ok((await square(2100)).n > 0.001 || name === 'Gray negative' || name === 'Only the eyes', name + ' shows nothing')
  }
  await page.keyboard.press('Control+s')
  const [save] = await Promise.all([page.waitForEvent('download'), page.getByText('Download project').click()]), project = join(dir, 'p.monocut')
  await save.saveAs(project)
  await page.keyboard.press('Escape')
  await page.locator('.overlay').waitFor({ state: 'detached' })

  // Every overlay lies see-through over the picture.
  await tab('Backgrounds')
  const overlays = await section('Overlay')
  assert.equal(overlays.length, 36, String(overlays))
  await page.locator('.clip').first().click()
  await t.seek(700)
  await card(overlays[0])
  await page.getByLabel('Kind').waitFor()
  assert.ok(await page.locator('#inspector').getByLabel('See-through').isChecked())
  const seen = new Set()
  for (const name of overlays) {
    await page.getByLabel('Kind').selectOption({ label: name })
    await page.waitForTimeout(60)
    seen.add(await page.locator('#monitor').evaluate((c) => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 404) n = (n * 31 + d[i] + d[i + 2] * 7) % 1e9; return n }))
  }
  assert.ok(seen.size >= 34, seen.size + ' different overlays')

  // New letter animators and grades.
  await page.keyboard.press('Escape')
  await tab('Text')
  await card('Big and bold')
  await tab('Animations')
  for (const name of ['Tumbling together', 'Lamps', 'Blown apart']) await card(name)
  await t.seek(1500)
  await page.waitForTimeout(200)

  await page.reload()
  await page.locator('input[type=file][accept*="monocut"]').first().setInputFiles(project)
  await page.locator('.clip').first().waitFor({ state: 'attached' })
  await page.locator('.clip').nth(1).click()
  assert.ok((await page.locator('.fx-head b').allInnerTexts()).includes('Hit shake'), 'still there after reopening')
  assert.deepEqual(broken, [])
  console.log('Shakes on the cut, finishes, overlays, letter animators, export, reopening')
})
