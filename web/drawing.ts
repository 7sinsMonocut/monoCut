// Drawings: groups of lines with their colors, and steps that change the lines on the way, such as a line
// that draws itself or a repeater. Everything may move over time. The list of a group is read from the top:
// a color paints all lines above it, and what stands higher lies in front.
import { goodHandles, interpolate, type Ease, type Key } from './look'
import { lineAt, type OutlineAt } from './outlines'

export type Value = number | Key[]
export type Tone = string | { t: number; c: string; e?: Ease }[]
/** Stops one after another: place from 0 to 1, red, green, blue and strength from 0 to 1. */
export interface Stops { t: number; p: number[]; e?: Ease }
export interface Gradient<V = Value, G = Stops[]> { round?: true; x1: V; y1: V; x2: V; y2: V; high?: V; highTurn?: V; stops: G }
interface Named { name?: string; off?: true }
interface Painted<V, C, G> { color?: C; grad?: Gradient<V, G>; alpha?: V; blend?: string; over?: true }
/** A step of a drawing. V is a number that may move, C a color, P a line and G the colors of a gradient. */
export type Step<V = Value, C = Tone, P = OutlineAt[], G = Stops[]> = Named &
  (
    | { is: 'group'; list: Step<V, C, P, G>[]; x?: V; y?: V; ax?: V; ay?: V; sx?: V; sy?: V; turn?: V; skew?: V; axis?: V; alpha?: V; blend?: string }
    | { is: 'path'; lines: P; open?: true }
    | { is: 'rect'; x?: V; y?: V; w: V; h: V; round?: V; back?: true }
    | { is: 'ellipse'; x?: V; y?: V; w: V; h: V; back?: true }
    | { is: 'star'; x?: V; y?: V; points: V; outer: V; inner?: V; outerRound?: V; innerRound?: V; turn?: V; back?: true }
    | ({ is: 'fill'; even?: true } & Painted<V, C, G>)
    | ({ is: 'stroke'; width?: V; cap?: 'butt' | 'square'; join?: 'miter' | 'bevel'; miter?: V; dash?: V[]; shift?: V } & Painted<V, C, G>)
    | { is: 'trim'; from?: V; to?: V; shift?: V; apart?: true }
    | { is: 'repeat'; count: V; offset?: V; x?: V; y?: V; ax?: V; ay?: V; sx?: V; sy?: V; turn?: V; alpha1?: V; alpha2?: V; over?: true }
    | { is: 'join'; how: 'merge' | 'add' | 'subtract' | 'intersect' | 'exclude' }
    | { is: 'corners'; by: V }
    | { is: 'grow'; by: V }
    | { is: 'pucker'; by: V }
    | { is: 'zigzag'; by: V; many: V; smooth?: true }
    | { is: 'twist'; by: V; x?: V; y?: V }
    | { is: 'wiggle'; by: V; many: V; speed?: V; smooth?: true; seed?: number }
  )
export interface Drawing {
  /** The part of the drawing that the item shows: left, top, width and height in its own units. */
  box: [number, number, number, number]
  list: Step[]
}
export const KINDS: Record<Step['is'], string> = { group: 'Group', path: 'Line', rect: 'Rectangle', ellipse: 'Ellipse', star: 'Star', fill: 'Fill', stroke: 'Outline', trim: 'Draw on', repeat: 'Repeat', join: 'Join lines', corners: 'Round corners', grow: 'Grow', pucker: 'Pull in or bloat', zigzag: 'Zigzag', twist: 'Twist', wiggle: 'Wiggle' }
/** Numbers of each kind: name, label, lowest, highest, usual. */
export const FIELDS: Partial<Record<Step['is'], [string, string, number, number, number][]>> = {
  group: [['x', 'X', -1e5, 1e5, 0], ['y', 'Y', -1e5, 1e5, 0], ['ax', 'Turning point X', -1e5, 1e5, 0], ['ay', 'Turning point Y', -1e5, 1e5, 0], ['sx', 'Width %', -1e5, 1e5, 100], ['sy', 'Height %', -1e5, 1e5, 100], ['turn', 'Turn', -1e6, 1e6, 0], ['skew', 'Slant', -89, 89, 0], ['axis', 'Slant direction', -1e6, 1e6, 0], ['alpha', 'Opacity', 0, 100, 100]],
  rect: [['x', 'X', -1e5, 1e5, 0], ['y', 'Y', -1e5, 1e5, 0], ['w', 'Width', 0, 1e5, 100], ['h', 'Height', 0, 1e5, 100], ['round', 'Corners', 0, 1e5, 0]],
  ellipse: [['x', 'X', -1e5, 1e5, 0], ['y', 'Y', -1e5, 1e5, 0], ['w', 'Width', 0, 1e5, 100], ['h', 'Height', 0, 1e5, 100]],
  star: [['x', 'X', -1e5, 1e5, 0], ['y', 'Y', -1e5, 1e5, 0], ['points', 'Points', 3, 1000, 5], ['outer', 'Radius', 0, 1e5, 100], ['inner', 'Inner radius', 0, 1e5, 50], ['outerRound', 'Roundness', -1000, 1000, 0], ['innerRound', 'Inner roundness', -1000, 1000, 0], ['turn', 'Turn', -1e6, 1e6, 0]],
  fill: [['alpha', 'Opacity', 0, 100, 100]],
  stroke: [['width', 'Width', 0, 1e4, 2], ['alpha', 'Opacity', 0, 100, 100], ['miter', 'Longest corner', 1, 1000, 4], ['shift', 'Dash start', -1e6, 1e6, 0]],
  trim: [['from', 'From %', 0, 100, 0], ['to', 'To %', 0, 100, 100], ['shift', 'Shift', -1e6, 1e6, 0]],
  repeat: [['count', 'Copies', 0, 1000, 3], ['offset', 'First', -1000, 1000, 0], ['x', 'X', -1e5, 1e5, 100], ['y', 'Y', -1e5, 1e5, 0], ['ax', 'Turning point X', -1e5, 1e5, 0], ['ay', 'Turning point Y', -1e5, 1e5, 0], ['sx', 'Width %', -1e5, 1e5, 100], ['sy', 'Height %', -1e5, 1e5, 100], ['turn', 'Turn', -1e6, 1e6, 0], ['alpha1', 'First opacity', 0, 100, 100], ['alpha2', 'Last opacity', 0, 100, 100]],
  corners: [['by', 'Radius', 0, 1e5, 10]],
  grow: [['by', 'Amount', -1e4, 1e4, 10]],
  pucker: [['by', 'Amount', -1000, 1000, 0]],
  zigzag: [['by', 'Size', -1e5, 1e5, 10], ['many', 'Ridges', 0, 100, 5]],
  twist: [['by', 'Angle', -1e5, 1e5, 0], ['x', 'Middle X', -1e5, 1e5, 0], ['y', 'Middle Y', -1e5, 1e5, 0]],
  wiggle: [['by', 'Size', 0, 1e5, 10], ['many', 'Detail', 0, 50, 2], ['speed', 'Per second', 0, 60, 2]],
}
const SPECIAL: Record<string, [number, number, number]> = { high: [-100, 100, 0], highTurn: [-1e6, 1e6, 0] }
const usual = (is: string, name: string) => FIELDS[is as Step['is']]?.find((f) => f[0] === name)?.[4] ?? 0
export const now = (v: Value | undefined, t: number, def = 0) => (v === undefined ? def : typeof v === 'number' ? v : interpolate(v, t))

/** Six numbers a point, as in masks: its place and the handles before and after it as steps from there. */
interface Line { p: number[]; closed: boolean }
type Matrix = [number, number, number, number, number, number]
const SAME: Matrix = [1, 0, 0, 1, 0, 0]
const mul = (m: Matrix, n: Matrix): Matrix => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]]
const undo = ([a, b, c, d, e, f]: Matrix): Matrix | undefined => {
  const k = a * d - b * c
  return Math.abs(k) < 1e-9 ? undefined : [d / k, -b / k, -c / k, a / k, (c * f - d * e) / k, (b * e - a * f) / k]
}
const turned = (deg: number): Matrix => {
  const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r)
  return [c, s, -s, c, 0, 0]
}
function moved(l: Line, [a, b, c, d, e, f]: Matrix): Line {
  const { p } = l, out = new Array<number>(p.length)
  for (let i = 0; i < p.length; i += 2) {
    const own = i % 6 === 0
    out[i] = p[i] * a + p[i + 1] * c + (own ? e : 0)
    out[i + 1] = p[i] * b + p[i + 1] * d + (own ? f : 0)
  }
  return { p: out, closed: l.closed }
}
/** One or more lines with the way to the group that is being read. Later steps change them, also for colors that were already there. */
interface Way { lines: Line[]; m: Matrix; how?: 'even' | 'subtract' | 'intersect'; of?: Way[] }
interface Paint { ways: Way[]; at: Extract<Step, { is: 'fill' | 'stroke' }>; m: Matrix; alpha: number; blend?: string }

const ROUND = 0.5519
const reversed = (l: Line): Line => {
  const p: number[] = []
  for (let i = l.p.length - 6; i >= 0; i -= 6) p.push(l.p[i], l.p[i + 1], l.p[i + 4], l.p[i + 5], l.p[i + 2], l.p[i + 3])
  // The first point stays the first one.
  return { p: l.closed ? [...p.slice(-6), ...p.slice(0, -6)] : p, closed: l.closed }
}
function rectangle(x: number, y: number, w: number, h: number, r: number): Line {
  const a = x - w / 2, b = y - h / 2, c = x + w / 2, d = y + h / 2
  r = Math.min(Math.max(0, r), w / 2, h / 2)
  if (r < 0.001) return { p: [c, b, 0, 0, 0, 0, c, d, 0, 0, 0, 0, a, d, 0, 0, 0, 0, a, b, 0, 0, 0, 0], closed: true }
  const k = r * ROUND
  return { p: [c, b + r, 0, -k, 0, 0, c, d - r, 0, 0, 0, k, c - r, d, k, 0, 0, 0, a + r, d, 0, 0, -k, 0, a, d - r, 0, k, 0, 0, a, b + r, 0, 0, 0, -k, a + r, b, -k, 0, 0, 0, c - r, b, 0, 0, k, 0], closed: true }
}
function oval(x: number, y: number, w: number, h: number): Line {
  const a = w / 2, b = h / 2, i = a * ROUND, j = b * ROUND
  return { p: [x, y - b, -i, 0, i, 0, x + a, y, 0, -j, 0, j, x, y + b, i, 0, -i, 0, x - a, y, 0, j, 0, -j], closed: true }
}
function star(x: number, y: number, points: number, outer: number, inner: number | undefined, soft: number, softIn: number, turn: number): Line {
  const n = Math.max(2, Math.floor(points)) * (inner === undefined ? 1 : 2), p: number[] = []
  for (let i = 0; i < n; i++) {
    const low = inner !== undefined && i % 2 === 1, r = low ? inner : outer, a = (i / n) * 2 * Math.PI - Math.PI / 2 + (turn * Math.PI) / 180, k = (((2 * Math.PI * r) / n / (inner === undefined ? 4 : 2)) * (low ? softIn : soft)) / 100
    p.push(x + Math.cos(a) * r, y + Math.sin(a) * r, Math.sin(a) * k, -Math.cos(a) * k, -Math.sin(a) * k, Math.cos(a) * k)
  }
  return { p, closed: true }
}

const spans = (l: Line) => Math.max(0, l.p.length / 6 - (l.closed ? 0 : 1))
/** The four points of one stretch of a line: x and y of the start, both handles and the end. */
function span({ p }: Line, i: number): number[] {
  const a = i * 6, b = ((i + 1) * 6) % p.length
  return [p[a], p[a + 1], p[a] + p[a + 4], p[a + 1] + p[a + 5], p[b] + p[b + 2], p[b + 1] + p[b + 3], p[b], p[b + 1]]
}
const isFlat = (q: number[]) => Math.abs(q[2] - q[0]) + Math.abs(q[3] - q[1]) + Math.abs(q[4] - q[6]) + Math.abs(q[5] - q[7]) < 1e-6
const on = (q: number[], u: number, k: 0 | 1) => {
  const w = 1 - u
  return w * w * w * q[k] + 3 * w * w * u * q[2 + k] + 3 * w * u * u * q[4 + k] + u * u * u * q[6 + k]
}
/** The stretch between two shares of itself. */
function piece(q: number[], a: number, b: number): number[] {
  if (a <= 0 && b >= 1) return q
  const mix = (s: number[], u: number, first: boolean) => {
    const at = (i: number, j: number, k: number) => s[i * 2 + k] + (s[j * 2 + k] - s[i * 2 + k]) * u, out: number[][] = [[], []]
    for (const k of [0, 1]) {
      const ab = at(0, 1, k), bc = at(1, 2, k), cd = at(2, 3, k), abc = ab + (bc - ab) * u, bcd = bc + (cd - bc) * u, all = abc + (bcd - abc) * u
      ;(out[k] as number[]).push(...(first ? [s[k], ab, abc, all] : [all, bcd, cd, s[6 + k]]))
    }
    return [0, 1, 2, 3].flatMap((i) => [out[0][i], out[1][i]])
  }
  const end = b < 1 ? mix(q, b, true) : q
  return a > 0 ? mix(end, a / b, false) : end
}
const STEPS = 24
/** How long each stretch is, and how far one is along it at even shares. */
function measure(l: Line, m: Matrix) {
  const k = moved(l, m), out: number[][] = []
  for (let i = 0; i < spans(k); i++) {
    const q = span(k, i), n = isFlat(q) ? 1 : STEPS, row = [0]
    let x = q[0], y = q[1]
    for (let j = 1; j <= n; j++) {
      const u = n === 1 ? 1 : j / n, a = on(q, u, 0), b = on(q, u, 1)
      row.push(row[j - 1] + Math.hypot(a - x, b - y))
      ;(x = a), (y = b)
    }
    out.push(row)
  }
  return out
}
const total = (rows: number[][]) => rows.reduce((n, r) => n + r[r.length - 1], 0)
/** The share of a stretch at which one has gone that far. */
function shareAt(row: number[], far: number) {
  const n = row.length - 1
  for (let i = 1; i <= n; i++) if (far <= row[i] || i === n) return Math.max(0, Math.min(1, (i - 1 + (far - row[i - 1]) / (row[i] - row[i - 1] || 1)) / n))
  return 1
}
/** The part of a line between two lengths. */
function partOf(l: Line, rows: number[][], from: number, to: number): Line | undefined {
  const quads: number[][] = []
  let past = 0
  rows.forEach((row, i) => {
    const long = row[row.length - 1], a = from - past, b = to - past
    past += long
    if (b <= 0 || a >= long || !long) return
    quads.push(piece(span(l, i), a <= 0 ? 0 : shareAt(row, a), b >= long ? 1 : shareAt(row, b)))
  })
  return quads.length ? linked(quads) : undefined
}
function linked(quads: number[][]): Line {
  const p: number[] = [quads[0][0], quads[0][1], 0, 0]
  quads.forEach((q, i) => {
    p.push(q[2] - q[0], q[3] - q[1], q[6], q[7], q[4] - q[6], q[5] - q[7])
    if (i === quads.length - 1) p.push(0, 0)
  })
  return { p, closed: false }
}
function trimmed(ways: Way[], from: number, to: number, shift: number, apart: boolean) {
  let a = Math.min(from, to) / 100, b = Math.max(from, to) / 100
  if (b - a >= 1) return
  const by = shift / 360 + a - Math.floor(shift / 360 + a)
  b = by + (b - a)
  a = by
  const cut = (l: Line, rows: number[][], long: number, a: number, b: number): Line[] => {
    if (b - a < 1e-6) return []
    if (b <= 1) return [partOf(l, rows, a * long, b * long)].filter((x) => x !== undefined)
    const end = partOf(l, rows, a * long, long), start = partOf(l, rows, 0, (b - 1) * long)
    if (!l.closed || !end || !start) return [end, start].filter((x) => x !== undefined)
    // Over the start of a closed line it goes on without a gap.
    const p = [...end.p]
    p.splice(-2, 2, start.p[4], start.p[5])
    return [{ p: [...p, ...start.p.slice(6)], closed: false }]
  }
  if (!apart) {
    for (const w of ways) w.lines = w.lines.flatMap((l) => {
      const rows = measure(l, w.m)
      return cut(l, rows, total(rows), a, b)
    })
    return
  }
  // All lines count as one long line.
  const all = ways.flatMap((w) => w.lines.map((l) => ({ l, rows: measure(l, w.m) }))), whole = all.reduce((n, x) => n + total(x.rows), 0)
  let past = 0
  const kept = new Map<Line, Line[]>()
  for (const { l, rows } of all) {
    const long = total(rows), parts: Line[] = []
    for (const [x, y] of b > 1 ? [[a, 1], [0, b - 1]] : [[a, b]]) {
      const s = Math.max(0, x * whole - past), e = Math.min(long, y * whole - past)
      if (e - s >= long - 1e-6) parts.push(l)
      else if (e - s > 1e-6) parts.push(...cut(l, rows, long, s / long, e / long))
    }
    kept.set(l, parts)
    past += long
  }
  for (const w of ways) w.lines = w.lines.flatMap((l) => kept.get(l)!)
}
/** Change lines as they lie in the group that is being read. */
function change(ways: Way[], fn: (l: Line, n: number) => Line) {
  let n = 0
  for (const w of ways) {
    const back = undo(w.m)
    if (back) w.lines = w.lines.map((l) => moved(fn(moved(l, w.m), n++), back))
  }
}
function cornered(l: Line, r: number): Line {
  const n = l.p.length / 6, p: number[] = []
  if (n < 3 && !l.closed) return l
  for (let i = 0; i < n; i++) {
    const own = l.p.slice(i * 6, i * 6 + 6), inner = l.closed || (i > 0 && i < n - 1)
    if (!inner || own.slice(2).some((v) => Math.abs(v) > 1e-6)) {
      p.push(...own)
      continue
    }
    const side = (j: number) => {
      const k = ((j + n) % n) * 6, x = l.p[k] - own[0], y = l.p[k + 1] - own[1], long = Math.hypot(x, y) || 1, d = Math.min(r, long / 2)
      return [(x / long) * d, (y / long) * d]
    }
    const a = side(i - 1), b = side(i + 1)
    p.push(own[0] + a[0], own[1] + a[1], 0, 0, -a[0] * ROUND, -a[1] * ROUND, own[0] + b[0], own[1] + b[1], -b[0] * ROUND, -b[1] * ROUND, 0, 0)
  }
  return { p, closed: l.closed }
}
const middle = (l: Line) => {
  let x = 0, y = 0
  const n = l.p.length / 6
  for (let i = 0; i < l.p.length; i += 6) (x += l.p[i] / n), (y += l.p[i + 1] / n)
  return [x, y]
}
function puckered(l: Line, by: number): Line {
  const [cx, cy] = middle(l), k = by / 100, p = [...l.p]
  for (let i = 0; i < p.length; i += 6) {
    const x = p[i], y = p[i + 1], nx = x + (cx - x) * k, ny = y + (cy - y) * k
    for (const j of [2, 4]) {
      const hx = x + p[i + j], hy = y + p[i + j + 1]
      p[i + j] = hx - (cx - hx) * k - nx
      p[i + j + 1] = hy - (cy - hy) * k - ny
    }
    ;(p[i] = nx), (p[i + 1] = ny)
  }
  return { p, closed: l.closed }
}
/** New points on a line, each pushed aside by `push`, which gets their number. */
function pushed(l: Line, many: number, smooth: boolean, push: (n: number, whole: number) => [aside: number, onward: number]): Line {
  const at: number[][] = [], count = Math.max(1, Math.round(many))
  for (let i = 0; i < spans(l); i++) {
    const q = span(l, i)
    for (let j = 0; j < count; j++) at.push([on(q, j / count, 0), on(q, j / count, 1)])
  }
  if (!l.closed && l.p.length) at.push(l.p.slice(-6, -4))
  const n = at.length, near = (i: number) => at[l.closed ? (i + n) % n : Math.max(0, Math.min(n - 1, i))], spots = at.map(([x, y], i) => {
    const a = near(i - 1), b = near(i + 1), long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, [aside, onward] = push(i, n), dx = (b[0] - a[0]) / long, dy = (b[1] - a[1]) / long
    return [x + dy * aside + dx * onward, y - dx * aside + dy * onward]
  })
  const spot = (i: number) => spots[l.closed ? (i + n) % n : Math.max(0, Math.min(n - 1, i))]
  return { p: spots.flatMap(([x, y], i) => {
    if (!smooth) return [x, y, 0, 0, 0, 0]
    const a = spot(i - 1), b = spot(i + 1), dx = (b[0] - a[0]) / 5, dy = (b[1] - a[1]) / 5
    return [x, y, -dx, -dy, dx, dy]
  }), closed: l.closed }
}
/** The points of a line close enough together that nobody sees the corners. */
function flat(l: Line): [number, number][] {
  const out: [number, number][] = []
  for (let i = 0; i < spans(l); i++) {
    const q = span(l, i), n = isFlat(q) ? 1 : STEPS
    for (let j = 0; j < n; j++) out.push([on(q, j / n, 0), on(q, j / n, 1)])
  }
  if (!l.closed && l.p.length) out.push([l.p[l.p.length - 6], l.p[l.p.length - 5]])
  return out
}
const area = (p: [number, number][]) => p.reduce((n, [x, y], i) => n + x * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * y, 0) / 2
/** A line beside the line. */
function grown(l: Line, by: number): Line {
  const p = flat(l).filter((q, i, all) => !i || Math.hypot(q[0] - all[i - 1][0], q[1] - all[i - 1][1]) > 1e-4), n = p.length
  if (n < 2 || !by) return l
  const side = l.closed && area(p) < 0 ? -by : by, out: number[] = [], dir = (i: number) => {
    const a = p[(i + n) % n], b = p[(i + 1 + n) % n], long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    return [(b[0] - a[0]) / long, (b[1] - a[1]) / long]
  }
  p.forEach(([x, y], i) => {
    const a = l.closed || i ? dir(i - 1) : dir(0), b = l.closed || i < n - 1 ? dir(i) : dir(i - 1), mx = a[1] + b[1], my = -a[0] - b[0], long = Math.hypot(mx, my)
    // A sharp corner goes out as far as its sides meet, up to a limit.
    const k = long < 0.5 ? side : (side * 2) / (long * long)
    out.push(x + (long < 0.5 ? a[1] : mx) * k, y + (long < 0.5 ? -a[0] : my) * k, 0, 0, 0, 0)
  })
  return { p: out, closed: l.closed }
}
/** Chance that is the same in every frame. */
const chance = (a: number, b: number) => {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453
  return (s - Math.floor(s)) * 2 - 1
}
const drift = (seed: number, t: number) => {
  const i = Math.floor(t), u = t - i, k = u * u * (3 - 2 * u)
  return chance(seed, i) * (1 - k) + chance(seed, i + 1) * k
}
const placed = (n: (name: string) => number): Matrix => {
  let m = mul([1, 0, 0, 1, n('x'), n('y')], turned(n('turn')))
  const skew = n('skew')
  if (skew) m = mul(m, mul(turned(-n('axis')), mul([1, 0, -Math.tan((skew * Math.PI) / 180), 1, 0, 0], turned(n('axis')))))
  return mul(m, mul([n('sx') / 100, 0, 0, n('sy') / 100, 0, 0], [1, 0, 0, 1, -n('ax'), -n('ay')]))
}
/** One group at a moment. Paints are in the order in which they are drawn, and all is in the units of the group. */
function read(list: Step[], t: number): { ways: Way[]; paints: Paint[] } {
  let ways: Way[] = [], paints: Paint[] = []
  for (const s of list) {
    if (s.off) continue
    const n = (name: string) => now((s as unknown as Record<string, Value | undefined>)[name], t, usual(s.is, name)), add = (l: Line, back?: true) => ways.push({ lines: [back ? reversed(l) : l], m: SAME })
    if (s.is === 'group') {
      const inner = read(s.list, t), m = placed(n), alpha = n('alpha') / 100
      // Lines that were joined on the way are only known to their colors.
      for (const w of new Set([...inner.ways, ...inner.paints.flatMap((p) => p.ways)].flatMap((w) => [w, ...(w.of ?? [])]))) w.m = mul(m, w.m)
      for (const p of inner.paints) (p.m = mul(m, p.m)), (p.alpha *= alpha), (p.blend ??= s.blend)
      ways.push(...inner.ways)
      paints = [...inner.paints, ...paints]
    } else if (s.is === 'path') add({ p: lineAt(s.lines, t), closed: !s.open })
    else if (s.is === 'rect') add(rectangle(n('x'), n('y'), n('w'), n('h'), n('round')), s.back)
    else if (s.is === 'ellipse') add(oval(n('x'), n('y'), n('w'), n('h')), s.back)
    else if (s.is === 'star') add(star(n('x'), n('y'), n('points'), n('outer'), s.inner === undefined ? undefined : n('inner'), n('outerRound'), n('innerRound'), n('turn')), s.back)
    else if (s.is === 'fill' || s.is === 'stroke') {
      const own: Paint = { ways: [...ways], at: s, m: SAME, alpha: n('alpha') / 100, blend: s.blend }
      if (s.over) paints.push(own)
      else paints.unshift(own)
    } else if (s.is === 'trim') trimmed(every(ways), n('from'), n('to'), n('shift'), !!s.apart)
    else if (s.is === 'join') {
      const flatly = ways.flatMap((w) => w.of ?? [w])
      if (s.how === 'subtract' || s.how === 'intersect') {
        if (flatly.length > 1) ways = [{ lines: [], m: SAME, how: s.how, of: flatly.map((w) => ({ ...w })) }]
      } else {
        const lines = flatly.flatMap((w) => w.lines.map((l) => moved(l, w.m)))
        // Lines that run the other way would leave holes where they should only add.
        ways = [{ lines: s.how === 'add' ? lines.map((l) => (area(flat(l)) < 0 ? reversed(l) : l)) : lines, m: SAME, ...(s.how === 'exclude' && { how: 'even' as const }) }]
      }
    } else if (s.is === 'corners') change(every(ways), (l) => cornered(l, n('by')))
    else if (s.is === 'grow') change(every(ways), (l) => grown(l, n('by')))
    else if (s.is === 'pucker') change(every(ways), (l) => puckered(l, n('by')))
    else if (s.is === 'zigzag') change(every(ways), (l) => pushed(l, n('many') + 1, !!s.smooth, (i) => [i % 2 ? n('by') : -n('by'), 0]))
    else if (s.is === 'wiggle')
      change(every(ways), (l, k) => pushed(l, n('many') + 1, !!s.smooth, (i) => {
        const at = (t / 1000) * n('speed'), own = (s.seed ?? 0) * 97 + k * 1013 + i * 7
        return [drift(own, at) * n('by'), drift(own + 3, at) * n('by')]
      }))
    else if (s.is === 'twist')
      change(every(ways), (l) => {
        // The middle turns the most, the farthest point stays.
        const whole = pushed(l, 6, true, () => [0, 0]), p = whole.p, far = Math.max(1, ...flat(l).map(([x, y]) => Math.hypot(x - n('x'), y - n('y'))))
        for (let i = 0; i < p.length; i += 6) {
          const x = p[i] - n('x'), y = p[i + 1] - n('y'), m = turned(n('by') * (1 - Math.hypot(x, y) / far))
          ;(p[i] = n('x') + x * m[0] + y * m[2]), (p[i + 1] = n('y') + x * m[1] + y * m[3])
          for (const j of [2, 4]) [p[i + j], p[i + j + 1]] = [p[i + j] * m[0] + p[i + j + 1] * m[2], p[i + j] * m[1] + p[i + j + 1] * m[3]]
        }
        return whole
      })
    else if (s.is === 'repeat') {
      const count = Math.min(1000, Math.max(0, n('count'))), whole = Math.ceil(count - 1e-6), base = { ways, paints }
      ;(ways = []), (paints = [])
      for (let i = 0; i < whole; i++) {
        const k = i + n('offset'), size = (v: number) => (v < 0 ? (Math.round(k) % 2 ? -1 : 1) * Math.abs(v / 100) ** k : (v / 100) ** k)
        const m = mul(mul([1, 0, 0, 1, n('ax') + n('x') * k, n('ay') + n('y') * k], turned(n('turn') * k)), mul([size(n('sx')), 0, 0, size(n('sy')), 0, 0], [1, 0, 0, 1, -n('ax'), -n('ay')]))
        const alpha = ((n('alpha1') + (n('alpha2') - n('alpha1')) * (whole > 1 ? i / (whole - 1) : 0)) / 100) * (i === whole - 1 ? 1 - (whole - count) : 1), again = new Map<Way, Way>()
        const copy = (w: Way): Way => {
          const had = again.get(w)
          if (had) return had
          const made: Way = { ...w, m: mul(m, w.m), ...(w.of && { of: w.of.map((x) => ({ ...x, m: mul(m, x.m) })) }) }
          again.set(w, made)
          return made
        }
        ways.push(...base.ways.map(copy))
        const more = base.paints.map((p) => ({ ...p, ways: p.ways.map(copy), m: mul(m, p.m), alpha: p.alpha * alpha }))
        paints = s.over ? [...paints, ...more] : [...more, ...paints]
      }
    }
  }
  return { ways, paints }
}
const every = (ways: Way[]) => ways.flatMap((w) => w.of ?? [w])

function onto(path: Path2D, l: Line) {
  const { p } = l
  if (p.length < 12) return
  path.moveTo(p[0], p[1])
  for (let i = 0; i < spans(l); i++) {
    const q = span(l, i)
    if (isFlat(q)) path.lineTo(q[6], q[7])
    else path.bezierCurveTo(q[2], q[3], q[4], q[5], q[6], q[7])
  }
  if (l.closed) path.closePath()
}
function pathOf(lines: Line[]) {
  const path = new Path2D()
  for (const l of lines) onto(path, l)
  return path
}
/** Lines in the units of a paint. */
const inside = (w: Way, back: Matrix) => w.lines.map((l) => moved(l, mul(back, w.m)))
function toneAt(c: Tone | undefined, t: number): string {
  if (c === undefined || typeof c === 'string') return c || '#ffffff'
  let i = c.length - 1
  while (i > 0 && c[i].t > t) i--
  const a = c[i], b = c[i + 1]
  if (!b || t <= a.t) return a.c
  const u = interpolate([{ t: a.t, v: 0, e: a.e }, { t: b.t, v: 1 }], t), one = (s: string, k: number) => parseInt(s.slice(1 + k * 2, 3 + k * 2), 16)
  return '#' + [0, 1, 2].map((k) => Math.round(Math.max(0, Math.min(255, one(a.c, k) + (one(b.c, k) - one(a.c, k)) * u))).toString(16).padStart(2, '0')).join('')
}
function stopsAt(list: Stops[], t: number): number[] {
  let i = list.length - 1
  while (i > 0 && list[i].t > t) i--
  const a = list[i], b = list[i + 1]
  if (!b || t <= a.t || a.p.length !== b.p.length) return a.p
  const u = interpolate([{ t: a.t, v: 0, e: a.e }, { t: b.t, v: 1 }], t)
  return a.p.map((v, n) => v + (b.p[n] - v) * u)
}
function style(ctx: CanvasRenderingContext2D, p: Paint['at'], t: number): string | CanvasGradient {
  const g = p.grad
  if (!g) return toneAt(p.color, t)
  const [x1, y1, x2, y2] = [g.x1, g.y1, g.x2, g.y2].map((v) => now(v, t)), r = Math.max(0.01, Math.hypot(x2 - x1, y2 - y1))
  let made: CanvasGradient
  if (g.round) {
    const a = Math.atan2(y2 - y1, x2 - x1) + (now(g.highTurn, t) * Math.PI) / 180, k = (Math.max(-99, Math.min(99, now(g.high, t))) / 100) * r
    made = ctx.createRadialGradient(x1 + Math.cos(a) * k, y1 + Math.sin(a) * k, 0, x1, y1, r)
  } else made = ctx.createLinearGradient(x1, y1, x2 === x1 && y2 === y1 ? x2 + 0.01 : x2, y2)
  const s = stopsAt(g.stops, t), byte = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255)
  for (let i = 0; i < s.length; i += 5) made.addColorStop(Math.max(0, Math.min(1, s[i])), `rgba(${byte(s[i + 1])},${byte(s[i + 2])},${byte(s[i + 3])},${Math.max(0, Math.min(1, s[i + 4]))})`)
  return made
}
const HUGE = 1e5
function brush(ctx: CanvasRenderingContext2D, p: Paint, t: number, base: Matrix) {
  const back = undo(p.m), { at } = p
  if (!back || p.alpha <= 0) return
  const n = (name: string) => now((at as unknown as Record<string, Value | undefined>)[name], t, usual(at.is, name))
  ctx.save()
  ctx.setTransform(...mul(base, p.m))
  ctx.globalAlpha = Math.min(1, p.alpha)
  if (p.blend && p.blend !== 'normal') ctx.globalCompositeOperation = p.blend as GlobalCompositeOperation
  const color = style(ctx, at, t), plain = p.ways.filter((w) => !w.how).flatMap((w) => inside(w, back)), even = p.ways.filter((w) => w.how === 'even').flatMap((w) => inside(w, back)), cut = p.ways.filter((w) => w.of)
  if (at.is === 'fill') {
    ctx.fillStyle = color
    if (plain.length) ctx.fill(pathOf(plain), at.even ? 'evenodd' : 'nonzero')
    if (even.length) ctx.fill(pathOf(even), 'evenodd')
    for (const w of cut) {
      const [first, ...rest] = w.of!
      ctx.save()
      for (const r of rest) {
        const path = pathOf(inside(r, back))
        if (w.how === 'subtract') path.rect(-HUGE, -HUGE, HUGE * 2, HUGE * 2)
        ctx.clip(path, w.how === 'subtract' ? 'evenodd' : 'nonzero')
      }
      ctx.fill(pathOf(inside(first, back)))
      ctx.restore()
    }
  } else if (n('width') > 0) {
    ctx.strokeStyle = color
    ctx.lineWidth = n('width')
    ctx.lineCap = at.cap ?? 'round'
    ctx.lineJoin = at.join ?? 'round'
    ctx.miterLimit = Math.max(1, n('miter'))
    if (at.dash?.length) {
      const d = at.dash.map((v) => Math.max(0, now(v, t)))
      if (d.some((v) => v > 0.01)) ctx.setLineDash(d), (ctx.lineDashOffset = n('shift'))
    }
    if (plain.length || even.length) ctx.stroke(pathOf([...plain, ...even]))
    for (const w of cut) ctx.stroke(rim(ctx, w, back))
  }
  ctx.restore()
}
/** The edge of an area that is left when others are taken away, or where all of them meet. */
function rim(ctx: CanvasRenderingContext2D, w: Way, back: Matrix) {
  const all = w.of!.map((x) => inside(x, back)), paths = all.map(pathOf), path = new Path2D()
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  all.forEach((lines, i) => {
    // Of a line that is taken away the part inside of the first one stays, and outside of the others.
    const keep = (x: number, y: number) => paths.every((p, k) => k === i || ctx.isPointInPath(p, x, y) === (w.how === 'intersect' || k === 0))
    for (const l of lines) {
      const p = flat(l)
      if (l.closed && p.length) p.push(p[0])
      let open = false
      for (let k = 1; k < p.length; k++) {
        const long = Math.hypot(p[k][0] - p[k - 1][0], p[k][1] - p[k - 1][1]), n = Math.min(400, Math.max(1, Math.ceil(long / 2)))
        for (let j = 0; j < n; j++) {
          const at = (u: number): [number, number] => [p[k - 1][0] + (p[k][0] - p[k - 1][0]) * u, p[k - 1][1] + (p[k][1] - p[k - 1][1]) * u]
          if (keep(...at((j + 0.5) / n))) {
            if (!open) path.moveTo(...at(j / n))
            path.lineTo(...at((j + 1) / n))
            open = true
          } else open = false
        }
      }
    }
  })
  ctx.restore()
  return path
}
/** Left, top, right and bottom of what is seen at a moment, in the units of the drawing. */
export function boundsAt(list: Step[], t: number): [number, number, number, number] | undefined {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity
  for (const p of read(list, t).paints) {
    if (p.alpha <= 0) continue
    const wide = p.at.is === 'stroke' ? now(p.at.width, t, 2) / 2 : 0, room = wide * Math.max(Math.hypot(p.m[0], p.m[1]), Math.hypot(p.m[2], p.m[3])) * (p.at.is === 'stroke' && p.at.join === 'miter' ? 1.5 : 1)
    if (p.at.is === 'stroke' && !wide) continue
    // Of what is taken away or shared, the first area is never left.
    for (const w of p.ways.map((x) => (x.of ? x.of[0] : x)))
      for (const l of w.lines) {
        const k = moved(l, w.m)
        if (k.p.length < 12) continue
        for (let i = 0; i < spans(k); i++) {
          const q = span(k, i), n = isFlat(q) ? 1 : 8
          for (let j = 0; j <= n; j++) {
            const x = on(q, j / n, 0), y = on(q, j / n, 1)
            ;(a = Math.min(a, x - room)), (b = Math.min(b, y - room)), (c = Math.max(c, x + room)), (d = Math.max(d, y + room))
          }
        }
      }
  }
  return a < c || b < d ? [a, b, c, d] : undefined
}
const moving = new WeakMap<Step[], boolean>()
/** Whether anything in it changes over time. */
export function moves(list: Step[]): boolean {
  let known = moving.get(list)
  if (known === undefined) {
    const some = (v: unknown): boolean => (Array.isArray(v) ? (v.length > 1 && typeof v[0] === 'object' && v[0] !== null && 't' in v[0]) || v.some(some) : !!v && typeof v === 'object' && ((v as { is?: string }).is === 'wiggle' || Object.values(v).some(some)))
    moving.set(list, (known = some(list)))
  }
  return known
}
/** Draw it into a sheet of `w` × `h` pixels for its box. What reaches over the box gets room around it. */
export function draw(sheet: (w: number, h: number) => CanvasRenderingContext2D, d: Drawing, t: number, w: number, h: number) {
  const [x, y, bw, bh] = d.box, kx = w / bw, ky = h / bh, seen = boundsAt(d.list, t)
  const over = (lo: number, hi: number, size: number, k: number) => (seen ? Math.min(size, 2048, Math.ceil(Math.max(0, -lo * k, (hi - size / k) * k) + (Math.max(-lo * k, (hi - size / k) * k) > 0.01 ? 1 : 0))) : 0)
  const px = seen ? over(seen[0] - x, seen[2] - x, w, kx) : 0, py = seen ? over(seen[1] - y, seen[3] - y, h, ky) : 0, ctx = sheet(w + px * 2, h + py * 2)
  for (const p of read(d.list, t).paints) brush(ctx, p, t, [kx, 0, 0, ky, px - x * kx, py - y * ky])
  return { image: ctx.canvas, w: w + px * 2, h: h + py * 2, room: [px / (w + px * 2), py / (h + py * 2)] as [number, number] }
}
export function goodDrawing(d: unknown): d is Drawing {
  const BLEND = ['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn', 'hard-light', 'soft-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity', 'lighter']
  const EASY = [undefined, 'linear', 'smooth', 'in', 'out', 'hold', 'overshoot', 'bounce']
  let left = 50000, room = 3e6
  const num = (v: unknown, lo = -1e6, hi = 1e6) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi
  const row = (v: unknown, one: (k: Record<string, unknown>) => boolean) => Array.isArray(v) && v.length > 0 && v.length <= 20000 && v.every((k, i) => k && typeof k === 'object' && Number.isSafeInteger(k.t) && k.t >= 0 && (!i || k.t > v[i - 1].t) && EASY.includes(k.e) && (k.h === undefined || goodHandles(k.h)) && one(k))
  const val = (v: unknown, lo?: number, hi?: number) => v === undefined || num(v, lo, hi) || row(v, (k) => num(k.v, lo, hi))
  const hex = (v: unknown) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)
  const many = (p: unknown, by: number, least: number, hi: number) => Array.isArray(p) && p.length >= least && p.length % by === 0 && (room -= p.length) > 0 && p.every((v) => num(v, -hi, hi))
  const list = (l: unknown, deep: number): boolean =>
    Array.isArray(l) && deep < 40 && l.every((s: Record<string, unknown>) => {
      if (!s || typeof s !== 'object' || --left < 0 || typeof s.is !== 'string' || !Object.hasOwn(KINDS, s.is)) return false
      if (s.name !== undefined && (typeof s.name !== 'string' || s.name.length > 200)) return false
      for (const f of ['off', 'open', 'back', 'even', 'over', 'apart', 'smooth']) if (s[f] !== undefined && s[f] !== true) return false
      for (const [name, , lo, hi] of FIELDS[s.is as Step['is']] ?? []) if (!val(s[name], lo, hi)) return false
      if (s.blend !== undefined && !BLEND.includes(s.blend as string)) return false
      if (s.is === 'group') return list(s.list, deep + 1)
      if (s.is === 'path') return row(s.lines, (k) => many(k.p, 6, 6, 1e6))
      if (s.is === 'join') return ['merge', 'add', 'subtract', 'intersect', 'exclude'].includes(s.how as string)
      if (s.is === 'wiggle') return s.seed === undefined || num(s.seed)
      if (s.is !== 'fill' && s.is !== 'stroke') return true
      if (s.color !== undefined && !hex(s.color) && !row(s.color, (k) => hex(k.c))) return false
      if (![undefined, 'butt', 'square'].includes(s.cap as string) || ![undefined, 'miter', 'bevel'].includes(s.join as string)) return false
      if (s.dash !== undefined && (!Array.isArray(s.dash) || s.dash.length > 16 || !s.dash.every((v) => v !== undefined && val(v, 0, 1e6)))) return false
      const g = s.grad as Record<string, unknown> | undefined
      return g === undefined || (!!g && typeof g === 'object' && [undefined, true].includes(g.round as true) && ['x1', 'y1', 'x2', 'y2'].every((n) => g[n] !== undefined && val(g[n])) && Object.entries(SPECIAL).every(([n, [lo, hi]]) => val(g[n], lo, hi)) && row(g.stops, (k) => many(k.p, 5, 5, 1e3)))
    })
  const x = d as Drawing
  return !!x && typeof x === 'object' && Array.isArray(x.box) && x.box.length === 4 && x.box.every((v, i) => num(v, i < 2 ? -1e6 : 0.01)) && list(x.list, 0)
}
/** The same steps with every value, color, line and gradient in another form. Values come with their limits. */
export function remade<V, C, P, G, W, D, Q, H>(list: Step<V, C, P, G>[], v: (x: V, lo: number, hi: number) => W, c: (x: C) => D, p: (x: P) => Q, g: (x: G) => H): Step<W, D, Q, H>[] {
  return list.map((s) => {
    const out: Record<string, unknown> = { ...s }
    for (const [n, , lo, hi] of FIELDS[s.is] ?? []) if (out[n] !== undefined) out[n] = v(out[n] as V, lo, hi)
    if (s.is === 'group') out.list = remade(s.list, v, c, p, g)
    else if (s.is === 'path') out.lines = p(s.lines)
    else if (s.is === 'fill' || s.is === 'stroke') {
      if (s.color !== undefined) out.color = c(s.color)
      if (s.is === 'stroke' && s.dash) out.dash = s.dash.map((x) => v(x, 0, 1e6))
      if (s.grad) {
        const { stops, round, ...rest } = s.grad
        out.grad = { ...(round && { round }), ...Object.fromEntries(Object.entries(rest).filter(([, x]) => x !== undefined).map(([n, x]) => [n, v(x as V, SPECIAL[n]?.[0] ?? -1e6, SPECIAL[n]?.[1] ?? 1e6)])), stops: g(stops) }
      }
    }
    return out as unknown as Step<W, D, Q, H>
  })
}
/** What a drawing covers over its whole length. */
export function around(list: Step[], from: number, to: number): Drawing['box'] | undefined {
  let a = Infinity, b = Infinity, c = -Infinity, e = -Infinity
  const n = moves(list) ? 24 : 0
  for (let i = 0; i <= n; i++) {
    const s = boundsAt(list, from + ((to - from) * i) / Math.max(1, n))
    if (s) (a = Math.min(a, s[0])), (b = Math.min(b, s[1])), (c = Math.max(c, s[2])), (e = Math.max(e, s[3]))
  }
  return a < Infinity ? [a, b, Math.max(1, c - a), Math.max(1, e - b)] : undefined
}
