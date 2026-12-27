// Direct manipulation: clip edges, dragging to reorder, slipping and one undo per drag.
import { run, assert } from './helper.mjs'
await run(async (t, page) => {
  await t.add([t.video('blue', 'blue', { d: 6 }), t.video('red', 'red', { d: 3 })], 2)
  const clip = page.locator('.clip')
  await clip.first().click()
  await t.set('Out seconds', 4)
  const drag = async (box, dx, dy = 0) => {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2 + dx, box.y + box.height / 2 + dy, { steps: 8 })
    await page.mouse.up()
  }
  const total = async () => (await t.clock()).split('/')[1].trim()
  const before = await total()
  assert.equal(before, '00:07.00')
  await drag(await page.locator('.trim-out').first().boundingBox(), 70)
  assert.notEqual(await total(), before, 'extending the end changes the length')
  await t.click('Undo last edit (Ctrl+Z)')
  assert.equal(await total(), before, 'one drag is one undo')
  await drag(await page.locator('.trim-in').first().boundingBox(), 60)
  assert.ok((await total()) < before, 'trimming the start shortens')
  await t.click('Undo last edit (Ctrl+Z)')
  assert.equal(await total(), before)
  // Drag the second clip in front of the first.
  const box = await clip.nth(1).boundingBox()
  await drag(box, -box.x)
  assert.match(await clip.first().innerText(), /red/)
  assert.equal(await total(), before)
  await page.keyboard.press('Control+z')
  assert.match(await clip.first().innerText(), /blue/)
  console.log('Edge drags, reorder by dragging and single-step undo')
})
