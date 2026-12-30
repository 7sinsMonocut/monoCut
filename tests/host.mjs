// The figure with a picture of the user as its head: picture and video, poses, gestures, saving and export.
import { join } from 'node:path'
import { ffmpeg, run, assert } from './helper.mjs'

await run(async (t, page, dir) => {
  const picture = join(dir, 'me.png'), film = join(dir, 'talk.mp4'), body = join(dir, 'body.png')
  ffmpeg('-f', 'lavfi', '-i', 'color=0xff00ff:s=400x300', '-frames:v', '1', picture)
  ffmpeg('-f', 'lavfi', '-i', 'color=0x00d000:s=320x240:r=30:d=1', '-f', 'lavfi', '-i', 'color=0xe00000:s=320x240:r=30:d=3', '-filter_complex', '[0][1]concat=n=2', '-pix_fmt', 'yuv420p', film)
  ffmpeg('-f', 'lavfi', '-i', 'color=0xffff00:s=300x400', '-frames:v', '1', body)
  const see = async () => {
    await page.waitForTimeout(300)
    return page.locator('#monitor').evaluate((c) => {
      const s = document.createElement('canvas'); s.width = 160; s.height = 90
      const x = s.getContext('2d', { willReadFrequently: true }); x.drawImage(c, 0, 0, 160, 90)
      return [...x.getImageData(0, 0, 160, 90).data]
    })
  }
  /** How many points have a color, and their middle. */
  const spot = (p, is) => { let n = 0, x = 0; for (let i = 0; i < p.length; i += 4) if (is(p[i], p[i + 1], p[i + 2])) (n++, (x += (i / 4) % 160)); return { n, x: x / Math.max(1, n) } }
  const apart = (a, b) => a.reduce((n, v, i) => n + Math.abs(v - b[i]), 0) / a.length
  const pink = (r, g, b) => r > 170 && b > 170 && g < 80, green = (r, g, b) => g > 130 && r < 80 && b < 80, red = (r, g, b) => r > 150 && g < 70 && b < 70, suit = (r, g, b) => b > r + 40 && b > 60 && r < 80, yellow = (r, g, b) => r > 170 && g > 170 && b < 90
  const box = page.locator('#inspector'), card = (name) => page.locator('#shelf .card').filter({ has: page.getByText(name, { exact: true }) }).first()
  await page.locator('.shelf-tabs').getByText('Avatar', { exact: true }).click()
  await card('Blue suit').click()
  await page.locator('.mt-bar', { hasText: 'Blue suit' }).waitFor()
  await t.seek(0)
  assert.equal(spot(await see(), pink).n, 0)
  await t.pick(() => page.locator('#shelf').getByText('Choose the head picture').click(), picture)
  await page.waitForTimeout(400)
  const first = await see(), head = spot(first, pink), cloth = spot(first, suit)
  assert.ok(head.n > 350 && Math.abs(head.x - 80) < 4, 'the picture is the head: ' + JSON.stringify(head))
  assert.ok(cloth.n > 900, 'under it a blue suit: ' + cloth.n)

  // It shakes its head: to one side, then to the other.
  await card('Shake head').click()
  await t.seek(150)
  const left = spot(await see(), pink)
  await t.seek(330)
  const right = spot(await see(), pink)
  assert.ok(right.x - left.x > 0.8, `shakes: ${left.x} ${right.x}`)

  // A pose holds from the playhead on, and leaves what was before.
  await t.seek(2000)
  const down = await see()
  await card('Arms crossed').click()
  await t.seek(3000)
  assert.ok(apart(await see(), down) > 4, 'arms crossed')
  await t.seek(1900)
  assert.ok(apart(await see(), down) < 3, 'before that they hang')

  // A video as the head plays along.
  await t.pick(() => box.getByRole('button', { name: 'Choose picture or video' }).click(), film)
  await page.waitForTimeout(900)
  await t.seek(600)
  assert.ok(spot(await see(), green).n > 300, 'start of the video')
  await t.seek(2700)
  await page.waitForTimeout(300)
  const later = await see()
  assert.ok(spot(later, red).n > 300, 'later in the video')
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })

  const raw = [...ffmpeg('-i', await t.export('mp4'), '-ss', '2.7', '-frames:v', '1', '-vf', 'scale=160:90', '-pix_fmt', 'rgba', '-f', 'rawvideo', '-')]
  assert.ok(apart(raw, later) < 6, 'exported picture: ' + apart(raw, later))
  await page.keyboard.press('Control+s')
  const wait = page.waitForEvent('download')
  await page.getByText('Download project').click()
  const saved = join(dir, 'host.monocut')
  await (await wait).saveAs(saved)
  await page.reload()
  await page.locator('input[type=file][accept^=".monocut"]').first().setInputFiles(saved)
  await page.locator('.mt-bar', { hasText: 'Blue suit' }).waitFor()
  await page.locator('.mt-bar', { hasText: 'Blue suit' }).click()
  await t.seek(2700)
  await page.waitForTimeout(500)
  assert.ok(apart(await see(), later) < 1.5, 'after opening again: ' + apart(await see(), later))

  await box.locator('details', { has: page.locator('summary', { hasText: 'Figure' }) }).first().evaluate((d) => (d.open = true))
  // Other bodies: none, and an own picture.
  const kind = box.getByLabel('Body', { exact: true }).and(page.locator('select'))
  await kind.selectOption('head')
  const alone = await see()
  assert.ok(spot(alone, suit).n < 20 && spot(alone, red).n > 300, 'only the head')
  await kind.selectOption('photo')
  await t.pick(() => box.getByRole('button', { name: 'Choose body picture' }).click(), body)
  await page.waitForTimeout(400)
  const own = await see()
  assert.ok(spot(own, yellow).n > 900 && spot(own, red).n > 150, 'own body: ' + spot(own, yellow).n)

  // What comes with monoCut: a suit as photos that change with the pose, and heads to choose from.
  await box.getByRole('button', { name: 'Use the suit' }).click()
  await t.seek(1000)
  const hanging = await see()
  assert.ok(spot(hanging, yellow).n < 60 && spot(hanging, (r, g, b) => Math.abs(r - g) < 14 && Math.abs(g - b) < 16 && r > 30 && r < 80).n > 700, 'the suit')
  await t.seek(3000)
  assert.ok(apart(await see(), hanging) > 4, 'another photo for another pose')
  const before = spot(await see(), red).n
  await page.locator('.shelf-tabs').getByText('Avatar', { exact: true }).click()
  await card('Rin').click()
  await page.waitForTimeout(200)
  const rin = await see()
  assert.ok(before > 150 && spot(rin, red).n < 20, 'a ready-made head')
  const out = [...ffmpeg('-i', await t.export('mp4'), '-ss', '3', '-frames:v', '1', '-vf', 'scale=160:90', '-pix_fmt', 'rgba', '-f', 'rawvideo', '-')]
  assert.ok(apart(out, rin) < 6, 'exported suit: ' + apart(out, rin))
  console.log('Card, head picture, shaking, pose, video head, export, reopening, only the head, own body, suit of photos, ready-made head')
})
