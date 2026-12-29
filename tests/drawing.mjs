// Drawings: groups, colors, lines that draw themselves, repeaters, joined areas and gradients, in the preview,
// the export and after saving, and the panel that changes them.
import { run, assert } from './helper.mjs'
import { zipped } from './made.mjs'
await run(async (t, page, dir) => {
  const back = t.image('back', '0x2040c0', '640x360'), RED = [208, 32, 32], BLUE = [32, 64, 192], GREEN = [32, 160, 64], WHITE = [255, 255, 255]
  const red = '#d02020', green = '#20a040', path = (...p) => [{ t: 0, p: p.flatMap(([x, y]) => [x, y, 0, 0, 0, 0]) }], k = (...list) => list.map(([t, v]) => ({ t, v }))
  // The item is as large as the frame, and its zero point lies in the middle: 640 × 360 units.
  const list = [
    // In front of all: a green box in a group that moves 100 to the right and is made twice as large.
    { is: 'group', name: 'Box', x: k([1000, -260], [3000, -160]), y: -130, sx: 200, sy: 200, list: [{ is: 'rect', w: 20, h: 20 }, { is: 'fill', color: green }] },
    { is: 'group', name: 'Under it', list: [{ is: 'rect', x: -210, y: -130, w: 200, h: 60 }, { is: 'fill', color: red }] },
    // A line that is half drawn, five times below each other.
    { is: 'group', name: 'Lines', list: [{ is: 'path', open: true, lines: path([-300, -60], [-100, -60]) }, { is: 'trim', to: k([1000, 0], [3000, 100]) }, { is: 'stroke', color: '#ffffff', width: 12, cap: 'butt' }, { is: 'repeat', count: 5, x: 0, y: 20 }] },
    // Areas: taken away, shared, and left out where they meet.
    ...['subtract', 'intersect', 'exclude'].map((how, i) => ({ is: 'group', name: how, x: 40 + i * 110, y: -100, list: [{ is: 'rect', w: 80, h: 80 }, { is: 'rect', x: 20, y: 0, w: 80, h: 40 }, { is: 'join', how }, { is: 'fill', color: red }] })),
    // A trim of the whole drawing also shortens the lines of a group above it.
    { is: 'group', name: 'Outer', y: 80, list: [{ is: 'group', name: 'Inner', list: [{ is: 'path', open: true, lines: path([20, 0], [300, 0]) }, { is: 'stroke', color: green, width: 20, cap: 'butt' }] }, { is: 'trim', from: 50 }] },
    { is: 'group', name: 'Blend', x: -200, y: 130, list: [{ is: 'rect', w: 200, h: 40 }, { is: 'fill', grad: { x1: -100, y1: 0, x2: 100, y2: 0, stops: [{ t: 0, p: [0, 1, 0, 0, 1, 1, 0, 0, 1, 1] }] } }] },
    { is: 'group', name: 'Dashes', x: 160, y: 140, list: [{ is: 'path', open: true, lines: path([-120, 0], [120, 0]) }, { is: 'stroke', color: '#ffffff', width: 20, cap: 'butt', dash: [40, 40] }] },
  ]
  const file = await zipped(dir, 'drawing', {
    assets: [{ id: 'back', kind: 'image', file: back, durationMs: 4000 }],
    clips: [{ id: 'c1', assetId: 'back', inMs: 0, outMs: 4000, muted: false }],
    studio: { tracks: [{ id: 'd', assetId: '', gen: 'drawing', name: 'Lines', start: 0, from: 0, to: 4000, gain: 0, panel: '', locked: false, lane: 0, x: 50, y: 50, width: 100, opacity: 1, fade: 0, look: { v: { ratio: 56.25 }, d: { box: [-320, -180, 640, 360], list } } }] },
  })
  await page.locator('input[type=file][accept*=monocut]').first().setInputFiles(file)
  await page.locator('.clip').first().waitFor()
  const near = (a, b, what) => assert.ok(a.every((v, i) => Math.abs(v - b[i]) < 26), `${what}: ${a} instead of ${b}`), at = (x, y) => t.color(x / 640 + 0.5, y / 360 + 0.5)
  const check = async (what) => {
    await t.seek(2000)
    near(await at(-210, -130), GREEN, what + ' box in front, half of the way')
    near(await at(-260, -130), RED, what + ' where the box was')
    near(await at(-250, 20), WHITE, what + ' last line, drawn part')
    near(await at(-150, 20), BLUE, what + ' last line, rest')
    near(await at(-250, -50), BLUE, what + ' between two lines')
    near(await at(10, -100), RED, what + ' what stays of the first area')
    near(await at(60, -100), BLUE, what + ' what was taken away')
    near(await at(95, -100), BLUE, what + ' the area that takes away is not seen')
    near(await at(160, -100), RED, what + ' where both meet')
    near(await at(120, -100), BLUE, what + ' where they do not')
    near(await at(230, -100), RED, what + ' only the first one')
    near(await at(275, -100), BLUE, what + ' the hole')
    near(await at(305, -100), RED, what + ' only the second one')
    near(await at(80, 80), BLUE, what + ' shortened from outside')
    near(await at(240, 80), GREEN, what + ' the rest of that line')
    near(await at(-290, 130), [242, 0, 13], what + ' start of the blend')
    near(await at(-110, 130), [13, 0, 242], what + ' end of the blend')
    near(await at(60, 140), WHITE, what + ' first dash')
    near(await at(100, 140), BLUE, what + ' first gap')
  }
  await check('preview')
  const film = await t.export('mp4')
  near(t.pixel(film, 2, '8:8:iw*0.171875-4:ih*0.138889-4'), GREEN, 'export of the box')
  near(t.pixel(film, 2, '8:8:iw*0.59375-4:ih*0.222222-4'), BLUE, 'export of the hole')
  // The panel: another color, a step more, and what a repeater does without its line.
  await page.locator('.mt-bar', { hasText: 'Lines' }).first().click()
  const panel = page.locator('#inspector details', { has: page.locator('summary', { hasText: /^Drawing$/ }) })
  await panel.evaluate((d) => (d.open = true))
  await panel.getByLabel('Color of Fill').first().fill('#ffffff')
  near(await at(-210, -130), WHITE, 'a new color')
  await panel.getByRole('spinbutton', { name: 'X of Box' }).fill('-240')
  await panel.getByRole('spinbutton', { name: 'X of Box' }).press('Enter')
  near(await at(-240, -130), WHITE, 'a typed place sets a key here')
  await t.seek(3000)
  near(await at(-160, -130), WHITE, 'the other keys stay')
  await t.seek(2000)
  await panel.locator('.effect-card', { has: page.locator('strong', { hasText: /^Lines$/ }) }).first().getByRole('spinbutton', { name: 'Copies of Repeat' }).fill('1')
  await page.keyboard.press('Enter')
  near(await at(-250, 20), BLUE, 'only one copy')
  await panel.getByLabel('Add to the drawing').selectOption('ellipse')
  await panel.getByLabel('Add to the drawing').selectOption('fill')
  near(await at(0, 0), WHITE, 'a new circle with a new color')
  for (let i = 0; i < 5; i++) await page.keyboard.press('Control+z')
  await check('undone')
  // One from the library.
  await page.getByRole('button', { name: 'Shapes', exact: true }).first().click()
  await page.locator('.card', { hasText: 'Box that draws itself' }).click()
  await page.locator('.mt-bar', { hasText: 'Box that draws itself' }).first().waitFor()
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })
}, { start: false })
