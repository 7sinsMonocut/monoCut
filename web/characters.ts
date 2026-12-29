// The Avatar tab and the settings of a character: framing, moods, gestures, voice and live control.
import { addLayer, save } from './actions'
import { emit, toast } from './bus'
import { button, el, picker } from './controls'
import { camera, hides } from './device'
import { CAST, DOLL, drawDoll, PARTS, SHEET, TINTS } from './doll'
import { liveCard } from './gallery'
import { colored, flag, group, line, pickOne, press, prop, section, style } from './inspector'
import { addFile, layerEnd, layers, type Layer } from './layers'
import { clampProp, PROPS, putKey, value, type Look } from './look'
import { monitorTime, sequence } from './monitor'
import { bodyAt, GESTURES, gestureKeys, MOODS, type Arm, type Body } from './puppet'
import { ownPresets } from './presets'
import { grid, heading } from './shelf'
import { LayerTarget, target } from './target'
import { sourceAt } from './warp'

export const avatarOf = (t: Layer) => layers.library.get(t.assetId)?.model?.avatar
/** A layer that has a head, arms and moods. */
export const isPuppet = (t: Layer) => t.gen === 'doll' || (!t.gen && !!avatarOf(t))
/** The selected character, or the only one at the playhead. */
export function character(): LayerTarget | undefined {
  const t = target()
  if (t instanceof LayerTarget && isPuppet(t.layer)) return t
  const now = monitorTime(),
    here = layers.tracks.filter((x) => isPuppet(x) && x.start <= now && now < layerEnd(x))
  return here.length === 1 ? new LayerTarget(here[0]) : undefined
}
/** Something to do with the character, or a hint when there is none. */
function on(fn: (t: LayerTarget) => void) {
  const t = character()
  if (!t) return toast('Select an avatar first, or add one here')
  if (t.locked) return emit('error', 'This item is locked. Unlock it to edit.')
  fn(t)
}

// --- Place in the picture -----------------------------------------------------
/** How tall the character is in frame heights, and how far the top of the head is from the top. */
const FRAMES: Record<string, [string, number, number]> = { full: ['Whole body', 0.94, 0.03], half: ['Upper body', 1.75, 0.08], face: ['Face', 3.7, 0.1] }
/** The same for drawn characters: heads that fit into the picture, and the space above. */
const HEADS: Record<string, [number, number]> = { full: [6.15, 0.02], half: [2.95, 0.07], face: [1.62, 0.12] }
function placed(kind: string, doll = false): Pick<Layer, 'x' | 'y' | 'width'> {
  const [, tall, top] = FRAMES[kind],
    { width: W, height: H } = sequence()
  if (doll) {
    const [heads, above] = HEADS[kind],
      one = 1 / heads
    return { x: 50, y: Math.min(200, Math.round((above + (SHEET.h / 2 - SHEET.top) * one) * 1000) / 10), width: Math.round(Math.min(400, SHEET.w * one * 100 * (H / W)) * 10) / 10 }
  }
  const
    width = Math.min(400, tall * 100 * (H / W)),
    real = (width / 100) * (W / H)
  return { x: 50, y: Math.min(200, Math.round((top + real / 2) * 1000) / 10), width: Math.round(width * 10) / 10 }
}
export const LIFE = { breath: 60 }
export async function addCharacter(file: File) {
  const layer = await addFile(layers, file, 'model', Math.round(monitorTime()))
  if (!layer) return
  dress(layer)
  layer.to = Math.max(5000, sequence().total - layer.start)
  emit('edit')
  emit('select', { kind: 'layer', id: layer.id })
}
/** What a new character starts with: alive, and seen from the hips up. */
export function dress(layer: Layer) {
  const a = avatarOf(layer)
  if (!a) return
  Object.assign(layer, placed('half'), { name: a.name })
  layer.look = { v: { ...LIFE, smile: 25 }, s: { lively: '1' } }
}

/** A drawn character of the list, or one put together by chance. */
export function addDoll(name: string, s: Record<string, string>, v: Record<string, number> = {}) {
  addLayer({ gen: 'doll', name, ...placed('half', true), look: { v: { ...LIFE, smile: 25, ratio: Math.round((SHEET.h / SHEET.w) * 1e4) / 100, ...v }, s: { lively: '1', ...DOLL, ...s } } }, monitorTime(), Math.max(5000, sequence().total - monitorTime()))
}
const HAIRS = ['#6b4a3a', '#2b2430', '#e2b65c', '#c9553d', '#dfe6f5', '#7b5cc9', '#3f7fd6', '#3fc3c9', '#ef8fb5', '#5a9e62', '#8d8f9c'],
  IRIS = ['#3f7fd6', '#3c8f5a', '#c26a2e', '#7a4a28', '#8a55d0', '#d24a6a', '#2fa8a0', '#e0a52a'],
  SKINS = ['#ffe3d3', '#ffd9bf', '#f3c6a5', '#d89f77', '#b97a56', '#8a5638'],
  WEAR = ['#f2efe9', '#2c2a38', '#39507a', '#b23a48', '#e8a5b4', '#3f7f6a', '#d98d3a', '#6b5bb5', '#8fb8e8', '#ffffff']
function chance(skin?: string) {
  const one = <T>(list: T[]) => list[Math.floor(Math.random() * list.length)],
    s: Record<string, string> = {}
  for (const [name, , list] of PARTS) s[name] = one(Object.keys(list()))
  // Every second one wears nothing on the head, most nothing on the face.
  if (Math.random() < 0.5) s.dollWear = 'none'
  if (Math.random() < 0.75) s.dollGlass = 'none'
  return { ...s, dollHairC: one(HAIRS), dollTip: Math.random() < 0.3 ? one(HAIRS) : '', dollEyeC: one(IRIS), dollSkin: skin ?? one(SKINS), dollTopC: one(WEAR), dollTopC2: one(WEAR), dollBottomC: one(WEAR.slice(1)), dollExtraC: one([...IRIS, '#ffffff']) }
}
export const portrait = (look: Look) => (ctx: CanvasRenderingContext2D, seconds: number) => {
  const { width: W, height: H } = ctx.canvas,
    unit = H / 2.05,
    ms = seconds * 1000,
    life: Look = { ...look, s: { ...look.s, lively: '1' }, v: { ...look.v, breath: 100, smile: 25 } }
  ctx.fillStyle = '#4a5468'
  ctx.fillRect(0, 0, W, H)
  ctx.save()
  ctx.translate(W / 2 - (SHEET.w / 2) * unit, -0.18 * unit)
  drawDoll(ctx, SHEET.w * unit, SHEET.h * unit, life, (before) => bodyAt(life, ms - before, ms - before, 1), ms)
  ctx.restore()
}
const castCards = () => CAST.map((c) => liveCard(c.name, 'Drawn character. Everything can be changed', portrait({ s: { ...DOLL, ...c.s }, v: c.v }), () => addDoll(c.name, c.s, c.v)))

// --- Acting ---------------------------------------------------------------------
const itemTime = (t: LayerTarget, ms: number) => sourceAt(t.layer, Math.max(0, ms - t.layer.start))
export function doGesture(id: string, strength = 1) {
  on((t) => {
    const now = monitorTime()
    t.change((look) => gestureKeys(look, id, (n) => t.get(n), (ms) => itemTime(t, now + ms), strength, clampProp))
    toast(GESTURES[id].name + ' added at the playhead')
  })
}
/** One mood from a moment on. The others fade. */
export function setMood(look: Look, mood: string, from: number, to: number, power = 100) {
  for (const [name] of MOODS) {
    if (!name) continue
    const now = value(look, name, from),
      next = name === mood ? power : 0
    if (now === next && !look.k?.[name]?.some((k) => k.t >= from)) continue
    putKey(look, name, Math.round(from), now, 'smooth')
    putKey(look, name, Math.max(Math.round(from) + 1, Math.round(to)), next, 'smooth')
    delete look.v?.[name]
  }
}
function mood(id: string) {
  on((t) => {
    const now = monitorTime()
    t.change((look) => setMood(look, id, itemTime(t, now), itemTime(t, now + 220)))
    toast(MOODS.find((m) => m[0] === id)![1] + ' from here on')
  })
}

// --- Cards -----------------------------------------------------------------------
/** A small stick figure that uses the same controls as the avatars. */
export function drawFigure(ctx: CanvasRenderingContext2D, b: Body, x: number, y: number, s: number) {
  const line = (...p: number[]) => {
    ctx.beginPath()
    for (let i = 0; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1])
    ctx.stroke()
  }
  ctx.save()
  ctx.translate(x, y - b.rise * s * 3)
  ctx.rotate((b.tilt * Math.PI) / 180)
  ctx.lineCap = ctx.lineJoin = 'round'
  ctx.strokeStyle = '#7fa8ff'
  ctx.lineWidth = s * 0.16
  const lean = Math.sin((b.lean * Math.PI) / 180) * s * 0.5,
    neck = -s * 0.62 + Math.abs(lean) * 0.7
  line(0, s * 0.62, 0, neck)
  line(-s * 0.26, neck + s * 0.1, s * 0.26, neck + s * 0.1)
  const arm = (side: number, a: Arm) => {
    const r = Math.PI / 180,
      up = a.up * r, front = a.front * r, bend = a.bend * r, way = a.way * r,
      // The same turns as in 3D, seen from the front.
      dir = (v: [number, number, number]): [number, number] => {
        const y1 = v[1] * Math.cos(front) + v[2] * Math.sin(front)
        return [v[0], y1]
      },
      along: [number, number, number] = [side * Math.sin(up), -Math.cos(up), 0],
      above: [number, number, number] = [side * Math.cos(up), Math.sin(up), 0],
      a1 = dir(along),
      fore: [number, number, number] = [0, 1, 2].map((i) => along[i] * Math.cos(bend) + (above[i] * Math.sin(way) + (i === 2 ? Math.cos(way) : 0)) * Math.sin(bend)) as [number, number, number],
      a2 = dir(fore),
      sx = side * s * 0.26, sy = neck + s * 0.1, ex = sx + a1[0] * s * 0.42, ey = sy - a1[1] * s * 0.42
    line(sx, sy, ex, ey, ex + a2[0] * s * 0.4, ey - a2[1] * s * 0.4)
  }
  arm(-1, b.left)
  arm(1, b.right)
  ctx.translate(Math.sin((b.yaw * Math.PI) / 180) * s * 0.06, neck - s * 0.28 + lean * 0.2)
  ctx.rotate((b.roll * Math.PI) / 180)
  ctx.fillStyle = '#ffd9bd'
  ctx.beginPath()
  ctx.arc(0, 0, s * 0.33, 0, 7)
  ctx.fill()
  const dx = Math.sin((b.yaw * Math.PI) / 180) * s * 0.24, dy = -Math.sin((b.pitch * Math.PI) / 180) * s * 0.3
  ctx.strokeStyle = ctx.fillStyle = '#33283f'
  ctx.lineWidth = s * 0.045
  for (const [side, shut] of [[-1, b.shutL], [1, b.shutR]]) {
    const ex = dx + side * s * 0.12 + b.lookX * s * 0.03, ey = dy - s * 0.03 - b.lookY * s * 0.03, happy = Math.max(b.joy, b.calm * 0.7)
    ctx.beginPath()
    if (happy > 0.5) ctx.arc(ex, ey + s * 0.03, s * 0.05, Math.PI, 0)
    else ctx.ellipse(ex, ey, s * 0.035 * (1 + b.surprise * 0.4), Math.max(0.3, s * 0.055 * (1 - shut) * (1 + b.surprise * 0.5)), 0, 0, 7)
    if (happy > 0.5) ctx.stroke()
    else ctx.fill()
    const raise = (b.brow + b.surprise) * s * 0.05, slope = (b.anger - b.sorrow) * s * 0.06
    line(dx + side * s * 0.18, dy - s * 0.13 - raise - slope, dx + side * s * 0.06, dy - s * 0.13 - raise + slope)
  }
  const curve = (0.35 + b.joy - b.sorrow * 1.4 - b.anger * 1.1) * s * 0.07, my = dy + s * 0.13, open = Math.max(b.open, b.surprise * 0.6, b.joy * 0.35)
  ctx.beginPath()
  if (open > 0.1) {
    ctx.ellipse(dx, my + open * s * 0.03, s * 0.07, s * 0.07 * open + 0.5, 0, 0, 7)
    ctx.fill()
  } else {
    ctx.moveTo(dx - s * 0.08, my)
    ctx.quadraticCurveTo(dx, my + curve * 2, dx + s * 0.08, my)
    ctx.stroke()
  }
  ctx.restore()
}
function art(look: Look, length: number, still: number) {
  return (ctx: CanvasRenderingContext2D, seconds: number) => {
    const { width: W, height: H } = ctx.canvas,
      ms = seconds === 4 ? still : ((seconds - 4) * 1000) % length
    ctx.fillStyle = '#2b303c'
    ctx.fillRect(0, 0, W, H)
    drawFigure(ctx, bodyAt(look, ms, ms, 1), W / 2, H * 0.62, H * 0.5)
  }
}
export function gestureCards() {
  return Object.entries(GESTURES).map(([id, g]) => {
    const look: Look = {},
      end = Math.max(...Object.values(g.keys).flatMap((k) => k.map((s) => s[0])))
    gestureKeys(look, id, (n) => PROPS[n].def, (ms) => ms, 1, clampProp)
    return liveCard(g.name, g.about, art(look, end + 500, end * (id === 'nod' ? 0.23 : 0.3)), () => doGesture(id))
  })
}
export const moodCards = () => MOODS.map(([id, name]) => liveCard(name, 'From the playhead on', art({ v: id ? { [id]: 100 } : {} }, 3000, 0), () => mood(id)))

export function avatarTab(root: HTMLElement) {
  root.append(
    heading('Your avatar', 'A character that speaks, looks and moves. It works like any other layer.'),
    heading('Drawn by monoCut', 'Click one, then change hair, eyes, clothes and colors in its settings.'),
    grid(...castCards()),
    button('Surprise me', () => addDoll('My avatar', chance())),
    ...ownPresets(['design'], false),
    ...(hides('vrm')
      ? []
      : [
          heading('3D characters'),
          picker('Add a VRM character', '.vrm', async ([f]) => {
            if (f) await addCharacter(f)
          }),
          el('small', 'VRM is the open format for VTuber avatars. The free VRoid Studio makes one with sliders.', 'shelf-note'),
          hides('portrait')
            ? el('small', 'With Local Tools on a computer, monoCut can also make one from a single picture.', 'shelf-note')
            : button('Make one from a picture…', () => emit('cmd', 'portrait')),
        ]),
    heading('Control it'),
    ...(hides('perform') ? [] : [button(camera ? 'Live, with mouse or webcam…' : 'Live, with the pointer…', () => emit('cmd', 'perform'))]),
    button('Act out the captions…', () => emit('cmd', 'act')),
    button('With a voice on the timeline…', () => emit('cmd', 'lips')),
    ...(hides('stream') ? [] : [button('Own window for streaming (OBS)…', () => emit('cmd', 'stream'))]),
    heading('Moods', 'From the playhead on.'),
    grid(...moodCards()),
    heading('Gestures', 'Added at the playhead as keyframes.'),
    grid(...gestureCards()),
  )
}
export function avatarPanel(t: LayerTarget) {
  const a = avatarOf(t.layer)
  const frame = line(...Object.entries(FRAMES).map(([id, [name]]) => press(name, () => {
    const now = target() as LayerTarget
    now.change((look) => {
      for (const n of ['x', 'y', 'scale']) (delete look.k?.[n], delete look.v?.[n])
      Object.assign(now.layer, placed(id, now.layer.gen === 'doll'))
    })
  })))
  section(
    'Avatar', [],
    ...(a ? [el('small', [a.name, a.by && 'by ' + a.by].filter(Boolean).join(' '))] : []),
    frame,
    line(press('Control live…', () => emit('cmd', 'perform'), 'Steer it while the timeline runs'), press('Act out…', () => emit('cmd', 'act'), 'Moods and gestures that fit the captions'), press('With a voice…', () => emit('cmd', 'lips'), 'The mouth follows a voice on the timeline')),
    ...(a ? [press('Save the character as a file', () => save(layers.library.get(t.layer.assetId)!.file, a.name + '.vrm'), 'A VRM file, for other projects and programs')] : []),
    line(flag('Blink and look around by itself', 'lively')), prop('breath', 'Breathing'), prop('hop', 'Talking hops'),
    pickOne('Gesture here', [['', 'Choose…'], ...Object.entries(GESTURES).map(([id, g]): [string, string] => [id, g.name])], () => '', (id) => id && doGesture(id)),
    pickOne('Mood here', [['none', 'Choose…'], ...MOODS], () => 'none', (id) => id !== 'none' && mood(id)),
  )
  const some = (names: string[]) => names.map((n) => prop(n)),
    doll = t.layer.gen === 'doll'
  if (doll)
    section(
      'Design', [...PARTS.map((p) => p[0]), ...TINTS.map((c) => c[0]), ...group('doll')],
      ...PARTS.map(([name, label, list]) => style(label, name, Object.entries(list()).map(([id, p]): [string, string] => [id, p.name]), DOLL[name])),
      ...TINTS.map(([name, label]) => colored(label, name, DOLL[name], name === 'dollTip' ? 'None' : '')),
      ...group('doll').map((n) => prop(n)),
      line(press('Change by chance', () => target().change((look) => void Object.assign((look.s ??= {}), chance(target().text('dollSkin', DOLL.dollSkin)))), 'Other hair, clothes and colors by chance')),
    )
  section('Face', ['joy', 'anger', 'sorrow', 'surprise', 'calm', 'lookX', 'lookY', 'winkL', 'winkR', 'brow', ...group('face').filter((n) => !['hop', 'breath'].includes(n))], ...some(['joy', 'anger', 'sorrow', 'surprise', 'calm']), prop('mouthOpen'), prop('mouthWide', 'Round or spread'), ...some([...(doll ? ['smile', 'brow'] : []), 'lookX', 'lookY', 'blink', 'winkL', 'winkR']))
  section('Head and body', ['headYaw', 'headPitch', 'headRoll', 'bodyTurn', 'bodyLean', 'bodyTilt'], ...some(['headYaw', 'headPitch', 'headRoll', 'bodyTurn', 'bodyLean', 'bodyTilt']))
  for (const [side, name] of [['L', 'Left arm'], ['R', 'Right arm']]) {
    const list = ['Up', 'Front', 'Bend', 'Way'].map((n) => `arm${side}${n}`)
    section(name, [...list, 'hand' + side], prop(list[0], 'Up'), prop(list[1], 'Forward'), prop(list[2], 'Elbow'), prop(list[3], 'Forearm to'), prop('hand' + side, 'Hand closed'))
  }
}
