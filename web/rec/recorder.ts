// Everything the recorder does, without its window: sources, scenes, sound, recording, replay.
import { el } from '../controls'
import type { Paint } from './gl'
import { host, speed, steady, type Host } from './host'
import { fitting } from './trial'
import type { News } from './engine'
import { bitrate, channel, CODECS, corner, fileName, id, item, KINDS, readSetup, setup, SETTINGS, words, works, type Channel, type Item, type Kind, type Scene, type Setup, type Source } from './model'
import { shelf, type Take } from './shelf'
import { Desk, SLOTS } from './sound'
import { MIME, Reel, wrap, type Packet } from './take'
import { COMPUTER, computerSound, Feed, tools } from './tools'

const wall = () => performance.timeOrigin + performance.now()
export type State = 'idle' | 'countdown' | 'recording' | 'paused' | 'saving'
export interface Live {
  state: 'off' | 'asking' | 'on' | 'ended'
  why?: string
  stream?: MediaStream
  video?: HTMLVideoElement
  /** The surface as the browser names it. */
  label?: string
}
interface Stroke {
  color: string
  width: number
  points: [number, number][]
  shape: 'pen' | 'arrow' | 'box'
}
/** Short messages. The window of the recorder shows them itself. */
export const voice = { say: (_text: string) => {} }
const say = (text: string) => voice.say(text)
const STORE = 'monocut-recorder'
const denied = (e: unknown, what: string) => {
  const name = (e as DOMException)?.name
  return Error(name === 'NotAllowedError' ? `${what} was not allowed. Choose it again and allow it.` : name === 'NotFoundError' ? `${what} was not found.` : name === 'NotReadableError' ? `${what} is used by another program.` : `${what} does not work here. ${(e as Error)?.message ?? ''}`)
}
/** Whether this browser can look at the screen. Browsers on phones cannot. */
export const canScreen = () => !!navigator.mediaDevices?.getDisplayMedia
export const canCamera = () => !!navigator.mediaDevices?.getUserMedia

export class Recorder {
  setup: Setup
  live = new Map<string, Live>()
  sizes = new Map<string, { w: number; h: number }>()
  state: State = 'idle'
  /** The scene that studio mode prepares. */
  next = ''
  desk?: Desk
  marks: number[] = []
  stats = { fps: 0, lost: 0, queue: 0, ms: 0, codec: '', hardware: false }
  zoomed = false
  strokes = new Map<string, Stroke[]>()
  private host: Host
  private reel?: Reel
  private spare?: { reel?: Reel }
  private running = false
  private part = 0
  private base = ''
  private started = 0
  private ring: Packet[] = []
  private ringMeta?: EncodedVideoChunkMetadata
  private halted?: () => void
  private grabs = new Map<number, (b: ImageBitmap) => void>()
  private clock = steady()
  private closed = false
  private shownText = new Map<string, string>()
  private awake?: { release(): Promise<void> }
  private readonly hidden = () => {
    this.host.order({ t: 'visible', on: !document.hidden || this.floating })
    if (!document.hidden && this.state === 'recording') void this.wake()
  }
  /** The small window shows the picture too, so it goes on being drawn. */
  floating = false
  constructor(program: HTMLCanvasElement, preview: HTMLCanvasElement, private changed: (what: 'all' | 'state' | 'takes') => void) {
    let saved: unknown
    try {
      saved = JSON.parse(localStorage.getItem(STORE) ?? 'null')
    } catch {
      saved = undefined
    }
    this.setup = saved ? readSetup(saved) : setup()
    this.host = host(program, preview, (n) => this.heard(n))
    this.size()
    this.sync()
    if (!saved) this.tuned = this.tune()
    document.addEventListener('visibilitychange', this.hidden)
    for (const s of this.setup.sources) if (['picture', 'video', 'text', 'color', 'hide', 'pen'].includes(s.kind)) void this.open(s).catch(() => {})
    const beat = () => {
      if (this.closed) return
      this.beat()
      this.clock.later(beat, 250)
    }
    this.clock.later(beat, 250)
  }
  /** Done when the settings suit this device. */
  tuned: Promise<void> = Promise.resolve()
  /** The first time, size and speed follow what this device manages. */
  private async tune() {
    const s = this.setup.settings, fit = fitting(await speed().catch(() => 0))
    if (this.closed || this.busy || s !== this.setup.settings || (['width', 'height', 'fps'] as const).some((k) => s[k] !== SETTINGS[k])) return
    if (fit.fps === s.fps && fit.width === s.width) return
    Object.assign(s, fit)
    this.size()
    this.sync()
    say(`${fit.height}p with ${fit.fps} pictures a second suits this device. You can change it in the settings.`)
  }
  get scene() {
    return this.setup.scenes.find((s) => s.id === this.setup.scene) ?? this.setup.scenes[0]
  }
  /** The scene that is worked on: the prepared one in studio mode. */
  get editing(): Scene {
    return (this.setup.settings.studio && this.setup.scenes.find((s) => s.id === this.next)) || this.scene
  }
  get busy() {
    return !!this.airBits || this.state === 'recording' || this.state === 'paused' || this.state === 'saving' || this.state === 'countdown'
  }
  get ms() {
    return (this.reel?.ms ?? 0) + this.before
  }
  private before = 0
  get bytes() {
    return this.reel?.pieces.size ?? 0
  }
  /** Keeps the setup and shows it. */
  sync(told = true) {
    const { settings } = this.setup
    if (settings.studio && !this.setup.scenes.some((s) => s.id === this.next)) this.next = this.setup.scene
    const paints: Record<string, Paint> = {}
    for (const s of this.setup.sources) {
      if (s.kind === 'hide') paints[s.id] = { hide: true }
      if (s.kind === 'color') paints[s.id] = { colors: [String(s.opts.a ?? '#1d2b53'), String(s.opts.b ?? s.opts.a ?? '#1d2b53'), Number(s.opts.turn ?? 180)] }
    }
    // The live scene comes first, because the engine starts with the first one.
    this.host.order({ t: 'scenes', scenes: [this.scene, ...this.setup.scenes.filter((s) => s !== this.scene)], paints, preview: settings.studio ? this.next : '' })
    try {
      localStorage.setItem(STORE, JSON.stringify(this.setup))
    } catch {
      // A private window forgets the setup, and that is all.
    }
    if (told) this.changed('all')
  }
  size() {
    const { width, height, fps } = this.setup.settings
    this.host.order({ t: 'size', width, height, fps })
    for (const s of this.setup.sources) if (s.kind === 'text' || s.kind === 'pen') (this.shownText.delete(s.id), this.paintOwn(s))
    if (this.running && !this.busy) void this.restart()
  }
  /** Changes of size and format begin a new stretch for instant replay. */
  restart() {
    return (this.turn = this.turn.then(async () => {
      if (this.busy) return
      if (this.running) await this.halt()
      if (this.setup.settings.replay || this.airBits) await this.begin().catch((e) => say((e as Error).message))
    }))
  }
  private turn: Promise<unknown> = Promise.resolve()

  // Scenes
  go(to: string, kind = this.setup.settings.transition) {
    if (!this.setup.scenes.some((s) => s.id === to)) return
    if (this.setup.settings.studio && to !== this.next) {
      this.next = to
      return this.sync()
    }
    if (to === this.setup.scene) return
    const from = this.setup.scene
    this.setup.scene = to
    this.next = from
    this.host.order({ t: 'go', to, kind, ms: this.setup.settings.transitionMs })
    this.sync()
  }
  addScene(copy?: Scene) {
    const made: Scene = copy ? { ...structuredClone(copy), id: id(), name: copy.name + ' copy', items: copy.items.map((i) => ({ ...structuredClone(i), id: id() })) } : { id: id(), name: `Scene ${this.setup.scenes.length + 1}`, color: '#000000', items: [] }
    this.setup.scenes.push(made)
    this.sync(false)
    this.go(made.id, 'cut')
    return made
  }
  removeScene(sceneId: string) {
    if (this.setup.scenes.length < 2) return
    const at = this.setup.scenes.findIndex((s) => s.id === sceneId), other = this.setup.scenes[at + 1] ?? this.setup.scenes[at - 1]
    if (this.setup.scene === sceneId) {
      this.setup.scene = other.id
      this.host.order({ t: 'go', to: other.id, kind: 'cut', ms: 0 })
    }
    this.setup.scenes.splice(at, 1)
    this.tidy()
  }
  /** Sources that no scene shows any more are closed. */
  tidy() {
    const used = new Set(this.setup.scenes.flatMap((s) => s.items.map((i) => i.source)))
    for (const s of this.setup.sources.filter((x) => !used.has(x.id))) this.closeSource(s.id, true)
    this.sync()
  }
  move(i: Item, by: number) {
    const list = this.editing.items, at = list.indexOf(i), to = Math.max(0, Math.min(list.length - 1, at + by))
    if (at < 0 || at === to) return
    list.splice(at, 1)
    list.splice(to, 0, i)
    this.sync()
  }
  removeItem(i: Item) {
    const list = this.editing.items
    if (list.includes(i)) list.splice(list.indexOf(i), 1)
    this.tidy()
  }

  // Sources
  source(sourceId: string) {
    return this.setup.sources.find((s) => s.id === sourceId)
  }
  async add(kind: Kind, opts: Source['opts'] = {}, file?: File, box?: Partial<Item>): Promise<Item | undefined> {
    const count = this.setup.sources.filter((s) => s.kind === kind).length, s: Source = { id: id(), kind, name: file?.name ?? KINDS[kind].name.split(',')[0] + (count ? ' ' + (count + 1) : ''), opts }
    if (file) await shelf.keep('src:' + s.id, file).catch(() => {})
    this.setup.sources.push(s)
    const list = this.editing.items, { width: W, height: H } = this.setup.settings, first = !list.some((i) => ['screen', 'camera', 'video'].includes(this.source(i.source)?.kind ?? ''))
    const made = item(s.id, {
      ...(kind === 'camera' && !first ? { ...corner('bottom right', W > H ? 0.24 : 0.4, 1, W, H), fit: 'fill' as const, look: { round: 100, border: 6, shadow: 24 } } : {}),
      ...(kind === 'hide' ? { x: 0.35, y: 0.42, w: 0.3, h: 0.16, fit: 'stretch' as const } : {}),
      ...(kind === 'color' ? { fit: 'stretch' as const } : {}),
      ...(kind === 'picture' ? { x: 0.3, y: 0.3, w: 0.4, h: 0.4 } : {}),
      ...box,
    })
    try {
      await this.open(s, file)
    } catch (e) {
      this.closeSource(s.id, true)
      this.sync()
      throw e
    }
    if (kind === 'text' && !box) {
      const t = this.sizes.get(s.id)
      if (t) Object.assign(made, { w: t.w / W, h: t.h / H, x: (1 - t.w / W) / 2, y: 0.86 - t.h / H })
    }
    if (kind === 'color') list.unshift(made)
    else {
      // Drawings and hidden areas stay on top of what comes later.
      const top = list.findIndex((i) => ['pen', 'hide'].includes(this.source(i.source)?.kind ?? ''))
      list.splice(top < 0 || kind === 'pen' || kind === 'hide' ? list.length : top, 0, made)
    }
    this.sync()
    return made
  }
  reuse(sourceId: string) {
    const like = this.setup.scenes.flatMap((s) => s.items).find((i) => i.source === sourceId), made = like ? { ...structuredClone(like), id: id() } : item(sourceId)
    this.editing.items.push(made)
    this.sync()
    return made
  }
  /** Starts a source, or asks for it again. */
  async open(s: Source, file?: File) {
    const live: Live = { state: 'asking' }
    this.closeSource(s.id, false)
    this.live.set(s.id, live)
    this.changed('all')
    try {
      if (s.kind === 'screen') await this.openScreen(s, live)
      else if (s.kind === 'camera') await this.openCamera(s, live)
      else if (s.kind === 'picture' || s.kind === 'video') {
        const blob = file ?? (await shelf.kept('src:' + s.id))
        if (!blob) throw Error('This file is not here any more. Choose it again.')
        if (s.kind === 'picture') {
          const bitmap = await createImageBitmap(blob).catch(() => {
            throw Error('This picture cannot be read.')
          })
          this.host.order({ t: 'still', id: s.id, bitmap }, [bitmap])
        } else await this.openVideo(s, live, blob)
      } else this.paintOwn(s)
      live.state = 'on'
    } catch (e) {
      live.state = 'off'
      live.why = (e as Error).message
      this.changed('all')
      throw e
    }
    this.changed('all')
    if (this.setup.settings.replay && !this.running) void this.restart()
  }
  private async openScreen(s: Source, live: Live) {
    if (!canScreen()) throw Error('This browser cannot record the screen. On a computer, use Chrome, Edge, Firefox or Safari.')
    const { fps, cursor } = this.setup.settings
    const stream = await navigator.mediaDevices
      .getDisplayMedia({
        video: { frameRate: { ideal: fps, max: Math.max(fps, 30) }, cursor: s.opts.cursor ?? cursor } as MediaTrackConstraints,
        audio: s.opts.silent ? false : { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
        // Newer browsers offer the sound of the whole computer and let you change the window while recording.
        ...({ systemAudio: 'include', windowAudio: 'system', surfaceSwitching: 'include', selfBrowserSurface: 'include', monitorTypeSurfaces: 'include' } as object),
      })
      .catch((e) => {
        throw denied(e, 'The screen')
      })
    live.label = stream.getVideoTracks()[0]?.label
    await this.watch(s, live, stream)
    this.sourceSound(s, stream)
    // Browsers on Linux bring a screen without its sound.
    if (!stream.getAudioTracks().length && !s.opts.silent && (await tools()).sound) await this.addComputer().catch((e) => say((e as Error).message))
  }
  private async openCamera(s: Source, live: Live) {
    const size = Number(s.opts.size ?? 1080), device = String(s.opts.device ?? '')
    const stream = await navigator.mediaDevices
      ?.getUserMedia({ video: { ...(device ? { deviceId: { exact: device } } : { facingMode: String(s.opts.facing ?? 'user') }), width: { ideal: Math.round((size * 16) / 9) }, height: { ideal: size }, frameRate: { ideal: this.setup.settings.fps } } })
      .catch((e) => {
        throw denied(e, 'The camera')
      })
    if (!stream) throw Error('This browser cannot use a camera here.')
    const t = stream.getVideoTracks()[0]
    s.opts.device = t?.getSettings().deviceId ?? device
    live.label = t?.label
    await this.watch(s, live, stream)
  }
  private async openVideo(s: Source, live: Live, blob: Blob) {
    const video = el('video')
    video.src = URL.createObjectURL(blob)
    video.loop = s.opts.once !== true
    video.playsInline = true
    live.video = video
    await new Promise<void>((ok, no) => {
      video.oncanplay = () => ok()
      video.onerror = () => no(Error('This browser cannot play this file.'))
    })
    const c = this.sourceChannel(s)
    if (c) (await this.sounds())?.feed(c, video)
    await video.play().catch(() => {
      video.muted = true
      return video.play()
    })
    if (!video.videoWidth) return
    const capture = (video as HTMLVideoElement & { captureStream?(): MediaStream }).captureStream?.()
    this.host.watch(s.id, capture ?? new MediaStream(), video)
  }
  private async watch(s: Source, live: Live, stream: MediaStream) {
    const video = el('video'), track = stream.getVideoTracks()[0]
    live.stream = stream
    live.video = video
    video.muted = video.playsInline = true
    if (this.host.plays) {
      video.srcObject = stream
      await video.play().catch(() => {})
    }
    track.onended = () => {
      live.state = 'ended'
      live.why = 'It was stopped.'
      this.changed('all')
      say(`“${s.name}” has ended. Open it again in the list of sources.`)
    }
    this.host.watch(s.id, stream, video)
  }
  private sourceChannel(s: Source) {
    let c = this.setup.channels.find((x) => x.id === s.id)
    if (!c) {
      c = channel(s.name, { id: s.id, mic: false, noise: false, low: false })
      this.setup.channels.push(c)
    }
    return c
  }
  private async sourceSound(s: Source, stream: MediaStream) {
    if (!stream.getAudioTracks().length) return
    const c = this.sourceChannel(s)
    ;(await this.sounds())?.feed(c, new MediaStream(stream.getAudioTracks()))
    this.sync()
  }
  /** The sound engine starts with the first sound, because browsers want a click before it. */
  async sounds() {
    try {
      const fresh = !this.desk
      this.desk ??= await Desk.open()
      if (fresh) {
        this.desk.heard = () => (this.reel?.sound(), this.air?.reel.sound())
        this.keepSound()
        if (this.running) this.desk.begin(this.started)
      }
      return this.desk
    } catch {
      say('This browser cannot mix sound, so the recording will be silent.')
    }
  }
  private mics = new Map<string, MediaStream>()
  async addMic(device = '') {
    const c = channel(this.setup.channels.some((x) => x.mic) ? 'Microphone ' + (this.setup.channels.filter((x) => x.mic).length + 1) : 'Microphone', { device })
    if (this.setup.channels.length >= SLOTS) throw Error(`Up to ${SLOTS} sound channels are possible.`)
    this.setup.channels.push(c)
    try {
      await this.openMic(c)
    } catch (e) {
      this.removeChannel(c)
      throw e
    }
    this.sync()
    return c
  }
  private pipes = new Map<string, () => void>()
  /** What the loudspeakers play, through Local Tools. */
  private async openComputer(c: Channel) {
    this.pipes.get(c.id)?.()
    const desk = await this.sounds()
    if (!desk) return
    const pipe = desk.pipe(), stop = await computerSound(pipe.put, () => {
      this.pipes.delete(c.id)
      this.changed('all')
      say('The sound of the computer has stopped. Open it again in the mixer.')
    })
    this.pipes.set(c.id, () => (stop(), pipe.node.disconnect(), this.pipes.delete(c.id)))
    desk.feed(c, pipe.node)
    this.changed('all')
  }
  /** Adds the sound of the whole computer once, where Local Tools can bring it. */
  async addComputer() {
    if (this.setup.channels.some((c) => c.device === COMPUTER)) return
    if (this.setup.channels.length >= SLOTS) throw Error(`Up to ${SLOTS} sound channels are possible.`)
    const c = channel('Computer', { device: COMPUTER, noise: false, low: false })
    this.setup.channels.push(c)
    try {
      await this.openComputer(c)
    } catch (e) {
      this.removeChannel(c)
      throw e
    }
    this.sync()
  }
  async openMic(c: Channel) {
    if (c.device === COMPUTER) return this.openComputer(c)
    for (const t of this.mics.get(c.id)?.getTracks() ?? []) t.stop()
    const plain = !c.noise && !c.echo && !c.auto
    const stream = await navigator.mediaDevices
      ?.getUserMedia({ audio: { ...(c.device ? { deviceId: { exact: c.device } } : {}), noiseSuppression: c.noise, echoCancellation: c.echo, autoGainControl: c.auto, ...(plain ? { channelCount: { ideal: 2 } } : {}) } })
      .catch((e) => {
        throw denied(e, 'The microphone')
      })
    if (!stream) throw Error('This browser cannot use a microphone here.')
    const t = stream.getAudioTracks()[0]
    c.device = t.getSettings().deviceId ?? c.device
    this.mics.set(c.id, stream)
    t.onended = () => {
      this.mics.delete(c.id)
      this.changed('all')
      say(`“${c.name}” was unplugged.`)
    }
    ;(await this.sounds())?.feed(c, stream)
    this.changed('all')
  }
  micOn = (c: Channel) => (c.mic ? this.mics.has(c.id) || this.pipes.has(c.id) : !!this.desk?.strips.get(c.id)?.source && this.live.get(c.id)?.state === 'on')
  removeChannel(c: Channel) {
    for (const t of this.mics.get(c.id)?.getTracks() ?? []) t.stop()
    this.mics.delete(c.id)
    this.pipes.get(c.id)?.()
    this.desk?.drop(c.id)
    this.setup.channels = this.setup.channels.filter((x) => x !== c)
    this.sync()
  }
  private closeSource(sourceId: string, forget: boolean) {
    const live = this.live.get(sourceId)
    for (const t of live?.stream?.getTracks() ?? []) ((t.onended = null), t.stop())
    if (live?.video) {
      live.video.pause()
      if (live.video.src.startsWith('blob:')) URL.revokeObjectURL(live.video.src)
      live.video.srcObject = null
      live.video.removeAttribute('src')
    }
    this.live.delete(sourceId)
    this.host.order({ t: 'drop', id: sourceId })
    this.sizes.delete(sourceId)
    if (!forget) return
    this.setup.sources = this.setup.sources.filter((s) => s.id !== sourceId)
    this.strokes.delete(sourceId)
    this.shownText.delete(sourceId)
    void shelf.forget('src:' + sourceId)
    const c = this.setup.channels.find((x) => x.id === sourceId)
    if (c) this.removeChannel(c)
  }
  // Pictures that are drawn here: words and pen strokes.
  paintOwn(s: Source) {
    if (s.kind === 'text') this.paintText(s)
    if (s.kind === 'pen') this.paintPen(s)
  }
  private send(sourceId: string, canvas: OffscreenCanvas | HTMLCanvasElement) {
    this.sizes.set(sourceId, { w: canvas.width, h: canvas.height })
    void createImageBitmap(canvas).then((bitmap) => this.host.order({ t: 'still', id: sourceId, bitmap }, [bitmap]))
  }
  private paintText(s: Source) {
    const o = s.opts, text = words(String(o.text ?? 'Text'), new Date(), this.ms) || ' '
    if (this.shownText.get(s.id) === text) return
    this.shownText.set(s.id, text)
    const unit = this.setup.settings.height / 1080, size = Math.round(Number(o.size ?? 64) * unit), pad = Math.round(size * (o.backOn ? 0.4 : 0.2)), canvas = el('canvas'), ctx = canvas.getContext('2d')!
    const font = `${o.weight ?? 700} ${size}px ${o.font || '"Source Sans", system-ui, sans-serif'}`, lines = text.split('\n')
    ctx.font = font
    // Digits get one width, so a running clock does not tremble.
    const width = Math.max(...lines.map((l) => ctx.measureText(l.replace(/\d/g, '0')).width)), high = size * 1.22
    canvas.width = Math.min(8192, Math.ceil(width + pad * 2))
    canvas.height = Math.min(8192, Math.ceil(high * lines.length + pad * 2))
    ctx.font = font
    ctx.textBaseline = 'middle'
    ctx.lineJoin = 'round'
    if (o.backOn) {
      ctx.fillStyle = String(o.back ?? '#000000')
      ctx.globalAlpha = Number(o.backAlpha ?? 70) / 100
      ctx.beginPath()
      ctx.roundRect(0, 0, canvas.width, canvas.height, size * 0.3)
      ctx.fill()
      ctx.globalAlpha = 1
    }
    const align = String(o.align ?? 'left')
    for (const [n, l] of lines.entries()) {
      const w = ctx.measureText(l).width, x = pad + (align === 'center' ? (width - w) / 2 : align === 'right' ? width - w : 0), y = pad + high * (n + 0.5)
      if (Number(o.outline ?? 0)) {
        ctx.strokeStyle = String(o.outlineColor ?? '#000000')
        ctx.lineWidth = Number(o.outline) * unit * 2
        ctx.strokeText(l, x, y)
      }
      ctx.fillStyle = String(o.color ?? '#ffffff')
      ctx.fillText(l, x, y)
    }
    // Longer words make a wider box, not smaller letters.
    const old = this.sizes.get(s.id)
    if (old) for (const i of this.setup.scenes.flatMap((x) => x.items)) if (i.source === s.id) ((i.w *= canvas.width / old.w), (i.h *= canvas.height / old.h))
    this.send(s.id, canvas)
    if (old && (old.w !== canvas.width || old.h !== canvas.height)) this.sync(false)
  }
  /** Draws words again after their settings changed. */
  restyle(s: Source) {
    this.shownText.delete(s.id)
    this.paintOwn(s)
    this.sync(false)
  }
  private penCanvas?: HTMLCanvasElement
  paintPen(s: Source) {
    const { width, height } = this.setup.settings, canvas = (this.penCanvas ??= el('canvas')), ctx = canvas.getContext('2d')!
    canvas.width = width
    canvas.height = height
    ctx.lineCap = ctx.lineJoin = 'round'
    for (const k of this.strokes.get(s.id) ?? []) {
      const at = k.points.map(([x, y]) => [x * width, y * height]), [a] = at, b = at[at.length - 1], line = (k.width * height) / 1080
      if (!a) continue
      ctx.strokeStyle = ctx.fillStyle = k.color
      ctx.lineWidth = line
      ctx.beginPath()
      if (k.shape === 'box') ctx.rect(a[0], a[1], b[0] - a[0], b[1] - a[1])
      else if (k.shape === 'arrow') {
        const turn = Math.atan2(b[1] - a[1], b[0] - a[0]), head = line * 4
        ctx.moveTo(a[0], a[1])
        ctx.lineTo(b[0], b[1])
        for (const d of [2.6, -2.6]) (ctx.moveTo(b[0], b[1]), ctx.lineTo(b[0] + head * Math.cos(turn + d), b[1] + head * Math.sin(turn + d)))
      } else {
        ctx.moveTo(a[0], a[1])
        for (let i = 1; i < at.length - 1; i++) ctx.quadraticCurveTo(at[i][0], at[i][1], (at[i][0] + at[i + 1][0]) / 2, (at[i][1] + at[i + 1][1]) / 2)
        ctx.lineTo(b[0] + 0.01, b[1])
      }
      ctx.stroke()
    }
    this.send(s.id, canvas)
  }

  // Zoom
  zoom(x = 0.5, y = 0.5) {
    this.zoomed = !this.zoomed
    this.host.order({ t: 'zoom', x, y, scale: this.zoomed ? this.setup.settings.zoom : 1, ms: 650 })
    this.changed('state')
  }
  grab() {
    return new Promise<ImageBitmap>((ok) => {
      const n = this.grabs.size + 1 + Math.floor(Math.random() * 1e9)
      this.grabs.set(n, ok)
      this.host.order({ t: 'grab', n })
    })
  }

  // Recording
  private keepSound() {
    this.desk?.keep(this.setup.settings.replay + this.setup.settings.keys + 8)
  }
  private async begin() {
    if (this.running) return
    this.running = true
    await this.fitFormat()
    this.ring = []
    this.ringMeta = undefined
    this.keepSound()
    const s = this.setup.settings
    this.started = wall() + 40
    this.host.order({ t: 'run', run: { codec: s.codec, bits: this.airBits || bitrate(s), steady: !!this.airBits, hardware: s.hardware, keys: this.airBits ? Math.min(2, s.keys) : s.keys, live: this.host.plays, origin: this.started } })
    this.desk?.begin(this.started)
  }
  /** Another format when this device cannot encode the wished one at this size. */
  private async fitFormat() {
    const s = this.setup.settings, can = await works(s)
    if (!can) {
      this.running = false
      throw Error(typeof VideoEncoder === 'undefined' ? 'This browser cannot record video. Update it, or use Chrome, Edge, Firefox or Safari on a computer.' : 'This device cannot encode a video at this size. Choose a smaller size or fewer pictures a second.')
    }
    if (can.codec === s.codec && can.container === s.container) return
    say(`This device cannot encode ${CODECS[s.codec]} at this size, so it records ${CODECS[can.codec]}.`)
    Object.assign(s, can)
    this.sync(false)
  }
  private halt() {
    return new Promise<void>((ok) => {
      if (!this.running) return ok()
      this.halted = ok
      this.host.order({ t: 'halt' })
    }).then(() => {
      this.running = false
      this.desk?.end()
    })
  }
  private info(name: string): Take {
    const s = this.setup.settings
    return { id: crypto.randomUUID(), name, at: Date.now(), ext: s.container, mime: MIME[s.container], width: s.width, height: s.height, ms: 0, size: 0, marks: [], sounds: [], done: false, thumb: '' }
  }
  private reelFor(info: Take) {
    const s = this.setup.settings, used = this.setup.channels.filter((c) => this.desk?.strips.get(c.id)?.source), sounds = this.desk && used.length ? [{ name: 'Mix', tape: this.desk.tapes[0] }] : []
    // One channel alone would only be there twice.
    if (this.desk && s.tracks && used.length > 1) for (const c of used) if (this.desk.strips.get(c.id)!.slot) sounds.push({ name: c.name, tape: this.desk.tapes[this.desk.strips.get(c.id)!.slot] })
    info.sounds = sounds.map((x) => x.name)
    return Reel.open({ info, container: s.container, codec: s.codec, fps: s.fps, kbps: s.audioKbps, sounds }, this.ringMeta)
  }
  private set(state: State) {
    this.state = state
    this.changed('state')
  }
  private async wake() {
    this.awake = await (navigator as Navigator & { wakeLock?: { request(k: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock?.request('screen').catch(() => undefined)
  }
  async record() {
    if (this.state !== 'idle' && this.state !== 'countdown') return
    await this.turn
    this.set('recording')
    this.marks = []
    this.part = 0
    this.before = 0
    this.base = fileName(this.setup.settings.name, new Date())
    try {
      if (this.desk?.ctx.state !== 'running') await this.desk?.ctx.resume()
      const fresh = !this.running
      if (fresh) await this.begin()
      this.reel = await this.reelFor(this.info(this.base))
      if (!fresh) this.host.order({ t: 'key' })
      void this.wake()
    } catch (e) {
      this.reel = undefined
      this.set('idle')
      throw e
    }
  }
  pause() {
    if (this.state === 'recording') {
      this.reel?.pause()
      this.set('paused')
    } else if (this.state === 'paused') {
      this.host.order({ t: 'key' })
      this.set('recording')
    }
  }
  mark() {
    if (this.state !== 'recording' || !this.reel) return
    this.marks.push(this.ms)
    this.reel.plan.info.marks.push(Math.round(this.reel.ms))
    say('Marker ' + this.marks.length)
    this.changed('state')
  }
  async stop(): Promise<Take | undefined> {
    if (this.state !== 'recording' && this.state !== 'paused') return
    this.set('saving')
    const reel = this.reel
    if (this.setup.settings.replay || this.air) await new Promise((r) => setTimeout(r, 250))
    else await this.halt()
    // The last sound is still on its way through the mixer.
    await new Promise((r) => setTimeout(r, 120))
    // A next part that never began leaves nothing behind.
    void this.spare?.reel?.finish().catch(() => {})
    this.reel = this.spare = undefined
    void this.awake?.release().catch(() => {})
    try {
      return reel && (await this.keep(reel))
    } finally {
      this.set('idle')
    }
  }
  private async keep(reel: Reel) {
    let info: Take | undefined
    try {
      info = await reel.finish()
    } catch (e) {
      say('The recording stopped early: ' + (e as Error).message)
      info = reel.plan.info
    }
    if (!info) return
    info.thumb = info.thumb || (await this.thumb().catch(() => ''))
    const file = await wrap(info)
    this.changed('takes')
    await this.toFolder(info, file)
    return info
  }
  private async thumb() {
    const b = await this.grab(), canvas = el('canvas')
    canvas.width = 320
    canvas.height = Math.round((320 * b.height) / b.width)
    canvas.getContext('2d')!.drawImage(b, 0, 0, canvas.width, canvas.height)
    b.close()
    return canvas.toDataURL('image/jpeg', 0.72)
  }
  private async toFolder(info: Take, file: Blob) {
    const folder = (await shelf.folder()) as (FileSystemDirectoryHandle & { queryPermission?(o: object): Promise<string> }) | undefined
    if (!folder) return
    try {
      if ((await folder.queryPermission?.({ mode: 'readwrite' })) !== 'granted') throw Error('ask')
      const handle = await folder.getFileHandle(`${info.name}.${info.ext}`, { create: true }), out = await handle.createWritable()
      await file.stream().pipeTo(out)
      say(`Saved in “${folder.name}”`)
    } catch {
      say('The folder could not be used. The recording is in the list, save it from there.')
    }
  }
  // Live streaming
  air?: { reel: Reel; feed: Feed; since: number }
  private airBits = 0
  /** Sends the same picture and sound to a service, with or without a recording beside it. */
  async goLive(address: string, mbps: number) {
    if (this.air || this.airBits) return
    const s = this.setup.settings, joins = this.state !== 'idle'
    if (s.codec !== 'h264') {
      if (joins) throw Error('Services for live video want H.264. Stop the recording and choose it first.')
      if ((await works({ ...s, codec: 'h264', container: 'mp4' }))?.codec !== 'h264') throw Error('This browser cannot encode H.264, which live streaming needs.')
      Object.assign(s, { codec: 'h264', container: s.container === 'webm' ? 'mp4' : s.container })
    }
    if (!this.desk) await this.sounds()
    if (this.desk?.ctx.state !== 'running') await this.desk?.ctx.resume()
    const feed = await Feed.open(address, 160, (why) => (say(why), void this.offAir()))
    this.airBits = mbps * 1e6
    try {
      if (!joins) {
        await this.turn
        if (this.running) await this.halt()
        await this.begin()
      }
      const info = this.info('live')
      const reel = await Reel.open({ info, container: 'mkv', codec: 'h264', fps: s.fps, kbps: 160, sounds: this.desk ? [{ name: 'Mix', tape: this.desk.tapes[0] }] : [] }, this.ringMeta, feed)
      this.air = { reel, feed, since: Date.now() }
      this.host.order({ t: 'key' })
      void this.wake()
    } catch (e) {
      this.airBits = 0
      await feed.close()
      throw e
    }
    this.changed('all')
  }
  async offAir() {
    const air = this.air
    if (!air) return
    this.air = undefined
    this.airBits = 0
    if (this.state === 'idle' && this.running) await this.restart()
    await air.reel.close()
    await air.feed.close()
    this.changed('all')
  }

  /** Writes the last seconds into a file of their own. */
  async saveReplay() {
    const packets = [...this.ring], s = this.setup.settings
    if (!s.replay || !this.running) return say('Turn on instant replay in the settings first')
    const last = packets[packets.length - 1], from = last && packets.findIndex((p) => p.key && p.at >= last.at - s.replay * 1e6 - s.keys * 1e6)
    if (!last || from < 0) return say('There is nothing to save yet')
    const reel = await this.reelFor(this.info(fileName('Replay {date} {time}', new Date())))
    for (const p of packets.slice(from)) reel.add(p)
    await new Promise((r) => setTimeout(r, 150))
    const info = await this.keep(reel)
    if (info) say(`The last ${Math.round(info.ms / 1000)} seconds are saved`)
    return info
  }
  private heard(n: News) {
    if (n.t === 'packet') {
      if (n.meta) this.ringMeta = n.meta
      this.air?.reel.add(n)
      if (this.setup.settings.replay) {
        this.ring.push(n)
        const old = n.at - (this.setup.settings.replay + this.setup.settings.keys) * 1e6
        let cut = 0
        for (let i = 0; i < this.ring.length && this.ring[i].at <= old; i++) if (this.ring[i].key) cut = i
        if (cut) this.ring.splice(0, cut)
      }
      if (this.state === 'paused' || !this.reel) return
      if (n.key && this.spare?.reel) this.nextPart()
      this.reel.add(n)
      const { split, stopAfter } = this.setup.settings
      if (split && this.reel.ms > split * 60000 - 5000 && !this.spare) this.prepare()
      if (split && this.reel.ms > split * 60000 && this.spare?.reel && !this.reel.waiting) this.host.order({ t: 'key' })
      if (stopAfter && this.ms >= stopAfter * 60000 && this.state === 'recording') this.ended()
      if (this.reel.failed && this.state === 'recording') this.ended()
    } else if (n.t === 'size') {
      this.sizes.set(n.id, { w: n.w, h: n.h })
      this.changed('all')
    } else if (n.t === 'stats') this.stats = { ...this.stats, fps: n.fps, lost: n.lost, queue: n.queue, ms: n.ms }
    else if (n.t === 'running') this.stats = { ...this.stats, codec: n.codec, hardware: n.hardware }
    else if (n.t === 'halted') (this.halted?.(), (this.halted = undefined))
    else if (n.t === 'grab') (this.grabs.get(n.n)?.(n.bitmap), this.grabs.delete(n.n))
    else if (n.t === 'error') this.trouble(n.text)
  }
  /** Stops from inside: time is up, no room, or an error. The window hears about it like after a click. */
  ended = () => void this.stop()
  trouble = (text: string) => {
    say(text)
    this.running = false
    this.halted?.()
    if (this.air) void this.offAir()
    this.halted = undefined
    if (this.reel) this.ended()
  }
  private prepare() {
    this.spare = {}
    const mine = this.spare
    void this.reelFor(this.info(`${this.base} part ${this.part + 2}`)).then((reel) => (mine.reel = reel))
  }
  private nextPart() {
    if (!this.reel || !this.spare?.reel || this.reel.ms <= this.setup.settings.split * 60000) return
    const done = this.reel
    this.before += done.ms
    if (!this.part++) done.plan.info.name = this.base + ' part 1'
    this.reel = this.spare.reel
    this.spare = undefined
    // The sound of its last pictures has to arrive first.
    setTimeout(() => void this.keep(done), 400)
  }
  private beat() {
    if (this.running && this.desk) {
      const d = this.desk.drift
      if (Math.abs(d) > 3) this.host.order({ t: 'drift', ms: d })
    }
    for (const s of this.setup.sources) if (s.kind === 'text' && String(s.opts.text ?? '').includes('{') && this.live.has(s.id)) this.paintText(s)
  }
  close() {
    this.closed = true
    for (const stop of this.pipes.values()) stop()
    document.removeEventListener('visibilitychange', this.hidden)
    for (const s of this.setup.sources) this.closeSource(s.id, false)
    for (const m of this.mics.values()) for (const t of m.getTracks()) t.stop()
    this.desk?.close()
    this.host.close()
    this.clock.close()
  }
}
