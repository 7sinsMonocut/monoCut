// Pure signal analysis. No imports, so these functions are tested directly.

/** BS.1770 loudness for 48 kHz stereo, fed in blocks of any size. */
/**
 * How many dB bring a sound to the level of online video. Speech has rare sharp peaks, and holding all of
 * it down for them leaves it far too quiet, so up to 8 dB of those are left to the limiter.
 */
export const matchGain = (loudness: number, peakDb: number, target = -14) => (Number.isFinite(loudness) ? Math.min(target - loudness, 7 - peakDb) : 0)
export class Loudness {
  private z = [new Float64Array(8), new Float64Array(8)]
  private power: number[] = []
  private sum = 0
  private n = 0
  private past = [new Float32Array(12), new Float32Array(12)]
  peak = 0
  private static taps = [1, 2, 3].map((phase) =>
    Array.from({ length: 12 }, (_, i) => {
      const x = i - 5.5 + (phase / 4 - 0.5) * -1
      const s = x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x)
      return s * (0.5 + 0.5 * Math.cos((Math.PI * x) / 6.5))
    }),
  )
  push(L: Float32Array, R: Float32Array) {
    for (let i = 0; i < L.length; i++) {
      for (let c = 0; c < 2; c++) {
        const x = c ? R[i] : L[i],
          z = this.z[c]
        const a = 1.53512485958697 * x + z[0]
        z[0] = -2.69169618940638 * x + 1.69065929318241 * a + z[1]
        z[1] = 1.19839281085285 * x - 0.73248077421585 * a
        const b = a + z[2]
        z[2] = -2 * a + 1.99004745483398 * b + z[3]
        z[3] = a - 0.99007225036621 * b
        this.sum += b * b
        this.peak = Math.max(this.peak, Math.abs(x))
        const h = this.past[c]
        h.copyWithin(0, 1)
        h[11] = x
        // Between-sample peaks only matter near full scale.
        if (Math.abs(x) > 0.4)
          for (const t of Loudness.taps) {
            let y = 0
            for (let k = 0; k < 12; k++) y += h[k] * t[k]
            this.peak = Math.max(this.peak, Math.abs(y))
          }
      }
      if (++this.n === 4800) {
        this.power.push(this.sum / 4800)
        this.sum = this.n = 0
      }
    }
  }
  private windows(length: number) {
    const out: number[] = []
    for (let i = 0; i + length <= this.power.length; i++) {
      let p = 0
      for (let k = 0; k < length; k++) p += this.power[i + k]
      out.push(p / length)
    }
    return out
  }
  /** Integrated loudness in LUFS, or -Infinity for silence. */
  integrated() {
    const db = (p: number) => -0.691 + 10 * Math.log10(p)
    const mean = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length
    const loud = this.windows(4).filter((p) => p > 0 && db(p) > -70)
    if (!loud.length) return -Infinity
    const gate = db(mean(loud)) - 10
    return db(mean(loud.filter((p) => db(p) > gate)))
  }
  /** Three-second loudness values, useful for finding the loud part of music. */
  shortTerm() {
    return this.windows(30).map((p) => -0.691 + 10 * Math.log10(Math.max(p, 1e-12)))
  }
  peakDb() {
    return 20 * Math.log10(Math.max(this.peak, 1e-9))
  }
}

export interface QuietOptions {
  /** Level below which sound counts as silent, in dBFS. */
  threshold: number
  /** Shortest pause worth removing, ms. */
  min: number
  /** Room kept on both sides of speech, ms. */
  pad: number
}
/** Quiet ranges in ms. `levels` holds one dBFS value per `hop` ms. */
export function silences(levels: ArrayLike<number>, hop: number, o: QuietOptions): [number, number][] {
  const out: [number, number][] = []
  let from = -1
  for (let i = 0; i <= levels.length; i++) {
    const quiet = i < levels.length && levels[i] < o.threshold
    if (quiet && from < 0) from = i
    if (!quiet && from >= 0) {
      if ((i - from) * hop >= o.min) {
        // Pauses at either end of the recording need no padding on the outside.
        const a = from === 0 ? 0 : from * hop + o.pad,
          b = i === levels.length ? i * hop : i * hop - o.pad
        if (b - a >= 100) out.push([Math.round(a), Math.round(b)])
      }
      from = -1
    }
  }
  return out
}

/** Beat times in ms from an onset-strength curve with one value per `hop` ms. */
export function beats(onset: Float32Array, hop: number): { bpm: number; times: number[] } {
  const n = onset.length
  if (n * hop < 3000) return { bpm: 0, times: [] }
  const mean = onset.reduce((s, x) => s + x, 0) / n
  const sd = Math.sqrt(onset.reduce((s, x) => s + (x - mean) ** 2, 0) / n)
  if (!(sd > 1e-6)) return { bpm: 0, times: [] }
  const d = Float32Array.from(onset, (x) => (x - mean) / sd)
  let best = 0,
    period = 0
  for (let lag = Math.round(60000 / 200 / hop); lag <= Math.round(60000 / 55 / hop); lag++) {
    let r = 0
    for (let k = 1; k <= 3; k++) {
      let s = 0
      for (let i = lag * k; i < n; i++) s += d[i] * d[i - lag * k]
      r += s / k
    }
    // Listeners settle near two beats a second when several tempos fit.
    const w = Math.exp(-0.5 * (Math.log2((lag * hop) / 500) / 0.9) ** 2)
    if (r * w > best) {
      best = r * w
      period = lag
    }
  }
  if (!period) return { bpm: 0, times: [] }
  const score = new Float32Array(n),
    back = new Int32Array(n).fill(-1)
  for (let i = 0; i < n; i++) {
    let top = 0
    for (let j = Math.max(0, i - 2 * period); j <= i - Math.round(period / 2); j++) {
      const s = score[j] - 100 * Math.log((i - j) / period) ** 2
      if (s > top) {
        top = s
        back[i] = j
      }
    }
    score[i] = d[i] + top
  }
  let at = n - 1
  for (let i = Math.max(0, n - 2 * period); i < n; i++) if (score[i] > score[at]) at = i
  const times: number[] = []
  while (at >= 0) {
    times.push(Math.round(at * hop))
    at = back[at]
  }
  times.reverse()
  const span = times[times.length - 1] - times[0]
  return { bpm: times.length > 1 && span ? Math.round((60000 * (times.length - 1) * 10) / span) / 10 : 0, times }
}

/** Indexes where the picture changes abruptly, from one descriptor per frame. */
export function sceneCuts(frames: Float32Array[], sensitivity = 1): number[] {
  const diff = frames.map((f, i) => (i ? f.reduce((s, x, k) => s + Math.abs(x - frames[i - 1][k]), 0) : 0))
  const cuts: number[] = []
  for (let i = 1; i < diff.length; i++) {
    const near = diff.slice(Math.max(1, i - 8), i + 9).filter((_, k) => k + Math.max(1, i - 8) !== i)
    const usual = near.length ? near.slice().sort((a, b) => a - b)[Math.floor(near.length / 2)] : 0
    if (diff[i] > 0.35 / sensitivity && diff[i] > usual * 3 + 0.1 && diff[i] >= Math.max(diff[i - 1], diff[i + 1] ?? 0)) cuts.push(i)
  }
  return cuts
}
