// Drawings made by hand, one after another, like in a flipbook. A film is a list of pictures, each held for
// some frames. A picture is a list of strokes, kept as lines and not as pixels, so it stays sharp at every size.

/** Points of a stroke: x, y and how hard the pen is pressed, from 0 to 1. */
export type Dot = [number, number, number]
export interface Stroke {
  c: string
  /** Width in units of the film. Areas have none. */
  w: number
  /** Opacity, 1 to 99. Full when missing. */
  a?: number
  /** A filled area, or a rubber. A line when missing. */
  is?: 'area' | 'rub'
  /** Lies under everything that was there before it. */
  u?: true
  /** Packed points. Several outlines of an area are separated by a space. */
  p: string
}
export interface Cel {
  /** For how many frames it is held. */
  n: number
  s: Stroke[]
}
export interface Film {
  w: number
  h: number
  fps: number
  /** What is seen after the last picture: it stays when missing. */
  end?: 'loop' | 'gone'
  cels: Cel[]
}
export const MOST_CELS = 5000
const SIGNS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_', PLACE = new Map([...SIGNS].map((c, i) => [c, i]))
/** Places are kept to a quarter of a unit and the pressure in 64 steps, as steps from the point before. */
export function pack(dots: Dot[]): string {
  let out = ''
  const last = [0, 0, 0], put = (v: number) => {
    let n = v < 0 ? -v * 2 - 1 : v * 2
    do {
      const low = n % 32
      n = Math.floor(n / 32)
      out += SIGNS[low + (n ? 32 : 0)]
    } while (n)
  }
  for (const [x, y, q] of dots) [Math.round(x * 4), Math.round(y * 4), Math.round(Math.max(0, Math.min(1, q)) * 63)].forEach((v, i) => (put(v - last[i]), (last[i] = v)))
  return out
}
export function unpack(text: string): Dot[] {
  const out: Dot[] = [], last = [0, 0, 0]
  let n = 0, k = 1, i = 0
  for (const c of text) {
    const v = PLACE.get(c) ?? 0
    n += (v % 32) * k
    if (v >= 32) {
      k *= 32
      continue
    }
    last[i] += n % 2 ? -(n + 1) / 2 : n / 2
    n = 0
    k = 1
    if (++i === 3) out.push([last[0] / 4, last[1] / 4, last[2] / 63]), (i = 0)
  }
  return out
}
const known = new WeakMap<Stroke, Dot[][]>()
export function dotsOf(s: Stroke) {
  let own = known.get(s)
  if (!own) known.set(s, (own = s.p.split(' ').map(unpack)))
  return own
}
const whole = (v: unknown, lo: number, hi: number) => Number.isSafeInteger(v) && (v as number) >= lo && (v as number) <= hi
export function goodFilm(f: unknown): f is Film {
  const q = f as Film
  return !!q && typeof q === 'object' && whole(q.w, 1, 16384) && whole(q.h, 1, 16384) && whole(q.fps, 1, 60) && [undefined, 'loop', 'gone'].includes(q.end) &&
    Array.isArray(q.cels) && q.cels.length > 0 && q.cels.length <= MOST_CELS &&
    q.cels.every((c) => !!c && whole(c.n, 1, 100000) && Array.isArray(c.s) && c.s.length <= 5000 && c.s.every((s) =>
      !!s && typeof s.c === 'string' && /^#[a-f0-9]{6}$/i.test(s.c) && Number.isFinite(s.w) && s.w >= 0 && s.w <= 4096 && (s.a === undefined || whole(s.a, 1, 99)) &&
      [undefined, 'area', 'rub'].includes(s.is) && [undefined, true].includes(s.u) && typeof s.p === 'string' && s.p.length <= 400000 && /^[-\w]+( [-\w]+)*$/.test(s.p)))
}

export const framesOf = (f: Film) => f.cels.reduce((n, c) => n + c.n, 0)
/** Length of the film in milliseconds. */
export const lengthOf = (f: Film) => (framesOf(f) * 1000) / f.fps
/** When picture `i` begins. The next whole millisecond, so that it can already be seen then. */
export const startOf = (f: Film, i: number) => Math.ceil((f.cels.slice(0, i).reduce((n, c) => n + c.n, 0) * 1000) / f.fps - 1e-6)
/** The picture that is seen at a time, or -1. */
export function celAt(f: Film, ms: number): number {
  let n = Math.floor((Math.max(0, ms) * f.fps) / 1000 + 1e-6)
  const all = framesOf(f)
  if (n >= all) {
    if (f.end === 'gone') return -1
    if (f.end !== 'loop') return f.cels.length - 1
    n %= all
  }
  return f.cels.findIndex((c) => (n -= c.n) < 0)
}

/** A smooth way through the dots. The curve touches the middle between two of them, so no corner is left. */
function smooth(dots: Dot[]): Dot[] {
  if (dots.length < 3) return dots
  const mid = (a: Dot, b: Dot): Dot => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], out: Dot[] = [dots[0]]
  let from = dots[0]
  for (let i = 1; i < dots.length - 1; i++) {
    const by = dots[i], to = i === dots.length - 2 ? dots[i + 1] : mid(by, dots[i + 1]), many = Math.max(1, Math.min(12, Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / 5)))
    for (let k = 1; k <= many; k++) {
      const u = k / many, v = 1 - u
      out.push([0, 1, 2].map((n) => v * v * from[n] + 2 * u * v * by[n] + u * u * to[n]) as Dot)
    }
    from = to
  }
  return out
}
/** One stroke as an outline, so that a see-through line does not get darker where it crosses itself. */
function trace(ctx: CanvasRenderingContext2D, dots: Dot[], w: number) {
  const way = smooth(dots), r = (d: Dot) => Math.max(0.15, (w * d[2]) / 2)
  way.forEach((d, i) => {
    const [x, y] = d, own = r(d)
    ctx.moveTo(x + own, y)
    ctx.arc(x, y, own, 0, Math.PI * 2)
    if (!i) return
    const e = way[i - 1], far = Math.hypot(x - e[0], y - e[1])
    if (far < 0.01) return
    // Turning the same way as the circles, or they would cut holes into each other.
    const nx = -(y - e[1]) / far, ny = (x - e[0]) / far, was = r(e)
    ctx.moveTo(e[0] - nx * was, e[1] - ny * was)
    ctx.lineTo(x - nx * own, y - ny * own)
    ctx.lineTo(x + nx * own, y + ny * own)
    ctx.lineTo(e[0] + nx * was, e[1] + ny * was)
    ctx.closePath()
  })
}
export function drawStroke(ctx: CanvasRenderingContext2D, s: Stroke, dots = dotsOf(s)) {
  ctx.save()
  ctx.fillStyle = s.c
  ctx.globalAlpha *= (s.a ?? 100) / 100
  if (s.is === 'rub') ctx.globalCompositeOperation = 'destination-out'
  else if (s.u) ctx.globalCompositeOperation = 'destination-over'
  ctx.beginPath()
  if (s.is === 'area') {
    for (const loop of dots) {
      loop.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
      ctx.closePath()
    }
    ctx.fill('evenodd')
  } else {
    for (const line of dots) trace(ctx, line, s.w)
    ctx.fill()
  }
  ctx.restore()
}
/** A whole picture. The canvas is filled from edge to edge, and what was on it is gone. */
export function drawCel(ctx: CanvasRenderingContext2D, f: Film, i: number) {
  const { width, height } = ctx.canvas
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, width, height)
  ctx.setTransform(width / f.w, 0, 0, height / f.h, 0, 0)
  for (const s of f.cels[i]?.s ?? []) drawStroke(ctx, s)
}

/** Takes away the shake of the hand up to about `by` units, and the points that nobody would miss. */
export function calm(dots: Dot[], by: number): Dot[] {
  const out: Dot[] = []
  let at = dots[0]
  for (const d of dots) {
    // By the way that was gone, or a corner would be cut by few points and kept by many.
    const go = 1 - Math.exp(-Math.hypot(d[0] - at[0], d[1] - at[1]) / Math.max(0.01, by))
    at = [at[0] + (d[0] - at[0]) * go, at[1] + (d[1] - at[1]) * go, at[2] + (d[2] - at[2]) * 0.5]
    const last = out.at(-1)
    if (!last || Math.hypot(at[0] - last[0], at[1] - last[1]) >= 2) out.push(at)
  }
  // The line ends where the pen was lifted.
  const end = dots.at(-1), last = out.at(-1)
  if (end && last && Math.hypot(end[0] - last[0], end[1] - last[1]) > 0.5) out.push([end[0], end[1], last[2]])
  return out
}
/** Distance to the nearest marked point, squared, for every point. */
function away(marked: (i: number) => boolean, w: number, h: number): Float32Array {
  const FAR = 1e9, d = Float32Array.from({ length: w * h }, (_, i) => (marked(i) ? 0 : FAR)), size = Math.max(w, h), f = new Float32Array(size), v = new Int32Array(size), z = new Float32Array(size + 1)
  const pass = (from: number, step: number, n: number) => {
    for (let q = 0; q < n; q++) f[q] = d[from + q * step]
    let k = 0
    v[0] = 0
    z[0] = -Infinity
    z[1] = Infinity
    for (let q = 1; q < n; q++) {
      const meet = () => (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k])
      let s = meet()
      while (s <= z[k]) k--, (s = meet())
      v[++k] = q
      z[k] = s
      z[k + 1] = Infinity
    }
    k = 0
    for (let q = 0; q < n; q++) {
      while (z[k + 1] < q) k++
      d[from + q * step] = (q - v[k]) ** 2 + f[v[k]]
    }
  }
  for (let x = 0; x < w; x++) pass(x, w, h)
  for (let y = 0; y < h; y++) pass(y * w, 1, w)
  return d
}
/**
 * The area around a point up to the lines, as values from 0 to 255. Holes in a line up to twice `gap` wide are
 * closed, and the area reaches a little under the lines. Undefined when the point lies on a line.
 */
export function flood(px: Uint8ClampedArray, w: number, h: number, x: number, y: number, gap: number): Uint8Array | undefined {
  const first = Math.floor(y) * w + Math.floor(x)
  if (x < 0 || y < 0 || x >= w || y >= h) return
  const own = [0, 1, 2, 3].map((n) => px[first * 4 + n])
  // Color says nothing where there is none.
  const other = (i: number) => Math.abs(px[i * 4 + 3] - own[3]) > 90 || (own[3] > 90 && Math.abs(px[i * 4] - own[0]) + Math.abs(px[i * 4 + 1] - own[1]) + Math.abs(px[i * 4 + 2] - own[2]) > 90)
  const wall = away(other, w, h)
  for (let g = gap; ; g = g > 1 ? g / 2 : 0) {
    const shut = g * g
    if (wall[first] <= shut) {
      // Too narrow a place for this gap: try with a smaller one.
      if (g > 0) continue
      return
    }
    const seen = new Uint8Array(w * h), stack = [first]
    seen[first] = 1
    while (stack.length) {
      const i = stack.pop()!, cx = i % w
      for (const j of [cx > 0 ? i - 1 : -1, cx < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < seen.length && !seen[j] && wall[j] > shut) (seen[j] = 1), stack.push(j)
    }
    const near = away((i) => !!seen[i], w, h), reach = g + 1.5
    // One half lies at the edge, so that the outline runs between the points.
    return Uint8Array.from(near, (d) => Math.max(0, Math.min(255, Math.round(255 * (reach + 0.5 - Math.sqrt(d))))))
  }
}
