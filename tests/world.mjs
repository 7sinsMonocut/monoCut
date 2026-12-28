// Color worlds, hit frames, things that fly through a cut, light from behind, and backgrounds larger than the picture.
import { run, assert } from './helper.mjs'

await run(async (t, page) => {
  await t.add([t.video('one', '0xa09080', { d: 2 }), t.video('two', '0x208040', { d: 2 })], 2)
  const tab = (name) => page.locator('.shelf-tabs').getByText(name, { exact: true }).click(), card = (name) => page.locator('.card', { hasText: name }).first().click()

  // A hit is made of single frames, the first on the playhead.
  await tab('Effects')
  await t.seek(1000)
  const plain = await t.color()
  await card('Turned colors')
  await page.locator('.mt-bar', { hasText: 'Hit: turned' }).first().waitFor()
  assert.equal(await page.locator('.mt-bar', { hasText: 'Hit: turned' }).count(), 2)
  await t.seek(1010)
  const hit = await t.color()
  assert.ok(hit[0] < plain[0] - 25 && Math.abs(hit[0] - hit[2]) < 6, 'turned around and gray: ' + hit)
  await t.seek(1100)
  assert.deepEqual(await t.color(), plain, 'over after two frames')

  // The same clip in another color world.
  await page.locator('.clip').first().click()
  await card('Winter night')
  await t.seek(1200)
  const cold = await t.color()
  assert.ok(cold[2] > cold[0] + 25, 'cold: ' + cold + ' from ' + plain)
  assert.equal(await page.locator('.clip').count(), 2)

  // A picture flies through the cut: large at the cut, in its place before and after.
  await t.seek(500)
  await tab('Shapes')
  await card('Rectangle')
  const thing = page.locator('.mt-bar', { hasText: 'Rectangle' })
  await thing.first().click()
  await page.getByLabel('Fill', { exact: true }).first().fill('#f02020')
  await t.set('Scale value', 20)
  await t.set('Position X value', 20)
  await t.click('Fly through the cut')
  await page.getByText('flies into the lens').waitFor()
  await t.click('Add a trail')
  assert.equal(await page.locator('.mt-bar', { hasText: 'Trail' }).count(), 3)
  const red = (c) => c[0] > 150 && c[1] < 90
  await t.seek(1300)
  assert.ok(red(await t.color(0.2)) && !red(await t.color(0.8)), 'in its place')
  await t.seek(1995)
  assert.ok(red(await t.color(0.5)) && red(await t.color(0.4, 0.4)), 'fills the middle: ' + (await t.color(0.5)))
  await t.seek(2500)
  assert.ok(red(await t.color(0.2)) && !red(await t.color(0.8)), 'back in its place')

  // A background that is enlarged beyond its own limit still covers everything.
  await t.seek(2600)
  await tab('Backgrounds')
  await card('Stripes')
  await page.locator('.mt-bar', { hasText: 'Stripes' }).first().click()
  const some = async () => new Set((await Promise.all([0.03, 0.05, 0.07, 0.09, 0.11, 0.13].map((x) => t.color(x, 0.06)))).map(String)).size
  await t.set('Scale value', 400)
  assert.ok((await some()) > 1, 'nothing is cut off at the corner')
  if (process.env.SHOT4) await page.screenshot({ path: process.env.SHOT4 })
})
