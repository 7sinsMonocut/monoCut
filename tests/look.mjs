// Look settings reach the preview and the finished file alike.
import { run, assert } from './helper.mjs'
await run(async (t, page) => {
  await t.add([t.video('red', 'red', { d: 2, tone: 0 }), t.video('green', '0x00b140', { d: 2, tone: 0 })], 2)
  const clip = page.locator('.clip')
  const open = async (name) => {
    const d = page.locator('.inspector details').filter({ has: page.locator('summary', { hasText: name }) }).first()
    if ((await d.getAttribute('open')) === null) await d.locator('summary').click()
    return d
  }
  await clip.first().click()
  await t.seek(1000)
  // Opacity keys: solid at 0 s, gone at 1 s.
  const key = async (label) => page.locator('.prop', { hasText: label }).first().locator('.key').click()
  await t.seek(1)
  await key('Opacity')
  await t.seek(1000)
  await t.set('Opacity value', 0)
  assert.ok((await t.color())[0] < 20, 'faded out at the second key')
  await t.seek(500)
  const half = await t.color()
  assert.ok(half[0] > 90 && half[0] < 165, 'half way: ' + half)
  assert.equal(await clip.first().locator('.key-dot').count(), 2)
  // A pixel shader on the second clip.
  await t.seek(3000)
  await clip.nth(1).click()
  await t.seek(3000)
  await open('Color')
  await t.set('Saturation value', 0)
  const gray = await t.color()
  assert.ok(Math.abs(gray[0] - gray[1]) < 12 && Math.abs(gray[1] - gray[2]) < 12, 'desaturated: ' + gray)
  await t.set('Saturation value', 100)
  await open('Remove a color')
  await t.click('Green screen')
  assert.ok(Math.max(...(await t.color())) < 30, 'keyed out: ' + (await t.color()))
  await page.keyboard.press('Control+z')
  assert.ok((await t.color())[1] > 120, 'undo restores the picture')
  // Mask to an ellipse: the middle stays and the corner goes.
  await open('Mask')
  await page.getByLabel('Shape', { exact: true }).selectOption('ellipse')
  assert.ok((await t.color())[1] > 120)
  assert.ok(Math.max(...(await t.color(0.02, 0.03))) < 30)
  // Wipe between the clips.
  await page.locator('.shelf-tabs').getByText('Transitions').click()
  await page.locator('.card', { hasText: 'Wipe left' }).click()
  await page.waitForTimeout(300)
  const file = await t.export('webm', { 'Video bitrate': '12' })
  assert.ok(t.pixel(file, 0.02)[0] > 200, 'starts red ' + t.pixel(file, 0.02))
  const mid = t.pixel(file, 0.5)
  assert.ok(Math.abs(mid[0] - half[0]) < 30, `export ${mid} matches preview ${half}`)
  assert.ok(t.pixel(file, 3.2, '40:40:140:70')[1] > 120, 'masked middle')
  assert.ok(Math.max(...t.pixel(file, 3.2, '12:12:0:0')) < 40, 'masked corner')
  console.log('Keyframes, color shader, key, mask, transition: preview equals export')

  // Whole-video look.
  await page.locator('.shelf-tabs').getByText('Effects').click()
  await page.keyboard.press('Escape')
  await page.locator('.inspector-title', { hasText: 'Project' }).waitFor()
  await page.locator('.card', { hasText: 'Mono' }).first().click()
  await t.seek(100)
  const mono = await t.color()
  assert.ok(Math.abs(mono[0] - mono[1]) < 14, 'whole video is gray: ' + mono)
  console.log('Whole-video look')
})
