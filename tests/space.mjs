// 3D: depth zero matches 2D, camera, solids, light, 3D files, keys, saving, undo and export.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ffmpeg, run, assert } from './helper.mjs'
await run(async (t, page, dir) => {
  // Four colored quarters show at once whether a picture moved, turned or changed its colors.
  const file = join(dir, 'quarters.png')
  ffmpeg('-f', 'lavfi', '-i', 'color=c=0xc03020:s=320x180', '-f', 'lavfi', '-i', 'color=c=0x20a040:s=320x180', '-f', 'lavfi', '-i', 'color=c=0x3050c0:s=320x180', '-f', 'lavfi', '-i', 'color=c=0xd0c040:s=320x180',
    '-filter_complex', '[0][1]hstack[a];[2][3]hstack[b];[a][b]vstack', '-frames:v', '1', file)
  await t.add([file], 1)
  const POINTS = [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75], [0.03, 0.04], [0.97, 0.96]]
  const colors = async () => {
    const out = []
    for (const p of POINTS) out.push(await t.color(...p))
    return out
  }
  const near = (a, b, by, what) => a.flat().forEach((v, i) => assert.ok(Math.abs(v - b.flat()[i]) <= by, `${what}: ${JSON.stringify(a)} and ${JSON.stringify(b)}`))
  const open = (name) => page.locator('#inspector details', { has: page.locator('summary', { hasText: name }) }).first().evaluate((d) => (d.open = true))
  const card = (name) => page.locator('#shelf .card', { has: page.locator('span', { hasText: new RegExp('^' + name + '$') }) }).click()
  const flat = await colors()
  await page.locator('.clip').click()
  await open('3D')
  await page.getByLabel('Stand in 3D').check()
  near(await colors(), flat, 2, 'depth zero looks as it does in 2D')

  // Turned by a quarter it is seen from the edge, and nothing is left at the sides.
  await t.set('Turn value', 90)
  near([await t.color(0.25, 0.25)], [[0, 0, 0]], 3, 'seen from the edge')
  await t.set('Turn value', 0)

  // A camera at twice the distance shows the picture at half its size.
  await t.menu('3D', 'Add a 3D camera')
  near(await colors(), flat, 2, 'a new camera changes nothing')
  await t.set('Distance value', 200)
  near([await t.color(0.2, 0.5)], [[0, 0, 0]], 3, 'outside of the smaller picture')
  near([await t.color(0.3, 0.3)], [flat[0]], 3, 'inside of the smaller picture')
  // The lens alone does not change what stands at depth zero.
  await t.set('Distance value', 100)
  await t.set('Lens value', 24)
  near(await colors(), flat, 2, 'the lens keeps depth zero')

  // A solid in one flat color, moved with the keyboard in the 3D workspace.
  await page.keyboard.press('Alt+7')
  await page.locator('#shelf .card').first().waitFor()
  await card('Sphere')
  await open('Material')
  await page.locator('#inspector').getByLabel('Finish').selectOption('flat')
  const [r, g, b] = await t.color()
  assert.ok(Math.abs(r - 0xff) < 3 && Math.abs(g - 0x6b) < 3 && Math.abs(b - 0x81) < 3, 'color of the ball ' + [r, g, b])
  const stage = await page.locator('#monitor').boundingBox()
  await page.mouse.move(stage.x + stage.width * 0.8, stage.y + stage.height * 0.7)
  for (const k of ['g', 'x', '4', '0', 'Enter']) await page.keyboard.press(k)
  await page.waitForTimeout(150)
  const x = Number(await page.getByLabel('Position X value').inputValue())
  assert.ok(Math.abs(x - (50 + 40 / (16 / 9))) < 0.1, 'moved by 40 to the right: ' + x)
  assert.ok((await t.color(x / 100, 0.5))[0] > 250, 'the ball is there')
  await page.keyboard.press('Control+z')
  await page.waitForTimeout(200)
  assert.equal(Number(await page.getByLabel('Position X value').inputValue()), 50, 'one undo step')
  // Pulling the red arrow does the same.
  const arrow = await page.locator('#gizmo .grab[data-axis=x]').boundingBox()
  await page.mouse.move(arrow.x + arrow.width - 6, arrow.y + arrow.height / 2)
  await page.mouse.down()
  await page.mouse.move(arrow.x + arrow.width + 74, arrow.y + arrow.height / 2 + 9, { steps: 4 })
  await page.mouse.up()
  const pulled = Number(await page.getByLabel('Position X value').inputValue())
  assert.ok(Math.abs(pulled - (50 + (80 / stage.width) * 100)) < 1.2, 'pulled along X: ' + pulled)
  assert.equal(Number(await page.getByLabel('Position Y value').inputValue()), 50, 'only along X')

  // Light: a white wall under a green lamp turns green.
  await card('Plane')
  await open('Material')
  await page.locator('#inspector').getByLabel('Color', { exact: true }).fill('#ffffff')
  const grey = await t.color(0.45, 0.45)
  assert.ok(Math.max(...grey) - Math.min(...grey) < 14, 'the usual light has no color: ' + grey)
  await card('Lamp')
  await page.locator('#inspector').getByLabel('Color', { exact: true }).fill('#00ff00')
  const green = await t.color(0.45, 0.45)
  assert.ok(green[1] > green[0] + 40 && green[1] > green[2] + 40, 'green light: ' + green)

  // 3D files come in through the normal import.
  const obj = join(dir, 'box.obj')
  const v = [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]]
  writeFileSync(obj, v.map((p) => 'v ' + p.join(' ')).join('\n') + '\nf 1 4 3 2\nf 5 6 7 8\nf 1 2 6 5\nf 4 8 7 3\nf 1 5 8 4\nf 2 3 7 6\n')
  await t.add([obj])
  await page.locator('.inspector-title', { hasText: 'box.obj' }).waitFor()
  await open('Material')
  await page.locator('#inspector').getByLabel('Finish').selectOption('flat')
  await page.locator('#inspector').getByLabel('Color', { exact: true }).fill('#ff8800')
  near([await t.color()], [[255, 136, 0]], 3, 'the box from the file')

  // The free view shows the scene from elsewhere and never changes the video.
  const seen = await colors()
  await page.keyboard.press('Escape')
  await page.locator('.space-bar').getByRole('button', { name: 'Free view' }).click()
  await page.locator('.space-bar').getByRole('button', { name: 'Top' }).click()
  assert.notDeepEqual(await colors(), seen)
  await page.keyboard.press('Alt+1')
  near(await colors(), seen, 1, 'back in the camera view')

  // The finished file is the same picture.
  const out = await t.export('mp4', {})
  for (const [i, [px, py]] of POINTS.entries()) {
    const got = t.pixel(out, 1, `16:16:${Math.round(1280 * px) - 8 > 0 ? `iw*${px}-8` : 0}:ih*${py}-8`)
    near([got], [seen[i]], 9, 'exported ' + px + ',' + py)
  }

  // Saved, closed and opened again.
  await page.keyboard.press('Control+s')
  const wait = page.waitForEvent('download')
  await page.getByText('Download project').click()
  const saved = join(dir, 'space.monocut')
  await (await wait).saveAs(saved)
  await page.reload()
  await page.locator('input[type=file][accept^=".monocut"]').first().setInputFiles(saved)
  await page.locator('.clip').first().waitFor()
  await page.waitForTimeout(500)
  near(await colors(), seen, 2, 'after opening again')

  // Layers spread in depth look the same from the front, and different from the side.
  await page.reload()
  await t.click('Create project')
  await t.add([file], 1)
  await t.click('Shapes')
  await card('Rectangle')
  const before = await colors()
  await t.menu('3D', 'Spread the layers in depth')
  near(await colors(), before, 3, 'spread keeps the front view')
  assert.equal(Number(await page.getByLabel('Depth value').inputValue()), 0, 'the top layer stays')
  await t.menu('3D', 'Add a 3D camera')
  await t.set('Turn value', 30)
  assert.ok((await t.color(0.97, 0.5)).join() !== before[5].join(), 'the camera looks from the side')
  console.log('Depth zero, camera, lens, solids, light, keys, arrows, 3D files, free view, export, reopening and spreading')
})
