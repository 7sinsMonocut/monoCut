// The contents of a shape layer in After Effects as the steps of a drawing. Both read their lists from the
// top, so groups, lines, colors and the steps that change lines keep their places.
import { at, Curve, join, map, type Line, type Moment, type Num, type Raw } from './model'
import { Group, groupOf, nums, share, valuesOf, type Chunk, type Part, type Values } from './rifx'

/** What a number of the menu "blend mode" of a color means. The same row as for layers, without the ones that need layers. */
const BLENDS: Record<number, string> = { 3: 'darken', 4: 'multiply', 5: 'color-burn', 6: 'color-burn', 7: 'darken', 9: 'lighten', 10: 'screen', 11: 'color-dodge', 12: 'lighter', 13: 'lighten', 15: 'overlay', 16: 'soft-light', 17: 'hard-light', 18: 'hard-light', 19: 'hard-light', 20: 'hard-light', 21: 'hard-light', 23: 'difference', 24: 'exclusion', 26: 'hue', 27: 'saturation', 28: 'color', 29: 'luminosity' }
export const hex = (r: number, g: number, b: number) => '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')

/** The states of a value with keys, close enough together that the ways between them are straight. */
export function moments<T>(v: Values | undefined, all: T[], mix: (a: T, b: T, u: number) => T): Moment<T>[] {
  if (!all.length) return []
  const keys = v?.keys ?? []
  if (keys.length < 2 || all.length < 2) return [{ t: 0, v: all[0] }]
  const out: Moment<T>[] = [], n = Math.min(keys.length, all.length)
  for (let i = 0; i < n - 1; i++) {
    const a = keys[i], b = keys[i + 1]
    out.push({ t: a.t, v: all[i], ...(a.hold && { hold: true }) })
    if (a.hold || (a.linear[1] && b.linear[0])) continue
    const go = (t0: number, u0: number, t1: number, u1: number, deep: number) => {
      const mid = (t0 + t1) / 2, u = share(v!, mid).u
      if (deep >= 6 || t1 - t0 < 24 || (deep > 1 && Math.abs(u - (u0 + u1) / 2) < 0.004)) return
      go(t0, u0, mid, u, deep + 1)
      out.push({ t: mid, v: mix(all[i], all[i + 1], u) })
      go(mid, u, t1, u1, deep + 1)
    }
    go(a.t, 0, b.t, 1, 0)
  }
  out.push({ t: keys[n - 1].t, v: all[n - 1] })
  return out
}
export const mixed = (a: number[], b: number[], u: number) => (a.length === b.length ? a.map((v, i) => v + (b[i] - v) * u) : a)
const tone = (g: Group, match: string, usual: string, told: Told): string | Moment<string>[] => {
  const part = g.find(match), v = part && valuesOf(part)
  if (!v) return usual
  const own = (q: number[]) => (q.length >= 4 ? hex(q[1], q[2], q[3]) : usual), ruled = v.script ? told.script(v, part) : undefined
  if (ruled?.length === 4) {
    const times = [...new Set(ruled.flatMap((n) => (n instanceof Curve ? n.times : [])))].sort((a, b) => a - b).slice(0, 2000)
    return times.length ? times.map((t) => ({ t, v: own(ruled.map((n) => at(n, t))) })) : own(ruled.map((n) => at(n)))
  }
  if (v.keys.length < 2) return own(v.keys[0]?.v ?? v.v)
  return moments(v, v.keys.map((k) => k.v), mixed).map((m) => ({ ...m, v: own(m.v) }))
}

/** The line in a chunk: six numbers a point. `w` and `h` turn shares of a layer into pixels. */
export function lineIn(shape: Chunk, w = 1, h = 1): { p: number[]; closed: boolean } {
  const head = shape.one('shph'), items = shape.one(':list')?.one('ldat')
  if (!head || head.size < 20 || !items) return { p: [], closed: true }
  const flags = head.view.getUint8(3), [l, t, r, b] = flags & 1 ? [4, 8, 12, 16].map((at) => head.view.getFloat32(at)) : [0, 0, 1, 1]
  const d = items.view, n = Math.floor(items.size / 24), x = (i: number) => (l + d.getFloat32(i * 8) * (r - l)) * w, y = (i: number) => (t + d.getFloat32(i * 8 + 4) * (b - t)) * h, p: number[] = []
  // Each point is followed by its handle and by the handle in front of the next one.
  for (let i = 0; i < n; i++) {
    const own = i * 3, before = ((i + n - 1) % n) * 3 + 2
    p.push(x(own), y(own), x(before) - x(own), y(before) - y(own), x(own + 1) - x(own), y(own + 1) - y(own))
  }
  const closed = (flags & 8) === 0
  if (!closed && n) p.splice(2, 2, 0, 0), p.splice(-2, 2, 0, 0)
  return { p, closed }
}
/** The line of a mask or a drawn shape over time. */
export function linesOf(part: Part | undefined, w = 1, h = 1): { lines: Moment<number[]>[]; closed: boolean } | undefined {
  const box = part?.body.find((c) => c.id === ':om-s'), all = box?.one(':omks')?.all(':shap').map((s) => lineIn(s, w, h)) ?? []
  if (!part || !all.length) return
  return { lines: moments(valuesOf(part), all.map((l) => l.p), mixed), closed: all[0].closed }
}
export const asLine = (p: number[], closed = true): Line => ({ closed, points: Array.from({ length: p.length / 6 }, (_, i) => ({ x: p[i * 6], y: p[i * 6 + 1], in: [p[i * 6 + 2], p[i * 6 + 3]], out: [p[i * 6 + 4], p[i * 6 + 5]] })) })

/** The colors of a gradient: five numbers for every stop. */
function stopsIn(xml: string): number[] {
  const rows = (name: string) => [...xml.matchAll(new RegExp(`<key>${name}</key>\\s*<array>([\\s\\S]*?)</array>`, 'g'))].map((m) => [...m[1].matchAll(/<float>([^<]*)<\/float>/g)].map((n) => Number(n[1]) || 0))
  /** Stops with the moment between two of them that is not in the middle. */
  const spread = (list: number[][]) => {
    list.sort((a, b) => a[0] - b[0])
    return list.flatMap((s, i) => {
      const next = list[i + 1], own = [s[0], ...s.slice(2)]
      if (!next || Math.abs(s[1] - 0.5) < 0.005) return [own]
      const half = [s[0] + (next[0] - s[0]) * s[1], ...s.slice(2).map((v, k) => (v + next[k + 2]) / 2)]
      return [own, half]
    })
  }
  const colors = spread(rows('Stops Color').filter((r) => r.length >= 5)), alphas = spread(rows('Stops Alpha').filter((r) => r.length >= 3))
  if (!colors.length) return [0, 1, 1, 1, 1, 1, 0, 0, 0, 1]
  const read = (list: number[][], x: number, k: number) => {
    let i = 0
    while (i < list.length - 1 && list[i + 1][0] <= x) i++
    const a = list[i], b = list[i + 1]
    return !b || x <= a[0] ? a[k] : a[k] + (b[k] - a[k]) * ((x - a[0]) / (b[0] - a[0] || 1))
  }
  const places = [...new Set([...colors, ...alphas].map((s) => s[0]))].sort((a, b) => a - b)
  return places.slice(0, 200).flatMap((x) => [x, read(colors, x, 1), read(colors, x, 2), read(colors, x, 3), alphas.length ? read(alphas, x, 1) : 1])
}

const stopsOf = (part: Part | undefined) => part?.body.find((c) => c.id === ':GCst')?.one(':GCky')?.all('Utf8').map((c) => stopsIn(c.text)) ?? []
/** The first and the last color of a gradient, and how many it has. */
export function ends(part: Part): { from: string; to: string; many: number } | undefined {
  const s = stopsOf(part)[0], tone = (i: number) => hex(s[i + 1] * 255, s[i + 2] * 255, s[i + 3] * 255)
  return s && { from: tone(0), to: tone(s.length - 5), many: s.length / 5 }
}

export interface Told { lost: Set<string>; close: Set<string>; script(values: Values, part: Part): Num[] | undefined }
/** The numbers of a value, with its expression if that can be read. */
export function numbers(g: Group, match: string, usual: number[], told: Told): Num[] {
  const part = g.find(match), v = part && valuesOf(part)
  if (!part || !v) return usual
  const own = (v.script && told.script(v, part)) || nums(v)
  return usual.map((u, i) => own[i] ?? u)
}
const one = (g: Group, match: string, usual: number, told: Told) => numbers(g, match, [usual], told)[0]
const still = (v: Num) => at(v)
/** Leave out what is as usual, so that projects stay small. */
const put = (out: Record<string, unknown>, name: string, v: Num, usual: number) => {
  if (v instanceof Curve || Math.abs(v - usual) > 1e-9) out[name] = v
}
function place(g: Group, told: Told, name: 'ADBE Vector ' | 'ADBE Vector Repeater ') {
  const out: Record<string, unknown> = {}, two = (match: string, usual: number, a: string, b: string) => numbers(g, name + match, [usual, usual], told).forEach((v, i) => put(out, i ? b : a, v, usual))
  two('Anchor', 0, 'ax', 'ay')
  two('Position', 0, 'x', 'y')
  two('Scale', 100, 'sx', 'sy')
  put(out, 'turn', one(g, name + 'Rotation', 0, told), 0)
  return out
}
function color(g: Group, told: Told, kind: 'Fill' | 'Stroke', gradient: boolean) {
  const out: Record<string, unknown> = {}
  put(out, 'alpha', one(g, `ADBE Vector ${kind} Opacity`, 100, told), 100)
  if (still(one(g, 'ADBE Vector Composite Order', 1, told)) === 2) out.over = true
  const mode = still(one(g, 'ADBE Vector Blend Mode', 1, told))
  if (mode > 1 && BLENDS[mode]) out.blend = BLENDS[mode]
  if (!gradient) out.color = tone(g, `ADBE Vector ${kind} Color`, kind === 'Fill' ? '#ff0000' : '#ffffff', told)
  else {
    const [x1, y1] = numbers(g, 'ADBE Vector Grad Start Pt', [0, 0], told), [x2, y2] = numbers(g, 'ADBE Vector Grad End Pt', [100, 0], told), part = g.find('ADBE Vector Grad Colors')
    const all = stopsOf(part), grad: Record<string, unknown> = { x1, y1, x2, y2, stops: all.length ? moments(valuesOf(part!), all, mixed) : [{ t: 0, v: [0, 1, 1, 1, 1, 1, 0, 0, 0, 1] }] }
    if (still(one(g, 'ADBE Vector Grad Type', 1, told)) === 2) {
      grad.round = true
      put(grad, 'high', one(g, 'ADBE Vector Grad HiLite Length', 0, told), 0)
      put(grad, 'highTurn', one(g, 'ADBE Vector Grad HiLite Angle', 0, told), 0)
    }
    out.grad = grad
  }
  return out
}
export function vectors(root: Group, told: Told, deep = 0): Raw[] {
  const out: Raw[] = []
  if (deep > 38) return out
  for (const part of root.parts) {
    const g = groupOf(part), kind = part.match.replace(/^ADBE Vector (Shape - |Graphic - |Filter - |)/, ''), made: Record<string, unknown> = {}, n = (match: string, usual: number) => one(g, 'ADBE Vector ' + match, usual, told)
    const spot = (match: string) => numbers(g, 'ADBE Vector ' + match, [0, 0], told).forEach((v, i) => put(made, i ? 'y' : 'x', v, 0))
    const back = () => still(n('Shape Direction', 1)) === 3 && (made.back = true)
    if (part.match === 'ADBE Vector Group') {
      const move = g.sub('ADBE Vector Transform Group'), mode = still(n('Blend Mode', 1))
      Object.assign(made, { is: 'group' }, place(move, told, 'ADBE Vector '))
      put(made, 'skew', map(one(move, 'ADBE Vector Skew', 0, told), (v) => Math.max(-89, Math.min(89, v))), 0)
      if (made.skew !== undefined) put(made, 'axis', one(move, 'ADBE Vector Skew Axis', 0, told), 0)
      put(made, 'alpha', one(move, 'ADBE Vector Group Opacity', 100, told), 100)
      if (mode > 1 && BLENDS[mode]) made.blend = BLENDS[mode]
      made.list = vectors(g.sub('ADBE Vectors Group'), told, deep + 1)
    } else if (kind === 'Group') {
      const own = linesOf(g.find('ADBE Vector Shape'))
      if (!own || !own.lines[0].v.length) continue
      Object.assign(made, { is: 'path', lines: own.lines.filter((l) => l.v.length) }, !own.closed && { open: true })
      if (still(n('Shape Direction', 1)) === 3) made.lines = own.lines.map((l) => ({ ...l, v: turned(l.v, own.closed) }))
      if (g.value('ADBE Vector Shape')?.script) told.lost.add('an expression on a drawn line')
    } else if (kind === 'Rect') {
      const [w, h] = numbers(g, 'ADBE Vector Rect Size', [100, 100], told)
      Object.assign(made, { is: 'rect', w, h })
      spot('Rect Position')
      put(made, 'round', n('Rect Roundness', 0), 0)
      back()
    } else if (kind === 'Ellipse') {
      const [w, h] = numbers(g, 'ADBE Vector Ellipse Size', [100, 100], told)
      Object.assign(made, { is: 'ellipse', w, h })
      spot('Ellipse Position')
      back()
    } else if (kind === 'Star') {
      Object.assign(made, { is: 'star', points: n('Star Points', 5), outer: n('Star Outer Radius', 100) })
      spot('Star Position')
      put(made, 'turn', n('Star Rotation', 0), 0)
      put(made, 'outerRound', n('Star Outer Roundess', 0), 0)
      if (still(n('Star Type', 1)) !== 2) {
        made.inner = n('Star Inner Radius', 50)
        put(made, 'innerRound', n('Star Inner Roundess', 0), 0)
      }
      back()
    } else if (kind === 'Fill' || kind === 'G-Fill') {
      Object.assign(made, { is: 'fill' }, color(g, told, 'Fill', kind[0] === 'G'))
      if (still(n('Fill Rule', 1)) === 2) made.even = true
    } else if (kind === 'Stroke' || kind === 'G-Stroke') {
      Object.assign(made, { is: 'stroke' }, color(g, told, 'Stroke', kind[0] === 'G'))
      made.width = n('Stroke Width', 2)
      const cap = still(n('Stroke Line Cap', 1)), corner = still(n('Stroke Line Join', 1)), dashes = g.sub('ADBE Vector Stroke Dashes')
      if (cap !== 2) made.cap = cap === 3 ? 'square' : 'butt'
      if (corner !== 2) made.join = corner === 3 ? 'bevel' : 'miter'
      if (corner === 1) put(made, 'miter', n('Stroke Miter Limit', 4), 4)
      const dash: Num[] = []
      for (const k of [1, 2, 3]) {
        const own = dashes.find(`ADBE Vector Stroke Dash ${k}`)
        if (!own || !(own.body.some((c) => c.id === ':tdbs') && (valuesOf(own)!.flags & 1))) continue
        const long = one(dashes, `ADBE Vector Stroke Dash ${k}`, 10, told), gap = dashes.find(`ADBE Vector Stroke Gap ${k}`)
        dash.push(long, gap && (valuesOf(gap)?.flags ?? 0) & 1 ? one(dashes, `ADBE Vector Stroke Gap ${k}`, 10, told) : long)
      }
      if (dash.length) {
        made.dash = dash
        put(made, 'shift', one(dashes, 'ADBE Vector Stroke Offset', 0, told), 0)
      }
      const taper = g.sub('ADBE Vector Stroke Taper'), wave = g.sub('ADBE Vector Stroke Wave')
      if (['Start Length', 'End Length'].some((k) => still(one(taper, 'ADBE Vector Taper ' + k, 0, told)) > 0)) told.lost.add('lines that get thinner at their ends')
      if (still(one(wave, 'ADBE Vector Taper Wave Amount', 0, told)) > 0) told.lost.add('waves in the width of a line')
    } else if (kind === 'Trim') {
      made.is = 'trim'
      put(made, 'from', n('Trim Start', 0), 0)
      put(made, 'to', n('Trim End', 100), 100)
      put(made, 'shift', n('Trim Offset', 0), 0)
      if (still(n('Trim Type', 1)) === 2) made.apart = true
    } else if (kind === 'Repeater') {
      const move = g.sub('ADBE Vector Repeater Transform')
      Object.assign(made, { is: 'repeat', count: n('Repeater Copies', 1) }, place(move, told, 'ADBE Vector Repeater '))
      // Here nothing said means a step to the side.
      made.x ??= 0
      put(made, 'offset', n('Repeater Offset', 0), 0)
      put(made, 'alpha1', one(move, 'ADBE Vector Repeater Opacity 1', 100, told), 100)
      put(made, 'alpha2', one(move, 'ADBE Vector Repeater Opacity 2', 100, told), 100)
      if (still(n('Repeater Order', 1)) === 2) made.over = true
    } else if (kind === 'Merge') Object.assign(made, { is: 'join', how: ['merge', 'add', 'subtract', 'intersect', 'exclude'][still(n('Merge Type', 1)) - 1] ?? 'merge' })
    else if (kind === 'RC') Object.assign(made, { is: 'corners', by: n('RoundCorner Radius', 10) })
    else if (kind === 'Offset') {
      Object.assign(made, { is: 'grow', by: n('Offset Amount', 10) })
      if (still(n('Offset Copies', 1)) > 1) told.lost.add('copies of a widened line')
    } else if (kind === 'PB') Object.assign(made, { is: 'pucker', by: n('PuckerBloat Amount', 10) })
    else if (kind === 'Zigzag') Object.assign(made, { is: 'zigzag', by: n('Zigzag Size', 5), many: map(n('Zigzag Detail', 10), (v) => Math.max(0, v)) }, still(n('Zigzag Points', 1)) === 2 && { smooth: true })
    else if (kind === 'Twist') {
      Object.assign(made, { is: 'twist', by: n('Twist Angle', 10) })
      spot('Twist Center')
      told.close.add('twisted lines')
    } else if (kind === 'Roughen') {
      Object.assign(made, { is: 'wiggle', by: n('Roughen Size', 10), many: map(n('Roughen Detail', 10), (v) => Math.max(0, Math.min(50, v))), speed: n('Temporal Freq', 2), seed: still(n('Random Seed', 0)) }, still(n('Roughen Points', 1)) === 2 && { smooth: true })
      told.close.add('trembling lines have another chance')
    } else {
      if (kind === 'Wiggler') told.lost.add('trembling groups')
      continue
    }
    if (g.name) made.name = g.name.slice(0, 200)
    // The eye of an item.
    if (!g.on) made.off = true
    out.push(made as unknown as Raw)
  }
  return out
}
function turned(p: number[], closed: boolean) {
  const out: number[] = []
  for (let i = p.length - 6; i >= 0; i -= 6) out.push(p[i], p[i + 1], p[i + 4], p[i + 5], p[i + 2], p[i + 3])
  return closed ? [...out.slice(-6), ...out.slice(0, -6)] : out
}
/** Whether a value stays the same. */
export const rests = (v: Num) => typeof v === 'number' || v.times.every((t) => Math.abs(v.at(t) - v.at(v.times[0])) < 1e-6)
export const sum = (a: Num, b: Num) => join([a, b], (x, y) => x + y)
