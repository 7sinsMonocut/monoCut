// Presets of Premiere Pro and After Effects, and letter animators: on a clip, on text, in the export and after opening again.
import { run, assert } from './helper.mjs'
import { animationPreset, premierePresets } from './made.mjs'
import { join } from 'node:path'
import { writeFileSync } from 'node:fs'

await run(async (t, page, dir) => {
  const near = (a, b, what, by = 16) => assert.ok(a.every((v, i) => Math.abs(v - b[i]) <= by), `${what}: ${a} instead of ${b}`),
    tab = (name) => page.locator('.shelf-tabs').getByText(name, { exact: true }).click(),
    mine = (name) => page.locator('#shelf .own .card').filter({ has: page.getByText(name, { exact: true }) }).first().click(),
    bright = (left, right) => page.evaluate(async ([a, b]) => {
      await new Promise((r) => setTimeout(r, 250))
      const c = document.querySelector('#monitor'), x = Math.round(a * c.width), w = Math.round((b - a) * c.width), d = c.getContext('2d').getImageData(x, 0, w, c.height).data
      let n = 0, red = 0
      for (let i = 0; i < d.length; i += 4) if (d[i] > 180) n++, d[i + 1] < 90 && red++
      return { n, red }
    }, [left, right])
  await t.add([t.image('a', '0x4080c0'), t.image('b', '0x000000')], 2)

  const premiere = join(dir, 'Two.prfpset'), after = join(dir, 'Letters come.ffx')
  writeFileSync(premiere, premierePresets([
    { name: 'Slow light', type: 0, seconds: 2, parts: [{ match: 'AE.ADBE Opacity', p: { 1: [[0, 0], [2, 100]] } }, { match: 'AE.ADBE Invert', p: {} }] },
    { name: 'Out at the end', type: 2, seconds: 1, parts: [{ match: 'AE.ADBE Opacity', p: { 1: [[0, 100], [1, 0]] } }] },
  ]))
  // Letters are red and one after another become as they are, from left to right.
  writeFileSync(after, animationPreset([[['ADBE Text Properties', 'ADBE Text Animators', 'ADBE Text Animator'], [
    ['ADBE Text Selectors', [['ADBE Text Selector', [['ADBE Text Percent Start', { keys: [[5, 0], [7, 100]] }]]]]],
    ['ADBE Text Animator Properties', [['ADBE Text Fill Color', [255, 255, 0, 0]]]],
  ]]]))
  await tab('Animations')
  await page.locator('input[type=file][accept*=".prfpset"]').first().setInputFiles([premiere, after])
  for (const name of ['Slow light', 'Out at the end', 'Letters come']) await page.locator('#shelf .own', { hasText: name }).waitFor()

  // Two seconds became the five of the picture.
  await page.locator('.clip').first().click()
  await mine('Slow light')
  await t.seek(2500)
  near(await t.color(), [96, 64, 32], 'half way, with other colors')
  await t.seek(4900)
  near(await t.color(), [189, 125, 63], 'at its end')
  await mine('Out at the end')
  await t.seek(3500)
  near(await t.color(), [191, 127, 63], 'before its last second')
  await t.seek(4500)
  near(await t.color(), [96, 64, 32], 'in its last second')

  // Letters: a preset of After Effects begins with its first key.
  await tab('Text')
  await t.seek(5000)
  await page.locator('.card', { hasText: 'Clean title' }).click()
  await page.getByLabel('Text', { exact: true }).last().fill('HHHHHHHH')
  await tab('Animations')
  await mine('Letters come')
  await page.getByText('Letters come applied').waitFor()
  await t.seek(6000)
  const left = await bright(0, 0.5), right = await bright(0.5, 1)
  assert.ok(left.n > 50 && left.red < left.n * 0.15, 'the first half has its own color: ' + JSON.stringify(left))
  assert.ok(right.n > 50 && right.red > right.n * 0.6, 'the second half is still red: ' + JSON.stringify(right))
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })

  // One of our own on top, changed by hand.
  await page.locator('#shelf .card', { hasText: 'Typewriter' }).first().click()
  await page.getByText('Typewriter added').waitFor()
  await t.seek(5600)
  const half = await bright(0.5, 1)
  assert.equal(half.n, 0, 'the second half is not written yet')
  const panel = page.locator('#inspector details', { hasText: 'Letter animators' }).last()
  if (!(await panel.evaluate((d) => d.open))) await panel.locator('summary').click()
  assert.equal(await panel.locator('.effect-card:not(.step)').count(), 2)
  await panel.locator('.effect-card:not(.step)').nth(1).getByRole('button', { name: 'Remove', exact: true }).first().click()
  assert.equal(await panel.locator('.effect-card:not(.step)').count(), 1)
  assert.ok((await bright(0.5, 1)).n > 50, 'they are back')

  const made = await t.export('mp4')
  near(t.pixel(made, 2.5, '40:40:20:20'), [191, 127, 63], 'the export')
  near(t.pixel(made, 4.5, '40:40:20:20'), [96, 64, 32], 'the end of the picture in the export')
  await page.keyboard.press('Control+s')
  const wait = page.waitForEvent('download')
  await page.getByText('Download project').click()
  const project = join(dir, 'p.monocut')
  await (await wait).saveAs(project)
  await page.keyboard.press('Escape')
  await page.locator('input[type=file][accept*=".monocut"]').first().setInputFiles(project)
  let again
  const good = () => again.n > 50 && again.red > again.n * 0.6
  // Reading the project and its pictures takes longer on a busy computer.
  for (const end = Date.now() + 15000; ; ) {
    await page.waitForTimeout(1000)
    await t.seek(6000)
    again = await bright(0.5, 1)
    if (good() || Date.now() > end) break
  }
  assert.ok(good(), 'after opening it again: ' + JSON.stringify(again))
})
console.log('Presets of Premiere Pro and After Effects, letter animators, keys on other lengths, export')
