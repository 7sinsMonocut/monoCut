// Characters drawn by monoCut: a flat drawing whose points have a depth, so the head can turn.
// Every part is one entry in a list below. It gets a `Pen`, which knows where head and body are now.
import { drawHost, hostProps, hostStrings, isHost, type Shown } from './host'
import type { Body, Arm } from './puppet'
import { rgb, text, value, type Look, type Prop } from './look'

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
type Dot = [x: number, y: number]
type Spot = [x: number, y: number, z?: number]
/** The picture in heads: how wide and tall, and where the neck is. */
export const SHEET = { w: 5.1, h: 6.6, neck: 1.75, top: 0.55 }
const RAD = Math.PI / 180,
  { sin, cos, abs, max, min, PI, hypot } = Math,
  mix = (a: number, b: number, k: number) => a + (b - a) * k,
  fit = (v: number, a = 0, b = 1) => max(a, min(b, v))

// --- Colors --------------------------------------------------------------------
const css = (c: number[]) => `rgb(${c.map((v) => Math.round(fit(v) * 255)).join()})`
/** Shadows are cooler and richer than the color itself. */
const shade = (hex: string, k = 1) => css(rgb(hex).map((v, i) => v * mix(1, [0.79, 0.7, 0.83][i], k)))
const lighter = (hex: string, k = 0.4) => css(rgb(hex).map((v) => mix(v, 1, k)))
const ink = (hex: string) => css(rgb(hex).map((v, i) => v * [0.36, 0.26, 0.36][i] + [0.05, 0.02, 0.06][i]))

/** Closed or open smooth line through all points. */
function smooth(p: Path2D, d: Dot[], closed = false, start = true) {
  const n = d.length,
    at = (i: number) => (closed ? d[(i + n) % n] : d[fit(i, 0, n - 1)])
  if (start) p.moveTo(...d[0])
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const [a, b, c, e] = [at(i - 1), at(i), at(i + 1), at(i + 2)]
    p.bezierCurveTo(b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6, c[0] - (e[0] - b[0]) / 6, c[1] - (e[1] - b[1]) / 6, c[0], c[1])
  }
  if (closed) p.closePath()
  return p
}
/** Locks of hair: rounded sides that end in a point. The points take turns between notch and tip. */
function locks(p: Path2D, d: Dot[], tipFirst: boolean) {
  for (let i = 1; i < d.length; i++) {
    const [a, b] = [d[i - 1], d[i]],
      down = (i % 2 === 0) === tipFirst
    if (down) p.quadraticCurveTo(mix(a[0], b[0], 0.12), mix(a[1], b[1], 0.68), ...b)
    else p.quadraticCurveTo(mix(a[0], b[0], 0.88), mix(a[1], b[1], 0.32), ...b)
  }
}

export class Pen {
  readonly line = 0.017
  /** How far the head is turned, in radians. */
  readonly yaw: number
  private pitch: number
  private roll: number
  private joint: Dot
  private big: number
  readonly tall: number
  constructor(readonly ctx: Ctx, readonly look: Look | null | undefined, readonly b: Body, readonly t: number, readonly swing: { x: number; y: number }) {
    // A flat drawing breaks when it turns too far, so the end of the way gets softer.
    const soft = (v: number, most: number) => most * Math.tanh(v / most)
    this.yaw = soft(b.yaw + b.turn * 0.5, 48) * RAD
    this.pitch = soft(b.pitch, 34) * RAD
    this.roll = b.roll * RAD
    this.big = this.n('dollHead')
    this.tall = this.n('dollLong')
    this.joint = this.body(0, -0.06, 0.08)
  }
  /** A setting in percent as a factor, and texts and colors. */
  n = (name: string) => value(this.look, name, this.t) / 100
  s = (name: string) => text(this.look, name, DOLL[name])
  /** From the flat head, center at 0, to the picture. `z` is how far it stands out of the face. */
  head = (x: number, y: number, z = 0): Dot => {
    const X = x * cos(this.yaw) + z * sin(this.yaw),
      Z = z * cos(this.yaw) - x * sin(this.yaw),
      Y = (y * cos(this.pitch) - Z * sin(this.pitch) - 0.53) * this.big,
      W = X * this.big,
      r = this.roll + this.b.tilt * RAD * 0.5
    return [this.joint[0] + W * cos(r) - Y * sin(r), this.joint[1] + W * sin(r) + Y * cos(r)]
  }
  /** On the skin of the face, which is round. */
  face = (x: number, y: number, out = 0): Dot => this.head(x * this.n('dollFace'), y, 0.38 * Math.sqrt(max(0, 1 - (x / 0.54) ** 2 - (y / 0.78) ** 2)) + out)
  /** On the hair in front. */
  fringe = (x: number, y: number): Dot => this.head(x, y, 0.42 * Math.sqrt(max(0, 1 - (x / 0.52) ** 2 - (y / 0.8) ** 2)))
  /** Something that hangs: the further down, the more it swings. */
  hang = (x: number, y: number, z: number, from: number, to: number): Dot => {
    const k = fit((y - from) / max(0.1, to - from)) ** 1.5 * min(1.4, to - from),
      [X, Y] = this.head(x, min(y, 0.5), z),
      // Below the chin hair falls straight down and does not turn with the head.
      rest = max(0, y - 0.5) * this.big
    return [X - this.swing.x * k, Y + rest - abs(this.swing.x) * k * 0.25 - this.swing.y * k]
  }
  body = (x: number, y: number, z = 0): Dot => {
    const { b } = this,
      turn = b.turn * RAD * 0.8,
      lean = b.lean * RAD,
      X = x * cos(turn) + z * sin(turn),
      up = 1.75 - y,
      Y = 1.75 - up * cos(lean) + (up > 0 ? up * max(0, sin(lean)) * 0.35 : 0) - (y < 0.9 ? b.breath * 0.012 : 0),
      a = up > 0 ? b.tilt * RAD * fit(up / 1.75, 0, 1.2) : 0,
      H = 1.75 - Y
    return [X * cos(a) + H * sin(a), 1.75 - H * cos(a) + X * sin(a) - b.rise * 5]
  }
  /** Fill, an optional darker part inside, and the outline. */
  cel(p: Path2D, color: string, dark?: Path2D | null, edge = ink(color), width = this.line, fill?: string | CanvasGradient) {
    const { ctx } = this
    ctx.fillStyle = fill ?? color
    ctx.fill(p)
    if (dark) {
      ctx.save()
      ctx.clip(p)
      ctx.fillStyle = shade(color, 0.7)
      ctx.fill(dark)
      ctx.restore()
    }
    if (width) this.stroke(p, edge, width)
  }
  stroke(p: Path2D, color: string, width = this.line, alpha = 1) {
    const { ctx } = this
    ctx.save()
    ctx.globalAlpha *= alpha
    ctx.lineWidth = width
    ctx.strokeStyle = color
    ctx.stroke(p)
    ctx.restore()
  }
  inside(p: Path2D, draw: () => void) {
    this.ctx.save()
    this.ctx.clip(p)
    draw()
    this.ctx.restore()
  }
  shape(d: Dot[], closed = true) {
    return smooth(new Path2D(), d, closed)
  }
  poly(d: Dot[]) {
    const p = new Path2D()
    d.forEach((q, i) => (i ? p.lineTo(...q) : p.moveTo(...q)))
    p.closePath()
    return p
  }
  dot(c: Dot, rx: number, ry = rx, turn = 0) {
    const p = new Path2D()
    p.ellipse(c[0], c[1], max(0, rx), max(0, ry), turn, 0, 7)
    return p
  }
  /** A lock that gets thinner to its tip. */
  strand(from: Spot, way: Spot[], width: number, wave = 0) {
    const all = [from, ...way],
      last = all[all.length - 1][1],
      mid: Dot[] = []
    for (let i = 0; i < all.length - 1; i++)
      for (let k = 0; k < 5; k++) {
        const u = k / 5,
          at = (n: 0 | 1 | 2) => {
            const g = (j: number) => all[fit(j, 0, all.length - 1)][n] ?? 0,
              [p, q, r, s] = [g(i - 1), g(i), g(i + 1), g(i + 2)]
            return q + 0.5 * u * (r - p + u * (2 * p - 5 * q + 4 * r - s + u * (3 * (q - r) + s - p)))
          }
        mid.push(this.hang(at(0) + wave * sin((i + u) * 4) * 0.06, at(1), at(2), from[1], last))
      }
    mid.push(this.hang(all[all.length - 1][0], last, all[all.length - 1][2] ?? 0, from[1], last))
    const left: Dot[] = [], right: Dot[] = []
    mid.forEach((m, i) => {
      const u = i / (mid.length - 1),
        a = mid[max(0, i - 1)], c = mid[min(mid.length - 1, i + 1)],
        d = hypot(c[0] - a[0], c[1] - a[1]) || 1,
        w = (width / 2) * (0.62 + 0.55 * sin(u * 2.5)) * (1 - u ** 3) * this.big
      left.push([m[0] + ((c[1] - a[1]) / d) * w, m[1] - ((c[0] - a[0]) / d) * w])
      right.unshift([m[0] - ((c[1] - a[1]) / d) * w, m[1] + ((c[0] - a[0]) / d) * w])
    })
    const p = smooth(new Path2D(), left)
    p.lineTo(...right[0])
    smooth(p, right, false, false)
    p.closePath()
    return { path: p, mid }
  }
  hairPaint(from: number, to: number) {
    const tip = this.s('dollTip'), c = this.s('dollHairC')
    if (!tip) return undefined
    const a = this.head(0, from), b = this.hang(0, to, 0, from, to),
      g = this.ctx.createLinearGradient(0, a[1], 0, max(a[1] + 0.01, b[1]))
    g.addColorStop(0.35, c)
    g.addColorStop(1, tip)
    return g
  }
  /** One hanging lock with its shadow side. */
  lock(from: Spot, way: Spot[], width: number, wave = 0, color = this.s('dollHairC')) {
    const { path, mid } = this.strand(from, way, width, wave),
      side = new Path2D()
    // Its own shape, moved away from the light.
    side.addPath(path, new DOMMatrix([1, 0, 0, 1, width * 0.42, width * 0.12]))
    const paint = this.hairPaint(from[1], way[way.length - 1][1])
    this.cel(path, color, paint ? null : side, ink(color), this.line, paint)
    this.stroke(smooth(new Path2D(), mid.slice(3, -3)), ink(color), this.line * 0.6, 0.45)
  }
}

// --- Hair -------------------------------------------------------------------------
interface Fringe {
  name: string
  /** Notches and tips from the left side to the right side of the picture. It starts and ends with a tip. */
  cut: Dot[]
  /** Long locks before the ears: how far down, 0 for none. */
  side: number
}
export const FRONT: Record<string, Fringe> = {
  soft: { name: 'Soft fringe', side: 0.62, cut: [[-0.5, 0.2], [-0.37, -0.185], [-0.29, -0.045], [-0.17, -0.245], [-0.03, 0.005], [0.07, -0.255], [0.2, -0.055], [0.33, -0.195], [0.5, 0.2]] },
  straight: { name: 'Straight fringe', side: 0.72, cut: [[-0.5, 0.18], [-0.42, -0.085], [-0.34, -0.045], [-0.25, -0.095], [-0.16, -0.035], [-0.08, -0.095], [0.01, -0.03], [0.1, -0.095], [0.18, -0.035], [0.27, -0.095], [0.35, -0.045], [0.42, -0.085], [0.5, 0.18]] },
  parted: { name: 'Side parting', side: 0.4, cut: [[-0.51, 0.24], [-0.36, -0.165], [-0.3, 0.015], [-0.12, -0.245], [-0.1, -0.065], [0.17, -0.485], [0.3, -0.165], [0.36, -0.245], [0.51, 0.2]] },
  curtain: { name: 'Curtains', side: 0.5, cut: [[-0.51, 0.3], [-0.33, -0.165], [-0.3, 0.005], [0.0, -0.515], [0.3, 0.005], [0.33, -0.165], [0.51, 0.3]] },
  messy: { name: 'Messy', side: 0.28, cut: [[-0.54, 0.22], [-0.42, -0.145], [-0.39, 0.045], [-0.28, -0.215], [-0.18, 0.015], [-0.13, -0.255], [0.0, -0.075], [0.05, -0.275], [0.17, 0.045], [0.22, -0.225], [0.35, -0.025], [0.41, -0.165], [0.54, 0.22]] },
  swept: { name: 'Over one eye', side: 0.5, cut: [[-0.5, 0.36], [-0.41, 0.005], [-0.31, 0.195], [-0.17, -0.105], [-0.07, 0.005], [0.1, -0.285], [0.17, -0.145], [0.33, -0.325], [0.5, 0.16]] },
  short: { name: 'Short', side: 0, cut: [[-0.49, 0.05], [-0.38, -0.245], [-0.27, -0.135], [-0.19, -0.305], [-0.06, -0.125], [0.02, -0.315], [0.15, -0.145], [0.23, -0.305], [0.35, -0.145], [0.4, -0.245], [0.49, 0.05]] },
  back: { name: 'Combed back', side: 0, cut: [[-0.5, 0.05], [-0.4, -0.345], [-0.3, -0.395], [-0.16, -0.475], [0, -0.495], [0.16, -0.475], [0.3, -0.395], [0.4, -0.345], [0.5, 0.05]] },
}
function mane(p: Pen, wide: number, low: number, tips: number, wave = 0, curl = 0) {
  const c = p.s('dollHairC'),
    end = 0.5 + (low - 0.5) * p.tall,
    at = (x: number, y: number) => p.hang(x + wave * 0.045 * sin(y * 7 + (x > 0 ? 1 : 0)), y, -0.22, -0.2, end),
    left: Dot[] = [], right: Dot[] = []
  for (let i = 0; i <= 8; i++) {
    const u = i / 8, y = mix(-0.25, end - 0.12, u),
      w = mix(0.53, wide, fit(u * 1.6) ** 0.8) * (1 - curl * u ** 4)
    left.push(at(-w, y))
    right.push(at(w, y))
  }
  const path = new Path2D()
  path.moveTo(...p.head(0, -0.62))
  path.quadraticCurveTo(...p.head(-0.5, -0.62), ...left[0])
  smooth(path, left, false, false)
  const hem: Dot[] = [left[8]],
    w = wide * (1 - curl)
  for (let i = 0; i < tips * 2 - 1; i++) {
    const u = (i + 1) / (tips * 2)
    hem.push(at(mix(-w, w, u), end + (i % 2 ? -0.13 : 0.06 - 0.12 * abs(u - 0.5)) * min(1, end)))
  }
  hem.push(right[8])
  locks(path, hem, false)
  smooth(path, right.reverse(), false, false)
  path.quadraticCurveTo(...p.head(0.5, -0.62), ...p.head(0, -0.62))
  path.closePath()
  const paint = p.hairPaint(-0.2, end)
  p.cel(path, shade(c, 0.75).replace('rgb', 'rgb'), null, ink(c), p.line, paint)
  if (paint) (p.ctx.save(), (p.ctx.globalAlpha *= 0.28), (p.ctx.fillStyle = shade(c)), p.ctx.fill(path), p.ctx.restore())
  p.inside(path, () => {
    for (let i = 2; i < hem.length - 1; i += 2) {
      const u = (i + 0) / (hem.length - 1), x = mix(-w, w, u)
      p.stroke(p.shape([hem[i], at(x * 0.97, mix(0.3, end, 0.55)), at(x * 0.8, 0.3)], false), ink(c), p.line * 0.6, 0.5)
    }
  })
}
interface Back {
  name: string
  /** The longest locks before the ears that still fit. */
  side: number
  /** Behind the body. */
  draw: (p: Pen) => void
  /** Behind the head, in front of the body. */
  over?: (p: Pen) => void
}
const cap = (p: Pen) => mane(p, 0.5, 0.52, 5, 0, 0.25)
export const BACK: Record<string, Back> = {
  long: { name: 'Long', side: 0.8, draw: (p) => mane(p, 0.66, 2.0, 7) },
  waves: { name: 'Long waves', side: 0.8, draw: (p) => mane(p, 0.76, 1.85, 6, 1) },
  bob: { name: 'Bob', side: 0.12, draw: (p) => mane(p, 0.6, 0.72, 6, 0, 0.12) },
  shoulder: { name: 'To the shoulders', side: 0.4, draw: (p) => mane(p, 0.62, 1.05, 7, 0.3) },
  short: { name: 'Short', side: 0.0, draw: cap },
  ponytail: {
    name: 'Ponytail', side: 0.4,
    draw: (p) => {
      const e = 0.4 + 1.5 * p.tall
      p.lock([0.12, -0.55, -0.4], [[0.62, -0.62, -0.5], [0.9, 0.05, -0.5], [0.82, e * 0.6, -0.4], [0.7, e, -0.4]], 0.42)
      cap(p)
    },
  },
  twintails: {
    name: 'Twin tails', side: 0.5,
    draw: (p) => {
      const e = 0.3 + 1.7 * p.tall
      for (const s of [-1, 1]) p.lock([s * 0.42, -0.38, -0.2], [[s * 0.86, -0.4, -0.2], [s * 1.02, 0.2, -0.2], [s * 0.92, e * 0.65, -0.2], [s * 0.8, e, -0.2]], 0.36, 0.5)
      cap(p)
      for (const s of [-1, 1]) p.cel(p.dot(p.head(s * 0.49, -0.4, -0.15), 0.075, 0.1, s * 0.5), p.s('dollExtraC'))
    },
  },
  buns: {
    name: 'Two buns', side: 0.4,
    draw: (p) => {
      const c = p.s('dollHairC')
      for (const s of [-1, 1]) {
        const at = p.head(s * 0.4, -0.58, -0.15), ball = p.dot(at, 0.22), dark = p.dot([at[0] + 0.07, at[1] + 0.08], 0.2)
        p.cel(ball, c, dark)
        p.stroke(p.shape([[at[0] - 0.1, at[1] + 0.03], [at[0], at[1] - 0.08], [at[0] + 0.1, at[1]]], false), ink(c), p.line * 0.7, 0.6)
      }
      cap(p)
    },
  },
  braids: {
    name: 'Braids', side: 0.1,
    draw: cap,
    over: (p) => {
      const c = p.s('dollHairC'), end = 0.5 + 0.95 * p.tall
      for (const s of [-1, 1]) {
        const n = Math.round(5 + 3 * p.tall)
        for (let i = n; i >= 0; i--) {
          const u = i / n, at = p.hang(s * (0.46 + 0.08 * u), mix(0.4, end, u), 0.05, 0.3, end), r = 0.115 * (1 - u * 0.35)
          p.cel(p.dot(at, r, r * 0.85, s * (i % 2 ? 0.6 : -0.6)), i === n ? p.s('dollExtraC') : c, p.dot([at[0] + 0.06, at[1] + 0.05], r))
        }
      }
    },
  },
}

// --- Eyes ---------------------------------------------------------------------------
interface Eyes {
  name: string
  w: number
  h: number
  /** Outer corner up or down. */
  slant: number
  /** How flat the upper lid is, from round to straight. */
  flat: number
  lash: number
}
export const EYES: Record<string, Eyes> = {
  round: { name: 'Round', w: 0.126, h: 0.15, slant: 0.0, flat: 0, lash: 1 },
  gentle: { name: 'Gentle', w: 0.13, h: 0.13, slant: -0.028, flat: 0.15, lash: 1 },
  cat: { name: 'Cat', w: 0.132, h: 0.13, slant: 0.035, flat: 0.2, lash: 1.2 },
  cool: { name: 'Cool', w: 0.125, h: 0.1, slant: 0.02, flat: 0.6, lash: 0.75 },
  sleepy: { name: 'Sleepy', w: 0.13, h: 0.095, slant: -0.015, flat: 0.9, lash: 0.9 },
}
function eye(p: Pen, side: 1 | -1, shut: number) {
  const { ctx, b } = p,
    kind = EYES[p.s('dollEyes')] ?? EYES.round,
    size = p.n('dollEye'),
    w = kind.w * size,
    h = kind.h * size * (1 + 0.16 * b.surprise - 0.16 * b.anger - 0.1 * b.calm),
    x = side * 0.205, y = 0.085,
    hair = p.s('dollHairC'),
    dark = ink(hair),
    glad = fit(max(b.joy * 1.15 - 0.15, b.calm)),
    closed = max(shut, glad),
    // Closed eyes are bows: down when tired, up when glad.
    bow = shut > glad ? 1 : mix(1, -1, fit(glad * 1.4)),
    slant = (u: number) => -kind.slant * size * u + side * 0,
    upper = (u: number) => {
      const lid = -h * (1 - abs(u) ** mix(2.1, 3.6, kind.flat)) ** mix(0.62, 0.8, kind.flat) * (u < 0 ? 1 - 0.12 * b.anger * -u : 1) + b.sorrow * 0.03 * max(0, u) - b.anger * 0.03 * u,
        down = h * (0.42 * (1 - u * u) * bow + 0.12)
      return mix(lid, down, closed) + slant(u)
    },
    lower = (u: number) => mix(h * 0.72 * (1 - abs(u) ** 2.6) ** 0.7 * (1 - 0.35 * b.joy), h * (0.42 * (1 - u * u) * bow + 0.13), closed) + slant(u) * 0.6,
    at = (u: number, v: number) => p.face(x + side * u * w, y + v),
    steps = [-1, -0.8, -0.55, -0.25, 0.05, 0.35, 0.62, 0.84, 1],
    top = steps.map((u) => at(u, upper(u))),
    open = new Path2D()
  if (closed < 0.93) {
    smooth(open, top)
    smooth(open, steps.slice().reverse().map((u) => at(u, lower(u))), false, false)
    open.closePath()
    const mid = p.face(x + b.lookX * 0.05, y - b.lookY * 0.045 + 0.004),
      edge = p.face(x + b.lookX * 0.05 + 0.08, y),
      squeeze = fit(abs(edge[0] - mid[0]) / (0.08 * max(0.3, 1)), 0.45, 1.1),
      small = 1 - 0.22 * b.surprise,
      rx = 0.088 * size * squeeze * small * (kind.h < 0.11 ? 0.92 : 1), ry = 0.118 * size * small * (kind.h < 0.11 ? 0.84 : 1),
      c = p.s('dollEyeC')
    ctx.fillStyle = '#fffdfd'
    ctx.fill(open)
    p.inside(open, () => {
      const g = ctx.createLinearGradient(0, mid[1] - ry, 0, mid[1] + ry)
      g.addColorStop(0, ink(c))
      g.addColorStop(0.45, c)
      g.addColorStop(1, lighter(c, 0.55))
      const iris = p.dot(mid, rx, ry)
      ctx.fillStyle = g
      ctx.fill(iris)
      p.stroke(iris, ink(c), 0.012)
      ctx.fillStyle = ink(c)
      ctx.fill(p.dot([mid[0], mid[1] - ry * 0.05], rx * 0.42, ry * 0.45))
      // Light from below in the iris, and the shadow of the lid above.
      ctx.save()
      ctx.globalAlpha *= 0.55
      ctx.fillStyle = lighter(c, 0.75)
      ctx.fill(p.dot([mid[0], mid[1] + ry * 0.62], rx * 0.6, ry * 0.24))
      ctx.globalAlpha *= 0.42
      ctx.fillStyle = '#4a3560'
      const over = smooth(new Path2D(), steps.map((u) => at(u, upper(u) + h * 0.3)))
      over.lineTo(...at(1, upper(1) - h)), over.lineTo(...at(-1, upper(-1) - h))
      ctx.fill(over)
      ctx.restore()
      ctx.fillStyle = '#ffffff'
      ctx.fill(p.dot([mid[0] - rx * 0.36, mid[1] - ry * 0.42], rx * 0.36, ry * 0.3, -0.3))
      ctx.fill(p.dot([mid[0] + rx * 0.42, mid[1] + ry * 0.38], rx * 0.15, ry * 0.13))
    })
    p.stroke(smooth(new Path2D(), [0.1, 0.45, 0.75, 0.97].map((u) => at(u, lower(u)))), dark, 0.011, 0.75)
  }
  // The upper lid is thickest above the outer half and ends in lashes.
  const thick = 0.031 * kind.lash * size,
    lid = new Path2D()
  smooth(lid, steps.map((u) => at(u, upper(u) - thick * (0.35 + 0.75 * fit(u * 0.8 + 0.75)))))
  if (kind.lash > 0.8) {
    lid.lineTo(...at(1.24, upper(1) - 0.02 * size * (closed > 0.5 ? -0.6 : 1)))
    lid.lineTo(...at(1.02, upper(1) + 0.004))
    lid.lineTo(...at(1.17, upper(1) + 0.022 * size))
  } else lid.lineTo(...at(1.12, upper(1) + 0.002))
  smooth(lid, steps.slice().reverse().map((u) => at(u, upper(u) + thick * 0.45)), false, false)
  lid.closePath()
  ctx.fillStyle = dark
  ctx.fill(lid)
  if (closed < 0.6) p.stroke(smooth(new Path2D(), [-0.55, -0.1, 0.35, 0.8].map((u) => at(u, upper(u) - 0.043 * size))), dark, 0.009, 0.55 * (1 - closed))
}
function brow(p: Pen, side: 1 | -1) {
  const { b } = p,
    lift = (b.brow * 0.05 + b.surprise * 0.06 + b.joy * 0.02) * -1,
    inner = b.anger * 0.055 - b.sorrow * 0.06, outer = -b.anger * 0.025 + b.sorrow * 0.035,
    y = -0.13 - (p.n('dollEye') - 1) * 0.08,
    d = ([[0.095, 0.012 + inner, 0], [0.2, -0.016 + inner * 0.3, 0], [0.315, 0.012 + outer, 0]] as const).map(([x, v]) => p.face(side * x, y + v + lift)),
    path = smooth(new Path2D(), d)
  path.lineTo(d[2][0], d[2][1] + 0.004)
  smooth(path, [d[2], [d[1][0], d[1][1] + 0.024], [d[0][0], d[0][1] + 0.022]], false, false)
  path.closePath()
  p.ctx.fillStyle = ink(p.s('dollHairC'))
  p.ctx.fill(path)
}
function mouth(p: Pen) {
  const { ctx, b } = p,
    kind = p.s('dollMouth'),
    open = fit(max(b.open, b.joy * 0.42, b.surprise * 0.5) - 0.05 * b.anger),
    round = max(0, -b.wide) + b.surprise * 0.5, wide = max(0, b.wide),
    half = 0.074 * (1 + 0.45 * wide - 0.42 * min(1, round) + 0.42 * b.joy) * (kind === 'wide' ? 1.3 : 1),
    y = 0.335,
    curve = 0.028 * b.smile + 0.03 * b.joy - 0.045 * b.sorrow - 0.03 * b.anger + 0.012 * b.calm,
    drop = open * (0.15 + 0.03 * round),
    line = ink(p.s('dollSkin')),
    at = (u: number, v: number) => p.face(u * half, y + v)
  if (open < 0.08) {
    const l = kind === 'cat' && b.sorrow + b.anger < 0.4
      ? smooth(new Path2D(), [at(-1.05, -0.014), at(-0.55, 0.022), at(0, -0.004), at(0.55, 0.022), at(1.05, -0.014)])
      : smooth(new Path2D(), [at(-1, -curve * 0.5), at(-0.5, curve * 0.45), at(0, curve * 0.75), at(0.5, curve * 0.45), at(1, -curve * 0.5)])
    p.stroke(l, line, 0.017)
    if (kind === 'fang') (ctx.save(), (ctx.fillStyle = '#fff'), ctx.fill(p.poly([at(0.35, curve * 0.5), at(0.68, curve * 0.3), at(0.54, 0.035)])), ctx.restore())
    return
  }
  const lift = curve * 0.6,
    d: Dot[] = [at(-1, -lift), at(-0.5, -lift * 0.1 - drop * 0.12 * (1 + round)), at(0, (kind === 'cat' ? 0.012 : 0) - drop * 0.14 * (1 + round)), at(0.5, -lift * 0.1 - drop * 0.12 * (1 + round)), at(1, -lift), at(0.84, drop * 0.55), at(0.45, drop * 0.92), at(0, drop), at(-0.45, drop * 0.92), at(-0.84, drop * 0.55)],
    path = p.shape(d)
  ctx.fillStyle = '#7a2233'
  ctx.fill(path)
  p.inside(path, () => {
    ctx.fillStyle = '#ee7f8d'
    ctx.fill(p.dot(at(0, drop * 1.02), half * 0.72, drop * 0.42))
    if (round < 0.5 && open > 0.2) {
      ctx.fillStyle = '#fffafa'
      ctx.fill(p.shape([at(-0.8, -0.05), at(0.8, -0.05), at(0.7, drop * 0.1), at(0, drop * 0.16 + 0.006), at(-0.7, drop * 0.1)]))
    }
    if (kind === 'fang') (ctx.fillStyle = '#fff', ctx.fill(p.poly([at(0.3, -0.03), at(0.72, -0.03), at(0.5, drop * 0.42 + 0.01)])))
  })
  p.stroke(path, line, 0.014)
}

// --- Things to wear on the head ----------------------------------------------------------
interface Extra {
  name: string
  behind?: (p: Pen) => void
  front?: (p: Pen) => void
}
const ears = (tall: number, wide: number, lean: number, inner = true) => (p: Pen) => {
  const c = p.s('dollHairC'), i = p.s('dollExtraC')
  for (const s of [-1, 1]) {
    const twitch = p.swing.x * 0.12,
      a = p.head(s * (0.44 + wide * 0.1), -0.36, -0.02), t = p.head(s * (0.4 + lean) - twitch, -0.55 - tall, -0.05), e = p.head(s * (0.38 - wide), -0.6, 0.0),
      put = (k: number): Dot[] => { const m: Dot = [(a[0] + e[0]) / 2, (a[1] + e[1]) / 2]; return [a, t, e].map((q) => [mix(m[0], q[0], k), mix(m[1], q[1], k)] as Dot) },
      ear = (k: number) => { const [q, r, u] = put(k), h = new Path2D(); h.moveTo(...q); h.quadraticCurveTo(mix(q[0], r[0], 0.5) + s * 0.05 * k, mix(q[1], r[1], 0.45), ...r); h.quadraticCurveTo(mix(u[0], r[0], 0.5) - s * 0.0, mix(u[1], r[1], 0.6), ...u); h.closePath(); return h }
    p.cel(ear(1), c)
    if (inner) (p.ctx.save(), p.ctx.clip(ear(1)), (p.ctx.fillStyle = i), p.ctx.fill(ear(0.66)), p.ctx.restore())
  }
}
export const HEADWEAR: Record<string, Extra> = {
  none: { name: 'Nothing' },
  cat: { name: 'Cat ears', front: ears(0.27, 0.26, 0.05) },
  fox: { name: 'Fox ears', front: ears(0.42, 0.24, 0.1) },
  bunny: {
    name: 'Bunny ears',
    behind: (p) => {
      for (const s of [-1, 1]) {
        const sway = p.swing.x * 0.4,
          ear = (k: number) => p.shape([p.head(s * 0.2 - 0.08 * k, -0.5), p.head(s * 0.22 - 0.13 * k - sway * 0.4, -0.88), p.head(s * 0.26 - sway, -0.98 - 0.16 * k), p.head(s * 0.24 + 0.13 * k - sway * 0.5, -0.86), p.head(s * 0.22 + 0.08 * k, -0.5)])
        p.cel(ear(1), '#fbf6f8', null, ink(p.s('dollHairC')))
        p.ctx.fillStyle = p.s('dollExtraC')
        p.ctx.fill(ear(0.5))
      }
    },
  },
  horns: {
    name: 'Horns',
    front: (p) => {
      for (const s of [-1, 1]) {
        const h = new Path2D()
        h.moveTo(...p.head(s * 0.4, -0.4, 0.1))
        h.quadraticCurveTo(...p.head(s * 0.62, -0.62, 0.1), ...p.head(s * 0.42, -0.96, 0.05))
        h.quadraticCurveTo(...p.head(s * 0.4, -0.7, 0.1), ...p.head(s * 0.23, -0.52, 0.15))
        h.closePath()
        p.cel(h, p.s('dollExtraC'), p.shape([p.head(s * 0.5, -0.4, 0.1), p.head(s * 0.62, -0.7, 0.1), p.head(s * 0.42, -0.98, 0.05), p.head(s * 0.42, -0.62, 0.1)]))
      }
    },
  },
  halo: {
    name: 'Halo',
    front: (p) => {
      const c = p.head(0, -0.88, 0), e = p.head(0.4, -0.88, 0), r = Math.atan2(e[1] - c[1], e[0] - c[0]),
        ring = p.dot([c[0], c[1] + 0.02 * sin(p.t / 700)], 0.36, 0.1, r)
      p.stroke(ring, p.s('dollExtraC'), 0.13, 0.22)
      p.stroke(ring, p.s('dollExtraC'), 0.055)
      p.stroke(ring, lighter(p.s('dollExtraC'), 0.7), 0.02)
    },
  },
  headphones: {
    name: 'Headphones',
    front: (p) => {
      const c = p.s('dollExtraC')
      p.stroke(p.shape([p.head(-0.55, 0.0), p.head(-0.5, -0.42), p.head(0, -0.72), p.head(0.5, -0.42), p.head(0.55, 0.0)], false), ink(c), 0.105)
      p.stroke(p.shape([p.head(-0.55, 0.0), p.head(-0.5, -0.42), p.head(0, -0.72), p.head(0.5, -0.42), p.head(0.55, 0.0)], false), c, 0.07)
      for (const s of [-1, 1]) {
        const at = p.head(s * 0.555, 0.08, 0.02), away = p.head(s * 0.655, 0.08, 0.02), w = max(0.07, abs(away[0] - at[0]) + 0.02)
        p.cel(p.dot(at, w, 0.19), c, p.dot([at[0] + 0.06, at[1] + 0.05], w, 0.18))
        p.ctx.fillStyle = lighter(c, 0.6)
        p.ctx.fill(p.dot([at[0] + s * 0.02, at[1]], w * 0.4, 0.075))
      }
    },
  },
  bow: {
    name: 'Bow',
    front: (p) => {
      const c = p.s('dollExtraC'), at = (x: number, y: number) => p.head(0.3 + x * 0.9, -0.5 + y + x * 0.35, 0.12)
      for (const s of [-1, 1]) {
        p.cel(p.shape([at(0, 0), at(s * 0.13, -0.13), at(s * 0.27, -0.12), at(s * 0.26, 0.08), at(s * 0.13, 0.08)]), c, p.shape([at(0, 0), at(s * 0.27, 0.0), at(s * 0.26, 0.12), at(s * 0.1, 0.12)]))
        p.stroke(p.shape([at(s * 0.03, 0), at(s * 0.15, -0.03)], false), ink(c), p.line * 0.8)
      }
      p.cel(p.dot(at(0, 0), 0.055, 0.065), c)
    },
  },
  flower: {
    name: 'Flower',
    front: (p) => {
      const c = p.s('dollExtraC'), m = p.head(-0.4, -0.3, 0.22)
      for (let i = 0; i < 5; i++) p.cel(p.dot([m[0] + 0.082 * sin(i * 1.257), m[1] - 0.082 * cos(i * 1.257)], 0.06, 0.078, i * 1.257), c)
      p.cel(p.dot(m, 0.042), '#ffd75e')
    },
  },
  pins: {
    name: 'Hair pins',
    front: (p) => {
      for (const y of [-0.2, -0.12]) p.cel(p.shape([p.fringe(0.27, y + 0.03), p.fringe(0.3, y), p.fringe(0.44, y + 0.02), p.fringe(0.42, y + 0.055)]), p.s('dollExtraC'), null, undefined, p.line * 0.8)
    },
  },
  beret: {
    name: 'Beret',
    front: (p) => {
      const c = p.s('dollExtraC'), h = p.shape([p.head(-0.5, -0.38, 0.08), p.head(-0.66, -0.56), p.head(-0.4, -0.84), p.head(0.1, -0.86), p.head(0.48, -0.64), p.head(0.46, -0.42, 0.08), p.head(0, -0.47, 0.42)])
      p.cel(h, c, p.shape([p.head(0.1, -0.9), p.head(0.6, -0.7), p.head(0.5, -0.36), p.head(-0.5, -0.33, 0.2), p.head(0.1, -0.58, 0.2)]))
      p.stroke(p.shape([p.head(-0.02, -0.85), p.head(0.0, -0.93)], false), ink(c), 0.045)
    },
  },
  cowlick: {
    name: 'Loose curl',
    front: (p) => {
      const c = p.s('dollHairC'), h = new Path2D(), k = p.swing.x * 0.35
      h.moveTo(...p.head(-0.05, -0.6))
      h.quadraticCurveTo(...p.head(-0.02 - k * 0.4, -0.95), ...p.head(0.26 - k, -0.86))
      h.quadraticCurveTo(...p.head(0.05 - k * 0.4, -0.84), ...p.head(0.04, -0.6))
      p.cel(h, c)
    },
  },
}
const frames = (round: boolean) => (p: Pen) => {
  const c = p.s('dollExtraC')
  for (const s of [-1, 1]) {
    const at = (x: number, y: number) => p.face(s * (0.205 + x), 0.095 + y, 0.06),
      lens = round ? p.shape([0, 1, 2, 3, 4, 5, 6, 7].map((i) => at(0.155 * sin(i * PI / 4), -0.15 * cos(i * PI / 4)))) : p.shape([at(-0.15, -0.09), at(0, -0.1), at(0.16, -0.1), at(0.165, 0.02), at(0.13, 0.1), at(0, 0.115), at(-0.13, 0.09), at(-0.155, 0)])
    p.ctx.save()
    p.ctx.globalAlpha *= 0.13
    p.ctx.fillStyle = '#ffffff'
    p.ctx.fill(lens)
    p.ctx.restore()
    p.stroke(lens, c, 0.022)
    p.stroke(p.shape([at(0.155, -0.03), p.head(s * 0.46, 0.05, 0.0)], false), c, 0.02)
  }
  p.stroke(p.shape([p.face(-0.055, 0.09, 0.06), p.face(0, 0.07, 0.07), p.face(0.055, 0.09, 0.06)], false), c, 0.022)
}
export const FACEWEAR: Record<string, Extra> = {
  none: { name: 'Nothing' },
  round: { name: 'Round glasses', front: frames(true) },
  square: { name: 'Glasses', front: frames(false) },
  patch: {
    name: 'Eye patch',
    front: (p) => {
      p.stroke(p.shape([p.head(-0.48, -0.12, 0.05), p.face(0, -0.08, 0.02), p.head(0.47, 0.16, 0.05)], false), p.s('dollExtraC'), 0.02)
      p.cel(p.shape([p.face(0.06, -0.05, 0.03), p.face(0.2, -0.09, 0.03), p.face(0.35, -0.03, 0.03), p.face(0.34, 0.12, 0.03), p.face(0.21, 0.23, 0.03), p.face(0.08, 0.13, 0.03)]), p.s('dollExtraC'))
    },
  },
  freckles: {
    name: 'Freckles',
    front: (p) => {
      p.ctx.save()
      p.ctx.globalAlpha *= 0.55
      p.ctx.fillStyle = shade(p.s('dollSkin'), 1.6)
      for (const s of [-1, 1]) for (const [x, y] of [[0.17, 0.25], [0.22, 0.28], [0.27, 0.245], [0.24, 0.225]]) p.ctx.fill(p.dot(p.face(s * x, y), 0.009))
      p.ctx.restore()
    },
  },
  whiskers: {
    name: 'Whiskers',
    front: (p) => {
      for (const s of [-1, 1]) for (const k of [-1, 0, 1]) p.stroke(p.shape([p.face(s * 0.26, 0.27 + k * 0.035), p.face(s * 0.4, 0.26 + k * 0.06)], false), ink(p.s('dollSkin')), 0.012, 0.8)
    },
  },
}

// --- Clothes ---------------------------------------------------------------------------------
interface Top {
  name: string
  /** How much of the arm is covered: 0.35 is a short sleeve, 1 reaches the hand. */
  sleeve: number
  loose: number
  /** Behind the head, such as a hood. */
  behind?: (p: Pen) => void
  /** On the body, over its color. */
  draw: (p: Pen, body: Path2D) => void
}
const trunk = (p: Pen, loose = 0) => {
  const w = p.n('dollWide')
  return p.shape(([[-0.17, 0.02], [-0.36, 0.1], [-0.58, 0.2], [-0.63, 0.42], [-0.52 - loose * 0.5, 0.72], [-0.44 - loose, 1.2], [-0.5 - loose, 1.72], [0, 1.78], [0.5 + loose, 1.72], [0.44 + loose, 1.2], [0.52 + loose * 0.5, 0.72], [0.63, 0.42], [0.58, 0.2], [0.36, 0.1], [0.17, 0.02], [0, 0.07]] as Dot[]).map(([x, y]) => p.body(x * w, y)))
}
const folds = (p: Pen, c: string) => {
  for (const d of [[[0.5, 0.8], [0.36, 0.86], [0.24, 0.83]], [[-0.48, 0.92], [-0.36, 1.0], [-0.27, 0.99]], [[0.46, 1.3], [0.32, 1.38], [0.2, 1.37]]] as Dot[][]) p.stroke(p.shape(d.map(([x, y]) => p.body(x, y, 0.2)), false), ink(c), p.line * 0.7, 0.55)
}
const at = (p: Pen) => (x: number, y: number) => p.body(x, y, 0.3 * Math.sqrt(max(0, 1 - (x / 0.62) ** 2)))
const ribbon = (p: Pen, y: number, c: string, long = 0.3) => {
  const k = at(p), s = p.swing.x * 0.12
  for (const d of [-1, 1]) {
    p.cel(p.poly([k(0, y), [k(d * 0.1, y + long)[0] - s, k(0, y + long)[1]], [k(d * 0.2, y + long * 0.85)[0] - s, k(0, y + long * 0.85)[1]]]), c)
    p.cel(p.shape([k(0, y), k(d * 0.12, y - 0.07), k(d * 0.25, y - 0.05), k(d * 0.24, y + 0.08), k(d * 0.11, y + 0.05)]), c, p.shape([k(0, y), k(d * 0.26, y + 0.01), k(d * 0.24, y + 0.1), k(d * 0.1, y + 0.08)]))
  }
  p.cel(p.dot(k(0, y), 0.045, 0.055), c)
}
const neckHole = (p: Pen, deep: number, wide = 0.23) => p.shape([p.body(-wide, 0.05), p.body(-wide * 0.62, 0.05 + deep * 0.7, 0.2), p.body(0, 0.05 + deep, 0.25), p.body(wide * 0.62, 0.05 + deep * 0.7, 0.2), p.body(wide, 0.05), p.body(0, -0.12)])
export const TOPS: Record<string, Top> = {
  tee: {
    name: 'T-shirt', sleeve: 0.36, loose: 0.03,
    draw: (p) => {
      const hole = neckHole(p, 0.12)
      p.cel(hole, p.s('dollSkin'), p.shape([p.body(-0.3, 0), p.body(0.3, 0), p.body(0.2, 0.09, 0.2), p.body(-0.1, 0.1, 0.2)]), ink(p.s('dollTopC')))
      p.stroke(p.shape([p.body(-0.25, 0.05), p.body(-0.16, 0.16, 0.2), p.body(0, 0.2, 0.25), p.body(0.16, 0.16, 0.2), p.body(0.25, 0.05)], false), p.s('dollTopC2'), 0.035)
    },
  },
  hoodie: {
    name: 'Hoodie', sleeve: 1, loose: 0.1,
    behind: (p) => p.cel(p.shape([p.body(-0.5, 0.2, -0.2), p.body(-0.56, -0.1, -0.2), p.body(-0.3, -0.26, -0.2), p.body(0.3, -0.26, -0.2), p.body(0.56, -0.1, -0.2), p.body(0.5, 0.2, -0.2)]), p.s('dollTopC'), p.shape([p.body(-0.36, 0.2, -0.2), p.body(-0.36, -0.12, -0.2), p.body(0.36, -0.12, -0.2), p.body(0.6, 0.2, -0.2)])),
    draw: (p) => {
      const c = p.s('dollTopC'), k = at(p)
      p.cel(neckHole(p, 0.16, 0.26), p.s('dollTopC2'), null, ink(c))
      for (const s of [-1, 1]) {
        p.cel(p.shape([p.body(s * 0.47, 0.17), p.body(s * 0.36, -0.03, 0.1), p.body(s * 0.24, 0.02, 0.2), k(s * 0.12, 0.18), k(0, 0.27), k(s * 0.16, 0.33), p.body(s * 0.36, 0.27, 0.2)]), c)
        const a = k(s * 0.12, 0.29), e = k(s * 0.13, 0.62)
        p.stroke(p.shape([a, [e[0] - p.swing.x * 0.05, mix(a[1], e[1], 0.5)], [e[0] - p.swing.x * 0.12, e[1]]], false), p.s('dollTopC2'), 0.03)
      }
      p.cel(p.shape([k(-0.27, 1.2), k(0.27, 1.2), k(0.38, 1.36), k(0.38, 1.56), k(0, 1.6), k(-0.38, 1.56), k(-0.38, 1.36)]), c, null, ink(c), p.line * 0.8)
      folds(p, c)
    },
  },
  sailor: {
    name: 'Sailor blouse', sleeve: 1, loose: 0,
    draw: (p) => {
      const c = p.s('dollTopC2'), k = at(p)
      p.cel(p.poly([p.body(-0.2, 0.03), k(0, 0.42), p.body(0.2, 0.03)]), p.s('dollSkin'), p.shape([p.body(-0.3, 0), p.body(0.3, 0), p.body(0.16, 0.14, 0.2), p.body(-0.06, 0.15, 0.2)]), ink(c))
      for (const s of [-1, 1]) {
        const wing = p.poly([p.body(s * 0.16, -0.02), p.body(s * 0.4, 0.1), p.body(s * 0.56, 0.3), p.body(s * 0.5, 0.46, 0.1), k(0, 0.5), k(0, 0.42)])
        p.cel(wing, c)
        p.inside(wing, () => p.stroke(p.poly([p.body(s * 0.1, -0.05), p.body(s * 0.36, 0.1), p.body(s * 0.5, 0.29), p.body(s * 0.45, 0.4, 0.1), k(0, 0.43), k(0, 0.3)]), '#ffffff', 0.018, 0.9))
      }
      folds(p, p.s('dollTopC'))
      ribbon(p, 0.5, p.s('dollExtraC'), 0.36)
    },
  },
  blazer: {
    name: 'Blazer and tie', sleeve: 1, loose: 0.03,
    draw: (p) => {
      const c = p.s('dollTopC'), k = at(p), tie = p.s('dollTopC2'), sway = p.swing.x * 0.06
      p.cel(p.poly([p.body(-0.24, 0.02), k(0, 0.95), p.body(0.24, 0.02), p.body(0, 0.0)]), '#fbfbfd', p.poly([p.body(0.02, 0), k(0, 0.95), p.body(0.3, 0)]), ink(c))
      p.cel(p.poly([k(-0.045, 0.2), k(0.045, 0.2), k(0.03, 0.29), [k(0.075, 0.8)[0] - sway, k(0, 0.8)[1]], [k(0, 0.92)[0] - sway, k(0, 0.92)[1]], [k(-0.075, 0.8)[0] - sway, k(0, 0.8)[1]], k(-0.03, 0.29)]), tie)
      for (const s of [-1, 1]) {
        p.cel(p.poly([p.body(s * 0.18, -0.03), p.body(s * 0.25, 0.06, 0.1), k(s * 0.12, 0.27), k(0, 0.16)]), '#ffffff', null, ink(c), p.line * 0.8)
        p.cel(p.poly([p.body(s * 0.25, 0.04), p.body(s * 0.42, 0.16, 0.1), k(s * 0.38, 0.38), k(s * 0.29, 0.4), k(s * 0.32, 0.47), k(0.01 * s, 0.98), k(s * 0.05, 0.75)]), c, null, ink(c))
      }
      p.stroke(p.shape([k(0.01, 0.98), k(0.03, 1.72)], false), ink(c))
      for (const y of [1.08, 1.32]) p.cel(p.dot(k(-0.06, y), 0.03), '#e9c66b', null, ink(c), p.line * 0.7)
      folds(p, c)
    },
  },
  sweater: {
    name: 'Turtleneck', sleeve: 1, loose: 0.06,
    draw: (p) => {
      const c = p.s('dollTopC')
      for (let x = -0.4; x <= 0.41; x += 0.1) p.stroke(p.shape([at(p)(x, 0.35), at(p)(x * 0.95, 1.0), at(p)(x * 1.05, 1.62)], false), ink(c), p.line * 0.5, 0.28)
      p.cel(p.shape([p.body(-0.215, -0.17), p.body(0, -0.13, 0.2), p.body(0.215, -0.17), p.body(0.24, 0.05), p.body(0, 0.14, 0.24), p.body(-0.24, 0.05)]), c, p.shape([p.body(-0.25, -0.2), p.body(0.25, -0.2), p.body(0.22, -0.04, 0.1), p.body(-0.1, -0.05, 0.2)]))
      p.stroke(p.shape([p.body(-0.5, 1.63), at(p)(0, 1.67), p.body(0.5, 1.63)], false), ink(c), p.line * 0.8, 0.7)
    },
  },
  jacket: {
    name: 'Open jacket', sleeve: 1, loose: 0.09,
    draw: (p, body) => {
      const c = p.s('dollTopC'), k = at(p), in_ = p.s('dollTopC2')
      p.inside(body, () => {
        p.cel(p.poly([p.body(-0.24, 0.0), k(-0.2, 0.6), k(-0.24, 1.8), k(0.24, 1.8), k(0.2, 0.6), p.body(0.24, 0.0)]), in_, p.poly([p.body(0.1, 0), k(0.1, 1.8), k(0.4, 1.8), p.body(0.4, 0)]), ink(c))
        p.cel(neckHole(p, 0.12, 0.2), p.s('dollSkin'), p.shape([p.body(-0.3, 0), p.body(0.3, 0), p.body(0.2, 0.09, 0.2), p.body(-0.1, 0.1, 0.2)]), ink(in_))
      })
      for (const s of [-1, 1]) {
        p.cel(p.poly([p.body(s * 0.17, -0.1), p.body(s * 0.33, 0.02), p.body(s * 0.42, 0.17), k(s * 0.25, 0.36), k(s * 0.17, 0.2)]), c)
        p.stroke(p.shape([k(s * 0.22, 0.34), k(s * 0.2, 0.8), k(s * 0.24, 1.74)], false), lighter(c, 0.55), 0.02)
        p.stroke(p.shape([p.body(s * 0.5, 1.2, 0.1), k(s * 0.36, 1.28)], false), ink(c), p.line)
      }
    },
  },
  kimono: {
    name: 'Kimono', sleeve: 0.92, loose: 0.02,
    draw: (p, body) => {
      const c = p.s('dollTopC'), k = at(p), trim = p.s('dollTopC2')
      p.cel(p.poly([p.body(-0.2, 0.0), k(0, 0.4), p.body(0.2, 0.0)]), p.s('dollSkin'), p.shape([p.body(-0.3, 0), p.body(0.3, 0), p.body(0.14, 0.13, 0.2), p.body(-0.06, 0.14, 0.2)]), ink(c))
      const band = (s: number) => p.poly([p.body(s * 0.17, -0.06), p.body(s * 0.29, 0.06), k(-s * 0.16, 0.86), k(-s * 0.3, 0.86)])
      p.cel(band(1), trim)
      p.cel(band(-1), trim)
      p.inside(body, () => {
        p.cel(p.poly([p.body(-0.7, 0.86), k(0, 0.9), p.body(0.7, 0.86), p.body(0.7, 1.34), k(0, 1.38), p.body(-0.7, 1.34)]), p.s('dollExtraC'), p.poly([k(0.2, 0.8), p.body(0.8, 0.8), p.body(0.8, 1.4), k(0.24, 1.4)]))
        p.stroke(p.shape([p.body(-0.6, 1.09), k(0, 1.13), p.body(0.6, 1.09)], false), trim, 0.05)
      })
    },
  },
}
interface Bottom {
  name: string
  draw: (p: Pen) => void
}
function legs(p: Pen, cover: number, c: string, loose = 0) {
  const skin = p.s('dollSkin'), shoe = ink(p.s('dollBottomC'))
  for (const s of [-1, 1]) {
    const leg = (w: number, from: number, to: number) => p.shape([[s * 0.25 - w * 1.25, from], [s * 0.26 - w, mix(from, to, 0.45)], [s * 0.27 - w * 0.72, to], [s * 0.27 + w * 0.72, to], [s * 0.26 + w * 0.98, mix(from, to, 0.45)], [s * 0.25 + w * 1.25, from]])
    p.cel(leg(0.17, 1.6, 4.36), skin, p.shape([[s * 0.29, 1.6], [s * 0.3, 4.4], [s * 0.6, 4.4], [s * 0.6 + 0.2, 1.6]]))
    p.cel(leg(0.15, 3.75, 4.4), '#f7f7fa', null, ink('#a9a9b8'))
    if (cover) p.cel(leg(0.19 + loose, 1.55, mix(1.6, 4.34, cover)), c, p.shape([[s * 0.32, 1.6], [s * 0.33, 4.4], [s * 0.7, 4.4], [s * 0.7 + 0.2, 1.6]]))
    p.cel(p.shape([[s * 0.27 - 0.14, 4.32], [s * 0.27 + 0.14, 4.32], [s * 0.3 + 0.18, 4.56], [s * 0.3, 4.62], [s * 0.3 - 0.18, 4.56]]), lighter(p.s('dollBottomC'), 0.05).replace(/^rgb.*/, shoe))
  }
}
const skirt = (end: number, flare: number) => (p: Pen) => {
  const c = p.s('dollBottomC'), n = 8, sway = p.swing.x * 0.12
  if (end < 3) legs(p, 0, c)
  else legs(p, 0, c)
  const top = (u: number) => p.body(mix(-0.47, 0.47, u), 1.5, 0.1), low = (u: number, d = 0): Dot => [mix(-flare, flare, u) - sway, end + d - 0.09 * (2 * u - 1) ** 2],
    path = new Path2D()
  path.moveTo(...top(0))
  path.quadraticCurveTo(mix(top(0)[0], low(0)[0], 0.6) - 0.04, mix(1.5, end, 0.4), ...low(0))
  for (let i = 1; i <= n; i++) path.quadraticCurveTo(...low((i - 0.5) / n, 0.05), ...low(i / n))
  path.quadraticCurveTo(mix(top(1)[0], low(1)[0], 0.6) + 0.04, mix(1.5, end, 0.4), ...top(1))
  path.closePath()
  p.cel(path, c)
  p.inside(path, () => {
    p.ctx.fillStyle = shade(c)
    for (let i = 0; i < n; i++) p.ctx.fill(p.poly([top((i + 0.75) / n), low((i + 0.55) / n, 0.1), low((i + 1) / n, 0.1), top((i + 1) / n)]))
    for (let i = 1; i < n; i++) p.stroke(p.shape([top(i / n), low(i / n)], false), ink(c), p.line * 0.7, 0.7)
  })
}
export const BOTTOMS: Record<string, Bottom> = {
  skirt: { name: 'Pleated skirt', draw: skirt(2.62, 0.86) },
  longskirt: { name: 'Long skirt', draw: skirt(3.75, 1.0) },
  trousers: { name: 'Trousers', draw: (p) => legs(p, 1, p.s('dollBottomC'), 0.02) },
  wide: { name: 'Wide trousers', draw: (p) => legs(p, 0.98, p.s('dollBottomC'), 0.09) },
  shorts: { name: 'Shorts', draw: (p) => legs(p, 0.34, p.s('dollBottomC'), 0.06) },
}

// --- Arms ----------------------------------------------------------------------------------------
/** Where elbow, hand and the direction of the fingers are. The third number points to the viewer. */
export function reach(a: Arm, side: 1 | -1, upper = 0.82, lower = 0.78) {
  const up = a.up * RAD, front = a.front * RAD, bend = a.bend * RAD, way = a.way * RAD,
    turn = (v: number[]): number[] => [v[0], v[1] * cos(front) + v[2] * sin(front), v[2] * cos(front) - v[1] * sin(front)],
    along = [side * sin(up), -cos(up), 0], above = [side * cos(up), sin(up), 0],
    fore = [0, 1, 2].map((i) => along[i] * cos(bend) + (above[i] * sin(way) + (i === 2 ? cos(way) : 0)) * sin(bend)),
    A = turn(along), F = turn(fore)
  return { elbow: [A[0] * upper, -A[1] * upper, A[2] * upper], hand: [A[0] * upper + F[0] * lower, -A[1] * upper - F[1] * lower, A[2] * upper + F[2] * lower], way: [F[0], -F[1], F[2]] }
}
function limb(d: Dot[], w: number[]) {
  const p = new Path2D()
  d.forEach((q, i) => (p.moveTo(q[0] + w[i], q[1]), p.arc(q[0], q[1], w[i], 0, 7)))
  for (let i = 1; i < d.length; i++) {
    const [a, b] = [d[i - 1], d[i]], l = hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / l, ny = (b[0] - a[0]) / l
    // The same direction as the circles, or the joints become holes.
    p.moveTo(a[0] - nx * w[i - 1], a[1] - ny * w[i - 1])
    p.lineTo(b[0] - nx * w[i], b[1] - ny * w[i])
    p.lineTo(b[0] + nx * w[i], b[1] + ny * w[i])
    p.lineTo(a[0] + nx * w[i - 1], a[1] + ny * w[i - 1])
    p.closePath()
  }
  return p
}
function hand(p: Pen, at: Dot, turn: number, fist: number, side: number) {
  const { ctx } = p, skin = p.s('dollSkin'), line = ink(skin)
  ctx.save()
  ctx.translate(...at)
  ctx.rotate(turn)
  // Along x are the fingers.
  const finger = (y: number, long: number, spread: number) => limb([[0.12, y], [0.12 + long * 0.55 * (1 - fist * 0.75), y + spread * 0.5], [0.12 + long * (1 - fist * 0.95), y + spread]], [0.034, 0.032, 0.025])
  const all = [finger(-0.062, 0.17, -0.045 * (1 - fist)), finger(-0.02, 0.2, -0.012), finger(0.022, 0.19, 0.012), finger(0.062, 0.15, 0.045 * (1 - fist))],
    palm = p.shape([[-0.06, -0.06], [0.05, -0.095], [0.15, -0.09], [0.17, 0], [0.15, 0.09], [0.05, 0.095], [-0.06, 0.06]]),
    thumb = limb([[0.02, side * -0.07], [0.09, side * -0.135 * (1 - fist * 0.55)], [0.15, side * -0.16 * (1 - fist * 0.7)]], [0.036, 0.032, 0.026])
  for (const f of [thumb, ...all, palm]) p.stroke(f, line, p.line * 2)
  ctx.fillStyle = skin
  for (const f of [thumb, palm, ...all]) ctx.fill(f)
  if (fist > 0.45) for (const y of [-0.042, 0, 0.042]) p.stroke(p.shape([[0.08, y], [0.16, y]], false), line, p.line * 0.7, 0.7)
  else for (const y of [-0.042, 0, 0.042]) p.stroke(p.shape([[0.14, y], [0.19, y * 1.1]], false), line, p.line * 0.6, 0.5)
  ctx.restore()
}
function arm(p: Pen, side: 1 | -1, a: Arm, top: Top) {
  const w = p.n('dollWide'),
    lift = max(0, a.up - 60) / 120,
    s = p.body(side * (0.53 - lift * 0.05) * w, 0.33 - lift * 0.08),
    r = reach(a, side),
    tilt = p.b.tilt * RAD,
    put = (v: number[]): Dot => [s[0] + v[0] * cos(tilt) - v[1] * sin(tilt), s[1] + v[1] * cos(tilt) + v[0] * sin(tilt)],
    e = put(r.elbow), h = put(r.hand),
    skin = p.s('dollSkin'), c = p.s('dollTopC'),
    turn = Math.atan2(h[1] - e[1], h[0] - e[0]),
    // Pointing at the viewer the hand is seen from the front.
    short = hypot(h[0] - e[0], h[1] - e[1])
  hand(p, h, short < 0.12 ? -PI / 2 : turn, a.fist, side)
  const bare = limb([s, e, h], [0.13, 0.105, 0.075])
  p.stroke(bare, ink(skin), p.line * 2)
  p.ctx.fillStyle = skin
  p.ctx.fill(bare)
  const full = top.sleeve >= 0.5,
    to = full ? (([a_, b_]: [Dot, Dot], k: number): Dot => [mix(a_[0], b_[0], k), mix(a_[1], b_[1], k)])([e, h], (top.sleeve - 0.5) * 2 * 0.94) : ([mix(s[0], e[0], top.sleeve * 2), mix(s[1], e[1], top.sleeve * 2)] as Dot),
    L = top.loose * 0.5,
    sleeve = full ? limb([s, e, to], [0.155 + L * 0.5, 0.135 + L, (top.sleeve < 1 ? 0.2 : 0.105) + L]) : limb([s, to], [0.16, 0.165 + L]),
    edge = ink(c)
  p.stroke(sleeve, edge, p.line * 2)
  p.ctx.fillStyle = c
  p.ctx.fill(sleeve)
  p.inside(sleeve, () => {
    p.ctx.fillStyle = shade(c)
    const o = 0.07
    p.ctx.fill(full ? limb([[s[0] + o + 0.05, s[1] + o], [e[0] + o, e[1] + o], [to[0] + o, to[1] + o]], [0.1, 0.09, 0.08]) : limb([[s[0] + o + 0.05, s[1] + o], [to[0] + o, to[1] + o]], [0.1, 0.1]))
    if (full) {
      const n: Dot = [-sin(turn), cos(turn)], back = (k: number, q: number): Dot => [to[0] - cos(turn) * k + n[0] * q, to[1] - sin(turn) * k + n[1] * q]
      p.stroke(p.poly([back(0.0, -0.3), back(0.0, 0.3), back(0.09, 0.3), back(0.09, -0.3)]), edge, p.line * 0.8, 0.6)
    }
  })
  return r
}

// --- The whole character ----------------------------------------------------------------------------
/** What a character has when nothing else is chosen. */
export const DOLL: Record<string, string> = {
  dollFront: 'soft', dollBack: 'long', dollEyes: 'round', dollMouth: 'plain', dollTop: 'hoodie', dollBottom: 'skirt', dollWear: 'none', dollGlass: 'none',
  dollSkin: '#ffe3d3', dollHairC: '#6b4a3a', dollTip: '', dollEyeC: '#3f7fd6', dollTopC: '#f2efe9', dollTopC2: '#5a78c8', dollBottomC: '#3a4668', dollExtraC: '#ef6f8f',
}
export const MOUTHSHAPES: Record<string, { name: string }> = { plain: { name: 'Plain' }, cat: { name: 'Cat' }, fang: { name: 'With a fang' }, wide: { name: 'Wide' } }
/** Choices with a list behind them. */
export const PARTS: [setting: string, name: string, list: () => Record<string, { name: string }>][] = [
  ['dollFront', 'Fringe', () => FRONT], ['dollBack', 'Hair', () => BACK], ['dollEyes', 'Eyes', () => EYES], ['dollMouth', 'Mouth', () => MOUTHSHAPES],
  ['dollTop', 'Top', () => TOPS], ['dollBottom', 'Bottom', () => BOTTOMS], ['dollWear', 'On the head', () => HEADWEAR], ['dollGlass', 'On the face', () => FACEWEAR],
]
export const TINTS: [setting: string, name: string][] = [
  ['dollHairC', 'Hair'], ['dollTip', 'Hair tips'], ['dollEyeC', 'Eyes'], ['dollSkin', 'Skin'], ['dollTopC', 'Top'], ['dollTopC2', 'Details'], ['dollBottomC', 'Bottom'], ['dollExtraC', 'Accessories'],
]
// Plain functions, because the list of all settings asks for these while files are still loading.
export function dollProps(): Record<string, Prop> {
  const p = (label: string, min: number, max: number): Prop => ({ group: 'doll', label, def: 100, min, max, step: 1, unit: '%' })
  return { dollEye: p('Eye size', 70, 130), dollFace: p('Face width', 85, 115), dollHead: p('Head size', 75, 130), dollLong: p('Hair length', 20, 200), dollWide: p('Shoulders', 80, 125), ...hostProps() }
}
export function dollStrings(): Record<string, (v: string) => boolean> {
  const tint = (v: string) => /^#[a-f0-9]{6}$/i.test(v)
  return {
    ...Object.fromEntries(['dollFront', 'dollBack', 'dollEyes', 'dollMouth', 'dollTop', 'dollBottom', 'dollWear', 'dollGlass'].map((n) => [n, (v: string) => /^[a-z]{1,20}$/.test(v)])),
    ...Object.fromEntries(['dollSkin', 'dollHairC', 'dollEyeC', 'dollTopC', 'dollTopC2', 'dollBottomC', 'dollExtraC'].map((n) => [n, tint])),
    dollTip: (v) => v === '' || tint(v),
    ...hostStrings(),
  }
}
/** How far hanging things are behind the head: what a weight on a spring does, worked out from the last second. */
function swingOf(body: (before: number) => Body) {
  const STEPS = 18, dt = 0.055, stiff = 8.2, damp = 0.3,
    w = stiff * Math.sqrt(1 - damp * damp),
    now = body(0),
    place = (b: Body) => [sin((b.yaw + b.turn) * RAD) * 0.5 + (b.roll * 0.7 + b.tilt * 1.5) * RAD * 0.9, b.rise * 4 - b.pitch * 0.006]
  let x = 0, y = 0, sum = 0
  for (let i = 0; i < STEPS; i++) {
    const s = i * dt, k = Math.exp(-damp * stiff * s) * sin(w * s + 0.0), [a, c] = place(i ? body(s * 1000) : now)
    x += a * k; y += c * k; sum += k
  }
  const [a, c] = place(now)
  return { x: fit(a - x / sum, -0.8, 0.8), y: fit(c - y / sum, -0.3, 0.3) }
}
const pick = <T>(list: Record<string, T>, id: string, usual: string) => list[id] ?? list[usual]
/** Draws the sheet into the box 0, 0, w, h. `body` tells the pose some milliseconds ago. */
export function drawDoll(ctx: Ctx, w: number, h: number, look: Look | null | undefined, body: (before: number) => Body, t: number, pictures?: (name: string) => Shown | undefined) {
  const b = body(0)
  if (isHost(look)) return drawHost(ctx, w, h, look, b, t, pictures?.('dollPic'), pictures?.('dollPhoto'))
  ctx.save()
  ctx.scale(w / SHEET.w, h / SHEET.h)
  ctx.translate(SHEET.w / 2, SHEET.neck)
  ctx.lineCap = ctx.lineJoin = 'round'
  const p = new Pen(ctx, look, b, t, swingOf(body)),
    hair = p.s('dollHairC'), skin = p.s('dollSkin'),
    fringe = pick(FRONT, p.s('dollFront'), 'soft'), back = pick(BACK, p.s('dollBack'), 'long'),
    top = pick(TOPS, p.s('dollTop'), 'tee'), wear = pick(HEADWEAR, p.s('dollWear'), 'none'), glass = pick(FACEWEAR, p.s('dollGlass'), 'none')
  wear.behind?.(p)
  back.draw(p)
  top.behind?.(p)
  pick(BOTTOMS, p.s('dollBottom'), 'skirt').draw(p)
  // An arm that comes forward is drawn over body and face, the other one before them.
  const ahead = (a: Arm, s: 1 | -1) => {
      const h = reach(a, s).hand
      return h[2] > 0.3 && h[0] * s < 0.12
    },
    armsBack = ([[-1, b.left], [1, b.right]] as [1 | -1, Arm][]).filter(([s, a]) => !ahead(a, s)),
    armsFront = ([[-1, b.left], [1, b.right]] as [1 | -1, Arm][]).filter(([s, a]) => ahead(a, s))
  // Neck
  p.cel(p.shape([p.head(-0.15, 0.3, 0.02), p.body(-0.155, -0.05), p.body(-0.24, 0.1), p.body(0, 0.2, 0.1), p.body(0.24, 0.1), p.body(0.155, -0.05), p.head(0.15, 0.3, 0.02)]), skin, p.shape([p.head(-0.4, 0.3), p.head(0.4, 0.3), p.body(0.2, 0.04), p.body(0, 0.07, 0.2), p.body(-0.16, -0.03)]))
  for (const [s, a] of armsBack) arm(p, s, a, top)
  const trunkPath = trunk(p, top.loose), c = p.s('dollTopC')
  p.cel(trunkPath, c, p.shape([p.body(0.3, 0.0), p.body(0.34, 0.5), p.body(0.28, 1.1), p.body(0.36, 1.8), p.body(0.8, 1.8), p.body(0.8, 0.1)]))
  top.draw(p, trunkPath)
  back.over?.(p)
  // Ears
  for (const s of [-1, 1]) p.cel(p.shape([p.head(s * 0.4, -0.02, -0.02), p.head(s * 0.5, -0.05, -0.04), p.head(s * 0.51, 0.06, -0.04), p.head(s * 0.43, 0.2, 0)]), skin, p.dot(p.head(s * 0.45, 0.07, -0.02), 0.035, 0.07))
  // Face: the chin stands out, so it leads when the head turns.
  const f = p.n('dollFace'),
    outline: Spot[] = [[0.0, -0.55, 0], [0.33, -0.44, 0], [0.45, -0.15, 0], [0.445, 0.08, 0.03], [0.4, 0.24, 0.08], [0.27, 0.4, 0.16], [0.11, 0.505, 0.24], [0, 0.53, 0.27]],
    face = p.shape([...outline, ...outline.slice(1, -1).reverse().map(([x, y, z]): Spot => [-x, y, z])].map(([x, y, z]) => p.head(x * f, y, z)))
  // The hair in front, needed now for its shadow.
  const bangs = new Path2D(), cut = fringe.cut.map(([x, y]) => p.fringe(x, y)),
    crown: Dot[] = [p.head(0.545, -0.1, 0.02), p.head(0.52, -0.36, 0), p.head(0.33, -0.6, 0), p.head(0, -0.68, 0), p.head(-0.33, -0.6, 0), p.head(-0.52, -0.36, 0), p.head(-0.545, -0.1, 0.02)]
  bangs.moveTo(...cut[0])
  locks(bangs, cut, true)
  bangs.lineTo(...crown[0])
  smooth(bangs, crown, false, false)
  bangs.closePath()
  p.cel(face, skin)
  p.inside(face, () => {
    ctx.save()
    ctx.translate(0.012, 0.05)
    ctx.fillStyle = shade(skin, 0.62)
    ctx.fill(bangs)
    ctx.restore()
    const red = fit(0.32 + b.joy * 0.45 + b.calm * 0.2 + b.anger * 0.2)
    for (const s of [-1, 1]) {
      const m = p.face(s * 0.27, 0.235), g = ctx.createRadialGradient(...m, 0, ...m, 0.12)
      g.addColorStop(0, `rgba(255,110,120,${0.5 * red})`)
      g.addColorStop(1, 'rgba(255,110,120,0)')
      ctx.fillStyle = g
      ctx.fill(p.dot(m, 0.12))
    }
  })
  p.stroke(face, ink(skin))
  // Nose: a small shadow on the side away from the light.
  const n = p.face(0.012, 0.21, 0.05)
  p.stroke(p.shape([[n[0] - 0.008, n[1] - 0.012], [n[0] + 0.012, n[1] + 0.012], [n[0] - 0.006, n[1] + 0.02]], false), ink(skin), 0.012, 0.7)
  mouth(p)
  eye(p, -1, b.shutL)
  eye(p, 1, b.shutR)
  if (glass !== FACEWEAR.patch) glass.front?.(p)
  // Side locks
  const hanging = min(fringe.side, back.side)
  if (hanging > 0) {
    const e = 0.18 + (hanging + 0.3) * min(1.3, p.tall)
    for (const s of [-1, 1]) {
      // The one on the far side gives way, or it would hide the eye.
      const far = max(0, s * sin(p.yaw)), o = s * far * 0.16
      p.lock([s * 0.44 + o, -0.34, 0.02], [[s * 0.5 + o, 0.05, 0.02], [s * 0.485 + o, e * 0.62, 0.02], [s * 0.42 + o, e, 0.02]], 0.19 * (1 - far * 0.7))
    }
  }
  p.cel(bangs, hair, null, ink(hair))
  p.inside(bangs, () => {
    // A bright band around the head, broken like light on hair.
    const band = new Path2D(), up: Dot[] = [], low: Dot[] = []
    for (let i = 0; i <= 14; i++) {
      const x = -0.4 + (i * 0.8) / 14, y = -0.29 - 0.12 * cos((x / 0.4) * 1.5) + b.pitch * 0.0012,
        k = 1 - abs(x / 0.4) ** 3
      up.push(p.fringe(x, y - (0.022 + (i % 2) * 0.03) * k))
      low.push(p.fringe(x, y + (0.022 + (i % 3) * 0.018) * k))
    }
    up.forEach((q, i) => (i ? band.lineTo(...q) : band.moveTo(...q)))
    low.reverse().forEach((q) => band.lineTo(...q))
    ctx.save()
    ctx.globalAlpha *= 0.6
    ctx.fillStyle = css(rgb(hair).map((v, i) => mix(v * 1.25 + 0.04, [1, 0.93, 0.88][i], 0.32)))
    ctx.fill(band)
    ctx.restore()
    for (let i = 1; i < fringe.cut.length - 1; i += 2) {
      const [x, y] = fringe.cut[i]
      p.stroke(p.shape([p.fringe(x, y), p.fringe(mix(x, 0, 0.15), y - 0.14), p.fringe(mix(x, 0, 0.45), max(-0.6, y - 0.32))], false), ink(hair), p.line * 0.7, 0.55)
    }
  })
  if (glass === FACEWEAR.patch) glass.front?.(p)
  // Brows show through the hair, so a mood is always readable.
  ctx.save()
  ctx.globalAlpha *= 0.8
  brow(p, -1)
  brow(p, 1)
  ctx.restore()
  wear.front?.(p)
  for (const [s, a] of armsFront) arm(p, s, a, top)
  ctx.restore()
}

/** Characters to start from. Only what differs from `DOLL` is written down. */
export const CAST: { name: string; s: Record<string, string>; v?: Record<string, number> }[] = [
  { name: 'Mika', s: { dollHairC: '#8a5a44', dollEyeC: '#c26a2e' } },
  { name: 'Yuki', s: { dollFront: 'straight', dollBack: 'long', dollHairC: '#dfe6f5', dollTip: '#a9c4f5', dollEyes: 'gentle', dollEyeC: '#5a8fe0', dollTop: 'sailor', dollTopC: '#fafbff', dollTopC2: '#33406e', dollBottomC: '#33406e', dollExtraC: '#5f8ff0' } },
  { name: 'Ren', s: { dollFront: 'messy', dollBack: 'short', dollHairC: '#2e3445', dollEyes: 'cool', dollEyeC: '#3fa7a0', dollTop: 'jacket', dollTopC: '#30364a', dollTopC2: '#f1f1f4', dollBottom: 'trousers', dollBottomC: '#232735', dollExtraC: '#3fc1b0' }, v: { dollEye: 94, dollWide: 112 } },
  { name: 'Nyra', s: { dollFront: 'swept', dollBack: 'waves', dollHairC: '#7b5cc9', dollTip: '#f08ac0', dollEyes: 'cat', dollEyeC: '#e0a52a', dollMouth: 'fang', dollTop: 'hoodie', dollTopC: '#2c2a38', dollTopC2: '#b48cff', dollBottomC: '#4b3f78', dollWear: 'cat', dollExtraC: '#f7a7c4' } },
  { name: 'Sora', s: { dollFront: 'parted', dollBack: 'short', dollHairC: '#e2b65c', dollEyes: 'gentle', dollEyeC: '#3c8f5a', dollTop: 'blazer', dollTopC: '#39507a', dollTopC2: '#b23a48', dollBottom: 'trousers', dollBottomC: '#5b6070' }, v: { dollEye: 95, dollWide: 108 } },
  { name: 'Hana', s: { dollFront: 'curtain', dollBack: 'buns', dollHairC: '#3b2a35', dollEyeC: '#b0485e', dollTop: 'kimono', dollTopC: '#e8a5b4', dollTopC2: '#fff4ee', dollBottom: 'longskirt', dollBottomC: '#e8a5b4', dollWear: 'flower', dollExtraC: '#c33d5c' } },
  { name: 'Pixel', s: { dollFront: 'soft', dollBack: 'twintails', dollHairC: '#3fc3c9', dollEyeC: '#e0568a', dollMouth: 'cat', dollTop: 'hoodie', dollTopC: '#ffffff', dollTopC2: '#ff7fb0', dollBottomC: '#2f3550', dollWear: 'headphones', dollExtraC: '#ff7fb0' } },
  { name: 'Noah', s: { dollFront: 'short', dollBack: 'short', dollSkin: '#b97a56', dollHairC: '#231b1e', dollEyeC: '#7a4a28', dollTop: 'sweater', dollTopC: '#d98d3a', dollBottom: 'wide', dollBottomC: '#4a4038', dollGlass: 'round', dollExtraC: '#3a2f2c' }, v: { dollEye: 92, dollWide: 112 } },
]
