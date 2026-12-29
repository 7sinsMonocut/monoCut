// The motion graph: the keyframes of the selected item as curves over its time. Keys and their handles
// are dragged here, and a second view shows how fast the value changes instead of the value itself.
import { extra } from './actions'
import { emit } from './bus'
import { el } from './controls'
import { ease, goodHandles, handles, interpolate, mend, PROPS, putKey, value, clampProp, type Ease, type Handles, type Key, type Look } from './look'
import { monitorTime, onFrame, sequence } from './monitor'
import { ClipTarget, CueTarget, LayerTarget, target } from './target'
import { timeOf } from './warp'

/** Ways from one key to the next. Four numbers are the two handles with the whole change as 1, as in CSS. */
export const WAYS: [name: string, way: Ease | Handles][] = [
  ['Linear', 'linear'],
  ['Smooth', 'smooth'],
  ['Strong', [0.7, 0, 0.3, 1]],
  ['Very strong', [0.9, 0, 0.1, 1]],
  ['Ease in', 'in'],
  ['Late start', [0.7, 0, 0.84, 0]],
  ['Ease out', 'out'],
  ['Fast start', [0.16, 1, 0.3, 1]],
  ['Swing back first', [0.36, 0, 0.66, -0.56]],
  ['Overshoot', 'overshoot'],
  ['Swing on both sides', [0.68, -0.6, 0.32, 1.6]],
  ['Bounce', 'bounce'],
  ['Hold', 'hold'],
]
const NS = 'http://www.w3.org/2000/svg'
const LEFT = 58, RIGHT = 14, TOP = 26, BOTTOM = 10, NEAR = 9
/** Keys keep this distance in milliseconds, because closer ones count as the same key. */
const GAP = 10

let shown = false
let mode: 'value' | 'speed' = 'value'
let name = ''
let owner = ''
let chosen = new Set<number>()
/** Part of the item on screen in its own time, or all of it. */
let view: [number, number] | undefined
/** Lowest and highest value on screen. It stands still while something is dragged. */
let scale: [number, number] | undefined
let still = false
let box: { root: HTMLElement; list: HTMLElement; svg: SVGSVGElement; time: HTMLInputElement; value: HTMLInputElement; ways: HTMLElement; modes: HTMLButtonElement[]; empty: HTMLElement } | undefined

const keysOf = (n = name): Key[] => target().look?.k?.[n] ?? []
const label = (n: string) => PROPS[n]?.label ?? n
/** The part of the item's own time that plays. */
function span(): [number, number] {
  const t = target()
  if (t instanceof ClipTarget) return [t.clip.from, t.clip.to]
  if (t instanceof LayerTarget) return [t.layer.from, t.layer.to]
  if (t instanceof CueTarget) return [0, t.cue.endMs - t.cue.startMs]
  return [0, Math.max(1000, sequence().total)]
}
function seek(time: number) {
  const t = target(), [from, to] = span(), at = Math.max(from, Math.min(to, time))
  if (t instanceof ClipTarget) emit('seek', t.clip.at + timeOf(t.clip, at) + (at > from ? 1 : 0))
  else if (t instanceof LayerTarget) emit('seek', t.layer.start + timeOf(t.layer, at) + (at > from ? 1 : 0))
  else if (t instanceof CueTarget) emit('seek', t.cue.startMs + at)
  else emit('seek', at)
}
const bends = (a: Key) => !!a.h || (a.e !== 'hold' && a.e !== 'bounce')

// ---- Where things are on screen ----
interface Frame { w: number; h: number; a: number; b: number; lo: number; hi: number }
let frame: Frame = { w: 1, h: 1, a: 0, b: 1, lo: 0, hi: 1 }
const X = (t: number, f = frame) => LEFT + ((t - f.a) / (f.b - f.a)) * (f.w - LEFT - RIGHT)
const Y = (v: number, f = frame) => f.h - BOTTOM - ((v - f.lo) / (f.hi - f.lo)) * (f.h - TOP - BOTTOM)
const timeAt = (x: number, f = frame) => f.a + ((x - LEFT) / (f.w - LEFT - RIGHT)) * (f.b - f.a)
const valueAt = (y: number, f = frame) => f.lo + ((f.h - BOTTOM - y) / (f.h - TOP - BOTTOM)) * (f.hi - f.lo)
/** Change per second between two keys at a share of the way, seen from inside of the piece. */
function slope(a: Key, b: Key, x: number) {
  const d = 0.002, lo = Math.max(0, Math.min(1 - 2 * d, x - d)), at = (u: number) => interpolate([{ ...a, t: 0 }, { ...b, t: 1e6 }], u * 1e6)
  if (a.e === 'hold' && !a.h) return 0
  return ((at(Math.min(lo + 2 * d, 1 - 1e-9)) - at(lo)) / (2 * d) / (b.t - a.t)) * 1000
}
/** Speed right after a key and right before the next one, as the handles say. */
const speeds = (a: Key, b: Key): [number, number] => {
  const [x1, y1, x2, y2] = handles(a, b), d = (b.t - a.t) / 1000
  return [x1 > 0.001 ? y1 / (x1 * d) : 0, x2 < 0.999 ? -y2 / ((1 - x2) * d) : 0]
}
interface Dot { t: number; v: number; key: number; is: 'key' | 'out' | 'in' }
/** Keys and handles that can be grabbed, or all there are. */
function dots(keys: Key[], every = false): Dot[] {
  const out: Dot[] = []
  keys.forEach((k, i) => {
    const before = keys[i - 1], after = keys[i + 1], on = every || chosen.has(k.t)
    if (mode === 'value') out.push({ t: k.t, v: k.v, key: i, is: 'key' })
    else {
      const right = after && bends(k) ? speeds(k, after)[0] : undefined, left = before && bends(before) ? speeds(before, k)[1] : undefined
      out.push({ t: k.t, v: right ?? left ?? 0, key: i, is: 'key' })
      if (right !== undefined && left !== undefined && Math.abs(right - left) > 1e-6) out.push({ t: k.t, v: left, key: i, is: 'key' })
    }
    if (after && bends(k) && (on || chosen.has(after.t))) {
      const [x1, y1] = handles(k, after)
      out.push({ t: k.t + x1 * (after.t - k.t), v: mode === 'value' ? k.v + y1 : speeds(k, after)[0], key: i, is: 'out' })
    }
    if (before && bends(before) && (on || chosen.has(before.t))) {
      const h = handles(before, k)
      out.push({ t: before.t + h[2] * (k.t - before.t), v: mode === 'value' ? k.v + h[3] : speeds(before, k)[1], key: i, is: 'in' })
    }
  })
  return out
}
/** The curve as points on screen. Pieces are drawn on their own, so a jump stays a jump. */
function trace(keys: Key[], f: Frame, how: 'value' | 'speed'): [number, number][] {
  const out: [number, number][] = [], steps = Math.max(2, Math.round((f.w - LEFT - RIGHT) / 2))
  if (how === 'value') {
    const jumps = keys.flatMap((k, i) => (k.t > f.a && k.t < f.b ? (keys[i - 1]?.e === 'hold' && !keys[i - 1].h ? [k.t - 0.01, k.t] : [k.t]) : []))
    const times = [...Array.from({ length: steps + 1 }, (_, i) => f.a + ((f.b - f.a) * i) / steps), ...(jumps.length < steps ? jumps : [])].sort((p, q) => p - q)
    for (const t of times) out.push([t, interpolate(keys, t)])
    return out
  }
  if (keys[0].t > f.a) out.push([f.a, 0], [keys[0].t, 0])
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i], b = keys[i + 1]
    if (b.t < f.a || a.t > f.b) continue
    const n = Math.max(2, Math.min(240, Math.round(((b.t - a.t) / (f.b - f.a)) * steps)))
    for (let j = 0; j <= n; j++) out.push([a.t + ((b.t - a.t) * j) / n, slope(a, b, j / n)])
  }
  const last = keys[keys.length - 1]
  if (last.t < f.b) out.push([last.t, 0], [f.b, 0])
  return out
}
/** Round steps for a scale. */
function marks(lo: number, hi: number, many: number) {
  const raw = (hi - lo) / Math.max(1, many), p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 5, 10].find((m) => m * p >= raw)! * p, out: number[] = []
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-6; v += step) out.push(Math.abs(v) < step * 1e-6 ? 0 : v)
  return { out, digits: Math.max(0, -Math.floor(Math.log10(step) + 1e-9)) }
}
function svg<K extends keyof SVGElementTagNameMap>(tag: K, at: Record<string, string | number>, ...inside: (Node | string)[]) {
  const node = document.createElementNS(NS, tag)
  for (const [k, v] of Object.entries(at)) node.setAttribute(k, String(v))
  node.append(...inside)
  return node
}
const lineOf = (points: [number, number][], f: Frame) => 'M' + points.map(([t, v]) => `${X(t, f).toFixed(1)} ${Math.max(-1e4, Math.min(1e4, Y(v, f))).toFixed(1)}`).join('L')
/** Room around the lowest and the highest value. */
function around(values: number[], least: number): [number, number] {
  let lo = Infinity, hi = -Infinity
  for (const v of values) (lo = Math.min(lo, v)), (hi = Math.max(hi, v))
  const room = Math.max((hi - lo) * 0.14, least)
  return [lo - room, hi + room]
}

function paint() {
  if (!box || !shown) return
  const { svg: root } = box, t = target(), look = t.look, names = Object.keys(look?.k ?? {})
  if (t.id !== owner) (owner = t.id), (chosen = new Set()), (view = undefined)
  if (!names.includes(name)) (name = names[0] ?? ''), (chosen = new Set()), (scale = undefined)
  const keys = keysOf()
  for (const at of [...chosen]) if (!keys.some((k) => k.t === at)) chosen.delete(at)
  list(names)
  box.empty.hidden = !!name
  box.root.classList.toggle('none', !name)
  const { clientWidth: w, clientHeight: h } = root
  if (!name || w < 80 || h < 50) return root.replaceChildren()
  const [from, to] = span()
  // Keys outside of the part that plays stay within reach.
  const whole: [number, number] = [Math.min(from, ...ends(keys)), Math.max(to, ...ends(keys))]
  const [a, b] = view ?? whole
  frame = { ...frame, w, h, a, b: Math.max(a + 1, b) }
  const line = trace(keys, frame, mode), points = dots(keys), p = PROPS[name]
  // Choosing a key does not change the scale, or it would slip away under the pointer.
  if (!still || !scale) scale = around([...line.map((q) => q[1]), ...(keys.length > 300 ? points : dots(keys, true)).filter((d) => d.t >= a && d.t <= b).map((d) => d.v)], mode === 'value' ? p.step * 4 : p.step * 10)
  ;[frame.lo, frame.hi] = scale
  const out: Node[] = []
  // Outside of the item nothing is seen.
  for (const [p, q] of [[a, from], [to, b]]) if (q > p) out.push(svg('rect', { class: 'off', x: X(p), y: TOP, width: Math.max(0, X(q) - X(p)), height: h - TOP - BOTTOM }))
  const up = marks(frame.lo, frame.hi, (h - TOP - BOTTOM) / 34)
  for (const v of up.out) out.push(svg('line', { class: v === 0 ? 'grid zero' : 'grid', x1: LEFT, x2: w - RIGHT, y1: Y(v), y2: Y(v) }), svg('text', { x: LEFT - 7, y: Y(v) + 4, 'text-anchor': 'end' }, v.toFixed(up.digits)))
  const along = marks((a - from) / 1000, (b - from) / 1000, (w - LEFT - RIGHT) / 76)
  for (const s of along.out) {
    const x = X(s * 1000 + from)
    out.push(svg('line', { class: 'grid', x1: x, x2: x, y1: TOP - 5, y2: h - BOTTOM }))
    if (x < w - 40) out.push(svg('text', { x: x + 4, y: 15 }, s.toFixed(along.digits) + ' s'))
  }
  // The other settings lie behind, each on a scale of its own.
  for (const n of names) {
    if (n === name || !PROPS[n]) continue
    const other = trace(keysOf(n), frame, mode), [lo, hi] = around(other.map((q) => q[1]), PROPS[n].step * 4)
    out.push(svg('path', { class: 'other', d: lineOf(other, { ...frame, lo, hi }) }))
  }
  out.push(svg('path', { class: 'curve', d: lineOf(line, frame) }))
  const seen = points.filter((d) => d.t >= a - 1 && d.t <= b + 1), at = X(t.time)
  for (const d of seen) if (d.is !== 'key') {
    const base = seen.find((k) => k.is === 'key' && k.key === d.key && (mode === 'value' || Math.abs(k.v - d.v) < 1e-6)) ?? { t: keys[d.key].t, v: d.v }
    out.push(svg('line', { class: 'arm', x1: X(base.t), y1: Y(base.v), x2: X(d.t), y2: Y(d.v) }))
  }
  if (at >= LEFT - 1 && at <= w - RIGHT + 1) out.push(svg('line', { class: 'now', x1: at, x2: at, y1: 0, y2: h }), svg('path', { class: 'now', d: `M${at - 6} 0h12l-6 9z` }))
  // Thousands of keys, as the bass of a song makes them, are a curve and not dots.
  if (seen.length <= 700)
    for (const d of seen) {
      const x = X(d.t), y = Y(d.v)
      out.push(d.is === 'key'
        ? svg('rect', { class: chosen.has(keys[d.key].t) ? 'knot on' : 'knot', x: x - 4.5, y: y - 4.5, width: 9, height: 9, transform: `rotate(45 ${x.toFixed(2)} ${y.toFixed(2)})`, 'data-key': d.key })
        : svg('circle', { class: 'grip', cx: x, cy: y, r: 4.5, 'data-grip': d.is, 'data-of': d.key }))
    }
  if (drawn) out.push(svg('rect', { class: 'pick', x: Math.min(drawn[0], drawn[2]), y: Math.min(drawn[1], drawn[3]), width: Math.abs(drawn[2] - drawn[0]), height: Math.abs(drawn[3] - drawn[1]) }))
  root.replaceChildren(...out)
  fields(keys)
}
const ends = (keys: Key[]) => (keys.length ? [keys[0].t, keys[keys.length - 1].t] : [])
function fields(keys: Key[]) {
  const { time, value: input, ways, modes } = box!, list = keys.filter((k) => chosen.has(k.t))
  time.disabled = list.length !== 1
  input.disabled = !list.length
  if (document.activeElement !== time) time.value = list.length === 1 ? ((list[0].t - span()[0]) / 1000).toFixed(3) : ''
  if (document.activeElement !== input) input.value = list.length && list.every((k) => k.v === list[0].v) ? String(Math.round(list[0].v * 1000) / 1000) : ''
  const now = pieces(keys).map((i) => wayOf(keys[i], keys[i + 1]))
  for (const b of ways.children) b.setAttribute('aria-pressed', String(!!now.length && now.every((n) => n === (b as HTMLElement).dataset.way)))
  modes.forEach((b, i) => b.setAttribute('aria-pressed', String((mode === 'value') === !i)))
}
let rows = ''
function list(names: string[]) {
  const t = target(), key = JSON.stringify([names, name])
  if (key !== rows) {
    rows = key
    box!.list.replaceChildren(...names.map((n) => {
      const b = el('button', '', 'graph-row')
      b.append(el('span', label(n)), el('b', ''))
      b.setAttribute('aria-pressed', String(n === name))
      b.onclick = () => ((name = n), (chosen = new Set()), (scale = undefined), paint())
      return b
    }), adder())
  }
  names.forEach((n, i) => {
    const out = box!.list.children[i]?.querySelector('b')
    if (out) out.textContent = Math.round(t.get(n) * 100) / 100 + (PROPS[n]?.unit ?? '')
  })
}
/** Begin with a setting that has no keys yet. */
function adder() {
  const pick = el('select')
  pick.setAttribute('aria-label', 'Animate a setting')
  pick.add(new Option('Animate…', ''))
  pick.onfocus = pick.onpointerdown = () => {
    const look = target().look, picture = target().kind !== 'channel'
    const names = [...new Set([...(picture ? ['x', 'y', 'scale', 'rotation', 'opacity', 'blur', 'exposure', 'saturation'] : []), 'volume', ...Object.keys(look?.v ?? {})])].filter((n) => PROPS[n] && !look?.k?.[n])
    while (pick.options.length > 1) pick.remove(1)
    for (const n of names) pick.add(new Option(label(n), n))
  }
  pick.onchange = () => {
    if (!pick.value) return
    name = pick.value
    chosen = new Set()
    target().toggleKey(name)
  }
  return pick
}

// ---- Changing things ----
/** Pieces between keys that a way is given to: after every chosen key, otherwise the one under the playhead. */
function pieces(keys: Key[]): number[] {
  const last = keys.length - 1
  if (last < 1) return []
  const list = keys.flatMap((k, i) => (chosen.has(k.t) && i < last ? [i] : []))
  if (list.length) return list
  if (chosen.size) return [last - 1]
  return [Math.max(0, Math.min(last - 1, keys.filter((k) => k.t <= target().time + 8).length - 1))]
}
function wayOf(a: Key, b: Key) {
  if (!a.h) return a.e ?? 'smooth'
  const d = b.v - a.v, near = (p: number, q: number) => Math.abs(p - q) < 0.002
  const [x1, y1, x2, y2] = a.h
  return WAYS.find(([, w]) => typeof w !== 'string' && near(w[0], x1) && near(w[2], x2) && near(w[1], d ? y1 / d : w[1]) && near(w[3], d ? 1 + y2 / d : w[3]))?.[0] ?? ''
}
function edit(fn: (keys: Key[], look: Look) => Key[] | void, tag = '') {
  target().change((look) => {
    const keys = look.k?.[name]
    if (!keys) return
    const now = fn(keys, look) ?? keys
    if (now.length) look.k![name] = now
    else delete look.k![name]
  }, tag)
  paint()
}
function give(way: Ease | Handles) {
  edit((keys) => {
    for (const i of pieces(keys)) {
      const k = keys[i], d = keys[i + 1].v - k.v
      if (typeof way === 'string') (k.e = way), delete k.h
      else k.h = [way[0], way[1] * d, way[2], (way[3] - 1) * d]
    }
  })
}
/** Lead the curve through the keys without a corner, and without swinging past them. */
function round() {
  edit((keys) => {
    const steep = (i: number) => (keys[i + 1].v - keys[i].v) / (keys[i + 1].t - keys[i].t), all = chosen.size === 0
    const through = keys.map((_, i) => {
      if (!i || i === keys.length - 1) return 0
      const p = steep(i - 1), q = steep(i)
      return p * q <= 0 ? 0 : (2 * p * q) / (p + q)
    })
    for (let i = 0; i < keys.length - 1; i++) {
      const a = keys[i], b = keys[i + 1], first = all || chosen.has(a.t), last = all || chosen.has(b.t), d = b.t - a.t
      if (!first && !last) continue
      const h = [...handles(a, b)] as Handles
      if (first) (h[0] = 1 / 3), (h[1] = (through[i] * d) / 3)
      if (last) (h[2] = 2 / 3), (h[3] = (-through[i + 1] * d) / 3)
      a.h = h
    }
  })
}
function remove(times: Set<number>) {
  const now = target().get(name)
  target().change((look) => {
    const keys = look.k?.[name]
    if (!keys) return
    const left = keys.filter((k) => !times.has(k.t))
    mend(keys, left)
    if (left.length) look.k![name] = left
    else {
      delete look.k![name]
      ;(look.v ??= {})[name] = now
    }
  })
  chosen = new Set()
  paint()
}
function insert(t: number) {
  const at = Math.max(0, Math.round(t))
  edit((keys, look) => {
    const i = keys.findIndex((k) => k.t > at), a = keys[i - 1], v = value(look, name, at)
    if (a && i > 0 && bends(a)) a.h = handles(a, keys[i])
    putKey(look, name, at, v)
    const made = look.k![name].find((k) => k.t === at)
    if (made && a && !a.h) made.e = a.e
  })
  chosen = new Set([at])
  paint()
}
/** Move the chosen keys. They stay in order and never on top of each other. */
function shifted(from: Key[], times: Set<number>, dt: number, dv: number): { keys: Key[]; times: Set<number> } {
  const on = from.map((k) => times.has(k.t))
  let lo = -Infinity, hi = Infinity
  from.forEach((k, i) => {
    if (!on[i]) return
    lo = Math.max(lo, (i ? (on[i - 1] ? -Infinity : from[i - 1].t + GAP) : 0) - k.t)
    hi = Math.min(hi, (i < from.length - 1 && !on[i + 1] ? from[i + 1].t - GAP : Infinity) - k.t)
  })
  const by = Math.round(Math.max(lo, Math.min(hi, dt))), keys = structuredClone(from), now = new Set<number>()
  keys.forEach((k, i) => {
    if (!on[i]) return
    now.add((k.t += by))
    k.v = clampProp(name, Math.round((k.v + dv) * 1e4) / 1e4)
  })
  return { keys, times: now }
}
let drawn: [number, number, number, number] | undefined
let last = { at: 0, x: 0, y: 0 }
/** The key or handle at a place. A handle that lies on its key gives way to it. */
const under = (keys: Key[], x: number, y: number, reach = NEAR) =>
  dots(keys).map((d) => ({ d, far: Math.hypot(X(d.t) - x, Y(d.v) - y) + (d.is === 'key' ? 0 : 0.5) })).filter((q) => q.far <= reach).sort((p, q) => p.far - q.far)[0]?.d
/** What is drawn is replaced all the time, so only the plane itself takes part in pointer events. */
function hover(e: PointerEvent) {
  if (still || !name) return
  const r = box!.svg.getBoundingClientRect(), y = e.clientY - r.top, d = under(keysOf(), e.clientX - r.left, y)
  box!.svg.style.cursor = y < TOP - 4 ? 'ew-resize' : d ? (d.is === 'key' ? 'move' : 'grab') : ''
}
function press(e: PointerEvent) {
  if (e.button || !name) return
  const root = box!.svg, r = root.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, keys = structuredClone(keysOf())
  root.focus({ preventScroll: true })
  e.preventDefault()
  const twice = e.timeStamp - last.at < 400 && Math.hypot(x - last.x, y - last.y) < 6
  last = { at: twice ? 0 : e.timeStamp, x, y }
  const drag = (move: (x: number, y: number, m: PointerEvent) => void, up?: () => void) => {
    root.setPointerCapture(e.pointerId)
    still = true
    root.onpointermove = (m) => move(m.clientX - r.left, m.clientY - r.top, m)
    root.onpointerup = root.onpointercancel = () => {
      root.onpointermove = root.onpointerup = root.onpointercancel = null
      still = false
      up?.()
      paint()
    }
  }
  if (y < TOP - 4) {
    const go = (x: number) => seek(timeAt(x))
    go(x)
    return drag(go)
  }
  const near = under(keys, x, y, e.pointerType === 'touch' ? 20 : NEAR)
  if (near && near.is !== 'key') return drag((x, y, m) => grip(keys, near, x, y, m))
  if (near) {
    const k = keys[near.key]
    if (!twice && (e.shiftKey || e.ctrlKey || e.metaKey)) {
      if (chosen.has(k.t)) chosen.delete(k.t)
      else chosen.add(k.t)
      return paint()
    }
    if (!chosen.has(k.t)) chosen = new Set([k.t])
    paint()
    const start = new Set(chosen), now = X(target().time)
    let moved = false
    return drag((nx, ny, m) => {
      let dx = nx - x, dy = ny - y
      if (!moved && Math.hypot(dx, dy) < 3) return
      moved = true
      if (m.shiftKey) Math.abs(dx) > Math.abs(dy) ? (dy = 0) : (dx = 0)
      // Stick to the playhead.
      if (!m.altKey && dx && Math.abs(X(k.t) + dx - now) < 6) dx = now - X(k.t)
      const dt = timeAt(LEFT + dx) - frame.a, dv = valueAt(frame.h - BOTTOM + dy) - frame.lo
      if (mode === 'value') {
        const made = shifted(keys, start, dt, dy ? dv : 0)
        chosen = made.times
        edit(() => made.keys, 'graph')
      } else {
        const made = shifted(keys, start, dt, 0)
        if (dy) made.keys.forEach((q, i) => {
          if (!start.has(keys[i].t)) return
          const before = made.keys[i - 1], after = made.keys[i + 1]
          if (after && bends(q)) pace(q, after, 'out', speeds(q, after)[0] + dv)
          if (before && bends(before)) pace(before, q, 'in', speeds(before, q)[1] + dv)
        })
        chosen = made.times
        edit(() => made.keys, 'graph')
      }
    }, () => twice && !moved && remove(new Set([k.t])))
  }
  if (twice) return insert(timeAt(x))
  const kept = e.shiftKey ? new Set(chosen) : new Set<number>()
  chosen = kept
  paint()
  drag((nx, ny) => {
    drawn = [x, y, nx, ny]
    const [l, r2, u, d] = [Math.min(x, nx), Math.max(x, nx), Math.min(y, ny), Math.max(y, ny)]
    chosen = new Set([...kept, ...dots(keys).filter((q) => q.is === 'key' && X(q.t) >= l && X(q.t) <= r2 && Y(q.v) >= u && Y(q.v) <= d).map((q) => q.t)])
    paint()
  }, () => (drawn = undefined))
}
/** Speed at one end of a piece, with the handle as long as it is. */
function pace(a: Key, b: Key, side: 'out' | 'in', speed: number) {
  const h = [...handles(a, b)] as Handles, d = (b.t - a.t) / 1000
  if (side === 'out') (h[0] = Math.max(0.01, h[0])), (h[1] = speed * h[0] * d)
  else (h[2] = Math.min(0.99, h[2])), (h[3] = -speed * (1 - h[2]) * d)
  a.h = h
}
function grip(from: Key[], d: Dot, x: number, y: number, m: PointerEvent) {
  const keys = structuredClone(from), out = d.is === 'out', i = out ? d.key : d.key - 1, a = keys[i], b = keys[i + 1], h = [...handles(a, b)] as Handles
  const u = Math.max(0, Math.min(1, (timeAt(x) - a.t) / (b.t - a.t))), v = valueAt(y), key = out ? a : b
  // A key without a corner keeps none, unless Alt is held.
  const other = out ? keys[i - 1] : keys[i + 2] && b, end = out ? a : keys[i + 2], old = speeds(from[i], from[i + 1])[out ? 0 : 1]
  const joined = !m.altKey && other?.h && end && Math.abs(speeds(other, end)[out ? 1 : 0] - old) <= Math.max(1e-6, Math.abs(old) * 0.02)
  if (mode === 'value') {
    const dv = m.shiftKey ? 0 : v - key.v
    if (out) (h[0] = u), (h[1] = dv)
    else (h[2] = u), (h[3] = dv)
    a.h = h
  } else {
    if (out) h[0] = Math.max(0.01, u)
    else h[2] = Math.min(0.99, u)
    a.h = h
    pace(a, b, d.is as 'out' | 'in', m.shiftKey ? 0 : v)
  }
  a.h = a.h!.map((n) => Math.round(n * 1e5) / 1e5) as Handles
  if (joined) pace(other!, end!, out ? 'in' : 'out', speeds(a, b)[out ? 0 : 1])
  if (goodHandles(a.h)) edit(() => keys, 'graph')
}
function wheel(e: WheelEvent) {
  if (!name) return
  e.preventDefault()
  const r = box!.svg.getBoundingClientRect(), at = timeAt(e.clientX - r.left), [lo, hi] = [frame.a, frame.b], by = (e.deltaY || e.deltaX) * (e.deltaMode ? 24 : 1)
  if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
    const step = (by / 600) * (hi - lo)
    view = [lo + step, hi + step]
  } else {
    const k = Math.exp(by / 500), [from, to] = span()
    view = [at - (at - lo) * k, at + (hi - at) * k]
    if (view[1] - view[0] < 40) return
    // Far enough out is all of it again.
    if (view[0] <= from && view[1] >= to) view = undefined
  }
  paint()
}
function typed(e: KeyboardEvent) {
  const key = e.key.toLowerCase(), ctrl = e.ctrlKey || e.metaKey
  if ((e.target as Element).matches('input, select')) return
  if (key === 'delete' || key === 'backspace') {
    // With a key chosen this is about the key and never about the clip.
    if (chosen.size) remove(new Set(chosen))
  } else if (ctrl && key === 'a') {
    chosen = new Set(keysOf().map((k) => k.t))
    paint()
  } else return
  e.preventDefault()
  e.stopPropagation()
}

/** The small picture of a way on its button. */
function icon(way: Ease | Handles) {
  const at = (u: number) => (typeof way === 'string' ? ease(u, way) : interpolate([{ t: 0, v: 0, h: [way[0], way[1], way[2], way[3] - 1] }, { t: 1000, v: 1 }], u * 1000))
  const d = 'M' + Array.from({ length: 41 }, (_, i) => `${(3 + (i / 40) * 18).toFixed(1)} ${(19 - at(i === 40 ? 1 : (i / 40) * 0.9999) * 14).toFixed(1)}`).join('L')
  return svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, svg('path', { d }))
}
function build(root: HTMLElement) {
  const head = el('div', '', 'graph-head'), body = el('div', '', 'graph-body'), side = el('div', '', 'graph-list'), modes = el('div', '', 'seg'), ways = el('div', '', 'graph-ways'), plane = svg('svg', { tabindex: 0, class: 'graph-plane', role: 'application', 'aria-label': 'Curve of the keyframes' })
  const tool = (text: string, title: string, click: () => void) => {
    const b = el('button', text, 'subtle')
    b.title = title
    b.onclick = click
    return b
  }
  const both = [
    tool('Value', 'The value over time', () => ((mode = 'value'), (scale = undefined), paint())),
    tool('Speed', 'How fast the value changes', () => ((mode = 'speed'), (scale = undefined), paint())),
  ]
  modes.append(...both)
  for (const [title, way] of WAYS) {
    const b = tool('', title + ', from the chosen key to the next', () => give(way))
    b.className = 'icon'
    b.dataset.way = typeof way === 'string' ? way : title
    b.setAttribute('aria-label', title)
    b.append(icon(way))
    ways.append(b)
  }
  const number = (name: string, set: (v: number) => void) => {
    const l = el('label', '', 'mini'), input = el('input')
    Object.assign(input, { type: 'number', step: 'any' })
    input.setAttribute('aria-label', name)
    input.onchange = () => {
      if (input.value && Number.isFinite(input.valueAsNumber)) set(input.valueAsNumber)
      input.blur()
    }
    l.append(el('span', name.split(' ').pop()![0].toUpperCase() + name.split(' ').pop()!.slice(1)), input)
    return { l, input }
  }
  const time = number('Key time', (v) => {
    const keys = keysOf(), k = keys.find((q) => chosen.has(q.t))
    if (!k) return
    const made = shifted(keys, chosen, span()[0] + v * 1000 - k.t, 0)
    chosen = made.times
    edit(() => made.keys)
  })
  const amount = number('Key value', (v) => edit((keys) => keys.forEach((k) => chosen.has(k.t) && (k.v = clampProp(name, v)))))
  const close = tool('×', 'Back to the timeline', () => open(false))
  close.setAttribute('aria-label', 'Close the motion graph')
  head.append(modes, ways, tool('Round', 'Lead the curve through the keys without corners. Works on the chosen keys, or on all of them.', round), time.l, amount.l, tool('Show all', 'Show the whole item again', () => ((view = scale = undefined), paint())), close)
  const empty = el('p', '', 'graph-empty')
  empty.textContent = 'Nothing moves here yet. Pick a setting under Animate…, or click the diamond beside a setting on the right. Then change it at another time.'
  const stage = el('div', '', 'graph-stage')
  stage.append(plane, empty)
  body.append(side, stage)
  root.replaceChildren(head, body)
  plane.addEventListener('pointerdown', press)
  plane.addEventListener('pointermove', hover)
  plane.addEventListener('wheel', wheel, { passive: false })
  root.addEventListener('keydown', typed)
  // The timeline under it must not react to what happens here.
  for (const kind of ['click', 'dblclick', 'contextmenu'] as const) root.addEventListener(kind, (e) => e.stopPropagation())
  new ResizeObserver(() => paint()).observe(plane)
  box = { root, list: side, svg: plane, time: time.input, value: amount.input, ways, modes: both, empty }
  rows = ''
}
function open(on: boolean) {
  shown = on
  graphPanel()
}
/** Called after every render of the editor. */
export function graphPanel() {
  const root = document.querySelector<HTMLElement>('#graph')
  if (!root) return void (box = undefined)
  if (shown && box?.root !== root) build(root)
  root.hidden = !shown
  document.querySelector('#graph-button')?.setAttribute('aria-pressed', String(shown))
  if (shown) paint()
}
extra.graph = () => open(!shown)
/** Two panels cannot lie over the tracks. */
export const closeGraph = () => shown && open(false)
let was = -1
onFrame(() => {
  const now = monitorTime()
  if (!shown || now === was) return
  was = now
  paint()
})
