// Letter animators: a change, such as "lower and see-through", and pickers that say how strongly every letter
// gets it at each moment. A picker is a part of the text that moves along, chance, or a formula.
import { COMMON, formula, num, type Formula } from './nle/formula'
import { drift, list, TOOLS } from './nle/tools'
import { along, goodHandles, interpolate, type Key } from './look'

export type Value = number | Key[]
export type Tone = string | { t: number; c: string; e?: Key['e'] }[]
export type By = 'sign' | 'mark' | 'word' | 'line'
interface Common<V> {
  /** What it counts: letters with the spaces between them, letters alone, words or lines. Letters alone when missing. */
  by?: By
  /** How it works with the pickers before it. */
  how?: 'add' | 'subtract' | 'intersect' | 'min' | 'max' | 'differ'
  off?: true
  /** Strength in percent, also below zero. */
  much?: V
}
export type Picker<V = Value> = Common<V> &
  (
    | { is: 'range'; from?: V; to?: V; shift?: V; /** Counted in pieces instead of percent. */ count?: true; shape?: 'square' | 'up' | 'down' | 'triangle' | 'round' | 'smooth'; soft?: V; high?: V; low?: V; /** A number for a mixed order. */ mixed?: V }
    | { is: 'chance'; most?: V; least?: V; speed?: V; alike?: V; seed?: number; /** All changes of a letter move together. */ one?: true }
    | { is: 'formula'; code: string }
  )
/** Distances and sizes are percent of the letter height, turns degrees. */
export interface Animator<V = Value, C = Tone> {
  name?: string
  off?: true
  pick: Picker<V>[]
  /** What turns and grows together. Every letter for itself when missing. */
  around?: 'word' | 'line' | 'all'
  x?: V; y?: V; ax?: V; ay?: V; sx?: V; sy?: V; turn?: V; tilt?: V; spin?: V; skew?: V; axis?: V; alpha?: V; blur?: V; spacing?: V; leading?: V
  color?: C; line?: C; outline?: V; hue?: V; sat?: V; light?: V
  /** Steps along the alphabet. */
  step?: V
  /** Every letter goes through the keys of this animator so many milliseconds after the one before it. */
  late?: number
  lateBy?: By
  /** Who begins. From the first to the last when missing. */
  order?: 'back' | 'middle' | 'edges' | 'mixed'
}
type Field = [name: string, label: string, low: number, high: number, usual: number]
/** What an animator can change. */
export const CHANGES: Field[] = [
  ['x', 'Sideways %', -1e4, 1e4, 0], ['y', 'Down %', -1e4, 1e4, 0], ['sx', 'Width %', -1000, 1000, 100], ['sy', 'Height %', -1000, 1000, 100], ['turn', 'Turn °', -36000, 36000, 0], ['tilt', 'Tip forward °', -36000, 36000, 0], ['spin', 'Swing round °', -36000, 36000, 0],
  ['skew', 'Slant °', -85, 85, 0], ['axis', 'Direction of the slant °', -360, 360, 0], ['alpha', 'Opacity %', 0, 100, 100], ['blur', 'Blur %', 0, 1000, 0], ['spacing', 'Letter distance %', -500, 1000, 0], ['leading', 'Line distance %', -500, 1000, 0],
  ['outline', 'Outline %', -100, 100, 0], ['hue', 'Hue °', -3600, 3600, 0], ['sat', 'Saturation', -100, 100, 0], ['light', 'Brightness', -100, 100, 0], ['step', 'Other letters', -1000, 1000, 0], ['ax', 'Turning point sideways %', -1e4, 1e4, 0], ['ay', 'Turning point down %', -1e4, 1e4, 0],
]
export const PICKS: Record<Picker['is'], { name: string; about: string; fields: Field[] }> = {
  range: { name: 'Part of the text', about: 'Move From, To or Shift with keys, and the change runs through the text.', fields: [['from', 'From', -1e5, 1e5, 0], ['to', 'To', -1e5, 1e5, 100], ['shift', 'Shift', -1e5, 1e5, 0], ['soft', 'Soft edge %', 0, 100, 100], ['high', 'Ease high', -100, 100, 0], ['low', 'Ease low', -100, 100, 0], ['mixed', 'Mixed order', 0, 1e5, 0], ['much', 'Strength %', -100, 100, 100]] },
  chance: { name: 'Chance', about: 'Every letter goes its own way.', fields: [['most', 'Most %', -100, 100, 100], ['least', 'Least %', -100, 100, -100], ['speed', 'Per second', 0, 60, 2], ['alike', 'Neighbors alike %', 0, 100, 50], ['much', 'Strength %', -100, 100, 100]] },
  formula: { name: 'Formula', about: 'A calculation for every letter, such as Math.sin(time * 4 - textIndex) * 100.', fields: [['much', 'Strength %', -100, 100, 100]] },
}
export const SHAPES: [string, string][] = [['square', 'All the same'], ['up', 'Rising'], ['down', 'Falling'], ['triangle', 'Triangle'], ['round', 'Round'], ['smooth', 'Wave']]
export const HOWS: [string, string][] = [['add', 'Add'], ['subtract', 'Take away'], ['intersect', 'Multiply'], ['min', 'The smaller one'], ['max', 'The larger one'], ['differ', 'Difference']]
export const ORDERS: [string, string][] = [['', 'First to last'], ['back', 'Last to first'], ['middle', 'From the middle'], ['edges', 'From both ends'], ['mixed', 'Mixed']]
export const BYS: [string, string][] = [['mark', 'Letters'], ['sign', 'Letters and spaces'], ['word', 'Words'], ['line', 'Lines']]

/** Where a piece of text stands: counted from zero in each way. */
export type Spot = Record<By, number>
/** One piece as it is drawn at a moment. Distances are letter heights, sizes 1 as usual. */
export interface Bit {
  x: number; y: number; ax: number; ay: number; w: number; h: number; turn: number; skew: number; axis: number; alpha: number; blur: number; spacing: number; leading: number; outline: number; step: number; hue: number; sat: number; light: number
  color: [string, number][]
  line: [string, number][]
}
const now = (v: Value | undefined, t: number, def: number) => (v === undefined ? def : typeof v === 'number' ? v : interpolate(v, t))
const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v))
/** The same number for the same input. */
const dice = (i: number, n: number) => {
  const v = Math.sin(i * 127.1 + n * 311.7 + 1.3) * 43758.5453
  return v - Math.floor(v)
}
const orders = new Map<string, number[]>()
function mixed(n: number, seed: number): number[] {
  const key = n + '|' + seed
  let out = orders.get(key)
  if (!out) {
    out = Array.from({ length: n }, (_, i) => i)
    for (let i = n - 1; i > 0; i--) {
      const j = Math.floor(dice(i, seed) * (i + 1));
      [out[i], out[j]] = [out[j], out[i]]
    }
    if (orders.size > 200) orders.clear()
    orders.set(key, out)
  }
  return out
}
/** How much of a part from `a` to `b` lies on piece `i`, by its shape. */
export function inside(shape: string, i: number, a: number, b: number, soft = 1, high = 0, low = 0): number {
  if (a > b) [a, b] = [b, a]
  const mid = i + 0.5, long = b - a
  if (shape === 'square') {
    const v = clamp(Math.min(i + 1, b) - Math.max(i, a))
    // A hard edge gives a piece all of it or nothing.
    return soft >= 1 ? v : soft <= 0 ? Number(v >= 0.5) : clamp((v - (0.5 - soft / 2)) / soft)
  }
  const u = long > 1e-6 ? (mid - a) / long : mid < a ? -1 : 2
  let v = 0
  if (shape === 'up') v = clamp(u)
  else if (shape === 'down') v = clamp(1 - u)
  else if (u > 0 && u < 1) v = shape === 'triangle' ? 1 - Math.abs(2 * u - 1) : shape === 'round' ? Math.sqrt(1 - (2 * u - 1) ** 2) : (1 - Math.cos(2 * Math.PI * u)) / 2
  if (v <= 0 || v >= 1 || (!high && !low)) return v
  // Ease makes the way flat at its low and high end, or steep there below zero.
  const [x1, y1] = low >= 0 ? [low / 100, 0] : [0, -low / 100], [x2, y2] = high >= 0 ? [1 - high / 100, 1] : [1, 1 + high / 100]
  const s = along(x1, x2, v), w = 1 - s
  return 3 * w * w * s * y1 + 3 * w * s * s * y2 + s * s * s
}
const programs = new Map<string, Formula | string>()
/** A formula ready to use, or the sentence that says why it cannot be read. */
export function program(code: string): Formula | string {
  let out = programs.get(code)
  if (out === undefined) {
    try {
      out = formula(code)
    } catch (e) {
      out = String((e as Error).message)
    }
    if (programs.size > 200) programs.clear()
    programs.set(code, out)
  }
  return out
}
/** What a formula gives for one piece: percent, one or more numbers. Undefined when it cannot be worked out. */
export function told(code: string, t: number, i: number, n: number, before: number, span: number): number[] | undefined {
  const ready = program(code)
  if (typeof ready === 'string') return
  const time = t / 1000
  let count = 0, seed = 0, fixed = false
  const names = (name: string): unknown => {
    switch (name) {
      case 'time': return time
      case 'textIndex': return i + 1
      case 'textTotal': return n
      case 'selectorValue': case 'value': return before
      case 'inPoint': case 'startTime': return 0
      case 'outPoint': return span / 1000
      case 'seedRandom': return (s: unknown, f: unknown) => void ((seed = num(s)), (fixed = !!f), (count = 0))
      case 'random': return (...a: unknown[]) => {
        const u = dice(i * 31 + seed * 17 + count++, fixed ? 0 : Math.round(time * 30)), [lo, hi] = a.length > 1 ? [num(a[0]), num(a[1])] : [0, a.length ? num(a[0]) : 1]
        return lo + (hi - lo) * u
      }
      case 'wiggle': return (f: unknown, a: unknown) => before + drift(time * num(f), i, 5) * num(a)
      case 'framesToTime': return (k: unknown) => num(k) / 30
      case 'timeToFrames': return () => Math.round(time * 30)
    }
    return COMMON.has(name) ? COMMON.get(name) : TOOLS.get(name)
  }
  try {
    const v = list(ready(names, { left: 20000 }))
    return v.length && v.every(Number.isFinite) ? v : undefined
  } catch {
    return
  }
}

type Reader = (s: Spot, channel: number, before: number) => number
function reader(p: Picker, t: number, n: Spot, span: number): Reader {
  const by = p.by ?? 'mark', much = now(p.much, t, 100) / 100, N = Math.max(1, n[by])
  if (p.is === 'range') {
    const k = p.count ? 1 : N / 100, shift = now(p.shift, t, 0), a = (now(p.from, t, 0) + shift) * k, b = (now(p.to, t, 100) + shift) * k, soft = now(p.soft, t, 100) / 100, high = now(p.high, t, 0), low = now(p.low, t, 0), seed = Math.floor(now(p.mixed, t, 0)), order = seed ? mixed(N, seed) : undefined
    return (s) => inside(p.shape ?? 'square', order?.[s[by]] ?? s[by], a, b, soft, high, low) * much
  }
  if (p.is === 'chance') {
    const lo = now(p.least, t, -100) / 100, hi = now(p.most, t, 100) / 100, x = (t / 1000) * now(p.speed, t, 2), apart = 1 - now(p.alike, t, 50) / 100, seed = p.seed ?? 0
    return (s, channel) => {
      // Neighbors that are alike lie close together on the same soft line.
      const at = s[by] * apart, i = Math.floor(at), f = at - i, own = (k: number) => drift(x, k, p.one ? 0 : channel, seed)
      return (lo + ((own(i) * (1 - f) + own(i + 1) * f + 1) / 2) * (hi - lo)) * much
    }
  }
  const known = new Map<number, number[] | undefined>()
  return (s, channel, before) => {
    const key = s[by]
    if (!known.has(key)) known.set(key, told(p.code, t, key, N, before * 100, span))
    const v = known.get(key)
    return v ? ((v[Math.min(channel % 2, v.length - 1)] ?? 0) / 100) * much : before
  }
}
/** How strongly a piece gets the change, from -1 to 1. A formula may go beyond. */
function strength(a: Animator, t: number, n: Spot, span: number) {
  const picks = a.pick.filter((p) => !p.off).map((p) => ({ p, read: reader(p, t, n, span) }))
  return (s: Spot, channel: number) => {
    if (!picks.length) return 1
    const first = picks[0].p
    let v = first.is === 'formula' || ['subtract', 'intersect', 'min'].includes(first.how ?? (first.is === 'chance' ? 'intersect' : 'add')) ? 1 : 0
    for (const { p, read } of picks) {
      const x = read(s, channel, v)
      if (p.is === 'formula') {
        v = x
        continue
      }
      switch (p.how ?? (p.is === 'chance' ? 'intersect' : 'add')) {
        case 'subtract': v -= x; break
        case 'intersect': v *= x; break
        case 'min': v = Math.min(v, x); break
        case 'max': v = Math.max(v, x); break
        case 'differ': v = Math.abs(v - x); break
        default: v += x
      }
      v = clamp(v, -1, 1)
    }
    return v
  }
}
/** When a piece has its turn. */
export function turnOf(i: number, n: number, order?: string): number {
  if (order === 'back') return n - 1 - i
  if (order === 'mixed') return mixed(n, 1)[i] ?? i
  if (order === 'middle' || order === 'edges') {
    const far = Math.abs(i - (n - 1) / 2)
    return order === 'middle' ? far - ((n - 1) % 2) / 2 : (n - 1) / 2 - far
  }
  return i
}
export const inUse = (list: Animator[] | undefined) => list?.filter((a) => !a.off) ?? []
const toneAt = (c: Tone, t: number): string => {
  if (typeof c === 'string') return c
  let i = c.length - 1
  while (i > 0 && c[i].t > t) i--
  const a = c[i], b = c[i + 1]
  return !b || t <= a.t || a.e === 'hold' ? a.c : blend(a.c, b.c, (t - a.t) / (b.t - a.t))
}
/** Every piece at a moment. `span` is how long the text is there. */
export function animate(list: Animator[], spots: Spot[], count: Spot, t: number, span: number): Bit[] {
  const out = spots.map((): Bit => ({ x: 0, y: 0, ax: 0, ay: 0, w: 1, h: 1, turn: 0, skew: 0, axis: 0, alpha: 1, blur: 0, spacing: 0, leading: 0, outline: 0, step: 0, hue: 0, sat: 0, light: 0, color: [], line: [] }))
  for (const a of inUse(list)) {
    const paint = (t: number, i: number, last: number) => {
      const f = strength(a, t, count, span), v = (n: keyof Animator, def: number) => (a[n] === undefined ? undefined : now(a[n] as Value, t, def))
      const x = v('x', 0), y = v('y', 0), ax = v('ax', 0), ay = v('ay', 0), sx = v('sx', 100), sy = v('sy', 100), turn = v('turn', 0), tilt = v('tilt', 0), spin = v('spin', 0), skew = v('skew', 0), axis = v('axis', 0), alpha = v('alpha', 100), blur = v('blur', 0), spacing = v('spacing', 0), leading = v('leading', 0)
      const outline = v('outline', 0), step = v('step', 0), hue = v('hue', 0), sat = v('sat', 0), light = v('light', 0), color = a.color && toneAt(a.color, t), line = a.line && toneAt(a.line, t), lean = (deg: number, k: number) => Math.cos((deg * k * Math.PI) / 180)
      for (; i < last; i++) {
        const s = spots[i]
        const b = out[i]
        if (x) b.x += (x / 100) * f(s, 0)
        if (y) b.y += (y / 100) * f(s, 1)
        if (ax) b.ax += (ax / 100) * f(s, 2)
        if (ay) b.ay += (ay / 100) * f(s, 3)
        if (sx !== undefined) b.w *= 1 + (sx / 100 - 1) * f(s, 4)
        // Width and height that are the same stay the same.
        if (sy !== undefined) b.h *= 1 + (sy / 100 - 1) * f(s, sx === sy ? 4 : 5)
        if (turn) b.turn += turn * f(s, 6)
        if (tilt) b.h *= lean(tilt, f(s, 8))
        if (spin) b.w *= lean(spin, f(s, 10))
        if (skew) b.skew += skew * f(s, 12)
        if (axis) b.axis += axis * f(s, 14)
        if (alpha !== undefined) b.alpha *= clamp(1 + (alpha / 100 - 1) * f(s, 16))
        if (blur) b.blur += Math.max(0, (blur / 100) * f(s, 18))
        if (spacing) b.spacing += (spacing / 100) * f(s, 20)
        if (leading) b.leading += (leading / 100) * f(s, 22)
        if (outline) b.outline += (outline / 100) * f(s, 24)
        if (step) b.step += step * f(s, 26)
        if (hue) b.hue += hue * f(s, 28)
        if (sat) b.sat += sat * f(s, 30)
        if (light) b.light += light * f(s, 32)
        if (color) b.color.push([color, clamp(f(s, 34))])
        if (line) b.line.push([line, clamp(f(s, 36))])
      }
    }
    // Letters that follow one another each have a time of their own.
    if (a.late) spots.forEach((s, i) => paint(t - turnOf(s[a.lateBy ?? 'mark'], count[a.lateBy ?? 'mark'], a.order) * a.late!, i, i + 1))
    else paint(t, 0, spots.length)
  }
  return out
}
const parts = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const hexOf = (v: number[]) => '#' + v.map((x) => Math.round(clamp(x, 0, 255)).toString(16).padStart(2, '0')).join('')
function blend(a: string, b: string, u: number) {
  const p = parts(a), q = parts(b)
  return hexOf(p.map((x, i) => x + (q[i] - x) * u))
}
/** The color of a piece, or undefined when it keeps its own. */
export function tinted(base: string, mixes: Bit['color'], hue = 0, sat = 0, light = 0): string | undefined {
  const own = mixes.filter((m) => m[1] > 0)
  if (!own.length && !hue && !sat && !light) return
  let c = /^#[0-9a-f]{6}$/i.test(base) ? base : '#ffffff'
  for (const [to, u] of own) c = blend(c, to, u)
  if (!hue && !sat && !light) return c
  const [r, g, b] = parts(c).map((x) => x / 255), hi = Math.max(r, g, b), d = hi - Math.min(r, g, b)
  const h = (((d ? (hi === r ? (g - b) / d : hi === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60 : 0) + hue) % 360 + 360) % 360, s = clamp((hi ? d / hi : 0) + sat / 100), v = clamp(hi + light / 100)
  const one = (n: number) => { const k = (n + h / 60) % 6; return (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255 }
  return hexOf([one(5), one(3), one(1)])
}
/** Another letter of the same alphabet. Signs without one stay. */
export function stepped(sign: string, by: number): string {
  const n = Math.round(by), c = sign.length === 1 ? sign.charCodeAt(0) : 0
  if (!n || !c) return sign
  for (const [first, many] of [[65, 26], [97, 26], [48, 10], [0x430, 32], [0x410, 32]]) if (c >= first && c < first + many) return String.fromCharCode(first + ((((c - first + n) % many) + many) % many))
  return sign
}
/** How far letters may leave their place, in letter heights. */
export function reach(list: Animator[] | undefined): number {
  const most = (v: Value | undefined, usual = 0) => (v === undefined ? 0 : typeof v === 'number' ? Math.abs(v - usual) : Math.max(...v.map((k) => Math.abs(k.v - usual)))) / 100
  return inUse(list).reduce((n, a) => n + Math.hypot(most(a.x), most(a.y)) + Math.max(most(a.sx, 100), most(a.sy, 100)) * (a.around ? 4 : 1) + most(a.blur) * 2 + most(a.spacing) * 6 + most(a.leading) * 3 + (a.turn !== undefined || a.skew !== undefined ? 1 : 0) + Math.hypot(most(a.ax), most(a.ay)), 0)
}

const EASY = [undefined, 'linear', 'smooth', 'in', 'out', 'hold', 'overshoot', 'bounce']
export function goodAnimators(all: unknown): all is Animator[] {
  const row = (v: unknown, one: (k: Record<string, unknown>) => boolean) => Array.isArray(v) && v.length > 0 && v.length <= 20000 && v.every((k, i) => k && typeof k === 'object' && Number.isSafeInteger(k.t) && k.t >= 0 && (!i || k.t > v[i - 1].t) && EASY.includes(k.e) && (k.h === undefined || goodHandles(k.h)) && one(k))
  const within = (v: unknown, lo: number, hi: number) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi, val = (v: unknown, lo: number, hi: number) => v === undefined || within(v, lo, hi) || row(v, (k) => within(k.v, lo, hi))
  const fields = (o: Record<string, unknown>, list: Field[]) => list.every(([n, , lo, hi]) => val(o[n], lo, hi)), hex = (v: unknown) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v), tone = (v: unknown) => v === undefined || hex(v) || row(v, (k) => hex(k.c)), yes = (v: unknown) => v === undefined || v === true
  return Array.isArray(all) && all.length <= 32 && all.every((a) =>
    !!a && typeof a === 'object' && fields(a, CHANGES) && tone(a.color) && tone(a.line) && yes(a.off) && (a.name === undefined || (typeof a.name === 'string' && a.name.length <= 200)) && [undefined, 'word', 'line', 'all'].includes(a.around) &&
    (a.late === undefined || within(a.late, -10000, 10000)) && (a.lateBy === undefined || BYS.some((b) => b[0] === a.lateBy)) && (a.order === undefined || (a.order !== '' && ORDERS.some((b) => b[0] === a.order))) &&
    Array.isArray(a.pick) && a.pick.length <= 16 && a.pick.every((p: Record<string, unknown>) =>
      !!p && typeof p === 'object' && typeof p.is === 'string' && Object.hasOwn(PICKS, p.is) && fields(p, PICKS[p.is as Picker['is']].fields) && ['off', 'count', 'one'].every((n) => yes(p[n])) && (p.by === undefined || BYS.some((b) => b[0] === p.by)) && (p.how === undefined || HOWS.some((b) => b[0] === p.how)) &&
      (p.shape === undefined || SHAPES.some((b) => b[0] === p.shape)) && (p.seed === undefined || within(p.seed, -1e9, 1e9)) && (p.is === 'formula' ? typeof p.code === 'string' && p.code.length <= 20000 : p.code === undefined)))
}
