// Color grading: wheels, curves, color selection, windows, nodes, balance, matching, keyframes, stills, export and reopening.
import { join } from 'node:path'
import { writeFile } from 'node:fs/promises'
import { ffmpeg, run, assert } from './helper.mjs'
import { convert, SPACES } from '../web/spaces.ts'
await run(async (t, page, dir) => {
  // Left half dull red, right half dull blue, with a gray bar in the middle.
  const file = join(dir, 'two.mp4')
  ffmpeg('-f', 'lavfi', '-i', 'color=c=0x804040:s=320x180:r=24:d=3', '-vf', 'drawbox=x=160:y=0:w=160:h=180:color=0x404080:t=fill,drawbox=x=140:y=0:w=40:h=180:color=0x808080:t=fill', '-c:v', 'libx264', '-crf', '4', '-pix_fmt', 'yuv444p', file)
  const plain = t.image('gray', '0x506070')
  await t.add([file, plain], 2)
  await page.locator('.clip').first().click()
  await t.seek(300)
  await page.keyboard.press('Alt+2')
  await page.locator('#grade .node').waitFor()
  // The ready-made grades show the picture of the clip as soon as the page is open.
  await page.waitForFunction(() => {
    const all = [...document.querySelectorAll('.grade-looks canvas')]
    return all.length > 5 && all.every((c) => c.getContext('2d').getImageData(0, 0, c.width, c.height).data.some((v, i) => i % 4 < 3 && v > 40))
  })
  const near = (a, b, d, what) => assert.ok(a.every((v, i) => Math.abs(v - b[i]) <= d), `${what}: ${a} should be near ${b}`)
  const left = () => t.color(0.2), right = () => t.color(0.8), middle = () => t.color(0.5)
  const box = (label) => page.locator('#grade').getByLabel(label, { exact: true }).first()
  const type = async (label, v) => (await box(label).fill(String(v)), await box(label).press('Tab'))
  const [red, blue, gray] = [await left(), await right(), await middle()]
  near(red, [128, 64, 64], 8, 'left')

  // Gain doubles at 83.3, saturation 0 is gray.
  await type('Gain level', 41.7)
  near(await middle(), gray.map((v) => v * 1.414), 6, 'gain')
  await page.keyboard.press('Control+z')
  near(await middle(), gray, 2, 'undone')
  await type('Saturation', 0)
  const flat = await left()
  assert.ok(Math.max(...flat) - Math.min(...flat) < 4, 'no color left: ' + flat)
  await page.keyboard.press('Control+z')

  // Dragging a wheel towards red.
  const wheel = await page.locator('.grade-wheel canvas').nth(1).boundingBox()
  await page.mouse.move(wheel.x + wheel.width / 2, wheel.y + wheel.height / 2)
  await page.mouse.down()
  await page.mouse.move(wheel.x + wheel.width / 2 + 20, wheel.y + wheel.height / 2)
  await page.mouse.move(wheel.x + wheel.width / 2 + 40, wheel.y + wheel.height / 2)
  await page.mouse.up()
  const warm = await middle()
  assert.ok(warm[0] > gray[0] + 8 && warm[2] < gray[2], 'warmer middle: ' + warm)
  await page.keyboard.press('Control+z')
  near(await middle(), gray, 2, 'one step for one drag')

  // Red of the gain alone, first as it is and then without changing how bright it is.
  await type('Gain red', 60)
  const redder = await middle(), light = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
  assert.ok(light(redder) > light(gray) + 10, 'brighter as well: ' + redder)
  await type('Keep brightness', 100)
  const kept = await middle()
  assert.ok(kept[0] > gray[0] + 20 && kept[1] < gray[1] - 5 && Math.abs(light(kept) - light(gray)) < 3, 'another color, as bright as before: ' + kept)
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Control+z')
  near(await middle(), gray, 2, 'wheels undone')

  // From one color space to another: the GPU gives what the sums give.
  for (const [from, to] of [['sgamut3cine/slog3', ''], ['rec2020/applelog', 'rec709/srgb'], ['rec709/g24', 'dwg/davinci'], ['rec2020/nlog', 'rec709/rec709'], ['rec709/srgb', 'awg4/logc4'], ['ap1/acescct', 'p3/g26'], ['cinema/clog3', '']]) {
    await box('Color space from').selectOption(from)
    await box('Color space to').selectOption(to)
    for (const [name, now, was] of [['left', await left(), red], ['middle', await middle(), gray]])
      near(now, convert(from, to || SPACES[0][0], was.map((v) => v / 255)).map((v) => Math.max(0, Math.min(255, v * 255))), 3, `${from} to ${to || 'the screen'}, ${name}`)
  }
  await box('Color space from').selectOption('')
  near(await middle(), gray, 2, 'colors as they are')

  // Red made of blue alone, and the node laid over its own input.
  const tab = (name) => page.locator('#grade').getByText(name, { exact: true }).first().click(), part = async (label, v) => { const i = page.locator(`.grade-mix input[type=number][aria-label="${label}"]`); await i.fill(String(v)); await i.press('Tab') }
  await tab('RGB mixer')
  await part('Red in red', 0)
  await part('Blue in red', 100)
  near(await left(), [red[2], red[1], red[2]], 3, 'red made of blue')
  await part('Red in red', 100)
  await part('Blue in red', 0)
  near(await left(), red, 2, 'mixer back')
  for (const [mode, sum] of [['screen', (v) => 255 - ((255 - v) * (255 - v)) / 255], ['multiply', (v) => (v * v) / 255], ['add', (v) => v * 2]]) {
    await box('Laid over the picture as').selectOption(mode)
    near(await left(), red.map((v) => Math.min(255, sum(v))), 3, 'laid over as ' + mode)
  }
  await box('Laid over the picture as').selectOption('')
  near(await left(), red, 2, 'in place of the picture')
  await tab('Primary wheels')

  // A color table on this node: it sees what the wheels gave, and the picture comes back without it.
  const around = join(dir, 'Around.cube')
  await writeFile(around, 'TITLE "Around"\nLUT_1D_SIZE 2\n1 1 1\n0 0 0\n')
  await t.pick(() => box('Color table of this node').selectOption('+'), around)
  await page.waitForFunction(() => document.querySelector('[aria-label="Color table of this node"]').selectedOptions[0].text === 'Around.cube')
  near(await left(), red.map((v) => 255 - v), 3, 'table')
  await type('Saturation', 0)
  const turned = await left()
  assert.ok(Math.max(...turned) - Math.min(...turned) < 4 && turned[1] > 160, 'no color before the table: ' + turned)
  await page.keyboard.press('Control+z')
  await box('Color table of this node').selectOption('')
  near(await left(), red, 2, 'without the table')

  // Pick the red half and turn only that one.
  const stage = await page.locator('#stage').boundingBox()
  const frame = await page.locator('#monitor').evaluate((c) => c.width / c.height)
  const h = Math.min(stage.height, stage.width / frame), w = h * frame
  const spot = (x, y) => [stage.x + stage.width / 2 + (x - 0.5) * w, stage.y + stage.height / 2 + (y - 0.5) * h]
  await page.locator('#grade').getByRole('button', { name: 'Pick', exact: true }).last().click()
  await page.mouse.click(...spot(0.2, 0.5))
  await page.locator('#grade button[aria-pressed=true]', { hasText: /^On$/ }).waitFor()
  await type('Saturation', 0)
  const only = await left()
  assert.ok(Math.max(...only) - Math.min(...only) < 12, 'red lost its color: ' + only)
  near(await right(), blue, 4, 'blue is untouched')
  await page.locator('#grade').getByRole('button', { name: 'Show', exact: true }).click()
  near(await left(), red, 8, 'selection shows the original')
  const hidden = await right()
  assert.ok(Math.max(...hidden) - Math.min(...hidden) < 6, 'the rest is gray: ' + hidden)
  await page.locator('#grade').getByRole('button', { name: 'Show', exact: true }).click()

  // A second node with a window on the right half.
  await t.click('Add a node after this one')
  await page.locator('#grade .node').nth(1).waitFor()
  await page.locator('#grade').getByRole('button', { name: 'Window', exact: true }).click()
  await page.locator('#grade').getByRole('button', { name: 'Box', exact: true }).click()
  for (const [name, v] of [['Window X', 80], ['Window width', 30], ['Window height', 300], ['Window softness', 0]]) await type(name, v)
  await type('Exposure', 1)
  near(await right(), blue.map((v) => Math.min(255, v * 2)), 8, 'brighter in the window')
  near(await middle(), gray, 3, 'nothing outside')
  await page.locator('.grade-window [data-grip=move]').waitFor()
  // Bypass one node, then the whole grade.
  await page.locator('#grade .node').nth(1).dblclick()
  near(await right(), blue, 4, 'node off')
  await page.locator('#grade .node').nth(1).dblclick()
  await page.keyboard.press('Shift+G')
  near(await left(), red, 4, 'grade off')
  await page.keyboard.press('Shift+G')

  // Hue against saturation through the curve: every blue gets stronger.
  await page.getByLabel('Curve').selectOption('hs')
  await page.locator('#grade').getByRole('button', { name: 'Pick', exact: true }).first().click()
  await page.mouse.click(...spot(0.8, 0.5))
  const curve = await page.locator('.grade-curve').boundingBox()
  await page.waitForTimeout(200)
  await page.mouse.move(curve.x + curve.width * 0.667, curve.y + curve.height * 0.47)
  await page.mouse.down()
  await page.mouse.move(curve.x + curve.width * 0.667, curve.y + 10, { steps: 4 })
  await page.mouse.up()
  const strong = await right()
  assert.ok(strong[0] < blue[0] * 2 - 6 && strong[2] > 250, 'stronger blue: ' + strong)

  // Keep a still, use it on the other clip, match, and take the grade to every clip.
  await t.click('Grab a still')
  await page.locator('.grade-stills figure').waitFor()
  const graded = await left()
  await t.seek(4000)
  await page.locator('.clip').nth(1).click()
  const dull = await middle()
  await t.click('Auto')
  const balanced = await middle()
  assert.ok(Math.max(...balanced) - Math.min(...balanced) < Math.max(...dull) - Math.min(...dull), `less of a color cast: ${dull} to ${balanced}`)
  await page.keyboard.press('Control+z')
  await page.locator('.grade-stills').getByRole('button', { name: 'Apply', exact: true }).click()
  await page.locator('#grade .node').nth(1).waitFor()

  // Keyframes on a wheel.
  await t.seek(300)
  await page.locator('.clip').first().click()
  await page.locator('#grade .node').first().click()
  await t.seek(300)
  await page.getByLabel('Keyframe for Offset here').click()
  await t.seek(2300)
  await type('Offset level', 60)
  const late = await left()
  await t.seek(300)
  near(await left(), graded, 4, 'start of the animation')
  assert.ok(late[0] > graded[0] + 30, 'end of the animation: ' + late)

  // Export and reopen show the same picture.
  const out = await t.export('mp4')
  near(t.pixel(out, 0.3, 'iw/8:ih/2:iw/8:ih/4'), graded, 9, 'exported left')
  await page.waitForTimeout(1300)
  await page.reload()
  await page.locator('.recent-open').first().click()
  await page.locator('#grade .node').nth(1).waitFor()
  await t.seek(300)
  near(await left(), graded, 3, 'reopened')
  console.log('Wheels, curves, color selection, windows, nodes, stills, balance, keyframes, export and reopening')
})
