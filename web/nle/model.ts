// What a project of another editor says, in one form for all of them. Readers fill it, build.ts turns
// it into a monoCut project. Times are milliseconds. A value that moves is a `Curve` over the item's own
// source time, so it stays on its frame when the item is trimmed or moved.
import type { Ease, Key } from '../look'
import { ease } from '../look'

export class Curve {
  /** Where one piece of the movement ends and the next begins. After a time in `holds` the value stands still. */
  constructor(readonly times: number[], readonly at: (ms: number) => number, readonly holds: Set<number> = new Set()) {}
}
export type Num = number | Curve
export type Pair = { x: Num; y: Num }
/** A setting of an effect: a number, a place, a color or text, or bytes that belong to the effect. */
export type Param = Num | Pair | string | Uint8Array
export const isPair = (p: Param | undefined): p is Pair => typeof p === 'object' && 'x' in p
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
export const retime = (n: Num, out: (ms: number) => number, back: (ms: number) => number): Num =>
  typeof n === 'number' ? n : new Curve(n.times.map(out), (ms) => n.at(back(ms)), new Set([...n.holds].map(out)))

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
/** Place along a handle curve from 0 to 1 at a share of its time. */
export function along(x1: number, x2: number, x: number) {
  let lo = 0, hi = 1
  for (let i = 0; i < 40; i++) {
    const u = (lo + hi) / 2
    if (bezier(0, x1, x2, 1, u) < x) lo = u
    else hi = u
  }
  return (lo + hi) / 2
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
/** A movement as monoCut's keys: the fewest that stay within `near` of it. `move` turns its times into the ones of the item. */
export function keysOf(c: Curve, near: number, step = 34, move = (ms: number) => ms): Key[] {
  const out: Key[] = []
  const put = (t: number, v: number, e: Ease) => {
    const time = Math.round(move(t)), last = out[out.length - 1]
    if (time < 0) {
      // Before the first moment of the source there are no keys. What is seen later stays right.
      if (last) out.pop()
      out.push({ t: 0, v, e })
    } else if (last && time <= last.t) Object.assign(last, { v, e })
    else out.push({ t: time, v, e })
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
  const { times } = c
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
  | { kind: 'solid'; color: string; w: number; h: number }
  | { kind: 'adjust' }
  | { kind: 'null' }
  | { kind: 'camera'; zoom: Num; poi?: { x: Num; y: Num; z: Num } }
  | { kind: 'light'; lamp: 'sun' | 'point' | 'spot'; color: string; power: Num; cone?: Num }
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
  label?: string
  notes?: string[]
}
export interface Timeline { id: string; name: string; width: number; height: number; fps: number; length: number; pieces: Piece[]; sounds: Piece[]; marks: { at: number; label: string }[]; captions: { from: number; to: number; words: Words; y?: number }[]; mutedTracks?: Set<number> }
export interface Foreign {
  /** "Premiere Pro", with the version when the file tells. */
  app: string
  name: string
  media: Map<string, Media>
  lines: Map<string, Timeline>
  /** Timelines in the order to offer them, the likeliest first. */
  order: string[]
  notes: string[]
}
export const stand = (w: number, h: number): Place => ({ x: w / 2, y: h / 2, ax: w / 2, ay: h / 2, sx: 100, sy: 100, turn: 0, alpha: 100 })
