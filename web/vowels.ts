// How a mouth moves while someone speaks, measured from the sound alone. No imports, so it is
// tested directly. Works for any language: it follows the resonances of the voice, not words.

/** Milliseconds between two steps. */
export const PACE = 10
const RATE = 48000,
  HOP = (RATE * PACE) / 1000,
  /** Every third sample is plenty for a voice: 16 kHz. */
  THIN = 3,
  SIZE = 1024
export interface Mouth {
  /** 0 closed to 1 wide open, and −1 rounded to 1 spread. */
  open: Float32Array
  wide: Float32Array
}
/** Strength of each frequency of a short piece of sound. */
function spectrum(re: Float32Array, im: Float32Array) {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      const a = re[i]
      re[i] = re[j]
      re[j] = a
    }
  }
  for (let size = 2; size <= n; size *= 2) {
    const step = (-2 * Math.PI) / size
    for (let k = 0; k < size / 2; k++) {
      const c = Math.cos(step * k),
        s = Math.sin(step * k)
      for (let i = k; i < n; i += size) {
        const j = i + size / 2,
          x = re[j] * c - im[j] * s,
          y = re[j] * s + im[j] * c
        re[j] = re[i] - x
        im[j] = im[i] - y
        re[i] += x
        im[i] += y
      }
    }
  }
}
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v))
function middle(values: number[], share: number) {
  const s = Float32Array.from(values).sort()
  return s[Math.min(s.length - 1, Math.floor(s.length * share))] ?? 0
}
/** Feed it the voice in order at 48 kHz, then ask for the mouth. */
export class Listener {
  private past = new Float32Array(SIZE)
  private filled = 0
  private a = 0
  private b = 0
  private skip = 0
  private wait = HOP
  private level: number[] = []
  private first: number[] = []
  private body: number[] = []
  private front: number[] = []
  private hiss: number[] = []
  private window = Float32Array.from({ length: SIZE }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE))
  push(L: Float32Array, R: Float32Array) {
    for (let i = 0; i < L.length; i++) {
      // Two gentle low-pass steps before leaving samples out.
      this.a += 0.6 * ((L[i] + R[i]) / 2 - this.a)
      this.b += 0.6 * (this.a - this.b)
      if (++this.skip === THIN) {
        this.skip = 0
        this.past[this.filled++ % SIZE] = this.b
      }
      if (--this.wait) continue
      this.wait = HOP
      this.step()
    }
  }
  private step() {
    const re = new Float32Array(SIZE),
      im = new Float32Array(SIZE)
    let e = 0
    for (let i = 0; i < SIZE; i++) {
      const x = this.past[(this.filled + i) % SIZE]
      // Loudness follows the newest 30 ms, so closed lips are not smeared over.
      if (i >= SIZE - 480) e += x * x
      re[i] = x * this.window[i]
    }
    spectrum(re, im)
    // The balance point of a range, with loud parts counting most.
    const range = (low: number, high: number) => {
      let sum = 1e-12,
        at = 0
      for (let k = Math.round((low * SIZE * THIN) / RATE); k <= (high * SIZE * THIN) / RATE; k++) {
        const p = re[k] * re[k] + im[k] * im[k]
        sum += p
        at += p * ((k * RATE) / THIN / SIZE)
      }
      return { sum, at: at / sum }
    }
    const db = (a: number, b: number) => 10 * Math.log10(a / b),
      throat = range(220, 1000),
      deep = range(200, 600).sum,
      chest = range(650, 1050).sum,
      front = range(1700, 3400).sum,
      sharp = range(4200, 7600).sum,
      voice = range(200, 1700).sum
    this.level.push(Math.sqrt(e / 480))
    this.first.push(throat.at)
    // A is strong between 650 and 1050 Hz, O and U less so, E and I hardly at all.
    this.body.push(db(chest, deep))
    this.front.push(db(front, voice))
    this.hiss.push(sharp / (voice + front))
  }
  mouth(): Mouth {
    const n = this.level.length,
      open = new Float32Array(n),
      wide = new Float32Array(n)
    if (!n) return { open, wide }
    const loud = middle(this.level, 0.95),
      floor = middle(this.level, 0.05)
    if (loud < 0.001) return { open, wide }
    // Each voice and microphone has its own middle, so shapes are judged against the speaker.
    const spoken = this.level.map((v, i) => (v > loud * 0.16 && this.hiss[i] < 1 ? i : -1)).filter((i) => i >= 0),
      throat = spoken.map((i) => this.first[i])
    const low = Math.max(260, Math.min(middle(throat, 0.08), 360)),
      high = Math.max(640, Math.min(middle(throat, 0.92), 780)),
      // How bright the recording is, against a usual one.
      bright = clamp(middle(spoken.map((i) => this.front[i]), 0.5) + 14, -7, 7),
      quiet = Math.max(loud * 0.06, Math.min(floor * 2.5, loud * 0.3))
    for (let i = 0; i < n; i++) {
      const strength = clamp((this.level[i] - quiet) / (loud * 0.75 - quiet)) ** 0.55
      if (!strength) continue
      if (this.hiss[i] > 1) {
        // S and SH: teeth together, lips spread a little.
        open[i] = 0.16 * strength
        wide[i] = 0.35
        continue
      }
      const jaw = clamp((this.first[i] - low) / (high - low))
      open[i] = strength * (0.32 + 0.68 * jaw)
      const spread = clamp((this.front[i] - bright + 13.3 - (this.body[i] + 11)) / 5, -1, 1)
      wide[i] = spread * (1 - clamp((this.body[i] + 2) / 6))
    }
    return { open: smooth(open, 2), wide: smooth(wide, 4) }
  }
}
function smooth(v: Float32Array, reach: number) {
  return Float32Array.from(v, (_, i) => {
    let sum = 0,
      count = 0
    for (let k = Math.max(0, i - reach); k <= Math.min(v.length - 1, i + reach); k++) {
      sum += v[k]
      count++
    }
    return sum / count
  })
}
/**
 * One shape for every `hold` ms, as in drawn animation. Short closings between syllables survive,
 * because they are what makes a mouth look like it is speaking.
 */
export function held(m: Mouth, hold: number): { t: number; open: number; wide: number }[] {
  const size = Math.max(1, Math.round(hold / PACE)),
    out: { t: number; open: number; wide: number; low: number }[] = []
  for (let i = 0; i < m.open.length; i += size) {
    let sum = 0,
      wide = 0,
      weight = 1e-6,
      low = 1,
      n = 0
    for (let k = i; k < Math.min(i + size, m.open.length); k++, n++) {
      sum += m.open[k]
      wide += m.wide[k] * m.open[k]
      weight += m.open[k]
      low = Math.min(low, m.open[k])
    }
    out.push({ t: i * PACE, open: sum / n, wide: wide / weight, low })
  }
  return out.map((o, i) => {
    const near = Math.min(out[i - 1]?.open ?? 0, out[i + 1]?.open ?? 0)
    return { t: o.t, open: o.low < 0.4 * near || o.open < 0.1 ? Math.min(o.low, 0.05) : o.open, wide: o.wide }
  })
}
/** The nearest of the five vowels, or an empty text for a closed mouth. */
export function vowel(open: number, wide: number): '' | 'A' | 'I' | 'U' | 'E' | 'O' {
  if (open < 0.12) return ''
  if (wide > 0.3) return open > 0.52 ? 'E' : 'I'
  if (wide < -0.3) return open > 0.5 ? 'O' : 'U'
  return open > 0.4 ? 'A' : wide > 0 ? 'E' : 'U'
}
