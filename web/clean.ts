// Takes noise, room echo and clicks out of a recording. Like Strip in audio.ts, Cleaner refers to
// nothing outside its own body: its source text also runs inside the preview's AudioWorklet.

export interface CleanSettings {
  /** 0 to 1 each. */
  noise: number
  room: number
  clicks: number
  /** The noise alone, one letter per band as `written` makes it. Empty: it is guessed while playing. */
  print: string
}
/** Samples between what goes in and what comes out. */
export const LATE = 2048 + 512
export const BANDS = 96
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
/** Levels in dB, one per band, as text short enough to live in a project. */
export const written = (db: ArrayLike<number>) => Array.from(db, (v) => LETTERS[Math.max(0, Math.min(63, Math.round((v + 128) / 1.75)))]).join('')

export class Cleaner {
  rate: number
  n: number
  hop: number
  near: number
  /** What was heard last, both sides, and what is still coming in and going out. */
  box: Float32Array[]
  next: Float32Array[]
  out: Float32Array[]
  sum: Float32Array[]
  at: number
  window: Float32Array
  cos: Float64Array
  sin: Float64Array
  turn: Uint16Array
  re: Float64Array
  im: Float64Array
  edges: number[]
  print: string
  /** Noise power per bin, the last result per bin, and the levels behind the guess and the echo. */
  floor: Float64Array
  before: Float64Array
  gain: Float64Array
  shape: Float64Array
  soft: Float64Array
  least: Float64Array
  heard: boolean
  past: Float64Array[]
  tail: Float64Array
  open: Float64Array
  /** Filled with band levels in dB of every step when it is an array. */
  notes: Float32Array[] | null
  /** Clicks mended so far. */
  ticks: number
  constructor(rate: number) {
    this.rate = rate
    const n = (this.n = 2048),
      half = n / 2 + 1,
      pair = (size: number) => [new Float32Array(size), new Float32Array(size)],
      row = () => new Float64Array(half)
    this.hop = 512
    this.near = 512
    this.box = pair(n + this.near)
    this.next = pair(this.hop)
    this.out = pair(this.hop)
    this.sum = pair(n)
    this.at = 0
    this.window = Float32Array.from({ length: n }, (_, i) => Math.sin((Math.PI * (i + 0.5)) / n))
    this.cos = Float64Array.from({ length: n / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / n))
    this.sin = Float64Array.from({ length: n / 2 }, (_, i) => Math.sin((2 * Math.PI * i) / n))
    this.turn = new Uint16Array(n)
    for (let i = 0; i < n; i++) this.turn[i] = (this.turn[i >> 1] >> 1) | (i & 1 ? n >> 1 : 0)
    this.re = new Float64Array(n)
    this.im = new Float64Array(n)
    // The lowest 32 steps one by one, then ever wider ones.
    this.edges = Array.from({ length: 97 }, (_, b) => (b < 32 ? b : Math.round(32 * Math.pow(half / 32, (b - 32) / 64))))
    this.print = ''
    this.floor = row()
    this.before = row()
    this.gain = row().fill(1)
    this.shape = row()
    this.soft = row()
    this.least = row()
    this.heard = false
    this.past = Array.from({ length: 5 }, row)
    this.tail = row()
    this.open = row().fill(1)
    this.notes = null
    this.ticks = 0
  }
  /** In place. What comes out is `n + near` samples late, whatever the settings are. */
  process(L: Float32Array, R: Float32Array, from: number, to: number, s: CleanSettings) {
    for (let i = from; i < to; i++) {
      const k = this.at
      this.next[0][k] = L[i]
      this.next[1][k] = R[i]
      L[i] = this.out[0][k]
      R[i] = this.out[1][k]
      if (++this.at === this.hop) {
        this.at = 0
        this.step(s)
      }
    }
  }
  step(s: CleanSettings) {
    const { n, hop, box, re, im, window: w } = this
    for (let ch = 0; ch < 2; ch++) {
      box[ch].copyWithin(0, hop)
      box[ch].set(this.next[ch], box[ch].length - hop)
      if (s.clicks > 0) this.mend(box[ch], s.clicks)
    }
    // Left and right share one transform. Both get the same gains, so they need not be told apart.
    for (let i = 0; i < n; i++) {
      const j = this.turn[i]
      re[j] = box[0][i] * w[i]
      im[j] = box[1][i] * w[i]
    }
    this.fft()
    this.weigh(s)
    // The way back is the same transform with the two parts swapped.
    for (let i = 0; i < n; i++) {
      const j = this.turn[i],
        g = i <= n / 2 ? this.shape[i] : this.shape[n - i]
      if (i < j) {
        const h = j <= n / 2 ? this.shape[j] : this.shape[n - j],
          a = re[i] * g,
          b = im[i] * g
        re[i] = im[j] * h
        im[i] = re[j] * h
        re[j] = b
        im[j] = a
      } else if (i === j) {
        const a = re[i] * g
        re[i] = im[i] * g
        im[i] = a
      }
    }
    this.fft()
    for (let ch = 0; ch < 2; ch++) {
      const sum = this.sum[ch],
        d = ch ? re : im
      sum.copyWithin(0, hop)
      sum.fill(0, n - hop)
      // The squared windows of four steps add up to 2.
      for (let i = 0; i < n; i++) sum[i] += (d[i] * w[i]) / (2 * n)
      this.out[ch].set(sum.subarray(0, hop))
    }
  }
  /** Of `re` and `im`, already in turned order. */
  fft() {
    const { n, re, im, cos, sin } = this
    for (let size = 2; size <= n; size *= 2) {
      const half = size / 2,
        jump = n / size
      for (let k = 0; k < half; k++) {
        const c = cos[k * jump],
          z = -sin[k * jump]
        for (let i = k; i < n; i += size) {
          const j = i + half,
            a = re[j] * c - im[j] * z,
            b = re[j] * z + im[j] * c
          re[j] = re[i] - a
          im[j] = im[i] - b
          re[i] += a
          im[i] += b
        }
      }
    }
  }
  /** Decide how much of every frequency stays. The answer is in `shape`. */
  weigh(s: CleanSettings) {
    const { n, re, im, edges, floor, before, gain, shape, soft, least, tail, open } = this,
      half = n / 2 + 1,
      power = this.past.pop()!
    let all = 0
    for (let k = 0; k < half; k++) {
      const m = (n - k) % n
      power[k] = (re[k] * re[k] + im[k] * im[k] + re[m] * re[m] + im[m] * im[m]) / (2 * n)
      all += power[k]
    }
    if (this.notes) {
      const row = new Float32Array(96)
      for (let b = 0; b < 96; b++) {
        let p = 0
        for (let k = edges[b]; k < edges[b + 1]; k++) p += power[k]
        row[b] = 10 * Math.log10(p / (edges[b + 1] - edges[b]) + 1e-13)
      }
      this.notes.push(row)
    }
    if (s.print !== this.print) {
      this.print = s.print
      const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_',
        db = Array.from(s.print, (c) => letters.indexOf(c) * 1.75 - 128)
      if (db.length === 96)
        for (let k = 0, b = 0; k < half; k++) {
          while (b < 95 && (edges[b] + edges[b + 1] - 1) / 2 < k) b++
          const x = (edges[b] + edges[b + 1] - 1) / 2,
            y = b ? (edges[b - 1] + edges[b] - 1) / 2 : x,
            f = x > y ? Math.max(0, Math.min(1, (k - y) / (x - y))) : 1
          floor[k] = Math.pow(10, ((b ? db[b - 1] : db[b]) * (1 - f) + db[b] * f) / 10)
        }
      else this.print = ''
    }
    if (!this.print && all > 1e-9) {
      // Without a sample of the noise, whatever is always there counts as noise.
      for (let k = 0; k < half; k++) {
        soft[k] = this.heard ? soft[k] * 0.8 + power[k] * 0.2 : power[k]
        const low = this.heard ? Math.min(least[k] * 1.005, soft[k]) : soft[k] * 0.1
        least[k] = Math.max(low, 1e-13)
        floor[k] = least[k] * 1.9
      }
      this.heard = true
    }
    const rest = Math.pow(10, (-34 * s.noise) / 20),
      more = 1 + s.noise
    for (let k = 0; k < half; k++) {
      let g = 1
      if (s.noise > 0) {
        const noise = floor[k] * more + 1e-14,
          now = Math.min(1000, power[k] / noise),
          // Leaning on the last step keeps single frequencies from chirping.
          clear = Math.max(0.002, 0.96 * (before[k] / noise) + 0.04 * Math.max(0, now - 1)),
          share = clear / (1 + clear),
          v = Math.max(1e-6, share * now)
        const e = v < 1 ? -Math.log(v) - 0.577216 + v * (0.99999 - v * (0.249911 - v * (0.0552 - v * 0.00976))) : (Math.exp(-v) / v) * ((v * v + 2.334733 * v + 0.250621) / (v * v + 3.330657 * v + 1.681534))
        g = Math.min(1, share * Math.exp(e / 2))
        before[k] = g * g * power[k]
        g = Math.max(rest, g)
      } else before[k] = power[k]
      gain[k] = g
    }
    // Neighbours pull each other along, so no lonely tone sticks out.
    for (let k = 0; k < half; k++) shape[k] = s.noise > 0 ? (gain[Math.max(0, k - 1)] + 2 * gain[k] + gain[Math.min(half - 1, k + 1)]) / 4 : 1
    // Echo is what earlier sound leaves behind while it dies away.
    const old = this.past[3],
      least2 = 1 - 0.85 * s.room
    for (let k = 0; k < half; k++) {
      tail[k] = Math.max(old[k], tail[k] * 0.8)
      if (s.room > 0) {
        const g = Math.max(least2, 1 - Math.sqrt((0.32 * s.room * tail[k]) / (power[k] + 1e-13)))
        open[k] += (g - open[k]) * (g > open[k] ? 0.75 : 0.45)
      } else open[k] = 1
    }
    if (s.room > 0) for (let k = 0; k < half; k++) shape[k] *= (open[Math.max(0, k - 1)] + 2 * open[k] + open[Math.min(half - 1, k + 1)]) / 4
    this.past.unshift(power)
  }
  /** Find ticks in the newest part of the box and draw the wave anew where they were. */
  mend(x: Float32Array, strength: number) {
    const cell = 32,
      cells = x.length / cell,
      top = new Float32Array(cells),
      bend = (i: number) => (i < 2 ? 0 : Math.abs(x[i] - 2 * x[i - 1] + x[i - 2]))
    for (let i = 2; i < x.length; i++) top[i >> 5] = Math.max(top[i >> 5], bend(i))
    const need = 7 - 5 * strength
    for (let c = (this.n - this.hop) / cell; c < this.n / cell; c++) {
      let around = 0.0004
      for (let j = c - 32; j <= c + 14; j++) if (j < c - 2 || j > c + 2) around = Math.max(around, top[j])
      // A voice repeats its little kicks and a drum rings on. A tick stands alone.
      if (top[c] < around * need || top[c] < Math.max(top[c - 1], top[c + 1])) continue
      const least = Math.max(around * 1.1, top[c] * 0.004)
      let a = c * cell,
        b = a
      for (let i = a + 1; i < c * cell + cell; i++) if (bend(i) > bend(a)) a = i
      b = a
      const mid = a
      for (let i = mid - 20; i <= mid + 32; i++) if (bend(i) > least) (a = Math.min(a, i - 2)), (b = Math.max(b, i))
      a -= 2
      b += 4
      this.ticks++
      const count = b - a,
        one = this.guess(x.slice(a - 512, a), count),
        two = this.guess(x.slice(b, b + 320).reverse(), count)
      for (let i = 0; i < count; i++) {
        const f = 0.5 - 0.5 * Math.cos((Math.PI * (i + 0.5)) / count)
        x[a + i] = one[i] * (1 - f) + two[count - 1 - i] * f
      }
      for (let i = c - 2; i <= c + 2; i++) top[i] = Math.min(top[i], around)
    }
  }
  /** How a wave goes on, from the 32 samples before every sample (Burg's method). */
  guess(x: Float32Array, count: number) {
    const n = x.length,
      order = 32,
      f = Float64Array.from(x),
      b = Float64Array.from(x)
    let a = [1]
    for (let m = 1; m <= order; m++) {
      let up = 0,
        down = 1e-12
      for (let i = m; i < n; i++) {
        up += f[i] * b[i - 1]
        down += f[i] * f[i] + b[i - 1] * b[i - 1]
      }
      const k = (-2 * up) / down
      for (let i = n - 1; i >= m; i--) {
        const old = f[i]
        f[i] = old + k * b[i - 1]
        b[i] = b[i - 1] + k * old
      }
      const wide = [...a, 0]
      a = wide.map((v, i) => v + k * wide[m - i])
    }
    const out = new Float32Array(count)
    for (let i = 0; i < count; i++) {
      let y = 0
      for (let j = 1; j <= order; j++) y -= a[j] * (i - j >= 0 ? out[i - j] : x[n + i - j])
      out[i] = Math.max(-2, Math.min(2, y))
    }
    return out
  }
}
/**
 * The noise of a recording, read from its quietest moments. `notes` are band levels of every step.
 * Undefined when nothing is quiet enough to be noise alone.
 */
export function noiseOf(notes: Float32Array[], all = false): string | undefined {
  const rows = notes
    .map((row) => ({ row, db: 10 * Math.log10(row.reduce((s, v, b) => s + (b > 2 ? 10 ** (v / 10) : 0), 0)) }))
    // Silence made by a program tells nothing about the room.
    .filter((x) => x.db > -98)
    .sort((a, b) => a.db - b.db)
  if (rows.length < 8) return
  const loud = rows[Math.floor(rows.length * 0.9)].db,
    // The very quietest steps are often the edge of a fade.
    part = all ? rows : rows.slice(Math.floor(rows.length * 0.02), Math.max(8, Math.floor(rows.length * 0.12)))
  if (!all && loud - part[part.length - 1].db < 8) return
  return written(Array.from({ length: BANDS }, (_, b) => 10 * Math.log10(part.reduce((s, x) => s + 10 ** (x.row[b] / 10), 0) / part.length)))
}
/** 50 or 60 when the mains can be heard in a quiet stretch of a 48 kHz recording, else 0. */
export function humOf(x: Float32Array, rate = 48000): 0 | 50 | 60 {
  const level = (hz: number) => {
    let a = 0,
      b = 0
    for (let i = 0; i < x.length; i++) {
      const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / x.length),
        t = (2 * Math.PI * hz * i) / rate
      a += x[i] * w * Math.cos(t)
      b += x[i] * w * Math.sin(t)
    }
    return a * a + b * b + 1e-9
  }
  const score = (hz: number) => [1, 2, 3, 4, 5].map((h) => level(hz * h) / ((level(hz * h - 9) + level(hz * h + 9)) / 2)).filter((v) => v > 30).length
  const a = score(50),
    b = score(60)
  return Math.max(a, b) < 2 ? 0 : a >= b ? 50 : 60
}
