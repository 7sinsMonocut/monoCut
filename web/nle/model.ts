// What a project of another editor says, in one form for all of them. Readers fill it, build.ts turns
// it into a monoCut project. Times are milliseconds. A value that moves is a `Curve` over the item's own
// source time, so it stays on its frame when the item is trimmed or moved.
import type { Step } from '../drawing'
import type { Ease, Key } from '../look'
import { along, bent, ease, type Handles } from '../look'
import type { RawAnimator } from './letters'

export class Curve {
  /** Where one piece of the movement ends and the next begins. After a time in `holds` the value stands still. */
  constructor(readonly times: number[], readonly at: (ms: number) => number, readonly holds: Set<number> = new Set()) {}
}
export type Num = number | Curve
export type Pair = { x: Num; y: Num }
/** A line through points, as programs keep curves over brightness or hue. */
export interface Points { points: [number, number][] }
/** A setting of an effect: a number, a place, a color or text, points, or bytes that belong to the effect. */
export type Param = Num | Pair | string | Points | Uint8Array
export const isPair = (p: Param | undefined): p is Pair => typeof p === 'object' && 'x' in p
export const isPoints = (p: Param | undefined): p is Points => typeof p === 'object' && 'points' in p
export const at = (n: Num, ms = 0) => (typeof n === 'number' ? n : n.at(ms))
/** The same movement with every value changed. */
export const map = (n: Num, f: (v: number) => number): Num => (typeof n === 'number' ? f(n) : new Curve(n.times, (ms) => f(n.at(ms)), n.holds))
/** Several movements as one. */
export function join(all: Num[], f: (...v: number[]) => number): Num {
  if (all.every((n) => typeof n === 'number')) return f(...(all as number[]))
  const moving = all.filter((n): n is Curve => n instanceof Curve)
  const times = [...new Set(moving.flatMap((c) => c.times))].sort((a, b) => a - b)
  // It stands still only where all of them do.
  const still = (c: Curve, t: number) => {
    let last = -Infinity
    for (const x of c.times) if (x <= t) last = x
    return last === -Infinity || last === c.times[c.times.length - 1] || c.holds.has(last)
  }
  return new Curve(times, (ms) => f(...all.map((n) => at(n, ms))), new Set(times.filter((t) => moving.every((c) => still(c, t)))))
}
/** The same movement on another clock. `out` gives the new time of an old one, `back` the old time of a new one. */
export function retime(n: Num, out: (ms: number) => number, back: (ms: number) => number): Num {
  if (typeof n === 'number') return n
  const times = n.times.map(out), last = times.length - 1
  if (times[last] >= times[0]) return new Curve(times, (ms) => n.at(back(ms)), new Set([...n.holds].map(out)))
  // It runs the other way: what stood still after a key now stands still before it.
  return new Curve([...times].reverse(), (ms) => n.at(back(ms)), new Set(n.times.flatMap((t, i) => (n.holds.has(t) && i < last ? [times[i + 1]] : []))))
}

/** A state at a moment. The way to the next one is straight, or there is none until then. */
export interface Moment<T> { t: number; v: T; hold?: boolean }
/** Steps of a drawing before they are on monoCut's clock: numbers that move, colors, lines and stops of gradients. */
export type Raw = Step<Num, string | Moment<string>[], Moment<number[]>[], Moment<number[]>[]>

type State = { t: number; hold?: boolean; v?: unknown; line?: Line }
const isState = (x: unknown): x is State => !!x && typeof x === 'object' && typeof (x as State).t === 'number' && ('line' in x || 'v' in x)
const between = (a: number, b: number, u: number) => a + (b - a) * u
/** What lies between two states: lines, colors and rows of numbers. */
function blended(a: State, b: State, u: number): State {
  if (Array.isArray(a.v) && Array.isArray(b.v) && a.v.length === b.v.length) return { ...a, v: a.v.map((x, i) => between(x, (b.v as number[])[i], u)) }
  if (typeof a.v === 'string' && typeof b.v === 'string') {
    const one = (s: string, k: number) => parseInt(s.slice(1 + k * 2, 3 + k * 2), 16), [x, y] = [a.v, b.v]
    return { ...a, v: '#' + [0, 1, 2].map((k) => Math.round(between(one(x, k), one(y, k), u)).toString(16).padStart(2, '0')).join('') }
  }
  if (a.line && b.line && a.line.points.length === b.line.points.length) {
    const pair = (p: [number, number], q: [number, number]): [number, number] => [between(p[0], q[0], u), between(p[1], q[1], u)]
    return { ...a, line: { closed: a.line.closed, points: a.line.points.map((p, i) => ({ x: between(p.x, b.line!.points[i].x, u), y: between(p.y, b.line!.points[i].y, u), in: pair(p.in, b.line!.points[i].in), out: pair(p.out, b.line!.points[i].out) })) } }
  }
  return a
}
function stateAt(list: State[], ms: number): State {
  let i = list.length - 1
  while (i > 0 && list[i].t > ms) i--
  const a = list[i], b = list[i + 1]
  return !b || a.hold || ms <= a.t ? a : blended(a, b, (ms - a.t) / (b.t - a.t))
}
/** Everything in it that moves, in another form: movements by `num`, rows of states by `row`. */
export function recast<T>(v: T, num: (n: Curve) => Num, row: (list: State[]) => State[]): T {
  if (v instanceof Curve) return num(v) as T
  if (!v || typeof v !== 'object' || v instanceof Uint8Array) return v
  if (Array.isArray(v)) return (v.length && v.every(isState) ? row(v) : v.map((x) => recast(x, num, row))) as T
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'remap' ? x : recast(x, num, row)])) as T
}
/** All of it on another clock. */
export const clocked = <T>(v: T, out: (ms: number) => number, back: (ms: number) => number): T =>
  recast(v, (n) => retime(n, out, back) as Curve, (list) => {
    const made = list.map((x) => ({ ...x, t: out(x.t) }))
    if (made[made.length - 1].t >= made[0].t) return made
    // Backwards, a state that stood still until the next one begins with that one.
    return made.reverse().map((x, i, all) => {
      const { hold, ...rest } = x, next = all[i + 1]
      return next?.hold ? { ...next, t: x.t, hold: true } : rest
    })
  })
/** All of it as it is at one moment. */
export const frozenAt = <T>(v: T, ms: number): T => recast(v, (n) => n.at(ms), (list) => [{ ...stateAt(list, ms), t: 0 }])
/** Rows of states on whole milliseconds from zero on. */
export function grid<T extends State>(list: T[]): T[] {
  const out: T[] = []
  if (list.length > 1 && list[0].t < 0) list = [{ ...(stateAt(list, 0) as T), t: 0 }, ...list.filter((x) => x.t > 0)]
  for (const x of list) {
    const t = Math.max(0, Math.round(x.t)), last = out[out.length - 1]
    if (last && t <= last.t) out[out.length - 1] = { ...x, t: last.t }
    else out.push({ ...x, t })
  }
  return out
}

/** Turns about x, y and z, in degrees, as nine numbers in rows. */
export function around(axis: number, deg: number) {
  const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r)
  return axis === 0 ? [1, 0, 0, 0, c, -s, 0, s, c] : axis === 1 ? [c, 0, s, 0, 1, 0, -s, 0, c] : [c, -s, 0, s, c, 0, 0, 0, 1]
}
export const times3 = (a: number[], b: number[]) => [0, 1, 2].flatMap((i) => [0, 1, 2].map((j) => a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j]))
/** A turn as three: to the front, around the height and in the plane, where the one around the height comes first. */
/** The turn that makes the way into the picture point along a direction, with the top staying up. */
export const facing = (x: number, y: number, z: number) => {
  const long = Math.hypot(x, y, z)
  return long < 1e-6 ? around(0, 0) : times3(around(1, (Math.atan2(x, z) * 180) / Math.PI), around(0, (-Math.asin(Math.max(-1, Math.min(1, y / long))) * 180) / Math.PI))
}
export const upright = (m: number[]) => [Math.asin(Math.max(-1, Math.min(1, -m[5]))), Math.atan2(m[2], m[8]), Math.atan2(m[3], m[4])].map((r) => (r * 180) / Math.PI)
/** Angles that follow from other movements. They go on past half a round instead of jumping back. */
export function turning(all: Num[], angles: (v: number[]) => number[]): Num[] {
  if (all.every((n) => typeof n === 'number')) return angles(all as number[])
  const times = [...new Set(all.flatMap((n) => (n instanceof Curve ? n.times : [])))].sort((a, b) => a - b), steps: { t: number; v: number[] }[] = []
  for (let i = 0; i < times.length; i++) {
    const next = times[i + 1], n = next === undefined ? 1 : 24
    for (let j = 0; j < n; j++) {
      const t = next === undefined ? times[i] : times[i] + ((next - times[i]) * j) / n, own = angles(all.map((a) => at(a, t))), last = steps[steps.length - 1]?.v ?? own
      steps.push({ t, v: own.map((v, k) => v + Math.round((last[k] - v) / 360) * 360) })
    }
  }
  return steps[0].v.map((_, k) => new Curve(times, (t) => {
    let lo = 0, hi = steps.length
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (steps[mid].t <= t) lo = mid
      else hi = mid
    }
    const a = steps[lo], b = steps[lo + 1]
    return !b || t <= a.t ? a.v[k] : a.v[k] + ((b.v[k] - a.v[k]) * (t - a.t)) / (b.t - a.t)
  }))
}

/** One key of a movement with handles, as the graph editors of other programs have them. */
export interface Knot {
  t: number
  v: number
  hold?: boolean
  /** Handles as steps in time and value. Missing ones make a straight line. */
  out?: [number, number]
  in?: [number, number]
}
const bezier = (a: number, b: number, c: number, d: number, u: number) => {
  const w = 1 - u
  return w * w * w * a + 3 * w * w * u * b + 3 * w * u * u * c + u * u * u * d
}
export function curve(knots: Knot[]): Num {
  knots = knots.filter((k) => Number.isFinite(k.t) && Number.isFinite(k.v)).sort((a, b) => a.t - b.t).filter((k, i, all) => i === all.length - 1 || all[i + 1].t - k.t > 1e-6)
  if (!knots.length) return 0
  if (knots.every((k) => k.v === knots[0].v && !k.out?.[1] && !k.in?.[1])) return knots[0].v
  const n = knots.length
  return new Curve(knots.map((k) => k.t), (ms) => {
    if (ms <= knots[0].t) return knots[0].v
    if (ms >= knots[n - 1].t) return knots[n - 1].v
    let lo = 0, hi = n - 1
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (knots[mid].t <= ms) lo = mid
      else hi = mid
    }
    const a = knots[lo], b = knots[hi], d = b.t - a.t, x = (ms - a.t) / d
    if (a.hold) return a.v
    if (!a.out && !b.in) return a.v + (b.v - a.v) * x
    const out = a.out ?? [d / 3, (b.v - a.v) / 3], into = b.in ?? [d / 3, (b.v - a.v) / 3]
    const u = along(Math.min(1, out[0] / d), Math.max(0, 1 - into[0] / d), x)
    return bezier(a.v, a.v + out[1], b.v - into[1], b.v, u)
  }, new Set(knots.filter((k) => k.hold).map((k) => k.t)))
}

const EASES: Ease[] = ['linear', 'smooth', 'in', 'out', 'overshoot']
const LONG = [0.03, 0.1, 0.2, 0.35, 0.5, 0.65, 0.8, 1]
/** One piece of a movement as a curve with two handles, or nothing when it is not one. */
function bend(c: Curve, a: number, b: number, near: number): Handles | undefined {
  const d = b - a, from = c.at(a), to = c.at(b), tiny = 1e-5, want = Array.from({ length: 15 }, (_, i) => c.at(a + (d * (i + 1)) / 16))
  // It leaves and arrives in the directions of the original. Only the length of the handles is searched.
  const first = (c.at(a + d * tiny) - from) / tiny, last = (to - c.at(b - d * tiny)) / tiny
  const made = (p: number, q: number): Handles => [p, first * p, 1 - q, -last * q]
  const off = (p: number, q: number, least: number) => {
    const h = made(p, q)
    let far = 0
    for (let i = 0; i < 15 && far < least; i++) far = Math.max(far, Math.abs(bent(from, to, h, (i + 1) / 16) - want[i]))
    return far
  }
  const starts: [number, number, number][] = []
  for (const u of LONG) for (const v of LONG) starts.push([off(u, v, Infinity), u, v])
  starts.sort((x, y) => x[0] - y[0])
  let [least, p, q] = starts[0]
  // The way down can be a narrow valley, so it is looked for from a few places.
  for (const at of starts.slice(0, 5)) {
    let [far, u, v] = at
    for (let step = 0.08; step > 1e-3 && least > near / 2; ) {
      let better = false
      for (let i = 0; i < 16; i++) {
        const x = Math.max(0.001, Math.min(1, u + step * Math.cos((i * Math.PI) / 8))), y = Math.max(0.001, Math.min(1, v + step * Math.sin((i * Math.PI) / 8))), now = off(x, y, far)
        if (now < far) ([far, u, v] = [now, x, y]), (better = true)
      }
      if (far < least) [least, p, q] = [far, u, v]
      if (!better) step /= 2
    }
  }
  return least <= near ? (made(p, q).map((x) => Math.round(x * 1e5) / 1e5) as Handles) : undefined
}
/** A movement as monoCut's keys: the fewest that stay within `near` of it. */
export function keysOf(c: Curve, near: number, step = 34): Key[] {
  const out: Key[] = []
  const put = (t: number, v: number, e: Ease, h?: Handles) => {
    const time = Math.max(0, Math.round(t)), last = out[out.length - 1]
    if (last && time <= last.t) (delete last.h, Object.assign(last, { v, e, ...(h && { h }) }))
    else out.push({ t: time, v, e, ...(h && { h }) })
  }
  const part = (a: number, b: number, deep: number) => {
    const from = c.at(a), to = c.at(b), size = Math.abs(to - from)
    let best: Ease = 'linear', least = Infinity
    for (const e of EASES) {
      let off = 0
      for (let i = 1; i < 16 && off < least; i++) off = Math.max(off, Math.abs(c.at(a + ((b - a) * i) / 16) - from - (to - from) * ease(i / 16, e)))
      if (off < least - 1e-9) (least = off), (best = e)
    }
    if (least <= Math.max(near, size * 0.004) || deep <= 0 || b - a < step) return put(a, from, best)
    const h = bend(c, a, b, Math.max(near, size * 0.004))
    if (h) return put(a, from, 'smooth', h)
    // Cut where it turns around, otherwise in the middle.
    let turn = (a + b) / 2, far = Math.max(from, to), low = Math.min(from, to)
    for (let i = 1; i < 16; i++) {
      const t = a + ((b - a) * i) / 16, v = c.at(t)
      if (v > far + near) (far = v), (turn = t)
      if (v < low - near) (low = v), (turn = t)
    }
    part(a, turn, deep - 1)
    part(turn, b, deep - 1)
  }
  let { times } = c
  // Before the first moment of the source there are no keys, so a movement that has already begun is cut there.
  if (times[0] < 0) {
    const under = times.filter((t) => t <= 0).pop()!, held = c.holds.has(under)
    times = [0, ...times.filter((t) => t > 0)]
    if (times.length === 1) return [{ t: 0, v: c.at(0), e: 'linear' }]
    if (held) c = new Curve(times, c.at, new Set([...c.holds, 0]))
  }
  for (let i = 0; i < times.length - 1; i++)
    if (c.holds.has(times[i])) put(times[i], c.at(times[i]), 'hold')
    else part(times[i], times[i + 1], 6)
  const last = times[times.length - 1]
  put(last, c.at(last), 'linear')
  return out
}

export interface Media {
  id: string
  name: string
  /** Where it lay on the other computer. Only its ending is compared with what the person picks. */
  path: string
  width?: number
  height?: number
  /** Length of its source if the project knows it. */
  length?: number
  still?: boolean
  picture: boolean
  sound: boolean
  /** A color table or a script that a grade uses, not something on the timeline. */
  table?: boolean
  /** Pictures counted up in a folder. */
  row?: { fps: number }
  /** Pixels that are not square: how much wider they are shown. */
  wide?: number
}
export interface Words {
  text: string
  font: string
  /** Height of the letters in pixels of the frame. */
  size: number
  color: string
  align: 'left' | 'center' | 'right'
  bold?: boolean
  italic?: boolean
  upper?: boolean
  outline?: { color: string; width: number }
  shadow?: number
  box?: { color: string; opacity: number; pad: number }
  /** Extra room between letters and between lines, in thousandths of the size and in percent. */
  tracking?: number
  leading?: number
  /** Width of a text box in pixels. Its place is then the upper left corner of that box. */
  room?: [w: number, h: number]
}
export interface Paint { color?: string; to?: string; angle?: number; line?: string; width?: number }
export type Shape =
  | { kind: 'rect' | 'ellipse'; w: Num; h: Num; round?: Num }
  | { kind: 'star' | 'polygon'; points: Num; outer: Num; inner?: Num; turn?: Num }
  | { kind: 'path'; line: Line; draw?: Num }
/** A drawn line in pixels of the item: points with their handles given as steps. */
export interface Line { closed: boolean; points: { x: number; y: number; in: [number, number]; out: [number, number] }[] }
export interface Mask {
  name: string
  /** The line, or lines over time. Pixels of the item. */
  line: Line | { t: number; line: Line; hold?: boolean }[]
  feather: Num
  opacity: Num
  grow: Num
  invert: boolean
  mode: 'add' | 'subtract' | 'intersect' | 'none' | 'other'
  /** Movement of the whole mask: a step in pixels, a turn and a size. */
  x?: Num
  y?: Num
  turn?: Num
  scale?: Num
}
export interface Effect {
  /** The name programs use inside, without the maker's prefix. */
  match: string
  name: string
  on: boolean
  p: Record<string, Param>
  masks?: Mask[]
}
export interface Place {
  /** Where the anchor lies in the frame, and the anchor in the picture. Pixels. */
  x: Num
  y: Num
  ax: Num
  ay: Num
  /** Percent. */
  sx: Num
  sy: Num
  turn: Num
  alpha: Num
  /** Depth and turns out of the plane, for layers that stand in space. */
  z?: Num
  tilt?: Num
  spin?: Num
  crop?: { l: Num; t: Num; r: Num; b: Num }
}
export interface Join {
  match: string
  name: string
  length: number
  /** Percent of it that lies before the cut. */
  before: number
  way?: number
  back?: boolean
  color?: string
}
export type What =
  | { kind: 'media'; id: string }
  | { kind: 'line'; id: string }
  | { kind: 'text'; words: Words }
  | { kind: 'shape'; parts: { shape: Shape; paint: Paint; x: Num; y: Num; ax?: Num; ay?: Num; sx?: Num; sy?: Num; turn?: Num; alpha?: Num }[] }
  | { kind: 'drawing'; list: Raw[] }
  | { kind: 'solid'; color: string; w: number; h: number }
  | { kind: 'adjust'; w?: number; h?: number }
  | { kind: 'null' }
  /** The zoom is how far away the picture plane is, in pixels. `focus` and `aperture` are pixels as well. */
  | { kind: 'camera'; zoom: Num; poi?: { x: Num; y: Num; z: Num }; focus?: Num; aperture?: Num }
  | { kind: 'light'; lamp: 'sun' | 'point' | 'spot' | 'all'; color: string; power: Num; cone?: Num; soft?: Num; poi?: { x: Num; y: Num; z: Num }; even: boolean; shadow: boolean }
  | { kind: 'unknown'; why: string }
/** One item on a track. */
export interface Piece {
  id: string
  name: string
  what: What
  /** Tracks count from 0 at the bottom. */
  track: number
  start: number
  end: number
  /** The moment of the source that is seen at the start. */
  from: number
  speed: number
  back?: boolean
  /** Source time over the time since the start, when the speed changes. */
  remap?: Curve
  place: Place
  blend: string
  effects: Effect[]
  masks: Mask[]
  /** Loudness, 1 is unchanged, and side from -1 to 1. */
  gain: Num
  pan: Num
  /** Whether its own sound is heard. */
  loud: boolean
  hidden: boolean
  locked?: boolean
  /** How the source was laid into the frame before the settings in `place`. */
  fit?: 'contain' | 'cover' | 'stretch'
  head?: Join
  tail?: Join
  parent?: string
  /** Another item gives its shape. */
  matte?: { by: string; kind: 'alpha' | 'alpha-invert' | 'luma' | 'luma-invert' }
  /** Only shapes other items and is not seen. */
  stencil?: boolean
  /** Lies in space and is seen by the camera. */
  space?: boolean
  /** Motion blur: how long the shutter is open, in percent of a frame. */
  open?: number
  /** Lights of the timeline shine on it. */
  lit?: boolean
  /** Its masks count from its own zero point instead of the corner of the frame. Only for texts. */
  inner?: boolean
  /** What moves the letters of a text. Lengths are pixels. */
  letters?: RawAnimator[]
  /** Its movements run on the time since its start, not on the clock of its source. */
  own?: boolean
  label?: string
  notes?: string[]
}
export interface Timeline { id: string; name: string; width: number; height: number; fps: number; length: number; pieces: Piece[]; sounds: Piece[]; marks: { at: number; label: string }[]; captions: { from: number; to: number; words: Words; y?: number }[]; mutedTracks?: Set<number>; /** The color behind everything. */ back?: string; /** Of a preset: whether its movement is stretched to the item or ends with it. */ fit?: 'stretch' | 'end' }
export interface Foreign {
  /** "Premiere Pro", with the version when the file tells. */
  app: string
  name: string
  media: Map<string, Media>
  lines: Map<string, Timeline>
  /** Timelines in the order to offer them, the likeliest first. */
  order: string[]
  notes: string[]
  /** For files that do not say how large pictures are: the same read again, knowing what the chosen files told. */
  again?: (known: Map<string, { width: number; height: number; length: number; code?: number }>) => Foreign
}
export const stand = (w: number, h: number): Place => ({ x: w / 2, y: h / 2, ax: w / 2, ay: h / 2, sx: 100, sy: 100, turn: 0, alpha: 100 })
