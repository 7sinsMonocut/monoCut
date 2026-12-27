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
    }
    found.push(box)
  }
  visit([0, 0, g.w, g.h], 0)
  const whole = found.length ? joinScraps(found, g) : []
  return whole.flatMap((b) => (b[3] > b[2] * TALL ? cutTall(g, b) : [b]))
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
