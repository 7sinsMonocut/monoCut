// Own presets: saving parts of an item, using them on others and in another project, text, sound, export, import and removing.
import { run, assert } from './helper.mjs'
import { join } from 'node:path'
import { readFileSync, writeFileSync } from 'node:fs'

await run(async (t, page, dir) => {
  const near = (a, b, d = 14) => a.every((v, i) => Math.abs(v - b[i]) <= d),
    tab = (name) => page.locator('.shelf-tabs').getByText(name, { exact: true }).click(),
    card = (name) => page.locator('#shelf .card').filter({ has: page.getByText(name, { exact: true }) }).first().click(),
    keep = async (name, off = []) => {
      await page.getByLabel('Save as preset', { exact: true }).click()
      await page.getByLabel('Preset name').fill(name)
      for (const label of off) await page.locator('[role=dialog], dialog[open]').getByLabel(label).uncheck()
      await page.locator('[role=dialog], dialog[open]').getByRole('button', { name: 'Save', exact: true }).click()
    }
  await t.add([t.image('a', '0x4080c0'), t.image('b', '0xc08040')], 2)

  // Effects with an animation and a keyframe go to a clip with other times.
  await page.locator('.clip').first().click()
  await tab('Effects')
  await card('Negative')
  await t.set('Rotation value', 10)
  await tab('Animations')
  await card('Fade')
  await t.seek(1000)
  await page.locator('.fx').getByLabel('Keyframe for Strength').click()
  await t.seek(2000)
  await page.locator('.fx').getByLabel('Strength value').fill('0')
  await page.keyboard.press('Tab')
  await keep('Mine', ['Position and size'])
  await tab('Effects')
  await page.locator('.own', { hasText: 'Mine' }).waitFor()
  await page.locator('.clip').nth(1).click()
  await card('Mine')
  await t.seek(6000)
  assert.ok(near(await t.color(), [63, 127, 191]), 'negative on the other clip: ' + await t.color())
  await t.seek(7100)
  assert.ok(near(await t.color(), [192, 128, 64]), 'its keyframe counts from the start of the clip: ' + await t.color())
  await t.seek(5100)
  assert.ok((await t.color())[2] < 90, 'it comes in: ' + await t.color())
  assert.equal(await page.getByLabel('Rotation value').first().inputValue(), '0', 'what was not saved stays')
  await page.keyboard.press('Escape')
  await page.locator('.clip').nth(1).click()
  await page.keyboard.press('Control+z')
  assert.equal(await page.locator('.fx').count(), 0, 'one step back')

  // A text style keeps its words and its font.
  await tab('Text')
  await t.seek(0)
  await card('Neon sign')
  await page.getByLabel('Text', { exact: true }).fill('First words')
  await keep('Sign')
  await card('Clean title')
  await page.getByLabel('Text', { exact: true }).fill('Second words')
  await card('Sign')
  await page.getByText('Sign applied').first().waitFor()
  assert.equal(await page.getByLabel('Text', { exact: true }).inputValue(), 'Second words')
  assert.match(await page.locator('#inspector').getByLabel('Font', { exact: true }).evaluate((s) => s.selectedOptions[0].text), /Brush/)
  assert.deepEqual(await page.locator('.fx-head b').allInnerTexts(), ['Glow around it'])

  // Sound settings.
  await tab('Audio')
  await page.locator('.sound-card .add').first().click()
  await t.set('Bass value', 6)
  await keep('Deep')
  await page.locator('.own', { hasText: 'Deep' }).waitFor()
  await page.locator('.sound-card .add').nth(1).click()
  await card('Deep')
  await page.getByText('Deep applied').first().waitFor()
  await page.waitForTimeout(150)
  assert.equal(await page.getByLabel('Bass value').first().inputValue(), '6')
  await page.locator('.clip').first().click()
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })

  // Out to a file without pictures, in again elsewhere. Broken ones are left out.
  await tab('Effects')
  const [out] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export presets' }).click()])
  const file = join(dir, 'presets.json')
  await out.saveAs(file)
  const data = JSON.parse(readFileSync(file, 'utf8'))
  assert.equal(data.presets.length, 3)
  assert.ok(!JSON.stringify(data).includes('data:image'), 'no pictures in the file')
  data.presets.push({ id: 'bad', name: 'Bad', parts: ['effects'], look: { v: { nonsense: 3 } } }, { id: 'x', name: '<img src=x onerror=alert(1)>', parts: ['effects'], look: { s: { fx: 'tape' } } })
  writeFileSync(file, JSON.stringify(data))
  await page.getByLabel('Remove Mine').click()
  await page.getByText('Mine removed').waitFor()
  await page.getByRole('button', { name: 'Put it back' }).click()
  await page.locator('.own', { hasText: 'Mine' }).waitFor()
  await page.evaluate(() => localStorage.removeItem('monocut.presets'))
  await t.pick(() => page.getByText('Import presets').click(), file)
  await page.getByText('4 presets added, 1 could not be read').first().waitFor()
  assert.equal(await page.locator('.own').count(), 2, 'the text and sound ones are on their tabs')
  await page.keyboard.press('Escape')
  await page.locator('.clip').nth(1).click()
  await card('Mine')
  await t.seek(6000)
  assert.ok(near(await t.color(), [63, 127, 191]), 'works after importing')
  console.log('Parts, other clips, keyframes, undo, text, sound, export, removing, import')
})
