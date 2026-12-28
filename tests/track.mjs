// Following a moving part of a video: a grade window with its size, and a title.
import { join } from 'node:path'
import { ffmpeg, run, assert } from './helper.mjs'
await run(async (t, page, dir) => {
  // A detailed square moves right and down over a busy background.
  const file = join(dir, 'move.mp4')
  ffmpeg('-f', 'lavfi', '-i', 'mandelbrot=s=640x360:r=24:end_pts=9999999:maxiter=60', '-f', 'lavfi', '-i', 'testsrc2=s=80x80:r=24', '-filter_complex',
    "[0]eq=saturation=0.2:contrast=0.5[b];[1]loop=-1:1,setpts=N/24/TB[f];[b][f]overlay=x='60+t*120':y='40+t*50':shortest=1", '-t', '3', '-c:v', 'libx264', '-crf', '12', '-pix_fmt', 'yuv420p', file)
  // Center of the square, in percent.
  const place = (s) => [((100 + s * 120) / 640) * 100, ((80 + s * 50) / 360) * 100]
  await t.add([file], 1)
  await page.locator('.clip').first().click()
  await page.keyboard.press('Alt+2')
  const panel = page.locator('#grade')
  await panel.locator('.node').waitFor()
  await t.seek(1500)
  await panel.getByRole('button', { name: 'Window', exact: true }).click()
  await panel.getByRole('button', { name: 'Box', exact: true }).click()
  const box = (label) => panel.getByLabel(label, { exact: true }).first()
  const [x, y] = place(1.5)
  for (const [name, v] of [['Window X', x], ['Window Y', y], ['Window width', 13], ['Window height', 23]]) (await box(name).fill(v.toFixed(1)), await box(name).press('Tab'))
  await t.click('Track')
  await page.locator('.toast', { hasText: 'follows' }).waitFor({ timeout: 40000 })
  const at = async (ms) => {
    await t.seek(ms)
    await page.waitForTimeout(250)
    return [Number(await box('Window X').inputValue()), Number(await box('Window Y').inputValue()), Number(await box('Window width').inputValue())]
  }
  for (const s of [0.2, 0.9, 2.2, 2.8]) {
    const got = await at(s * 1000), want = place(s)
    assert.ok(Math.abs(got[0] - want[0]) < 1.6 && Math.abs(got[1] - want[1]) < 2, `window at ${s}s: ${got} should be near ${want}`)
    assert.ok(got[2] > 10.5 && got[2] < 15.5, 'keeps its size: ' + got[2])
  }
  // One undo takes the whole track back.
  await page.keyboard.press('Control+z')
  const still = await at(200)
  assert.ok(Math.abs(still[0] - x) < 0.2, 'undone: ' + still)

  // A title sticks to the same square.
  await page.keyboard.press('Alt+1')
  await t.seek(300)
  await page.keyboard.press('t')
  await t.seek(1000)
  await t.click('Follow the video…')
  const stage = await page.locator('#stage').boundingBox()
  const h = Math.min(stage.height, (stage.width * 360) / 640), w = (h * 640) / 360
  const [px, py] = place(1)
  await page.mouse.click(stage.x + stage.width / 2 + (px / 100 - 0.5) * w, stage.y + stage.height / 2 + (py / 100 - 0.5) * h)
  await page.locator('.toast', { hasText: 'follows' }).waitFor({ timeout: 40000 })
  const title = async (ms) => (await t.seek(ms), await page.waitForTimeout(250), Number(await page.getByLabel('Position X value', { exact: true }).inputValue()))
  const moved = (await title(2500)) - (await title(500))
  assert.ok(Math.abs(moved - (240 / 640) * 100) < 2.5, 'the title moved with it: ' + moved)
  console.log('Tracked window, one undo, and a title that follows')
})
