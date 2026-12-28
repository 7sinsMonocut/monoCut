// Building effects: the effect maker, its blocks, files, projects, a point that follows the picture, balanced clips.
import { run, assert, ffmpeg } from './helper.mjs'
import { join } from 'node:path'
import { readFileSync } from 'node:fs'

await run(async (t, page, dir) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  const file = join(dir, 'move.mp4')
  // A bright square that moves right, over a dark busy background.
  ffmpeg('-f', 'lavfi', '-i', 'mandelbrot=s=640x360:r=24:end_pts=9999999:maxiter=60', '-f', 'lavfi', '-i', 'testsrc2=s=80x80:r=24', '-filter_complex',
    "[0]eq=saturation=0.2:contrast=0.5:brightness=-0.2[b];[1]loop=-1:1,setpts=N/24/TB[f];[b][f]overlay=x='60+t*120':y=140:shortest=1", '-t', '3', '-c:v', 'libx264', '-crf', '12', '-pix_fmt', 'yuv420p', file)
  const pale = t.video('pale', '0xb0a890', { d: 2 }), dark = t.video('dark', '0x101828', { d: 2 })
  await t.add([file, pale, dark], 3)
  await page.locator('.clip').first().click()
  await page.locator('.shelf-tabs').getByText('Effects', { exact: true }).click()

  // Every ready-made start and every block runs on the graphics card.
  await t.click('Make an effect…')
  const maker = page.getByRole('dialog', { name: 'Make an effect' }), problem = maker.locator('.problem'), adder = maker.getByLabel('Add a block')
  const starts = maker.locator('label', { hasText: 'Start from' }).locator('select')
  for (let i = 0; i < 6; i++) {
    await starts.selectOption(String(i))
    assert.ok(await problem.isHidden(), `start ${i}: ` + (await problem.textContent()))
  }
  const kinds = await adder.locator('option').evaluateAll((l) => l.map((o) => o.value).filter(Boolean))
  assert.ok(kinds.length >= 36, kinds.length + ' blocks')
  for (const kind of kinds) {
    await adder.selectOption(kind)
    assert.ok(await problem.isHidden(), `${kind}: ` + (await problem.textContent()))
    await maker.locator('.fx [aria-label^="Remove"]').last().click()
  }

  // A formula with a mistake says so and cannot be saved. A right one can.
  await starts.selectOption('0')
  while ((await maker.locator('.fx').count()) > 1) await maker.locator('.fx [aria-label^="Remove"]').last().click()
  await adder.selectOption('paint')
  await maker.locator('.fx [aria-label^="Remove"]').first().click()
  const red = maker.getByLabel('New red')
  for (const bad of ['discard', 'red;', '(red', 'red = 1', 'while(1)']) {
    await red.fill(bad)
    assert.ok(await problem.isVisible(), bad)
    assert.ok(await maker.getByRole('button', { name: 'Save and add it' }).isDisabled(), bad)
  }
  await red.fill('1')
  await maker.getByLabel('New green').fill('green*0.2*k')
  await maker.getByLabel('New blue').fill('0')
  assert.ok(await problem.isHidden(), await problem.textContent())
  await maker.getByLabel('Name', { exact: true }).fill('All red')
  const wait = page.waitForEvent('download')
  await maker.getByRole('button', { name: 'Save as a file' }).click()
  const saved = join(dir, 'red.monoeffect')
  await (await wait).saveAs(saved)
  assert.equal(JSON.parse(readFileSync(saved, 'utf8')).name, 'All red')
  await t.seek(4000)
  const plain = await t.color()
  await page.keyboard.press('Escape')
  await page.locator('.clip').nth(1).click()
  await t.click('Make an effect…')
  await t.pick(() => maker.getByRole('button', { name: 'Open a file' }).click(), saved)
  // The file is read in the background.
  for (let i = 0; i < 50 && (await maker.getByLabel('Name', { exact: true }).inputValue()) !== 'All red'; i++) await page.waitForTimeout(100)
  assert.equal(await maker.getByLabel('Name', { exact: true }).inputValue(), 'All red')
  await maker.getByRole('button', { name: 'Save and add it' }).click()
  const now = await t.color()
  assert.ok(now[0] > 245 && now[1] < 60 && now[2] < 12, `all red: ${plain} -> ${now}`)
  assert.equal(await page.locator('#shelf .own-card').count(), 1)
  // Its own sliders work like any other.
  await t.set('Strength value', 0)
  const off = await t.color()
  assert.ok(off.every((v, i) => Math.abs(v - plain[i]) < 4), `strength 0: ${off} is ${plain}`)
  await t.set('Strength value', 100)

  // A flare follows the square.
  await page.locator('.clip').first().click()
  await t.seek(1000)
  await page.locator('#shelf .card').filter({ has: page.getByText('Light flare', { exact: true }) }).first().click()
  const flare = page.locator('.fx', { hasText: 'Light flare' })
  await flare.getByRole('button', { name: 'Follow something in the picture…' }).click()
  const stage = await page.locator('#stage').boundingBox(), h = Math.min(stage.height, (stage.width * 360) / 640), w = (h * 640) / 360
  await page.mouse.click(stage.x + stage.width / 2 + (220 / 640 - 0.5) * w, stage.y + stage.height / 2)
  await page.locator('.toast', { hasText: 'The point follows' }).waitFor({ timeout: 40000 })
  const x = async (ms) => (await t.seek(ms), await page.waitForTimeout(250), Number(await flare.getByLabel(/ X value$/).first().inputValue()))
  for (const s of [0.4, 1.6, 2.6]) {
    const got = await x(s * 1000), want = ((100 + s * 120) / 640) * 100
    assert.ok(Math.abs(got - want) < 2, `flare at ${s} s: ${got} should be ${want}`)
  }

  // Balanced clips come closer to each other.
  await t.seek(6000)
  const [a, b] = [await t.color(), (await t.seek(4000), await page.locator('.clip').nth(1).click(), await t.set('Strength value', 0), await t.color())]
  await t.menu('Color', 'Balance every clip')
  await page.locator('.toast', { hasText: '3 clips balanced' }).waitFor({ timeout: 20000 })
  const b2 = await t.color(), a2 = (await t.seek(6000), await t.color()), far = (p, q) => p.reduce((n, v, i) => n + Math.abs(v - q[i]), 0)
  assert.ok(far(a2, b2) < far(a, b), `closer: ${a} ${b} -> ${a2} ${b2}`)
  await page.locator('.clip').nth(1).click()
  await t.seek(4000)
  await t.set('Strength value', 100)

  // The project brings its effects along, also into a browser that has never seen them.
  const project = join(dir, 'made.monocut')
  await page.keyboard.press('Control+s')
  const [got] = await Promise.all([page.waitForEvent('download'), page.getByText('Download project').click()])
  await got.saveAs(project)
  await t.click('Close')
  const shown = await t.color()
  await page.evaluate(() => localStorage.removeItem('monocut.effects.own'))
  await page.reload()
  await page.locator('input[type=file][accept*="monocut"]').first().setInputFiles(project)
  await page.waitForFunction(() => document.querySelectorAll('.clip').length === 3)
  await t.seek(4000)
  const again = await t.color()
  assert.ok(far(shown, again) < 8, `the same after opening: ${shown} ${again}`)
  const out = await t.export('mp4'), exported = t.pixel(out, 4)
  assert.ok(far(again, exported) < 24, `export: ${again} ${exported}`)
  assert.deepEqual(errors, [])
  console.log('Effect maker, all blocks, formulas, files, following point, balance, project and export')
})
