// One keyframeable property model shared by clips, layers and captions, and by
// preview and export. A look is sparse: anything absent uses the default here.
// Key times are source milliseconds, so trimming or splitting never shifts them.
import { VISUALS } from './visualize'

export type Ease = 'linear' | 'smooth' | 'in' | 'out' | 'hold' | 'overshoot' | 'bounce'
export interface Key {
  t: number
  v: number
  e?: Ease
}
export type Curve = [number, number][]
export interface Look {
  v?: Record<string, number>
  k?: Record<string, Key[]>
  s?: Record<string, string>
  c?: { m?: Curve; r?: Curve; g?: Curve; b?: Curve }
  p?: [number, number][]
}
export interface Prop {
  label: string
  group: string
  min: number
  max: number
  step: number
  def: number
  unit?: string
}
const prop = (
  group: string,
  label: string,
  def: number,
  min: number,
  max: number,
  step = 1,
  unit = '',
): Prop => ({ group, label, def, min, max, step, unit })
export const PROPS: Record<string, Prop> = {
  x: prop('transform', 'Position X', 50, -100, 200, 0.1, '%'),
  y: prop('transform', 'Position Y', 50, -100, 200, 0.1, '%'),
  scale: prop('transform', 'Scale', 100, 1, 1000, 0.5, '%'),
  rotation: prop('transform', 'Rotation', 0, -3600, 3600, 0.5, '°'),
  opacity: prop('transform', 'Opacity', 100, 0, 100, 1, '%'),
  backLight: prop('transform', 'Background brightness', 62, 0, 100, 1, '%'),
  cropL: prop('crop', 'Crop left', 0, 0, 95, 0.5, '%'),
  cropR: prop('crop', 'Crop right', 0, 0, 95, 0.5, '%'),
  cropT: prop('crop', 'Crop top', 0, 0, 95, 0.5, '%'),
  cropB: prop('crop', 'Crop bottom', 0, 0, 95, 0.5, '%'),
  exposure: prop('color', 'Exposure', 0, -4, 4, 0.05),
  brightness: prop('color', 'Brightness', 100, 0, 300, 1, '%'),
  contrast: prop('color', 'Contrast', 100, 0, 300, 1, '%'),
  saturation: prop('color', 'Saturation', 100, 0, 300, 1, '%'),
  temperature: prop('color', 'Temperature', 0, -100, 100),
  tint: prop('color', 'Tint', 0, -100, 100),
  hue: prop('color', 'Hue shift', 0, -180, 180, 1, '°'),
  highlights: prop('color', 'Highlights', 0, -100, 100),
  shadows: prop('color', 'Shadows', 0, -100, 100),
  liftR: prop('wheels', 'Lift red', 0, -100, 100),
  liftG: prop('wheels', 'Lift green', 0, -100, 100),
  liftB: prop('wheels', 'Lift blue', 0, -100, 100),
  gammaR: prop('wheels', 'Gamma red', 0, -100, 100),
  gammaG: prop('wheels', 'Gamma green', 0, -100, 100),
  gammaB: prop('wheels', 'Gamma blue', 0, -100, 100),
  gainR: prop('wheels', 'Gain red', 0, -100, 100),
  gainG: prop('wheels', 'Gain green', 0, -100, 100),
  gainB: prop('wheels', 'Gain blue', 0, -100, 100),
  lutMix: prop('color', 'LUT strength', 100, 0, 100, 1, '%'),
  blur: prop('effects', 'Blur', 0, 0, 100, 0.5),
  sharpen: prop('effects', 'Sharpen', 0, 0, 100),
  glow: prop('effects', 'Glow', 0, 0, 100),
  vignette: prop('effects', 'Vignette', 0, 0, 100),
  grain: prop('effects', 'Film grain', 0, 0, 100),
  pixelate: prop('effects', 'Pixelate', 0, 0, 100),
  glitch: prop('effects', 'Glitch', 0, 0, 100),
  wave: prop('effects', 'Wave distortion', 0, 0, 100),
  split: prop('effects', 'Color split (3D glasses)', 0, 0, 100),
  splitX: prop('effects', 'Color split sideways', 0, -100, 100),
  splitY: prop('effects', 'Color split up and down', 0, -100, 100),
  keyTol: prop('key', 'Tolerance', 30, 0, 100),
  keySoft: prop('key', 'Softness', 12, 0, 100),
  keySpill: prop('key', 'Spill removal', 50, 0, 100),
  lightX: prop('light', 'Light X', 50, -50, 150, 0.5, '%'),
  lightY: prop('light', 'Light Y', 50, -50, 150, 0.5, '%'),
  lightSize: prop('light', 'Light size', 45, 1, 200, 1, '%'),
  lightPower: prop('light', 'Light intensity', 0, 0, 300, 1, '%'),
  lightAmbient: prop('light', 'Ambient light', 100, 0, 200, 1, '%'),
  maskX: prop('mask', 'Mask X', 50, -50, 150, 0.1, '%'),
  maskY: prop('mask', 'Mask Y', 50, -50, 150, 0.1, '%'),
  maskW: prop('mask', 'Mask width', 60, 0.5, 300, 0.5, '%'),
  maskH: prop('mask', 'Mask height', 60, 0.5, 300, 0.5, '%'),
  maskRot: prop('mask', 'Mask rotation', 0, -3600, 3600, 0.5, '°'),
  maskFeather: prop('mask', 'Feather', 0, 0, 100, 0.5, '%'),
  cutEdge: prop('cut', 'Tighten or widen', 0, -100, 100),
  cutSoft: prop('cut', 'Soften the edge', 0, 0, 100),
  cutFrom: prop('cut', 'Mask start', 0, 0, 86400000, 1, 'ms'),
  ratio: prop('shape', 'Height ratio', 100, 0.1, 1000, 0.5, '%'),
  strokeW: prop('shape', 'Stroke width', 0, 0, 100, 0.5),
  radius: prop('shape', 'Corner radius', 0, 0, 100, 1, '%'),
  sides: prop('shape', 'Points', 5, 3, 32, 1),
  inner: prop('shape', 'Inner radius', 45, 1, 100, 1, '%'),
  angle: prop('shape', 'Gradient angle', 90, -360, 360, 1, '°'),
  draw: prop('shape', 'Draw progress', 100, 0, 100, 1, '%'),
  volume: prop('audio', 'Volume', 100, 0, 400, 1, '%'),
  pan: prop('audio', 'Pan', 0, -100, 100),
  fadeIn: prop('fade', 'Fade in', 0, 0, 60000, 50, 'ms'),
  fadeOut: prop('fade', 'Fade out', 0, 0, 60000, 50, 'ms'),
  lowCut: prop('eq', 'Low cut', 0, 0, 2000, 10, 'Hz'),
  bass: prop('eq', 'Bass', 0, -24, 24, 0.5, 'dB'),
  mid: prop('eq', 'Mid', 0, -24, 24, 0.5, 'dB'),
  treble: prop('eq', 'Treble', 0, -24, 24, 0.5, 'dB'),
  compress: prop('eq', 'Compressor', 0, 0, 100),
  gate: prop('eq', 'Noise gate', 0, 0, 100),
  echo: prop('eq', 'Echo', 0, 0, 100),
  highCut: prop('eq', 'High cut', 20000, 200, 20000, 50, 'Hz'),
  reverb: prop('eq', 'Room (reverb)', 0, 0, 100),
  warm: prop('eq', 'Tape warmth', 0, 0, 100),
  wobble: prop('eq', 'Tape wobble', 0, 0, 100),
  crackle: prop('eq', 'Vinyl crackle', 0, 0, 100),
  transMs: prop('transition', 'Transition length', 600, 100, 5000, 50, 'ms'),
  spacing: prop('type', 'Letter spacing', 0, -20, 100, 0.5),
  leading: prop('type', 'Line height', 124, 60, 300, 1, '%'),
  outlineW: prop('type', 'Outline width', 14, 0, 60, 1),
  shadow: prop('type', 'Shadow', 0, 0, 100),
  textGlow: prop('type', 'Glow', 0, 0, 100),
  boxPad: prop('type', 'Box padding', 15, 0, 100),
  boxRadius: prop('type', 'Box radius', 0, 0, 100),
  boxOpacity: prop('type', 'Box opacity', 73, 0, 100, 1, '%'),
  animIn: prop('anim', 'Animate in', 400, 0, 5000, 50, 'ms'),
  animOut: prop('anim', 'Animate out', 400, 0, 5000, 50, 'ms'),
  reveal: prop('anim', 'Words shown', 100, 0, 100, 1, '%'),
}
const color = (v: string) => /^#[a-f0-9]{6}$/i.test(v)
const oneOf =
  (...names: string[]) =>
  (v: string) =>
    names.includes(v)
export const BLENDS = [
  'normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn',
  'hard-light', 'soft-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity', 'lighter',
]
export const TRANSITIONS: [string, string][] = [
  ['', 'None (cut)'],
  ['dissolve', 'Cross dissolve'],
  ['black', 'Dip to black'],
  ['white', 'Dip to white'],
  ['wipe-left', 'Wipe left'],
  ['wipe-right', 'Wipe right'],
  ['wipe-up', 'Wipe up'],
  ['wipe-down', 'Wipe down'],
  ['push-left', 'Push left'],
  ['push-right', 'Push right'],
  ['push-up', 'Push up'],
  ['push-down', 'Push down'],
  ['slide-left', 'Slide over left'],
  ['slide-right', 'Slide over right'],
  ['iris', 'Circle open'],
  ['clock', 'Clock wipe'],
  ['blinds', 'Blinds'],
  ['zoom', 'Zoom through'],
  ['spin', 'Spin'],
  ['blur', 'Blur dissolve'],
]
export const ANIMS: [string, string][] = [
  ['', 'None'],
  ['fade', 'Fade'],
  ['pop', 'Pop'],
  ['rise', 'Rise'],
  ['drop', 'Drop'],
  ['slide-left', 'Slide from right'],
  ['slide-right', 'Slide from left'],
  ['zoom', 'Zoom'],
  ['type', 'Typewriter'],
  ['words', 'Word by word'],
  ['wave', 'Wave (continuous)'],
  ['blur', 'Soft focus'],
]
export const MASKS = ['', 'rect', 'ellipse', 'star', 'heart', 'path']
const STRINGS: Record<string, (v: string) => boolean> = {
  /** Color on the timeline. */
  label: oneOf('', 'iris', 'violet', 'lavender', 'rose', 'mango', 'yellow', 'caribbean', 'forest', 'cerulean', 'gray'),
  blend: oneOf(...BLENDS),
  fit: oneOf('contain', 'cover', 'blur', 'stretch'),
  flipX: oneOf('', '1'),
  flipY: oneOf('', '1'),
  keyColor: (v) => v === '' || color(v),
  lightColor: color,
  mask: oneOf(...MASKS),
  maskInvert: oneOf('', '1'),
  maskSmooth: oneOf('', '1'),
  smooth: oneOf('', '1'),
  closed: oneOf('', '1'),
  fill: (v) => v === '' || color(v),
  fill2: (v) => v === '' || color(v),
  strokeColor: color,
  lut: (v) => /^[-a-z0-9]{0,80}$/i.test(v),
  parent: (v) => /^[-a-z0-9]{0,80}$/i.test(v),
  matte: oneOf('', 'alpha', 'luma', 'luma-invert'),
  pitch: oneOf('keep', 'shift'),
  /** Red against green and blue, as in paper 3D glasses. Otherwise red and blue move apart. */
  splitWay: oneOf('', 'glasses'),
  /** Picture or video of its own whose white parts stay visible. */
  cut: (v) => /^[-a-z0-9]{0,80}$/i.test(v),
  cutInvert: oneOf('', '1'),
  sound: (v) => v !== 'off' && VISUALS.includes(v),
  trans: (v) => TRANSITIONS.some((t) => t[0] === v),
  outlineColor: color,
  boxColor: color,
  weight: oneOf('300', '400', '500', '600', '700', '800', '900'),
  italic: oneOf('', '1'),
  upper: oneOf('', '1'),
  anim: (v) => ANIMS.some((t) => t[0] === v),
}
export const EASES: [Ease, string][] = [
  ['linear', 'Linear'],
  ['smooth', 'Smooth'],
  ['in', 'Ease in'],
  ['out', 'Ease out'],
  ['hold', 'Hold'],
  ['overshoot', 'Overshoot'],
  ['bounce', 'Bounce'],
]
export function ease(u: number, kind: Ease = 'smooth') {
  switch (kind) {
    case 'linear':
      return u
    case 'in':
      return u * u * u
    case 'out':
      return 1 - (1 - u) ** 3
    case 'hold':
      return u >= 1 ? 1 : 0
    case 'overshoot':
      return 1 + 2.70158 * (u - 1) ** 3 + 1.70158 * (u - 1) ** 2
    case 'bounce': {
      const n = 7.5625, d = 2.75
      if (u < 1 / d) return n * u * u
      if (u < 2 / d) return n * (u -= 1.5 / d) * u + 0.75
      if (u < 2.5 / d) return n * (u -= 2.25 / d) * u + 0.9375
      return n * (u -= 2.625 / d) * u + 0.984375
    }
    default:
      return u * u * (3 - 2 * u)
  }
}
export function interpolate(keys: Key[], t: number) {
  if (t <= keys[0].t) return keys[0].v
  const last = keys[keys.length - 1]
  if (t >= last.t) return last.v
  let lo = 0,
    hi = keys.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (keys[mid].t <= t) lo = mid
    else hi = mid
  }
  const a = keys[lo],
    b = keys[hi]
  return a.v + (b.v - a.v) * ease((t - a.t) / Math.max(1, b.t - a.t), a.e)
}
export function value(look: Look | null | undefined, name: string, t: number, base?: number) {
  const keys = look?.k?.[name]
  return keys?.length ? interpolate(keys, t) : (look?.v?.[name] ?? base ?? PROPS[name].def)
}
export const text = (look: Look | null | undefined, name: string, base = '') => look?.s?.[name] ?? base
export const animated = (look: Look | null | undefined, name: string) => !!look?.k?.[name]?.length
export function clampProp(name: string, v: number) {
  const p = PROPS[name]
  return Math.max(p.min, Math.min(p.max, v))
}
/** Add or replace the key at a time. Keys closer than half a frame are the same key. */
export function putKey(look: Look, name: string, t: number, v: number, e?: Ease) {
  const keys = ((look.k ??= {})[name] ??= [])
  const time = Math.max(0, Math.round(t))
  const found = keys.find((k) => Math.abs(k.t - time) <= 8)
  if (found) {
    found.v = clampProp(name, v)
    if (e) found.e = e
  } else {
    keys.push({ t: time, v: clampProp(name, v), e: e ?? 'smooth' })
    keys.sort((a, b) => a.t - b.t)
  }
}
export function dropKey(look: Look, name: string, t: number) {
  const keys = look.k?.[name]
  if (!keys) return
  const left = keys.filter((k) => Math.abs(k.t - t) > 8)
  if (left.length) look.k![name] = left
  else {
    // Keep the visible value when the last key goes away.
    ;(look.v ??= {})[name] = keys[0].v
    delete look.k![name]
  }
}
export function tidy(look: Look): Look | undefined {
  const out: Look = {}
  const v = Object.entries(look.v ?? {}).filter(([n, x]) => PROPS[n] && x !== PROPS[n].def)
  if (v.length) out.v = Object.fromEntries(v)
  const k = Object.entries(look.k ?? {}).filter(([, keys]) => keys.length)
  if (k.length) out.k = Object.fromEntries(k)
  const s = Object.entries(look.s ?? {}).filter(([, x]) => x !== '')
  if (s.length) out.s = Object.fromEntries(s)
  const c = Object.entries(look.c ?? {}).filter(([, x]) => x?.length)
  if (c.length) out.c = Object.fromEntries(c)
  if (look.p?.length) out.p = look.p
  return Object.keys(out).length ? out : undefined
}
export function validateLook(look: unknown): asserts look is Look | undefined | null {
  if (look === undefined || look === null) return
  const fail = (): never => {
    throw Error('Invalid effect or animation settings.')
  }
  if (typeof look !== 'object' || Array.isArray(look)) fail()
  const l = look as Look
  for (const part of [l.v, l.k, l.s, l.c])
    if (part !== undefined && (typeof part !== 'object' || !part || Array.isArray(part))) fail()
  const good = (n: string, x: unknown) =>
    Object.hasOwn(PROPS, n) && typeof x === 'number' && Number.isFinite(x) && x >= PROPS[n].min && x <= PROPS[n].max
  for (const [n, x] of Object.entries(l.v ?? {})) if (!good(n, x)) fail()
  for (const [n, keys] of Object.entries(l.k ?? {})) {
    if (!Array.isArray(keys) || !keys.length || keys.length > 20000) fail()
    let before = -1
    for (const key of keys) {
      if (!key || !good(n, key.v) || !Number.isSafeInteger(key.t) || key.t <= before) fail()
      if (key.e !== undefined && !EASES.some((e) => e[0] === key.e)) fail()
      before = key.t
    }
  }
  for (const [n, x] of Object.entries(l.s ?? {}))
    if (!Object.hasOwn(STRINGS, n) || typeof x !== 'string' || !STRINGS[n](x)) fail()
  const point = (q: unknown, lo: number, hi: number) =>
    Array.isArray(q) && q.length === 2 && q.every((x) => Number.isFinite(x) && x >= lo && x <= hi)
  for (const [n, curve] of Object.entries(l.c ?? {}))
    if (!['m', 'r', 'g', 'b'].includes(n) || !Array.isArray(curve) || curve.length < 2 || curve.length > 16 || !curve.every((q) => point(q, 0, 1)))
      fail()
  if (l.p !== undefined && (!Array.isArray(l.p) || l.p.length > 512 || !l.p.every((q) => point(q, -200, 300)))) fail()
}
/** Monotone cubic interpolation, so a curve never overshoots its control points. */
export function curveTable(points: Curve | undefined): Uint8Array | undefined {
  if (!points || points.length < 2) return
  const p = points.slice().sort((a, b) => a[0] - b[0]).filter((q, i, a) => !i || q[0] - a[i - 1][0] > 1e-4)
  if (p.length < 2) return
  const n = p.length
  const d = p.slice(1).map((q, i) => (q[1] - p[i][1]) / (q[0] - p[i][0]))
  const m = p.map((_, i) => (i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2))
  for (let i = 0; i < n - 1; i++) {
    if (!d[i]) {
      m[i] = m[i + 1] = 0
      continue
    }
    const s = Math.hypot(m[i] / d[i], m[i + 1] / d[i])
    if (s > 3) {
      m[i] *= 3 / s
      m[i + 1] *= 3 / s
    }
  }
  const out = new Uint8Array(256)
  for (let i = 0, j = 0; i < 256; i++) {
    const x = i / 255
    while (j < n - 2 && x > p[j + 1][0]) j++
    let y: number
    if (x <= p[0][0]) y = p[0][1]
    else if (x >= p[n - 1][0]) y = p[n - 1][1]
    else {
      const h = p[j + 1][0] - p[j][0],
        u = (x - p[j][0]) / h
      y =
        p[j][1] * (1 + 2 * u) * (1 - u) ** 2 +
        h * m[j] * u * (1 - u) ** 2 +
        p[j + 1][1] * u * u * (3 - 2 * u) +
        h * m[j + 1] * u * u * (u - 1)
    }
    out[i] = Math.round(Math.max(0, Math.min(1, y)) * 255)
  }
  return out
}
/** Everything the pixel pass needs at one instant, or undefined when it is not needed. */
export interface Pixels {
  n: Record<string, number>
  keyColor?: [number, number, number]
  lightColor: [number, number, number]
  curves?: Uint8Array
  curveKey: string
  lut: string
  seed: number
  glasses?: boolean
  /** Its bright parts stay, the rest becomes see-through. */
  cut?: TexImageSource
  cutInvert?: boolean
}
const PIXEL = [
  'exposure', 'brightness', 'contrast', 'saturation', 'temperature', 'tint', 'hue', 'highlights', 'shadows',
  'liftR', 'liftG', 'liftB', 'gammaR', 'gammaG', 'gammaB', 'gainR', 'gainG', 'gainB',
  'blur', 'sharpen', 'glow', 'vignette', 'grain', 'pixelate', 'glitch', 'wave', 'split', 'splitX', 'splitY', 'lightPower', 'lightAmbient',
]
const EXTRA = ['cutEdge', 'cutSoft', 'lutMix', 'keyTol', 'keySoft', 'keySpill', 'lightX', 'lightY', 'lightSize']
export function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}
const curveCache = new Map<string, Uint8Array>()
export function pixels(look: Look | null | undefined, t: number): Pixels | undefined {
  if (!look) return
  let needed = !!(look.s?.keyColor || look.s?.lut || look.s?.cut || look.c)
  const n: Record<string, number> = {}
  for (const name of PIXEL) {
    n[name] = value(look, name, t)
    if (n[name] !== PROPS[name].def) needed = true
  }
  if (!needed) return
  for (const name of EXTRA) n[name] = value(look, name, t)
  let curves: Uint8Array | undefined,
    curveKey = ''
  if (look.c) {
    curveKey = JSON.stringify(look.c)
    curves = curveCache.get(curveKey)
    if (!curves) {
      curves = new Uint8Array(256 * 4)
      const tables = [look.c.r, look.c.g, look.c.b, look.c.m].map(curveTable)
      for (let i = 0; i < 256; i++) for (let j = 0; j < 4; j++) curves[i * 4 + j] = tables[j]?.[i] ?? i
      if (curveCache.size > 64) curveCache.clear()
      curveCache.set(curveKey, curves)
    }
  }
  return {
    n,
    curves,
    curveKey,
    keyColor: look.s?.keyColor ? rgb(look.s.keyColor) : undefined,
    lightColor: rgb(text(look, 'lightColor', '#ffffff')),
    lut: look.s?.lut ?? '',
    seed: Math.floor(t / 41.7),
    glasses: look.s?.splitWay === 'glasses',
    cutInvert: !!look.s?.cutInvert,
  }
}
