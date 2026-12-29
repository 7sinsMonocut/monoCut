// Plug-ins that are shaders: an effect, a generator, a transition and a DCTL, in the preview, in the export and after opening again.
import { run, assert } from './helper.mjs'
import { join } from 'node:path'
import { writeFileSync } from 'node:fs'

await run(async (t, page, dir) => {
  const near = (a, b, what, by = 14) => assert.ok(a.every((v, i) => Math.abs(v - b[i]) <= by), `${what}: ${a} instead of ${b}`),
    tab = (name) => page.locator('.shelf-tabs').getByText(name, { exact: true }).click(),
    file = (name, text) => (writeFileSync(join(dir, name), text), join(dir, name)),
    mine = (name) => page.locator('#shelf .own-card .card').filter({ has: page.getByText(name, { exact: true }) }).first().click(),
    until = async (want, what, x, y) => { let got; for (let i = 0; i < 30; i++) { got = await t.color(x, y); if (got.every((v, k) => Math.abs(v - want[k]) <= 14)) return } near(got, want, what) }
  await t.add([t.image('a', '0x4080c0'), t.image('b', '0x20a040')], 2)

  // The left half swaps red and blue, the right half stays. A second pass looks at the first one.
  const effect = file('Half swap.fs', `/*{ "DESCRIPTION": "Swaps", "CREDIT": "monoCut", "INPUTS": [ {"NAME":"inputImage","TYPE":"image"}, {"NAME":"edge","TYPE":"float","DEFAULT":0.5,"MIN":0.0,"MAX":1.0}, {"NAME":"way","TYPE":"long","VALUES":[0,5],"LABELS":["Swap","Invert"],"DEFAULT":0} ],
    "PASSES": [ {"TARGET":"first","WIDTH":"$WIDTH/2.0","HEIGHT":"$HEIGHT/2.0"}, {} ] }*/
varying vec2 texOffsets[2];
void main() {
  if (PASSINDEX == 0) gl_FragColor = IMG_THIS_PIXEL(inputImage);
  else { vec4 c = IMG_NORM_PIXEL(first, texOffsets[1]); gl_FragColor = isf_FragNormCoord.x < edge ? (way == 5 ? vec4(1 - c.rgb, 1) : c.bgra) : c; }
}`), half = file('Half swap.vs', 'varying vec2 texOffsets[2];\nvoid main() { isf_vertShaderInit(); for (int i = 0; i < 2; i++) texOffsets[i] = isf_FragNormCoord; }')
  // Red at the top and blue at the bottom.
  const generator = file('Two bands.fs', '/*{ "INPUTS": [ {"NAME":"top","TYPE":"color","DEFAULT":[1,0,0,1]} ] }*/\nvoid main() { gl_FragColor = isf_FragNormCoord.y > 0.5 ? top : vec4(0, 0, 1, 1); }')
  // From the bottom up: the new picture comes first where y is small.
  const wipe = file('Rise.glsl', '// Author: monoCut\nuniform float shift; // = 0.0\nvec4 transition(vec2 uv) { return uv.y < progress + shift ? getToColor(uv) : getFromColor(uv); }')
  // Takes the red away in the upper half. DCTL counts from the top.
  const dctl = file('Upper.dctl', `#include "parts.h"
DEFINE_UI_PARAMS(level, Red level, DCTLUI_SLIDER_FLOAT, 0.0, 0.0, 1.0, 0.01)
DEFINE_UI_PARAMS(on, Active, DCTLUI_CHECK_BOX, 1)
__DEVICE__ float3 transform(int p_Width, int p_Height, int p_X, int p_Y, __TEXTURE__ p_TexR, __TEXTURE__ p_TexG, __TEXTURE__ p_TexB) {
  float m[3] = {1, 1, 1}; if (on && p_Y < p_Height / 2) change(m, level);
  return make_float3(_tex2D(p_TexR, p_X, p_Y) * m[0], _tex2D(p_TexG, p_X, p_Y) * m[1], _tex2D(p_TexB, p_X, p_Y) * m[2]);
}`), header = file('parts.h', '__DEVICE__ void change(float list[3], float to) { list[0] = to; }')
  const old = file('Keeps.fs', '/*{ "INPUTS": [ {"NAME":"inputImage","TYPE":"image"} ], "PASSES": [ {"TARGET":"a","PERSISTENT":true}, {} ] }*/\nvoid main() { gl_FragColor = vec4(1); }')
  const compiled = join(dir, 'x.aex'), name = 'Deep Glow'
  writeFileSync(compiled, Buffer.concat([Buffer.from('MZ....MIB8eman\0\0\0\0\x0c\0\0\0', 'latin1'), Buffer.from([name.length]), Buffer.from(name), Buffer.from('\0\0')]))

  await tab('Effects')
  await t.pick(() => t.click('Import plug-ins…'), [effect, half, generator, wipe, dctl, header, old, compiled])
  const said = page.locator('dialog.sheet')
  await said.waitFor()
  const text = await said.innerText()
  assert.match(text, /4 of 6 plug-ins work here/)
  assert.match(text, /earlier pictures[\s\S]*Deep Glow[\s\S]*After Effects and Premiere Pro[\s\S]*Closest here/)
  await said.getByRole('button', { name: 'Close' }).click()

  await page.locator('.clip').first().click()
  await t.seek(1000)
  await mine('Half swap')
  await until([192, 128, 64], 'swapped on the left', 0.25)
  near(await t.color(0.75), [64, 128, 192], 'as it was on the right')
  await page.locator('#inspector .fx').getByLabel('Way', { exact: true }).selectOption('Invert')
  await until([191, 127, 63], 'inverted', 0.25)
  await t.set('Edge value', 0.1)
  await until([64, 128, 192], 'the edge moved', 0.25)
  await page.getByRole('button', { name: 'Remove Half swap', exact: true }).click()

  await mine('Upper')
  await until([0, 128, 192], 'no red at the top', 0.5, 0.25)
  near(await t.color(0.5, 0.75), [64, 128, 192], 'red below')

  await page.locator('.clip').nth(1).click()
  await tab('Transitions')
  await mine('Rise')
  const length = page.getByLabel('Length value', { exact: true }).first()
  if (!(await length.isVisible())) await page.locator('summary', { hasText: 'Transition in' }).click()
  await t.set('Length value', 2000)
  const start = 5000
  await t.seek(start + 1000)
  await until([32, 160, 64], 'the new picture rises from below', 0.5, 0.75)
  near(await t.color(0.5, 0.25), [0, 128, 192], 'the old one is still above, with its own effect')
  await t.set('Shift value', 0.4)
  await until([32, 160, 64], 'the setting counts', 0.5, 0.25)
  await t.set('Shift value', 0)

  // One that draws by itself is a layer.
  await tab('Effects')
  await t.seek(8000)
  await mine('Two bands')
  await until([255, 0, 0], 'the band at the top', 0.5, 0.25)
  near(await t.color(0.5, 0.75), [0, 0, 255], 'the band below')

  const video = await t.export('mp4')
  near(t.pixel(video, 6, 'iw/2:ih/4:iw/4:ih*5/8'), [32, 160, 64], 'exported, below', 22)
  near(t.pixel(video, 6, 'iw/2:ih/4:iw/4:ih/8'), [0, 128, 192], 'exported, above', 22)
  near(t.pixel(video, 9, 'iw/2:ih/4:iw/4:ih/8'), [255, 0, 0], 'exported generator', 22)

  // Somebody else opens the project without having the plug-ins.
  await page.keyboard.press('Control+s')
  const wait = page.waitForEvent('download')
  await page.getByText('Download project').click()
  const saved = join(dir, 'x.monocut')
  await (await wait).saveAs(saved)
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await page.locator('input[type=file][accept*="monocut"]').first().setInputFiles(saved)
  await page.waitForFunction(() => document.querySelectorAll('.clip').length === 2)
  for (let i = 0; i < 20; i++) { await t.seek(start + 1000); if ((await t.color(0.5, 0.75))[0] === 32) break }
  await until([32, 160, 64], 'after opening, below', 0.5, 0.75)
  await until([0, 128, 192], 'after opening, above', 0.5, 0.25)
  console.log('Plug-ins: effect with two passes, DCTL, transition, generator, reasons, export and project')
})
