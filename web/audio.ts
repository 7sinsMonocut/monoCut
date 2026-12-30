// Sound processing. Strip and Limiter hold no references to anything outside the
// class body: their source text also runs inside the preview's AudioWorklet, so
// a mix sounds the same while editing and after export.
import { AudioBufferSink, type InputAudioTrack } from 'mediabunny'
import { Cleaner, LATE, type CleanSettings } from './clean'
import { animated, text, value, type Look } from './look'
import { sourceAt, warpOf } from './warp'

export const rate = 48000
export interface StripSettings {
  gain: number
  pan: number
  lowCut: number
  bass: number
  mid: number
  treble: number
  compress: number
  gate: number
  echo: number
  highCut: number
  reverb: number
  warm: number
  wobble: number
  crackle: number
  /** Four bands: frequency, dB, width (Q), and 1 for a bell where the band is a shelf otherwise. */
  bands: number[]
  /** Threshold in dB (0 is off), ratio, attack and release in ms, makeup in dB, knee in dB. */
  comp: number[]
  deess: number
  stereo: number
  /** Mains frequency to take out, 0 for none. */
  hum: number
  /** 0 to 1: how much of the way every phrase is brought to one level. */
  steady: number
  clean: CleanSettings | null
}
type Line = { b: Float32Array; i: number; l: number }
export class Strip {
  rate: number
  s: StripSettings | null
  key: string
  bands: { b0: number; b1: number; b2: number; a1: number; a2: number; z: number[] }[]
  gl: number
  gr: number
  level: number
  open: number
  /** Smoothed gain change of the compressor in dB, and the strongest one since a meter read it. */
  held: number
  cut: number
  hiss: number[]
  delay: Float32Array[]
  at: number
  room: { combs: Line[]; passes: Line[] }[]
  tape: Float32Array[]
  tapeAt: number
  phase: number
  dust: { seed: number; hiss: number; pop: number; tone: number }
  /** Hands in the class, as the text of this one may not name anything outside. */
  make: (new (rate: number) => Cleaner) | undefined
  cleaner: Cleaner | null
  /** The steady volume: a filter for rumble, the running sum, the level so far and the gain in dB. */
  even: { lx: number; ly: number; rx: number; ry: number; sum: number; n: number; quick: number; short: number; level: number; most: number; seen: number; gap: number; still: number; mark: number; db: number; g: number; goal: number }
  constructor(rate: number, make?: new (rate: number) => Cleaner) {
    this.rate = rate
    this.make = make
    this.cleaner = null
    this.even = { lx: 0, ly: 0, rx: 0, ry: 0, sum: 0, n: 0, quick: 0, short: 0, level: 0, most: 0, seen: 0, gap: 0, still: 0, mark: 0, db: 0, g: 1, goal: 1 }
    this.room = []
    this.tape = []
    this.tapeAt = this.phase = 0
    this.dust = { seed: 7, hiss: 0, pop: 0, tone: 0 }
    this.s = null
    this.key = ''
    this.bands = []
    this.gl = this.gr = 0
    this.level = 0
    this.open = 1
    this.held = this.cut = 0
    this.hiss = [0, 0, 0]
    this.delay = []
    this.at = 0
  }
  configure(s: StripSettings) {
    const key = [s.lowCut, s.bass, s.mid, s.treble, s.highCut, s.bands, s.hum].join()
    if (key !== this.key) {
      this.key = key
      const list: [string, number, number, number?][] = []
      if (s.lowCut > 0) list.push(['cut', s.lowCut, 0])
      // Hum is the mains and its overtones, each a very thin line.
      if (s.hum > 0) for (let h = 1; h <= 12; h++) list.push(['notch', s.hum * h, 0, 20 + h * 6])
      if (s.bass) list.push(['low', 200, s.bass])
      if (s.mid) list.push(['peak', 1200, s.mid])
      if (s.treble) list.push(['high', 5000, s.treble])
      for (let i = 0; i < 4; i++) {
        const [hz, db, q, bell] = s.bands.slice(i * 4, i * 4 + 4)
        if (db) list.push([bell || i === 1 || i === 2 ? 'peak' : i ? 'high' : 'low', hz, db, q])
      }
      // Two stages, so a dull tape or radio sound is really dull.
      if (s.highCut < 20000) list.push(['top', s.highCut, 0], ['top', s.highCut, 0])
      this.bands = list.map(([type, hz, db, width], i) => {
        const w = (2 * Math.PI * Math.min(hz, this.rate * 0.45)) / this.rate,
          c = Math.cos(w),
          A = Math.pow(10, db / 40),
          q = width ?? (type === 'peak' ? 0.8 : Math.SQRT1_2),
          al = Math.sin(w) / (2 * q),
          r = 2 * Math.sqrt(A) * al
        let n
        if (type === 'cut') n = [(1 + c) / 2, -(1 + c), (1 + c) / 2, 1 + al, -2 * c, 1 - al]
        else if (type === 'top') n = [(1 - c) / 2, 1 - c, (1 - c) / 2, 1 + al, -2 * c, 1 - al]
        else if (type === 'notch') n = [1, -2 * c, 1, 1 + al, -2 * c, 1 - al]
        else if (type === 'peak') n = [1 + al * A, -2 * c, 1 - al * A, 1 + al / A, -2 * c, 1 - al / A]
        else {
          const k = type === 'low' ? 1 : -1
          n = [
            A * (A + 1 - k * (A - 1) * c + r),
            k * 2 * A * (A - 1 - k * (A + 1) * c),
            A * (A + 1 - k * (A - 1) * c - r),
            A + 1 + k * (A - 1) * c + r,
            k * -2 * (A - 1 + k * (A + 1) * c),
            A + 1 + k * (A - 1) * c - r,
          ]
        }
        return {
          b0: n[0] / n[3], b1: n[1] / n[3], b2: n[2] / n[3], a1: n[4] / n[3], a2: n[5] / n[3],
          z: this.bands[i] ? this.bands[i].z : [0, 0, 0, 0],
        }
      })
    }
    if (!this.s) {
      this.gl = s.gain * Math.min(1, 1 - s.pan)
      this.gr = s.gain * Math.min(1, 1 + s.pan)
    }
    this.s = s
  }
  /** In place, ramping gain and pan across the block to avoid clicks. */
  process(L: Float32Array, R: Float32Array, from: number, to: number) {
    const s = this.s
    if (!s || to <= from) return
    if (s.clean && this.make) (this.cleaner ??= new this.make(this.rate)).process(L, R, from, to, s.clean)
    else this.cleaner = null
    for (const f of this.bands)
      for (let ch = 0; ch < 2; ch++) {
        const d = ch ? R : L
        let z1 = f.z[ch * 2],
          z2 = f.z[ch * 2 + 1]
        for (let i = from; i < to; i++) {
          const x = d[i],
            y = f.b0 * x + z1
          z1 = f.b1 * x - f.a1 * y + z2 + 1e-20
          z2 = f.b2 * x - f.a2 * y
          d[i] = y
        }
        f.z[ch * 2] = z1
        f.z[ch * 2 + 1] = z2
      }
    if (s.steady > 0) {
      const e = this.even,
        step = Math.round(this.rate / 100),
        k = Math.exp((-2 * Math.PI * 110) / this.rate)
      for (let i = from; i < to; i++) {
        // Rumble does not count as loud.
        e.ly = L[i] - e.lx + k * e.ly + 1e-20
        e.ry = R[i] - e.rx + k * e.ry + 1e-20
        e.lx = L[i]
        e.rx = R[i]
        e.sum += e.ly * e.ly + e.ry * e.ry
        if (++e.n >= step) {
          const p = e.sum / e.n / 2
          e.sum = e.n = 0
          e.quick += (p - e.quick) * (p > e.quick ? 0.5 : 0.2)
          // What is always there is the room. It may be loud, but it is nothing to follow.
          e.still = p < 1e-9 ? e.still : e.still ? Math.min(e.still * 1.004, p) : p
          // Pauses keep the gain they came with: nobody wants the room to swell up. A voice that goes on
          // much more quietly is let in after a moment.
          e.mark *= 0.985
          if (e.quick > Math.max(3e-6, e.mark * 0.02, e.seen ? e.still * 5 : 0)) {
            e.mark = Math.max(e.mark, e.level)
            if (e.gap > 12) {
              // After a pause a new sentence begins, and maybe another person speaks.
              e.seen = Math.min(e.seen, 3)
              e.most = 0
              e.short = e.quick
            }
            e.gap = 0
            e.short += (e.quick - e.short) * (e.quick > e.short ? 0.12 : 0.06)
            e.most = Math.max(e.most * 0.97, e.short)
            e.seen++
            e.level += (e.short - e.level) * Math.max(e.short > e.level * 2.5 ? 0.05 : e.short < e.level * 0.25 ? 0.035 : 0.014, 1 / e.seen)
            // A first word starts quietly. Until there is enough to go by, its loudest moment counts.
            const at = e.seen < 40 ? Math.max(e.level, e.most) : e.level
            const want = Math.max(-18, Math.min(18, -20 - 10 * Math.log10(at))) * s.steady
            e.db += (want - e.db) * (e.seen < 6 ? 0.3 : e.seen < 40 ? 0.12 : want < e.db ? 0.09 : 0.04)
          } else e.gap++
          e.goal = Math.pow(10, e.db / 20)
        }
        e.g += (e.goal - e.g) * 0.002
        L[i] *= e.g
        R[i] *= e.g
      }
    }
    if (s.warm > 0) {
      // Soft clipping with matched loudness for quiet parts.
      const push = 1 + s.warm * 5,
        back = 1 / Math.pow(push, 0.72)
      for (let i = from; i < to; i++) {
        L[i] = Math.tanh(L[i] * push) * back
        R[i] = Math.tanh(R[i] * push) * back
      }
    }
    if (s.compress > 0 || s.gate > 0) {
      const limit = Math.pow(10, (-8 - s.compress * 26) / 20),
        slope = 1 - 1 / (1 + s.compress * 7),
        makeup = Math.pow(10, (s.compress * 11) / 20),
        floor = s.gate > 0 ? Math.pow(10, (-62 + s.gate * 44) / 20) : 0
      const fast = 1 - Math.exp(-1 / (this.rate * 0.004)),
        slow = 1 - Math.exp(-1 / (this.rate * 0.12))
      for (let i = from; i < to; i++) {
        const peak = Math.max(Math.abs(L[i]), Math.abs(R[i]))
        this.level += (peak - this.level) * (peak > this.level ? fast : slow)
        const want = floor && this.level < floor ? 0 : 1
        this.open += (want - this.open) * (want ? fast : slow * 2)
        let g = this.open
        if (s.compress > 0) g *= makeup * (this.level > limit ? Math.pow(limit / this.level, slope) : 1)
        L[i] *= g
        R[i] *= g
      }
    }
    if (s.deess > 0) {
      // Only the sharp part above 5.5 kHz is turned down, and only while it is loud.
      const split = 1 - Math.exp((-2 * Math.PI * 5500) / this.rate),
        limit = Math.pow(10, (-22 - s.deess * 26) / 20),
        fast = 1 - Math.exp(-1 / (this.rate * 0.001)),
        slow = 1 - Math.exp(-1 / (this.rate * 0.05)),
        h = this.hiss
      for (let i = from; i < to; i++) {
        h[0] += (L[i] - h[0]) * split
        h[1] += (R[i] - h[1]) * split
        const a = L[i] - h[0],
          b = R[i] - h[1],
          peak = Math.max(Math.abs(a), Math.abs(b))
        h[2] += (peak - h[2]) * (peak > h[2] ? fast : slow) + 1e-20
        const g = h[2] > limit ? Math.pow(limit / h[2], 0.8) : 1
        L[i] = h[0] + a * g
        R[i] = h[1] + b * g
      }
    }
    if (s.comp[0] < 0) {
      const [limit, ratio, attack, release, makeup, knee] = s.comp,
        slope = 1 - 1 / ratio,
        fast = 1 - Math.exp(-1 / ((this.rate * attack) / 1000)),
        slow = 1 - Math.exp(-1 / ((this.rate * release) / 1000))
      for (let i = from; i < to; i++) {
        const over = 20 * Math.log10(Math.max(Math.abs(L[i]), Math.abs(R[i]), 1e-6)) - limit
        const want = over <= -knee / 2 ? 0 : over >= knee / 2 ? over * slope : (slope * (over + knee / 2) ** 2) / (2 * knee)
        this.held += (want - this.held) * (want > this.held ? fast : slow)
        if (this.held > this.cut) this.cut = this.held
        const g = Math.pow(10, (makeup - this.held) / 20)
        L[i] *= g
        R[i] *= g
      }
    } else this.held = 0
    if (s.wobble > 0 || this.tape.length) {
      // A slowly drifting delay bends the pitch like a worn tape.
      const n = Math.round(this.rate * 0.06)
      if (!this.tape.length) this.tape = [new Float32Array(n), new Float32Array(n)]
      for (let i = from; i < to; i++) {
        this.phase += 1 / this.rate
        const t = this.phase * 2 * Math.PI
        const late = this.rate * (0.012 + s.wobble * (0.0045 * Math.sin(t * 0.55) + 0.0015 * Math.sin(t * 1.37 + 1) + 0.00012 * Math.sin(t * 6.3)))
        const pos = this.tapeAt - late + n,
          a = Math.floor(pos),
          f = pos - a
        for (let ch = 0; ch < 2; ch++) {
          const d = ch ? R : L,
            b = this.tape[ch]
          b[this.tapeAt] = d[i]
          d[i] = b[a % n] * (1 - f) + b[(a + 1) % n] * f
        }
        this.tapeAt = (this.tapeAt + 1) % n
      }
    }
    if (s.echo > 0 || this.delay.length) {
      const n = Math.round(this.rate * 0.28)
      if (!this.delay.length) this.delay = [new Float32Array(n), new Float32Array(n)]
      const feed = 0.2 + s.echo * 0.4
      for (let i = from; i < to; i++) {
        const a = this.delay[0][this.at],
          b = this.delay[1][this.at]
        this.delay[0][this.at] = L[i] + b * feed
        this.delay[1][this.at] = R[i] + a * feed
        L[i] += a * s.echo * 0.7
        R[i] += b * s.echo * 0.7
        this.at = (this.at + 1) % n
      }
    }
    if (s.reverb > 0 || this.room.length) {
      if (!this.room.length) {
        const line = (n: number) => ({ b: new Float32Array(Math.round((n * this.rate) / 44100)), i: 0, l: 0 })
        this.room = [0, 23].map((off) => ({ combs: [1116, 1188, 1277, 1356, 1491, 1617].map((n) => line(n + off)), passes: [556, 441, 225].map((n) => line(n + off)) }))
      }
      const keep = 0.76 + s.reverb * 0.17,
        wet = s.reverb * 0.13,
        dry = 1 - s.reverb * 0.3
      for (let i = from; i < to; i++) {
        const x = (L[i] + R[i]) * 0.5
        for (let ch = 0; ch < 2; ch++) {
          const room = this.room[ch]
          let y = 0
          for (const c of room.combs) {
            const v = c.b[c.i]
            y += v
            c.l = v * 0.72 + c.l * 0.28 + 1e-20
            c.b[c.i] = x + c.l * keep
            if (++c.i >= c.b.length) c.i = 0
          }
          for (const p of room.passes) {
            const v = p.b[p.i]
            p.b[p.i] = y + v * 0.5
            y = v - y
            if (++p.i >= p.b.length) p.i = 0
          }
          const d = ch ? R : L
          d[i] = d[i] * dry + y * wet
        }
      }
    }
    if (s.crackle > 0) {
      const q = this.dust
      for (let i = from; i < to; i++) {
        q.seed = (Math.imul(q.seed, 1664525) + 1013904223) | 0
        const r = q.seed / 2147483648
        q.hiss += (r - q.hiss) * 0.25
        // About nine soft ticks a second, each a few samples long.
        if (((q.seed >>> 4) & 0xfffffff) / 0xfffffff < 9 / this.rate) q.pop = (r > 0 ? 1 : -1) * (0.2 + Math.abs(r) * 0.8)
        q.tone += (q.pop - q.tone) * 0.45
        q.pop *= 0.8
        const x = s.crackle * (q.hiss * 0.016 + q.tone * 0.24)
        L[i] += x
        R[i] += x * 0.85
      }
    }
    if (s.stereo !== 1)
      for (let i = from; i < to; i++) {
        const m = (L[i] + R[i]) / 2,
          d = ((L[i] - R[i]) / 2) * s.stereo
        L[i] = m + d
        R[i] = m - d
      }
    const tl = s.gain * Math.min(1, 1 - s.pan),
      tr = s.gain * Math.min(1, 1 + s.pan)
    const dl = (tl - this.gl) / (to - from),
      dr = (tr - this.gr) / (to - from)
    for (let i = from; i < to; i++) {
      this.gl += dl
      this.gr += dr
      L[i] *= this.gl
      R[i] *= this.gr
    }
    this.gl = tl
    this.gr = tr
  }
}
/** Keeps peaks 1.3 dB under full scale, so uploads do not clip, and leaves quiet mixes alone. It hears everything 2 ms ahead
 * and turns down before a peak comes: a jump in level would be a click. */
export class Limiter {
  /** Samples it hears ahead, and the place in the lines below. */
  n: number
  at: number
  k: number
  /** Gain after the release, the sum of its last `n` values and how many samples ago the lowest wish was. */
  g: number
  sum: number
  low: number
  age: number
  wish: Float64Array
  past: Float64Array
  L: Float32Array
  R: Float32Array
  constructor(rate: number) {
    this.n = Math.round(rate * 0.002)
    this.at = this.age = 0
    this.k = 1 - Math.exp(-1 / (rate * 0.09))
    this.g = this.low = 1
    this.sum = this.n
    this.wish = new Float64Array(this.n).fill(1)
    this.past = new Float64Array(this.n).fill(1)
    this.L = new Float32Array(this.n)
    this.R = new Float32Array(this.n)
  }
  process(L: Float32Array, R: Float32Array) {
    const n = this.n
    for (let i = 0; i < L.length; i++) {
      const peak = Math.max(Math.abs(L[i]), Math.abs(R[i])),
        want = peak > 0.86 ? 0.86 / peak : 1,
        at = this.at
      this.wish[at] = want
      this.age++
      if (want <= this.low) {
        this.low = want
        this.age = 0
      } else if (this.age >= n) {
        this.low = 1
        for (let j = 0; j < n; j++) {
          // From the newest back, so the newest of equal wishes counts.
          const v = this.wish[(at - j + n) % n]
          if (v < this.low) {
            this.low = v
            this.age = j
          }
        }
        if (this.low === 1) this.age = 0
      }
      this.g = this.low < this.g ? this.low : this.g + (this.low - this.g) * this.k
      this.sum += this.g - this.past[at]
      this.past[at] = this.g
      // The average over what was heard ahead has come all the way down when the peak leaves the line.
      const gain = Math.min(1, this.sum / n),
        l = this.L[at],
        r = this.R[at]
      this.L[at] = L[i]
      this.R[at] = R[i]
      L[i] = l * gain
      R[i] = r * gain
      if (++this.at === n) {
        this.at = 0
        // Rounding would add up over hours.
        this.sum = 0
        for (let j = 0; j < n; j++) this.sum += this.past[j]
      }
    }
  }
}
export const worklet = () => `const Cleaner=${Cleaner.toString()};const Strip=${Strip.toString()};const Limiter=${Limiter.toString()};
registerProcessor('mc-strip',class extends AudioWorkletProcessor{
constructor(o){super();this.d=new Strip(sampleRate,Cleaner);this.live=true;this.told=!!(o.processorOptions||{}).meter;this.idle=0;this.n=0;this.l=0;this.r=0;this.port.onmessage=e=>{if(e.data)this.d.configure(e.data);else this.live=false}}
process(i,o){const a=i[0],b=o[0];if(!this.d.s)return this.live;
if(a.length){this.idle=0;b[0].set(a[0]);b[1].set(a[1]||a[0])}else if((this.idle+=b[0].length)>sampleRate*6)return this.live;
this.d.process(b[0],b[1],0,b[0].length);
if(this.told){for(let k=0;k<b[0].length;k++){const x=Math.abs(b[0][k]),y=Math.abs(b[1][k]);if(x>this.l)this.l=x;if(y>this.r)this.r=y}
if((this.n+=b[0].length)>sampleRate/24){this.port.postMessage([this.l,this.r,this.d.cut]);this.n=this.l=this.r=this.d.cut=0}}return this.live}});
registerProcessor('mc-master',class extends AudioWorkletProcessor{
constructor(){super();this.d=new Limiter(sampleRate);this.on=false;this.at=0;this.port.onmessage=e=>{this.on=e.data;this.at=0};this.box=[new Float32Array(4800),new Float32Array(4800)]}
process(i,o){const a=i[0],b=o[0];if(a.length){b[0].set(a[0]);b[1].set(a[1]||a[0]);this.d.process(b[0],b[1]);
if(this.on)for(let k=0;k<b[0].length;k++){this.box[0][this.at]=b[0][k];this.box[1][this.at]=b[1][k];if(++this.at===4800){this.port.postMessage(this.box);this.at=0}}}return true}});`

export interface Sound {
  audio: InputAudioTrack
  /** Timeline range in ms, source start in ms. */
  start: number
  end: number
  from: number
  to: number
  speed: number
  keepPitch: boolean
  gain: number
  fade: number
  look?: Look | null
  /** Mixer channel it plays through, such as `A1`. */
  channel?: string
}
const BANDS = [1, 2, 3, 4]
/** Every setting of a strip except volume and fades. */
function toneAt(look: Look | null | undefined, t: number): Omit<StripSettings, 'gain'> {
  return {
    pan: value(look, 'pan', t) / 100,
    lowCut: value(look, 'lowCut', t),
    bass: value(look, 'bass', t),
    mid: value(look, 'mid', t),
    treble: value(look, 'treble', t),
    compress: value(look, 'compress', t) / 100,
    gate: value(look, 'gate', t) / 100,
    echo: value(look, 'echo', t) / 100,
    highCut: value(look, 'highCut', t),
    reverb: value(look, 'reverb', t) / 100,
    warm: value(look, 'warm', t) / 100,
    wobble: value(look, 'wobble', t) / 100,
    crackle: value(look, 'crackle', t) / 100,
    bands: BANDS.flatMap((i) => [value(look, `e${i}f`, t), value(look, `e${i}g`, t), value(look, `e${i}q`, t), text(look, `e${i}t`) ? 1 : 0]),
    comp: ['cT', 'cR', 'cA', 'cS', 'cG', 'cK'].map((n) => value(look, n, t)),
    deess: value(look, 'deess', t) / 100,
    stereo: value(look, 'stereo', t) / 100,
    hum: value(look, 'hum', t),
    steady: value(look, 'steady', t) / 100,
    clean: cleans(look) ? { noise: value(look, 'denoise', t) / 100, room: value(look, 'dereverb', t) / 100, clicks: value(look, 'declick', t) / 100, print: text(look, 'noise') } : null,
  }
}
/** The cleaner hears ahead. It stays in place for the whole item, so that keyframes from zero do not shift the sound. */
const cleans = (look: Look | null | undefined) => ['denoise', 'dereverb', 'declick'].some((n) => animated(look, n) || value(look, n, 0) > 0)
const lateOf = (look: Look | null | undefined) => (cleans(look) ? LATE : 0)
export function settingsAt(s: Pick<Sound, 'start' | 'end' | 'from' | 'to' | 'speed' | 'gain' | 'fade' | 'look'>, ms: number): StripSettings {
  const t = sourceAt(s, ms - s.start),
    look = s.look
  const volume = look?.k?.volume?.length ? value(look, 'volume', t) / 100 : (s.gain * value(look, 'volume', t)) / 100
  const a = value(look, 'fadeIn', 0) || s.fade,
    b = value(look, 'fadeOut', 0) || s.fade
  const fade = Math.max(0, Math.min(1, a ? (ms - s.start) / a : 1, b ? (s.end - ms) / b : 1))
  return {
    gain: volume * fade,
    ...toneAt(look, t),
  }
}
/** A track, a bus (`B1`) or the whole mix (`M`). Its keyframes run on timeline time. */
export interface Channel {
  name?: string
  /** Bus it plays into. Straight into the mix when absent. */
  to?: string
  look?: Look
}
export type Mixer = Record<string, Channel>
export const MASTER = 'M'
export const isBus = (id: string) => id[0] === 'B'
export const channelAt = (c: Channel | undefined, ms: number): StripSettings => ({ gain: value(c?.look, 'volume', ms) / 100, ...toneAt(c?.look, ms) })
/** Where a channel plays into. A bus that is gone counts as the whole mix. */
export const outOf = (mixer: Mixer | undefined, id: string) => {
  const to = mixer?.[id]?.to
  return to && !isBus(id) && mixer?.[to] ? to : MASTER
}
/** Milliseconds into the source for a number of output samples. */
type Path = (samples: number) => number
/** Samples to each side that make up one sample at another rate, and the steps between two of them that are kept. */
const SIDE = 32,
  PHASES = 512
const filters = new Map<number, { side: number; rows: Float32Array[] }>()
/** Weights for reading between samples without adding false high tones. Played faster than `step` 1, what gets too high is taken out. */
function weights(step: number) {
  const slow = Math.min(16, step <= 1 ? 1 : Math.ceil(step * 8) / 8)
  let f = filters.get(slow)
  if (!f) {
    const side = Math.ceil(SIDE * slow),
      edge = 0.93 / slow
    const bessel = (x: number) => {
      let sum = 1
      for (let k = 1, term = 1; k < 30; k++) sum += term *= (x / (2 * k)) ** 2
      return sum
    }
    f = { side, rows: Array.from({ length: PHASES + 1 }, (_, p) => {
      const row = new Float32Array(side * 2)
      let sum = 0
      for (let i = 0; i < row.length; i++) {
        const d = i - side + 1 - p / PHASES,
          x = Math.PI * d * edge
        sum += row[i] = (Math.abs(x) < 1e-9 ? 1 : Math.sin(x) / x) * bessel(9 * Math.sqrt(Math.max(0, 1 - (d / side) ** 2)))
      }
      return row.map((v) => v / sum)
    }) }
    if (filters.size > 6) filters.clear()
    filters.set(slow, f)
  }
  return f
}
/**
 * When a source begins, in seconds: with its first picture, as everywhere else. AAC has a run-up before that, which is
 * not to be heard, and in some recordings the sound starts later than the picture.
 */
export async function originOf(track: InputAudioTrack) {
  const picture = await track.input.getPrimaryVideoTrack()
  return picture ? picture.getFirstTimestamp() : Math.max(0, await track.getFirstTimestamp())
}
/** Sequential stereo samples at 48 kHz from a source position, at a varispeed step. */
export class Reader {
  private stream?: ReturnType<AudioBufferSink['buffers']>
  private origin = 0
  private count = 0
  /** What was decoded and is still needed. The first sample is number `first` of the source. */
  private held: [Float32Array, Float32Array] = [new Float32Array(0), new Float32Array(0)]
  private first = 0
  private size = 0
  private mono = false
  private rate = 0
  private over = false
  constructor(private track: InputAudioTrack, private fromMs: number, private toMs: number, private step = 1, private path?: Path) {}
  /** Decode until source sample `end`, and let go of everything before `keep`. */
  private async pull(end: number, keep: number, signal?: AbortSignal) {
    while (!this.over && (!this.rate || this.first + this.size < end)) {
      signal?.throwIfAborted()
      const part = (await this.stream!.next()).value
      if (!part) {
        this.over = true
        break
      }
      const { buffer, timestamp } = part
      this.rate ||= buffer.sampleRate
      let sides = [0, Math.min(1, buffer.numberOfChannels - 1)].map((ch) => buffer.getChannelData(ch))
      if (buffer.sampleRate !== this.rate) {
        const k = buffer.sampleRate / this.rate
        sides = sides.map((d) => Float32Array.from({ length: Math.round(d.length / k) }, (_, i) => d[Math.min(d.length - 1, Math.round(i * k))]))
      }
      let at = Math.round((timestamp - this.origin) * this.rate)
      const last = this.first + this.size
      if (!this.size) this.first = at
      // Times are rounded in many files. The packets still follow each other without a gap.
      else if (Math.abs(at - last) <= Math.max(2, this.rate * 0.0015)) at = last
      const skip = this.size ? Math.max(0, last - at) : 0
      if (skip >= sides[0].length) continue
      const drop = Math.max(0, Math.min(this.size, keep - this.first)),
        begin = at + skip - this.first - drop,
        total = begin + sides[0].length - skip
      this.mono = sides[0] === sides[1] && (this.mono || !this.size)
      this.held = this.held.map((old, ch) => {
        let next = old
        if (drop || total > old.length) {
          next = total > old.length ? new Float32Array(total + 16384) : old
          next.set(old.subarray(drop, this.size))
          next.fill(0, this.size - drop)
        }
        next.set(skip ? sides[ch].subarray(skip) : sides[ch], begin)
        return next
      }) as [Float32Array, Float32Array]
      this.first += drop
      this.size = total
    }
  }
  async read(L: Float32Array, R: Float32Array, signal?: AbortSignal) {
    if (!this.stream) {
      this.origin = await originOf(this.track)
      this.stream = new AudioBufferSink(this.track).buffers(this.origin + this.fromMs / 1000, this.origin + this.toMs / 1000 + 0.002)
      await this.pull(0, 0, signal)
    }
    const n = L.length,
      every = 64
    L.fill(0)
    R.fill(0)
    if (!n || !this.rate) return
    // Where every 64th sample lies in the source. Along a ramp the step between samples changes all the time.
    const start = (this.fromMs / 1000) * this.rate,
      k = (this.step * this.rate) / rate,
      same = !this.path && Math.abs(k - 1) < 1e-9
    const spot = (j: number) => (this.path ? (this.path(this.count + j) / 1000) * this.rate + start : same ? Math.round(start) + this.count + j : start + (this.count + j) * k)
    const marks = Float64Array.from({ length: Math.ceil(n / every) + 1 }, (_, i) => spot(i * every))
    let fast = 0
    for (let i = 1; i < marks.length; i++) fast = Math.max(fast, Math.abs(marks[i] - marks[i - 1]) / every)
    const { side, rows } = weights(fast)
    let low = Infinity, high = -Infinity
    for (const m of marks) (low = Math.min(low, m)), (high = Math.max(high, m))
    await this.pull(Math.ceil(high) + side + 1, Math.floor(low) - side - 1, signal)
    this.count += n
    const [a, b] = this.held,
      { size, mono, first } = this,
      mixed = new Float32Array(side * 2)
    for (let j = 0; j < n; j++) {
      const m = Math.floor(j / every),
        x = marks[m] + ((marks[m + 1] - marks[m]) * (j - m * every)) / every - first
      if (x < -0.5 || x >= size - 0.5) continue
      if (same) {
        L[j] = a[x]
        R[j] = b[x]
        continue
      }
      const i = Math.floor(x),
        p = (x - i) * PHASES,
        q = Math.min(PHASES - 1, Math.floor(p)),
        rest = p - q,
        one = rows[q],
        two = rows[q + 1],
        from = i - side + 1
      const stop = Math.min(side * 2, size - from)
      let l = 0,
        r = 0,
        row = one
      if (rest > 1e-6) {
        for (let t = 0; t < side * 2; t++) mixed[t] = one[t] + (two[t] - one[t]) * rest
        row = mixed
      }
      if (mono) for (let t = Math.max(0, -from); t < stop; t++) l += a[from + t] * row[t]
      else
        for (let t = Math.max(0, -from); t < stop; t++) {
          l += a[from + t] * row[t]
          r += b[from + t] * row[t]
        }
      L[j] = l
      R[j] = mono ? l : r
    }
  }
  async close() {
    await this.stream?.return(undefined)
  }
}
/** WSOLA: change duration without changing pitch. */
export class Stretch {
  private L = new Float32Array(0)
  private R = new Float32Array(0)
  private base = 0
  private hop = 1024
  private index = 0
  private last = 0
  private tail: Float32Array[] = []
  private ready: [Float32Array, Float32Array] = [new Float32Array(1024), new Float32Array(1024)]
  private used = 1024
  private window = Float32Array.from({ length: 1024 }, (_, i) => 0.5 - 0.5 * Math.cos((Math.PI * (i + 0.5)) / 1024))
  constructor(private source: Reader, private speed: number, private path?: Path) {}
  private async ensure(end: number, keep: number, signal?: AbortSignal) {
    if (end <= this.base + this.L.length) return
    const drop = Math.max(0, Math.min(this.L.length, keep - this.base))
    const more = Math.max(8192, end - this.base - this.L.length)
    const a = new Float32Array(more),
      b = new Float32Array(more)
    await this.source.read(a, b, signal)
    for (const [name, add] of [['L', a], ['R', b]] as const) {
      const next = new Float32Array(this[name].length - drop + more)
      next.set(this[name].subarray(drop))
      next.set(add, this[name].length - drop)
      this[name] = next
    }
    this.base += drop
  }
  private async block(signal?: AbortSignal) {
    const H = this.hop,
      reach = 640
    const ideal = Math.round(this.path ? this.path(this.index * H) * 48 : this.index * H * this.speed),
      natural = this.last + H
    const lowest = Math.max(0, Math.min(ideal - reach, natural))
    await this.ensure(Math.max(ideal + reach, natural) + H * 2 + 8, lowest, signal)
    let best = Math.max(this.base, ideal)
    if (this.index) {
      const score = (pos: number, skip: number) => {
        let dot = 0,
          power = 1e-9
        const p = pos - this.base,
          q = natural - this.base
        for (let i = 0; i < H; i += skip) {
          const x = this.L[p + i] + this.R[p + i],
            y = this.L[q + i] + this.R[q + i]
          dot += x * y
          power += x * x
        }
        return dot / Math.sqrt(power)
      }
      const scan = (from: number, to: number, step: number, skip: number) => {
        let top = -Infinity
        for (let pos = Math.max(this.base, from); pos <= to; pos += step) {
          const s = score(pos, skip)
          if (s > top) {
            top = s
            best = pos
          }
        }
      }
      scan(ideal - reach, ideal + reach, 8, 8)
      scan(best - 7, best + 7, 1, 4)
    }
    const out: [Float32Array, Float32Array] = [new Float32Array(H), new Float32Array(H)]
    const p = best - this.base
    for (let ch = 0; ch < 2; ch++) {
      const src = ch ? this.R : this.L
      const tail = this.tail[ch]
      for (let i = 0; i < H; i++) out[ch][i] = tail ? src[p + i] * this.window[i] + tail[i] : src[p + i]
      const next = new Float32Array(H)
      for (let i = 0; i < H; i++) next[i] = src[p + H + i] * (1 - this.window[i])
      this.tail[ch] = next
    }
    this.last = best
    this.index++
    this.ready = out
    this.used = 0
  }
  async read(L: Float32Array, R: Float32Array, signal?: AbortSignal) {
    for (let at = 0; at < L.length; ) {
      if (this.used >= this.hop) await this.block(signal)
      const n = Math.min(L.length - at, this.hop - this.used)
      L.set(this.ready[0].subarray(this.used, this.used + n), at)
      R.set(this.ready[1].subarray(this.used, this.used + n), at)
      this.used += n
      at += n
    }
  }
  close() {
    return this.source.close()
  }
}
/** Mix every audible source into quarter-second stereo blocks. */
export async function* mix(sounds: Sound[], begin: number, end: number, signal: AbortSignal, mixer?: Mixer) {
  const step = rate / 4
  const active = new Map<Sound, { reader: Reader | Stretch; strip: Strip }>()
  const limiter = new Limiter(rate)
  // Channels without settings of their own cost nothing: their sounds go straight to the next one.
  const desk = new Map(Object.entries(mixer ?? {}).filter(([, c]) => c.look).map(([id]) => [id, { strip: new Strip(rate, Cleaner), L: new Float32Array(step), R: new Float32Array(step) }]))
  const into = (id: string): string => (id === MASTER || desk.has(id) ? id : into(outOf(mixer, id)))
  const order = [...desk.keys()].sort((a, b) => Number(isBus(a)) - Number(isBus(b))).filter((id) => id !== MASTER)
  if (desk.has(MASTER)) order.push(MASTER)
  // A channel that hears ahead gets its sounds that much earlier, so that everything still ends up on time.
  // The limiter at the end hears ahead as well.
  const lead = (id: string): number => (desk.has(id) ? lateOf(mixer![id].look) : 0) + (id === MASTER ? limiter.n : lead(into(outOf(mixer, id))))
  const leads = new Map(sounds.map((s) => [s, lead(into(s.channel ?? MASTER))]))
  const on = (s: Sound) => Math.round(s.start * 48) - leads.get(s)!,
    off = (s: Sound) => Math.round(s.end * 48) - leads.get(s)!
  const waiting = sounds.slice().sort((a, b) => on(a) - on(b))
  const L = new Float32Array(step),
    R = new Float32Array(step)
  const first = Math.round(begin * 48),
    last = Math.round(end * 48)
  try {
    for (let base = first - Math.max(0, ...leads.values()), length = 0; base < last; base += length) {
      signal.throwIfAborted()
      const early = base < first
      length = Math.min(step, (early ? first : last) - base)
      const block = new AudioBuffer({ numberOfChannels: 2, sampleRate: rate, length })
      const outL = block.getChannelData(0),
        outR = block.getChannelData(1)
      while (waiting.length && on(waiting[0]) < base + length) {
        const s = waiting.shift()!
        if (off(s) <= base) continue
        const skip = Math.max(0, (base + leads.get(s)!) / 48 - s.start),
          from = sourceAt(s, skip),
          to = sourceAt(s, s.end - s.start)
        const ramp = warpOf(s),
          path: Path | undefined = ramp && ((samples) => ramp.source(skip + samples / 48) - from)
        const stretch = s.keepPitch && (!!ramp || Math.abs(s.speed - 1) > 1e-6)
        const reader = new Reader(s.audio, from, to, stretch ? 1 : s.speed, stretch ? undefined : path)
        const state = { reader: stretch ? new Stretch(reader, s.speed, path) : reader, strip: new Strip(rate, Cleaner) },
          late = lateOf(s.look)
        active.set(s, state)
        if (late) {
          const a = new Float32Array(late),
            b = new Float32Array(late)
          await state.reader.read(a, b, signal)
          state.strip.configure(settingsAt(s, s.start + skip))
          state.strip.process(a, b, 0, late)
        }
      }
      for (const [s, state] of active) {
        const lo = Math.max(0, on(s) - base),
          hi = Math.min(length, off(s) - base)
        const a = L.subarray(0, Math.max(0, hi - lo)),
          b = R.subarray(0, Math.max(0, hi - lo))
        if (hi > lo) {
          await state.reader.read(a, b, signal)
          // Automation is evaluated every 5 ms.
          for (let i = 0; i < a.length; i += 240) {
            const stop = Math.min(a.length, i + 240)
            state.strip.configure(settingsAt(s, (base + leads.get(s)! + lo + i) / 48))
            state.strip.process(a, b, i, stop)
          }
          const next = desk.get(into(s.channel ?? MASTER)),
            toL = next?.L ?? outL,
            toR = next?.R ?? outR
          for (let i = 0; i < a.length; i++) {
            toL[lo + i] += a[i]
            toR[lo + i] += b[i]
          }
        }
        if (off(s) <= base + length) {
          await state.reader.close()
          active.delete(s)
        }
      }
      for (const id of order) {
        const c = desk.get(id)!,
          ahead = lead(id) - lateOf(mixer![id].look),
          next = id === MASTER ? undefined : desk.get(into(outOf(mixer, id))),
          toL = next?.L ?? outL,
          toR = next?.R ?? outR
        for (let i = 0; i < length; i += 240) {
          c.strip.configure(channelAt(mixer![id], (base + ahead + i) / 48))
          c.strip.process(c.L, c.R, i, Math.min(length, i + 240))
        }
        for (let i = 0; i < length; i++) {
          toL[i] += c.L[i]
          toR[i] += c.R[i]
        }
        c.L.fill(0)
        c.R.fill(0)
      }
      limiter.process(outL, outR)
      if (early) continue
      yield block
    }
  } finally {
    for (const { reader } of active.values()) await reader.close()
  }
}
