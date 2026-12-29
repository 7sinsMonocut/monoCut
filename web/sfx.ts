// Sound effects made by monoCut itself: nothing to download, no license, and every one can be changed afterwards.
// To add one, write one entry in SFX. `make` fills `L` and `R`; loudness, tone, room and pitch are done for all of them.
import type { Look, Prop } from './look'

type Curve = number | ((t: number) => number)
const of = (c: Curve, t: number) => (typeof c === 'number' ? c : c(t))
const TAU = Math.PI * 2

/** What a recipe works with. Times are seconds, frequencies are Hz before the pitch setting. */
export class Maker {
  readonly L: Float32Array
  readonly R: Float32Array
  readonly n: number
  private state: number
  constructor(readonly sr: number, readonly length: number, readonly pitch: number, readonly k: number, seed: number) {
    this.n = Math.max(1, Math.round(sr * length))
    this.L = new Float32Array(this.n)
    this.R = new Float32Array(this.n)
    this.state = (seed * 7919 + 12345) >>> 0
  }
  /** The next random number from 0 to 1. The same variation always gives the same sound. */
  rnd = () => {
    this.state = (this.state + 0x6d2b79f5) >>> 0
    let t = this.state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  near = (v: number, by = 0.1) => v * (1 + (this.rnd() * 2 - 1) * by)
  private each(from: number, dur: number, gain: Curve, pan: Curve, next: (t: number) => number) {
    const a = Math.max(0, Math.round(from * this.sr)),
      b = Math.min(this.n, Math.round((from + dur) * this.sr)),
      moving = typeof pan !== 'number'
    let p = of(pan, 0), l = Math.sqrt((1 - p) / 2) * 1.414, r = Math.sqrt((1 + p) / 2) * 1.414
    for (let i = a; i < b; i++) {
      const t = (i - a) / this.sr
      if (moving && !(i & 31)) (p = Math.max(-1, Math.min(1, of(pan, t)))), (l = Math.sqrt((1 - p) / 2) * 1.414), (r = Math.sqrt((1 + p) / 2) * 1.414)
      const v = next(t) * of(gain, t)
      this.L[i] += v * l
      this.R[i] += v * r
    }
  }
  /** A tone. `shape` turns the phase (0 to 1) and its step into a value. */
  tone(from: number, dur: number, hz: Curve, gain: Curve, { shape = sine, pan = 0 }: { shape?: (p: number, d: number) => number; pan?: Curve } = {}) {
    let p = 0
    this.each(from, dur, gain, pan, (t) => {
      const f = of(hz, t) * this.pitch
      p += f / this.sr
      p -= Math.floor(p)
      return f > this.sr / 2.1 ? 0 : shape(p, f / this.sr)
    })
  }
  /** Noise through a filter whose frequency may move. */
  noise(from: number, dur: number, type: 'low' | 'high' | 'band' | 'all', hz: Curve, gain: Curve, { q = 0.8, pan = 0, wide = false }: { q?: number; pan?: Curve; wide?: boolean } = {}) {
    const run = (side: Curve, loud: number) => {
      let a = 0, b = 0, g = 0, i = 0
      this.each(from, dur, (t) => of(gain, t) * loud, side, (t) => {
        const x = this.rnd() * 2 - 1
        if (type === 'all') return x
        if (!(i++ & 15)) g = Math.tan((Math.PI * Math.min(this.sr * 0.45, Math.max(10, of(hz, t) * this.pitch))) / this.sr)
        const high = (x - (1 / q + g) * a - b) / (1 + g / q + g * g),
          band = g * high + a,
          low = g * band + b
        a = g * high + band
        b = g * band + low
        return type === 'low' ? low : type === 'high' ? high : band / q
      })
    }
    // Two different noises for left and right sound like a place, one noise like a thing.
    if (wide) (run(-0.8, 0.75), run(0.8, 0.75))
    else run(pan, 1)
  }
  /** Something struck: partials that die away, the high ones first. */
  bell(from: number, hz: number, decay: number, gain: number, partials: number[], { pan = 0, attack = 0.001 } = {}) {
    partials.forEach((m, i) => {
      const d = decay / (1 + i * 0.6)
      this.tone(from, d * 6, hz * m, hit(attack, d, gain / (1 + i * 0.8)), { pan })
    })
  }
  /** Change everything made so far. */
  each2(fn: (v: number, t: number) => number) {
    for (const c of [this.L, this.R]) for (let i = 0; i < this.n; i++) c[i] = fn(c[i], i / this.sr)
  }
}
const sine = (p: number) => Math.sin(p * TAU),
  /** What to add to an upward step at phase 0, so that it takes two samples. A sharp one rings at false pitches. */
  edge = (p: number, d: number) => (p < d ? 2 * (p / d) - (p / d) ** 2 - 1 : p > 1 - d ? ((p - 1) / d + 1) ** 2 : 0),
  saw = (p: number, d = 0) => p * 2 - 1 - edge(p, d),
  square = (p: number, d = 0) => (p < 0.5 ? 0.7 : -0.7) + 0.7 * (edge(p, d) - edge((p + 0.5) % 1, d)),
  triangle = (p: number) => 1 - 4 * Math.abs(p - 0.5)
const hit = (attack: number, decay: number, gain = 1) => (t: number) => Math.min(1, t / attack) * Math.exp(-Math.max(0, t - attack) / decay) * gain,
  /** Up to the middle and down again. */
  hump = (dur: number, peak = 0.5, sharp = 2, gain = 1) => (t: number) => {
    const u = t / dur
    return gain * Math.max(0, u < peak ? u / peak : (1 - u) / (1 - peak)) ** sharp
  },
  glide = (a: number, b: number, dur: number) => (t: number) => a * (b / a) ** Math.min(1, t / dur),
  soft = (v: number) => Math.tanh(v)
const METAL = [1, 1.51, 1.99, 2.44, 2.79, 3.42, 4.07, 5.2],
  CHIME = [1, 2.76, 5.4, 8.93]

export interface Sfx {
  name: string
  group: 'Moves' | 'Hits' | 'Build and drop' | 'Buttons and signs' | 'Anime and cartoon' | 'Magic and games' | 'Devices' | 'Places' | 'People and things'
  about: string
  /** Seconds. */
  length: number
  room?: number
  make: (m: Maker) => void
}
const fx = (group: Sfx['group'], name: string, about: string, length: number, make: Sfx['make'], room = 0): Sfx => ({ group, name, about, length, make, room })
/** Places fade at both ends. */
const place = (m: Maker, dur = 0.6) => m.each2((v, t) => v * Math.min(1, t / dur, (m.length - t) / dur))
export const SFX: Record<string, Sfx> = {
  whoosh: fx('Moves', 'Whoosh', 'Something large passes. For transitions.', 0.8, (m) => {
    const d = m.length
    m.noise(0, d, 'band', (t) => 300 + 2600 * m.k * Math.sin((t / d) * Math.PI) ** 2, hump(d, 0.55, 2.4), { q: 1.1, pan: (t) => (t / d) * 1.4 - 0.7 })
    m.noise(0, d, 'low', 380, hump(d, 0.55, 3, 0.7))
  }, 12),
  swish: fx('Moves', 'Swish', 'Short and light, for words and cards', 0.28, (m) => m.noise(0, m.length, 'band', glide(1800, 6500 * m.k + 400, m.length), hump(m.length, 0.4, 2), { q: 1.6, pan: (t) => (t / m.length) * 1.2 - 0.6 })),
  deepwhoosh: fx('Moves', 'Deep whoosh', 'Slow and heavy', 1.6, (m) => {
    const d = m.length
    m.noise(0, d, 'low', (t) => 90 + 520 * m.k * Math.sin((t / d) * Math.PI) ** 2, hump(d, 0.6, 2, 1.4), { q: 1.4, wide: true })
    m.tone(0, d, (t) => 46 + 24 * Math.sin((t / d) * Math.PI), hump(d, 0.6, 2, 0.5))
  }, 25),
  passby: fx('Moves', 'Fly by', 'Comes from the left, goes to the right and drops in pitch', 1.4, (m) => {
    const d = m.length, side = (t: number) => Math.tanh((t / d - 0.5) * 7)
    m.noise(0, d, 'band', (t) => 1500 - 700 * m.k * side(t), hump(d, 0.5, 3), { q: 2.2, pan: side })
    m.tone(0, d, (t) => 210 - 46 * m.k * side(t), hump(d, 0.5, 4, 0.3), { shape: saw, pan: side })
  }, 10),
  slide: fx('Moves', 'Paper slide', 'A sheet slides over a table', 0.45, (m) => m.noise(0, m.length, 'band', (t) => 2600 + 900 * Math.sin(t * 40), (t) => hump(m.length, 0.3, 1.2)(t) * (0.7 + 0.3 * m.rnd()), { q: 0.7 })),
  page: fx('Moves', 'Page turn', 'For books and manga', 0.6, (m) => {
    m.noise(0, 0.34, 'band', glide(1500, 4200, 0.3), hump(0.34, 0.7, 1.6, 0.7), { q: 0.9 })
    for (let i = 0; i < 14; i++) m.noise(0.08 + m.rnd() * 0.32, 0.02, 'high', 3200, hit(0.001, 0.006, 0.5 * m.k))
    m.noise(0.36, 0.2, 'band', 900, hit(0.004, 0.035, 0.9))
  }),
  suck: fx('Moves', 'Pull in', 'Everything is drawn into the cut. Put its end on the cut.', 1.2, (m) => {
    const d = m.length, up = (t: number) => (t / d) ** 3 * Math.min(1, (d - t) / 0.012)
    m.noise(0, d, 'band', glide(220, 3200 * m.k, d), up, { q: 1.3, wide: true })
    m.tone(0, d, glide(55, 190, d), (t) => up(t) * 0.5)
  }, 6),

  impact: fx('Hits', 'Impact', 'A deep hit for titles and cuts', 2, (m) => {
    m.tone(0, m.length, (t) => 42 + 110 * Math.exp(-t * 22), hit(0.002, 0.5, 1.2))
    m.noise(0, 0.5, 'low', glide(5000, 200, 0.3), hit(0.001, 0.08, 0.9 * m.k))
    m.noise(0, m.length, 'low', 420, hit(0.01, 0.55, 0.35), { wide: true })
    m.each2((v) => soft(v * 1.5))
  }, 35),
  boom: fx('Hits', 'Boom', 'Very deep, felt more than heard', 2.6, (m) => {
    m.tone(0, m.length, (t) => 34 + 40 * Math.exp(-t * 9), hit(0.004, 0.8, 1.3))
    m.tone(0, m.length, (t) => 68 + 80 * Math.exp(-t * 9), hit(0.004, 0.35, 0.4 * m.k))
    m.noise(0, 0.12, 'low', 700, hit(0.001, 0.03, 0.4))
    m.each2((v) => soft(v * 1.4))
  }, 30),
  braam: fx('Hits', 'Cinema horn', 'The large brass sound from trailers', 3, (m) => {
    for (const [f, g] of [[55, 1], [55.4, 1], [82.4, 0.6], [110.3, 0.6], [164.8, 0.3]])
      m.tone(0, m.length, f, (t) => Math.min(1, t / 0.05) * Math.exp(-t / 1.1) * g * 0.4, { shape: (p, d) => soft(saw(p, d) * (1 + 2 * m.k)) })
    m.noise(0, 0.4, 'low', 900, hit(0.002, 0.1, 0.8))
    // The brightness opens with the attack and closes again.
    for (const c of [m.L, m.R]) {
      let a = 0, b = 0
      for (let i = 0; i < m.n; i++) {
        const t = i / m.sr, g = 1 - Math.exp((-TAU * (180 + 2400 * Math.min(1, t / 0.06) * Math.exp(-t / 0.5)) * m.pitch) / m.sr)
        a += (c[i] - a) * g
        b += (a - b) * g
        c[i] = b
      }
    }
  }, 45),
  punch: fx('Hits', 'Punch', 'Body and smack', 0.35, (m) => {
    m.tone(0, 0.3, (t) => 60 + 170 * Math.exp(-t * 45), hit(0.001, 0.06, 1.2))
    m.noise(0, 0.12, 'band', 1500, hit(0.001, 0.016, 1.3 * m.k), { q: 0.8 })
    m.noise(0.006, 0.2, 'low', 500, hit(0.002, 0.045, 0.8))
    m.each2((v) => soft(v * 2))
  }, 6),
  slap: fx('Hits', 'Clap', 'One dry clap', 0.35, (m) => {
    for (const t of [0, 0.011, 0.021]) m.noise(t, 0.05, 'band', m.near(1300), hit(0.0005, 0.005, 0.8), { q: 1.4 })
    m.noise(0.03, 0.3, 'band', 1250, hit(0.001, 0.05 * m.k, 1), { q: 1.2, wide: true })
  }, 14),
  metal: fx('Hits', 'Metal hit', 'An iron bar or a heavy door', 1.8, (m) => {
    m.bell(0, m.near(215, 0.15), 0.5 * m.k, 0.5, METAL)
    m.noise(0, 0.05, 'high', 2500, hit(0.0005, 0.01, 0.7))
  }, 30),
  explosion: fx('Hits', 'Explosion', 'With debris', 3, (m) => {
    m.noise(0, m.length, 'low', glide(4500, 90, 1.4), hit(0.004, 0.55, 1.5), { q: 0.7, wide: true })
    m.tone(0, 1.5, (t) => 30 + 70 * Math.exp(-t * 7), hit(0.003, 0.4, 1.1))
    for (let i = 0; i < 40 * m.k; i++) m.noise(0.25 + m.rnd() ** 1.6 * 1.9, 0.06, 'band', 500 + m.rnd() * 3000, hit(0.001, 0.012, 0.35 * m.rnd()), { q: 2, pan: m.rnd() * 1.6 - 0.8 })
    m.each2((v) => soft(v * 1.7))
  }, 30),
  glass: fx('Hits', 'Breaking glass', 'A window breaks', 1.5, (m) => {
    m.noise(0, 0.08, 'high', 3000, hit(0.0005, 0.02, 1))
    for (let i = 0; i < 46 * m.k; i++) {
      const at = m.rnd() ** 2.2 * 0.9
      m.bell(at, 2200 + m.rnd() * 5200, 0.03 + m.rnd() * 0.07, 0.22 * (1 - at * 0.7), [1, 1.47, 2.09], { pan: m.rnd() * 1.6 - 0.8 })
    }
  }, 14),
  airhit: fx('Hits', 'Air hit', 'A soft, wide hit with a long tail, for slow edits', 3.5, (m) => {
    m.tone(0, m.length, (t) => 48 + 60 * Math.exp(-t * 18), hit(0.004, 0.7, 1.1))
    m.noise(0, m.length, 'low', glide(2600 * m.k, 220, 1.2), hit(0.008, 0.4, 0.45), { wide: true, q: 0.6 })
    m.noise(0, m.length, 'high', 5200, hit(0.01, 0.75, 0.06 * m.k), { wide: true })
    m.each2((v, t) => soft(v * 1.3) * Math.min(1, (m.length - t) / 0.4))
  }, 55),
  double: fx('Hits', 'Double hit', 'Two deep hits close together, like a heart', 1.6, (m) => {
    for (const [at, g] of [[0, 1], [0.21, 0.72]]) {
      m.tone(at, 0.9, (t) => 40 + 85 * Math.exp(-t * 28), hit(0.003, 0.2, 1.2 * g))
      m.noise(at, 0.12, 'low', 1500 * m.k, hit(0.001, 0.02, 0.6 * g))
    }
    m.each2((v) => soft(v * 1.4))
  }, 24),

  riser: fx('Build and drop', 'Riser', 'Rises to a cut. Put its end on the cut.', 3, (m) => {
    const d = m.length
    m.noise(0, d, 'band', glide(250, 7500, d), (t) => (t / d) ** 2 * 0.8, { q: 1.5, wide: true })
    for (const x of [1, 1.007, 1.5]) m.tone(0, d, glide(90 * x, 720 * x, d), (t) => (t / d) ** 2 * 0.22 * m.k, { shape: saw })
  }, 18),
  tension: fx('Build and drop', 'Endless rise', 'Seems to rise all the time', 6, (m) => {
    const d = m.length
    for (let i = 0; i < 7; i++) {
      const where = (t: number) => (i + (t / d) * 2 * m.k) % 7
      m.tone(0, d, (t) => 40 * 2 ** where(t), (t) => Math.sin((where(t) / 7) * Math.PI) ** 2 * 0.22 * Math.min(1, t * 2) * (0.4 + (0.6 * t) / d))
    }
  }, 25),
  reverse: fx('Build and drop', 'Backwards cymbal', 'Swells and stops at once', 1.8, (m) => {
    const d = m.length
    m.noise(0, d, 'high', 4200, (t) => Math.exp((t - d) / (0.35 * m.k)) * 0.9, { wide: true })
    m.bell(0, 1, 0.001, 0, [1])
    for (const x of METAL) m.tone(0, d, 520 * x * 1.7, (t) => Math.exp((t - d) / 0.3) * 0.06)
  }),
  downer: fx('Build and drop', 'Fall', 'Everything sinks', 2, (m) => {
    const d = m.length
    for (const x of [1, 1.01]) m.tone(0, d, glide(900 * x, 45 * x, d), (t) => (1 - t / d) * 0.35, { shape: saw })
    m.noise(0, d, 'band', glide(6000, 150, d), (t) => (1 - t / d) * 0.6 * m.k, { q: 1.4, wide: true })
  }, 25),
  subdrop: fx('Build and drop', 'Bass drop', 'A bass tone slides down', 1.8, (m) => {
    m.tone(0, m.length, glide(120, 30, m.length * 0.8), (t) => Math.min(1, t / 0.01) * Math.min(1, (m.length - t) / 0.4))
    m.each2((v) => soft(v * (1 + 1.5 * m.k)))
  }),
  roll: fx('Build and drop', 'Drum roll', 'Before an answer, with a last hit', 2.6, (m) => {
    const end = m.length - 0.5
    for (let t = 0, i = 0; t < end; t += 0.043, i++) {
      const g = 0.25 + 0.6 * (t / end)
      m.noise(t, 0.09, 'band', m.near(2300, 0.1), hit(0.0008, 0.022, g), { q: 0.7, pan: i % 2 ? 0.15 : -0.15 })
      m.tone(t, 0.08, m.near(185, 0.03), hit(0.001, 0.022, g * 0.7 * m.k))
    }
    m.noise(end, 0.5, 'high', 2800, hit(0.001, 0.16, 1), { wide: true })
    m.tone(end, 0.4, (t) => 55 + 90 * Math.exp(-t * 30), hit(0.001, 0.12, 1.2))
  }, 14),
  tapestop: fx('Build and drop', 'Tape stop', 'A tone slows down until it stands', 1.1, (m) => {
    const slow = (f: number) => (t: number) => f * Math.max(0.02, 1 - t / m.length) ** (1.2 * m.k)
    for (const f of [220, 277, 330, 440]) m.tone(0, m.length, slow(f), (t) => 0.22 * Math.min(1, (m.length - t) / 0.15), { shape: triangle })
    m.noise(0, m.length, 'low', slow(2600), 0.12)
  }),
  swell: fx('Build and drop', 'Bass swell', 'Deep pressure grows, then lets go at the end', 3, (m) => {
    const d = m.length, up = (t: number) => (t / d) ** 2.2 * Math.min(1, (d - t) / 0.03)
    for (const [f, g] of [[41, 0.9], [61.5, 0.35], [82.4, 0.25]]) m.tone(0, d, (t) => f * (1 + 0.004 * Math.sin(t * 9)), (t) => up(t) * g, { shape: triangle })
    m.noise(0, d, 'low', glide(80, 900 * m.k, d), (t) => up(t) * 0.5, { wide: true })
  }, 12),
  shimmer: fx('Build and drop', 'Shimmer rise', 'Light grains climb up to the cut', 2.5, (m) => {
    const d = m.length, scale = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24]
    for (let i = 0; i < d * 34; i++) {
      const u = Math.sqrt(m.rnd()), note = scale[Math.min(scale.length - 1, Math.floor(u * 8 + m.rnd() * 3))]
      m.tone(u * (d - 0.2), 0.5, 880 * 2 ** (note / 12), hit(0.004, 0.09, 0.16 * u * m.k), { pan: m.rnd() * 1.8 - 0.9 })
    }
    m.noise(0, d, 'high', 6000, (t) => (t / d) ** 3 * 0.1 * Math.min(1, (d - t) / 0.05), { wide: true })
  }, 45),

  click: fx('Buttons and signs', 'Click', 'A mouse button', 0.08, (m) => {
    m.noise(0, 0.03, 'band', 3200, hit(0.0004, 0.003, 1), { q: 1 })
    m.noise(0.045, 0.03, 'band', 2300, hit(0.0004, 0.003, 0.5 * m.k), { q: 1 })
  }),
  pop: fx('Buttons and signs', 'Pop', 'For words and pictures that appear', 0.14, (m) => m.tone(0, m.length, (t) => 380 + 900 * m.k * (t / 0.05), hit(0.002, 0.024, 1))),
  bubble: fx('Buttons and signs', 'Bubble', 'A drop in water', 0.25, (m) => m.tone(0, m.length, (t) => 420 + 1500 * m.k * (t / 0.2) ** 1.6, (t) => hit(0.004, 0.05)(t)), 14),
  ding: fx('Buttons and signs', 'Ding', 'A small bell', 1.6, (m) => m.bell(0, 1568, 0.45 * m.k, 0.7, CHIME), 14),
  note: fx('Buttons and signs', 'Message', 'Two friendly tones', 0.8, (m) => {
    m.bell(0, 880, 0.12 * m.k, 0.6, [1, 2, 3])
    m.bell(0.12, 1318.5, 0.2 * m.k, 0.7, [1, 2, 3])
  }, 10),
  right: fx('Buttons and signs', 'Right answer', 'Three tones up', 1, (m) => [659.3, 784, 1046.5].forEach((f, i) => m.bell(i * 0.09, f, 0.2 * m.k, 0.6, [1, 2, 4])), 12),
  wrong: fx('Buttons and signs', 'Wrong answer', 'A buzzer', 0.7, (m) => {
    for (const x of [1, 1.06]) m.tone(0, m.length, 116 * x, (t) => (t % 0.32 < 0.24 || t > 0.34 ? 0.45 : 0) * Math.min(1, t / 0.005, (m.length - t) / 0.03), { shape: (p) => soft(square(p) * 2 * m.k) })
  }),
  key: fx('Buttons and signs', 'Typing', 'Keys of a keyboard. The length sets how many.', 1.5, (m) => {
    for (let t = 0; t < Math.max(0.01, m.length - 0.08); t += (0.075 + m.rnd() * 0.1) / m.k) {
      m.noise(t, 0.03, 'band', m.near(2600, 0.25), hit(0.0005, 0.004, m.near(0.8, 0.3)), { q: 0.9, pan: m.rnd() * 0.6 - 0.3 })
      m.tone(t, 0.04, m.near(190, 0.2), hit(0.001, 0.009, 0.4))
      m.noise(t + 0.05, 0.02, 'band', m.near(3600, 0.2), hit(0.0005, 0.002, 0.3))
    }
  }, 4),
  shutter: fx('Buttons and signs', 'Camera', 'A photo is taken', 0.35, (m) => {
    for (const [t, f, g] of [[0, 2400, 1], [0.035, 1500, 0.5], [0.13, 1900, 0.9], [0.155, 3000, 0.4]]) m.noise(t, 0.05, 'band', f, hit(0.0006, 0.008 * m.k, g), { q: 0.9 })
    m.noise(0.03, 0.1, 'high', 4500, hump(0.1, 0.5, 1, 0.12))
  }, 6),
  censor: fx('Buttons and signs', 'Censor beep', 'Covers a word', 0.6, (m) => m.tone(0, m.length, 1000, (t) => 0.6 * Math.min(1, t / 0.004, (m.length - t) / 0.004))),
  alarm: fx('Buttons and signs', 'Alarm', 'Two tones in turn', 2, (m) => m.tone(0, m.length, (t) => (t % 0.5 < 0.25 ? 880 : 660), 0.5, { shape: (p) => soft(sine(p) * 2 * m.k) }), 12),

  boing: fx('Anime and cartoon', 'Boing', 'A spring', 0.9, (m) => m.tone(0, m.length, (t) => (150 + 210 * Math.min(1, t * 3)) * (1 + 0.28 * m.k * Math.sin(t * (70 - 30 * t)) * Math.exp(-t * 2.2)), hit(0.003, 0.28, 0.9), { shape: (p) => soft(sine(p) * 1.8) })),
  sparkle: fx('Anime and cartoon', 'Sparkle', 'Eyes shine, something is new', 1.5, (m) => {
    for (let i = 0; i < 16 * m.k; i++) m.bell(i * 0.045 + m.rnd() * 0.02, [2093, 2349, 2637, 3136, 3520, 4186][Math.floor(m.rnd() * 6)] * (i > 8 ? 1.5 : 1), 0.14, 0.24, [1, 2.76], { pan: m.rnd() * 1.4 - 0.7 })
  }, 35),
  shock: fx('Anime and cartoon', 'Shock', 'The low piano chord for bad news', 2.2, (m) => {
    for (const f of [65.4, 69.3, 98, 103.8, 138.6]) [1, 2, 3, 4, 5].forEach((h, i) => m.tone(0, m.length, f * h * (1 + h * h * 0.0002), hit(0.003, 0.7 / h, 0.3 / (i + 1))))
    m.noise(0, 0.06, 'low', 1400, hit(0.001, 0.012, 0.7 * m.k))
    m.each2((v) => soft(v * 1.4))
  }, 30),
  sweat: fx('Anime and cartoon', 'Awkward', 'A drop runs down', 0.7, (m) => m.tone(0, m.length, (t) => 1500 * Math.exp(-t * 2.4 * m.k) + 40 * Math.sin(t * 60), hump(m.length, 0.2, 0.8, 0.7)), 10),
  slidewhistle: fx('Anime and cartoon', 'Slide whistle', 'Falls down. Turn the strength below 100 for a short way.', 1, (m) => {
    m.tone(0, m.length, (t) => 1750 * 2 ** (-1.9 * m.k * (t / m.length)) * (1 + 0.012 * Math.sin(t * 38)), (t) => 0.6 * Math.min(1, t / 0.03, (m.length - t) / 0.08))
    m.noise(0, m.length, 'band', 2600, 0.05)
  }, 8),
  fallingstar: fx('Anime and cartoon', 'Falling star', 'A light crosses the night sky', 2.6, (m) => {
    const d = m.length, side = (t: number) => (t / d) * 1.6 - 0.8
    m.tone(0, d, glide(3100, 720, d), hump(d, 0.18, 2, 0.16), { pan: side })
    m.noise(0, d, 'band', glide(7200, 1500, d), hump(d, 0.25, 2.2, 0.45 * m.k), { q: 1.8, pan: side })
    for (let i = 0; i < 26; i++) {
      const u = m.rnd()
      m.bell(0.15 + u * d * 0.7, 2400 + (1 - u) * 2600 * m.rnd() + 400, 0.07, 0.09 * (1 - u * 0.6), [1, 2.76], { pan: side(u * d) })
    }
  }, 50),
  sword: fx('Anime and cartoon', 'Sword', 'A blade is drawn', 1.3, (m) => {
    m.noise(0, 0.3, 'band', glide(2500, 8500, 0.28), hump(0.3, 0.8, 1.5, 0.7), { q: 2.4 })
    m.bell(0.2, m.near(2950, 0.05), 0.33 * m.k, 0.4, [1, 1.34, 1.79, 2.41, 3.1])
  }, 22),
  slash: fx('Anime and cartoon', 'Slash', 'A fast cut through the air', 0.45, (m) => {
    m.noise(0, 0.2, 'band', glide(7000, 1200, 0.16), hump(0.2, 0.25, 1.4, 1), { q: 1.3, pan: (t) => t * 8 - 0.7 })
    m.bell(0.05, 3900, 0.07 * m.k, 0.22, [1, 1.41, 2.2])
    m.noise(0.09, 0.2, 'low', 900, hit(0.002, 0.04, 0.8))
  }, 12),
  dash: fx('Anime and cartoon', 'Vanish', 'Someone is gone at once', 0.35, (m) => {
    m.noise(0, 0.3, 'band', glide(900, 7000 * m.k, 0.12), hit(0.004, 0.06, 1), { q: 1.8 })
    m.tone(0, 0.12, glide(300, 1500, 0.1), hit(0.002, 0.03, 0.4))
  }, 10),
  power: fx('Anime and cartoon', 'Power up', 'Energy gathers', 3, (m) => {
    const d = m.length, up = (t: number) => t / d
    for (const x of [1, 1.013, 2.01]) m.tone(0, d, (t) => (70 + 190 * up(t) ** 1.5) * x, (t) => (0.15 + 0.5 * up(t)) * 0.35 * (0.65 + 0.35 * Math.sin(t * (18 + 50 * up(t)))), { shape: saw })
    m.noise(0, d, 'band', (t) => 400 + 3800 * up(t) ** 2, (t) => up(t) * 0.7 * m.k * (0.6 + 0.4 * Math.sin(t * 43)), { q: 1.2, wide: true })
    m.each2((v, t) => soft(v * 1.3) * Math.min(1, t / 0.2, (d - t) / 0.1))
  }, 20),

  laser: fx('Magic and games', 'Laser', 'A shot from a game', 0.35, (m) => m.tone(0, m.length, (t) => 180 + 2600 * m.k * Math.exp(-t * 14), hit(0.001, 0.09, 0.7), { shape: square }), 6),
  coin: fx('Magic and games', 'Coin', 'Two square tones', 0.6, (m) => {
    m.tone(0, 0.08, 987.8, 0.45, { shape: square })
    m.tone(0.08, m.length - 0.08, 1318.5, hit(0.001, 0.13 * m.k, 0.45), { shape: square })
  }),
  jump: fx('Magic and games', 'Jump', 'From a game with pixels', 0.25, (m) => m.tone(0, m.length, glide(190, 190 + 560 * m.k, m.length), (t) => 0.5 * (1 - t / m.length), { shape: square })),
  levelup: fx('Magic and games', 'Level up', 'A small fanfare', 1.2, (m) => [523.3, 659.3, 784, 1046.5, 1318.5].forEach((f, i) => m.tone(i * 0.085, i === 4 ? 0.8 : 0.1, f, i === 4 ? hit(0.002, 0.24 * m.k, 0.5) : 0.4, { shape: square })), 8),
  spell: fx('Magic and games', 'Spell', 'A soft wave of light', 2, (m) => {
    const scale = [523.3, 587.3, 659.3, 784, 880]
    for (let i = 0; i < 22; i++) m.bell(i * 0.05, scale[i % 5] * 2 ** Math.floor(i / 5) * 0.5, 0.25 * m.k, 0.2, [1, 2, 3.01], { pan: Math.sin(i) * 0.7, attack: 0.01 })
    m.noise(0, 1.6, 'high', 5200, hump(1.6, 0.6, 2, 0.18), { wide: true })
  }, 50),
  teleport: fx('Magic and games', 'Teleport', 'Gone and somewhere else', 1, (m) => {
    m.tone(0, m.length, (t) => 300 + 1500 * (t / m.length) ** 2 + 260 * m.k * Math.sin(t * 95), hump(m.length, 0.6, 1.2, 0.5))
    m.noise(0, m.length, 'band', glide(600, 8000, m.length), hump(m.length, 0.8, 2, 0.6), { q: 3, wide: true })
  }, 28),
  chimes: fx('Magic and games', 'Wind chimes', 'Glass and metal in a light wind', 5, (m) => {
    const notes = [1319, 1480, 1661, 1976, 2217, 2637, 2960]
    for (let i = 0; i < m.length * 5 * m.k; i++) {
      const t = (i ? m.rnd() ** 1.3 : 0) * Math.min(m.length * 0.7, Math.max(0.1, m.length - 1.6))
      m.bell(t, m.near(notes[i ? Math.floor(m.rnd() * notes.length) : 0], 0.004), 0.32, 0.1 + 0.2 * m.rnd(), CHIME, { pan: m.rnd() * 1.6 - 0.8 })
    }
    m.each2((v, t) => v * Math.min(1, (m.length - t) / Math.min(0.5, m.length * 0.4)))
  }, 40),

  glitch: fx('Devices', 'Glitch', 'Broken data', 0.7, (m) => {
    for (let t = 0; t < m.length; ) {
      const d = 0.012 + m.rnd() * 0.06, kind = m.rnd(), pan = m.rnd() * 1.2 - 0.6
      if (kind < 0.4) m.tone(t, d, 90 + m.rnd() ** 2 * 3500, 0.55 * m.k, { shape: square, pan })
      else if (kind < 0.7) m.noise(t, d, 'band', 400 + m.rnd() * 6000, 0.7, { q: 3, pan })
      t += d + (m.rnd() < 0.3 ? 0.03 : 0)
    }
  }),
  static: fx('Devices', 'Static', 'No signal', 2, (m) => m.noise(0, m.length, 'high', 700, (t) => 0.4 * (1 - 0.5 * m.k * (Math.sin(t * 9) * Math.sin(t * 23) > 0.4 ? 1 : 0)), { wide: true })),
  tuning: fx('Devices', 'Radio search', 'Between two stations', 2, (m) => {
    m.noise(0, m.length, 'band', (t) => 1500 + 900 * Math.sin(t * 5), 0.5, { q: 0.8 })
    m.tone(0, m.length, (t) => 700 + 1900 * m.k * Math.abs(Math.sin(t * 2.3 + Math.sin(t * 5))), (t) => 0.3 * Math.max(0, Math.sin(t * 6)), {})
  }),
  scratch: fx('Devices', 'Record scratch', 'Wait, what?', 0.6, (m) => {
    const way = (t: number) => Math.abs(Math.sin((t / m.length) * Math.PI * 2.5))
    m.noise(0, m.length, 'band', (t) => 350 + 2800 * way(t), (t) => way(t) * 0.9, { q: 2.6 })
    m.tone(0, m.length, (t) => 120 + 900 * m.k * way(t), (t) => way(t) * 0.35, { shape: saw })
  }),
  poweroff: fx('Devices', 'Power off', 'Lights and machine go out', 1.4, (m) => {
    m.noise(0, 0.06, 'band', 1400, hit(0.0005, 0.01, 1))
    for (const x of [1, 1.5, 2.01]) m.tone(0.02, m.length - 0.02, glide(210 * x, 28 * x, m.length * m.k), (t) => 0.28 * (1 - t / m.length) ** 1.4, { shape: saw })
  }, 22),
  clock: fx('Devices', 'Clock', 'Ticks once a second', 4, (m) => {
    for (let t = 0, i = 0; t < m.length; t += 0.5, i++) m.bell(t, i % 2 ? 1750 : 2150, 0.012 * m.k, 0.7, [1, 1.6, 2.4])
  }, 10),
  engine: fx('Devices', 'Engine', 'A car stands and runs', 4, (m) => {
    m.tone(0, m.length, (t) => 31 + 1.2 * Math.sin(t * 5), 0.6, { shape: (p, d) => soft(saw(p, d) * 3) })
    m.noise(0, m.length, 'low', 260, (t) => 0.7 * (0.6 + 0.4 * Math.sin(t * TAU * 31)) * m.k)
    let a = 0
    for (const c of [m.L, m.R]) for (let i = 0; i < m.n; i++) c[i] = a += (c[i] - a) * 0.06
    place(m, 0.25)
  }, 4),
  rewind: fx('Devices', 'Rewind', 'A cassette runs back', 1.6, (m) => {
    const d = m.length, wind = (t: number) => Math.min(1, t / 0.15, (d - t) / 0.08)
    m.tone(0, d, (t) => (500 + 1900 * (t / d)) * (1 + 0.16 * Math.sin(t * 71) + 0.1 * Math.sin(t * 113)), (t) => 0.2 * wind(t) * (0.5 + 0.5 * Math.sin(t * 190)), { shape: triangle })
    m.noise(0, d, 'band', (t) => 1800 + 2600 * (t / d) + 900 * Math.sin(t * 60), (t) => 0.55 * m.k * wind(t), { q: 1.6 })
    m.noise(Math.max(0, d - 0.06), 0.06, 'band', 1300, hit(0.0005, 0.01, 1))
  }, 6),

  rain: fx('Places', 'Rain', 'Steady rain with single drops', 10, (m) => {
    m.noise(0, m.length, 'high', 1800, (t) => 0.15 + 0.03 * Math.sin(t * 0.9), { wide: true })
    m.noise(0, m.length, 'low', 500, 0.16, { wide: true })
    for (let i = 0; i < m.length * 34 * m.k; i++) m.tone(m.rnd() * m.length, 0.04, 1300 + m.rnd() * 3500, hit(0.0008, 0.006, 0.2 * m.rnd()), { pan: m.rnd() * 1.8 - 0.9 })
    place(m)
  }, 10),
  wind: fx('Places', 'Wind', 'Comes in gusts', 10, (m) => {
    const gust = (t: number) => 0.5 + 0.28 * Math.sin(t * 0.7) + 0.22 * Math.sin(t * 1.7 + 2)
    m.noise(0, m.length, 'band', (t) => 250 + 620 * m.k * gust(t), (t) => 0.25 + 0.75 * gust(t), { q: 2.4, wide: true })
    m.noise(0, m.length, 'low', 200, 0.4, { wide: true })
    place(m, 1)
  }),
  sea: fx('Places', 'Sea', 'Waves on a beach', 14, (m) => {
    const wave = (t: number, w: number) => Math.max(0, Math.sin((t / w) * TAU)) ** 1.7
    m.noise(0, m.length, 'low', (t) => 350 + 1500 * wave(t, 7), (t) => 0.2 + 0.8 * m.k * wave(t, 7), { q: 0.6, wide: true })
    m.noise(0, m.length, 'high', 3000, (t) => 0.22 * wave(t - 0.7, 7), { wide: true })
    place(m, 1)
  }),
  thunder: fx('Places', 'Thunder', 'A strike that rolls away', 5, (m) => {
    m.noise(0, 0.5, 'low', glide(6000, 700, 0.3), hit(0.003, 0.1, m.k), { wide: true })
    m.noise(0, m.length, 'low', glide(420, 80, 3), (t) => Math.exp(-t / 1.6) * (0.75 + 0.55 * Math.sin(t * 7 + Math.sin(t * 11) * 2)), { wide: true, q: 0.7 })
    m.each2((v, t) => soft(v * 2.2) * Math.min(1, (m.length - t) / 1))
  }, 40),
  fire: fx('Places', 'Fire', 'Crackles in a fireplace', 8, (m) => {
    m.noise(0, m.length, 'low', 320, (t) => 0.35 + 0.1 * Math.sin(t * 3.1), { wide: true })
    for (let i = 0; i < m.length * 11 * m.k; i++) m.noise(m.rnd() * m.length, 0.03, 'band', 900 + m.rnd() * 4500, hit(0.0004, 0.002 + m.rnd() * 0.004, 0.9 * m.rnd() ** 2), { q: 1.6, pan: m.rnd() * 1.2 - 0.6 })
    place(m)
  }),
  night: fx('Places', 'Summer night', 'Crickets', 8, (m) => {
    // Whole pulses only: a chirp that is cut in the middle ticks.
    const chirp = Math.max(1, Math.round(8.4 * m.k)) / 28
    for (const [f, rate, pan, g] of [[4300, 0.62, -0.7, 0.2], [4720, 0.81, 0.6, 0.15], [3900, 1.13, 0.1, 0.1]])
      m.tone(0, m.length, f, (t) => (t % rate < Math.min(chirp, Math.floor(rate * 28) / 28) ? Math.max(0, Math.sin((t % rate) * TAU * 28)) : 0) * g, { pan })
    m.noise(0, m.length, 'low', 400, 0.05, { wide: true })
    place(m)
  }, 14),
  birds: fx('Places', 'Birds', 'A morning in a garden', 8, (m) => {
    for (let t = Math.min(0.2, m.length * 0.05); t < Math.max(0.21, m.length - 0.6); t += 0.35 + (m.rnd() * 1.1) / m.k) {
      const base = 2600 + m.rnd() * 2400, pan = m.rnd() * 1.6 - 0.8, n = 1 + Math.floor(m.rnd() * 4), bend = m.rnd() * 1400 - 500, loud = 0.12 + m.rnd() * 0.3
      for (let i = 0; i < n; i++) m.tone(t + i * 0.11, 0.085, (x) => base + bend * Math.sin((x / 0.085) * Math.PI) + 180 * Math.sin(x * 260), hump(0.085, 0.4, 1, loud), { pan })
    }
    m.noise(0, m.length, 'low', 600, 0.02, { wide: true })
    place(m, 0.3)
  }, 20),
  crackle: fx('Places', 'Old record', 'Dust on vinyl, for lofi', 10, (m) => {
    m.noise(0, m.length, 'high', 2500, 0.03, { wide: true })
    m.noise(0, m.length, 'low', 90, 0.08)
    for (let i = 0; i < m.length * 16 * m.k; i++) m.noise(m.rnd() * m.length, 0.006, 'band', 1500 + m.rnd() * 4000, hit(0.0003, 0.0009, m.rnd() ** 3), { q: 0.8, pan: m.rnd() - 0.5 })
    place(m, 0.3)
  }),
  room: fx('Places', 'Room tone', 'The quiet of a room. Goes under cut speech.', 10, (m) => {
    m.noise(0, m.length, 'low', 300, 0.5 * m.k, { wide: true })
    m.tone(0, m.length, 100, 0.02)
    place(m, 0.4)
  }),
  crowd: fx('Places', 'People talking', 'A full room without words', 10, (m) => {
    // Many blurred voices: short tones with moving formants.
    for (let i = 0; i < m.length * 26 * m.k; i++) {
      const f = 95 + m.rnd() * 150, d = 0.12 + m.rnd() * 0.25, a = 350 + m.rnd() * 500
      m.noise(m.rnd() * (m.length - d), d, 'band', (t) => a * (1 + 0.5 * Math.sin(t * 14 + i)), hump(d, 0.4, 1, 0.3), { q: 4, pan: m.rnd() * 1.8 - 0.9 })
      m.tone(m.rnd() * (m.length - d), d, f, hump(d, 0.4, 1, 0.09), { shape: saw, pan: m.rnd() * 1.6 - 0.8 })
    }
    place(m)
  }, 35),
  cicadas: fx('Places', 'Cicadas', 'A hot summer afternoon', 8, (m) => {
    for (const [f, pan, g, slow] of [[4100, -0.7, 0.34, 0.31], [4750, 0.65, 0.28, 0.23], [5400, 0, 0.18, 0.41]])
      m.noise(0, m.length, 'band', f, (t) => g * (0.45 + 0.55 * Math.sin(t * TAU * slow + pan * 5) ** 2) * (0.55 + 0.45 * Math.sin(t * TAU * (38 + 14 * m.k))), { q: 9, pan })
    m.noise(0, m.length, 'low', 700, 0.03, { wide: true })
    place(m)
  }, 12),
  train: fx('Places', 'Passing train', 'Wheels on the rails, near and gone again', 6, (m) => {
    const d = m.length, near = (t: number) => hump(d, 0.45, 1.6)(t), side = (t: number) => Math.tanh((t / d - 0.45) * 4)
    m.noise(0, d, 'low', (t) => 260 + 900 * near(t), (t) => 0.9 * near(t), { wide: true })
    m.noise(0, d, 'band', (t) => 1500 - 280 * side(t), (t) => 0.35 * near(t) ** 1.5, { q: 1.2, pan: side })
    for (let t = 0.1; t < d - 0.3; t += 0.62 / m.k) for (const gap of [0, 0.13]) {
      m.noise(t + gap, 0.1, 'band', m.near(720, 0.08), hit(0.001, 0.02, 1.3 * near(t)), { q: 1.4, pan: side(t) })
      m.tone(t + gap, 0.12, 78, hit(0.002, 0.03, 0.9 * near(t)), { pan: side(t) * 0.5 })
    }
  }, 22),
  crossing: fx('Places', 'Railway crossing', 'The bell before the train comes', 6, (m) => {
    for (let t = 0, i = 0; !i || t < m.length - 0.25; t += 0.46 / m.k, i++) m.bell(t, i % 2 ? 698 : 740, 0.13, 0.5, [1, 2.02, 2.9, 4.3], { pan: -0.15 })
  }, 26),
  drone: fx('Places', 'Dark drone', 'Something is wrong here', 10, (m) => {
    for (const [f, pan] of [[55, 0], [55.4, -0.6], [82.1, 0.5], [110.7, -0.3], [116.5, 0.7]]) m.tone(0, m.length, f, (t) => 0.22 * (0.6 + 0.4 * Math.sin(t * 0.6 + f)), { shape: triangle, pan })
    m.noise(0, m.length, 'band', (t) => 240 + 160 * m.k * Math.sin(t * 0.5), 0.35, { q: 3, wide: true })
    place(m, 1.5)
  }, 45),

  heart: fx('People and things', 'Heartbeat', 'Two beats, then a pause', 4, (m) => {
    for (let t = Math.min(0.05, m.length * 0.1); t < Math.max(0.06, m.length - 0.3); t += 0.9 / m.k) for (const [d, g] of [[0, 1], [0.24, 0.7]]) m.tone(t + d, 0.25, (x) => 42 + 45 * Math.exp(-x * 30), hit(0.006, 0.055, g))
  }, 6),
  steps: fx('People and things', 'Footsteps', 'On a hard floor', 3, (m) => {
    for (let t = Math.min(0.02, m.length * 0.1), i = 0; t < Math.max(0.03, m.length - 0.15); t += 0.52 / m.k, i++) {
      const pan = i % 2 ? 0.18 : -0.18
      m.noise(t, 0.09, 'band', m.near(950, 0.15), hit(0.001, 0.012, m.near(0.9)), { q: 1.1, pan })
      m.tone(t, 0.1, m.near(105, 0.1), hit(0.002, 0.018, 0.7), { pan })
      m.noise(t + 0.09, 0.07, 'band', m.near(1900, 0.15), hit(0.002, 0.012, 0.35), { q: 1, pan })
    }
  }, 14),
  knock: fx('People and things', 'Knocking', 'Three times on a door', 1, (m) => {
    for (const t of [0, 0.19, 0.38]) {
      m.bell(t, m.near(190, 0.03), 0.04 * m.k, 0.9, [1, 1.7, 2.6, 3.9])
      m.noise(t, 0.03, 'band', 1100, hit(0.0006, 0.005, 0.6))
    }
  }, 14),
  door: fx('People and things', 'Door closes', 'Wood into its frame', 0.9, (m) => {
    m.noise(0, 0.12, 'band', 2200, hump(0.12, 0.8, 1.4, 0.18))
    m.tone(0.12, 0.4, (t) => 65 + 60 * Math.exp(-t * 40), hit(0.002, 0.07, 1.1 * m.k))
    m.noise(0.12, 0.3, 'low', 900, hit(0.001, 0.035, 0.9))
    m.noise(0.2, 0.05, 'band', 2700, hit(0.0006, 0.005, 0.5))
  }, 20),
  cheer: fx('People and things', 'Applause', 'Many hands', 4, (m) => {
    for (let i = 0; i < m.length * 190 * m.k; i++) {
      const t = m.rnd() * m.length
      m.noise(t, 0.025, 'band', 900 + m.rnd() * 1700, hit(0.0006, 0.005, 0.12 + 0.25 * m.rnd()), { q: 1.3, pan: m.rnd() * 1.8 - 0.9 })
    }
    m.each2((v, t) => v * Math.min(1, t / 0.5, (m.length - t) / 1.2))
  }, 25),
  zip: fx('People and things', 'Zipper', 'Opens a bag or a scene', 0.5, (m) => {
    m.tone(0, m.length, glide(60, 60 + 110 * m.k, m.length), hump(m.length, 0.7, 0.5, 0.25), { shape: (p) => (p < 0.15 ? 1 : -0.18) })
    m.noise(0, m.length, 'band', glide(2200, 5200, m.length), (t) => hump(m.length, 0.7, 0.6, 0.8)(t) * (0.5 + 0.5 * Math.sin(t * TAU * (70 + 90 * t))), { q: 1.2 })
  }),
}

// --- Settings ---------------------------------------------------------------
const setting = (label: string, def: number, min: number, max: number, step: number, unit: string): Prop => ({ group: 'sfx', label, def, min, max, step, unit })
/** A length of 0 is the usual length of the kind, and a room below 0 its usual room. */
export const sfxProps = (): Record<string, Prop> => ({
  sfxMs: setting('Length of the sound', 0, 0, 60000, 10, 'ms'),
  sfxPitch: setting('Pitch of the sound', 0, -24, 24, 0.5, ' st'),
  sfxPower: setting('Character', 100, 10, 200, 1, '%'),
  sfxTone: setting('Dark to bright', 0, -100, 100, 1, ''),
  sfxRoom: setting('Room', -1, -1, 100, 1, '%'),
  sfxSeed: setting('Variation', 0, 0, 99, 1, ''),
})
export const SFX_KEYS = ['sfxMs', 'sfxPitch', 'sfxPower', 'sfxTone', 'sfxRoom', 'sfxSeed']
export const sfxStrings = () => ({ sfx: (v: string) => v === '' || Object.hasOwn(SFX, v) })
/** The settings of a sound with the usual ones of its kind filled in. */
export function recipeOf(look: Look | null | undefined) {
  const id = look?.s?.sfx ?? '',
    e = SFX[id],
    v = look?.v ?? {}
  if (!e) return
  return { id, ms: v.sfxMs || e.length * 1000, pitch: v.sfxPitch ?? 0, power: v.sfxPower ?? 100, tone: v.sfxTone ?? 0, room: (v.sfxRoom ?? -1) < 0 ? (e.room ?? 0) : v.sfxRoom!, seed: v.sfxSeed ?? 0 }
}
type Recipe = NonNullable<ReturnType<typeof recipeOf>>
export const sfxId = (r: Recipe) => 'sfx-' + [r.id, r.ms, r.pitch, r.power, r.tone, r.room, r.seed].join('-').replace(/[^-a-z0-9]/gi, 'p').replace(/--/g, '-m')

/** Echoes of a room: four combs and two allpasses for each side. */
function echo(c: Float32Array, sr: number, amount: number, shift: number) {
  const wet = new Float32Array(c.length),
    long = 0.62 + amount * 0.3
  for (const ms of [29.7, 37.1, 41.1, 43.7]) {
    const line = new Float32Array(Math.round((sr * (ms + shift)) / 1000))
    let at = 0, dull = 0
    for (let i = 0; i < c.length; i++) {
      const out = line[at]
      dull += (out - dull) * 0.45
      line[at] = c[i] + dull * long
      at = (at + 1) % line.length
      wet[i] += out * 0.25
    }
  }
  for (const ms of [5.3, 1.7]) {
    const line = new Float32Array(Math.round((sr * (ms + shift * 0.3)) / 1000))
    let at = 0
    for (let i = 0; i < c.length; i++) {
      const old = line[at], v = wet[i] + old * 0.6
      line[at] = v
      at = (at + 1) % line.length
      wet[i] = old - v * 0.6
    }
  }
  for (let i = 0; i < c.length; i++) c[i] += wet[i] * amount * 1.6
}
export function sfxSound(r: Recipe, sr = 48000) {
  const m = new Maker(sr, r.ms / 1000, 2 ** (r.pitch / 12), r.power / 100, r.seed)
  SFX[r.id].make(m)
  // Places fill their whole length, everything else may ring on.
  const amount = r.room / 100,
    tail = amount && SFX[r.id].group !== 'Places' ? Math.round(sr * (0.25 + amount * 2)) : 0
  const end = Math.min(Math.round(sr * 0.03), m.n >> 3)
  const sides = [m.L, m.R].map((c, side) => {
    let out = c
    // What still sounds at the end of its length goes out softly, also in the echo.
    if (tail) for (let i = 0; i < end; i++) c[c.length - 1 - i] *= i / end
    if (tail) (out = new Float32Array(c.length + tail)).set(c)
    if (amount) echo(out, sr, amount, side * 1.3)
    if (r.tone) {
      // One gentle slope around 1.2 kHz.
      const g = 1 - Math.exp((-TAU * 1200) / sr), up = 10 ** (r.tone / 80), down = 1 / up
      let low = 0
      for (let i = 0; i < out.length; i++) {
        low += (out[i] - low) * g
        out[i] = low * down + (out[i] - low) * up
      }
    }
    return out
  })
  // No rumble that moves the speaker without being heard, no clicks at the ends.
  let peak = 0
  for (const c of sides) {
    let x1 = 0, y1 = 0
    const k = 1 - (TAU * 18) / sr
    for (let i = 0; i < c.length; i++) {
      const y = c[i] - x1 + k * y1
      x1 = c[i]
      y1 = y
      c[i] = y
    }
    const a = Math.min(c.length, Math.round(sr * 0.0008)), b = Math.min(c.length, Math.round(sr * (tail ? 0.08 : 0.004)))
    for (let i = 0; i < a; i++) c[i] *= i / a
    for (let i = 0; i < b; i++) c[c.length - 1 - i] *= i / b
    for (const v of c) peak = Math.max(peak, Math.abs(v))
  }
  // As loud as the others for the ear: measured in the loudest tenth of a second. Places stay behind the rest.
  const block = Math.round(sr / 10),
    aim = r.id === 'room' ? 0.03 : SFX[r.id].group === 'Places' ? 0.09 : 0.2
  let loud = 0
  for (const c of sides)
    for (let i = 0; i < c.length; i += block) {
      let sum = 0
      for (let j = i; j < Math.min(c.length, i + block); j++) sum += c[j] * c[j]
      loud = Math.max(loud, Math.sqrt(sum / block))
    }
  const gain = peak ? Math.min(0.89 / peak, aim / loud) : 0
  for (const c of sides) for (let i = 0; i < c.length; i++) c[i] *= gain
  return sides as [Float32Array, Float32Array]
}
export function wave(sides: Float32Array[], sr: number) {
  const n = sides[0].length,
    out = new DataView(new ArrayBuffer(44 + n * 4)),
    words = (at: number, s: string) => [...s].forEach((c, i) => out.setUint8(at + i, c.charCodeAt(0)))
  words(0, 'RIFF')
  out.setUint32(4, 36 + n * 4, true)
  words(8, 'WAVEfmt ')
  out.setUint32(16, 16, true)
  out.setUint16(20, 1, true)
  out.setUint16(22, 2, true)
  out.setUint32(24, sr, true)
  out.setUint32(28, sr * 4, true)
  out.setUint16(32, 4, true)
  out.setUint16(34, 16, true)
  words(36, 'data')
  out.setUint32(40, n * 4, true)
  for (let i = 0; i < n; i++) for (let s = 0; s < 2; s++) out.setInt16(44 + i * 4 + s * 2, Math.round(Math.max(-1, Math.min(1, sides[s][i])) * 32767), true)
  return out.buffer as ArrayBuffer
}
/** The library entry of a sound: always the same for the same settings, so it can be made again at any time. */
export function sfxItem(look: Look | null | undefined) {
  const r = recipeOf(look)
  if (!r) return
  const sides = sfxSound(r)
  return { file: new File([wave(sides, 48000)], SFX[r.id].name + '.wav', { type: 'audio/wav' }), kind: 'audio' as const, duration: Math.round((sides[0].length / 48000) * 1000), hasAudio: true }
}
