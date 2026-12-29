// What the expressions of After Effects see: layers, effects, keyframes and time. The values that an expression
// gives over the whole composition become a movement of their own.
import { calc, COMMON, formula, num, run, text, Thing, Unread, worth, type Formula, type Fuel } from './formula'
import { at, Curve, type Num } from './model'
import { documents } from './cos'
import { groupOf, nameOf, nums, textIn, valuesOf, type Group, type Part, type Values } from './rifx'
import type { Comp, Lay, Reader } from './aep'

const list = (v: unknown): number[] => {
  const x = worth(v)
  return Array.isArray(x) ? x.map(num) : [num(x)]
}
const back = (v: number[]) => (v.length === 1 ? v[0] : v)
const each = (a: unknown, b: unknown, f: (x: number, y: number) => number) => {
  const x = list(a), y = list(b)
  return back(Array.from({ length: Math.max(x.length, y.length) }, (_, i) => f(x[i] ?? 0, y[i] ?? 0)))
}
/** The same number for the same seed, from 0 to 1. */
const chance = (...seed: number[]) => {
  let h = 2166136261
  for (const s of seed) for (const n of [Math.floor(s), Math.round((s % 1) * 1e6)]) {
    h = Math.imul(h ^ (n | 0), 16777619)
    h = Math.imul(h ^ (h >>> 15), 2246822507)
  }
  h = Math.imul(h ^ (h >>> 13), 3266489909)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}
/** A soft line through random points, from -1 to 1. */
const drift = (x: number, ...seed: number[]) => {
  const i = Math.floor(x), f = x - i, [a, b, c, d] = [-1, 0, 1, 2].map((k) => chance(i + k, ...seed) * 2 - 1)
  return Math.max(-1, Math.min(1, b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)))))
}
const EASE: Record<string, (u: number) => number> = { linear: (u) => u, ease: (u) => u * u * (3 - 2 * u), easeIn: (u) => u * u * (2 - u), easeOut: (u) => u * (1 + u - u * u) }
const between = (kind: string) => (...a: unknown[]) => {
  const [t, lo, hi, x, y] = a.length > 3 ? a : [a[0], 0, 1, a[1], a[2]], from = num(lo), to = num(hi), u = to === from ? Number(num(t) >= to) : (num(t) - from) / (to - from)
  const k = EASE[kind](Math.max(0, Math.min(1, u)))
  return each(x, y, (p, q) => p + (q - p) * k)
}
const long = (v: number[]) => Math.hypot(...v)
const TOOLS: [string, (...a: unknown[]) => unknown][] = [
  ...Object.keys(EASE).map((k): [string, (...a: unknown[]) => unknown] => [k, between(k)]),
  ['add', (a, b) => calc('+', list(a), list(b))], ['sub', (a, b) => calc('-', list(a), list(b))], ['mul', (a, b) => calc('*', a, b)], ['div', (a, b) => calc('/', a, b)],
  ['clamp', (v, a, b) => back(list(v).map((x, i) => Math.max(Math.min(list(a)[i] ?? num(a), list(b)[i] ?? num(b)), Math.min(Math.max(list(a)[i] ?? num(a), list(b)[i] ?? num(b)), x))))],
  ['dot', (a, b) => list(a).reduce((s, x, i) => s + x * (list(b)[i] ?? 0), 0)], ['cross', (a, b) => { const [x, y, z = 0] = list(a), [p, q, r = 0] = list(b); return [y * r - z * q, z * p - x * r, x * q - y * p] }],
  ['normalize', (a) => { const v = list(a), n = long(v) || 1; return v.map((x) => x / n) }], ['length', (a, b) => long(b === undefined ? list(a) : (list(calc('-', list(a), list(b)))))],
  ['degreesToRadians', (a) => (num(a) * Math.PI) / 180], ['radiansToDegrees', (a) => (num(a) * 180) / Math.PI],
  ['lookAt', (a, b) => { const [x, y, z = 0] = list(calc('-', list(b), list(a))); return [(Math.atan2(-y, Math.hypot(x, z)) * 180) / Math.PI, (Math.atan2(x, z) * 180) / Math.PI, 0] }],
  ['noise', (v) => { const x = list(v); return drift(x[0], 7, Math.floor(x[1] ?? 0)) * (1 - ((x[1] ?? 0) % 1)) + drift(x[0], 7, Math.floor(x[1] ?? 0) + 1) * ((x[1] ?? 0) % 1) }],
  ['rgbToHsl', (v) => { const [r, g, b, a = 1] = list(v), hi = Math.max(r, g, b), lo = Math.min(r, g, b), d = hi - lo, l = (hi + lo) / 2; return [d ? ((hi === r ? (g - b) / d + 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4) % 6) / 6 : 0, d ? d / (1 - Math.abs(2 * l - 1)) : 0, l, a] }],
  ['hslToRgb', (v) => { const [h, s, l, a = 1] = list(v), k = (n: number) => { const q = (n + h * 12) % 12; return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(q - 3, 9 - q, 1)) }; return [k(0), k(8), k(4), a] }],
  ['hexToRgb', (v) => { const s = text(v).replace(/^#|^0x/, ''), n = parseInt(s, 16) || 0; return s.length > 6 ? [(n >>> 24) / 255, ((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255] : [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, 1] }],
]
/** How a value is kept in the file and how expressions see it. */
interface Unit { out(v: number[]): unknown; into(v: unknown): number[] }
const times = (k: number[]): Unit => ({ out: (v) => back(v.map((x, i) => x * (k[i] ?? 1))), into: (v) => list(v).map((x, i) => x / (k[i] || 1)) })
const PLAIN = times([])
const COLOR: Unit = { out: ([a, r, g, b]) => [r / 255, g / 255, b / 255, a / 255], into: (v) => { const [r, g, b, a = 1] = list(v); return [a, r, g, b].map((x) => Math.max(0, Math.min(1, x)) * 255) } }
const HUNDREDS = new Set(['ADBE Scale', 'ADBE Opacity', 'ADBE Mask Opacity', 'ADBE Effect Mask Opacity'])

/** One value of the project. */
interface Prop {
  l: Lay
  id: string
  name: string
  /** Its value by its keyframes alone, at a moment of the composition in seconds. */
  base(t: number): unknown
  script: string
  keys: number[]
  unit: Unit
}
interface Now { l: Lay; prop: Prop; t: number; seed: number; fixed: boolean; count: number }
const TRANSFORM: Record<string, string> = { anchorPoint: 'ADBE Anchor Point', pointOfInterest: 'ADBE Anchor Point', position: 'ADBE Position', xPosition: 'ADBE Position_0', yPosition: 'ADBE Position_1', zPosition: 'ADBE Position_2', scale: 'ADBE Scale', rotation: 'ADBE Rotate Z', zRotation: 'ADBE Rotate Z', xRotation: 'ADBE Rotate X', yRotation: 'ADBE Rotate Y', opacity: 'ADBE Opacity', orientation: 'ADBE Orientation' }
/** Properties of drawn shapes by the names expressions use. */
const SHAPE: Record<string, string[]> = {
  size: ['ADBE Vector Rect Size', 'ADBE Vector Ellipse Size'], position: ['ADBE Vector Position', 'ADBE Vector Rect Position', 'ADBE Vector Ellipse Position', 'ADBE Vector Star Position'], roundness: ['ADBE Vector Rect Roundness'], color: ['ADBE Vector Fill Color', 'ADBE Vector Stroke Color'], opacity: ['ADBE Vector Fill Opacity', 'ADBE Vector Stroke Opacity', 'ADBE Vector Group Opacity'], strokeWidth: ['ADBE Vector Stroke Width'],
  start: ['ADBE Vector Trim Start'], end: ['ADBE Vector Trim End'], offset: ['ADBE Vector Trim Offset', 'ADBE Vector Repeater Offset'], copies: ['ADBE Vector Repeater Copies'], points: ['ADBE Vector Star Points'], innerRadius: ['ADBE Vector Star Inner Radius'], outerRadius: ['ADBE Vector Star Outer Radius'], rotation: ['ADBE Vector Rotation', 'ADBE Vector Star Rotation'], anchorPoint: ['ADBE Vector Anchor'], scale: ['ADBE Vector Scale'], radius: ['ADBE Vector RoundCorner Radius'], amount: ['ADBE Vector Offset Amount', 'ADBE Vector PuckerBloat Amount', 'ADBE Vector Zigzag Size'],
}
const key = (s: string) => s.toLowerCase()

export class Expressions {
  private fuel: Fuel = { left: 9e7 }
  private programs = new Map<string, Formula>()
  private busy = new Set<string>()
  private known = new Map<string, unknown>()
  private props = new Map<string, Prop>()
  /** Things that a program used and that look a little different here. */
  private close = new Set<string>()
  constructor(private reader: Reader) {}

  /** The value of an expression over the whole composition, in the units of the file. */
  over(l: Lay, v: Values, part: Part): { v?: Num[]; close?: string[]; lost?: string } {
    try {
      this.close.clear()
      const prop = this.prop(l, part, v), rows: number[][] = [], { times, clock } = this.moments(l)
      for (const t of times) {
        const x = prop.unit.into(this.value(prop, t))
        if (!x.length || !x.every(Number.isFinite)) throw new Unread('it does not give a number')
        rows.push(x)
      }
      const many = Math.min(...rows.map((r) => r.length))
      return { v: Array.from({ length: many }, (_, k) => movement(times.map((t) => clock.back(t * 1000)), rows.map((r) => r[k]))), close: [...this.close] }
    } catch (e) {
      return { lost: e instanceof Unread ? e.message : 'it goes in circles' }
    }
  }
  /** The texts that an expression writes, each with the moment in milliseconds from which it is seen. */
  words(l: Lay, v: Values, part: Part): { list?: { at: number; text: string }[]; lost?: string } {
    try {
      const prop = this.prop(l, part, v), list: { at: number; text: string }[] = []
      for (const t of this.moments(l).times) {
        const s = text(this.value(prop, t)).replace(/\r\n?|\x03/g, '\n')
        if (list.length && list[list.length - 1].text === s) continue
        list.push({ at: t * 1000, text: s })
        if (list.length > 400) throw new Unread('a text that changes more than 400 times')
      }
      return { list }
    } catch (e) {
      return { lost: e instanceof Unread ? e.message : 'it goes in circles' }
    }
  }
  /** Every picture of the composition, or fewer for very long ones. */
  private moments(l: Lay) {
    const { length, fps } = l.comp, n = Math.max(1, Math.ceil(length * fps)), step = Math.max(1, n / 3600)
    return { times: Array.from({ length: Math.floor(n / step) + 1 }, (_, i) => (i * step) / fps), clock: this.reader.clock(l) }
  }
  private prop(l: Lay, part: Part | undefined, v = part && valuesOf(part), made?: Partial<Prop>): Prop {
    const id = v ? `${l.comp.id}/${l.id}/${v.list.from}` : `${l.comp.id}/${l.id}/${made?.id}`
    let own = this.props.get(id)
    if (own) return own
    const clock = this.reader.clock(l), match = part?.match ?? ''
    if (match === 'ADBE Text Document') {
      const data = part!.body.find((c) => c.id === ':btds')?.one(':btdk'), all = data ? documents(data.data).map((d) => d.words.text) : [''], when = (v?.keys ?? []).map((k) => clock.out(k.t) / 1000)
      own = { l, id, name: 'Source Text', script: v?.script ?? '', keys: when, unit: PLAIN, base: (t) => all[Math.max(0, when.filter((x) => x <= t).length - 1)] ?? '' }
    } else {
      const unit = made?.unit ?? this.unit(l, match, v), n = v ? nums(v) : [], flat = !l.flag.space && (l.kind === 'av' || l.kind === 'text' || l.kind === 'shape') && ['ADBE Position', 'ADBE Scale', 'ADBE Anchor Point'].includes(match), some = flat ? n.slice(0, 2) : n
      own = { l, id, name: (part && nameOf(part.body.find((c) => c.id === ':tdbs'))) || match, script: v?.script ?? '', keys: (v?.keys ?? []).map((k) => clock.out(k.t) / 1000), unit, base: (t) => unit.out(some.map((x) => at(x, clock.back(t * 1000)))), ...made }
    }
    this.props.set(id, own)
    return own
  }
  private unit(l: Lay, match: string, v?: Values): Unit {
    if (HUNDREDS.has(match)) return times([100, 100, 100])
    const [w, h] = this.reader.size(l)
    if (match === 'ADBE Anchor Point' && l.source) return times([w, h, h])
    const kind = this.reader.kind(match)
    if (kind === 5 || (kind === undefined && (v?.keys[0]?.v ?? v?.v ?? []).length === 4)) return COLOR
    return kind === 6 || kind === 18 ? times([w, h]) : PLAIN
  }
  /** What a value is at a moment, with its expression. */
  private value(p: Prop, t: number): unknown {
    if (!p.script) return p.base(t)
    const id = p.id + '@' + Math.round(t * 1e5)
    if (this.known.has(id)) return this.known.get(id)
    // Two expressions that ask each other are answered by the keyframes.
    if (this.busy.has(p.id)) return p.base(t)
    this.busy.add(p.id)
    try {
      let program = this.programs.get(p.script)
      if (!program) this.programs.set(p.script, (program = formula(p.script)))
      const now: Now = { l: p.l, prop: p, t, seed: 0, fixed: false, count: 0 }, names = this.names(now), v = worth(program(names, this.fuel))
      if (v === undefined || v === null) throw new Unread('it gives nothing')
      if (this.known.size > 400000) this.known.clear()
      this.known.set(id, v)
      return v
    } finally {
      this.busy.delete(p.id)
    }
  }
  private names(n: Now): (name: string) => unknown {
    const seen = new Map<string, unknown>()
    const make = (name: string): unknown => {
      if (COMMON.has(name)) return COMMON.get(name)
      const tool = TOOLS.find((x) => x[0] === name)
      if (tool) return tool[1]
      switch (name) {
        case 'time': return n.t
        case 'value': return n.prop.base(n.t)
        case 'thisComp': return this.comp(n.l.comp, n)
        case 'thisLayer': return this.layer(n.l, n)
        case 'thisProperty': return this.of(n.prop, n)
        case 'comp': return (x: unknown) => { const c = [...this.reader.comps.values()].find((c) => c.name === text(x)); if (!c) throw new Unread(`the composition “${text(x)}”`); return this.comp(c, n) }
        case 'posterizeTime': return (f: unknown) => { const k = num(f); if (k > 0) (n.t = Math.floor(n.t * k + 1e-6) / k), seen.clear(); return undefined }
        case 'seedRandom': return (s: unknown, fixed: unknown) => { n.seed = num(s); n.fixed = !!worth(fixed); n.count = 0; return undefined }
        case 'random': case 'gaussRandom': return (...a: unknown[]) => this.random(n, name === 'gaussRandom', a)
        case 'timeToFrames': return (t: unknown, f: unknown) => Math.round((t === undefined ? n.t : num(t)) * (f === undefined ? n.l.comp.fps : num(f)))
        case 'framesToTime': return (k: unknown, f: unknown) => num(k) / (f === undefined ? n.l.comp.fps : num(f))
        case 'timeToTimecode': case 'timeToCurrentFormat': return (t: unknown) => { const f = Math.round(n.l.comp.fps), k = Math.round((t === undefined ? n.t : num(t)) * n.l.comp.fps), s = Math.floor(k / f), two = (x: number) => String(x).padStart(2, '0'); return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60, k % f].map(two).join(':') }
      }
      const own = this.of(n.prop, n).get(name)
      return own !== undefined && !['value', 'name'].includes(name) ? own : this.layer(n.l, n).get(name)
    }
    return (name) => {
      if (name === 'time') return n.t
      if (!seen.has(name)) seen.set(name, make(name))
      return seen.get(name)
    }
  }
  private random(n: Now, bell: boolean, a: unknown[]): unknown {
    this.close.add('its random numbers are others')
    const one = (k: number) => {
      const u = chance(n.l.id, n.seed, n.fixed ? 0 : Math.round(n.t * n.l.comp.fps) + 1, n.count++, k)
      return bell ? Math.max(0, Math.min(1, 0.5 + Math.sqrt(-2 * Math.log(Math.max(1e-9, u))) * Math.cos(2 * Math.PI * chance(n.l.id, n.seed, n.count, k, 3)) * 0.2)) : u
    }
    if (!a.length) return one(0)
    const [x, y] = a.length > 1 ? [list(a[0]), list(a[1])] : [[0], list(a[0])]
    return back(Array.from({ length: Math.max(x.length, y.length) }, (_, i) => (x[i] ?? 0) + ((y[i] ?? 0) - (x[i] ?? 0)) * one(i)))
  }
  /** A property as expressions use it. Its own value is the one of its keyframes, that of others is finished. */
  private of(p: Prop, n: Now): Thing {
    const read = (t: number) => (p === n.prop ? p.base(t) : this.value(p, t)), step = 1 / Math.max(1, p.l.comp.fps) / 10
    const change = (t: number) => each(read(t + step), read(t - step), (a, b) => (a - b) / (2 * step)), when = (t: unknown) => (t === undefined ? n.t : num(t))
    const keyAt = (i: number) => {
      const t = p.keys[i - 1]
      if (t === undefined) throw new Unread(`keyframe ${i}, which is not there`)
      return new Thing((name) => (name === 'time' ? t : name === 'index' ? i : name === 'value' ? p.base(t) : undefined), undefined, () => p.base(t))
    }
    const get = (name: string): unknown => {
      switch (name) {
        case 'value': return read(n.t)
        case 'name': return p.name
        case 'valueAtTime': return (t: unknown) => read(num(t))
        case 'velocity': return change(n.t)
        case 'velocityAtTime': return (t: unknown) => change(num(t))
        case 'speed': return long(list(change(n.t)))
        case 'speedAtTime': return (t: unknown) => long(list(change(num(t))))
        case 'numKeys': return p.keys.length
        case 'key': return (i: unknown) => keyAt(num(i))
        case 'nearestKey': return (t: unknown) => keyAt(p.keys.reduce((b, k, i) => (Math.abs(k - num(t)) < Math.abs((p.keys[b] ?? Infinity) - num(t)) ? i : b), 0) + 1)
        case 'wiggle': case 'temporalWiggle': return (f: unknown, a: unknown, octaves: unknown, less: unknown, t: unknown) => {
          this.close.add('its random shaking has the same speed and size, but goes its own way')
          const wave = (k: number) => {
            let s = 0, size = num(a)
            for (let o = 0; o < Math.max(1, Math.min(8, octaves === undefined ? 1 : num(octaves))); o++) {
              s += drift(when(t) * num(f) * 2 ** o, p.l.id, hash(p.id), k, o, n.seed) * size
              size *= less === undefined ? 0.5 : num(less)
            }
            return s
          }
          return name === 'temporalWiggle' ? read(when(t) + wave(0)) : back(list(read(when(t))).map((v, k) => v + wave(k)))
        }
        case 'smooth': return (width: unknown, count: unknown, t: unknown) => {
          const w = width === undefined ? 0.2 : num(width), m = Math.max(1, Math.min(99, count === undefined ? 5 : Math.round(num(count))))
          const all = Array.from({ length: m }, (_, i) => list(read(when(t) + (m > 1 ? (i / (m - 1) - 0.5) * w : 0))))
          return back(all[0].map((_, k) => all.reduce((s, v) => s + v[k], 0) / m))
        }
        case 'loopIn': case 'loopOut': case 'loopInDuration': case 'loopOutDuration': return (kind: unknown, size: unknown) => this.loop(p, n.t, name, kind === undefined ? 'cycle' : text(kind), size === undefined ? 0 : num(size))
        case 'propertyIndex': return 1
      }
    }
    return new Thing(get, undefined, () => read(n.t))
  }
  private loop(p: Prop, t: number, name: string, kind: string, size: number): unknown {
    const { keys } = p, out = name.startsWith('loopOut')
    if (keys.length < 2) return p.base(t)
    const first = keys[0], last = keys[keys.length - 1], byTime = name.endsWith('Duration')
    const from = out ? (byTime ? (size > 0 ? last - size : first) : keys[size > 0 ? Math.max(0, keys.length - 1 - size) : 0]) : first
    const to = out ? last : byTime ? (size > 0 ? first + size : last) : keys[size > 0 ? Math.min(keys.length - 1, size) : keys.length - 1], long = to - from
    if ((out ? t <= last : t >= first) || long <= 0) return p.base(t)
    if (kind === 'continue') {
      const edge = out ? last : first, near = 1e-3, way = each(p.base(out ? edge : edge + near), p.base(out ? edge - near : edge), (a, b) => (a - b) / near)
      return each(p.base(edge), way, (v, s) => v + s * (t - edge))
    }
    const rounds = Math.floor((t - from) / long), into = t - from - rounds * long
    if (kind === 'pingpong') return p.base(rounds % 2 ? to - into : from + into)
    if (kind === 'offset') return each(p.base(from + into), each(p.base(to), p.base(from), (a, b) => (a - b) * rounds), (a, b) => a + b)
    return p.base(from + into)
  }
  private comp(c: Comp, n: Now): Thing {
    return new Thing((name) => {
      switch (name) {
        case 'width': return c.w
        case 'height': return c.h
        case 'duration': return c.length
        case 'frameDuration': return 1 / c.fps
        case 'name': return c.name
        case 'numLayers': return c.layers.length
        case 'pixelAspect': return c.wide
        case 'displayStartTime': return 0
        case 'layer': return (x: unknown, by: unknown) => {
          const named = x instanceof Thing ? num(x.get('index')) + num(by ?? 0) : worth(x)
          const l = typeof named === 'number' ? c.layers[Math.round(named) - 1] : (c.layers.find((q) => q.name === named) ?? c.layers.find((q) => key(q.name) === key(text(named))))
          if (!l) throw new Unread(`the layer “${text(named)}”, which is not there`)
          return this.layer(l, n)
        }
        case 'activeCamera': { const l = c.layers.find((q) => q.kind === 'camera' && q.flag.seen); if (!l) throw new Unread('the usual camera'); return this.layer(l, n) }
        case 'marker': return this.marker(c.marks.map((m) => ({ at: m.at / 1000, label: m.label })))
      }
    })
  }
  private marker(all: { at: number; label: string }[]): Thing {
    const one = (i: number) => {
      const m = all[i]
      if (!m) throw new Unread('a marker that is not there')
      return new Thing((name) => (name === 'time' ? m.at : name === 'index' ? i + 1 : name === 'comment' ? m.label : name === 'duration' ? 0 : undefined))
    }
    return new Thing((name) => {
      if (name === 'numKeys') return all.length
      if (name === 'key') return (x: unknown) => one(typeof worth(x) === 'string' ? all.findIndex((m) => m.label === text(x)) : num(x) - 1)
      if (name === 'nearestKey') return (t: unknown) => one(all.reduce((b, m, i) => (Math.abs(m.at - num(t)) < Math.abs((all[b]?.at ?? Infinity) - num(t)) ? i : b), 0))
    })
  }
  private layer(l: Lay, n: Now): Thing {
    const g = () => l.body.sub('ADBE Transform Group'), { reader } = this, clock = reader.clock(l)
    const get = (name: string): unknown => {
      if (Object.hasOwn(TRANSFORM, name)) return this.transform(l, g(), name, n)
      switch (name) {
        case 'transform': return new Thing((x) => (Object.hasOwn(TRANSFORM, x) ? this.transform(l, g(), x, n) : undefined), ([x]) => this.transform(l, g(), Object.keys(TRANSFORM).find((k) => key(k) === key(text(x).replace(/\s/g, ''))) ?? '', n))
        case 'effect': return (x: unknown) => this.effect(l, x, n)
        case 'width': return reader.size(l)[0]
        case 'height': return reader.size(l)[1]
        case 'index': return l.index
        case 'name': return l.name
        case 'inPoint': return Math.min(clock.out(l.in * 1000), clock.out(l.out * 1000)) / 1000
        case 'outPoint': return Math.max(clock.out(l.in * 1000), clock.out(l.out * 1000)) / 1000
        case 'startTime': return l.start
        case 'hasParent': return !!l.parent
        case 'enabled': return l.flag.seen
        case 'active': return l.flag.seen && n.t >= num(get('inPoint')) && n.t < num(get('outPoint'))
        case 'hasVideo': return true
        case 'hasAudio': return !!l.source?.sound
        case 'parent': { const up = l.comp.layers.find((q) => q.id === l.parent); if (!up) throw new Unread('a parent that is not there'); return this.layer(up, n) }
        case 'marker': return this.marker(reader.marks(l).map((m) => ({ at: clock.out(m.at) / 1000, label: m.label })))
        case 'timeRemap': return this.of(this.prop(l, l.body.find('ADBE Time Remapping')), n)
        case 'source': {
          const c = l.source?.kind === 'comp' ? reader.comps.get(l.source.id) : undefined
          return c ? this.comp(c, n) : l.source && new Thing((x) => (x === 'width' ? l.source!.w : x === 'height' ? l.source!.h : x === 'name' ? l.source!.name : undefined))
        }
        case 'text': {
          const part = l.body.sub('ADBE Text Properties').find('ADBE Text Document')
          return part && new Thing((x) => (x === 'sourceText' ? this.of(this.prop(l, part), n) : undefined))
        }
        case 'sourceText': return l.kind === 'text' ? (get('text') as Thing | undefined)?.get('sourceText') : undefined
        case 'content': return (x: unknown) => this.content(l, l.body.sub('ADBE Root Vectors Group'), x, n)
        case 'mask': return (x: unknown) => this.mask(l, x, n)
        case 'zoom': case 'focusDistance': case 'aperture': case 'blurLevel': return l.kind === 'camera' ? this.option(l, l.body.sub('ADBE Camera Options Group'), 'ADBE Camera ' + { zoom: 'Zoom', focusDistance: 'Focus Distance', aperture: 'Aperture', blurLevel: 'Blur Level' }[name], n) : undefined
        case 'cameraOption': return l.kind === 'camera' ? new Thing(get) : undefined
        case 'intensity': return l.kind === 'light' ? this.option(l, l.body.sub('ADBE Light Options Group'), 'ADBE Light Intensity', n) : undefined
        case 'lightOption': return l.kind === 'light' ? new Thing(get) : undefined
        case 'sourceRectAtTime': return () => {
          if (l.kind === 'text' || l.kind === 'shape') throw new Unread('the measured size of a text or shape (sourceRectAtTime)')
          const [w, h] = reader.size(l)
          return new Map<string, unknown>([['left', 0], ['top', 0], ['width', w], ['height', h]])
        }
        case 'toComp': case 'toWorld': return (p: unknown, t: unknown) => this.reach(l, list(p), t === undefined ? n.t : num(t), n, false)
        case 'fromComp': case 'fromWorld': return (p: unknown, t: unknown) => this.reach(l, list(p), t === undefined ? n.t : num(t), n, true)
        case 'toCompVec': case 'toWorldVec': return (p: unknown, t: unknown) => { const a = this.reach(l, list(p), t === undefined ? n.t : num(t), n, false), b = this.reach(l, [0, 0], t === undefined ? n.t : num(t), n, false); return a.map((v, i) => v - b[i]) }
      }
    }
    return new Thing(get)
  }
  private option(l: Lay, g: Group, match: string, n: Now) {
    const p = g.find(match)
    if (!p) throw new Unread('a setting that is as usual')
    return this.of(this.prop(l, p), n)
  }
  private transform(l: Lay, g: Group, name: string, n: Now): Thing {
    const match = TRANSFORM[name]
    if (!match) throw new Unread('a part of the transform')
    if (match === 'ADBE Orientation') throw new Unread('the orientation')
    const part = g.find(match), split = match === 'ADBE Position' && g.value(match)?.split
    if (part && !split) return this.of(this.prop(l, part), n)
    const { w, h } = l.comp, [sw, sh] = this.reader.size(l), flat = !l.flag.space && l.kind !== 'camera' && l.kind !== 'light'
    if (split) {
      const axes = ['ADBE Position_0', 'ADBE Position_1', ...(flat ? [] : ['ADBE Position_2'])].map((m) => this.prop(l, g.find(m), undefined, g.find(m) ? undefined : { id: m, name: m, keys: [], base: () => (m.endsWith('0') ? w / 2 : m.endsWith('1') ? h / 2 : 0) }))
      return this.of(this.prop(l, undefined, undefined, { id: 'Position', name: 'Position', keys: [...new Set(axes.flatMap((a) => a.keys))].sort((a, b) => a - b), base: (t) => axes.map((a) => num(this.value(a, t))) }), n)
    }
    // What is not in the file is as it is on every new layer.
    const usual: unknown = match === 'ADBE Position' ? [w / 2, h / 2, 0] : match === 'ADBE Scale' ? [100, 100, 100] : match === 'ADBE Opacity' ? 100 : match === 'ADBE Anchor Point' ? (l.source && !l.flag.none ? [sw / 2, sh / 2, 0] : [0, 0, 0]) : match === 'ADBE Position_0' ? w / 2 : match === 'ADBE Position_1' ? h / 2 : 0
    const own = Array.isArray(usual) && flat ? usual.slice(0, 2) : usual
    return this.of(this.prop(l, undefined, undefined, { id: match, name, keys: [], base: () => own }), n)
  }
  private effect(l: Lay, which: unknown, n: Now): Thing {
    const parts = l.body.sub('ADBE Effect Parade').parts.filter((p) => p.body.some((c) => c.id === ':sspc')), w = worth(which)
    const called = (p: Part) => { const box = p.body.find((c) => c.id === ':sspc')!; return nameOf(box.one(':tdgp')) || textIn(box.one('fnam')) || p.match }
    const e = typeof w === 'number' ? parts[Math.round(w) - 1] : (parts.find((p) => called(p) === w) ?? parts.find((p) => key(called(p)) === key(text(w)) || p.match === w))
    if (!e) throw new Unread(`the effect “${text(w)}”, which is not there`)
    const g = groupOf({ match: '', body: [e.body.find((c) => c.id === ':sspc')!.one(':tdgp')!].filter(Boolean) }), settings = this.reader.settings(e.match)
    const setting = (x: unknown) => {
      const v = worth(x), rows = [...settings].filter(([id]) => id !== '0')
      const found = typeof v === 'number' ? rows[Math.round(v) - 1] : (rows.find(([, d]) => d.name === v) ?? rows.find(([id, d]) => key(d.name) === key(text(v)) || e.match + '-' + id.padStart(4, '0') === v))
      const id = found?.[0], part = g.parts.find((p) => (id !== undefined && this.reader.number(p.match, e.match) === id) || nameOf(p.body.find((c) => c.id === ':tdbs')) === v)
      if (part) {
        const own = valuesOf(part)
        if (own?.layer !== undefined) {
          const to = l.comp.layers.find((q) => q.id === own.layer)
          if (!to) throw new Unread('a layer that is not chosen')
          return this.layer(to, n)
        }
        return this.of(this.prop(l, part, own), n)
      }
      if (!found) throw new Unread(`the setting “${text(v)}” of “${called(e)}”`)
      const u = found[1].usual, [sw, sh] = this.reader.size(l)
      const usual = typeof u === 'string' ? [...[1, 3, 5].map((i) => parseInt(u.slice(i, i + 2), 16) / 255), 1] : u && typeof u === 'object' && 'x' in u ? [num(u.x) * sw, num(u.y) * sh] : typeof u === 'number' ? u : 0
      return this.of(this.prop(l, undefined, undefined, { id: called(e) + '/' + id, name: found[1].name, keys: [], base: () => usual }), n)
    }
    return new Thing((name) => (name === 'param' ? setting : name === 'name' ? called(e) : name === 'active' ? g.on : undefined), ([x]) => setting(x))
  }
  private mask(l: Lay, which: unknown, n: Now): Thing {
    const all = l.body.sub('ADBE Mask Parade').every('ADBE Mask Atom').map(groupOf), w = worth(which), g = typeof w === 'number' ? all[Math.round(w) - 1] : all.find((m, i) => (m.name || `Mask ${i + 1}`) === w)
    if (!g) throw new Unread('a mask that is not there')
    return new Thing((name) => {
      const match = { maskOpacity: 'ADBE Mask Opacity', maskFeather: 'ADBE Mask Feather', maskExpansion: 'ADBE Mask Offset' }[name], part = match && g.find(match)
      return part ? this.of(this.prop(l, part), n) : undefined
    })
  }
  /** A group or a part of a drawn shape. */
  private content(l: Lay, g: Group, which: unknown, n: Now): Thing {
    const w = worth(which), parts = g.parts, called = (p: Part) => groupOf(p).name
    const p = typeof w === 'number' ? parts[Math.round(w) - 1] : parts.find((q) => called(q) === w)
    if (!p) throw new Unread(`“${text(w)}” in a shape`)
    const own = groupOf(p), inner = own.sub('ADBE Vectors Group'), move = own.sub('ADBE Vector Transform Group')
    const find = (box: Group, name: string) => {
      const part = Object.hasOwn(SHAPE, name) ? SHAPE[name].map((m) => box.find(m)).find(Boolean) : undefined
      return part && this.of(this.prop(l, part), n)
    }
    return new Thing((name) => (name === 'content' ? (x: unknown) => this.content(l, inner, x, n) : name === 'transform' ? new Thing((x) => find(move, x)) : name === 'name' ? own.name : find(own, name)))
  }
  /** Where a point of a flat layer is in the frame, or the other way around. */
  private reach(l: Lay, p: number[], t: number, n: Now, inverse: boolean): number[] {
    const chain: Lay[] = []
    for (let q: Lay | undefined = l; q && !chain.includes(q); q = l.comp.layers.find((x) => x.id === q!.parent)) chain.push(q)
    if (chain.some((q) => q.flag.space || q.kind === 'camera' || q.kind === 'light')) throw new Unread('a place in space (toComp)')
    const now = { ...n, t }, of = (q: Lay, name: string) => list(this.transform(q, q.body.sub('ADBE Transform Group'), name, now))
    let [x, y] = p
    for (const q of inverse ? [...chain].reverse() : chain) {
      const [px, py] = of(q, 'position'), [ax, ay] = of(q, 'anchorPoint'), [sx, sy] = of(q, 'scale'), r = (of(q, 'rotation')[0] * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r)
      if (inverse) {
        const dx = x - px, dy = y - py
        ;[x, y] = [((dx * c + dy * s) / (sx || 1e-9)) * 100 + ax, ((dy * c - dx * s) / (sy || 1e-9)) * 100 + ay]
      } else {
        const dx = ((x - ax) * sx) / 100, dy = ((y - ay) * sy) / 100
        ;[x, y] = [px + dx * c - dy * s, py + dx * s + dy * c]
      }
    }
    return p.length > 2 ? [x, y, 0] : [x, y]
  }
}
const hash = (s: string) => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 7)
export { run }

/** Measured values as a movement. It is cut where the values turn around or bend, so that few keyframes follow them. */
export function movement(times: number[], v: number[]): Num {
  if (times[times.length - 1] < times[0]) (times = [...times].reverse()), (v = [...v].reverse())
  const lo = v.reduce((a, b) => Math.min(a, b), Infinity), hi = v.reduce((a, b) => Math.max(a, b), -Infinity), wide = hi - lo
  if (wide < 1e-9 || times.length < 2) return v[0]
  const cut = [times[0]]
  for (let i = 1; i < times.length - 1; i++) {
    const a = v[i] - v[i - 1], b = v[i + 1] - v[i]
    if (Math.abs(b - a) > wide * 0.03 || (a > 0 && b < 0) || (a < 0 && b > 0) || (Math.abs(a) < 1e-9 * wide) !== (Math.abs(b) < 1e-9 * wide)) cut.push(times[i])
  }
  cut.push(times[times.length - 1])
  const step = (times[times.length - 1] - times[0]) / (times.length - 1)
  return new Curve(cut, (t) => {
    const u = Math.max(0, Math.min(times.length - 1, (t - times[0]) / step)), i = Math.min(times.length - 2, Math.floor(u))
    return v[i] + (v[i + 1] - v[i]) * (u - i)
  })
}
