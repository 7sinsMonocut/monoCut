// The host: a body in a suit whose head is a picture of the user, as in talking videos without a face.
// It moves with the same controls as every avatar. Lengths are in heads: the round picture is 1 wide, its center is at 0, 0.
import { DOLL, drawDoll, reach, SHEET } from './doll'
import { rgb, text, value, type Look, type Prop } from './look'
import { POSES, type Arm, type Body } from './puppet'

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
type Dot = [x: number, y: number]
export interface Shown { image: CanvasImageSource; w: number; h: number }
const { sin, cos, abs, max, min, PI, hypot, atan2 } = Math,
  RAD = PI / 180,
  mix = (a: number, b: number, k: number) => a + (b - a) * k,
  fit = (v: number, a = 0, b = 1) => max(a, min(b, v))

/** Bodies to choose from. The empty one is the drawn character. */
export const BODIES: Record<string, { name: string; about: string }> = {
  suit: { name: 'Suit', about: 'Your picture as the head of a figure in a suit' },
  head: { name: 'Head only', about: 'Your picture floats by itself' },
  photo: { name: 'Photo', about: 'A real suit, or a cut-out photo of your own' },
}
export const NECKS: Record<string, string> = { tie: 'Tie', bow: 'Bow tie', open: 'Open collar' }
export const SHAPES: Record<string, string> = { round: 'Round', soft: 'Rounded square', free: 'As it is (cut-out)' }
/** What a host has when nothing else is chosen. */
export const HOST: Record<string, string> = {
  dollBody: 'suit', dollPic: '', dollPhoto: '', dollNeck: 'tie', dollShape: 'round', dollSquare: '1', dollSkin: '#e9b48f', dollTopC: '#23262e', dollTopC2: '#22365e', dollShirtC: '#f5f7fb', dollExtraC: '#f4f6fa', dollRingC: '#ffffff',
}
export const isHost = (look: Look | null | undefined) => !!text(look, 'dollBody')
/** The part of the plane that is drawn: how wide and tall, and what is above the middle of the head. */
export const stageOf = (look: Look | null | undefined) => (!isHost(look) ? { w: SHEET.w, h: SHEET.h, above: SHEET.neck } : text(look, 'dollBody') === 'head' ? { w: 2.2, h: 2.2, above: 1.1 } : { w: 5.8, h: 5.06, above: 1.46 })

export function hostProps(): Record<string, Prop> {
  const p = (label: string, def: number, min_: number, max_: number): Prop => ({ group: 'host', label, def, min: min_, max: max_, step: 1, unit: '%' })
  return {
    dollZoom: p('Picture zoom', 100, 100, 500), dollPicX: { ...p('Picture sideways', 0, -100, 100), unit: '' }, dollPicY: { ...p('Picture up and down', 0, -100, 100), unit: '' },
    dollRing: { ...p('Ring', 0, 0, 20), unit: '' }, dollSize: p('Body picture size', 100, 20, 300), dollDrop: { ...p('Body picture lower', 0, -100, 100), unit: '' },
  }
}
export function hostStrings(): Record<string, (v: string) => boolean> {
  const word = (v: string) => /^[a-z]{0,20}$/.test(v), id = (v: string) => /^[-a-z0-9]{0,80}$/i.test(v), tint = (v: string) => /^#[a-f0-9]{6}$/i.test(v)
  return { dollBody: word, dollNeck: word, dollShape: word, dollSquare: (v) => v === '' || v === '1', dollPic: id, dollPhoto: id, dollShirtC: tint, dollRingC: tint }
}

// --- Color and light -------------------------------------------------------------
/** The color under more or less light. Black cloth still catches some. */
const tone = (hex: string, k: number, a = 1) => {
  const c = rgb(hex).map((v, i) => fit(v * min(k, 1) * (k < 1 ? [0.97, 0.98, 1.03][i] : 1) + max(0, k - 1) * (0.16 + (1 - v) * 0.22)) * 255)
  return `rgba(${c.map(Math.round).join()},${a})`
}
/** Threads of the cloth, drawn once. */
let weave: HTMLCanvasElement | undefined
function cloth() {
  if (weave) return weave
  const c = (weave = document.createElement('canvas')), n = 96
  c.width = c.height = n
  const x = c.getContext('2d')!, d = x.createImageData(n, n)
  let seed = 7
  for (let i = 0; i < n * n; i++) {
    seed = (seed * 16807) % 2147483647
    const px = i % n, py = (i / n) | 0, up = (px + py * 2) % 6 < 3 ? 1 : 0, r = seed / 2147483647, v = up ? 255 : 0
    d.data.set([v, v, v, 10 + r * 20], i * 4)
  }
  x.putImageData(d, 0, 0)
  return c
}

/** Goes smoothly through all points. */
function smooth(p: Path2D, d: Dot[], closed = false, start = true) {
  const n = d.length, at = (i: number) => (closed ? d[(i + n) % n] : d[fit(i, 0, n - 1)])
  if (start) p.moveTo(...d[0])
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const [a, b, c, e] = [at(i - 1), at(i), at(i + 1), at(i + 2)]
    p.bezierCurveTo(b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6, c[0] - (e[0] - b[0]) / 6, c[1] - (e[1] - b[1]) / 6, c[0], c[1])
  }
  if (closed) p.closePath()
  return p
}
const curve = (d: Dot[], closed = false) => smooth(new Path2D(), d, closed)
function poly(d: Dot[]) {
  const p = new Path2D()
  d.forEach((q, i) => (i ? p.lineTo(...q) : p.moveTo(...q)))
  p.closePath()
  return p
}

class Tailor {
  readonly suit: string
  readonly skin: string
  readonly wide: number
  readonly big: number
  constructor(readonly ctx: Ctx, readonly look: Look | null | undefined, readonly b: Body, readonly t: number) {
    this.suit = this.s('dollTopC')
    this.skin = this.s('dollSkin')
    this.wide = value(look, 'dollWide', t) / 100
    this.big = value(look, 'dollHead', t) / 100
  }
  s = (name: string) => text(this.look, name, HOST[name] ?? '')
  /** From the body standing still to the picture. `z` is how far something stands out of the chest. */
  at = (x: number, y: number, z = 0): Dot => {
    const { b } = this, HIP = 3.6, turn = b.turn * RAD * 0.8, lean = b.lean * RAD, up = HIP - y,
      near = 1 + sin(lean) * 0.13 * fit(up / 2.6, 0, 1.3), high = up * mix(1, cos(lean), 0.9) + (y < 1.7 ? b.breath * 0.014 : 0),
      X = (x * (1 + b.breath * 0.004) * cos(turn) + z * sin(turn)) * near,
      a = b.tilt * RAD * 0.8 * fit(up / 2.8, 0, 1.15)
    return [X * cos(a) + high * sin(a), HIP - high * cos(a) + X * sin(a) - b.rise * 4]
  }
  fill(p: Path2D, paint: string | CanvasGradient | CanvasPattern) {
    this.ctx.fillStyle = paint
    this.ctx.fill(p)
  }
  /** A line with soft sides: folds and shadows, without a blur that some browsers lack. */
  soft(p: Path2D, color: (alpha: number) => string, width: number, alpha: number) {
    const { ctx } = this
    const n = width > 0.055 ? 7 : 3
    ctx.save()
    // Only on what is there already, never beside the figure.
    ctx.globalCompositeOperation = 'source-atop'
    ctx.strokeStyle = color(1 - (1 - min(0.97, alpha * 0.92)) ** (1 / n))
    for (let i = 0; i < n; i++) {
      ctx.lineWidth = width * (1 - (i * 0.86) / n)
      ctx.stroke(p)
    }
    ctx.restore()
  }
  dark = (a: number) => `rgba(4,6,14,${a})`
  bright = (a: number) => tone(this.suit, 1.9, a)
  inside(p: Path2D, draw: () => void) {
    this.ctx.save()
    this.ctx.clip(p)
    draw()
    this.ctx.restore()
  }
  glow(c: Dot, r: number, color: (alpha: number) => string, alpha: number) {
    const g = this.ctx.createRadialGradient(...c, 0, ...c, r)
    g.addColorStop(0, color(alpha))
    g.addColorStop(0.5, color(alpha * 0.42))
    g.addColorStop(1, color(0))
    this.ctx.save()
    this.ctx.globalCompositeOperation = 'source-atop'
    this.ctx.fillStyle = g
    this.ctx.fillRect(c[0] - r, c[1] - r, 2 * r, 2 * r)
    this.ctx.restore()
  }
  threads(p: Path2D, alpha = 1) {
    const { ctx } = this, pattern = ctx.createPattern(cloth(), 'repeat')
    if (!pattern) return
    pattern.setTransform(new DOMMatrix([1 / 230, 0, 0, 1 / 230, 0, 0]))
    ctx.save()
    ctx.globalAlpha *= alpha
    this.fill(p, pattern)
    ctx.restore()
  }
}

// --- The suit ----------------------------------------------------------------------
function torso(k: Tailor) {
  const { ctx, at, suit } = k, w = k.wide, both = [-1, 1] as const
  const side = (s: number): Dot[] => [at(s * 0.2, 0.6), at(s * 0.42, 0.7), at(s * 0.66 * w, 0.79), at(s * 0.86 * w, 0.89), at(s * 0.9 * w, 1.12), at(s * 0.83 * w, 1.55), at(s * 0.74 * w, 2.15), at(s * 0.75 * w, 2.65), at(s * 0.82 * w, 3.2), at(s * 0.85 * w, 3.68)]
  const coat = new Path2D()
  smooth(coat, side(-1))
  coat.lineTo(...at(0.85 * w, 3.68))
  smooth(coat, side(1).reverse(), false, false)
  coat.closePath()

  const cloth_ = ctx.createLinearGradient(...at(-0.9 * w, 1.6), ...at(0.9 * w, 1.6))
  for (const [p, l] of [[0, 0.5], [0.14, 0.86], [0.3, 1.16], [0.46, 0.92], [0.56, 0.95], [0.72, 1.08], [0.88, 0.74], [1, 0.42]]) cloth_.addColorStop(p, tone(suit, l))
  k.fill(coat, cloth_)
  k.inside(coat, () => {
    // Shoulders catch the light, the waist lies in its own shadow, folds pull towards the button.
    for (const s of both) {
      k.glow(at(s * 0.56 * w, 0.9), 0.42, k.bright, s < 0 ? 0.5 : 0.34)
      k.glow(at(s * 0.42 * w, 1.62, 0.2), 0.42, k.bright, s < 0 ? 0.3 : 0.18)
      k.glow(at(s * 0.8 * w, 2.15), 0.4, k.dark, 0.4)
      for (const [x, y, a] of s < 0 ? [[0.6, 1.95, 0.3], [0.66, 2.32, 0.34]] : [[0.62, 2.12, 0.36], [0.5, 2.52, 0.22]]) {
        k.soft(curve([at(s * 0.13, 2.27 + (y - 2.2) * 0.2, 0.2), at(s * mix(0.13, x, 0.5), mix(2.27, y, 0.62), 0.2), at(s * x * w, y)]), k.dark, 0.075, a)
        k.soft(curve([at(s * 0.17, 2.23 + (y - 2.2) * 0.2, 0.2), at(s * mix(0.13, x, 0.5), mix(2.23, y, 0.62) - 0.045, 0.2), at(s * x * w, y - 0.05)]), k.bright, 0.045, a * 0.5)
      }
      // Dart, and the seam where the sleeve is set in
      k.soft(curve([at(s * 0.5 * w, 1.75, 0.2), at(s * 0.46 * w, 2.3, 0.2), at(s * 0.5 * w, 2.75, 0.2)]), k.dark, 0.02, 0.8)
      // Pocket with its flap
      const flap = poly([at(s * 0.34, 2.72, 0.2), at(s * 0.68 * w, 2.66, 0.1), at(s * 0.7 * w, 2.83, 0.1), at(s * 0.35, 2.9, 0.2)])
      k.soft(poly([at(s * 0.34, 2.74, 0.2), at(s * 0.68 * w, 2.68, 0.1), at(s * 0.71 * w, 2.87, 0.1), at(s * 0.35, 2.94, 0.2)]), k.dark, 0.05, 0.7)
      k.fill(flap, tone(suit, s < 0 ? 1.03 : 0.93))
      k.soft(curve([at(s * 0.34, 2.72, 0.2), at(s * 0.68 * w, 2.66, 0.1)]), k.dark, 0.022, 1)
    }
  })
  k.threads(coat)

  // Below the button the coat opens.
  const open = new Path2D(), a0 = at(0.03, 2.36, 0.25)
  open.moveTo(...a0)
  open.quadraticCurveTo(...at(0.04, 3.1, 0.22), ...at(0.34, 3.7, 0.18))
  open.lineTo(...at(-0.24, 3.7, 0.18))
  open.quadraticCurveTo(...at(-0.03, 3.1, 0.22), ...a0)
  k.fill(open, tone(suit, 0.42))

  // The collar behind the neck
  const linen = k.s('dollShirtC'), behind = poly([at(-0.24, 0.47), at(0.24, 0.47), at(0.32, 0.72), at(-0.32, 0.72)])
  k.fill(behind, tone(linen, 0.62))
  // Neck, in the shadow of the head
  const neck = poly([at(-0.21, 0.2), at(0.21, 0.2), at(0.235, 0.7), at(0, 1.1, 0.1), at(-0.235, 0.7)]), g = ctx.createLinearGradient(...at(-0.24, 0.5), ...at(0.24, 0.5))
  for (const [p, l] of [[0, 0.6], [0.3, 0.98], [0.55, 0.9], [1, 0.5]]) g.addColorStop(p, tone(k.skin, l))
  k.fill(neck, g)
  k.inside(neck, () => {
    k.glow(at(0, 0.42), 0.34, (a) => tone(k.skin, 0.3, a), 0.8)
    for (const s of both) k.soft(curve([at(s * 0.15, 0.4, 0.1), at(s * 0.04, 0.78, 0.12)]), (a) => tone(k.skin, 0.4, a), 0.05, 0.5)
  })

  // Shirt
  const shirt = poly([at(-0.25, 0.58), at(0, 0.98, 0.16), at(0.25, 0.58), at(0.4, 1.0, 0.2), at(0.05, 2.12, 0.26), at(-0.4, 1.0, 0.2)]), sg = ctx.createLinearGradient(...at(-0.4, 1.3), ...at(0.4, 1.3))
  for (const [p, l] of [[0, 0.62], [0.28, 0.97], [0.5, 0.8], [0.72, 0.95], [1, 0.58]]) sg.addColorStop(p, tone(linen, l))
  k.fill(shirt, sg)
  const kind = k.s('dollNeck') || 'tie', silk = k.s('dollTopC2'), sway = k.b.tilt * 0.0035 + sin(k.b.turn * RAD) * 0.03
  k.inside(shirt, () => {
    for (const s of both) {
      k.soft(curve([at(s * 0.14, 1.15, 0.2), at(s * 0.19, 1.45, 0.2), at(s * 0.09, 1.9, 0.2)]), k.dark, 0.045, 0.2)
      k.soft(curve([at(s * 0.4, 0.95, 0.2), at(s * 0.03, 2.14, 0.26)]), k.dark, 0.16, 0.55)
    }
    if (kind !== 'tie') {
      k.soft(curve([at(0.035, 1.0, 0.22), at(0.035, 2.1, 0.25)]), k.dark, 0.014, 0.6)
      for (const y of [1.18, 1.5, 1.82]) {
        const c = new Path2D(), m = at(0, y, 0.23)
        c.arc(...m, 0.018, 0, 7)
        k.fill(c, tone(linen, 0.72))
      }
    }
    if (kind === 'open') {
      const skin = poly([at(-0.24, 0.5), at(0.24, 0.5), at(0.015, 1.34, 0.22)]), h = ctx.createLinearGradient(...at(0, 0.6), ...at(0, 1.3))
      h.addColorStop(0, tone(k.skin, 0.55))
      h.addColorStop(0.5, tone(k.skin, 0.94))
      h.addColorStop(1, tone(k.skin, 0.8))
      k.fill(skin, h)
      k.soft(curve([at(-0.12, 0.92, 0.14), at(-0.02, 1.02, 0.18)]), (a) => tone(k.skin, 0.45, a), 0.035, 0.5)
      k.soft(curve([at(0.12, 0.92, 0.14), at(0.03, 1.02, 0.18)]), (a) => tone(k.skin, 0.45, a), 0.035, 0.5)
    }
  })
  if (kind === 'tie') {
    const blade = new Path2D(), low = (x: number, y: number) => at(x - sway * (y - 1), y, 0.27)
    blade.moveTo(...at(-0.062, 0.99, 0.25))
    blade.bezierCurveTo(...low(-0.08, 1.3), ...low(-0.15, 1.6), ...low(-0.16, 1.95))
    blade.lineTo(...low(-0.08, 2.3))
    blade.lineTo(...low(0.08, 2.3))
    blade.lineTo(...low(0.16, 1.95))
    blade.bezierCurveTo(...low(0.15, 1.6), ...low(0.08, 1.3), ...at(0.062, 0.99, 0.25))
    blade.closePath()
    const knot = curve([at(-0.105, 0.83, 0.22), at(0, 0.815, 0.25), at(0.105, 0.83, 0.22), at(0.085, 0.93, 0.26), at(0.058, 1.02, 0.26), at(0, 1.035, 0.27), at(-0.058, 1.02, 0.26), at(-0.085, 0.93, 0.26)], true)
    k.inside(shirt, () => {
      k.soft(blade, k.dark, 0.1, 0.4)
      const tg = ctx.createLinearGradient(...low(-0.16, 1.6), ...low(0.16, 1.6))
      for (const [p, l] of [[0, 0.62], [0.32, 1.22], [0.55, 0.98], [1, 0.52]]) tg.addColorStop(p, tone(silk, l))
      k.fill(blade, tg)
      k.inside(blade, () => {
        for (let y = 0.9; y < 2.5; y += 0.055) {
          ctx.lineWidth = 0.011
          ctx.strokeStyle = tone(silk, 1.7, 0.28)
          ctx.stroke(poly([low(-0.2, y + 0.12), low(0.2, y - 0.08)]))
        }
        k.glow(at(0, 1.03, 0.26), 0.17, k.dark, 0.7)
        k.soft(curve([at(0, 1.06, 0.26), low(0.012, 1.3)]), k.dark, 0.035, 0.7)
      })
    })
    k.soft(knot, k.dark, 0.05, 0.4)
    const kg = ctx.createLinearGradient(...at(-0.1, 0.86, 0.24), ...at(0.1, 1.0, 0.24))
    for (const [p, l] of [[0, 0.8], [0.35, 1.3], [0.65, 1], [1, 0.55]]) kg.addColorStop(p, tone(silk, l))
    k.fill(knot, kg)
  }
  // Collar
  for (const s of both) {
    const wing = poly([at(s * 0.225, 0.5), at(s * 0.31, 0.66, 0.05), at(s * 0.215, 1.06, 0.22), at(s * (kind === 'open' ? 0.13 : 0.075), 0.86, 0.22)]), h = ctx.createLinearGradient(...at(s * 0.08, 0.8), ...at(s * 0.3, 0.8))
    h.addColorStop(0, tone(linen, 0.99))
    h.addColorStop(1, tone(linen, 0.8))
    k.soft(wing, k.dark, 0.06, 0.4)
    k.fill(wing, h)
    k.soft(curve([at(s * 0.31, 0.66, 0.05), at(s * 0.215, 1.06, 0.22)]), k.dark, 0.012, 0.5)
  }
  if (kind === 'bow') {
    for (const s of both) {
      const loop = curve([at(s * 0.02, 0.9, 0.28), at(s * 0.13, 0.82, 0.3), at(s * 0.27, 0.79, 0.26), at(s * 0.285, 0.93, 0.26), at(s * 0.27, 1.06, 0.26), at(s * 0.13, 1.02, 0.3), at(s * 0.02, 0.96, 0.28)], true), h = ctx.createLinearGradient(...at(0, 0.8, 0.28), ...at(0, 1.06, 0.28))
      h.addColorStop(0, tone(silk, 1.25)); h.addColorStop(0.5, tone(silk, 0.95)); h.addColorStop(1, tone(silk, 0.55))
      k.soft(loop, k.dark, 0.06, 0.5)
      k.fill(loop, h)
      for (const y of [0.88, 0.96]) k.soft(curve([at(s * 0.04, 0.93, 0.3), at(s * 0.18, y, 0.3)]), k.dark, 0.03, 0.8)
    }
    const m = curve([at(-0.05, 0.86, 0.3), at(0.05, 0.86, 0.3), at(0.055, 0.93, 0.3), at(0.045, 1, 0.3), at(-0.045, 1, 0.3), at(-0.055, 0.93, 0.3)], true)
    k.fill(m, tone(silk, 1.05))
    k.soft(m, k.dark, 0.02, 0.7)
  }
  // Lapels: the right one in the picture lies on top.
  for (const s of both) {
    const lapel = new Path2D()
    lapel.moveTo(...at(s * 0.27, 0.57))
    lapel.bezierCurveTo(...at(s * 0.37, 0.86, 0.12), ...at(s * 0.3, 1.36, 0.24), ...at(s < 0 ? 0 : -0.035, 2.17, 0.28))
    lapel.lineTo(...at(0.02, 2.24, 0.28))
    lapel.bezierCurveTo(...at(s * 0.24, 1.96, 0.26), ...at(s * 0.5, 1.6, 0.24), ...at(s * 0.61, 1.19, 0.2))
    lapel.lineTo(...at(s * 0.44, 1.11, 0.22))
    lapel.lineTo(...at(s * 0.53, 1.02, 0.18))
    lapel.quadraticCurveTo(...at(s * 0.46, 0.78, 0.1), ...at(s * 0.33, 0.61))
    lapel.closePath()
    k.soft(lapel, k.dark, 0.11, 0.55)
    const h = ctx.createLinearGradient(...at(s * 0.18, 1.3, 0.24), ...at(s * 0.58, 1.12, 0.2))
    h.addColorStop(0, tone(suit, s < 0 ? 0.86 : 0.8))
    h.addColorStop(0.55, tone(suit, s < 0 ? 1.2 : 1.06))
    h.addColorStop(1, tone(suit, s < 0 ? 1.28 : 1.12))
    k.fill(lapel, h)
    k.threads(lapel)
    k.soft(curve([at(s * 0.27, 0.8, 0.1), at(s * 0.36, 0.99, 0.18), at(s * 0.44, 1.11, 0.22)]), k.dark, 0.016, 0.9)
    ctx.lineWidth = 0.008
    ctx.strokeStyle = tone(suit, 1.75, 0.6)
    ctx.stroke(lapel)
  }
  k.soft(curve([at(-0.035, 2.17, 0.28), at(0.02, 2.36, 0.26), at(0.045, 2.6, 0.24)]), k.dark, 0.03, 0.8)
  for (const y of [2.27]) {
    const c = new Path2D(), m = at(0.05, y, 0.28)
    c.arc(...m, 0.036, 0, 7)
    k.soft(c, k.dark, 0.05, 0.6)
    k.fill(c, tone(suit, 0.5))
    ctx.lineWidth = 0.007
    ctx.strokeStyle = tone(suit, 1.8, 0.6)
    ctx.stroke(c)
  }
  // Breast pocket
  if (text(k.look, 'dollSquare')) {
    const c = k.s('dollExtraC'), q = poly([at(0.4, 1.5, 0.2), at(0.43, 1.37, 0.2), at(0.5, 1.42, 0.2), at(0.565, 1.28, 0.19), at(0.6, 1.38, 0.18), at(0.655, 1.33, 0.17), at(0.665, 1.46, 0.17)]), h = ctx.createLinearGradient(...at(0.42, 1.3, 0.2), ...at(0.64, 1.5, 0.2))
    h.addColorStop(0, tone(c, 1)); h.addColorStop(1, tone(c, 0.72))
    k.soft(q, k.dark, 0.04, 0.35)
    k.fill(q, h)
    k.soft(curve([at(0.5, 1.42, 0.2), at(0.51, 1.5, 0.2)]), k.dark, 0.018, 0.5)
    k.soft(curve([at(0.6, 1.38, 0.18), at(0.58, 1.48, 0.2)]), k.dark, 0.018, 0.5)
  }
  const welt = poly([at(0.385, 1.5, 0.2), at(0.68, 1.455, 0.17), at(0.685, 1.53, 0.17), at(0.39, 1.58, 0.2)])
  k.soft(welt, k.dark, 0.035, 0.6)
  k.fill(welt, tone(suit, 1.08))
}

/** A part of an arm that gets thinner, round like a tube under light from the upper left. */
function tube(k: Tailor, a: Dot, b: Dot, wa: number, wb: number, paint: (light: number) => string, dim = 1) {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = hypot(dx, dy) || 1e-3, n: Dot = [-dy / l, dx / l], p = new Path2D()
  // Seen from the front it is a disc.
  p.moveTo(a[0] + n[0] * wa, a[1] + n[1] * wa)
  p.lineTo(b[0] + n[0] * wb, b[1] + n[1] * wb)
  p.arc(b[0], b[1], wb, atan2(n[1], n[0]), atan2(-n[1], -n[0]), true)
  p.lineTo(a[0] - n[0] * wa, a[1] - n[1] * wa)
  p.arc(a[0], a[1], wa, atan2(-n[1], -n[0]), atan2(n[1], n[0]), true)
  p.closePath()
  const w = max(wa, wb), g = k.ctx.createLinearGradient(a[0] - n[0] * w, a[1] - n[1] * w, a[0] + n[0] * w, a[1] + n[1] * w), lit = 0.5 - 0.26 * (n[0] * 0.75 + n[1] * 0.66)
  g.addColorStop(0, paint((0.42 + max(0, 0.5 - lit) * 1.3) * dim))
  g.addColorStop(fit(lit - 0.24, 0.02, 0.96), paint(0.9 * dim))
  g.addColorStop(fit(lit, 0.03, 0.97), paint(1.2 * dim))
  g.addColorStop(fit(lit + 0.24, 0.04, 0.98), paint(0.88 * dim))
  g.addColorStop(1, paint((0.42 + max(0, lit - 0.5) * 1.3) * dim))
  k.fill(p, g)
  return p
}
const UPPER = 0.93, LOWER = 0.95
function hand(k: Tailor, at: Dot, turn: number, a: Arm, side: number) {
  const { ctx } = k, light = (l: number) => tone(k.skin, mix(1, l, 0.62)), line = (al: number) => tone(k.skin, 0.32, al),
    // Which side the thumb is on follows the way an arm turns.
    th = fit(3 * (side * sin(turn) - 0.4 * cos(turn)), -1, 1) || 1
  ctx.save()
  ctx.translate(...at)
  ctx.rotate(turn)
  ctx.scale(1.2, 1.2)
  const fingers = [0, 1, 2, 3].map((i) => {
    const shut = fit(i ? a.fist : a.fist * (1 - a.point)), y = th * [0.081, 0.028, -0.025, -0.073][i] * mix(1, 0.92, shut), long = [0.235, 0.262, 0.24, 0.19][i] * mix(1, 0.3, shut ** 0.9),
      spread = th * [0.022, 0.006, -0.006, -0.02][i] * (1 - shut) * (a.point > 0.5 && !i ? 0.2 : 1), r = [0.037, 0.038, 0.036, 0.031][i]
    return { y, long, spread, r, shut }
  })
  const palm = curve([[-0.1, -0.075], [0.02, -0.1], [0.14, -0.118], [0.225, -0.108], [0.235, 0], [0.225, 0.108], [0.14, 0.118], [0.02, 0.1], [-0.1, 0.075]], true),
    root: Dot = [0.02, th * 0.075], bend: Dot = [mix(0.13, 0.15, a.fist), th * mix(0.165, 0.12, a.fist)], tip: Dot = [mix(0.255, 0.215, a.fist), th * mix(0.185, 0.035, a.fist)]
  const drawThumb = () => {
    tube(k, root, bend, 0.05, 0.041, light, 0.96)
    tube(k, bend, tip, 0.04, 0.03, light, 0.98)
  }
  if (a.fist < 0.5) drawThumb()
  const pg = ctx.createLinearGradient(0, -0.12, 0, 0.12)
  for (const [p, l] of [[0, 0.72], [0.35, 1.08], [0.7, 0.98], [1, 0.7]]) pg.addColorStop(p, light(l))
  k.fill(palm, pg)
  for (const f of [fingers[3], fingers[2], fingers[1], fingers[0]]) {
    const from: Dot = [0.2, f.y], mid: Dot = [0.2 + f.long * 0.52, f.y + f.spread * 0.5 + th * 0.006], to: Dot = [0.2 + f.long, f.y + f.spread]
    tube(k, from, mid, f.r * 1.06, f.r, light)
    const p = tube(k, mid, to, f.r, f.r * 0.8, light)
    void p
    if (f.shut < 0.6) {
      const nail = new Path2D()
      nail.ellipse(to[0] + f.r * 0.1, to[1], f.r * 0.5, f.r * 0.42, 0, 0, 7)
      k.fill(nail, tone(k.skin, 1.28, 0.35))
      k.soft(curve([[mid[0], mid[1] - f.r * 0.7], [mid[0] + 0.006, mid[1] + f.r * 0.7]]), line, 0.012, 0.22)
    } else k.glow([0.2 + f.long * 0.5, f.y], f.r * 1.3, (al) => tone(k.skin, 1.35, al), 0.3)
  }
  for (const y of [0.057, 0.002, -0.052]) k.soft(curve([[0.17, th * y], [0.21 + 0.16 * (1 - a.fist) + 0.05 * a.fist, th * y * 1.06]]), line, 0.018, 0.5)
  if (a.fist >= 0.5) drawThumb()
  k.glow([-0.05, 0], 0.13, (al) => tone(k.skin, 0.4, al), 0.4)
  ctx.restore()
}
/** Shoulder, elbow and hand in the picture, and how far the hand is in front. */
function joints(k: Tailor, side: 1 | -1, a: Arm) {
  const lift = fit((a.up - 40) / 120), s = k.at(side * (0.79 - lift * 0.08) * k.wide, 1.05 - lift * 0.1), r = reach(a, side, UPPER, LOWER), tilt = k.b.tilt * RAD * 0.8,
    put = (v: number[]): Dot => [s[0] + v[0] * cos(tilt) - v[1] * sin(tilt), s[1] + v[1] * cos(tilt) + v[0] * sin(tilt)]
  return { s, e: put(r.elbow), h: put(r.hand), z: r.hand[2] }
}
function sleeve(k: Tailor, side: 1 | -1, a: Arm) {
  const { s, e, h } = joints(k, side, a), { suit, ctx } = k, light = (l: number) => tone(suit, l), linen = k.s('dollShirtC'),
    turn = atan2(h[1] - e[1], h[0] - e[0]), short = hypot(h[0] - e[0], h[1] - e[1]), along = (p: Dot, by: number): Dot => [p[0] + cos(turn) * by, p[1] + sin(turn) * by], dim = side < 0 ? 1 : 0.92
  // The shadow an arm throws on the body
  ctx.save()
  ctx.lineCap = ctx.lineJoin = 'round'
  const path = new Path2D()
  path.moveTo(s[0] + 0.02, s[1] + 0.12)
  path.lineTo(e[0] + 0.02, e[1] + 0.05)
  path.lineTo(h[0] + 0.02, h[1] + 0.05)
  ctx.globalCompositeOperation = 'source-atop'
  k.soft(path, k.dark, 0.62, 0.55)
  ctx.restore()
  const draws = (upperFirst: boolean) => {
    const upper = () => {
      const p = tube(k, s, e, 0.2, 0.165, light, dim)
      k.inside(p, () => {
        // Cloth pulls from the shoulder to the elbow.
        const n = atan2(e[1] - s[1], e[0] - s[0]), on = (u: number, v: number): Dot => [mix(s[0], e[0], u) - sin(n) * v, mix(s[1], e[1], u) + cos(n) * v]
        for (const [u, d, al] of [[0.38, 0.16, 0.2], [0.72, side * -0.15, 0.3], [0.9, side * -0.13, 0.36]]) {
          k.soft(curve([on(u - 0.1, d * 1.4), on(u, d * 0.3), on(u + 0.05, -d * 0.4)]), k.dark, 0.07, al)
          k.soft(curve([on(u - 0.14, d * 1.3), on(u - 0.045, d * 0.25), on(u + 0.01, -d * 0.4)]), k.bright, 0.045, al * 0.55)
        }
        k.threads(p)
      })
    }
    const lower = () => {
      hand(k, along(h, 0.03), short < 0.16 ? -PI / 2 : turn, a, side)
      tube(k, along(h, -0.1), along(h, 0.045), 0.118, 0.116, (l) => tone(linen, l * 0.95))
      const p = tube(k, e, along(h, -0.055), 0.165, 0.13, light, dim * 1.02)
      k.inside(p, () => {
        const on = (u: number, v: number): Dot => [mix(e[0], h[0], u) - sin(turn) * v, mix(e[1], h[1], u) + cos(turn) * v], sharp = fit(a.bend / 90)
        for (const [u, d, al] of [[0.1, side * 0.16, 0.18 + sharp * 0.3], [0.24, side * 0.15, 0.12 + sharp * 0.26], [0.55, side * -0.13, 0.18]]) {
          k.soft(curve([on(u - 0.06, d * 1.3), on(u, d * 0.3), on(u + 0.06, -d * 0.4)]), k.dark, 0.06, al)
          k.soft(curve([on(u - 0.1, d * 1.2), on(u - 0.04, d * 0.25), on(u + 0.02, -d * 0.4)]), k.bright, 0.04, al * 0.5)
        }
        // The end of the sleeve turns away from the light. Three buttons sit on it.
        k.soft(curve([on(0.955, -0.2), on(0.945, 0), on(0.955, 0.2)]), k.dark, 0.035, 0.8)
        k.threads(p)
      })
      if (short > 0.4)
        for (const u of [0.8, 0.86, 0.92]) {
          const c = new Path2D(), d = side * (sin(turn) > 0 ? 1 : -1) * -0.085
          c.arc(mix(e[0], h[0], u) - sin(turn) * d, mix(e[1], h[1], u) + cos(turn) * d, 0.014, 0, 7)
          k.fill(c, tone(suit, 0.35))
        }
    }
    if (upperFirst) (upper(), lower())
    else (lower(), upper())
  }
  draws(true)
  // Where the sleeve is set in, the cloth goes on
  k.glow(k.at(side * 0.72 * k.wide, 0.96), 0.3, (al) => tone(suit, side < 0 ? 1.12 : 0.98, al), 0.95)
  const lift = fit((a.up - 40) / 120), seam = curve([k.at(side * 0.8 * k.wide, 0.86 + lift * 0.03), k.at(side * 0.665 * k.wide, 1.02, 0.08), k.at(side * 0.62 * k.wide, 1.26, 0.12)])
  k.soft(seam, k.dark, 0.05, 0.55 * (1 - lift * 0.5))
}

// --- The head -----------------------------------------------------------------------
/** While no picture is chosen, one of the drawn characters looks out. */
const STANDIN: Record<string, string> = { dollFront: 'messy', dollBack: 'short', dollHairC: '#e8ecf6', dollEyes: 'cool', dollEyeC: '#3f8fe0', dollTop: 'jacket', dollTopC: '#1f2937', dollTopC2: '#f1f1f4', dollExtraC: '#3f8fe0' }
let blank: HTMLCanvasElement | undefined, sheet: HTMLCanvasElement | undefined
function standIn(b: Body): Shown {
  const c = (blank ??= document.createElement('canvas')), n = 360
  c.width = c.height = n
  const x = c.getContext('2d')!, g = x.createLinearGradient(0, 0, 0, n), u = n / 1.62
  g.addColorStop(0, '#2f9e8f')
  g.addColorStop(1, '#0d3b4a')
  x.fillStyle = g
  x.fillRect(0, 0, n, n)
  x.translate(n / 2 - 2.55 * u, n / 2 - 1.2 * u)
  const rest: Body = { ...b, yaw: 0, pitch: 0, roll: 0, turn: 0, lean: 0, tilt: 0, rise: 0, left: { ...b.left, up: 8, front: 0, bend: 8, way: 0 }, right: { ...b.right, up: 8, front: 0, bend: 8, way: 0 } }
  drawDoll(x, 5.1 * u, 6.6 * u, { s: { ...DOLL, ...STANDIN } }, () => rest, 0)
  return { image: c, w: n, h: n }
}
function head(k: Tailor, pic: Shown | undefined, floats: boolean) {
  const { ctx, b, look, t } = k, shape = k.s('dollShape') || 'round', soft = (v: number, most: number) => most * Math.tanh(v / most),
    // A flat picture shows a turn less than a face, so it does a little more.
    yaw = soft(b.yaw * 1.35 + b.turn * 0.4, 62) * RAD, pitch = soft(b.pitch * 1.4, 46) * RAD, roll = (b.roll + b.tilt * 0.4) * RAD + yaw * 0.16, R = 0.5 * k.big,
    // Speaking, it bounces a little.
    talk = b.open * 0.05, joint = floats ? ([0, 0.5 - b.rise * 5 - b.breath * 0.02] as Dot) : k.at(0, 0.62, 0.02), up = (floats ? 0.5 : 0.52) + (R - 0.5) * 0.92,
    near = 1 + sin(b.lean * RAD) * (floats ? 0.35 : 0.2),
    mx = sin(yaw) * 0.3, my = -up - sin(pitch) * 0.2,
    cx = joint[0] + mx * cos(roll) - my * sin(roll), cy = joint[1] + mx * sin(roll) + my * cos(roll),
    FAR = 3.4
  // From the flat disc, -1 to 1, to the picture. `z` lies behind it.
  const on = (x: number, y: number, z = 0): Dot => {
    const X = x * cos(yaw) + z * sin(yaw), Z = z * cos(yaw) - x * sin(yaw), Y = y * cos(pitch) - Z * sin(pitch), Q = FAR / (FAR - Z * cos(pitch) - y * sin(pitch)) * R * near,
      px = X * Q * (1 - talk * 0.6), py = Y * Q * (1 + talk)
    return [cx + px * cos(roll) - py * sin(roll), cy + px * sin(roll) + py * cos(roll)]
  }
  const face = pic ?? standIn(b), zoom = value(look, 'dollZoom', t) / 100, free = shape === 'free',
    wide = free ? (face.w / face.h) * 1.12 : 1, tall = free ? 1.12 : 1,
    edge = (grow = 1, z = 0) => {
      const d: Dot[] = []
      for (let i = 0; i < 72; i++) {
        const a = (i / 72) * 2 * PI, c = cos(a), s = sin(a)
        // The rounded square is a circle with a higher power.
        const q = shape === 'soft' ? 0.92 / (abs(c) ** 5 + abs(s) ** 5) ** 0.2 : 1
        d.push(on(c * q * grow, s * q * grow, z))
      }
      return curve(d, true)
    }
  const paint = () => {
    const side = min(face.w, face.h) / zoom, sw = free ? face.w / zoom : side, sh = free ? face.h / zoom : side,
      // The picture slides a little inside its frame, so a turn is seen at once.
      sx = fit((face.w - sw) * (0.5 + value(look, 'dollPicX', t) / 200), 0, face.w - sw), sy = fit((face.h - sh) * (0.5 + value(look, 'dollPicY', t) / 200), 0, face.h - sh),
      n = abs(yaw) + abs(pitch) < 0.004 ? 1 : 90, m = free ? 1 : 1.012
    if (n === 1) {
      const a = on(-wide * m, -tall * m), c = on(wide * m, -tall * m), d = on(-wide * m, tall * m)
      ctx.save()
      ctx.transform(c[0] - a[0], c[1] - a[1], d[0] - a[0], d[1] - a[1], a[0], a[1])
      ctx.drawImage(face.image, sx, sy, sw, sh, 0, 0, 1, 1)
      ctx.restore()
      return
    }
    // Turned: column by column from a copy that is not larger than needed.
    const size = hypot(ctx.getTransform().a, ctx.getTransform().b) * 2 * R * near, c_ = (sheet ??= document.createElement('canvas')), W = Math.round(fit(size * wide, 64, 1400)), H = Math.round(fit(size * tall, 64, 1400))
    if (c_.width !== W || c_.height !== H) (c_.width = W), (c_.height = H)
    const flat = c_.getContext('2d')!
    flat.clearRect(0, 0, W, H)
    flat.imageSmoothingQuality = 'high'
    flat.drawImage(face.image, sx, sy, sw, sh, 0, 0, W, H)
    for (let i = 0; i < n; i++) {
      const x0 = Math.floor((i / n) * W), x1 = Math.floor(((i + 1) / n) * W), more = min(W, x1 + 3), u = (x: number) => ((x / W) * 2 - 1) * wide * m,
        a = on(u(x0), -tall * m), d = on(u(x0), tall * m), l = on(u(x0), 0), q = on(u(more), 0), w = more - x0
      ctx.save()
      ctx.transform((q[0] - l[0]) / w, (q[1] - l[1]) / w, (d[0] - a[0]) / H, (d[1] - a[1]) / H, a[0], a[1])
      ctx.drawImage(c_, x0, 0, w, H, 0, 0, w, H)
      ctx.restore()
    }
  }
  ctx.imageSmoothingQuality = 'high'
  if (free) return paint()
  if (!floats) {
    // Its shadow on neck and collar
    ctx.save()
    ctx.globalCompositeOperation = 'source-atop'
    k.glow([cx + 0.03, cy + 0.14], 0.6 * k.big, k.dark, 0.6)
    ctx.restore()
  }
  const ring = value(look, 'dollRing', t) / 100, color = k.s('dollRingC'), out = 1 + ring
  // It is as thick as a coin, seen when it turns.
  if (abs(yaw) + abs(pitch) > 0.05) for (const z of [-0.09, -0.06, -0.03]) k.fill(edge(out, z), ring ? tone(color, 0.62) : tone('#4a5160', 0.9))
  if (ring) k.fill(edge(out), color)
  const disc = edge()
  k.inside(disc, () => {
    paint()
    const g = ctx.createLinearGradient(...on(-0.7 + yaw, -1), ...on(0.7 + yaw, 1))
    g.addColorStop(0, `rgba(255,255,255,${0.1 + max(0, -yaw) * 0.2})`)
    g.addColorStop(0.45, 'rgba(255,255,255,0)')
    g.addColorStop(1, `rgba(0,4,16,${0.16 + max(0, yaw) * 0.25})`)
    k.fill(disc, g)
  })
}

/** Poses of the suit that comes as photos. */
export const SHOTS = ['rest', 'crossed', 'finger', 'chin', 'open']
const armsOf = (left: Arm, right: Arm) => ([[left, -1], [right, 1]] as [Arm, 1 | -1][]).flatMap(([a, side]) => (({ elbow, hand }) => [...elbow, ...hand])(reach(a, side, UPPER, LOWER)))
let stands: { pose: string; flip: boolean; at: number[] }[] | undefined
/** The photo whose arms are closest to where they are now, perhaps mirrored. */
export function shotOf(b: Body): { pose: string; flip: boolean } {
  stands ??= SHOTS.flatMap((pose) => {
    const v = POSES[pose].v, arm = (side: string): Arm => ({ up: v[`arm${side}Up`] ?? 14, front: v[`arm${side}Front`] ?? 0, bend: v[`arm${side}Bend`] ?? 14, way: v[`arm${side}Way`] ?? 0, fist: 0, point: 0 })
    return [{ pose, flip: false, at: armsOf(arm('L'), arm('R')) }, { pose, flip: true, at: armsOf(arm('R'), arm('L')) }]
  })
  const now = armsOf(b.left, b.right), far = (at: number[]) => at.reduce((n, v, i) => n + (v - now[i]) ** 2, 0)
  // The mirrored one only when it is clearly closer, so nothing flickers.
  return stands.reduce((best, x) => (far(x.at) + (x.flip ? 0.05 : 0) < far(best.at) + (best.flip ? 0.05 : 0) ? x : best))
}
/** The hand at the chin lies over the picture. Its outline in the photo, in shares. */
const HAND: Dot[] = [[0.533, 0.085], [0.526, 0.07], [0.487, 0.079], [0.448, 0.105], [0.43, 0.14], [0.4, 0.218], [0.386, 0.24], [0.452, 0.297], [0.472, 0.24], [0.517, 0.202], [0.524, 0.175], [0.513, 0.126], [0.495, 0.112]]
/** A picture of a body: it breathes and bends from the hips, row by row. */
function photo(k: Tailor, pic: Shown, shot?: { pose: string; flip: boolean }, part?: Dot[]) {
  const { ctx } = k, size = value(k.look, 'dollSize', k.t) / 100, top = (shot ? 0.222 : 0.42) + value(k.look, 'dollDrop', k.t) / 100, tall = (shot ? 3.3 : 3.2) * size, wide = (pic.w / pic.h) * tall, n = 48, m = shot?.flip ? -1 : 1, now = ctx.getTransform(),
    // Rows lie one and a half pixels over each other: no seam shows.
    lap = 1 + min(1, (1.5 * n) / Math.max(1, tall * Math.hypot(now.c, now.d)))
  ctx.save()
  if (part) ctx.clip(curve(part.map(([x, y]) => k.at(m * (x - 0.5) * wide, top + y * tall)), true))
  for (let i = 0; i < n; i++) {
    const y0 = top + (tall * i) / n, a = k.at((-m * wide) / 2, y0), b = k.at((m * wide) / 2, y0), c = k.at((-m * wide) / 2, y0 + tall / n), over = i < n - 1 ? lap : 1
    if (y0 > 3.7) break
    ctx.save()
    ctx.transform(b[0] - a[0], b[1] - a[1], c[0] - a[0], c[1] - a[1], a[0], a[1])
    ctx.drawImage(pic.image, 0, (pic.h * i) / n, pic.w, min((pic.h / n) * over, pic.h - (pic.h * i) / n), 0, 0, 1, over)
    ctx.restore()
  }
  ctx.restore()
}
/** Draws the host into the box 0, 0, w, h. */
export function drawHost(ctx: Ctx, w: number, h: number, look: Look | null | undefined, b: Body, t: number, pictures?: (name: string, pose?: string) => Shown | undefined) {
  const stage = stageOf(look), k = new Tailor(ctx, look, b, t), kind = text(look, 'dollBody'), face = pictures?.('dollPic'), shot = kind === 'photo' && text(look, 'dollPhoto') === 'suit' ? shotOf(b) : undefined, own = kind === 'photo' ? pictures?.('dollPhoto', shot?.pose) : undefined
  ctx.save()
  ctx.scale(w / stage.w, h / stage.h)
  ctx.translate(stage.w / 2, stage.above)
  ctx.lineCap = ctx.lineJoin = 'round'
  if (kind === 'head') head(k, face, true)
  else if (own) {
    photo(k, own, shot)
    head(k, face, false)
    if (shot?.pose === 'chin') photo(k, own, shot, HAND)
  } else {
    const arms = ([[-1, b.left], [1, b.right]] as [1 | -1, Arm][]).map(([side, a]) => ({ ...joints(k, side, a), side, a })),
      // A hand at the chin is over the picture, arms behind the back are under the coat.
      over = arms.filter((x) => x.z > 0.25 && x.h[1] < 0.95 && abs(x.h[0]) < 0.75), back = arms.filter((x) => x.z < -0.35), rest = arms.filter((x) => !over.includes(x) && !back.includes(x))
    for (const x of back) sleeve(k, x.side, x.a)
    torso(k)
    // Of crossed arms the higher one lies on top.
    for (const x of rest.sort((p, q) => q.h[1] - p.h[1])) sleeve(k, x.side, x.a)
    head(k, face, false)
    for (const x of over) sleeve(k, x.side, x.a)
  }
  ctx.restore()
}
