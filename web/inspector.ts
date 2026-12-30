// The right-hand panel: everything about the selected item, applied live.
import { avatarPanel } from './characters'
import { emit } from './bus'
import { isLead, isThrough } from './flow'
import { el, hot } from './controls'
import { hides } from './device'
import { hasPoses } from './face'
import { family, offered } from './fonts'
import { luts } from './fx'
import { drawPoints, pickPoint } from './gizmo'
import type { Step } from './drawing'
import { drawingPanel } from './drawings'
import { filmPanel } from './flipbook'
import { masksPanel } from './masks'
import { cameraPanel, lightPanel, shape3d, solidPanel, space3d } from './inspector3d'
import { layerName, layers, layerSpan, ownLane, seen, type Layer, type Layers } from './layers'
import { ANIMS, BLENDS, curveTable, EASES, PROPS, TRANSITIONS, type Curve, type Ease } from './look'
import { strength, useRamp } from './ramp'
import { RAMPS } from './shapes'
import { sourceAt, timeOf } from './warp'
import { BACKDROPS, backdropNames } from './backdrop'
import { facePanel } from './lips'
import { settingRows, stackPanel } from './stack'
import { colorsOf, EFFECTS, settingsOf } from './stylize'
import { animPanel, animShape } from './animate'
import { insidePanel, insideShape } from './templates'
import { isSolid } from './space'
import { sfxPanel } from './soundfx'
import { channelPanel } from './mixer'
import { monitorCanvas, sequence } from './monitor'
import { soundNames, useSound } from './sounds'
import { canFollow, followButton } from './point'
import { ChannelTarget, ClipTarget, CueTarget, LayerTarget, target, type Target } from './target'
import { cleanup } from './cleanup'
import { dynamics, equalizer, tonePicker } from './tone'
import { visualNames } from './visualize'

let root: HTMLElement | null = null
let shown = ''
let syncs: (() => void)[] = []
/** Keep a control up to date with the selected item. */
export const sync = (fn: () => void) => syncs.push(fn)
const open = new Set<string>(JSON.parse(localStorage.getItem('monocut.sections') || '["Position and size","Text","Time","Sound","Whole video","Shape","3D","Turn in 3D","Object","Material","Camera","Focus","Light","Place","Channel","Equalizer","Dynamics","Mouth","Avatar","Face","Head and body"]'))
const busy = (node: Element) => document.activeElement === node

/** Slider, number and keyframe button for one animatable property. */
export function prop(name: string, label = PROPS[name].label, range?: [number, number]) {
  const p = PROPS[name]
  const line = el('div', '', 'prop'),
    title = el('span', label),
    slide = el('input'),
    number = el('input'),
    key = el('button', '', 'key')
  title.title = 'Double-click to reset'
  title.ondblclick = () => target().reset([name])
  const [low, high] = range ?? [p.min, p.max],
    // Frequencies are heard in octaves, so their sliders move in octaves too.
    log = p.unit === 'Hz' && low > 0
  Object.assign(slide, log ? { type: 'range', min: 0, max: 1000, step: 1 } : { type: 'range', min: low, max: high, step: p.step })
  slide.setAttribute('aria-label', label)
  Object.assign(number, { type: 'number', min: p.min, max: p.max, step: 'any' })
  number.setAttribute('aria-label', label + ' value')
  slide.oninput = () => target().set(name, log ? Math.round(low * (high / low) ** (slide.valueAsNumber / 1000)) : slide.valueAsNumber)
  number.onchange = () => {
    if (number.value && Number.isFinite(number.valueAsNumber)) target().set(name, number.valueAsNumber)
    number.blur()
  }
  hot(number, ((range?.[1] ?? p.max) - (range?.[0] ?? p.min)) / 300, (v) => target().set(name, v))
  key.onclick = () => target().toggleKey(name)
  key.title = 'Add or remove a keyframe here. Set another value later to animate.'
  key.setAttribute('aria-label', 'Keyframe for ' + label)
  line.append(title, slide, number, key)
  syncs.push(() => {
    const t = target(),
      v = t.get(name)
    if (!busy(slide) || t.keyed(name)) slide.value = String(log ? (Math.log(Math.max(low, v) / low) / Math.log(high / low)) * 1000 : v)
    if (!busy(number)) number.value = String(Math.round(v * 100) / 100)
    line.classList.toggle('keyed', t.keyed(name))
    line.classList.toggle('changed', v !== (t instanceof LayerTarget || t instanceof CueTarget ? (t.base(name) !== undefined ? v : p.def) : p.def))
    key.setAttribute('aria-pressed', String(t.hasKey(name)))
  })
  return line
}
export function pickOne(label: string, options: [string, string][], get: () => string, set: (v: string) => void) {
  const line = el('label', '', 'prop choice'),
    input = el('select')
  input.setAttribute('aria-label', label)
  for (const [id, title] of options) input.add(new Option(title, id))
  input.onchange = () => set(input.value)
  line.append(el('span', label), input)
  syncs.push(() => {
    const v = get()
    if (![...input.options].some((o) => o.value === v)) input.add(new Option(v === 'own' ? 'Own curve' : 'Custom', v))
    input.value = v
  })
  return line
}
export const style = (label: string, name: string, options: [string, string][], base = '') =>
  pickOne(label, options, () => target().text(name, base), (v) => target().setText(name, v))
export function tick(label: string, get: () => boolean, set: (v: boolean) => void) {
  const line = el('label', '', 'prop tick'),
    input = el('input')
  input.type = 'checkbox'
  input.onchange = () => set(input.checked)
  line.append(el('span', label), input)
  syncs.push(() => (input.checked = get()))
  return line
}
export const flag = (label: string, name: string) => tick(label, () => !!target().text(name), (v) => target().setText(name, v ? '1' : ''))
function tint(label: string, get: () => string, set: (v: string) => void, none = '') {
  const line = el('div', '', 'prop tint'),
    input = el('input')
  input.type = 'color'
  input.setAttribute('aria-label', label)
  input.oninput = () => set(input.value)
  line.append(el('span', label), input)
  if (none) {
    const clear = el('button', none)
    clear.onclick = () => set('')
    line.append(clear)
    syncs.push(() => clear.setAttribute('aria-pressed', String(!get())))
  }
  syncs.push(() => {
    if (!busy(input)) input.value = get() || '#000000'
  })
  return line
}
export const colored = (label: string, name: string, base = '', none = '') =>
  tint(label, () => target().text(name, base), (v) => target().setText(name, v), none)
/** Plain number in a compact labelled box. */
function box(label: string, aria: string, get: () => number, set: (v: number) => void, step = 0.001, digits = 3) {
  const line = el('label', '', 'mini'),
    input = el('input')
  Object.assign(input, { type: 'number', step })
  input.setAttribute('aria-label', aria)
  input.onchange = () => {
    if (input.value && Number.isFinite(input.valueAsNumber)) set(input.valueAsNumber)
    refresh()
  }
  hot(input, step >= 0.05 ? step / 5 : 0.02, set)
  line.append(el('span', label), input)
  syncs.push(() => {
    if (!busy(input)) input.value = get().toFixed(digits)
  })
  return line
}
/** A button for a tool, or nothing where the tool cannot work on this device. */
export const tool = (id: string, label: string, title = '') => !hides(id) && press(label, () => emit('cmd', id), title)
export function press(label: string, click: () => unknown, title = '') {
  const b = el('button', label, 'subtle')
  b.onclick = click
  if (title) b.title = title
  return b
}
export const line = (...nodes: (HTMLElement | false)[]) => {
  const l = el('div', '', 'line')
  l.append(...nodes.filter((n) => n !== false))
  return l
}
export type SectionPart = HTMLElement | false | undefined
/** Sections that open by themselves as soon as they are in use. */
const FORCED = new Set(['Animation', 'Letters and words', 'Move the whole text'])
export function section(name: string, names: string[], ...nodes: SectionPart[]) {
  const d = el('details'),
    s = el('summary', name)
  d.open = open.has(name) || name === 'Added effects' || name === 'Head picture' || name === 'Nest' || name === 'Drawing by hand' || name === 'Words and colors' || name === 'Sound effect' || name === 'Background' || (FORCED.has(name) && names.some((n) => target().look?.s?.[n]))
  d.ontoggle = () => {
    if (d.open) open.add(name)
    else open.delete(name)
    localStorage.setItem('monocut.sections', JSON.stringify([...open]))
  }
  if (names.length) {
    const reset = el('button', 'Reset', 'reset')
    reset.onclick = (e) => {
      e.preventDefault()
      target().reset(names)
    }
    s.append(reset)
    // Show which closed sections are in use.
    syncs.push(() => {
      const look = target().look
      const used = names.some((n) => look?.v?.[n] !== undefined || look?.k?.[n] || look?.s?.[n]) || (names.includes('curves') && ['m', 'r', 'g', 'b'].some((n) => look?.c?.[n]))
      d.classList.toggle('used', used)
    })
  }
  d.append(s, ...nodes.filter((n): n is HTMLElement => !!n))
  root!.append(d)
  return d
}
export const group = (name: string) => Object.keys(PROPS).filter((n) => PROPS[n].group === name)

function curves() {
  const wrap = el('div', '', 'curves'),
    canvas = el('canvas'),
    pick = el('div', '', 'seg')
  canvas.width = canvas.height = 220
  let channel: 'm' | 'r' | 'g' | 'b' = 'm'
  const points = (): Curve => target().look?.c?.[channel] ?? [[0, 0], [1, 1]]
  const paint = () => {
    const ctx = canvas.getContext('2d')!,
      n = 220
    ctx.clearRect(0, 0, n, n)
    ctx.strokeStyle = '#ffffff18'
    for (let i = 1; i < 4; i++) {
      ctx.beginPath()
      ctx.moveTo((i * n) / 4, 0)
      ctx.lineTo((i * n) / 4, n)
      ctx.moveTo(0, (i * n) / 4)
      ctx.lineTo(n, (i * n) / 4)
      ctx.stroke()
    }
    const table = curveTable(points())
    ctx.strokeStyle = '#f5f5f7'
    ctx.lineWidth = 2
    ctx.beginPath()
    for (let i = 0; i < 256; i++) ctx.lineTo((i / 255) * n, n - ((table?.[i] ?? i) / 255) * n)
    ctx.stroke()
    ctx.fillStyle = '#fff'
    for (const [x, y] of points()) {
      ctx.beginPath()
      ctx.arc(x * n, n - y * n, 5, 0, 7)
      ctx.fill()
    }
  }
  const save = (list: Curve) =>
    target().change((look) => {
      const same = list.length === 2 && list[0][0] === 0 && list[0][1] === 0 && list[1][0] === 1 && list[1][1] === 1
      const c = (look.c ??= {})
      if (same) delete c[channel]
      else c[channel] = list
    }, 'curve')
  const at = (e: PointerEvent | MouseEvent): [number, number] => {
    const r = canvas.getBoundingClientRect(),
      fix = (n: number) => Math.round(Math.max(0, Math.min(1, n)) * 1000) / 1000
    return [fix((e.clientX - r.left) / r.width), fix(1 - (e.clientY - r.top) / r.height)]
  }
  canvas.onpointerdown = (e) => {
    const [x, y] = at(e)
    const list = points().map((p): [number, number] => [...p])
    let i = list.findIndex((p) => Math.hypot(p[0] - x, p[1] - y) < 0.07)
    if (i < 0) {
      if (list.length >= 16) return
      i = list.findIndex((p) => p[0] > x)
      if (i < 0) i = list.length
      list.splice(i, 0, [x, y])
      save(list)
    }
    canvas.setPointerCapture(e.pointerId)
    canvas.onpointermove = (m) => {
      const [nx, ny] = at(m)
      const lo = i ? list[i - 1][0] + 0.01 : 0,
        hi = i < list.length - 1 ? list[i + 1][0] - 0.01 : 1
      list[i] = [Math.max(lo, Math.min(hi, nx)), ny]
      save(list)
      paint()
    }
    canvas.onpointerup = () => (canvas.onpointermove = null)
  }
  canvas.ondblclick = (e) => {
    const [x, y] = at(e)
    const list = points().filter((p) => Math.hypot(p[0] - x, p[1] - y) >= 0.07)
    if (list.length >= 2) save(list)
  }
  canvas.title = 'Click to add a point, drag to move it, double-click to remove it'
  for (const [id, name] of [['m', 'All'], ['r', 'Red'], ['g', 'Green'], ['b', 'Blue']] as const) {
    const b = el('button', name)
    b.onclick = () => {
      channel = id
      refresh()
    }
    pick.append(b)
    syncs.push(() => b.setAttribute('aria-pressed', String(channel === id)))
  }
  wrap.append(pick, canvas)
  syncs.push(paint)
  return wrap
}
/** One offset wheel: drag for color balance, slider for level. */
function wheel(kind: 'lift' | 'gamma' | 'gain', label: string) {
  const wrap = el('div', '', 'wheel'),
    canvas = el('canvas'),
    level = el('input')
  canvas.width = canvas.height = 84
  const names = ['R', 'G', 'B'].map((c) => kind + c)
  const read = () => {
    const [r, g, b] = names.map((n) => target().get(n))
    const l = (r + g + b) / 3
    return { l, x: (r - (g + b) / 2) / 1.5 / 60, y: ((g - b) * Math.sqrt(3)) / 2 / 1.5 / 60 }
  }
  const write = (x: number, y: number, l: number) => {
    const r = Math.hypot(x, y)
    if (r > 1) {
      x /= r
      y /= r
    }
    const v = [x, -x / 2 + (y * Math.sqrt(3)) / 2, -x / 2 - (y * Math.sqrt(3)) / 2].map((c) => Math.round(Math.max(-100, Math.min(100, c * 60 + l)) * 10) / 10)
    target().setAll(Object.fromEntries(names.map((n, i) => [n, v[i]])), kind)
  }
  const move = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect()
    write(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2, read().l)
  }
  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId)
    canvas.onpointermove = move
    canvas.onpointerup = () => (canvas.onpointermove = null)
    move(e)
  }
  canvas.ondblclick = () => target().reset(names)
  canvas.title = 'Drag towards a color. Double-click to reset.'
  Object.assign(level, { type: 'range', min: -100, max: 100, step: 1 })
  level.setAttribute('aria-label', label + ' level')
  level.oninput = () => {
    const { x, y } = read()
    write(x, y, level.valueAsNumber)
  }
  wrap.append(el('small', label), canvas, level)
  syncs.push(() => {
    const { l, x, y } = read(),
      ctx = canvas.getContext('2d')!
    const ring = ctx.createConicGradient(0, 42, 42)
    // The hue ring is the one place color itself is the information.
    for (let i = 0; i <= 12; i++) ring.addColorStop(i / 12, `hsl(${-i * 30} 45% 48%)`)
    ctx.clearRect(0, 0, 84, 84)
    ctx.beginPath()
    ctx.arc(42, 42, 38, 0, 7)
    ctx.lineWidth = 4
    ctx.strokeStyle = ring
    ctx.stroke()
    ctx.strokeStyle = '#ffffff22'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(8, 42)
    ctx.lineTo(76, 42)
    ctx.moveTo(42, 8)
    ctx.lineTo(42, 76)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(42 + x * 34, 42 - y * 34, 5, 0, 7)
    ctx.fillStyle = '#fff'
    ctx.fill()
    if (!busy(level)) level.value = String(l)
  })
  return wrap
}

function easing() {
  const names = () => Object.keys(target().look?.k ?? {})
  const wrap = pickOne(
    'Motion between keyframes',
    EASES as [string, string][],
    () => {
      const t = target(),
        list = t.look?.k?.[names()[0]] ?? []
      const key = list.filter((k) => k.t <= t.time + 8).pop() ?? list[0]
      return key?.h ? 'own' : (key?.e ?? 'smooth')
    },
    (v) =>
      v !== 'own' && target().change((look) => {
        const time = target().time
        for (const keys of Object.values(look.k ?? {})) {
          const key = keys.filter((k) => k.t <= time + 8).pop() ?? keys[0]
          if (!key) continue
          key.e = v as Ease
          delete key.h
        }
      }),
  )
  const step = (way: number) => {
    const t = target()
    const times = [...new Set(Object.values(t.look?.k ?? {}).flatMap((k) => k.map((x) => x.t)))].sort((a, b) => a - b)
    const next = way > 0 ? times.find((x) => x > t.time + 8) : times.filter((x) => x < t.time - 8).pop()
    if (next === undefined) return
    if (t instanceof ClipTarget) emit('seek', t.clip.at + timeOf(t.clip, next) + 1)
    else if (t instanceof LayerTarget) emit('seek', t.layer.start + timeOf(t.layer, next) + 1)
    else if (t instanceof CueTarget) emit('seek', t.cue.startMs + next)
  }
  const tools = line(press('Previous key', () => step(-1)), press('Next key', () => step(1)), press('Motion graph', () => emit('cmd', 'graph'), 'Show the movement as curves and shape them'), press('Remove all keys', () => target().change((look) => {
    const now = target()
    for (const n of Object.keys(look.k ?? {})) (look.v ??= {})[n] = now.get(n)
    delete look.k
  })))
  const all = el('div', '', 'motion')
  all.append(wrap, tools)
  syncs.push(() => (all.hidden = !names().length))
  return all
}

function behind(name: string) {
  const slide = prop(name)
  syncs.push(() => (slide.hidden = target().text('fit') !== 'blur'))
  return slide
}
const beat = () => {
  const l = line(press('Move with the music…', () => emit('cmd', 'react'), 'Turns the bass of the song into keyframes for size, position and colors'))
  if (target() instanceof LayerTarget) l.append(press('Fly through the cut', () => emit('cmd', 'through'), 'It flies into the lens at the next cut and comes out of it in the next shot'), press('Add a trail', () => emit('cmd', 'trail'), 'Faint copies follow it'))
  if (!(target() instanceof ClipTarget) && !hides('follow')) l.append(press('Follow the video…', () => emit('cmd', 'follow'), 'Click something in the video and this item moves with it'))
  l.classList.add('beat')
  return l
}
/** Rarely needed, so it stays folded until something in it is used. */
function stretch() {
  const all = el('details', '', 'more'), names = ['scaleX', 'scaleY', 'anchorX', 'anchorY']
  all.append(el('summary', 'Stretch and turning point'), prop('scaleX', 'Stretch sideways', [-200, 300]), prop('scaleY', 'Stretch up', [-200, 300]), prop('anchorX', 'Turning point X', [-50, 150]), prop('anchorY', 'Turning point Y', [-50, 150]))
  all.open = names.some((n) => target().look?.v?.[n] !== undefined || target().look?.k?.[n])
  return all
}
function transform(size = true) {
  section(
    'Position and size', [...group('transform'), 'flipX', 'flipY', 'fit'],
    prop('x', 'Position X', [-100, 200]), prop('y', 'Position Y', [-100, 200]), size && prop('scale', 'Scale', [5, 300]), prop('rotation', 'Rotation', [-180, 180]), prop('opacity'), !(target() instanceof CueTarget) && prop('motionBlur'),
    target() instanceof ClipTarget && style('Fit in frame', 'fit', [['contain', 'Show everything'], ['cover', 'Fill the frame'], ['blur', 'Blurred background'], ['stretch', 'Stretch']], 'contain'),
    target() instanceof ClipTarget && behind('backLight'), target() instanceof ClipTarget && behind('backBlur'),
    line(flag('Mirror', 'flipX'), flag('Flip', 'flipY')),
    !(target() instanceof CueTarget) && stretch(),
  )
}
function color(master = false) {
  stackPanel()
  const names = [...group('color'), 'lut']
  const preset = pickOne('LUT', [['', 'None'], ...[...luts].map(([id, l]): [string, string] => [id, l.name])], () => target().text('lut'), (v) => target().setText('lut', v))
  section('Color', names, ...['exposure', 'brightness', 'contrast', 'saturation', 'temperature', 'tint', 'hue', 'highlights', 'shadows'].map((n) => prop(n, PROPS[n].label, n === 'exposure' ? [-2, 2] : undefined)), preset, prop('lutMix'))
  const wheels = el('div', '', 'wheels')
  wheels.append(wheel('lift', 'Shadows'), wheel('gamma', 'Midtones'), wheel('gain', 'Highlights'))
  section('Color wheels', group('wheels'), wheels)
  section('Curves', ['curves'], curves())
  section(master ? 'Finish' : 'Effects', [...group('effects'), 'splitWay'], ...group('effects').flatMap((n) => (n === 'splitY' ? [prop(n), style('Split colors', 'splitWay', [['', 'Red and blue apart'], ['glasses', 'Red against cyan, like 3D glasses']])] : [prop(n)])))
}
function cutout(kind: Target) {
  // Without the tools a clip has nothing to set here before it was cut out.
  if (kind instanceof ClipTarget ? !hides('cutout') || !!kind.text('cut') : kind instanceof LayerTarget && !kind.layer.gen)
    section(
      'Background', [...group('cut'), 'cut', 'cutInvert'],
      tool('cutout', 'Remove the background…', 'Finds the character or subject with a model on your computer'),
      kind instanceof ClipTarget && tool('world', 'Another world…', 'The character stands in a new place, in the same light'),
      tool('fill', 'Fill an area…', 'Remove something, put something there or fill the empty edges'),
      !!kind.text('cut') && prop('cutEdge'), !!kind.text('cut') && prop('cutSoft'),
      kind instanceof LayerTarget && prop('wrap'), kind instanceof LayerTarget && prop('wrapSize'),
      !!kind.text('cut') && line(flag('Keep the background instead', 'cutInvert'), press('Bring the background back', () => target().change((look) => {
        delete look.s?.cut
        delete look.v?.cutFrom
      }))),
    )
  section(
    'Remove a color', [...group('key'), 'keyColor'],
    line(
      press('Pick from picture', async () => {
        const at = await pickPoint('Click the color to remove in the preview. Esc cancels.')
        const canvas = monitorCanvas()
        if (!at || !canvas) return
        const k = canvas.width / sequence().width
        const d = canvas.getContext('2d')!.getImageData(Math.round(at[0] * k), Math.round(at[1] * k), 1, 1).data
        target().setText('keyColor', '#' + [...d.slice(0, 3)].map((v) => v.toString(16).padStart(2, '0')).join(''))
      }),
      press('Green screen', () => target().setText('keyColor', '#00b140')),
    ),
    colored('Color', 'keyColor', '', 'Off'),
    prop('keyTol'), prop('keySoft'), prop('keySpill'),
  )
  section(
    'Mask', [...group('mask'), 'mask', 'maskInvert', 'maskSmooth'],
    style('Shape', 'mask', [['', 'None'], ['rect', 'Rectangle'], ['ellipse', 'Ellipse'], ['star', 'Star'], ['heart', 'Heart'], ['path', 'Drawn']]),
    press('Draw a mask on the preview', async () => {
      const made = await drawPoints('Click around the area to keep. Press Enter to finish, Esc to cancel.')
      if (made.length < 3) return
      const t = target(),
        seq = sequence()
      const { x, y, w, h, list } = bounds(made)
      t.change((look) => {
        look.p = list
        Object.assign((look.s ??= {}), { mask: 'path' })
        Object.assign((look.v ??= {}), {
          maskX: ((x + w / 2) / seq.width) * 100, maskY: ((y + h / 2) / seq.height) * 100,
          maskW: (w / seq.width) * 100, maskH: (h / seq.height) * 100,
        })
      })
    }),
    prop('maskX'), prop('maskY'), prop('maskW', 'Mask width', [1, 150]), prop('maskH', 'Mask height', [1, 150]), prop('maskRot', 'Mask rotation', [-180, 180]), prop('maskFeather'),
    line(flag('Invert', 'maskInvert'), flag('Smooth corners', 'maskSmooth')),
  )
  masksPanel()
  section('Light', [...group('light'), 'lightColor'], prop('lightPower'), prop('lightAmbient'), prop('lightX'), prop('lightY'), prop('lightSize'), colored('Light color', 'lightColor', '#ffffff'))
  if (!(kind instanceof LayerTarget && kind.layer.gen === 'null')) section('Crop', group('crop'), ...group('crop').map((n) => prop(n)))
}
function bounds(points: [number, number][]) {
  const xs = points.map((p) => p[0]),
    ys = points.map((p) => p[1])
  const x = Math.min(...xs),
    y = Math.min(...ys),
    w = Math.max(1, Math.max(...xs) - x),
    h = Math.max(1, Math.max(...ys) - y)
  const fix = (n: number) => Math.round(n * 100) / 100
  return { x, y, w, h, list: points.map(([a, b]): [number, number] => [fix(((a - x) / w) * 100), fix(((b - y) / h) * 100)]) }
}
export { bounds }
function sound() {
  section(
    'Sound', ['pan', 'stereo', ...group('eq'), 'pitch'],
    prop('volume', 'Volume', [0, 200]), prop('pan'), prop('stereo'), prop('bass'), prop('mid'), prop('treble'), prop('compress'), prop('gate'), prop('echo'), prop('reverb'), prop('warm'), prop('wobble'), prop('crackle'),
    pickOne('Sound preset', [['', 'Choose…'], ...soundNames()], () => '', (id) => id && useSound(id)),
    tonePicker(),
    line(
      press('Match loudness', () => emit('cmd', 'loudness'), 'Set the volume so this sounds as loud as online video (−14 LUFS)'),
      press('Clean voice', () => emit('cmd', 'clean-sound'), 'Listens to the recording, then takes away its noise and hum and keeps the voice at one level'),
    ),
  )
  cleanup()
  equalizer()
  dynamics()
}
const fades = () => section('Fade', group('fade'), prop('fadeIn', 'Fade in', [0, 5000]), prop('fadeOut', 'Fade out', [0, 5000]))

function clipPanel(t: ClipTarget) {
  const clip = () => (target() instanceof ClipTarget ? (target() as ClipTarget).clip : t.clip)
  const trim = (start: number, end: number) => emit('clip', { id: clip().id, start: Math.round(start), end: Math.round(end) })
  section(
    'Time', [],
    line(
      box('In', 'In seconds', () => clip().from / 1000, (v) => trim(v * 1000, clip().to)),
      box('Out', 'Out seconds', () => clip().to / 1000, (v) => trim(clip().from, v * 1000)),
      box('Length', 'Length seconds', () => clip().dur / 1000, (v) => trim(clip().from, sourceAt(clip(), v * 1000))),
    ),
    speed(() => clip().speed, (v) => emit('clip', { id: clip().id, speed: v, tag: clip().id + 'speed' })),
    t.clip.kind === 'video' && line(tool('slow-motion', 'Smooth slow motion…', 'Slower without stutter: the missing frames are made for you'), press('Reverse', () => emit('cmd', 'reverse')), press('Freeze frame', () => emit('cmd', 'freeze')), press('Detach sound', () => emit('cmd', 'detach'))),
  )
  root!.append(easing())
  root!.append(beat())
  transform()
  animPanel()
  space3d(t)
  if (t.clip.kind === 'video') ramps()
  section(
    'Transition in', [...group('transition'), 'trans', ...(EFFECTS[t.text('trans')]?.two ? [...settingsOf(t.text('trans')), ...colorsOf(t.text('trans')).map(([n]) => n)] : [])],
    style('Style', 'trans', TRANSITIONS.filter(([id]) => !EFFECTS[id]?.inner || id === t.text('trans'))), prop('transMs', 'Length', [100, 3000]),
    ...(EFFECTS[t.text('trans')]?.two ? settingRows(t.text('trans')) : []),
    ...(t.text('trans').startsWith('flow-') ? [prop('transPower', 'Strength of the move'), prop('transGlow', 'Light that carries over', [0, 200]), colored('Color of that light', 'transInk', '#5ab4ff')] : []),
    ...(isLead(t.text('trans')) || isThrough(t.text('trans')) ? [line(press(isLead(t.text('trans')) ? 'Bring the character in before the cut' : 'Open this shot inside the old one', () => emit('cmd', 'lead'), 'Makes a layer that starts in the shot before, so you can still move and change it'))] : []),
  )
  section(
    'Point of interest', group('focus'),
    el('p', 'Flow cuts bring this point of one shot to that of the next.'),
    prop('focusX', 'From the left'), prop('focusY', 'From the top'),
    ...(canFollow() ? [followButton('Follow something in the picture…', 'focusX', 'focusY', 'Click what the eye should follow')] : []),
  )
  if (t.clip.kind === 'video') sound()
  color()
  cutout(t)
  fades()
}
function speed(get: () => number, set: (v: number) => void) {
  const wrap = el('div', '', 'speed')
  const chips = el('div', '', 'seg')
  for (const v of [0.25, 0.5, 1, 1.5, 2, 4]) {
    const b = el('button', v + '×')
    b.onclick = () => set(v)
    chips.append(b)
    syncs.push(() => b.setAttribute('aria-pressed', String(Math.abs(get() - v) < 0.001)))
  }
  wrap.append(line(box('Speed', 'Speed', get, (v) => set(Math.max(0.1, Math.min(16, v))), 0.05, 2), chips), tick('Keep the pitch', () => target().text('pitch') !== 'shift', (v) => target().setText('pitch', v ? '' : 'shift')))
  return wrap
}
/** Speed that changes inside a clip. */
function ramps() {
  const chips = el('div', '', 'seg wrap')
  for (const [name, title] of RAMPS) chips.append(press(name, () => useRamp(name), title))
  section(
    'Speed ramp', ['speed'],
    chips,
    prop('speed', 'Speed here', [10, 400]),
    line(press('On the markers', () => emit('cmd', 'ramp-beat'), 'A burst of speed at every marker and slow motion between them'), box('Burst %', 'Burst strength', strength.get, (v) => strength.set(Math.max(120, Math.min(600, v))), 10, 0)),
    el('small', 'A ready-made ramp keeps the length of the clip. A keyframe here changes the length.'),
  )
}
function layerPanel(t: LayerTarget) {
  const layer = () => (target() instanceof LayerTarget ? (target() as LayerTarget).layer : t.layer)
  const patch = (f: Partial<Layer>, tag = '') => (target() as LayerTarget).patch(f, tag)
  // A typed time never hides an item behind another one of the same track.
  const moved = (f: Partial<Layer>) => patch({ ...f, lane: ownLane(layers, { ...layer(), ...f }) })
  const item = layers.library.get(t.layer.assetId)
  const audio = item?.kind === 'audio',
    still = !!t.layer.gen || !!item?.image || item?.kind === 'model'
  section(
    'Time', [],
    line(
      box('Start', 'Start seconds', () => layer().start / 1000, (v) => moved({ start: Math.max(0, Math.round(v * 1000)) })),
      box('Length', 'Length seconds', () => layerSpan(layer()) / 1000, (v) => moved({ to: Math.min(item?.duration ?? 3600000, Math.max(layer().from + 100, Math.round(sourceAt(layer(), v * 1000)))) })),
      still ? el('span') : box('In', 'In seconds', () => layer().from / 1000, (v) => patch({ from: Math.max(0, Math.min(layer().to - 100, Math.round(v * 1000))) })),
    ),
    !still && speed(() => layer().speed ?? 1, (v) => patch({ speed: Math.round(v * 1000) / 1000 }, 'speed')),
    !still && line(...(audio ? [] : [tool('slow-motion', 'Smooth slow motion…', 'Slower without stutter: the missing frames are made for you')]), press('Reverse', () => emit('cmd', 'reverse'))),
    line(tick('Mute', () => !!layer().muted, (v) => patch({ muted: v })), tick('Hide', () => !!layer().hidden, (v) => patch({ hidden: v })), tick('Lock', () => layer().locked, (v) => patch({ locked: v }))),
    t.layer.sync && press('Unlink from its clip', () => patch({ link: undefined, sync: undefined })),
  )
  if (!still) ramps()
  root!.append(easing())
  if (audio) {
    sfxPanel(t)
    sound()
    fades()
    return
  }
  if (t.layer.gen === 'camera') return cameraPanel(t)
  if (t.layer.gen === 'light') {
    lightPanel(t)
    return fades()
  }
  const solid = isSolid(layers, t.layer)
  if (t.layer.gen !== 'adjust') {
    if (t.layer.gen === 'text') wordsPanel()
    if (t.layer.gen === 'sketch') filmPanel()
    if (t.layer.gen === 'nest') {
      section('Nest', [], el('p', 'Several layers that are moved, colored and masked as one picture.'), press('Take it apart', () => emit('cmd', 'unnest'), 'Puts its layers back on the timeline, where you can change each of them'))
      insidePanel()
    }
    const width = el('div')
    if (t.layer.gen !== 'text') width.append(widthRow(() => layer().width, (v) => patch({ width: v }, 'width')))
    root!.append(beat())
    transform()
    root!.lastElementChild!.querySelector('summary')!.after(width)
    animPanel()
    if (!solid && t.layer.gen !== 'null') space3d(t)
  }
  if (solid) {
    solidPanel(t)
    return fades()
  }
  facePanel(t)
  if (t.layer.gen === 'sound')
    section(
      'Sound picture', [],
      style('Style', 'sound', visualNames(), 'spectrum'),
      colored('Color', 'fill', '', 'Style color'), colored('Body color', 'fill2', '', 'Style color'),
      prop('ratio', 'Height ratio', [1, 300]),
    )
  if (t.layer.gen === 'doll') avatarPanel(t)
  if (t.layer.gen === 'drawing') drawingPanel()
  if (t.layer.gen === 'scene')
    section(
      'Background', group('scene'),
      pickOne('Kind', backdropNames(), () => target().text('scene', 'flow'), (v) => target().change((look) => {
        // Colors that were never changed belong to the kind.
        const s = (look.s ??= {}),
          old = BACKDROPS[s.scene ?? 'flow']?.colors ?? [];
        ['fill', 'fill2', 'strokeColor'].forEach((n, i) => (!s[n] || s[n] === old[i]) && (s[n] = BACKDROPS[v].colors[i]))
        s.scene = v
      })),
      flag('See-through: show what is under it', 'clear'),
      colored('Behind', 'fill', '#000000'), colored('First color', 'fill2', '#ffffff'), colored('Second color', 'strokeColor', '#ffffff'),
      prop('sceneMany', 'Amount'), prop('sceneSize', 'Size', [20, 400]), prop('sceneSpeed', 'Speed', [-300, 300]), prop('sceneSoft', 'Softness'), prop('sceneTurn', 'Direction', [-180, 180]), prop('sceneSeed', 'Variation', [0, 99]),
      prop('ratio', 'Height ratio', [1, 300]),
    )
  if (t.layer.gen && !['adjust', 'null', 'sound', 'mouth', 'scene', 'doll', 'text', 'nest', 'drawing', 'sketch'].includes(t.layer.gen)) {
    const open = t.layer.gen === 'line' || t.layer.gen === 'path'
    section(
      'Shape', [...group('shape').filter((n) => n !== 'ratio')],
      !open || t.layer.gen === 'path' ? colored('Fill', 'fill', open ? '' : '#ffffff', 'None') : undefined,
      !open && colored('Second color', 'fill2', '', 'None'),
      !open && prop('angle', 'Gradient angle', [0, 360]),
      colored('Stroke', 'strokeColor', '#ffffff'), prop('strokeW', 'Stroke width', [0, 40]),
      prop('ratio', 'Height ratio', [1, 300]),
      t.layer.gen === 'rect' && prop('radius'),
      (t.layer.gen === 'star' || t.layer.gen === 'polygon') && prop('sides'),
      t.layer.gen === 'star' && prop('inner'),
      prop('draw', 'Draw on'),
      t.layer.gen === 'path' && line(flag('Smooth', 'smooth'), flag('Closed', 'closed')),
    )
  }
  section(
    'Layering', ['blend', 'parent', 'matte', 'shot'],
    style('Blend', 'blend', BLENDS.map((b): [string, string] => [b, b === 'normal' ? 'Normal' : b === 'lighter' ? 'Add' : b[0].toUpperCase() + b.slice(1).replace('-', ' ')]), 'normal'),
    pickOne('Follow layer', [['', 'None'], ...layers.tracks.filter((x) => x.id !== t.id && (x.gen || seen(layers.library.get(x.assetId)?.kind))).map((x): [string, string] => [x.id, layerName(x)])], () => target().text('parent'), (v) => target().setText('parent', v)),
    style('Belongs to', 'shot', [['', 'The whole video'], ['1', 'The shot under it, and moves with its cuts']]),
    style('Cut out using the layer above', 'matte', [['', 'No'], ['alpha', 'By its shape'], ['alpha-invert', 'By what is around it'], ['luma', 'By its brightness'], ['luma-invert', 'By its darkness']]),
  )
  if (item?.hasAudio) sound()
  color()
  cutout(t)
  fades()
}
function widthRow(get: () => number, set: (v: number) => void) {
  const l = el('div', '', 'prop'),
    slide = el('input'),
    number = el('input')
  Object.assign(slide, { type: 'range', min: 1, max: 200, step: 0.5 })
  slide.setAttribute('aria-label', 'Width')
  Object.assign(number, { type: 'number', min: 1, max: 400, step: 'any' })
  number.setAttribute('aria-label', 'Width value')
  slide.oninput = () => set(slide.valueAsNumber)
  number.onchange = () => number.value && set(Math.max(1, Math.min(400, number.valueAsNumber)))
  l.append(el('span', 'Width'), slide, number, el('i'))
  syncs.push(() => {
    if (!busy(slide)) slide.value = String(get())
    if (!busy(number)) number.value = String(Math.round(get() * 100) / 100)
  })
  return l
}
export function fonts(): [string, string][] {
  const list: [string, string][] = [['sans-serif', 'Sans'], ['system-ui', 'System'], ['serif', 'Serif'], ['monospace', 'Mono']]
  for (const [id, item] of layers.library) if (item.face) list.push(['mc-' + id, item.file.name.replace(/\.[^.]+$/, '')])
  return list
}
const WEIGHTS: [string, string][] = [['300', 'Light'], ['400', 'Regular'], ['500', 'Medium'], ['600', 'Semibold'], ['700', 'Bold'], ['800', 'Extra bold'], ['900', 'Black']]
const lettering = () =>
  section(
    'Text details', [...group('type'), 'outlineColor', 'boxColor'],
    ...['spacing', 'leading', 'outlineW', 'shadow', 'textGlow', 'boxPad', 'boxRadius', 'boxOpacity'].map((n) => prop(n)),
    colored('Outline color', 'outlineColor', '#000000'), colored('Box color', 'boxColor', '#000000'),
  )
/** A text that is a layer keeps everything in its look. */
function wordsPanel() {
  const area = el('textarea')
  area.setAttribute('aria-label', 'Text')
  area.maxLength = 10000
  area.rows = 3
  area.oninput = () => area.value.trim() && target().change((look) => void ((look.s ??= {}).words = area.value), 'words')
  syncs.push(() => {
    if (!busy(area)) area.value = target().text('words', 'Text')
  })
  const now = target().text('face'), list = [...fonts(), ...offered()]
  section(
    'Text', [...group('words'), 'words', 'face', 'align', 'fill', 'fill2', 'weight', 'italic', 'upper', 'outlined', 'boxed'],
    area,
    pickOne('Font', [...(now && !list.some(([id]) => id === now) ? [[now, now] as [string, string]] : []), ...list], () => target().text('face') || 'sans-serif', (v) => void family(v).then((f) => target().setText('face', f))),
    prop('size', 'Size', [8, 300]), prop('wide', 'Line width', [0, 100]),
    colored('Color', 'fill', '#ffffff'), colored('Second color', 'fill2', '', 'None'),
    style('Align', 'align', [['left', 'Left'], ['center', 'Center'], ['right', 'Right']], 'center'),
    style('Weight', 'weight', WEIGHTS, '600'),
    line(flag('Italic', 'italic'), flag('Capitals', 'upper')), line(flag('Outline', 'outlined'), flag('Box', 'boxed')),
  )
  lettering()
}
function cuePanel(t: CueTarget) {
  const cue = () => (target() instanceof CueTarget ? (target() as CueTarget).cue : t.cue)
  const patch = (f: Partial<CueTarget['cue']>, tag = '') => (target() as CueTarget).patch(f, tag)
  const area = el('textarea')
  area.setAttribute('aria-label', 'Text')
  area.maxLength = 10000
  area.rows = 3
  area.oninput = () => {
    if (area.value.trim()) patch({ text: area.value }, 'text')
  }
  syncs.push(() => {
    if (!busy(area)) area.value = cue().text
  })
  const size = el('input')
  Object.assign(size, { type: 'range', min: 8, max: 200, step: 1 })
  size.setAttribute('aria-label', 'Text size')
  size.oninput = () => patch({ fontSize: size.valueAsNumber }, 'size')
  syncs.push(() => (size.value = String(cue().fontSize)))
  const sizeRow = el('div', '', 'prop')
  sizeRow.append(el('span', 'Size'), size, box('', 'Text size value', () => cue().fontSize, (v) => patch({ fontSize: Math.max(1, Math.min(512, Math.round(v))) }), 1, 0))
  const wide = el('input')
  Object.assign(wide, { type: 'range', min: 10, max: 100, step: 1 })
  wide.setAttribute('aria-label', 'Line width')
  wide.oninput = () => patch({ maxWidth: wide.valueAsNumber }, 'wide')
  syncs.push(() => (wide.value = String(cue().maxWidth)))
  const wideRow = el('div', '', 'prop')
  wideRow.append(el('span', 'Line width'), wide)
  section(
    'Text', [],
    area,
    pickOne('Font', [...fonts(), ...offered()], () => cue().fontFamily, (v) => void family(v).then((f) => patch({ fontFamily: f }))),
    sizeRow, wideRow,
    tint('Color', () => cue().color, (v) => patch({ color: v }, 'color')),
    pickOne('Align', [['left', 'Left'], ['center', 'Center'], ['right', 'Right']], () => cue().alignment, (v) => patch({ alignment: v as 'left' })),
    style('Weight', 'weight', WEIGHTS, '600'),
    line(flag('Italic', 'italic'), flag('Capitals', 'upper')),
    line(tick('Outline', () => cue().outline, (v) => patch({ outline: v })), tick('Box', () => cue().background, (v) => patch({ background: v }))),
    style('Place', 'shot', [['', 'In front of everything'], ['1', 'Behind the cut-out subject, moves with the shot'], ['front', 'In front of the subject, moves with the shot']]),
    press('Use this style for every caption', () => emit('cmd', 'style-all')),
  )
  section(
    'Time', [],
    line(
      box('Start', 'Start seconds', () => cue().startMs / 1000, (v) => patch({ startMs: Math.max(0, Math.min(cue().endMs - 50, Math.round(v * 1000))) })),
      box('End', 'End seconds', () => cue().endMs / 1000, (v) => patch({ endMs: Math.max(cue().startMs + 50, Math.round(v * 1000)) })),
    ),
  )
  animPanel()
  root!.append(easing(), beat())
  transform()
  space3d(t)
  lettering()
  stackPanel()
}
function masterPanel() {
  section(
    'Whole video', [],
    el('p', sequence().total ? 'Nothing is selected, so these settings change the finished picture. Click a clip, a layer or text to edit it.' : 'Import something, then select it to see its settings here.'),
    pickOne('Sound picture', visualNames('Off'), () => layers.visual, (v) => {
      layers.visual = v as Layers['visual']
      emit('edit')
    }),
    prop('motionBlur'),
    tick('Sweep words in captions', () => layers.karaoke, (v) => {
      layers.karaoke = v
      emit('edit')
    }),
  )
  color(true)
}
const steps = (list: Step[]): unknown[] => list.map((s) => (s.is === 'group' ? [s.name, steps(s.list)] : s.is + (s.name ?? '')))
/** Things that change which controls exist. Values alone never rebuild the panel. */
function signature(t: Target) {
  const extra =
    t instanceof LayerTarget ? [t.layer.gen, layers.tracks.length, t.layer.sync, hasPoses(t.look), !!t.look?.s?.sfx, t.layer.name] : t instanceof ClipTarget ? [t.clip.kind] : t instanceof CueTarget ? [layers.library.size] : t instanceof ChannelTarget ? Object.entries(layers.mixer ?? {}).map(([id, c]) => [id, c.name, id[0] === 'B']) : [sequence().total > 0]
  return JSON.stringify([t.kind, t.id, t.text('dollBody'), t instanceof LayerTarget && t.layer.gen === 'nest' ? insideShape(t.layer) : 0, t instanceof ClipTarget || t instanceof LayerTarget ? !!t.text('cut') : 0, t instanceof ClipTarget ? t.text('trans') : 0, extra, luts.size, shape3d(t), t.text('fx'), animShape(t.look), t.look?.m?.map((o) => [o.name, o.lines.length]), t.look?.d && steps(t.look.d.list)])
}
/** Show how far each slider is along its track. */
function fill() {
  for (const r of root?.querySelectorAll<HTMLInputElement>('.prop input[type=range]') ?? [])
    r.style.setProperty('--at', ((r.valueAsNumber - Number(r.min)) / (Number(r.max) - Number(r.min))) * 100 + '%')
}
let frame = 0
export function refresh() {
  if (frame) return
  frame = requestAnimationFrame(() => {
    frame = 0
    for (const sync of syncs) sync()
    fill()
  })
}
export function inspector() {
  const now = document.querySelector<HTMLElement>('#inspector')
  if (!now) return
  const t = target(),
    key = signature(t)
  if (now === root && key === shown) return refresh()
  const scroll = now === root ? now.scrollTop : 0
  root = now
  shown = key
  syncs = []
  root.replaceChildren()
  const title = el('header', '', 'inspector-title')
  const name =
    t instanceof ClipTarget ? 'Clip' : t instanceof CueTarget ? (t.cue.kind === 'title' ? 'Title' : 'Caption')
    : t instanceof ChannelTarget ? (t.id === 'M' ? 'Whole mix' : 'Channel ' + t.id)
    : t instanceof LayerTarget ? layerName(t.layer) : 'Project'
  title.append(el('h2', name))
  const lock = el('small', '')
  syncs.push(() => (lock.textContent = target().locked ? 'Locked' : ''))
  title.append(lock)
  if (!(t instanceof ChannelTarget)) {
    const star = press('☆', () => emit('cmd', 'save-preset'), 'Save the look, animation or sound of this item as a preset')
    star.setAttribute('aria-label', 'Save as preset')
    star.className = 'icon star'
    title.append(star)
  }
  root.append(title)
  if (t instanceof ClipTarget) clipPanel(t)
  else if (t instanceof LayerTarget) layerPanel(t)
  else if (t instanceof CueTarget) cuePanel(t)
  else if (t instanceof ChannelTarget) channelPanel(t)
  else masterPanel()
  for (const sync of syncs) sync()
  fill()
  root.scrollTop = scroll
}
