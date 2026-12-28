// Effects keep pictures the right way up and their edges clean, for stills and video, in the preview and the export.
import { run, assert, ffmpeg } from './helper.mjs'
import { join } from 'node:path'
await run(async (t, page, dir) => {
  // Red above blue; the left third of the still is half transparent.
  const still = join(dir, 'two.png'), movie = join(dir, 'two.mp4')
  const two = ['-f', 'lavfi', '-i', 'color=red:s=640x180:d=2:r=24', '-f', 'lavfi', '-i', 'color=blue:s=640x180:d=2:r=24']
  ffmpeg(...two, '-filter_complex', "vstack,format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='if(lt(X,210),128,255)'", '-frames:v', '1', still)
  ffmpeg(...two, '-filter_complex', 'vstack', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', movie)
  await t.add([still, movie], 2)
  const open = async (name) => {
    const d = page.locator('.inspector details').filter({ has: page.locator('summary', { hasText: name }) }).first()
    if ((await d.getAttribute('open')) === null) await d.locator('summary').click()
  }
  const red = (c, note) => assert.ok(c[0] > 120 && c[2] < 70, note + ' is red: ' + c), blue = (c, note) => assert.ok(c[2] > 120 && c[0] < 70, note + ' is blue: ' + c)
  for (const [i, at, what] of [[0, 1000, 'still'], [1, 6000, 'video']]) {
    await page.locator('.clip').nth(i).click()
    await open('Color')
    await open('Effects')
    for (const [name, value, back] of [['Saturation', 90, 100], ['Blur', 12, 0], ['Glow', 25, 0]]) {
      await t.set(name + ' value', value)
      // The second look comes from the kept copy.
      for (const ms of [at, at + 200, at + 400]) {
        await t.seek(ms)
        red(await t.color(0.6, 0.15), `${what} with ${name}, top`)
        blue(await t.color(0.6, 0.85), `${what} with ${name}, bottom`)
      }
      if (!i) {
        const c = await t.color(0.15, 0.15)
        assert.ok(c[0] > 95 && c[0] < 175, `half transparent with ${name}: ${c}`)
      }
      await t.set(name + ' value', back)
    }
    await t.set('Saturation value', 90)
  }
  const file = await t.export('webm')
  for (const [at, what] of [[1, 'still'], [6, 'video']]) {
    red(t.pixel(file, at, '40:40:380:20'), 'exported ' + what + ', top')
    blue(t.pixel(file, at, '40:40:380:300'), 'exported ' + what + ', bottom')
  }
  console.log('Color, blur and glow on a still and a video, preview and export')
})
