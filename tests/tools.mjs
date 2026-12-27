// Tools that analyse or rebuild media: reverse, scenes, silence, beats, freeze, detach, GIF, still.
import { run, assert, ffmpeg, probe } from './helper.mjs'
import { join } from 'node:path'
await run(async (t, page, dir) => {
  const file = join(dir, 'parts.mp4')
  // Red with a tone, blue silent, green with a tone: one second each.
  ffmpeg('-f', 'lavfi', '-i', 'color=red:s=320x180:r=24:d=1', '-f', 'lavfi', '-i', 'color=blue:s=320x180:r=24:d=1', '-f', 'lavfi', '-i', 'color=lime:s=320x180:r=24:d=1',
    '-f', 'lavfi', '-i', "aevalsrc='0.4*sin(2*PI*500*t)*(lt(t,1)+gte(t,2))':d=3:s=48000",
    '-filter_complex', '[0][1][2]concat=n=3:v=1[v]', '-map', '[v]', '-map', '3:a', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', file)
  await t.add(file, 1)
  const clip = page.locator('.clip')
  const pick = async (label) => {
    await clip.first().click({ button: 'right' })
    await page.locator('.menu').getByText(label).click()
  }
  await pick('Split at scene changes')
  await page.waitForFunction(() => document.querySelectorAll('.clip').length === 3)
  await page.keyboard.press('Control+z')
  assert.equal(await clip.count(), 1, 'all cuts undo together')

  await pick('Remove silent parts')
  await page.locator('dialog').getByText('1 pauses', { exact: false }).or(page.locator('dialog').getByText('1 pause', { exact: false })).first().waitFor()
  await page.getByRole('button', { name: 'Remove them' }).click()
  await page.waitForFunction(() => document.querySelectorAll('.clip').length === 2)
  const length = (await t.clock()).split('/')[1].trim()
  assert.ok(length > '00:02.0' && length < '00:02.4', 'pause removed: ' + length)
  await page.keyboard.press('Control+z')
  assert.equal(await clip.count(), 1)
  console.log('Scene cuts and silence removal')

  await pick('Reverse clip')
  await page.locator('dialog').waitFor({ state: 'hidden', timeout: 30000 })
  await page.waitForFunction(() => document.querySelector('.clip')?.title.includes('everse'))
  await t.seek(300)
  assert.ok((await t.color())[1] > 180, 'starts with the end')
  await t.seek(2700)
  assert.ok((await t.color())[0] > 180, 'ends with the start')
  await t.seek(500)
  await pick('Freeze this frame')
  await page.waitForFunction(() => document.querySelectorAll('.clip').length === 3)
  assert.match(await t.clock(), /00:05\.0/)
  await t.seek(1500)
  assert.ok((await t.color())[1] > 180, 'holds the frame')
  await clip.first().click()
  await pick('Detach sound')
  await page.locator('.mt-sound .mt-bar').waitFor()
  assert.match(await clip.first().getAttribute('class'), /muted/)
  console.log('Reverse, freeze and detach')

  await page.getByRole('button', { name: 'Save this frame as a picture' }).click()
  const still = join(dir, 'still.png')
  const shot = await page.waitForEvent('download')
  await shot.saveAs(still)
  assert.equal(probe(still).streams[0].codec_name, 'png')
  const gif = await t.export('gif')
  const meta = probe(gif)
  assert.equal(meta.streams[0].codec_name, 'gif')
  assert.ok(Math.abs(Number(meta.format.duration) - 5) < 0.3, 'gif length ' + meta.format.duration)
  assert.ok(t.pixel(gif, 1)[1] > 150)
  console.log('Still and GIF')
})
