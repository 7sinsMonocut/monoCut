// The file format of After Effects projects: a tree of chunks, big end first. This part knows chunks,
// groups of properties and values with their keyframes, but not what any of them mean.
import { along } from '../look'
import { Curve, curve, type Knot, type Num } from './model'

const letters = new TextDecoder()
export class Chunk {
  private inside?: Chunk[]
  /** `id` is the name of a chunk, or ":" and the kind of a list. */
  constructor(readonly b: Uint8Array, readonly id: string, readonly from: number, readonly to: number) {}
  get size() {
    return this.to - this.from
  }
  get data() {
    return this.b.subarray(this.from, this.to)
  }
  get view() {
    return new DataView(this.b.buffer, this.b.byteOffset + this.from, this.size)
  }
  get text() {
    const s = letters.decode(this.data), end = s.indexOf('\0')
    return end < 0 ? s : s.slice(0, end)
  }
  get kids() {
    return (this.inside ??= this.id[0] === ':' && this.id !== ':btdk' ? chunksOf(this.b, this.from, this.to) : [])
  }
  /** A list put together here, for files that keep the same parts in another order. */
  static of(id: string, kids: Chunk[]) {
    const made = new Chunk(new Uint8Array(), id, 0, 0)
    made.inside = kids
    return made
  }
  static named(id: string, text: string) {
    const b = new TextEncoder().encode(text)
    return new Chunk(b, id, 0, b.length)
  }
  one = (id: string) => this.kids.find((c) => c.id === id)
  all = (id: string) => this.kids.filter((c) => c.id === id)
}
function chunksOf(b: Uint8Array, from: number, to: number): Chunk[] {
  const out: Chunk[] = [], name = (at: number) => String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3])
  for (let at = from; at + 8 <= to; ) {
    const id = name(at), size = ((b[at + 4] << 24) | (b[at + 5] << 16) | (b[at + 6] << 8) | b[at + 7]) >>> 0, end = Math.min(to, at + 8 + size)
    out.push(id === 'LIST' && size >= 4 ? new Chunk(b, ':' + name(at + 8), at + 12, end) : new Chunk(b, id, at + 8, end))
    at += 8 + size + (size & 1)
  }
  return out
}
/** A preset: the settings that were kept, each with the way of names that leads to it. */
export function openPreset(b: Uint8Array): Chunk {
  if (String.fromCharCode(...b.subarray(0, 4)) !== 'RIFX' || String.fromCharCode(...b.subarray(8, 12)) !== 'FaFX') throw Error('This is not a preset of After Effects that can be read here.')
  return new Chunk(b, ':FaFX', 12, Math.min(b.length, 8 + new DataView(b.buffer, b.byteOffset).getUint32(4)))
}
export function openRifx(b: Uint8Array): Chunk {
  const head = String.fromCharCode(...b.subarray(0, 12))
  if (!head.startsWith('RIFX') || head.slice(8) !== 'Egg!') throw Error(head.startsWith('<?xml') ? 'This is the XML form of an After Effects project. Save it there as a usual project (.aep) and open that.' : 'This is not a project of After Effects that can be read here.')
  const size = new DataView(b.buffer, b.byteOffset).getUint32(4)
  return new Chunk(b, ':Egg!', 12, Math.min(b.length, 8 + size))
}

/** One property or group with the chunks that make it up. */
export interface Part { match: string; body: Chunk[] }
export class Group {
  readonly parts: Part[] = []
  readonly name: string
  readonly on: boolean
  constructor(list?: Chunk) {
    let last: Part | undefined
    for (const c of list?.kids ?? [])
      if (c.id === 'tdmn') {
        if (c.text === 'ADBE Group End') break
        this.parts.push((last = { match: c.text, body: [] }))
      } else last?.body.push(c)
    this.name = nameOf(list)
    this.on = flagsOf(list) % 2 === 1
  }
  find = (match: string) => this.parts.find((p) => p.match === match)
  every = (match: string) => this.parts.filter((p) => p.match === match)
  /** The group inside with that name. An empty one when there is none. */
  sub(match: string) {
    return groupOf(this.find(match))
  }
  value(match: string): Values | undefined {
    const p = this.find(match)
    return p && valuesOf(p)
  }
}
export const groupOf = (p?: Part) => new Group(p?.body.find((c) => c.id === ':tdgp'))
const flagsOf = (list?: Chunk) => {
  const c = list?.one('tdsb')
  return c && c.size >= 4 ? c.view.getUint32(0) : 1
}
/** Names are a chunk with another one inside. */
export const textIn = (c?: Chunk) => (c ? (new Chunk(c.b, ':', c.from, c.to).one('Utf8')?.text ?? '') : '')
export const nameOf = (list?: Chunk) => {
  const text = textIn(list?.one(':tdsn') ?? list?.one('tdsn'))
  return text === '-_0_/-' ? '' : text
}

interface Ease { speed: number; reach: number }
export interface Frame {
  /** Milliseconds on the clock of the layer. */
  t: number
  v: number[]
  hold: boolean
  linear: [into: boolean, out: boolean]
  auto: boolean
  /** One for every dimension, or a single one for all of them. */
  into: Ease[]
  out: Ease[]
  /** Handles of the way through space, as steps from the value. */
  tin?: number[]
  tout?: number[]
}
export interface Values {
  /** Numbers of a value that stands still. */
  v: number[]
  keys: Frame[]
  /** Values that belong to one curve: a place in space or a color. */
  joined: boolean
  spatial: boolean
  /** How much wider a step counts sideways than down when the length of a way is measured. */
  weigh: number[]
  script: string
  /** The property was split into one for each direction. */
  split: boolean
  flags: number
  /** The layer or mask it names. */
  layer?: number
  mask?: number
  list: Chunk
}
const THIRD = 0.16666666667
export function valuesOf(p: Part): Values | undefined {
  const outer = p.body.find((c) => c.id[0] === ':'), list = p.body.find((c) => c.id === ':tdbs') ?? outer?.one(':tdbs')
  const info = list?.one('tdb4')
  if (!list || !info || info.size < 124) return
  const i = info.view, dims = Math.max(1, Math.min(4, i.getUint16(2))), flags = i.getUint16(4), empty = (i.getUint16(0x38) & 1) === 1, base = i.getUint32(12) || 600, bent = (flags & 2) !== 0, spatial = (flags & 8) !== 0
  const out: Values = { v: [], keys: [], joined: bent, spatial, weigh: [0, 1, 2, 3].map((n) => i.getFloat64(0x18 + n * 8) || 1), script: '', split: (flagsOf(list) & 0x800) !== 0, flags: flagsOf(list), list }
  const script = list.one('Utf8') ?? list.one('expr')
  // The lowest bit says that the expression is switched off.
  if (script && (i.getUint32(0x74) & 1) === 0) out.script = script.text
  const layer = list.one('tdpi'), mask = list.one('tdli')
  if (layer && layer.size >= 4) out.layer = layer.view.getInt32(0)
  if (mask && mask.size >= 4) out.mask = mask.view.getInt32(0)
  const still = list.one('cdat'), row = list.one(':list')
  if (still && !empty) for (let n = 0; n < dims && n * 8 + 8 <= still.size; n++) out.v.push(still.view.getFloat64(n * 8))
  const head = row?.one('lhd3'), items = row?.one('ldat')
  if (!head || !items || head.size < 24) return out
  const count = head.view.getUint32(8), size = head.view.getUint32(16)
  if (size < 8 || count * size > items.size) return out
  for (let n = 0; n < count; n++) {
    const d = new DataView(items.b.buffer, items.b.byteOffset + items.from + n * size, size), time = d.getInt32(0), into = d.getUint8(4), leave = d.getUint8(5), marks = d.getUint16(6)
    const some = (at: number, many: number) => Array.from({ length: many }, (_, k) => (at + k * 8 + 8 <= size ? d.getFloat64(at + k * 8) : 0))
    const f: Frame = { t: time === -0x80000000 ? 0 : (time / base) * 1000, v: [], hold: leave === 3, linear: [into === 1, leave === 1], auto: (marks & 16) !== 0, into: [], out: [] }
    if (into === 3 && n) out.keys[n - 1].hold = true
    if (bent && size >= 0x38) {
      f.into = [{ speed: d.getFloat64(0x18), reach: d.getFloat64(0x20) }]
      f.out = [{ speed: d.getFloat64(0x28), reach: d.getFloat64(0x30) }]
      if (!empty) {
        f.v = some(0x38, dims)
        if (spatial) {
          f.tin = some(0x38 + dims * 8, dims)
          f.tout = some(0x38 + dims * 16, dims)
          // Found by the program itself from the neighbors.
          if (d.getUint32(8) & 2) f.tin = undefined
        }
      }
    } else if (!empty) {
      f.v = some(8, dims)
      const [a, b, c, e] = [1, 2, 3, 4].map((k) => some(8 + dims * 8 * k, dims))
      f.into = a.map((speed, k) => ({ speed, reach: b[k] }))
      f.out = c.map((speed, k) => ({ speed, reach: e[k] }))
    }
    out.keys.push(f)
  }
  out.keys.forEach((f, n) => {
    if (!spatial || f.tin || !f.v.length) return
    const a = out.keys[n - 1]?.v ?? f.v, b = out.keys[n + 1]?.v ?? f.v
    f.tout = f.v.map((_, k) => (b[k] - a[k]) / 6)
    f.tin = f.tout.map((x) => -x)
  })
  return out
}

/** The handles of the time curve between two keys, in seconds and in the unit of the value. */
function handles(a: Frame, b: Frame, n: number, from: number, to: number, slopes?: [number, number]): [[number, number], [number, number]] {
  const d = (b.t - a.t) / 1000, line = (to - from) / (d || 1), side = (linear: boolean, auto: number | undefined, e: Ease | undefined): [number, number] => {
    const reach = linear || auto !== undefined || !e ? THIRD : Math.max(0, Math.min(1, e.reach)), speed = linear || !e ? line : (auto ?? e.speed)
    return [d * reach, d * reach * speed]
  }
  return [side(a.linear[1], a.auto ? (slopes?.[0] ?? line) : undefined, a.out[n] ?? a.out[0]), side(b.linear[0], b.auto ? (slopes?.[1] ?? line) : undefined, b.into[n] ?? b.into[0])]
}
/** One dimension of values that each have their own time curve. */
function lone(keys: Frame[], n: number): Num {
  const slope = (i: number) => {
    const a = keys[Math.max(0, i - 1)], b = keys[Math.min(keys.length - 1, i + 1)]
    return b.t > a.t ? ((b.v[n] - a.v[n]) / (b.t - a.t)) * 1000 : 0
  }
  const knots: Knot[] = keys.map((k) => ({ t: k.t, v: k.v[n], ...(k.hold && { hold: true }) }))
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i], b = keys[i + 1]
    if (a.hold || (a.linear[1] && b.linear[0])) continue
    const [out, into] = handles(a, b, n, a.v[n], b.v[n], [slope(i), slope(i + 1)])
    knots[i].out = [out[0] * 1000, out[1]]
    knots[i + 1].in = [into[0] * 1000, into[1]]
  }
  return curve(knots)
}
/** Values that move together along one way: `along` it by the time curve. */
function together(keys: Frame[], dims: number, weigh: number[]): Num[] {
  const parts = keys.slice(0, -1).map((a, i) => {
    const b = keys[i + 1], p = Array.from({ length: dims }, (_, k) => [a.v[k], a.v[k] + (a.tout?.[k] ?? 0), b.v[k] + (b.tin?.[k] ?? 0), b.v[k]])
    const at = (k: number, u: number) => {
      const w = 1 - u, q = p[k]
      return w * w * w * q[0] + 3 * w * w * u * q[1] + 3 * w * u * u * q[2] + u * u * u * q[3]
    }
    const straight = p.every((q) => Math.abs(q[1] - q[0]) < 1e-9 && Math.abs(q[3] - q[2]) < 1e-9), N = straight ? 1 : 96, ways = [0]
    for (let n = 1; n <= N; n++) ways.push(ways[n - 1] + Math.hypot(...p.map((_, k) => (straight ? p[k][3] - p[k][0] : at(k, n / N) - at(k, (n - 1) / N)) * (weigh[k] ?? 1))))
    const D = ways[N], [out, into] = handles(a, b, 0, 0, D), d = (b.t - a.t) / 1000 || 1, plain = a.linear[1] && b.linear[0]
    let last = NaN, share = 0
    /** How far along the way it is at a moment, from 0 to 1 of the way's own parameter. */
    const u = (ms: number) => {
      if (ms === last) return share
      last = ms
      const x = (ms - a.t) / 1000 / d
      let far: number
      if (plain) far = D * x
      else {
        const s = along(out[0] / d, 1 - into[0] / d, x), w = 1 - s
        far = 3 * w * w * s * out[1] + 3 * w * s * s * (D - into[1]) + s * s * s * D
      }
      if (straight) return (share = D ? far / D : 0)
      far = Math.max(0, Math.min(D, far))
      let lo = 0, hi = N
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1
        if (ways[mid] <= far) lo = mid
        else hi = mid
      }
      return (share = (lo + (far - ways[lo]) / (ways[hi] - ways[lo] || 1)) / N)
    }
    return { a, b, hold: a.hold, value: (k: number, ms: number) => (straight ? p[k][0] + (p[k][3] - p[k][0]) * u(ms) : at(k, u(ms))) }
  })
  const first = keys[0], end = keys[keys.length - 1], holds = new Set(keys.filter((k) => k.hold).map((k) => k.t))
  return Array.from({ length: dims }, (_, k): Num => {
    if (parts.every(({ a, b }) => a.v[k] === first.v[k] && b.v[k] === first.v[k] && !a.tout?.[k] && !b.tin?.[k])) return first.v[k]
    return new Curve(keys.map((q) => q.t), (ms) => {
      if (ms <= first.t) return first.v[k]
      if (ms >= end.t) return end.v[k]
      let lo = 0, hi = parts.length
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1
        if (parts[mid].a.t <= ms) lo = mid
        else hi = mid
      }
      return parts[lo].hold ? parts[lo].a.v[k] : parts[lo].value(k, ms)
    }, holds)
  })
}
/** Every dimension of a value as a number or a movement on the clock of the layer. */
export function nums(v: Values): Num[] {
  const keys = v.keys.filter((k, i, all) => k.v.length && (i === all.length - 1 || all[i + 1].t > k.t))
  if (!keys.length) return v.v
  if (keys.length === 1) return keys[0].v
  return v.joined ? together(keys, keys[0].v.length, v.weigh) : keys[0].v.map((_, n) => lone(keys, n))
}
/** How far a value without numbers of its own, such as a line, is between two of its keys. */
export function share(v: Values, ms: number): { i: number; u: number } {
  const keys = v.keys
  let i = 0
  while (i < keys.length - 2 && keys[i + 1].t <= ms) i++
  const a = keys[i], b = keys[i + 1]
  if (!b || ms <= a.t || a.hold) return { i: b && ms >= b.t ? i + 1 : i, u: 0 }
  if (ms >= b.t) return { i: i + 1, u: 0 }
  const d = (b.t - a.t) / 1000, [out, into] = handles(a, b, 0, 0, d), s = along(out[0] / d, 1 - into[0] / d, (ms - a.t) / 1000 / d), w = 1 - s
  return { i, u: Math.max(0, Math.min(1, (3 * w * w * s * out[1] + 3 * w * s * s * (d - into[1]) + s * s * s * d) / d)) }
}
