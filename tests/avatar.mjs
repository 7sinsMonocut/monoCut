// Avatars: a small VRM character made here is added, framed, moved, controlled live, given a voice, saved and exported.
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ffmpeg, run, assert } from './helper.mjs'
import { doll } from './made.mjs'
import { follower, headOf, mimic } from '../web/mimic.ts'

/** Pixels of one color in a picture: how many, and where. */
const COLOR = { skin: [1, 1, 0], left: [0, 1, 0], right: [1, 0, 0], mouth: [1, 0, 1], mark: [0, 1, 1] }
function find(data, w, h, want) {
  let n = 0, x = 0, y = 0, top = h, a = w, b = 0
  for (let i = 0; i < w * h; i++) {
    const p = [0, 1, 2].map((c) => data[i * 4 + c])
    if (!p.every((v, c) => (want[c] ? v > 130 : v < 100))) continue
    const px = i % w, py = Math.floor(i / w)
    n++; x += px; y += py; top = Math.min(top, py); a = Math.min(a, px); b = Math.max(b, px)
  }
  return { n: n / (w * h), x: x / n / w, y: y / n / h, top: top / h, from: a / w, to: b / w }
}

// A face in front of the camera: the avatar is its mirror.
{
  const turned = (axis, deg, at = [0, 0, -50]) => {
    const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a)
    const m = { x: [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0], y: [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0], z: [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0] }[axis]
    return headOf([...m, ...at, 1])
  }
  const face = { eyeBlinkLeft: 0.1, eyeBlinkRight: 0.1, browDownLeft: 0.2, browDownRight: 0.2 }, rest = { ...turned('y', 5), face }
  const close = (got, want, by, what) => assert.ok(Math.abs(got - want) <= by, `${what}: ${got}, not ${want}`)
  const calm = mimic(turned('y', 5), rest, face)
  for (const [n, v] of Object.entries(calm)) close(v, 0, 0.01, 'at rest ' + n)
  close(mimic(turned('y', 25), rest, face).headYaw, -23, 0.1, 'to the right of the camera picture is the left of the mirror')
  close(mimic(turned('x', -15), rest, face).headPitch, 16.5, 0.6, 'up')
  assert.ok(mimic(turned('z', -15), rest, face).headRoll < -14, 'tilted')
  assert.ok(mimic(turned('y', 5, [12, 0, -50]), rest, face).bodyTilt < -9 && mimic(turned('y', 5, [0, 0, -35]), rest, face).bodyLean > 9, 'aside and closer')
  const wink = mimic(turned('y', 5), rest, { ...face, eyeBlinkLeft: 0.7 }), shut = mimic(turned('y', 5), rest, { ...face, eyeBlinkLeft: 0.6, eyeBlinkRight: 0.55, eyeLookDownLeft: 0.6, eyeLookDownRight: 0.6 })
  assert.ok(wink.winkL === 100 && wink.winkR === 0 && wink.blink === 0, 'winks')
  assert.ok(shut.blink > 95 && shut.winkL === 0 && Math.abs(shut.lookY) < 5, 'closes both')
  assert.ok(mimic(turned('y', 5), rest, { ...face, jawOpen: 0.6 }).mouthOpen === 100)
  const go = follower()
  go({ headYaw: 0, blink: 0 }, 0.03)
  const soon = go({ headYaw: 10, blink: 100 }, 0.03)
  assert.ok(soon.headYaw > 2 && soon.headYaw < 5 && soon.blink > 80, 'lids are quicker than the head')
}

await run(async (t, page, dir) => {
  const file = join(dir, 'doll.vrm')
  await writeFile(file, doll())
  const see = async (color) => {
    await page.waitForTimeout(200)
    const shot = await page.locator('#monitor').evaluate((c) => {
      const s = document.createElement('canvas'); s.width = 320; s.height = 180
      const x = s.getContext('2d', { willReadFrequently: true }); x.drawImage(c, 0, 0, 320, 180)
      return [...x.getImageData(0, 0, 320, 180).data]
    })
    return find(shot, 320, 180, COLOR[color])
  }
  const value = (l) => page.locator('#inspector').getByLabel(l + ' value', { exact: true }).inputValue().then(Number)
  const open = (name) => page.locator('#inspector details', { has: page.locator('summary', { hasText: name }) }).first().evaluate((d) => (d.open = true))
  const tab = (name) => page.locator('.shelf-tabs').getByText(name, { exact: true }).click()
  await tab('Avatar')
  await t.pick(() => t.click('Add a VRM character'), file)
  await page.locator('.mt-bar').first().waitFor()
  await open('Avatar'); await open('Head and body'); await open('Face')

  // Close-up and whole body.
  const half = await see('skin')
  await t.click('Whole body')
  const skin = await see('skin'), left = await see('left'), right = await see('right')
  assert.ok(half.n > skin.n * 2 && skin.n > 0.004, `framing: ${half.n} ${skin.n}`)
  assert.ok(left.x > 0.52 && right.x < 0.48 && left.y > skin.y && Math.abs(left.y - right.y) < 0.03, 'the arms hang at both sides')

  // A gesture lifts the arm on its side only, and one undo takes it back.
  await page.locator('#inspector').getByLabel('Gesture here').selectOption({ label: 'Wave' })
  await t.seek(1000)
  const wave = await see('left'), still = await see('right')
  assert.ok(wave.top < skin.y && Math.abs(still.y - right.y) < 0.05, `waves: ${wave.top} ${still.y}`)
  await page.keyboard.press('Control+z')
  assert.ok((await see('left')).top > skin.y, 'undone')

  // A mood stays from the playhead on.
  await t.seek(0)
  assert.ok((await see('mark')).n < 0.0006)
  await t.seek(3000)
  await page.locator('#shelf .card', { hasText: 'Happy' }).click()
  await t.seek(3600)
  const glad = (await see('mark')).n
  await t.seek(2000)
  assert.ok(glad > 0.0008 && (await see('mark')).n < glad / 2, 'happy from three seconds on: ' + glad)
  await page.keyboard.press('Control+z')

  // Files with a surprised face of their own, as most older ones have.
  await t.seek(0)
  await page.locator('#shelf .card', { hasText: 'Surprised' }).click()
  await t.seek(1000)
  assert.ok((await see('mark')).n > 0.0008, 'surprised')
  await page.keyboard.press('Control+z')

  // Live: the mouse leads the head and the key 5 a mood. It is one step to undo.
  await t.seek(0)
  await t.click('Control live…')
  await t.click('Start')
  const stage = await page.locator('#stage').boundingBox()
  for (let i = 0; i < 24; i++) {
    await page.mouse.move(stage.x + stage.width * (i < 12 ? 0.98 : 0.02), stage.y + stage.height / 2 + (i % 2))
    await page.waitForTimeout(70)
  }
  await page.keyboard.press('2')
  await page.waitForTimeout(400)
  await page.keyboard.press('Escape')
  await page.locator('.toast', { hasText: 'Your take is on the avatar' }).waitFor()
  await open('Head and body')
  const yaw = []
  for (let ms = 0; ms <= 1600; ms += 100) (await t.seek(ms), await page.waitForTimeout(60), yaw.push(await value('Head turn')))
  assert.ok(Math.max(...yaw) > 15 && Math.min(...yaw) < -8 && yaw.indexOf(Math.max(...yaw)) < yaw.indexOf(Math.min(...yaw)), 'right, then left: ' + yaw)
  assert.ok((await page.locator('.recording').count()) === 0)
  await page.keyboard.press('Control+z')
  await page.waitForTimeout(200)
  assert.equal(await value('Head turn'), 0, 'one undo step')

  // In the window for streaming the same 3D character stands on one color.
  await t.menu('Clip', 'Avatar window for streaming')
  await page.getByLabel('Move the mouth with my voice').setChecked(false)
  const popup = page.waitForEvent('popup')
  await t.click('Open')
  const win = await popup
  await win.locator('canvas').waitFor()
  await win.waitForTimeout(1200)
  const share = await win.locator('canvas').evaluate((c) => {
    const s = c.ownerDocument.createElement('canvas'); s.width = 160; s.height = 90
    const x = s.getContext('2d', { willReadFrequently: true }); x.drawImage(c, 0, 0, 160, 90)
    const p = x.getImageData(0, 0, 160, 90).data; let n = 0
    for (let i = 0; i < p.length; i += 4) n += p[i + 1] < 240 || p[i] > 20
    return n / 14400
  })
  assert.ok(share > 0.02 && share < 0.9, 'a 3D character on green: ' + share)
  await win.close()
  await page.locator('.recording').waitFor({ state: 'detached' })

  // A voice: tone for one second, a pause, tone again. The mouth follows and the export shows it.
  const voice = join(dir, 'voice.wav')
  ffmpeg('-f', 'lavfi', '-i', "aevalsrc='if(lt(mod(t,2),1),0.3*(sin(2*PI*150*t)+0.6*sin(2*PI*750*t)+0.6*sin(2*PI*900*t)+0.5*sin(2*PI*1200*t)),0)':d=4:s=48000", voice)
  await tab('Audio')
  await t.seek(1000)
  await t.pick(() => t.click('Import music or sound'), voice)
  await page.locator('.mt-bar', { hasText: 'voice' }).waitFor()
  await page.locator('.mt-bar', { hasText: 'doll' }).click()
  await t.menu('Clip', 'Lip sync')
  await t.click('Make it speak')
  await page.locator('.toast', { hasText: 'It speaks now' }).waitFor()
  const mouth = []
  for (const ms of [500, 1500, 2500, 3500]) (await t.seek(ms), mouth.push((await see('mouth')).n))
  const loud = mouth[1]
  assert.ok(loud > 0.0008 && mouth[3] > loud / 2 && mouth[0] < loud / 3 && mouth[2] < loud / 3, 'closed, open, closed, open: ' + mouth)

  // Two of the same character at once need two skeletons.
  await page.locator('.mt-bar', { hasText: 'doll' }).click()
  await t.set('Position X value', 25)
  await page.locator('.mt-bar', { hasText: 'doll' }).click()
  await page.keyboard.press('Control+d')
  await page.waitForFunction(() => [...document.querySelectorAll('.mt-bar')].filter((b) => b.textContent.includes('Doll')).length === 2)
  await t.set('Start seconds', 0)
  const bars = await page.locator('.mt-bar', { hasText: 'Doll' }).evaluateAll((all) => all.map((b) => b.getBoundingClientRect().top))
  assert.notEqual(bars[0], bars[1], 'a typed start does not hide the other one')
  await t.set('Position X value', 75)
  await open('Head and body')
  await t.set('Head tilt value', 40)
  await t.seek(1500)
  const both = await see('skin')
  assert.ok(both.from < 0.3 && both.to > 0.7, 'both are seen: ' + JSON.stringify(both))
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })
  const check = async (out, what) => {
    const raw = ffmpeg('-i', out, '-ss', '1.5', '-frames:v', '1', '-vf', 'scale=320:180', '-pix_fmt', 'rgba', '-f', 'rawvideo', '-'), got = find(raw, 320, 180, COLOR.skin)
    assert.ok(Math.abs(got.n - both.n) < both.n * 0.2 && Math.abs(got.from - both.from) < 0.02 && Math.abs(got.to - both.to) < 0.02, `${what}: ${JSON.stringify([got, both])}`)
    assert.ok(find(raw, 320, 180, COLOR.mouth).n > loud, 'the mouth is open in ' + what)
  }
  await check(await t.export('mp4'), 'the export')

  // Opened again, the first picture of the export already needs both.
  await page.keyboard.press('Control+s')
  const wait = page.waitForEvent('download')
  await page.getByText('Download project').click()
  const saved = join(dir, 'doll.monocut')
  await (await wait).saveAs(saved)
  await page.reload()
  await page.locator('input[type=file][accept^=".monocut"]').first().setInputFiles(saved)
  await page.locator('.mt-bar', { hasText: 'doll' }).first().waitFor()
  await check(await t.export('mp4'), 'the export after opening')
  await t.seek(1500)
  const again = await see('skin')
  assert.ok(Math.abs(again.n - both.n) < both.n * 0.06, 'after opening again')
  console.log('VRM file, framing, gesture, mood, live control, lip sync, two copies, saving, export')
})
