// Finds panels on scanned pages and long strips. Works on plain gray pixels, no imports.

export interface Gray {
  w: number
  h: number
  /** One byte per pixel, row by row. */
  d: Uint8Array
}
export type Box = [x: number, y: number, w: number, h: number]
interface Options {
  rightToLeft?: boolean
  /** Shortest gutter, as a share of the picture width. */
  gap?: number
}
const NEAR = 10
const TALL = 3

/** The even color of a line, or -1 when the line holds artwork. */
function solid(g: Gray, along: 'x' | 'y', at: number, from: number, to: number) {
  const step = along === 'x' ? 1 : g.w,
    base = along === 'x' ? at * g.w : at
  const hist = new Uint32Array(32)
  for (let i = from; i < to; i++) hist[g.d[base + i * step] >> 3]++
  let best = 0
  for (let i = 1; i < 32; i++) if (hist[i] > hist[best]) best = i
  // A color can sit on the edge of a bucket, so average it with its neighbours.
  let sum = 0, n = 0
  for (let i = from; i < to; i++) {
    const v = g.d[base + i * step]
    if (Math.abs((v >> 3) - best) <= 1) (sum += v), n++
  }
  const mean = sum / Math.max(1, n)
  let same = 0
  for (let i = from; i < to; i++) if (Math.abs(g.d[base + i * step] - mean) <= NEAR) same++
  return same >= (to - from) * 0.97 ? mean : -1
}
type Run = { from: number; to: number; color: number }
/** Even stretches between two positions, each of one color. */
function runs(g: Gray, along: 'x' | 'y', a: number, b: number, from: number, to: number) {
  const out: Run[] = []
  let now: Run | undefined
  for (let at = a; at < b; at++) {
    const c = solid(g, along, at, from, to)
    if (c < 0) now = undefined
    else if (now && Math.abs(now.color - c) <= NEAR) now.to = at + 1
    else out.push((now = { from: at, to: at + 1, color: c }))
  }
  return out
}
/** Colors that really act as gutters here. A lone dark band inside artwork is not one. */
function gutterColors(g: Gray, gap: number) {
  const seen: { color: number; at: number[]; edge: boolean }[] = []
  for (const r of runs(g, 'x', 0, g.h, 0, g.w)) {
    if (r.to - r.from < gap && r.from > 0 && r.to < g.h) continue
    const same = seen.find((s) => Math.abs(s.color - r.color) <= NEAR)
    const edge = r.from === 0 || r.to === g.h
    if (same) same.at.push(r.from), (same.edge ||= edge)
    else seen.push({ color: r.color, at: [r.from], edge })
  }
  const reach = g.w * 7.5
  return seen
    .filter((s) => s.color > 246 || s.edge || s.at.length >= 3 || s.at.some((y, i) => i && y - s.at[i - 1] <= reach))
    .map((s) => s.color)
}
export function findPanels(g: Gray, { rightToLeft = false, gap = 0.012 }: Options = {}): Box[] {
  const least = Math.max(3, Math.round(g.w * gap))
  const colors = gutterColors(g, least)
  // The side margins count too: black-border pages often have no full-width gutter.
  for (const x of [0, g.w - 1]) {
    const c = solid(g, 'y', x, 0, g.h)
    if (c >= 0) colors.push(c)
  }
  const isGutter = (r: Run) => colors.some((c) => Math.abs(c - r.color) <= NEAR)
  const trim = ([x, y, w, h]: Box): Box | undefined => {
    let x1 = x + w, y1 = y + h
    const blank = (along: 'x' | 'y', at: number, a: number, b: number) => {
      const c = solid(g, along, at, a, b)
      return c >= 0 && colors.some((k) => Math.abs(k - c) <= NEAR)
    }
    while (y < y1 && blank('x', y, x, x1)) y++
    while (y1 > y && blank('x', y1 - 1, x, x1)) y1--
    while (x < x1 && blank('y', x, y, y1)) x++
    while (x1 > x && blank('y', x1 - 1, y, y1)) x1--
    return x1 > x && y1 > y ? [x, y, x1 - x, y1 - y] : undefined
  }
  const split = (box: Box, along: 'x' | 'y'): Box[] => {
    const [x, y, w, h] = box
    const [a, b, from, to] = along === 'x' ? [y, y + h, x, x + w] : [x, x + w, y, y + h]
    const cuts = runs(g, along, a, b, from, to).filter((r) => r.to - r.from >= least && r.from > a && r.to < b && isGutter(r))
    const out: Box[] = []
    let at = a
    for (const r of [...cuts, { from: b, to: b }]) {
      if (r.from > at) out.push(along === 'x' ? [x, at, w, r.from - at] : [at, y, r.from - at, h])
      at = r.to
    }
    return out
  }
  const found: Box[] = []
  const visit = (raw: Box, depth: number) => {
    const box = trim(raw)
    if (!box) return
    if (depth < 8) {
      const rows = split(box, 'x')
      if (rows.length > 1) return rows.forEach((r) => visit(r, depth + 1))
      const columns = split(box, 'y')
      if (columns.length > 1) return (rightToLeft ? columns.reverse() : columns).forEach((c) => visit(c, depth + 1))
      const slanted = slantedSplit(g, box, colors, least)
      if (slanted) {
        const parts = slanted.upright && rightToLeft ? slanted.parts.reverse() : slanted.parts
        // A straight cut leaves clean boxes that may hold more panels. Slanted ones overlap, so they are final.
        if (slanted.straight) return parts.forEach((c) => visit(c, depth + 1))
        found.push(...parts)
        return
      }
      const crossed = crossedSplit(g, box, colors, least)
      if (crossed) return (crossed.upright && rightToLeft ? crossed.parts.reverse() : crossed.parts).forEach((c) => visit(c, depth + 1))
      const drawn = borderSplit(g, box)
      if (drawn) return (drawn.upright && rightToLeft ? drawn.parts.reverse() : drawn.parts).forEach((c) => visit(c, depth + 1))
    }
    found.push(box)
  }
  visit([0, 0, g.w, g.h], 0)
  const whole = found.length ? joinScraps(found, g) : []
  return whole.flatMap((b) => (b[3] > b[2] * TALL ? cutTall(g, b) : [b]))
}
/**
 * Gutters that lean, or that a figure or a word crosses. A line from edge to edge must be almost all
 * gutter color while the picture on both sides of it is not.
 */
function slantedSplit(g: Gray, [x, y, w, h]: Box, colors: number[], least: number) {
  if (Math.min(w, h) < g.w * 0.16) return
  const isGutter = new Uint8Array(256)
  for (const c of colors) for (let v = Math.max(0, Math.ceil(c - NEAR)); v <= Math.min(255, c + NEAR); v++) isGutter[v] = 1
  const edge = Math.max(2, least >> 1)
  for (const upright of [true, false]) {
    const long = upright ? h : w,
      wide = upright ? w : h
    const pixel = (across: number, along: number) =>
      across < 0 || across >= wide ? 1 : isGutter[g.d[upright ? (y + along) * g.w + x + across : (y + across) * g.w + x + along]]
    const steps = Math.min(90, long)
    /** Share of a line that is gutter, giving up once it cannot reach `need`. */
    const share = (a: number, b: number, need: number) => {
      let miss = 0
      const most = steps * (1 - need)
      for (let i = 0; i < steps; i++) {
        const u = (i + 0.5) / steps
        if (!pixel(Math.round(a + (b - a) * u), Math.floor(u * long)) && ++miss > most) return 0
      }
      return 1 - miss / steps
    }
    const margin = Math.round(g.w * 0.07),
      lean = Math.round(long * 0.4)
    const lines: { a: number; b: number; score: number }[] = []
    for (let a = margin - lean; a < wide - margin + lean; a++)
      for (let b = a - lean; b <= a + lean; b++) {
        const mid = (a + b) / 2
        if (mid < margin || mid > wide - margin || Math.min(a, b) < 0 || Math.max(a, b) >= wide) continue
        const score = share(a, b, 0.93)
        if (score) lines.push({ a, b, score: score - Math.abs(a - b) * 1e-4 })
      }
    lines.sort((p, q) => q.score - p.score)
    const cuts: { a: number; b: number }[] = []
    for (const { a, b } of lines) {
      if (cuts.some((c) => Math.abs(c.a - a) < margin || Math.abs(c.b - b) < margin || c.a < a !== c.b < b)) continue
      // How far the gutter reaches to each side.
      let l = 0, r = 0
      while (l < margin && share(a - l - 1, b - l - 1, 0.9)) l++
      while (r < margin && share(a + r + 1, b + r + 1, 0.9)) r++
      const thick = l + r + 1
      if (thick < edge || thick > least * 5) continue
      // Open sky or a white page is no gutter: artwork must start right beside it.
      if (share(a - l - 3, b - l - 3, 0.6) || share(a + r + 3, b + r + 3, 0.6)) continue
      cuts.push({ a: a + (r - l) / 2, b: b + (r - l) / 2 })
      if (cuts.length === 5) break
    }
    if (!cuts.length) continue
    cuts.sort((p, q) => p.a - q.a)
    const all = [{ a: 0, b: 0 }, ...cuts, { a: wide, b: wide }]
    const parts = all.slice(1).map((c, i): Box => {
      const from = Math.round(Math.min(all[i].a, all[i].b)), to = Math.round(Math.max(c.a, c.b))
      return upright ? [x + from, y, to - from, h] : [x, y + from, w, to - from]
    })
    return { upright, parts, straight: cuts.every((c) => Math.abs(c.a - c.b) <= least) }
  }
}
/**
 * A gutter that hair, a hand or a speech balloon covers for up to a third of its length. The rest must
 * be gutter color with the ink of a panel border close by on both sides, all along it.
 */
function crossedSplit(g: Gray, [x, y, w, h]: Box, colors: number[], least: number) {
  if (Math.min(w, h) < g.w * 0.16) return
  const reach = Math.max(4, Math.round(least * 1.6)),
    margin = Math.round(g.w * 0.15)
  let best: { upright: boolean; at: number; score: number } | undefined
  // Rows first: that is how a page is read.
  for (const upright of [false, true]) {
    if (best) break
    const long = upright ? h : w,
      wide = upright ? w : h
    // A balloon spans a small panel as easily as a gutter does.
    if (long < g.w * 0.5) continue
    const value = (across: number, along: number) => g.d[upright ? (y + along) * g.w + x + across : (y + across) * g.w + x + along]
    // Paper white counts even when no clean gutter on the page has shown it.
    for (const color of colors.some((c) => c > 245) ? colors : [...colors, 255])
      for (let at = margin; at < wide - margin; at++) {
        let clear = 0, before = 0, after = 0
        for (let i = 0; i < long; i++) {
          if (Math.abs(value(at, i) - color) > NEAR) continue
          clear++
          for (let k = 1; k <= reach; k++) if (Math.abs(value(at - k, i) - color) > 70) { before++; break }
          for (let k = 1; k <= reach; k++) if (Math.abs(value(at + k, i) - color) > 70) { after++; break }
        }
        if (clear < long * 0.66 || Math.min(before, after) < clear * 0.5) continue
        const score = (before + after) / 2 / long
        if (score > 0.57 && score > (best?.score ?? 0)) best = { upright, at, score }
      }
  }
  if (!best) return
  const { upright, at } = best
  const parts: Box[] = upright ? [[x, y, at, h], [x + at, y, w - at, h]] : [[x, y, w, at], [x, y + at, w, h - at]]
  return { upright, parts }
}
/**
 * Panels that nearly touch, or that lie on a larger one: the drawn border itself divides them. It is a thin
 * dark line from side to side with paper or an even tone along one side of it. Two lines close together
 * may be covered more, by hair or a balloon, than a lone one.
 */
function borderSplit(g: Gray, [x, y, w, h]: Box) {
  const margin = Math.round(g.w * 0.13)
  let best: { upright: boolean; at: number; score: number } | undefined
  for (const upright of [false, true]) {
    if (best) break
    const long = upright ? h : w,
      wide = upright ? w : h
    if (long < g.w * 0.2 || wide < margin * 2) continue
    const value = (across: number, along: number) => g.d[upright ? (y + along) * g.w + x + across : (y + across) * g.w + x + along]
    /** Share of the length with a dark line at `at`, and bright on the side before or after it. */
    const line = (at: number) => {
      let before = 0, after = 0, dark = 0
      for (let i = 0; i < long; i++) {
        const v = Math.min(value(at - 1, i), value(at, i), value(at + 1, i))
        if (v > 120) continue
        dark++
        if (Math.max(value(at - 2, i), value(at - 3, i)) > v + 90) before++
        if (Math.max(value(at + 2, i), value(at + 3, i)) > v + 90) after++
      }
      return { before: before / long, after: after / long, dark: dark / long }
    }
    const lines = Array.from({ length: wide }, (_, at) => (at < 4 || at >= wide - 4 ? { before: 0, after: 0, dark: 0 } : line(at)))
    for (let at = margin; at < wide - margin; at++) {
      const l = lines[at]
      // The far border of the gutter that starts here.
      let far = 0, gap = 0
      for (let k = 3; k <= Math.round(g.w * 0.035) && at + k < wide - 4; k++)
        if (lines[at + k].before > far) (far = lines[at + k].before), (gap = k)
      const pair = Math.min(l.after, far) + Math.max(l.after, far)
      const score = Math.max(pair > 1.36 && Math.min(l.after, far) > 0.55 ? pair / 2 + 0.1 : 0, Math.max(l.before, l.after) > 0.86 ? Math.max(l.before, l.after) : 0)
      if (score > (best?.score ?? 0)) best = { upright, at: score === pair / 2 + 0.1 ? at + (gap >> 1) : at, score }
    }
  }
  if (!best) return
  const { upright, at } = best
  const parts: Box[] = upright ? [[x, y, at, h], [x + at, y, w - at, h]] : [[x, y, w, at], [x, y + at, w, h - at]]
  return { upright, parts }
}
/** Page numbers and stray lettering belong with the picture next to them, or nowhere. */
function joinScraps(list: Box[], g: Gray) {
  const small = ([, , w, h]: Box) => w * h < g.w * g.w * 0.02 || h < g.w * 0.045 || w < g.w * 0.06
  const out = list.filter((b) => !small(b))
  if (!out.length) return list.length ? [bounds(list)] : []
  for (const s of list.filter(small)) {
    let best = -1, near = g.w * 0.05
    out.forEach((b, i) => {
      const dx = Math.max(0, b[0] - s[0] - s[2], s[0] - b[0] - b[2]),
        dy = Math.max(0, b[1] - s[1] - s[3], s[1] - b[1] - b[3])
      if (Math.hypot(dx, dy) < near) (near = Math.hypot(dx, dy)), (best = i)
    })
    if (best >= 0) {
      const joined = bounds([out[best], s])
      // Never grow over another panel.
      if (!out.some((b, i) => i !== best && overlap(b, joined) > 0)) out[best] = joined
    }
  }
  return out
}
const overlap = (a: Box, b: Box) =>
  Math.max(0, Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]))
function bounds(list: Box[]): Box {
  const x = Math.min(...list.map((b) => b[0])), y = Math.min(...list.map((b) => b[1]))
  return [x, y, Math.max(...list.map((b) => b[0] + b[2])) - x, Math.max(...list.map((b) => b[1] + b[3])) - y]
}
/** The order in which boxes are read: rows from the top, and within a row the columns, each from the top. */
export function readingOrder<T>(list: T[], boxOf: (item: T) => Box, rightToLeft: boolean): T[] {
  if (list.length < 2) return list
  /** Two groups with a line between them that hardly touches any box, or nothing. */
  const divide = (axis: 0 | 1) => {
    const from = (i: T) => boxOf(i)[axis], to = (i: T) => from(i) + boxOf(i)[axis + 2]
    for (const at of list.map(to).sort((a, b) => a - b)) {
      const side = list.map((i) => (Math.min(at, to(i)) - from(i)) / Math.max(1e-6, to(i) - from(i)))
      if (side.some((v) => v > 0.15 && v < 0.85)) continue
      const first = list.filter((_, i) => side[i] >= 0.85), rest = list.filter((_, i) => side[i] < 0.85)
      if (first.length && rest.length) return [first, rest]
    }
  }
  const rows = divide(1)
  if (rows) return rows.flatMap((r) => readingOrder(r, boxOf, rightToLeft))
  const columns = divide(0)
  if (columns) return (rightToLeft ? columns.reverse() : columns).flatMap((c) => readingOrder(c, boxOf, rightToLeft))
  return list.slice().sort((a, b) => boxOf(a)[1] - boxOf(b)[1] || (boxOf(a)[0] - boxOf(b)[0]) * (rightToLeft ? -1 : 1))
}
/** Detail in every row: how much neighbouring pixels differ. */
export function rowDetail(g: Gray, [x, y, w, h]: Box) {
  const out = new Float32Array(h)
  for (let r = 0; r < h; r++) {
    let sum = 0
    const at = (y + r) * g.w
    for (let c = x + 1; c < x + w; c++) sum += Math.abs(g.d[at + c] - g.d[at + c - 1]) + (r ? Math.abs(g.d[at + c] - g.d[at + c - g.w]) : 0)
    out[r] = sum / w
  }
  return out
}
/** Divide one very tall picture where almost nothing is drawn, or leave it whole. */
function cutTall(g: Gray, box: Box): Box[] {
  const [x, y, w, h] = box
  const detail = rowDetail(g, box)
  const calm = (detail.slice().sort()[Math.floor(h / 2)] || 0) * 0.12
  const least = Math.round(w * 0.8)
  const out: Box[] = []
  let from = 0
  while (h - from > w * TALL) {
    // The calmest row at a comfortable height for one shot.
    let best = -1
    for (let r = from + least; r <= Math.min(from + w * TALL, h - least); r++)
      if (detail[r] <= calm && (best < 0 || detail[r] < detail[best] - 0.01)) best = r
    if (best < 0) break
    out.push([x, y + from, w, best - from])
    from = best
  }
  out.push([x, y + from, w, h - from])
  return out
}
/** Rows where a strip may be cut into pages without touching artwork. */
export function pageCuts(g: Gray, target: number, gap = 0.012) {
  const least = Math.max(3, Math.round(g.w * gap))
  const colors = gutterColors(g, least)
  const free = runs(g, 'x', 0, g.h, 0, g.w)
    .filter((r) => r.to - r.from >= least && colors.some((c) => Math.abs(c - r.color) <= NEAR))
    .map((r) => (r.from + r.to) >> 1)
  const cuts: number[] = []
  let from = 0
  for (let i = 0; i < free.length; i++) {
    const next = free[i + 1] ?? g.h
    if (next - from > target && free[i] > from) cuts.push((from = free[i]))
  }
  return cuts
}
