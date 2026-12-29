// The heart of the recorder: takes the newest picture of every source, draws the scene at an even pace
// and encodes it. It lives in a worker where the browser allows that, because a page that is not in
// front gets no more pictures and only slow clocks. Elsewhere the same code runs in the page.
import { between, Painter, type Input, type Paint } from './gl'
import { Planar } from './planar'
import { codecString, smooth, view, type Box, type Codec, type Scene } from './model'

export interface Run {
  codec: Codec
  bits: number
  hardware: 'auto' | 'on' | 'off'
  keys: number
  /** For encoders that would hold back many pictures otherwise. */
  live: boolean
  /** A steady bitrate, as services for live video want it. */
  steady: boolean
  /** Moment of the first picture, as `performance.timeOrigin + performance.now()`. */
  origin: number
}
export type Order =
  | { t: 'canvas'; program: OffscreenCanvas | HTMLCanvasElement; preview: OffscreenCanvas | HTMLCanvasElement }
  | { t: 'size'; width: number; height: number; fps: number }
  | { t: 'scenes'; scenes: Scene[]; paints: Record<string, Paint>; preview: string }
  | { t: 'stream'; id: string; readable: ReadableStream<VideoFrame> }
  | { t: 'frame'; id: string; frame: VideoFrame }
  | { t: 'element'; id: string; video: HTMLVideoElement }
  | { t: 'still'; id: string; bitmap: ImageBitmap }
  | { t: 'drop'; id: string }
  | { t: 'go'; to: string; kind: string; ms: number }
  | { t: 'zoom'; x: number; y: number; scale: number; ms: number }
  | { t: 'visible'; on: boolean }
  | { t: 'run'; run: Run }
  | { t: 'halt' }
  | { t: 'key' }
  | { t: 'drift'; ms: number }
  | { t: 'grab'; n: number }
export type News =
  | { t: 'packet'; data: ArrayBuffer; key: boolean; at: number; long: number; meta?: EncodedVideoChunkMetadata }
  | { t: 'running'; codec: string; hardware: boolean }
  | { t: 'halted'; at: number }
  | { t: 'size'; id: string; w: number; h: number }
  | { t: 'stats'; fps: number; lost: number; queue: number; ms: number }
  | { t: 'grab'; n: number; bitmap: ImageBitmap }
  | { t: 'error'; text: string }
export type Tell = (news: News, transfer?: Transferable[]) => void
export type Later = (fn: () => void, ms: number) => void

const wall = () => performance.timeOrigin + performance.now()
type Show = (from: OffscreenCanvas | HTMLCanvasElement) => void
const FULL: Box = { x: 0, y: 0, w: 1, h: 1 }

export class Engine {
  private painter?: Painter
  private show?: Show
  private showPreview?: Show
  private scenes = new Map<string, Scene>()
  private paints: Record<string, Paint> = {}
  private active = ''
  private preview = ''
  private change?: { to: string; kind: string; from: number; ms: number }
  private zoom = { from: FULL, to: FULL, at: 0, ms: 0 }
  private newest = new Map<string, VideoFrame>()
  private readers = new Map<string, ReadableStreamDefaultReader<VideoFrame>>()
  private elements = new Map<string, HTMLVideoElement>()
  private width = 1920
  private height = 1080
  private fps = 60
  private visible = true
  private dirty = true
  private dirtyPreview = true
  private began = wall()
  private last = -1
  private drift = 0
  private run?: Run
  private encoder?: VideoEncoder
  private held?: VideoFrame
  private planar?: Planar
  private keyAt = -Infinity
  private wantKey = false
  private stats = { sent: 0, lost: 0, ms: 0, drawn: 0, at: wall() }
  private closed = false
  /** Starting and stopping take a moment, so one waits for the other. */
  private next: Promise<unknown> = Promise.resolve()
  constructor(private tell: Tell, private later: Later, private surface: (w: number, h: number) => OffscreenCanvas | HTMLCanvasElement) {
    this.later(() => this.tick(), 0)
  }
  order(o: Order) {
    switch (o.t) {
      case 'canvas':
        this.show = shower(o.program)
        this.showPreview = shower(o.preview)
        break
      case 'size':
        this.width = o.width
        this.height = o.height
        this.fps = o.fps
        this.last = -1
        if (this.painter) this.painter.resize(o.width, o.height)
        else this.painter = new Painter(this.surface(o.width, o.height))
        if (!this.run) this.began = wall()
        break
      case 'scenes':
        this.scenes = new Map(o.scenes.map((s) => [s.id, s]))
        this.paints = o.paints
        this.preview = o.preview
        if (!this.scenes.has(this.active)) this.active = o.scenes[0]?.id ?? ''
        if (this.change && !this.scenes.has(this.change.to)) this.change = undefined
        break
      case 'stream':
        void this.follow(o.id, o.readable)
        break
      case 'frame':
        this.newest.get(o.id)?.close()
        this.newest.set(o.id, o.frame)
        return
      case 'element':
        this.elements.set(o.id, o.video)
        break
      case 'still':
        this.told(o.id, o.bitmap)
        o.bitmap.close()
        break
      case 'drop':
        void this.readers.get(o.id)?.cancel().catch(() => {})
        this.readers.delete(o.id)
        this.elements.delete(o.id)
        this.newest.get(o.id)?.close()
        this.newest.delete(o.id)
        this.painter?.drop(o.id)
        break
      case 'go':
        // A new wish during a transition starts from where the last one was heading.
        if (this.change) this.active = this.change.to
        this.change = undefined
        if (o.to === this.active || !this.scenes.has(o.to)) break
        if (o.kind === 'cut' || !(o.ms > 0)) this.active = o.to
        else this.change = { to: o.to, kind: o.kind, from: wall(), ms: o.ms }
        break
      case 'zoom':
        this.zoom = { from: this.look(), to: view(o.x, o.y, o.scale), at: wall(), ms: o.ms }
        break
      case 'visible':
        this.visible = o.on
        break
      case 'run':
        this.next = this.next.then(() => this.start(o.run)).catch((e) => this.tell({ t: 'error', text: String(e?.message ?? e) }))
        break
      case 'halt':
        this.next = this.next.then(() => this.halt())
        break
      case 'key':
        this.wantKey = true
        break
      case 'drift':
        this.drift = o.ms
        break
      case 'grab':
        if (this.painter) {
          this.draw()
          void createImageBitmap(this.painter.canvas).then((bitmap) => this.tell({ t: 'grab', n: o.n, bitmap }, [bitmap]))
        }
        break
    }
    this.dirty = this.dirtyPreview = true
  }
  close() {
    this.closed = true
    for (const id of [...this.readers.keys()]) this.order({ t: 'drop', id })
    if (this.encoder?.state !== 'closed') this.encoder?.close()
    this.held?.close()
    this.painter?.close()
  }
  /** Which part of the picture the zoom shows now. */
  private look(): Box {
    const { from, to, at, ms } = this.zoom, t = ms > 0 ? smooth((wall() - at) / ms) : 1, m = (a: number, b: number) => a + (b - a) * t
    return t >= 1 ? to : { x: m(from.x, to.x), y: m(from.y, to.y), w: m(from.w, to.w), h: m(from.h, to.h) }
  }
  private told(id: string, input: Input) {
    if (this.painter?.update(id, input)) {
      const s = this.painter.size(id)!
      this.tell({ t: 'size', id, ...s })
    }
    this.dirty = this.dirtyPreview = true
  }
  private async follow(id: string, readable: ReadableStream<VideoFrame>) {
    void this.readers.get(id)?.cancel().catch(() => {})
    const reader = readable.getReader()
    this.readers.set(id, reader)
    try {
      for (;;) {
        const { value, done } = await reader.read()
        if (done || this.readers.get(id) !== reader) return void value?.close()
        this.newest.get(id)?.close()
        this.newest.set(id, value)
      }
    } catch {
      // The source ended. The page hears about that from its track.
    }
  }
  private async start(run: Run) {
    await this.halt(false)
    const { width, height, fps } = this,
      base: VideoEncoderConfig = {
        codec: codecString(run.codec, width, height, fps, run.bits), width, height, framerate: fps, bitrate: run.bits, bitrateMode: run.steady ? 'constant' : 'variable', latencyMode: 'quality',
        ...(run.codec === 'h264' ? { avc: { format: 'avc' } } : run.codec === 'hevc' ? { hevc: { format: 'hevc' } } : {}),
      }
    const ways: HardwareAcceleration[] = run.hardware === 'on' ? ['prefer-hardware'] : run.hardware === 'off' ? ['prefer-software'] : ['prefer-hardware', 'no-preference', 'prefer-software']
    let config: VideoEncoderConfig | undefined
    for (const hardwareAcceleration of ways)
      for (const extra of run.steady ? [{ latencyMode: run.live ? ('realtime' as const) : ('quality' as const) }, { bitrateMode: 'variable' as const }] : run.live ? [{ latencyMode: 'realtime' as const }, {}] : [{}, { latencyMode: 'realtime' as const }]) {
        const c = { ...base, ...extra, hardwareAcceleration }
        if (!config && (await VideoEncoder.isConfigSupported(c).then((s) => s.supported, () => false))) config = c
      }
    if (!config) throw Error('This device cannot encode this format at this size. Choose H.264, a smaller size or fewer pictures a second.')
    const encoder = new VideoEncoder({
      output: (chunk, meta) => {
        const data = new ArrayBuffer(chunk.byteLength)
        chunk.copyTo(data)
        this.tell({ t: 'packet', data, key: chunk.type === 'key', at: chunk.timestamp, long: chunk.duration ?? 1e6 / fps, ...(meta?.decoderConfig ? { meta: { decoderConfig: { ...meta.decoderConfig } } } : {}) }, [data])
      },
      error: (e) => this.tell({ t: 'error', text: 'The video encoder stopped: ' + e.message }),
    })
    encoder.configure(config)
    this.encoder = encoder
    const gl = this.painter!.gl
    if (run.live && Planar.fits(gl, width, height)) {
      try {
        this.planar = new Planar(gl, width, height, (frame, keyFrame) => encoder.encode(frame, { keyFrame }))
      } catch {
        // The browser copies the pictures itself, only slower.
      }
    }
    this.run = run
    this.began = run.origin
    this.last = -1
    this.drift = 0
    this.keyAt = -Infinity
    this.dirty = true
    this.stats = { sent: 0, lost: 0, ms: 0, drawn: 0, at: wall() }
    this.tell({ t: 'running', codec: config.codec, hardware: config.hardwareAcceleration === 'prefer-hardware' })
  }
  private async halt(tell = true) {
    const encoder = this.encoder
    if (encoder?.state === 'configured') this.planar?.collect(true)
    this.planar?.close()
    this.planar = undefined
    this.run = this.encoder = undefined
    this.held?.close()
    this.held = undefined
    if (encoder && encoder.state === 'configured') {
      await encoder.flush().catch(() => {})
      if ((encoder.state as string) !== 'closed') encoder.close()
    }
    if (tell) this.tell({ t: 'halted', at: Math.round(((this.last + 1) * 1e6) / this.fps) })
  }
  private draw() {
    const p = this.painter!
    for (const [id, frame] of this.newest) {
      this.told(id, frame)
      frame.close()
    }
    this.newest.clear()
    for (const [id, video] of this.elements) if (video.readyState >= 2) this.told(id, video)
    let scene = this.scenes.get(this.active), change: Parameters<Painter['draw']>[3]
    if (this.change) {
      const t = (wall() - this.change.from) / this.change.ms, to = this.scenes.get(this.change.to)!
      if (t >= 1 || !scene) {
        this.active = this.change.to
        this.change = undefined
        scene = to
      } else if (this.change.kind === 'move') scene = between(scene, to, smooth(t))
      else change = { to, kind: this.change.kind, t: smooth(t) }
    }
    if (scene) p.draw(scene, this.paints, this.look(), change, this.planar?.input)
    return !!scene
  }
  private tick() {
    if (this.closed) return
    const now = wall(), run = this.run, step = 1000 / this.fps, n = Math.floor((now - this.began - (run ? this.drift : 0) + 0.7) / step)
    if (n > this.last && this.painter && (run ? n >= 0 : this.visible)) {
      const moving = !!this.change || wall() - this.zoom.at < this.zoom.ms, fresh = this.dirty || moving || this.newest.size > 0 || this.elements.size > 0
      const begun = performance.now()
      let drawn = false
      if (fresh) {
        this.dirty = false
        drawn = this.draw()
      }
      if (run && this.encoder?.state === 'configured') {
        if (this.last >= 0) this.stats.lost += n - this.last - 1
        const timestamp = Math.round((n * 1e6) / this.fps), duration = Math.round(1e6 / this.fps)
        if (!this.planar && (drawn || !this.held)) {
          this.held?.close()
          this.held = new VideoFrame(this.painter.canvas, { timestamp, duration })
        }
        if (this.encoder.encodeQueueSize > Math.max(8, this.fps / 3)) {
          this.stats.lost++
          // The next picture that is taken has to be a new one.
          if (drawn && this.planar) this.dirty = true
        } else {
          const keyFrame = this.wantKey || timestamp - this.keyAt >= run.keys * 1e6 - 1
          if (keyFrame) ((this.keyAt = timestamp), (this.wantKey = false))
          if (this.planar) this.planar.take(timestamp, duration, keyFrame, drawn)
          else {
            const frame = new VideoFrame(this.held!, { timestamp, duration })
            this.encoder.encode(frame, { keyFrame })
            frame.close()
          }
          this.stats.sent++
        }
      }
      if (drawn && this.visible) this.show?.(this.painter.canvas)
      if (this.visible && this.preview && (this.dirtyPreview || fresh) && n % Math.max(1, Math.round(this.fps / 30)) === 0) {
        const next = this.scenes.get(this.preview)
        this.dirtyPreview = false
        if (next) {
          this.painter.draw(next, this.paints, FULL)
          this.showPreview?.(this.painter.canvas)
        }
      }
      this.stats.ms += performance.now() - begun
      this.stats.drawn++
      this.last = n
    }
    if (this.encoder?.state === 'configured') this.planar?.collect()
    if (now - this.stats.at >= 1000) {
      const s = this.stats, k = (now - s.at) / 1000
      if (run || this.visible) this.tell({ t: 'stats', fps: (run ? s.sent : s.drawn) / k, lost: s.lost, queue: this.encoder?.encodeQueueSize ?? 0, ms: s.drawn ? s.ms / s.drawn : 0 })
      this.stats = { sent: 0, lost: s.lost, ms: 0, drawn: 0, at: now }
    }
    const wait = run || this.visible ? this.began + (run ? this.drift : 0) + (Math.max(n, this.last) + 1) * step - wall() : 250
    this.later(() => this.tick(), Math.max(0, Math.min(250, wait)))
  }
}
/** Puts the drawn picture on the screen without a copy, where the browser can do that. */
function shower(canvas: OffscreenCanvas | HTMLCanvasElement): Show {
  const bitmaps = canvas.getContext('bitmaprenderer') as ImageBitmapRenderingContext | null
  if (bitmaps)
    return (from) => {
      if ('transferToImageBitmap' in from) {
        const b = from.transferToImageBitmap()
        if (canvas.width !== b.width || canvas.height !== b.height) ((canvas.width = b.width), (canvas.height = b.height))
        bitmaps.transferFromImageBitmap(b)
      } else void createImageBitmap(from).then((b) => bitmaps.transferFromImageBitmap(b))
    }
  const flat = canvas.getContext('2d') as CanvasRenderingContext2D
  return (from) => {
    if (canvas.width !== from.width || canvas.height !== from.height) ((canvas.width = from.width), (canvas.height = from.height))
    flat.drawImage(from, 0, 0)
  }
}
