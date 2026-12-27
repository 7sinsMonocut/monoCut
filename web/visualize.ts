// Pictures drawn from sound. `d` holds the WINDOW samples (48 kHz) that end at `ms`.
export type Visual = 'off' | 'wave' | 'spectrum' | 'pulse' | 'arc'
export const VISUALS: Visual[] = ['off', 'wave', 'spectrum', 'pulse', 'arc']
export const WINDOW = 2048
const hann = Float32Array.from({ length: WINDOW }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (WINDOW - 1)))
/** Loudness of one frequency, 0 to about 1 for a full-scale tone. */
export function tone(d: Float32Array, hz: number) {
  const coeff = 2 * Math.cos((2 * Math.PI * hz) / 48000)
  let a = 0, b = 0
  for (let i = 0; i < WINDOW; i++) {
    const next = (d[i] || 0) * hann[i] + coeff * a - b
    b = a
    a = next
  }
  return (Math.sqrt(Math.max(0, a * a + b * b - coeff * a * b)) * 4) / WINDOW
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
export function visualize(ctx: CanvasRenderingContext2D, d: Float32Array, ms: number, mode: Visual) {
  if (mode === 'off') return
  const { width: w, height: h } = ctx.canvas
  ctx.save()
  ctx.strokeStyle = ctx.fillStyle = 'white'
  ctx.lineWidth = Math.max(1, h / 360)
  if (mode === 'wave') {
    const n = 1024
    ctx.lineJoin = 'round'
    ctx.beginPath()
    for (let i = 0; i < n; i++) ctx.lineTo(w * (0.08 + (0.84 * i) / n), h * (0.5 + 0.35 * (d[WINDOW - n + i] || 0)))
    ctx.stroke()
  } else if (mode === 'pulse') {
    let energy = 0
    for (let i = 0; i < WINDOW; i++) energy += (d[i] || 0) ** 2
    const [level] = glide(ctx, mode, ms, [Math.sqrt(energy / WINDOW)])
    const r = h * (0.16 + level * 0.32)
    const glow = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, r * 2)
    glow.addColorStop(0, '#ffffff55')
    glow.addColorStop(1, '#ffffff00')
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, w, h)
    ctx.beginPath()
    ctx.arc(w / 2, h / 2, r, 0, 2 * Math.PI)
    ctx.stroke()
  } else if (mode === 'spectrum') {
    const v = glide(ctx, mode, ms, bands(d, 48, 50, 12000))
    v.forEach((x, i) => {
      const bar = x * 0.5 * h
      ctx.fillRect(w * (0.08 + (0.84 * i) / v.length), h * 0.7 - bar, (w * 0.7) / v.length, bar + 1)
    })
  } else {
    // Bass in the middle, mirrored outwards, standing on a gentle hill along the bottom edge.
    const half = 48
    const v = glide(ctx, mode, ms, bands(d, half, 45, 1450))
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
  }
  ctx.restore()
}
