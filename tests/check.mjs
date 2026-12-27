// The finished-file check on a good and a faulty file, color scopes, and effects on stills.
import { run, assert, ffmpeg, probe } from './helper.mjs'
import { join } from 'node:path'
await run(async (t, page, dir) => {
  await t.add([t.image('gray', '0x606060')], 1)
  await page.locator('.clip').click()
  const open = async (name) => {
    const d = page.locator('.inspector details').filter({ has: page.locator('summary', { hasText: name }) }).first()
    if ((await d.getAttribute('open')) === null) await d.locator('summary').click()
  }
  // A still's finished picture is reused between frames, so a change must replace it.
  await open('Color')
  const plain = (await t.color())[0]
  await t.set('Brightness value', 150)
  const bright = (await t.color())[0]
  await t.set('Brightness value', 60)
  const dark = (await t.color())[0]
  assert.ok(bright > plain + 25 && dark < plain - 25, `still follows changes ${dark} ${plain} ${bright}`)
  await t.set('Brightness value', 150)
  assert.ok(Math.abs((await t.color())[0] - bright) < 3, 'and back')
  const stillFile = await t.export('webm')
  for (const at of [0.2, 2.5]) assert.ok(Math.abs(t.pixel(stillFile, at)[0] - bright) < 8, 'export matches at ' + at)
  console.log('Effects on a still')

  await page.locator('.clip').click()
  await page.keyboard.press('Delete')
  const good = join(dir, 'good.mp4')
  ffmpeg('-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=24:d=4', '-f', 'lavfi', '-i', "aevalsrc='0.4*sin(2*PI*330*t)':d=4:s=48000", '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', good)
  await t.add([good], 1)

  // Phones and TVs need AAC, also when the browser has no encoder for it.
  const streams = probe(await t.export('mp4')).streams.map((s) => s.codec_name).sort()
  assert.deepEqual(streams, ['aac', 'h264'])
  await t.click('Export')
  await t.click('Start export')
  await page.getByText('Download video').waitFor({ timeout: 30000 })
  await t.click('Check the finished file')
  await page.locator('.findings').waitFor({ timeout: 30000 })
  const found = await page.locator('.findings').innerText()
  assert.match(found, /Loudness/, found)
  assert.match(found, /Picture and sound end together/)
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT.replace('.png', '-check.png') })
  await page.locator('dialog').getByRole('button', { name: 'Close' }).click()
  await t.click('Close')
  // A file with real faults is reported.
  const bad = join(dir, 'bad.mp4')
  ffmpeg('-f', 'lavfi', '-i', 'color=black:s=320x180:r=10:d=14', '-f', 'lavfi', '-i', "aevalsrc='0.02*sin(2*PI*440*t)*lt(t,4)':d=9:s=48000", '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', bad)
  await page.locator('.shelf-tabs').getByText('Tools').click()
  const [ask] = await Promise.all([page.waitForEvent('filechooser'), page.locator('.tool-row', { hasText: 'Check a finished file' }).click()])
  await ask.setFiles(bad)
  await page.locator('.findings').waitFor({ timeout: 30000 })
  const faults = await page.locator('.findings .bad').allInnerTexts()
  for (const name of ['Same length', 'Loudness', 'Silence', 'Black picture', 'Frozen picture']) assert.ok(faults.some((f) => f.includes(name)), name + ' in ' + faults)
  await page.locator('dialog').getByRole('button', { name: 'Close' }).click()
  await page.locator('.tool-row', { hasText: 'Color scopes' }).click()
  await page.waitForTimeout(500)
  const lit = await page.locator('.scopes canvas').first().evaluate((c) => c.getContext('2d').getImageData(0, 0, c.width, c.height).data.some((v, i) => i % 4 === 0 && v > 60))
  assert.ok(lit, 'scopes draw the picture')
  console.log('Finished-file check and scopes')
})
