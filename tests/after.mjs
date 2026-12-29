// A project of After Effects: layers, keyframes, expressions, parents, masks, mattes, drawings, nested compositions,
// other speeds and time that is mapped anew, in the preview, the export and after saving.
import { run, assert, ffmpeg } from './helper.mjs'
import { afterEffects } from './made.mjs'
import { join } from 'node:path'
import { writeFileSync } from 'node:fs'
await run(async (t, page, dir) => {
  // Two seconds red, then two seconds blue.
  const film = join(dir, 'two.mp4'), file = join(dir, 'title.aep')
  ffmpeg('-f', 'lavfi', '-i', 'color=c=0xd02020:s=320x180:r=25:d=2', '-f', 'lavfi', '-i', 'color=c=0x2040d0:s=320x180:r=25:d=2', '-filter_complex', '[0][1]concat=n=2', '-c:v', 'libx264', '-g', '10', '-pix_fmt', 'yuv420p', film)
  const at = (...more) => ['ADBE Transform Group', more], middle = [0.5, 0.5, 0], big = [2, 2, 1]
  writeFileSync(file, afterEffects([
    { id: 1, file: 'two.mp4', w: 320, h: 180, seconds: 4, fps: 25 },
    { id: 2, solid: 'White', color: '#f0f0f0', w: 40, h: 40 },
    { id: 3, solid: 'Null 1', color: '#ffffff', w: 100, h: 100 },
    { id: 4, solid: 'Window', color: '#808080', w: 100, h: 60 },
    { id: 5, solid: 'Half', color: '#20a0d0', w: 200, h: 100 },
    { id: 6, solid: 'Yellow', color: '#e0c020', w: 640, h: 360 },
    { id: 10, comp: 'Inside', w: 640, h: 360, fps: 25, seconds: 6, layers: [{ id: 1, name: 'Yellow', source: 6, out: 6, props: [at(['ADBE Anchor Point', middle], ['ADBE Position', [320, 180, 0]])] }] },
    {
      id: 11, comp: 'Main', w: 640, h: 360, fps: 25, seconds: 6,
      layers: [
        { id: 1, name: 'Title', kind: 'text', out: 6, props: [['ADBE Text Properties', [['ADBE Text Document', { words: 'HELLO', font: 'Arial-Black', size: 60 }]]], at(['ADBE Anchor Point', [0, 0, 0]], ['ADBE Position', [320, 60, 0]])] },
        // Goes to the right by an expression that reads its own height and the time.
        { id: 2, name: 'Mover', kind: 'shape', out: 6, props: [['ADBE Root Vectors Group', [['ADBE Vector Group', [['ADBE Vectors Group', [['ADBE Vector Shape - Rect', [['ADBE Vector Rect Size', [60, 60]]]], ['ADBE Vector Graphic - Fill', [['ADBE Vector Fill Color', [255, 32, 160, 64]]]]]]]]]], at(['ADBE Anchor Point', [0, 0, 0]], ['ADBE Position', { v: [0, 110, 0], script: 'var speed = 100;\n[60 + time * speed, value[1]]' }])] },
        { id: 3, name: 'Arm', source: 3, out: 6, flags: { none: true }, props: [at(['ADBE Anchor Point', [0, 0, 0]], ['ADBE Position', [320, 180, 0]], ['ADBE Rotate Z', { keys: [[1, 0, 'ease'], [3, 90, 'ease']] }])] },
        // Hangs on the arm, and is not white but what the effect says.
        { id: 4, name: 'Hand', source: 2, out: 6, parent: 3, props: [['ADBE Effect Parade', [['ADBE Fill', { effect: 'ADBE Fill', name: 'Fill', p: { 2: [255, 208, 32, 208] } }]]], at(['ADBE Anchor Point', middle], ['ADBE Position', [100, 0, 0]])] },
        { id: 5, name: 'Window', source: 4, out: 6, flags: { hidden: true }, props: [at(['ADBE Anchor Point', middle], ['ADBE Position', [560, 300, 0]])] },
        { id: 6, name: 'Card', source: 10, out: 6, matte: 1, by: 5, props: [at(['ADBE Anchor Point', middle], ['ADBE Position', [320, 180, 0]])] },
        // Only its left half is left. The other effect is not known anywhere.
        { id: 7, name: 'Half', source: 5, out: 6, props: [['ADBE Mask Parade', [['ADBE Mask Atom', [['ADBE Mask Shape', { line: [[0, 0], [0.5, 0], [0.5, 1], [0, 1]] }]]]]], ['ADBE Effect Parade', [['ACME Unheard', { effect: 'ACME Unheard', name: 'Unheard', p: { 1: 5 } }]]], at(['ADBE Anchor Point', middle], ['ADBE Position', [120, 290, 0]])] },
        // From three to five seconds the film runs backwards.
        { id: 8, name: 'Back', source: 1, in: 3, out: 5, props: [['ADBE Time Remapping', { keys: [[3, 3], [5, 1]] }], at(['ADBE Anchor Point', middle], ['ADBE Position', [320, 180, 0]], ['ADBE Scale', big])] },
        // All of the film in half of the time.
        { id: 9, name: 'Fast', source: 1, out: 4, stretch: 0.5, props: [at(['ADBE Anchor Point', middle], ['ADBE Position', [320, 180, 0]], ['ADBE Scale', big])] },
      ],
    },
  ]))
  await page.locator('input[type=file][accept*=".aep"]').first().setInputFiles(file)
  const dialog = page.getByRole('dialog')
  await dialog.locator('.need li').first().waitFor()
  assert.equal(await dialog.locator('.need .gone').count(), 1)
  assert.deepEqual(await dialog.locator('select option').allTextContents(), ['Main', 'Inside'])
  await dialog.locator('input.files').setInputFiles([film])
  await dialog.getByRole('button', { name: /^Open/ }).last().click()
  const list = page.getByRole('dialog', { name: 'What came over' })
  await list.waitFor()
  const told = async (how) => (await list.locator(`.came.${how} li`).allTextContents()).join('\n')
  assert.match(await told('left'), /Unheard/)
  assert.match(await told('same'), /Fill/)
  assert.doesNotMatch((await told('left')) + (await told('close')), /expression/)
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT.replace('.png', '-list.png') })
  await list.getByRole('button', { name: 'Start editing' }).click()
  await page.locator('.mt-bar', { hasText: 'Mover' }).first().waitFor()
  const near = (a, b, what, by = 30) => assert.ok(a.every((v, i) => Math.abs(v - b[i]) < by), `${what}: ${a} instead of ${b}`), color = (x, y) => t.color(x / 640, y / 360)
  const RED = [208, 32, 32], BLUE = [32, 64, 208], GREEN = [32, 160, 64], PINK = [208, 32, 208], YELLOW = [224, 192, 32], SEA = [32, 160, 208], NONE = [0, 0, 0]
  // A film needs a moment after a jump, longer on a busy computer.
  const seen = async (x, y, want, what) => {
    let got
    for (let i = 0; i < 12; i++) if ((got = await color(x, y)).every((v, k) => Math.abs(v - want[k]) < 30)) return
    near(got, want, what)
  }
  const looks = async (what) => {
    await t.seek(500)
    await seen(20, 20, RED, what + ', the film twice as fast, first half')
    await seen(110, 110, GREEN, what + ', the drawing where its expression puts it')
    await seen(420, 180, PINK, what + ', the hand before the arm turns')
    await seen(560, 300, YELLOW, what + ', the card in the window')
    await seen(480, 300, RED, what + ', the card outside of the window')
    await seen(70, 290, SEA, what + ', the half inside of the mask')
    await seen(170, 290, RED, what + ', the half outside of it')
    await t.seek(1500)
    await seen(20, 20, BLUE, what + ', the film twice as fast, second half')
    // A quarter of the time, and with a slow start only 14 of the 90 degrees.
    await seen(417, 204, PINK, what + ', the hand after a quarter of the turn')
    await t.seek(2500)
    await seen(20, 20, NONE, what + ', nothing where the film is over')
    await seen(310, 110, GREEN, what + ', the drawing further on')
    await seen(110, 110, NONE, what + ', where the drawing was')
    await t.seek(3500)
    await seen(20, 20, BLUE, what + ', backwards, still the second half')
    await seen(320, 280, PINK, what + ', the hand after the turn')
    await t.seek(4500)
    await seen(20, 20, RED, what + ', backwards, the first half')
  }
  await looks('preview')
  // The title is real text.
  assert.equal(await page.locator('.mt-bar', { hasText: 'HELLO' }).count(), 1)
  const out = await t.export('mp4')
  near(t.pixel(out, 0.5, '8:8:iw*20/640:ih*20/360'), RED, 'export')
  near(t.pixel(out, 2.5, '8:8:iw*306/640:ih*106/360'), GREEN, 'export, the drawing')
  near(t.pixel(out, 3.5, '8:8:iw*20/640:ih*20/360'), BLUE, 'export, backwards')
  near(t.pixel(out, 5.5, '8:8:iw*556/640:ih*296/360'), YELLOW, 'export, the card')
  const wait = page.waitForEvent('download')
  await page.keyboard.press('Control+s')
  await page.getByText('Download project').click({ timeout: 4000 }).catch(() => {})
  const own = join(dir, 'own.monocut')
  await (await wait).saveAs(own)
  await page.reload()
  await page.locator('input[type=file][accept*=".aep"]').first().setInputFiles(own)
  await page.locator('.mt-bar', { hasText: 'Mover' }).first().waitFor()
  await looks('opened again')
}, { start: false })
