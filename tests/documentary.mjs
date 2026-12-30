// A documentary from a script: parts, pictures that survive a change, voices, the film, saving and export.
import { run, assert, ffmpeg } from './helper.mjs'
import { join } from 'node:path'
import { readFile } from 'node:fs/promises'
const SCRIPT = `[title: The long light | A short film]

# The rock

[picture: a lighthouse in a storm]
[place: North coast, 1901]
[source: Harbour log, 1901]
Every evening one lamp was lit on this rock. Then, one winter, it stayed dark.

[picture: a keeper]
[name: Anna Berg | Keeper of the light]
Anna Berg had kept the light alone since the autumn.

[quote: The sea is quiet. | Anna Berg]

# The answer

[music: slow]
Nobody ever learned why she left.`
await run(async (t, page, dir) => {
  const red = await t.image('red', 'red'), blue = await t.image('blue', 'blue'), film = await t.video('green film', 'green', { d: 1.5 })
  await t.menu('Create', 'Make a documentary from a script')
  const dialog = page.locator('dialog.sheet').filter({ hasText: 'Documentary' })
  await dialog.waitFor()
  assert.ok(await dialog.getByRole('button', { name: 'Pictures', exact: true }).isDisabled())
  const area = dialog.getByLabel('Script', { exact: true })
  await area.fill(SCRIPT)
  await dialog.getByText('4 parts, 2 chapters').waitFor()
  assert.match(await dialog.locator('.issues').innerText(), /Line 18: "music" is not a note/)
  await area.fill(SCRIPT.replace('[music: slow]\n', ''))
  await dialog.locator('.issues').waitFor({ state: 'detached' })
  await t.click('Next: pictures')

  // Three files for four parts, then a credit and a move.
  assert.equal(await dialog.locator('.part-line').count(), 4)
  assert.match(await dialog.locator('.part-line a').first().getAttribute('href'), /^https:\/\/commons\.wikimedia\.org\/.*a%20lighthouse%20in%20a%20storm$/)
  await t.pick(() => t.click('Add many in order'), [red, blue, film])
  await dialog.locator('.shots figure').nth(2).waitFor()
  assert.equal(await dialog.locator('.part-line.bare').count(), 1)
  await dialog.getByLabel('Credit for Part 2, picture 1').fill('City archive')
  await dialog.getByLabel('Move of Part 1, picture 1').selectOption('still')

  // Sorted by name: blue, green film, red. A changed sentence keeps its picture.
  await dialog.getByRole('button', { name: 'Script', exact: true }).click()
  await area.fill((await area.inputValue()).replace('one lamp was lit on this rock', 'one bright lamp was lit on this rock'))
  await t.click('Next: pictures')
  assert.equal(await dialog.locator('.shots figure').count(), 3, 'the picture of a changed part stays')
  assert.equal(await dialog.getByLabel('Move of Part 1, picture 1').inputValue(), 'still')
  assert.equal(await dialog.getByLabel('Credit for Part 2, picture 1').inputValue(), 'City archive')

  // One sound for each part.
  await t.click('Next: voice')
  const sounds = [3, 4, 2, 2.5].map((d, i) => {
    const f = join(dir, `voice ${i + 1}.wav`)
    ffmpeg('-f', 'lavfi', '-i', `sine=f=${300 + i * 50}:d=${d}:r=48000`, f)
    return f
  })
  await t.pick(() => t.click('Add voice files'), sounds)
  await dialog.locator('.panel-line audio').nth(3).waitFor()
  assert.deepEqual(await dialog.locator('.panel-line b').allInnerTexts(), ['Part 1', 'Part 2', 'Part 3', 'Part 4'])
  await t.click('Next: video')
  await dialog.getByText('Every part has a voice.').waitFor()
  await dialog.getByLabel('Soft change between pictures').uncheck()
  await t.click('Build the film')
  await dialog.getByText('Look through the timeline').waitFor()
  const text = await dialog.locator('pre').innerText()
  assert.match(text, /0:00 The rock\n0:19 The answer/)
  assert.match(text, /Harbour log, 1901\nCity archive/)
  await t.click('Open the timeline')

  // 4.8 title, 3.6 chapter, 3.6 blue, 4.6 film, 3.1 quote, 3.6 chapter, 3.9 last, 4.4 list.
  await t.seek(9000)
  let [r, g, b] = await t.color(0.3, 0.4)
  assert.ok(b > 180 && r < 60, `the first part is blue: ${[r, g, b]}`)
  await t.seek(13500)
  ;[r, g, b] = await t.color(0.3, 0.4)
  assert.ok(g > 90 && r < 60 && b < 60, `a film clip of 1.5 s fills its part: ${[r, g, b]}`)
  await t.seek(17200)
  ;[r, g, b] = await t.color(0.1, 0.2)
  assert.ok(r > 60 && r < 170 && b < 60, `the quotation lies on a darker picture: ${[r, g, b]}`)
  if (process.env.SHOT) for (const s of [3, 7, 9.8, 14, 18, 21, 24, 28]) (await t.seek(s * 1000), await page.waitForTimeout(400), await page.locator('#stage').screenshot({ path: `${process.env.SHOT}-${s}.png` }))

  // Saved, opened again, exported.
  const saving = page.waitForEvent('download')
  await page.keyboard.press('Control+s')
  await page.getByText('Download project').click({ timeout: 4000 }).catch(() => {})
  const project = join(dir, 'film.monocut')
  await (await saving).saveAs(project)
  assert.ok((await readFile(project)).length > 1000)
  await page.reload()
  await page.locator('input[type=file][accept*=monocut]').first().setInputFiles(project)
  await page.locator('.clip').first().waitFor()
  await t.menu('Create', 'Make a documentary from a script')
  await dialog.locator('.shots figure').nth(2).waitFor()
  assert.equal(await dialog.getByLabel('Credit for Part 2, picture 1').inputValue(), 'City archive')
  await dialog.getByRole('button', { name: 'Voice', exact: true }).click()
  await dialog.locator('.panel-line audio').nth(3).waitFor()
  await page.keyboard.press('Escape')
  const out = await t.export('mp4')
  ;[r, g, b] = await t.pixel(out, 9, '8:8:300:300')
  assert.ok(b > 180 && r < 60, `blue in the file: ${[r, g, b]}`)
  console.log('Script, pictures, voices, film, credits, reopening and export')
})
