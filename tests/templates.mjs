// Templates of other editors in an open project: a graphic of After Effects, a pack of Fusion and a grade. Their words
// and colors from outside, copies of their own, undo, export and saving.
import { run, assert } from './helper.mjs'
import { afterEffects, EFFECT, gradeStill, JOINS, packed, TITLE } from './made.mjs'
import { join } from 'node:path'
import { readFileSync, writeFileSync } from 'node:fs'

await run(async (t, page, dir) => {
  const near = (a, b, what, by = 16) => assert.ok(a.every((v, i) => Math.abs(v - b[i]) <= by), `${what}: ${a} instead of ${b}`),
    go = async (button) => { await page.getByRole('heading', { name: 'What came over' }).waitFor(); const text = await page.locator('.came-over').innerText(); await page.getByRole('button', { name: button }).click(); return text },
    green = (left, right) => page.evaluate(async ([a, b]) => {
      await new Promise((r) => setTimeout(r, 250))
      const c = document.querySelector('#monitor'), x = Math.round(a * c.width), w = Math.round((b - a) * c.width), d = c.getContext('2d').getImageData(x, 0, w, c.height).data
      let n = 0
      for (let i = 0; i < d.length; i += 4) if (d[i + 1] > 150 && d[i] < 100 && d[i + 2] < 100) n++
      return n
    }, [left, right])
  await t.add([t.image('a', '0x808080'), t.image('b', '0x808080')], 2)

  // A graphic of After Effects, packed twice: a pink area and a word.
  const at = (...more) => ['ADBE Transform Group', more], comp = afterEffects([
    { id: 1, solid: 'Pink', color: '#e04090', w: 640, h: 100 },
    { id: 9, comp: 'Lower part', w: 640, h: 360, fps: 25, seconds: 3, layers: [
      { id: 1, name: 'Name', kind: 'text', out: 3, props: [['ADBE Text Properties', [['ADBE Text Document', { words: 'NAME', font: 'Arial-Black', size: 60 }]]], at(['ADBE Anchor Point', [0, 0, 0]], ['ADBE Position', [320, 60, 0]])] },
      { id: 2, name: 'Area', source: 1, out: 3, props: [at(['ADBE Anchor Point', [0.5, 0.5, 0]], ['ADBE Position', [320, 310, 0]])] },
    ] },
  ])
  const inner = readFileSync(packed(dir, 'inner.zip', new Map([['part.aep', comp]])))
  const graphic = packed(dir, 'Lower.mogrt', new Map([['definition.json', JSON.stringify({ capsuleName: 'Lower part', clientControls: [] })], ['project.aegraphic', inner]]))
  await t.seek(1000)
  await t.add([graphic])
  await page.getByText('“Lower part” added').waitFor()
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })
  await t.seek(2000)
  near(await t.color(0.5, 0.86), [224, 64, 144], 'the pink area')
  near(await t.color(0.5, 0.5), [128, 128, 128], 'the video is seen through it')
  await t.seek(4500)
  near(await t.color(0.5, 0.86), [128, 128, 128], 'after its end')
  await t.seek(2000)

  // Its colors and words from outside.
  const pinkAt = page.getByLabel('Color', { exact: false }).and(page.locator('.swatches input'))
  const colors = await pinkAt.evaluateAll((all) => all.map((x) => x.value))
  assert.ok(colors.includes('#e04090'), colors.join())
  await pinkAt.nth(colors.indexOf('#e04090')).evaluate((x) => ((x.value = '#20c0c0'), x.dispatchEvent(new Event('input', { bubbles: true }))))
  near(await t.color(0.5, 0.86), [32, 192, 192], 'another color')
  assert.equal(await page.getByLabel('Words 1').inputValue(), 'NAME')
  await page.getByLabel('Words 1').fill('OTHER')
  await page.waitForTimeout(200)
  await page.locator('.clip').first().click()
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Control+z')
  near(await t.color(0.5, 0.86), [224, 64, 144], 'undone')
  await page.keyboard.press('Control+Shift+z')
  near(await t.color(0.5, 0.86), [32, 192, 192], 'done again')

  // A pack of Fusion: a title to choose, an effect as a preset, and a transition that is left out with a reason.
  const pack = packed(dir, 'Pack.drfx', new Map([['Edit/Titles/Bar Title.setting', TITLE], ['Edit/Generators/Second.setting', TITLE], ['Edit/Effects/Half size.setting', EFFECT], ['Edit/Transitions/Mix.setting', JOINS]]))
  await t.seek(5000)
  await t.add([pack])
  await page.getByRole('heading', { name: 'Choose graphics' }).waitFor()
  await page.getByLabel('Search templates').fill('titles')
  assert.equal(await page.locator('.pick-list label:visible').count(), 1)
  await page.getByLabel('Bar Title (Titles)').check()
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  assert.match(await go('Go on'), /joins two clips/)
  await page.getByText('“Bar Title” added').waitFor()
  await t.seek(5750)
  near(await t.color(0.5, 0.75), [32, 64, 191], 'the bar')
  const left = await green(0, 0.5), right = await green(0.5, 1)
  assert.ok(left > 200 && right < left * 0.1, `letters follow each other: ${left}, ${right}`)
  await t.seek(7500)
  assert.ok((await green(0.5, 1)) > 200, 'all letters are there')

  // The effect waits under My presets.
  await page.locator('.clip').last().click()
  await page.locator('.shelf-tabs').getByText('Animations', { exact: true }).click()
  const card = page.locator('#shelf .own .card').filter({ hasText: 'Half size' })
  if (!(await card.count())) await page.locator('.shelf-tabs').getByText('Effects', { exact: true }).click()
  await card.first().click()
  await t.seek(9990)
  near(await t.color(0.1, 0.1), [0, 0, 0], 'half as large')

  // A grade makes red out of green.
  const still = join(dir, 'Swap.drx')
  writeFileSync(still, gradeStill('1.1', { '860000a7': 0, '860000ab': 0, '860000a8': 1, '860000aa': 1, '860000af': 1 }))
  await t.add([still])
  await page.getByText('“Swap” added to My presets').waitFor()

  const out = await t.export('mp4')
  near(t.pixel(out, 2, '40:20:iw/2:ih*0.86'), [32, 192, 192], 'export, the graphic')
  near(t.pixel(out, 7.5, '40:20:iw/2:ih*0.75'), [32, 64, 191], 'export, the title')
  await page.keyboard.press('Control+s')
  const wait = page.waitForEvent('download')
  await page.getByText('Download project').click()
  const project = join(dir, 'p.monocut')
  await (await wait).saveAs(project)
  await page.keyboard.press('Escape')
  await page.locator('input[type=file][accept*=".monocut"]').first().setInputFiles(project)
  // Until it is open the old project is still there and looks the same. Opening clears what could be undone
  // and puts the playhead back to the start.
  await page.waitForFunction(() => document.querySelector('.editor-header button[aria-label^="Undo"], .editor-header button[title^="Undo"]')?.disabled)
  for (let n = 0; n < 20; n++) {
    await t.seek(2000)
    if ((await t.color(0.5, 0.86))[0] < 60) break
  }
  near(await t.color(0.5, 0.86), [32, 192, 192], 'after opening it again')
})
console.log('Templates of After Effects and Fusion, grades, words and colors from outside, undo, export, saving')
