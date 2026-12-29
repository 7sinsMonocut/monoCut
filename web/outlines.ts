// Masks made of curved lines. An item can have several. Each adds to what is shown, takes away from it
// or keeps only what lies inside, and its line, softness, size and strength may move over time.
import { ease, goodHandles, interpolate, type Ease, type Key } from './look'

export interface OutlineAt {
  t: number
  /** Six numbers a point, in percent of the item: x, y, and the handles before and after it as steps from there. */
  p: number[]
  e?: Ease
}
export interface Outline {
  name?: string
  /** Adds without one. */
  mode?: 'sub' | 'int' | 'dif'
  invert?: true
  off?: true
  /** Percent of the height of the item. */
  feather?: number | Key[]
  grow?: number | Key[]
  /** Percent. */
  alpha?: number | Key[]
  lines: OutlineAt[]
}
export const MODES: [string, string][] = [['', 'Add'], ['sub', 'Subtract'], ['int', 'Intersect'], ['dif', 'Difference']]
export const amount = (n: number | Key[] | undefined, t: number, def: number) => (n === undefined ? def : typeof n === 'number' ? n : interpolate(n, t))
export function lineAt(lines: OutlineAt[], t: number): number[] {
  if (t <= lines[0].t || lines.length === 1) return lines[0].p
  let i = lines.length - 1
  while (lines[i].t > t) i--
  const a = lines[i], b = lines[i + 1]
  // Lines with another number of points have no way between them.
  if (!b || a.p.length !== b.p.length) return a.p
  const u = ease((t - a.t) / Math.max(1, b.t - a.t), a.e ?? 'linear')
  return a.p.map((v, n) => v + (b.p[n] - v) * u)
}
export function pathOf(p: number[], w: number, h: number): Path2D {
  const path = new Path2D(), n = p.length / 6
  const at = (i: number, k = 0) => [((p[i * 6] + (k ? p[i * 6 + k] : 0)) * w) / 100, ((p[i * 6 + 1] + (k ? p[i * 6 + k + 1] : 0)) * h) / 100] as const
  path.moveTo(...at(0))
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    path.bezierCurveTo(...at(i, 4), ...at(j, 2), ...at(j))
  }
  path.closePath()
  return path
}
function moved(path: Path2D, x: number, y: number) {
  if (!x && !y) return path
  const out = new Path2D()
  out.addPath(path, new DOMMatrix([1, 0, 0, 1, x, y]))
  return out
}
export const inUse = (list: Outline[] | undefined) => list?.filter((o) => !o.off) ?? []
/** All masks as one picture whose opaque parts stay. `sheet` gives a clean canvas of the size of the item. */
export function cutOut(list: Outline[], t: number, w: number, h: number, sheet: (name: string) => CanvasRenderingContext2D, px = 0, py = 0): HTMLCanvasElement {
  const whole = sheet('outlines'), W = whole.canvas.width, H = whole.canvas.height
  // What is taken away first is taken from everything.
  if (list[0].mode === 'sub' || list[0].mode === 'int') whole.fillRect(0, 0, W, H)
  for (const o of list) {
    const alpha = Math.max(0, Math.min(1, amount(o.alpha, t, 100) / 100)), soft = (Math.max(0, amount(o.feather, t, 0)) / 100) * h, grow = (amount(o.grow, t, 0) / 100) * h
    const path = moved(pathOf(lineAt(o.lines, t), w, h), px, py), one = sheet('outline')
    // The one blur that every browser has is that of a shadow, thrown by something outside of the sheet.
    const far = soft > 0.5 ? (W + H) * 4 : 0
    if (far) (one.shadowColor = '#000'), (one.shadowBlur = soft / 2), (one.shadowOffsetX = far)
    if (grow < -0.05) {
      // Smaller: the line itself is cut away before it is made soft.
      const less = sheet('outline-less')
      less.fill(path)
      less.globalCompositeOperation = 'destination-out'
      less.lineWidth = -grow * 2
      less.lineJoin = 'round'
      less.stroke(path)
      one.drawImage(less.canvas, -far, 0)
    } else {
      one.translate(-far, 0)
      one.fill(path)
      if (grow > 0.05) (one.lineWidth = grow * 2), (one.lineJoin = 'round'), one.stroke(path)
      one.setTransform(1, 0, 0, 1, 0, 0)
    }
    one.shadowColor = 'transparent'
    if (o.invert) {
      one.globalCompositeOperation = 'source-out'
      one.fillRect(0, 0, W, H)
    }
    whole.globalAlpha = 1
    if (o.mode === 'int') {
      if (alpha < 1) {
        one.globalCompositeOperation = 'source-over'
        one.globalAlpha = 1 - alpha
        one.fillRect(0, 0, W, H)
      }
      whole.globalCompositeOperation = 'destination-in'
    } else {
      whole.globalAlpha = alpha
      whole.globalCompositeOperation = o.mode === 'sub' ? 'destination-out' : o.mode === 'dif' ? 'xor' : 'source-over'
    }
    whole.drawImage(one.canvas, 0, 0)
  }
  return whole.canvas
}
export function goodOutlines(list: unknown): list is Outline[] {
  const num = (v: unknown, lo: number, hi: number) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi
  const moving = (v: unknown, lo: number, hi: number) =>
    v === undefined || num(v, lo, hi) || (Array.isArray(v) && v.length > 0 && v.length <= 20000 && v.every((k, i) => k && Number.isSafeInteger(k.t) && k.t > (i ? v[i - 1].t : -1) && num(k.v, lo, hi) && known(k.e) && (k.h === undefined || goodHandles(k.h))))
  const known = (e: unknown) => e === undefined || ['linear', 'smooth', 'in', 'out', 'hold', 'overshoot', 'bounce'].includes(e as string)
  let total = 0
  return (
    Array.isArray(list) && list.length <= 64 &&
    list.every(
      (o) =>
        o && typeof o === 'object' && (o.name === undefined || (typeof o.name === 'string' && o.name.length <= 80)) && [undefined, 'sub', 'int', 'dif'].includes(o.mode) &&
        [undefined, true].includes(o.invert) && [undefined, true].includes(o.off) && moving(o.feather, 0, 1000) && moving(o.grow, -1000, 1000) && moving(o.alpha, 0, 100) &&
        Array.isArray(o.lines) && o.lines.length > 0 && o.lines.length <= 20000 &&
        o.lines.every((l: OutlineAt, i: number) => l && Number.isSafeInteger(l.t) && l.t > (i ? o.lines[i - 1].t : -1) && known(l.e) && Array.isArray(l.p) && l.p.length >= 12 && l.p.length <= 6000 && l.p.length % 6 === 0 && (total += l.p.length) <= 3e6 && l.p.every((v) => num(v, -20000, 20000))),
    )
  )
}
