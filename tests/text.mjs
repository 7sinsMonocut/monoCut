// Text: styles from the library, the caption list, subtitle files and project round trip.
import { run, assert } from './helper.mjs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
await run(async (t, page, dir) => {
  await t.add(t.video('blue', 'blue', { d: 4, tone: 0 }), 1)
  await t.seek(0)
  await page.locator('.shelf-tabs').getByText('Text').click()
  await page.locator('.card', { hasText: 'Big and bold' }).click()
  const bars = page.locator('.mt-bar-text')
  await bars.first().waitFor()
  await page.getByLabel('Text', { exact: true }).last().fill('Chapter One')
  assert.match(await bars.first().innerText(), /Chapter One/)
  await t.seek(1500)
  const bright = await page.evaluate(async () => {
    await new Promise((r) => setTimeout(r, 300))
    const c = document.querySelector('#monitor'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
    let n = 0
    for (let i = 0; i < d.length; i += 4) if (d[i] > 220 && d[i + 1] > 220) n++
    return n / (d.length / 4)
  })
  assert.ok(bright > 0.01, 'title is drawn')
  const srt = '1\n00:00:00,000 --> 00:00:02,500\nFirst line\nSecond line\n\n2\n00:00:02,500 --> 00:00:04,000\nNext line\n'
  await page.locator('input[accept*=".srt"][accept*=".txt"]').setInputFiles({ name: 'c.srt', mimeType: 'application/x-subrip', buffer: Buffer.from(srt) })
  await bars.nth(2).waitFor()
  const get = async (name) => {
    await t.menu('Text', 'Edit all captions')
    await t.click('Export ' + name)
    const wait = page.waitForEvent('download')
    await page.getByText('Download subtitles').click()
    const file = join(dir, name)
    await (await wait).saveAs(file)
    await t.click('Close')
    return readFile(file, 'utf8')
  }
  assert.match(await get('SRT'), /First line\nSecond line/)
  assert.match(await get('WebVTT'), /^WEBVTT/)
  assert.match(await get('ASS'), /Dialogue: .*First line\\NSecond line/)
  assert.match(await get('LRC'), /\[00:02\.50\]\s*Next line/)
  await page.keyboard.press('Control+s')
  const wait = page.waitForEvent('download')
  await page.getByText('Download project').click()
  const project = join(dir, 'p.monocut')
  await (await wait).saveAs(project)
  await t.click('Close')
  await page.locator('input[accept*=".monocut"]').first().setInputFiles(project)
  await page.waitForTimeout(500)
  await bars.nth(2).waitFor()
  assert.equal(await bars.count(), 3)
  await bars.filter({ hasText: 'Chapter One' }).click()
  assert.equal(await page.getByLabel('Weight').inputValue(), '900', 'text style survives saving')
  console.log('Text styles, SRT/WebVTT/ASS/LRC and project round trip')
})
