// Microphones, the sound of screens and files, a strip for each of them, and the taps that a recording is made from.
import { Tape, type Channel } from './model'

/** How many channels can have a track of their own. */
export const SLOTS = 8
const RATE = 48000
const WORKLET = `
registerProcessor('rec-gate', class extends AudioWorkletProcessor {
  static get parameterDescriptors() { return [{ name: 'limit', defaultValue: 0, minValue: -100, maxValue: 0, automationRate: 'k-rate' }] }
  constructor() { super(); this.level = 0; this.gain = 1; this.hold = 0; this.open = true }
  process([input], [output], { limit }) {
    const db = limit[0], on = db < 0, up = Math.pow(10, db / 20), down = up / 2
    for (let i = 0; i < output[0].length; i++) {
      let peak = 0
      for (const c of input) peak = Math.max(peak, Math.abs(c[i]))
      this.level = peak > this.level ? peak : this.level * 0.9995
      if (this.level > up) { this.open = true; this.hold = 6000 } else if (this.level < down && --this.hold < 0) this.open = false
      const to = !on || this.open ? 1 : 0
      this.gain += (to - this.gain) * (to ? 0.02 : 0.0004)
      for (let c = 0; c < output.length; c++) output[c][i] = (input[c] ?? input[0] ?? [])[i] * this.gain || 0
    }
    return true
  }
})
registerProcessor('rec-pipe', class extends AudioWorkletProcessor {
  // Plays samples that come in bursts. It waits for a little store first and drops what makes it late.
  constructor() { super(); this.list = []; this.at = 0; this.held = 0; this.on = false
    this.port.onmessage = (e) => { this.list.push(e.data); this.held += e.data.length / 2; while (this.held > 9600 && this.list.length > 1) { this.held -= this.list.shift().length / 2 - this.at; this.at = 0 } } }
  process(_, [output]) {
    if (!this.on && this.held >= 1920) this.on = true
    for (let i = 0; this.on && i < output[0].length; i++) {
      const block = this.list[0]
      if (!block) { this.on = false; break }
      output[0][i] = block[this.at * 2]; output[1][i] = block[this.at * 2 + 1]
      this.held--
      if (++this.at * 2 >= block.length) { this.list.shift(); this.at = 0 }
    }
    return true
  }
})
registerProcessor('rec-tape', class extends AudioWorkletProcessor {
  constructor() {
    super(); this.size = 1024; this.fill = 0; this.data = []; this.near = new Float32Array(256); this.at = 0; this.gain = 1; this.goal = 1; this.slope = 0; this.wait = 0
  }
  process(inputs, outputs) {
    const n = 128
    for (let k = 0; k < inputs.length; k++) {
      const [l, r = l] = inputs[k]
      if (!l && k) { if (this.data[k]) this.data[k].fill(0, this.fill * 2, (this.fill + n) * 2); continue }
      const to = (this.data[k] ??= new Float32Array(this.size * 2))
      for (let i = 0; i < n; i++) {
        let a = l ? l[i] : 0, b = l ? r[i] : 0
        if (!k) {
          // The mix never goes over the top: it looks 128 samples ahead and turns down in time.
          const need = Math.min(1, 0.97 / Math.max(Math.abs(a), Math.abs(b), 1e-6))
          if (need < this.goal) { this.goal = need; this.slope = Math.max(this.slope, (this.gain - need) / n) }
          if (need <= this.goal + 1e-4) this.wait = n + 480
          if (this.gain > this.goal) this.gain = Math.max(this.goal, this.gain - this.slope)
          else if (--this.wait < 0) { this.goal = 1; this.slope = 0; this.gain += (1 - this.gain) * 0.0002 }
          const p = this.at * 2, x = this.near[p], y = this.near[p + 1]
          this.near[p] = a; this.near[p + 1] = b; this.at = (this.at + 1) % n
          a = x * this.gain; b = y * this.gain
        }
        to[(this.fill + i) * 2] = a; to[(this.fill + i) * 2 + 1] = b
      }
    }
    this.fill += n
    if (this.fill >= this.size) {
      this.port.postMessage({ frame: currentFrame + n - this.size, data: this.data }, this.data.filter(Boolean).map((d) => d.buffer))
      this.data = []; this.fill = 0
    }
    return true
  }
})`

interface Strip {
  slot: number
  input: GainNode
  low: BiquadFilterNode
  gate: AudioWorkletNode
  even: DynamicsCompressorNode
  level: GainNode
  late: DelayNode
  listen: GainNode
  meter: AnalyserNode
  source?: AudioNode
}
const wall = () => performance.timeOrigin + performance.now()
export class Desk {
  readonly strips = new Map<string, Strip>()
  /** The mix first, then one for each slot. */
  readonly tapes: Tape[] = Array.from({ length: SLOTS + 1 }, () => new Tape(2, RATE * 8))
  private mix: GainNode
  private meter: AnalyserNode
  private tape: AudioWorkletNode
  private offsets: { at: number; ms: number }[] = []
  private origin?: { frame: number; pos: number; ms: number }
  private frame = 0
  /** Called after new sound arrived. */
  heard = () => {}
  private wave = new Float32Array(1024)
  private constructor(readonly ctx: AudioContext) {
    this.mix = new GainNode(ctx, { channelCount: 2, channelCountMode: 'explicit' })
    this.meter = new AnalyserNode(ctx, { fftSize: 1024 })
    this.mix.connect(this.meter)
    this.tape = new AudioWorkletNode(ctx, 'rec-tape', { numberOfInputs: SLOTS + 1, numberOfOutputs: 1, outputChannelCount: [1], channelCount: 2, channelCountMode: 'explicit' })
    this.mix.connect(this.tape, 0, 0)
    // Silent, but it keeps the sound engine awake.
    this.tape.connect(ctx.destination)
    this.tape.port.onmessage = (e: MessageEvent<{ frame: number; data: (Float32Array | undefined)[] }>) => this.take(e.data.frame, e.data.data)
  }
  static async open() {
    const ctx = new AudioContext({ sampleRate: RATE, latencyHint: 'interactive' }), url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }))
    try {
      await ctx.audioWorklet.addModule(url).catch(() => ctx.audioWorklet.addModule('data:text/javascript;charset=utf-8,' + encodeURIComponent(WORKLET)))
    } finally {
      URL.revokeObjectURL(url)
    }
    void ctx.resume()
    return new Desk(ctx)
  }
  private take(frame: number, data: (Float32Array | undefined)[]) {
    const now = wall()
    this.frame = frame
    // Messages can be late but never early, so the smallest distance of the last seconds is the true one.
    this.offsets.push({ at: now, ms: now - (frame / RATE) * 1000 })
    while (this.offsets.length > 20 && this.offsets[0].at < now - 10000) this.offsets.shift()
    if (!this.origin) return
    const at = frame - this.origin.frame + this.origin.pos
    for (const [k, d] of data.entries()) if (d) this.tapes[k].add(at, d)
    this.heard()
  }
  private get offset() {
    return this.offsets.reduce((m, o) => Math.min(m, o.ms), Infinity)
  }
  /** From now on sound is kept, counted from this moment. */
  begin(origin: number) {
    const ms = Number.isFinite(this.offset) ? this.offset : wall() - this.ctx.currentTime * 1000
    this.origin = { frame: this.frame, pos: Math.round(((ms + (this.frame / RATE) * 1000 - origin) * RATE) / 1000), ms }
    for (let i = 0; i < this.tapes.length; i++) this.tapes[i] = new Tape(2, this.tapes[i].keep)
  }
  end() {
    this.origin = undefined
  }
  keep(seconds: number) {
    for (const t of this.tapes) t.keep = Math.round(seconds * RATE)
  }
  /** How far the clock of the computer has run away from the clock of the sound card, in ms. */
  get drift() {
    return this.origin && this.offsets.length > 200 ? this.offset - this.origin.ms : 0
  }
  add(c: Channel) {
    let s = this.strips.get(c.id)
    if (!s) {
      const ctx = this.ctx, used = new Set([...this.strips.values()].map((x) => x.slot)), slot = Array.from({ length: SLOTS }, (_, i) => i + 1).find((i) => !used.has(i)) ?? 0
      s = {
        slot, input: new GainNode(ctx), low: new BiquadFilterNode(ctx, { type: 'highpass', frequency: 10 }), gate: new AudioWorkletNode(ctx, 'rec-gate', { outputChannelCount: [2] }),
        even: new DynamicsCompressorNode(ctx, { ratio: 1, threshold: 0, knee: 12, attack: 0.005, release: 0.2 }), level: new GainNode(ctx), late: new DelayNode(ctx, { maxDelayTime: 2.5 }), listen: new GainNode(ctx, { gain: 0 }), meter: new AnalyserNode(ctx, { fftSize: 1024 }),
      }
      s.input.connect(s.low).connect(s.gate).connect(s.even).connect(s.level).connect(s.late)
      s.late.connect(s.meter)
      s.late.connect(this.mix)
      s.late.connect(s.listen).connect(ctx.destination)
      if (slot) s.late.connect(this.tape, 0, slot)
      this.strips.set(c.id, s)
    }
    this.set(c)
    return s
  }
  set(c: Channel) {
    const s = this.strips.get(c.id)
    if (!s) return
    const now = this.ctx.currentTime, to = (p: AudioParam, v: number) => p.setTargetAtTime(v, now, 0.012)
    to(s.level.gain, c.muted ? 0 : Math.pow(10, c.gain / 20))
    to(s.listen.gain, c.listen ? 1 : 0)
    to(s.low.frequency, c.low ? 80 : 10)
    s.late.delayTime.value = c.delay / 1000
    ;(s.gate.parameters.get('limit') as AudioParam).value = c.gate
    s.even.threshold.value = c.even ? -14 - c.even * 0.22 : 0
    s.even.ratio.value = c.even ? 1.5 + c.even * 0.055 : 1
  }
  /** A source for sound that arrives as samples. */
  pipe() {
    const node = new AudioWorkletNode(this.ctx, 'rec-pipe', { numberOfInputs: 0, outputChannelCount: [2] })
    return { node, put: (data: Float32Array<ArrayBuffer>) => node.port.postMessage(data, [data.buffer]) }
  }
  feed(c: Channel, from: MediaStream | HTMLMediaElement | AudioNode) {
    const s = this.add(c)
    s.source?.disconnect()
    s.source = from instanceof AudioNode ? from : from instanceof MediaStream ? new MediaStreamAudioSourceNode(this.ctx, { mediaStream: from }) : this.elements.get(from) ?? new MediaElementAudioSourceNode(this.ctx, { mediaElement: from })
    if (from instanceof HTMLMediaElement) this.elements.set(from, s.source as MediaElementAudioSourceNode)
    s.source.connect(s.input)
  }
  private elements = new WeakMap<HTMLMediaElement, MediaElementAudioSourceNode>()
  drop(id: string) {
    const s = this.strips.get(id)
    if (!s) return
    s.source?.disconnect()
    for (const n of [s.input, s.low, s.gate, s.even, s.level, s.late, s.listen]) n.disconnect()
    this.strips.delete(id)
  }
  /** Loudest moment right now in dB, of one channel or of the mix. */
  peak(id?: string) {
    const m = id ? this.strips.get(id)?.meter : this.meter
    if (!m) return -90
    m.getFloatTimeDomainData(this.wave)
    let top = 0
    for (const v of this.wave) top = Math.max(top, Math.abs(v))
    return Math.max(-90, 20 * Math.log10(top + 1e-6))
  }
  close() {
    this.tape.port.onmessage = null
    void this.ctx.close()
  }
}
