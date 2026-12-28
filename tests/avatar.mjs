// Avatars: a small VRM character made here is added, framed, moved, controlled live, given a voice, saved and exported.
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ffmpeg, run, assert } from './helper.mjs'
import { follower, headOf, mimic } from '../web/mimic.ts'

/** A doll of boxes in plain colors. Its left side is at the right of the picture. */
function doll() {
  const J = { hips: [0, 0.9, 0], spine: [0, 0.1, 0], head: [0, 0.4, 0] }
  const parent = { spine: 'hips', head: 'spine' }
  for (const [side, s] of [['left', 1], ['right', -1]]) {
    Object.assign(J, { [side + 'UpperArm']: [s * 0.17, 0.33, 0], [side + 'LowerArm']: [s * 0.24, 0, 0], [side + 'Hand']: [s * 0.22, 0, 0], [side + 'UpperLeg']: [s * 0.09, 0, 0], [side + 'LowerLeg']: [0, -0.42, 0], [side + 'Foot']: [0, -0.42, 0] })
    Object.assign(parent, { [side + 'UpperArm']: 'spine', [side + 'LowerArm']: side + 'UpperArm', [side + 'Hand']: side + 'LowerArm', [side + 'UpperLeg']: 'hips', [side + 'LowerLeg']: side + 'UpperLeg', [side + 'Foot']: side + 'LowerLeg' })
  }
  const names = Object.keys(J), nodes = names.map((name) => ({ name, translation: J[name], children: [] }))
  for (const [c, p] of Object.entries(parent)) nodes[names.indexOf(p)].children.push(names.indexOf(c))
  const COLORS = { skin: [1, 0.8, 0], shirt: [0, 0, 1], left: [0, 1, 0], right: [1, 0, 0], mouth: [1, 0, 1], mark: [0, 1, 1] }, paint = Object.keys(COLORS)
  const meshes = []
  // `flat` boxes open with their first morph target.
  const box = (bone, color, at, size, flat = false) => {
    meshes.push({ primitives: [{ attributes: { POSITION: flat ? 1 : 0 }, indices: 3, material: paint.indexOf(color), ...(flat ? { targets: [{ POSITION: 2 }] } : {}) }], ...(flat ? { weights: [0] } : {}) })
    nodes.push({ name: 'box' + meshes.length, mesh: meshes.length - 1, translation: at, scale: size })
    nodes[names.indexOf(bone)].children.push(nodes.length - 1)
    return nodes.length - 1
  }
  box('head', 'skin', [0, 0.13, 0], [0.22, 0.26, 0.2])
  box('spine', 'shirt', [0, 0.15, 0], [0.3, 0.5, 0.16])
  for (const [side, s] of [['left', 1], ['right', -1]]) {
    box(side + 'UpperArm', side, [s * 0.12, 0, 0], [0.24, 0.07, 0.07])
    box(side + 'LowerArm', side, [s * 0.14, 0, 0], [0.28, 0.07, 0.07])
    box(side + 'UpperLeg', 'shirt', [0, -0.2, 0], [0.1, 0.42, 0.1])
    box(side + 'LowerLeg', 'shirt', [0, -0.22, 0], [0.1, 0.44, 0.1])
  }
  const mouth = box('head', 'mouth', [0, 0.07, 0.11], [0.12, 0.09, 0.02], true),
    mark = box('head', 'mark', [0, 0.2, 0.11], [0.1, 0.05, 0.02], true)
  const cube = [], flat = [], open = []
  for (const x of [-0.5, 0.5]) for (const y of [-0.5, 0.5]) for (const z of [-0.5, 0.5]) (cube.push(x, y, z), flat.push(x, y * 0.02, z), open.push(0, y * 0.98, 0))
  const index = [0, 1, 3, 0, 3, 2, 4, 6, 7, 4, 7, 5, 0, 4, 5, 0, 5, 1, 2, 3, 7, 2, 7, 6, 0, 2, 6, 0, 6, 4, 1, 5, 7, 1, 7, 3]
  const bin = Buffer.concat([...[cube, flat, open].map((a) => Buffer.from(Float32Array.from(a).buffer)), Buffer.from(Uint16Array.from(index).buffer)])
  const range = (y) => ({ min: [-0.5, -y, -0.5], max: [0.5, y, 0.5] })
  const face = (node) => ({ morphTargetBinds: [{ node, index: 0, weight: 1 }], isBinary: false })
  const json = {
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: nodes.map(({ children, ...n }) => (children?.length ? { ...n, children } : n)), meshes,
    materials: paint.map((name) => ({ name, pbrMetallicRoughness: { baseColorFactor: [...COLORS[name], 1] }, extensions: { KHR_materials_unlit: {} } })),
    accessors: [{ bufferView: 0, componentType: 5126, count: 8, type: 'VEC3', ...range(0.5) }, { bufferView: 1, componentType: 5126, count: 8, type: 'VEC3', ...range(0.01) }, { bufferView: 2, componentType: 5126, count: 8, type: 'VEC3', min: [0, -0.49, 0], max: [0, 0.49, 0] }, { bufferView: 3, componentType: 5123, count: 36, type: 'SCALAR' }],
    bufferViews: [[0, 96], [96, 96], [192, 96], [288, 72]].map(([byteOffset, byteLength]) => ({ buffer: 0, byteOffset, byteLength })),
    buffers: [{ byteLength: bin.length }],
    extensionsUsed: ['KHR_materials_unlit', 'VRMC_vrm'],
    extensions: { VRMC_vrm: { specVersion: '1.0', meta: { name: 'Doll', version: '1', authors: ['monoCut test'], licenseUrl: 'https://vrm.dev/licenses/1.0/' }, humanoid: { humanBones: Object.fromEntries(names.map((n, node) => [n, { node }])) }, expressions: { preset: { aa: face(mouth), happy: face(mark) }, custom: { Surprised: face(mark) } } } },
  }
  let text = Buffer.from(JSON.stringify(json))
  text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 32)])
  const head = (n, tag) => { const b = Buffer.alloc(8); b.writeUInt32LE(n, 0); b.write(tag, 4, 'latin1'); return b }
  const all = Buffer.alloc(12); all.write('glTF', 0); all.writeUInt32LE(2, 4); all.writeUInt32LE(12 + 8 + text.length + 8 + bin.length, 8)
  return Buffer.concat([all, head(text.length, 'JSON'), text, head(bin.length, 'BIN\0'), bin])
}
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
  const [pick] = await Promise.all([page.waitForEvent('filechooser'), t.click('Add a VRM character')])
  await pick.setFiles(file)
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
  const [sound] = await Promise.all([page.waitForEvent('filechooser'), t.click('Import music or sound')])
  await sound.setFiles(voice)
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
