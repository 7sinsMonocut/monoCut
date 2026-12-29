// Motion blur: as long as the shutter is open, in the right direction, for clips, layers and the whole video, with nothing changed where nothing moves.
import { run, assert, ffmpeg } from './helper.mjs'
await run(async (t, page) => {
  await t.add([t.image('white', '0xffffff')], 1)
  const field = (name) => page.getByLabel(name + ' value', { exact: true }).first()
  const set = (name, v) => field(name).evaluate((i, v) => { i.value = v; i.onchange() }, v)
  const mark = (name) => page.getByLabel('Keyframe for ' + name, { exact: true }).first().evaluate((b) => b.click())
  const ease = (kind) => page.getByLabel('Motion between keyframes', { exact: true }).selectOption(kind)
  /** Brightness along a line of the preview, from 0 to 1 of its length. */
  const line = async (down = false, at = 0.5) => {
    await page.waitForTimeout(250)
    return page.locator('#monitor').evaluate((c, [down, at]) => {
      const { width: w, height: h } = c, d = c.getContext('2d').getImageData(down ? Math.round(w * at) : 0, down ? 0 : Math.round(h * at), down ? 1 : w, down ? h : 1).data
      return Array.from({ length: d.length / 4 }, (_, i) => d[i * 4])
    }, [down, at])
  }
  /** Share of the frame that is neither dark nor bright, and where half of the light is reached. */
  const soft = (l) => l.filter((v) => v > 12 && v < 243).length / l.length
  const half = (l) => l.findIndex((v) => v >= 128) / l.length
  await page.locator('.clip').first().click()
  await t.seek(0)
  await set('Scale', 30)
  await set('Position X', 0)
  await mark('Position X')
  await t.seek(1000)
  await set('Position X', 100)
  await ease('linear')
  await t.seek(0)
  await ease('linear')
  await t.seek(500)
  const sharp = await line()
  assert.ok(soft(sharp) < 0.01, 'sharp without it: ' + soft(sharp))
  // The frame is crossed in a second, so a film frame lasts 1/24 of the way. Both edges are that soft.
  await set('Motion blur', 100)
  const full = await line()
  assert.ok(Math.abs(soft(full) - (2 / 24) * 0.9) < 0.016, 'as wide as the way: ' + soft(full))
  assert.ok(Math.abs(half(full) - half(sharp)) < 0.004, `in the middle of the movement: ${half(full)} and ${half(sharp)}`)
  const rise = full.slice(full.findIndex((v) => v > 12), full.findIndex((v) => v > 243))
  assert.ok(rise.every((v, i) => !i || v > rise[i - 1] - 6), 'an even ramp: ' + rise)
  assert.ok(soft(await line(true)) < 0.012, 'not up and down')
  await set('Motion blur', 50)
  assert.ok(Math.abs(soft(await line()) - soft(full) / 2) < 0.01, 'half as long is half as wide')
  // At rest nothing changes.
  await t.seek(1500)
  assert.ok(soft(await line()) < 0.01, 'sharp at rest')

  // The whole video gives it to everything, and what an item says itself counts more.
  await t.seek(500)
  await page.getByLabel('Motion blur', { exact: true }).first().evaluate((i) => i.closest('.prop').querySelector('span').ondblclick())
  assert.ok(soft(await line()) < 0.01, 'reset')
  await page.keyboard.press('Escape')
  await set('Motion blur', 100)
  assert.ok(Math.abs(soft(await line()) - soft(full)) < 0.006, 'from the whole video')

  // The finished file shows the same.
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })
  const file = await t.export('mp4')
  const row = [...ffmpeg('-ss', '0.5', '-i', file, '-frames:v', '1', '-vf', 'crop=iw:2:0:ih/2,scale=640:1', '-pix_fmt', 'gray', '-f', 'rawvideo', '-')]
  assert.ok(Math.abs(soft(row) - soft(full)) < 0.02, `the file: ${soft(row)} and ${soft(full)}`)
  // The same in 3D space, where the camera can move as well.
  await page.locator('.clip').first().click()
  await t.seek(500)
  await page.locator('#inspector .prop.tick', { hasText: 'Stand in 3D' }).locator('input').evaluate((i) => i.click())
  await page.waitForTimeout(600)
  const deep = await line()
  assert.ok(Math.abs(soft(deep) - soft(full)) < 0.02, `in space: ${soft(deep)} and ${soft(full)}`)
  assert.ok(Math.abs(half(deep) - half(full)) < 0.01, `in space in the middle: ${half(deep)} and ${half(full)}`)
  await t.seek(1500)
  assert.ok(soft(await line()) < 0.012, 'at rest in space')
  await t.menu('3D', 'Add a 3D camera')
  await page.getByLabel('Look at: across value', { exact: true }).waitFor({ state: 'attached' })
  await t.seek(1200)
  await set('Look at: across', 50)
  await mark('Look at: across')
  await t.seek(2200)
  await set('Look at: across', 100)
  await ease('linear')
  await t.seek(1200)
  await ease('linear')
  await t.seek(1700)
  await page.waitForTimeout(600)
  const flown = await line()
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })
  assert.ok(soft(flown) > 0.02 && soft(flown) < 0.06, 'the camera moves half as fast: ' + soft(flown))
  console.log('Motion blur: width, direction, middle, rest, whole video, export, 3D, camera')
})
