// Pictures drawn from sound. `d` holds the WINDOW samples (48 kHz) that end at `ms`.
// Each style is one entry in STYLES: menus, checks, recipes and layers all read
// that list, so a new style only has to be added there.
export type Visual = string
export const WINDOW = 4096
/** Most pictures use only the newest part, which follows drums more closely. */
const SHORT = 2048
const fades = new Map<number, Float32Array>()
function hann(n: number) {
  if (!fades.has(n)) fades.set(n, Float32Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1))))
  return fades.get(n)!
}
/** Loudness of one frequency in the newest `n` samples, 0 to about 1 for a full-scale tone. More samples tell close notes apart. */
export function tone(d: Float32Array, hz: number, n = SHORT) {
  const fade = hann(n), from = WINDOW - n
  const coeff = 2 * Math.cos((2 * Math.PI * hz) / 48000)
  let a = 0, b = 0
  for (let i = 0; i < n; i++) {
    const next = (d[from + i] || 0) * fade[i] + coeff * a - b
    b = a
    a = next
  }
  return (Math.sqrt(Math.max(0, a * a + b * b - coeff * a * b)) * 4) / n
}
/** `count` levels from low to high, spaced evenly to the ear and lifted so treble stays visible. */
export function bands(d: Float32Array, count: number, low: number, high: number) {
  return Array.from({ length: count }, (_, i) => {
    const hz = low * (high / low) ** (i / Math.max(1, count - 1))
    return Math.min(1, Math.sqrt(tone(d, hz)) * (0.85 + (0.6 * i) / count))
  })
}
type Glide = { ms: number; mode: Visual; v: number[] }
const glides = new WeakMap<object, Glide>()
/** Rise quickly and fall slowly, at the same speed whatever the frame rate. */
function glide(owner: object, mode: Visual, ms: number, v: number[]) {
  const last = glides.get(owner)
  const dt = last ? ms - last.ms : -1
  if (last && last.mode === mode && dt >= 0 && dt < 500) {
    const up = 1 - 0.32 ** (dt / 33), down = 1 - 0.85 ** (dt / 33)
    v = v.map((x, i) => last.v[i] + (x - last.v[i]) * (x > last.v[i] ? up : down))
  }
  glides.set(owner, { ms, mode, v })
  return v
}

interface Scene {
  ctx: CanvasRenderingContext2D
  w: number
  h: number
  /** The WINDOW samples that end now. */
  d: Float32Array
  color: string
  back: string
  /** The same levels, rising quickly and falling slowly. */
  ease(levels: number[]): number[]
}
interface Style {
  name: string
  /** Bar, line or glow color, and the filled body behind it, unless the user chose others. */
  color: string
  back: string
  draw(s: Scene): void
}
const alpha = (hex: string, a: number) => hex + Math.round(Math.max(0, Math.min(1, a)) * 255).toString(16).padStart(2, '0')
/** Keep bands that stand out from their neighbors and spread each into a small stepped tower. */
export function towers(v: number[], reach = 5) {
  const lift = v.map((x, i) => {
    let sum = 0, n = 0
    for (let k = Math.max(0, i - reach); k <= Math.min(v.length - 1, i + reach); k++) if (k !== i) (sum += v[k]), n++
    return Math.max(0, x - 0.95 * (sum / n) - 0.035)
  })
  const fall = [1, 0.62, 0.36, 0.17, 0.06]
  return lift.map((_, i) => {
    let top = 0
    for (let k = -4; k <= 4; k++) top = Math.max(top, (lift[Math.abs(i + k)] ?? 0) * fall[Math.abs(k)])
    return top
  })
}
export const STYLES: Record<string, Style> = {
  wave: {
    name: 'Waveform', color: '#ffffff', back: '',
    draw({ ctx, w, h, d }) {
      const n = 1024
      ctx.lineJoin = 'round'
      ctx.beginPath()
      for (let i = 0; i < n; i++) ctx.lineTo(w * (0.08 + (0.84 * i) / n), h * (0.5 + 0.35 * (d[WINDOW - n + i] || 0)))
      ctx.stroke()
    },
  },
  line: {
    name: 'Singing line', color: '#ffffff', back: '',
    draw({ ctx, w, h, d }) {
      // The notes of a voice from left to right. Each one lifts the line by as much as it is loud, without any delay.
      const unit = Math.min(h, w * 0.5625), n = 96, foot = h - unit * 0.06
      const v = Array.from({ length: n + 1 }, (_, i) => foot - unit * Math.min(0.1, 0.12 * tone(d, 197 + (396 * i) / n, WINDOW)))
      ctx.lineWidth = Math.max(1, unit * 0.0064)
      ctx.lineJoin = 'round'
      ctx.beginPath()
      ctx.moveTo(-ctx.lineWidth, v[0])
      for (let i = 0; i < n; i++) ctx.quadraticCurveTo((w * i) / n, v[i], (w * (i + 0.5)) / n, (v[i] + v[i + 1]) / 2)
      ctx.lineTo(w + ctx.lineWidth, v[n])
      ctx.stroke()
    },
  },
  spectrum: {
    name: 'Spectrum', color: '#ffffff', back: '',
    draw({ ctx, w, h, d, ease }) {
      const v = ease(bands(d, 48, 50, 12000))
      v.forEach((x, i) => {
        const bar = x * 0.5 * h
        ctx.fillRect(w * (0.08 + (0.84 * i) / v.length), h * 0.7 - bar, (w * 0.7) / v.length, bar + 1)
      })
    },
  },
  pulse: {
    name: 'Pulse', color: '#ffffff', back: '',
    draw({ ctx, w, h, d, color, ease }) {
      let energy = 0
      for (let i = WINDOW - SHORT; i < WINDOW; i++) energy += (d[i] || 0) ** 2
      const [level] = ease([Math.sqrt(energy / SHORT)])
      const r = h * (0.16 + level * 0.32)
      const glow = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, r * 2)
      glow.addColorStop(0, alpha(color, 0.33))
      glow.addColorStop(1, alpha(color, 0))
      ctx.fillStyle = glow
      ctx.fillRect(0, 0, w, h)
      ctx.beginPath()
      ctx.arc(w / 2, h / 2, r, 0, 2 * Math.PI)
      ctx.stroke()
    },
  },
  arc: {
    name: 'Mirrored arc', color: '#ffffff', back: '',
    draw({ ctx, w, h, d, ease }) {
      // Bass in the middle, mirrored outwards, standing on a gentle hill along the bottom edge.
      const half = 48
      const v = ease(bands(d, half, 45, 1450))
      const step = w / (half * 2), bar = step * 0.62
      ctx.shadowColor = '#0009'
      ctx.shadowBlur = h / 90
      ctx.beginPath()
      for (let i = 0; i < half * 2; i++) {
        const from = i < half ? half - 1 - i : i - half
        const hill = Math.cos((from / half) * (Math.PI / 2)) ** 2
        const tall = Math.min(0.3, 0.012 + v[from] * (0.12 + 0.1 * hill)) * h
        const foot = h * (0.965 - 0.075 * hill)
        ctx.roundRect(i * step + (step - bar) / 2, foot - tall, bar, tall + h * 0.004, bar / 2)
      }
      ctx.fill()
    },
  },
  skyline: {
    name: 'Glowing skyline', color: '#38c6ff', back: '#120d33',
    draw({ ctx, w, h, d, color, back, ease }) {
      // One dark hill whose blocks grow outwards from it, like a city on a planet.
      const half = 45
      const low = ease(bands(d, half, 48, 5200)),
        peaks = towers(low)
      const unit = Math.min(h, w * 0.5625),
        rise = unit * 0.092,
        middle = unit * 0.122
      const r = (w * w) / 8 / rise + rise / 2,
        cy = h - middle + r
      const top = Math.asin(Math.min(1, w / 2 / r)) * 1.03,
        step = top / half
      const path = new Path2D()
      const at = (a: number, out: number) => path.lineTo(w / 2 + Math.sin(a) * (r + out), cy - Math.cos(a) * (r + out))
      for (let i = 0; i < half * 2; i++) {
        const k = i < half ? half - 1 - i : i - half
        const near = (low[Math.max(0, k - 1)] + low[k] + low[Math.min(half - 1, k + 1)]) / 3
        const tall = unit * Math.min(0.3, Math.max(0, near - 0.2) * 0.03 + peaks[k] * 0.8)
        const a = (i - half) * step
        at(a, tall)
        at(a + step, tall)
      }
      const body = new Path2D(path)
      body.lineTo(w * 1.1, h * 1.1)
      body.lineTo(-w * 0.1, h * 1.1)
      body.closePath()
      const loud = low.reduce((n, x) => n + x, 0) / half
      // Light behind the hill grows with the sound.
      ctx.save()
      ctx.globalCompositeOperation = 'lighter'
      for (const [x, size] of [[0.13, 0.2], [0.5, 0.24], [0.87, 0.2]]) {
        const g = ctx.createRadialGradient(w * x, h - middle * 0.8, 0, w * x, h - middle * 0.8, unit * size)
        g.addColorStop(0, alpha(color, 0.1 + Math.min(0.4, loud * 0.9)))
        g.addColorStop(1, alpha(color, 0))
        ctx.fillStyle = g
        ctx.fillRect(0, 0, w, h)
      }
      ctx.restore()
      ctx.shadowColor = color
      ctx.shadowBlur = unit * 0.02
      ctx.fillStyle = back
      ctx.fill(body)
      ctx.shadowBlur = unit * 0.009
      ctx.lineWidth = unit * 0.0034
      ctx.lineJoin = 'miter'
      ctx.stroke(path)
      ctx.shadowBlur = 0
      const inside = ctx.createLinearGradient(0, h - middle * 1.2, 0, h)
      inside.addColorStop(0, alpha(color, 0))
      inside.addColorStop(1, alpha(color, 0.1))
      ctx.fillStyle = back
      ctx.fill(body)
      ctx.fillStyle = inside
      ctx.fill(body)
    },
  },
}
export const VISUALS: Visual[] = ['off', ...Object.keys(STYLES)]
/** Choices for menus. */
export const visualNames = (off?: string): [string, string][] => [...(off ? [['off', off] as [string, string]] : []), ...Object.entries(STYLES).map(([id, s]): [string, string] => [id, s.name])]
/** `owner` keeps the falling levels of one picture apart from any other; without it the levels are drawn as they are. */
export function visualize(ctx: CanvasRenderingContext2D, d: Float32Array, ms: number, mode: Visual, colors: { color?: string; back?: string } = {}, owner?: object) {
  const style = STYLES[mode]
  if (!style) return
  const { width: w, height: h } = ctx.canvas
  const color = colors.color || style.color
  ctx.save()
  ctx.strokeStyle = ctx.fillStyle = color
  ctx.lineWidth = Math.max(1, h / 360)
  style.draw({ ctx, w, h, d, color, back: colors.back || style.back || color, ease: (v) => (owner ? glide(owner, mode, ms, v) : v) })
  ctx.restore()
}
