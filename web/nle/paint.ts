// Collects the settings of one item while its effects are translated, then writes them as a look.
import { EASES, PROPS, type Curve as Line, type Key, type Look } from '../look'
import { NODES } from '../nodes'
import type { Outline } from '../outlines'
import { colorsOf, EFFECTS } from '../stylize'
import { at, Curve, join, keysOf, map, type Num } from './model'

const cap = (s: string) => s[0].toUpperCase() + s.slice(1)
export const settingName = (id: string, key: string) => 'fx' + cap(id) + cap(key).replace(/_$/, '')
const clamp = (name: string, v: number) => {
  const p = PROPS[name]
  return Math.max(p.min, Math.min(p.max, Number.isFinite(v) ? v : p.def))
}
const NEAR: Record<string, number> = { x: 0.03, y: 0.03, scale: 0.05, scaleX: 0.05, scaleY: 0.05, rotation: 0.05, anchorX: 0.05, anchorY: 0.05, opacity: 0.3 }
export class Paint {
  private n = new Map<string, Num>()
  /** Color tables and scripts that the person has shown. */
  extra?: (path: string) => { lut: string } | { plug: string; stored: Record<string, string> } | undefined
  s: Record<string, string> = {}
  c: Record<string, Line> = {}
  m: Outline[] = []
  private stack: string[] = []
  private nodes = 0
  /** Shown pixels for each pixel of the item, at its first moment. */
  zoom = 1
  constructor(readonly w: number, readonly h: number, readonly H: number, readonly adjust = false) {}
  has = (name: string) => this.n.has(name)
  get = (name: string): Num => this.n.get(name) ?? PROPS[name].def
  set(name: string, v: Num) {
    if (!PROPS[name]) throw Error('No setting ' + name)
    this.n.set(name, v)
  }
  plus = (name: string, v: Num) => this.set(name, join([this.get(name), v], (a, b) => a + b))
  /** Percent of what is there. */
  times = (name: string, v: Num) => this.set(name, join([this.get(name), v], (a, b) => (a * b) / 100))
  /** Pixels of the item as percent of the height of the frame, which is how lengths are given in effects. */
  tall = (v: Num) => map(v, (px) => (px * this.zoom * 100) / this.H)
  /** Pixels of the item as percent of its own width or height. */
  acrossIt = (v: Num) => map(v, (px) => (px / this.w) * 100)
  downIt = (v: Num) => map(v, (px) => (px / this.h) * 100)
  /** Put an effect on the stack. False when the same one is already there. */
  effect(id: string, set: Record<string, Num> = {}, colors: Record<string, string> = {}): boolean {
    if (this.stack.includes(id) || this.stack.length >= 24) return false
    this.stack.push(id)
    for (const [k, v] of Object.entries(set)) this.set(settingName(id, k), v)
    const known = colorsOf(id).map((c) => c[0])
    for (const [k, v] of Object.entries(colors)) if (known.includes(settingName(id, k))) this.s[settingName(id, k)] = v
    return true
  }
  /** A color node of its own, such as "n1". */
  node(name = ''): string | undefined {
    if (this.nodes >= NODES) return
    const id = 'n' + ++this.nodes
    this.s.nodes = Array.from({ length: this.nodes }, (_, i) => i + 1).join(',')
    if (name) this.s[id + '.name'] = name.slice(0, 40)
    return id
  }
  /** Take the last color node back when nothing was set on it. */
  idle(id: string) {
    const own = id + '.', set = [...this.n].some(([name, v]) => name.startsWith(own) && (typeof v !== 'number' || v !== PROPS[name].def)) || Object.keys(this.s).some((k) => k.startsWith(own) && k !== own + 'name') || Object.keys(this.c).some((k) => k.startsWith(own))
    if (set || id !== 'n' + this.nodes) return false
    for (const name of [...this.n.keys()]) if (name.startsWith(own)) this.n.delete(name)
    delete this.s[own + 'name']
    this.nodes--
    this.s.nodes = Array.from({ length: this.nodes }, (_, i) => i + 1).join(',')
    if (!this.nodes) delete this.s.nodes
    return true
  }
  /** A curve over brightness as a node: `f` takes and gives 0 to 1. */
  tone(f: (v: number) => number, name = '', part: 'm' | 'r' | 'g' | 'b' = 'm'): boolean {
    const id = this.node(name)
    if (!id) return false
    this.c[`${id}.${part}`] = traced(f)
    return true
  }
  /** The same for each color channel on its own. */
  tones(parts: Partial<Record<'m' | 'r' | 'g' | 'b', (v: number) => number>>, name = ''): boolean {
    const own = Object.entries(parts).filter(([, f]) => [0, 0.2, 0.4, 0.6, 0.8, 1].some((x) => Math.abs(f(x) - x) > 0.003)), id = own.length ? this.node(name) : ''
    if (id === undefined) return false
    for (const [part, f] of own) this.c[`${id}.${part}`] = traced(f)
    return true
  }
  private near(name: string) {
    const p = PROPS[name]
    // What is moved over the frame is seen to the pixel.
    return NEAR[name] ?? Math.max(p.step / 2, Math.min(0.2, (p.max - p.min) / 4000))
  }
  /** `frame` is the length of one frame. */
  look(frame = 34): Look {
    const look: Look = {}
    for (const [name, v] of this.n) {
      const p = PROPS[name]
      if (typeof v === 'number') {
        const x = Math.round(clamp(name, v) * 1e4) / 1e4
        if (x !== p.def) (look.v ??= {})[name] = x
        continue
      }
      const keys = keysOf(v, this.near(name), frame).map((k): Key => ({ ...k, v: Math.round(clamp(name, k.v) * 1e4) / 1e4 }))
      if (keys.every((k) => k.v === keys[0].v)) {
        if (keys[0].v !== p.def) (look.v ??= {})[name] = keys[0].v
      } else (look.k ??= {})[name] = keys.slice(0, 20000)
    }
    if (this.stack.length) this.s.fx = this.stack.join(',')
    if (Object.keys(this.s).length) look.s = this.s
    if (Object.keys(this.c).length) look.c = this.c
    if (this.m.length) look.m = this.m
    return look
  }
}
/** Up to 16 points that follow a function closely, more of them where it bends. */
export function traced(f: (v: number) => number): Line {
  const g = (x: number) => Math.max(0, Math.min(1, f(x))), xs = [0, 1]
  while (xs.length < 15) {
    // Halve the piece whose middle lies farthest from a straight line.
    let best = 0, far = 0.002
    for (let i = 0; i < xs.length - 1; i++) {
      const a = xs[i], b = xs[i + 1]
      if (b - a < 0.02) continue
      for (const u of [0.25, 0.5, 0.75]) {
        const d = Math.abs(g(a + (b - a) * u) - (g(a) + (g(b) - g(a)) * u))
        if (d > far) (far = d), (best = i + 1)
      }
    }
    if (!best) break
    xs.splice(best, 0, (xs[best - 1] + xs[best]) / 2)
  }
  return xs.map((x) => [Math.round(x * 1e4) / 1e4, Math.round(g(x) * 1e4) / 1e4])
}
/** Moving outlines and values that are not settings of a look. */
export function movement(v: Num, near: number, frame: number, lo: number, hi: number): number | Key[] {
  const fit = (x: number) => Math.round(Math.max(lo, Math.min(hi, x)) * 1e3) / 1e3
  return typeof v === 'number' ? fit(v) : keysOf(v, near, frame).map((k) => ({ ...k, v: fit(k.v) }))
}
export const still = (v: Num) => at(v, v instanceof Curve ? v.times[0] : 0)
export const knownEase = (e: string) => EASES.some((x) => x[0] === e)
export const hasEffect = (id: string) => Object.hasOwn(EFFECTS, id)
