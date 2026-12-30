// A project of DaVinci Resolve: cuts, speeds, backwards, keyframes, a grade, a compound clip, a title of Fusion,
// transitions, levels and captions, in the preview, the export and after saving.
import { run, assert, ffmpeg } from './helper.mjs'
import { packed, resolve } from './made.mjs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { writeFile } from 'node:fs/promises'
await run(async (t, page, dir) => {
  // Two seconds red, then two seconds blue, and a tone.
  const film = join(dir, 'two.mp4'), tone = join(dir, 'tone.wav')
  ffmpeg('-f', 'lavfi', '-i', 'color=c=0xd02020:s=320x180:r=25:d=2', '-f', 'lavfi', '-i', 'color=c=0x2040d0:s=320x180:r=25:d=2', '-filter_complex', '[0][1]concat=n=2', '-c:v', 'libx264', '-g', '10', '-pix_fmt', 'yuv420p', film)
  ffmpeg('-f', 'lavfi', '-i', 'sine=f=440:d=8:r=48000', '-af', 'volume=12dB', tone)
  // A table that turns every color around, and a script with a helper file, both named by a grade.
  const table = join(dir, 'Around.cube'), script = join(dir, 'Less.dctl'), helper = join(dir, 'less.h')
  await writeFile(table, 'LUT_3D_SIZE 2\n' + Array.from({ length: 8 }, (_, i) => [i & 1, (i >> 1) & 1, i >> 2].map((v) => 1 - v).join(' ')).join('\n'))
  await writeFile(helper, '__DEVICE__ float less(float v, float by) { return v * by; }')
  await writeFile(script, `#include "less.h"
DEFINE_UI_PARAMS(red, Red, DCTLUI_SLIDER_FLOAT, 1.0, 0.0, 1.0, 0.01)
DEFINE_UI_PARAMS(on, Active, DCTLUI_CHECK_BOX, 0)
DEFINE_UI_PARAMS(blue, Blue, DCTLUI_SLIDER_FLOAT, 1.0, 0.0, 1.0, 0.01)
__DEVICE__ float3 transform(int p_Width, int p_Height, int p_X, int p_Y, float p_R, float p_G, float p_B) {
  if (on == 0) return make_float3(p_R, p_G, p_B);
  return make_float3(less(p_R, red), p_G, less(p_B, blue));
}`)
  const title = `{ Tools = ordered() {
    Template = TextPlus { Inputs = { StyledText = Input { Value = "HELLO", }, Font = Input { Value = "Arial", }, Style = Input { Value = "Bold", }, Size = Input { Value = 0.1, }, Center = Input { Value = { 0.5, 0.1 }, }, }, },
    MediaOut1 = MediaOut { Inputs = { Input = Input { SourceOp = "Template", Source = "Output", }, }, },
  }, }`
  const file = packed(dir, 'cut.drp', resolve({
    name: 'A film', media: [{ id: 'film', file: 'two.mp4', w: 320, h: 180, fps: 25, frames: 100 }, { id: 'tone', file: 'tone.wav', sound: 8 }],
    lines: [
      { id: 'card', name: 'Card', w: 640, h: 360, fps: 25, compound: true, video: [[{ start: 0, frames: 150, kind: 'Solid Color', set: { 10: { 6: { color: '#e0c020' } } } }]] },
      {
        id: 'main', name: 'Main', w: 640, h: 360, fps: 25, marks: [[50, 'Turn']], levels: [-6, null], words: [{ start: 100, frames: 40, text: 'Said here' }],
        video: [
          [
            // All of the film in half of the time, then the same backwards, then its first and its last part.
            { start: 0, frames: 50, media: 'film', map: [[0, 0], [2, 4]] },
            { start: 50, frames: 50, media: 'film', map: [[0, 4], [2, 0]] },
            { start: 100, frames: 25, media: 'film', map: [4] },
            { start: 125, frames: 25, media: 'film', in: 60, map: [4] },
            { start: 119, frames: 12, join: true, kind: 'Cross Dissolve', set: { 18: {} } },
          ],
          [
            // A fifth of the frame, from the left to the right. Steps count in shares of the frame.
            { start: 0, frames: 150, kind: 'Solid Color', name: 'Mover', set: { 10: { 6: { color: '#d020d0' } }, 4: { 40: { keys: [[25, -0.35], [75, 0.35]] }, 41: 0.3, 42: 0.2, 43: 0.2 } } },
          ],
          // Its grade gives red what green has, and the other way round.
          [{ start: 0, frames: 150, kind: 'Solid Color', name: 'Graded', set: { 10: { 6: { color: '#20a040' } }, 4: { 40: -0.375, 41: -0.375, 42: 0.25, 43: 0.25 } }, grade: { '860000a7': 0, '860000ab': 0, '860000a8': 1, '860000aa': 1, '860000af': 1 } }],
          [{ start: 0, frames: 150, line: 'card', name: 'Card', set: { 4: { 40: 0.375, 41: -0.375, 42: 0.25, 43: 0.25 }, 2: { 1: 100 } } }],
          [{ start: 0, frames: 150, comp: title, kind: 'Fusion Title', name: 'Title' }],
          [{ start: 0, frames: 150, kind: 'Solid Color', name: 'Tabled', set: { 10: { 6: { color: '#204060' } }, 4: { 40: 0.4375, 41: 0, 42: 0.125, 43: 0.125 } }, grade: { '860000a1': 'A pack\\Looks/Around.cube', plug: { id: 'com.blackmagicdesign.resolvefx.dctl', p: { DCTLs: 'DCTL\\Mine\\Less.dctl', sliderFloatParam0: 0.25, sliderFloatParam1: 0.5, checkBoxParam0: 1 } } } }],
          // Switched off.
          [{ start: 0, frames: 150, kind: 'Solid Color', name: 'Off', off: true, set: { 10: { 6: { color: '#ffffff' } } } }],
        ],
        audio: [[{ start: 0, frames: 150, media: 'tone', set: { 124: { 95: -6, 98: 25 } } }], [{ start: 0, frames: 150, media: 'tone' }]],
      },
    ],
  }))
  await page.locator('input[type=file][accept*=".drp"]').first().setInputFiles(file)
  const dialog = page.getByRole('dialog')
  await dialog.locator('.need li').first().waitFor()
  assert.deepEqual((await dialog.locator('.need .gone span').allTextContents()).sort(), ['Around.cube', 'Less.dctl', 'tone.wav', 'two.mp4'])
  assert.deepEqual(await dialog.locator('select option').allTextContents(), ['Main', 'Card'])
  await dialog.locator('input.files').setInputFiles([film, tone, table, script, helper])
  await dialog.getByRole('button', { name: /^Open/ }).last().click()
  const list = page.getByRole('dialog', { name: 'What came over' })
  await list.waitFor()
  const told = async (how) => (await list.locator(`.came.${how} li`).allTextContents()).join('\n')
  assert.equal(await told('left'), '')
  assert.match(await told('same'), /Cross Dissolve/)
  assert.match(await told('close'), /DCTL.*runs after all color nodes/)
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT.replace('.png', '-list.png') })
  await list.getByRole('button', { name: 'Start editing' }).click()
  await page.locator('.mt-bar', { hasText: 'Mover' }).first().waitFor()
  const near = (a, b, what, by = 30) => assert.ok(a.every((v, i) => Math.abs(v - b[i]) < by), `${what}: ${a} instead of ${b}`), color = (x, y) => t.color(x / 640, y / 360)
  const RED = [208, 32, 32], BLUE = [32, 64, 208], PINK = [208, 32, 208], YELLOW = [224, 192, 32], SWAPPED = [160, 32, 64], TABLED = [56, 191, 80]
  const looks = async (what) => {
    await t.seek(500)
    near(await color(20, 20), RED, what + ', twice as fast, first half')
    near(await color(96, 72), PINK, what + ', the area at the left')
    near(await color(80, 315), SWAPPED, what + ', the grade')
    near(await color(560, 315), YELLOW, what + ', the compound clip')
    near(await color(600, 180), TABLED, what + ', the table and the script', 8)
    await t.seek(1500)
    near(await color(20, 20), BLUE, what + ', twice as fast, second half')
    await t.seek(2000)
    near(await color(320, 72), PINK, what + ', the area in the middle')
    await t.seek(2500)
    near(await color(20, 20), BLUE, what + ', backwards, still the second half')
    await t.seek(3500)
    near(await color(20, 20), RED, what + ', backwards, the first half')
    near(await color(544, 72), PINK, what + ', the area at the right')
    await t.seek(4300)
    near(await color(20, 20), RED, what + ', as fast as it is')
    await t.seek(5000)
    near(await color(20, 20), [120, 48, 120], what + ', one becomes the other', 40)
    await t.seek(5700)
    near(await color(20, 20), BLUE, what + ', the last part')
  }
  await looks('preview')
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })
  // The title is real text, and what was switched off is still there but not seen.
  assert.equal(await page.locator('.mt-bar', { hasText: 'HELLO' }).count(), 1)
  assert.equal(await page.locator('.mt-bar', { hasText: 'Off' }).count(), 1)
  const out = await t.export('mp4')
  near(t.pixel(out, 0.5, '8:8:iw*20/640:ih*20/360'), RED, 'export')
  near(t.pixel(out, 0.5, '8:8:iw*76/640:ih*311/360'), SWAPPED, 'export, the grade')
  near(t.pixel(out, 0.5, '8:8:iw*596/640:ih*176/360'), TABLED, 'export, the table and the script', 12)
  near(t.pixel(out, 3.5, '8:8:iw*540/640:ih*68/360'), PINK, 'export, the area')
  near(t.pixel(out, 5.7, '8:8:iw*20/640:ih*20/360'), BLUE, 'export, the last part')
  // Six decibels from the item and six from its track. The other track is silent.
  const level = (file, from) => Number(/mean_volume: ([-\d.]+)/.exec(execFileSync('sh', ['-c', `ffmpeg -hide_banner -ss ${from} -t 1 -i '${file}' -vn -af volumedetect -f null - 2>&1`]).toString())[1])
  assert.ok(Math.abs(level(out, 1) - level(tone, 1) + 12) < 0.8, `12 decibels less: ${level(tone, 1)} and ${level(out, 1)}`)
  const wait = page.waitForEvent('download')
  await page.keyboard.press('Control+s')
  await page.getByText('Download project').click({ timeout: 4000 }).catch(() => {})
  const own = join(dir, 'own.monocut')
  await (await wait).saveAs(own)
  await page.reload()
  await page.locator('input[type=file][accept*=".drp"]').first().setInputFiles(own)
  await page.locator('.mt-bar', { hasText: 'Mover' }).first().waitFor()
  await looks('opened again')
}, { start: false })
