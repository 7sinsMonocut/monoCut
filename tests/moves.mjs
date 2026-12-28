// Ready animations: coming in, leaving and moving all the time, on clips, layers, parents and text; letters one by one; trimming, export, reopening.
import { run, assert } from './helper.mjs'
import { join } from 'node:path'

await run(async (t, page, dir) => {
  const near = (a, b, d = 14) => a.every((v, i) => Math.abs(v - b[i]) <= d),
    tab = (name) => page.locator('.shelf-tabs').getByText(name, { exact: true }).click(),
    group = (title) => page.locator('#shelf .shelf-title', { hasText: title }).first().locator('xpath=following-sibling::div[1]'),
    card = (title, name) => group(title).locator('.card').filter({ has: page.getByText(name, { exact: true }) }).click(),
    check = async (got, want, text, d) => assert.ok(near(got, want, d), `${text}: ${got} instead of ${want}`),
    print = async () => {
      await page.waitForTimeout(250)
      return page.locator('#monitor').evaluate((c) => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) n = (n * 31 + d[i] * 5 + d[i + 1] * 3 + d[i + 2]) % 1000000007; return n })
    }
  await t.add([t.image('blue', '0x4080c0', '640x360')], 1)
  const plain = await t.color(),
    empty = [0, 0, 0]

  // A clip slides in and fades out; both stay at its ends when it is trimmed.
  await tab('Animations')
  await page.keyboard.press('Escape')
  await card('Come in', 'Fade')
  await page.getByText('Select a clip, a layer or text first').first().waitFor()
  await page.locator('.clip').first().click()
  await card('Come in', 'From the left')
  await t.set('In time value', 1000)
  await t.seek(300)
  await check(await t.color(0.9), empty, 'not there yet')
  await check(await t.color(0.1), plain, 'already there on the left')
  await t.seek(1200)
  await check(await t.color(0.97), plain, 'in place')
  await card('Leave', 'Fade')
  await t.set('Out time value', 1000)
  await t.seek(3000)
  await check(await t.color(), plain, 'before it leaves')
  await page.keyboard.press('w')
  await t.seek(2500)
  await check(await t.color(), plain.map((v) => v / 2), 'the fade moved with the end', 20)
  await t.seek(1500)
  await check(await t.color(), plain, 'the middle is untouched')

  // A layer that follows another one takes over its movement.
  await tab('Shapes')
  await page.keyboard.press('Escape')
  await t.seek(1500)
  await page.locator('#shelf .card', { hasText: 'Circle' }).first().click()
  await check(await t.color(), [255, 255, 255], 'the circle')
  await tab('Animations')
  await card('Keep moving', 'Coin')
  await t.set('One round value', 1000)
  await t.seek(1750)
  await check(await t.color(0.46), plain, 'seen from the side after a quarter')
  await t.seek(2000)
  await check(await t.color(0.46), [255, 255, 255], 'seen from the back')
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Control+z')
  await t.seek(1750)
  await check(await t.color(0.46), [255, 255, 255], 'undone')
  await page.keyboard.press('Delete')

  // Letters: the finished text is the text without animation, also in scripts whose letters join.
  await tab('Text')
  for (const words of ['AVATAR wave\nline two', 'আমার সোনার বাংলা', 'שלום עולם', 'مرحبا بالعالم']) {
    await t.seek(0)
    await page.locator('#shelf .card', { hasText: 'Clean title' }).first().click()
    await page.getByLabel('Text', { exact: true }).fill(words)
    await page.locator('#inspector').getByLabel('Come in').first().selectOption({ label: 'None' })
    await t.seek(1500)
    const whole = await print()
    await page.locator('#inspector').getByLabel('Come in').first().selectOption({ label: 'Letters stamp' })
    await t.set('In time value', 1000)
    await t.seek(1100)
    const done = await print()
    await t.seek(1500)
    assert.equal(await print(), whole, 'finished: ' + words)
    await t.seek(500)
    assert.notEqual(await print(), done, 'on the way: ' + words)
    // Standing still, but drawn piece by piece: nothing may shift.
    await page.locator('#inspector').getByLabel('Keep moving').first().selectOption({ label: 'Wave' })
    await t.set('Loop power value', 0)
    await t.seek(1500)
    const [a, b] = await (async () => {
      const count = () => page.locator('#monitor').evaluate((c) => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) n += d[i]; return n })
      await page.waitForTimeout(250)
      const pieces = await count()
      await page.locator('#inspector').getByLabel('Keep moving').first().selectOption({ label: 'None' })
      await page.waitForTimeout(250)
      return [pieces, await count()]
    })()
    assert.ok(Math.abs(a - b) / b < 0.002, `pieces and whole look the same: ${words} ${a} ${b}`)
    await page.keyboard.press('Delete')
  }

  // Every animation and every loop draws without an error, at the start, on the way and at the end.
  await t.seek(0)
  await page.locator('#shelf .card', { hasText: 'Yellow words' }).first().click()
  await tab('Animations')
  for (const title of ['Letters', 'Living letters', 'Come in', 'Keep moving'])
    for (const b of await group(title).locator('.card').all()) {
      await b.click()
      await t.seek(180)
    }
  await page.getByText('Remove all animations of the selected item').click()
  await card('Leave', 'From below')
  await card('Letters', 'Decode')
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })
  await page.locator('.clip').first().click()

  // Export and reopening.
  await t.seek(300)
  const file = await t.export('mp4')
  await check(t.pixel(file, 0.3, '40:40:1700:300'), empty, 'not there yet in the export', 8)
  await check(t.pixel(file, 0.3, '40:40:100:300'), plain, 'already there in the export', 10)
  await check(t.pixel(file, 2.5, '40:40:100:300'), plain.map((v) => v / 2), 'leaving in the export', 20)
  await page.keyboard.press('Control+s')
  const [save] = await Promise.all([page.waitForEvent('download'), page.getByText('Download project').click()])
  const project = join(dir, 'p.monocut')
  await save.saveAs(project)
  await page.reload()
  await page.locator('input[type=file][accept*="monocut"]').first().setInputFiles(project)
  await page.locator('.clip').first().waitFor({ state: 'attached' })
  await t.seek(300)
  await page.waitForTimeout(400)
  await check(await t.color(0.9), empty, 'reopened: not there yet')
  await check(await t.color(0.1), plain, 'reopened: already there')
  console.log('Come in, leave and loop on clips and layers, trimming, undo, letters in four scripts, every card, export, reopening')
})
