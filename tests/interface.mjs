// Interface colors are a device setting, and numbers change by dragging as well as typing.
import { run, assert } from './helper.mjs'
await run(async (t, page) => {
  await t.add([t.video('red', 'red', { d: 2, tone: 0 })], 1)
  await page.locator('.clip').first().click()
  await t.seek(1000)
  const number = page.getByLabel('Opacity value', { exact: true })
  await number.scrollIntoViewIfNeeded()
  // The panel follows on the next frame.
  const value = async () => (await page.waitForTimeout(150), Number(await number.inputValue()))
  const drag = async (dx, key) => {
    const b = await number.boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2
    await page.mouse.move(x, y)
    if (key) await page.keyboard.down(key)
    await page.mouse.down()
    await page.mouse.move(x + dx / 2, y)
    await page.mouse.move(x + dx, y)
    await page.mouse.up()
    if (key) await page.keyboard.up(key)
  }
  assert.equal(await value(), 100)
  await drag(-150)
  const half = await value()
  assert.ok(half > 40 && half < 60, 'dragged to the middle: ' + half)
  const c = await t.color()
  assert.ok(Math.abs(c[0] - 255 * half / 100) < 14, `the picture follows: ${c} at ${half}`)
  await drag(-30, 'Control')
  const fine = await value()
  assert.ok(fine < half && half - fine < 3, `Ctrl is finer: ${half} to ${fine}`)
  await drag(-100, 'Shift')
  assert.equal(await value(), 0, 'stays inside its limits')
  await page.keyboard.press('Control+z')
  const back = await value()
  assert.ok(Math.abs(back - fine) < 0.01, `one undo takes back one whole drag: ${back}, was ${fine}`)
  // A plain click still types.
  await number.click()
  await page.keyboard.type('80')
  await page.keyboard.press('Tab')
  assert.equal(await value(), 80, 'typing replaces the value')

  // The usual look, whatever look this check runs in.
  const accent = () => page.evaluate(() => (delete document.documentElement.dataset.look, getComputedStyle(document.querySelector('main')).getPropertyValue('--accent').trim()))
  const gray = (c) => { const n = parseInt(c.slice(1), 16); return (n >> 16) === (n & 255) && (n >> 16) === ((n >> 8) & 255) }
  const blue = await accent()
  assert.ok(!gray(blue), 'blue at first: ' + blue)
  const choose = async (id) => {
    await t.click('Settings')
    await page.getByLabel('Interface colors').selectOption(id)
    await t.click('Close')
  }
  await choose('mono')
  assert.ok(gray(await accent()), 'monochrome: ' + (await accent()))
  await page.waitForTimeout(1200)
  await page.reload()
  await page.locator('.project-home').waitFor()
  assert.ok(gray(await accent()), 'kept after a restart')
  await t.click('Create project')
  assert.ok(gray(await accent()), 'a new project does not change it')
  await choose('')
  assert.equal(await accent(), blue)
  console.log('Drag numbers, fine and fast dragging, undo, typing, interface colors: ok')
})
