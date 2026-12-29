// What the recorder is made of: sources, scenes, sound channels and settings. No browser needed here.

export type Kind = 'screen' | 'camera' | 'picture' | 'video' | 'text' | 'color' | 'hide' | 'pen'
export const KINDS: Record<Kind, { name: string; about: string }> = {
  screen: { name: 'Screen, window or tab', about: 'With its sound, where the browser allows it' },
  camera: { name: 'Camera', about: 'A webcam, a phone camera or a capture card' },
  picture: { name: 'Picture', about: 'A logo, an overlay or a background' },
  video: { name: 'Video or music file', about: 'Plays while you record' },
  text: { name: 'Text, clock or timer', about: 'Type {time}, {date}, {timer} or {down:5:00}' },
  color: { name: 'Color', about: 'One color or a gradient' },
  hide: { name: 'Hide an area', about: 'Blurs or pixelates passwords and names below it' },
  pen: { name: 'Drawing', about: 'Draw arrows and notes on the picture while recording' },
}
/** A thing that can be shown. Several scenes can show the same one. */
export interface Source {
  id: string
  kind: Kind
  name: string
  /** Settings of its kind: device, words, colors. */
  opts: Record<string, string | number | boolean>
}
/** Where and how one scene shows a source. All places are parts of the picture, from 0 to 1. */
export interface Item {
  id: string
  source: string
  x: number
  y: number
  w: number
  h: number
  turn: number
  crop: [left: number, top: number, right: number, bottom: number]
  shown: boolean
  locked: boolean
  /** Fill keeps the shape and cuts off, fit keeps the shape and shows all, stretch does neither. */
  fit: 'fit' | 'fill' | 'stretch'
  look: Record<string, number | string | boolean>
}
export interface Scene {
  id: string
  name: string
  color: string
  items: Item[]
}
export interface Channel {
  id: string
  /** A microphone of its own, or the sound of a source. */
  mic: boolean
  name: string
  device: string
  /** In dB. */
  gain: number
  muted: boolean
  /** Hear it in your headphones. */
  listen: boolean
  /** Comes later by this many ms. */
  delay: number
  noise: boolean
  echo: boolean
  auto: boolean
  low: boolean
  gate: number
  even: number
}
export const CODECS = { h264: 'H.264', hevc: 'H.265 (HEVC)', vp9: 'VP9', av1: 'AV1' } as const
export type Codec = keyof typeof CODECS
export type Container = 'mp4' | 'mkv' | 'webm'
export interface Settings {
  width: number
  height: number
  fps: number
  codec: Codec
  container: Container
  hardware: 'auto' | 'on' | 'off'
  /** A step of `QUALITY`, or `own` for `mbps`. */
  quality: string
  mbps: number
  /** Seconds between full pictures. */
  keys: number
  audioKbps: number
  /** Every sound channel also gets a track of its own. */
  tracks: boolean
  countdown: number
  /** Minutes, 0 is never. */
  split: number
  stopAfter: number
  /** Seconds that instant replay keeps, 0 is off. */
  replay: number
  studio: boolean
  transition: string
  transitionMs: number
  zoom: number
  cursor: 'always' | 'motion' | 'never'
  floating: boolean
  name: string
}
export interface Setup {
  version: 1
  scenes: Scene[]
  sources: Source[]
  channels: Channel[]
  scene: string
  settings: Settings
  keys: Record<string, string>
}

/** Bits for one pixel of one picture at 60 pictures a second, for H.264. */
export const QUALITY: Record<string, [name: string, bits: number]> = {
  small: ['Small file', 0.045],
  good: ['Good', 0.085],
  high: ['High', 0.14],
  best: ['Very high', 0.24],
  master: ['Nearly lossless', 0.5],
}
const SAVES: Record<Codec, number> = { h264: 1, hevc: 0.7, vp9: 0.72, av1: 0.6 }
/** Bitrate in bits a second. Slow pictures cost more bits each, because they differ more. */
export function bitrate(s: Pick<Settings, 'width' | 'height' | 'fps' | 'codec' | 'quality' | 'mbps'>) {
  if (s.quality === 'own' || !QUALITY[s.quality]) return Math.round(s.mbps * 1e6)
  const pixels = s.width * s.height,
    // Large pictures need fewer bits for each pixel.
    size = Math.pow(2073600 / pixels, 0.25),
    rate = Math.pow(s.fps / 60, 0.7) * 60
  return Math.round(Math.max(3e5, Math.min(3e8, pixels * rate * QUALITY[s.quality][1] * size * SAVES[s.codec])))
}
/** The name encoders know a format by, with a level that allows this size and speed. */
export function codecString(codec: Codec, width: number, height: number, fps: number, bits: number) {
  const pixels = width * height, rate = pixels * fps
  if (codec === 'vp9') {
    const level = [[10, 36864], [20, 122880], [30, 552960], [31, 983040], [40, 2228224], [51, 8912896], [61, 35651584]].find(([, size], i) => pixels <= size && rate <= [829440, 4608000, 20736000, 36864000, 160432128, 588251136, 2353004544][i])?.[0] ?? 62
    return `vp09.00.${level}.08`
  }
  if (codec === 'av1') {
    const level = [[4, 665856, 19975680], [5, 1065024, 31950720], [8, 2359296, 70778880], [9, 2359296, 141557760], [12, 8912896, 267386880], [13, 8912896, 534773760], [14, 8912896, 1069547520]].find(([, size, speed]) => pixels <= size && rate <= speed)?.[0] ?? 16
    return `av01.0.${String(level).padStart(2, '0')}M.08`
  }
  if (codec === 'hevc') {
    const level = [[93, 983040, 33177600], [120, 2228224, 66846720], [123, 2228224, 133693440], [150, 8912896, 267386880], [153, 8912896, 534773760], [156, 8912896, 1069547520]].find(([, size, speed]) => pixels <= size && rate <= speed)?.[0] ?? 180
    return `hvc1.1.6.${bits > 25e6 ? 'H' : 'L'}${level}.B0`
  }
  const blocks = Math.ceil(width / 16) * Math.ceil(height / 16)
  const level = [[0x1f, 3600, 108000, 17.5e6], [0x28, 8192, 245760, 25e6], [0x2a, 8704, 522240, 62.5e6], [0x32, 22080, 589824, 168e6], [0x33, 36864, 983040, 300e6]].find(([, size, speed, most]) => blocks <= size && blocks * fps <= speed && bits <= most)?.[0] ?? 0x34
  return 'avc1.6400' + level.toString(16)
}
/** Which formats a file may hold, best first. */
export const holds = (container: Container): Codec[] => (container === 'webm' ? ['vp9', 'av1'] : ['h264', 'hevc', 'av1', 'vp9'])

/** A format this device can encode at this size: the wished one, or the next best for this kind of file, or for another. */
export async function works(s: Pick<Settings, 'width' | 'height' | 'fps' | 'codec' | 'container' | 'quality' | 'mbps'>): Promise<{ codec: Codec; container: Container } | undefined> {
  if (typeof VideoEncoder === 'undefined') return
  for (const container of [s.container, ...(['mp4', 'webm'] as const).filter((c) => c !== s.container)])
    for (const codec of [...(holds(container).includes(s.codec) ? [s.codec] : []), ...holds(container).filter((c) => c !== s.codec)]) {
      const bits = bitrate({ ...s, codec })
      if (await VideoEncoder.isConfigSupported({ codec: codecString(codec, s.width, s.height, s.fps, bits), width: s.width, height: s.height, framerate: s.fps, bitrate: bits }).then((x) => !!x.supported, () => false)) return { codec, container }
    }
}
export const id = () => crypto.randomUUID().slice(0, 8)
export const LOOK: Record<string, number | string | boolean> = {
  opacity: 100, round: 0, border: 0, borderColor: '#ffffff', shadow: 0, flipX: false, flipY: false,
  bright: 0, contrast: 0, color: 100, gamma: 1, warm: 0,
  key: false, keyColor: '#00b140', keyNear: 30, keySoft: 12, keySpill: 40,
  strength: 60, pixels: false,
}
export function item(source: string, box: Partial<Item> = {}): Item {
  return { id: id(), source, x: 0, y: 0, w: 1, h: 1, turn: 0, crop: [0, 0, 0, 0], shown: true, locked: false, fit: 'fit', ...box, look: { ...box.look } }
}
export const lookOf = <T extends number | string | boolean>(i: Item, name: string) => (i.look[name] ?? LOOK[name]) as T
export function channel(name: string, over: Partial<Channel> = {}): Channel {
  return { id: id(), mic: true, name, device: '', gain: 0, muted: false, listen: false, delay: 0, noise: true, echo: false, auto: false, low: true, gate: 0, even: 0, ...over }
}
export const SETTINGS: Settings = {
  width: 1920, height: 1080, fps: 60, codec: 'h264', container: 'mp4', hardware: 'auto', quality: 'high', mbps: 20, keys: 2, audioKbps: 192,
  tracks: true, countdown: 3, split: 0, stopAfter: 0, replay: 0, studio: false, transition: 'fade', transitionMs: 300, zoom: 2, cursor: 'always', floating: true,
  name: 'Recording {date} {time}',
}
export const KEYS: Record<string, [label: string, key: string]> = {
  record: ['Start and stop recording', 'Ctrl R'],
  pause: ['Pause and go on', 'Ctrl P'],
  mark: ['Set a marker', 'M'],
  replay: ['Save the instant replay', 'Ctrl S'],
  mute: ['Microphone on or off', 'Ctrl M'],
  zoom: ['Zoom in at the mouse and out again', 'Z'],
  pen: ['Draw on the picture', 'D'],
  swap: ['Studio mode: bring the preview on air', 'Enter'],
}
export function setup(): Setup {
  const first: Scene = { id: id(), name: 'Scene 1', color: '#000000', items: [] }
  return { version: 1, scenes: [first], sources: [], channels: [], scene: first.id, settings: { ...SETTINGS }, keys: Object.fromEntries(Object.entries(KEYS).map(([k, [, key]]) => [k, key])) }
}

const num = (v: unknown, or: number, lo = -Infinity, hi = Infinity) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : or)
const str = (v: unknown, or = '', most = 400) => (typeof v === 'string' ? v.slice(0, most) : or)
const plain = (v: unknown): Record<string, string | number | boolean> =>
  Object.fromEntries(Object.entries((v && typeof v === 'object' ? v : {}) as object).filter(([, x]) => ['string', 'number', 'boolean'].includes(typeof x)).map(([k, x]) => [k, typeof x === 'string' ? x.slice(0, 4000) : x]))
/** A stored or shared setup with everything out of range put right. */
export function readSetup(from: unknown): Setup {
  const out = setup(), d = (from ?? {}) as Partial<Setup>
  if (d.version !== 1 || !Array.isArray(d.scenes)) return out
  const sources = (Array.isArray(d.sources) ? d.sources : []).filter((s) => s && Object.hasOwn(KINDS, s.kind) && typeof s.id === 'string').slice(0, 100)
    .map((s): Source => ({ id: str(s.id, '', 40), kind: s.kind, name: str(s.name, KINDS[s.kind].name, 80), opts: plain(s.opts) }))
  const known = new Set(sources.map((s) => s.id))
  const scenes = d.scenes.filter((s) => s && typeof s.id === 'string').slice(0, 60).map((s): Scene => ({
    id: str(s.id, '', 40), name: str(s.name, 'Scene', 80), color: /^#[0-9a-f]{6}$/i.test(s.color) ? s.color : '#000000',
    items: (Array.isArray(s.items) ? s.items : []).filter((i) => i && known.has(i.source)).slice(0, 60).map((i): Item => ({
      id: str(i.id, id(), 40), source: i.source, x: num(i.x, 0, -4, 4), y: num(i.y, 0, -4, 4), w: num(i.w, 1, 0.005, 8), h: num(i.h, 1, 0.005, 8), turn: num(i.turn, 0, -360, 360),
      crop: [0, 1, 2, 3].map((k) => num(i.crop?.[k], 0, 0, 0.95)) as Item['crop'], shown: i.shown !== false, locked: i.locked === true,
      fit: (['fit', 'fill', 'stretch'] as const).find((f) => f === i.fit) ?? 'fit', look: plain(i.look),
    })),
  }))
  if (scenes.length) out.scenes = scenes
  out.sources = sources
  out.scene = out.scenes.find((s) => s.id === d.scene)?.id ?? out.scenes[0].id
  out.channels = (Array.isArray(d.channels) ? d.channels : []).filter((c) => c && typeof c.id === 'string' && (c.mic || known.has(c.id))).slice(0, 16).map((c) => {
    const base = channel('')
    return { ...base, id: str(c.id, base.id, 40), mic: !!c.mic, name: str(c.name, 'Sound', 80), device: str(c.device), gain: num(c.gain, 0, -60, 24), muted: !!c.muted, listen: !!c.listen, delay: num(c.delay, 0, 0, 2000), noise: c.noise !== false, echo: !!c.echo, auto: !!c.auto, low: c.low !== false, gate: num(c.gate, 0, -80, 0), even: num(c.even, 0, 0, 100) }
  })
  const s = { ...(d.settings ?? {}) } as Settings, t = out.settings
  const even = (v: number) => Math.round(v / 2) * 2
  out.settings = {
    width: even(num(s.width, t.width, 128, 7680)), height: even(num(s.height, t.height, 128, 7680)), fps: num(s.fps, t.fps, 1, 240), codec: Object.hasOwn(CODECS, s.codec) ? s.codec : t.codec,
    container: ['mp4', 'mkv', 'webm'].includes(s.container) ? s.container : t.container, hardware: ['auto', 'on', 'off'].includes(s.hardware) ? s.hardware : 'auto',
    quality: s.quality === 'own' || Object.hasOwn(QUALITY, s.quality) ? s.quality : t.quality, mbps: num(s.mbps, t.mbps, 0.3, 300), keys: num(s.keys, t.keys, 0.25, 20), audioKbps: num(s.audioKbps, t.audioKbps, 48, 512),
    tracks: s.tracks !== false, countdown: num(s.countdown, t.countdown, 0, 60), split: num(s.split, 0, 0, 600), stopAfter: num(s.stopAfter, 0, 0, 1440), replay: num(s.replay, 0, 0, 600), studio: !!s.studio,
    transition: TRANSITIONS.some(([k]) => k === s.transition) ? s.transition : t.transition, transitionMs: num(s.transitionMs, t.transitionMs, 0, 5000), zoom: num(s.zoom, t.zoom, 1.1, 8),
    cursor: ['always', 'motion', 'never'].includes(s.cursor) ? s.cursor : 'always', floating: s.floating !== false, name: str(s.name, t.name, 120) || t.name,
  }
  const keys = plain(d.keys)
  for (const k of Object.keys(KEYS)) if (typeof keys[k] === 'string') out.keys[k] = keys[k]
  return out
}
export const TRANSITIONS: [string, string][] = [['cut', 'Cut'], ['fade', 'Fade'], ['move', 'Move: sources glide to their new place'], ['slide', 'Slide'], ['wipe', 'Wipe'], ['circle', 'Circle'], ['blur', 'Blur']]

export interface Box { x: number; y: number; w: number; h: number }
/** Where the picture of a source lands in its frame, and which part of the picture is seen. In pixels of the canvas and parts of the source. */
export function place(i: Pick<Item, 'x' | 'y' | 'w' | 'h' | 'crop' | 'fit'>, src: { w: number; h: number } | undefined, W: number, H: number): { box: Box; part: Box } {
  const [l, t, r, b] = i.crop, part = { x: l, y: t, w: Math.max(0.01, 1 - l - r), h: Math.max(0.01, 1 - t - b) }, box = { x: i.x * W, y: i.y * H, w: i.w * W, h: i.h * H }
  if (!src || !src.w || !src.h || i.fit === 'stretch') return { box, part }
  const shape = (src.w * part.w) / (src.h * part.h), frame = box.w / box.h
  if (i.fit === 'fit') {
    const w = shape > frame ? box.w : box.h * shape, h = shape > frame ? box.w / shape : box.h
    return { box: { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h }, part }
  }
  const w = shape > frame ? part.w * (frame / shape) : part.w, h = shape > frame ? part.h : part.h * (shape / frame)
  return { box, part: { x: part.x + (part.w - w) / 2, y: part.y + (part.h - h) / 2, w, h } }
}
/** The camera of the zoom: which part of the picture is shown, never past its edge. */
export function view(x: number, y: number, scale: number): Box {
  const w = 1 / Math.max(1, scale), at = (v: number) => Math.max(0, Math.min(1 - w, v - w / 2))
  return { x: at(x), y: at(y), w, h: w }
}
export const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * t * (t * (t * 6 - 15) + 10))
/** Pulls a value to the nearest line when it is close. */
export function snap(value: number, lines: number[], near: number) {
  let best = near, out = value
  for (const l of lines) if (Math.abs(l - value) < best) ((best = Math.abs(l - value)), (out = l))
  return out
}
/** Corners and halves for a small camera picture: a share of the picture with a margin. */
export function corner(at: string, share: number, shape: number, W: number, H: number): Box {
  const w = share, h = (share * W) / shape / H, mx = 0.02, my = (0.02 * W) / H
  const x = at.includes('left') ? mx : at.includes('right') ? 1 - w - mx : (1 - w) / 2, y = at.includes('top') ? my : at.includes('bottom') ? 1 - h - my : (1 - h) / 2
  return { x, y, w, h }
}
const two = (n: number) => String(Math.floor(n)).padStart(2, '0')
export function clock(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600)
  return `${h ? h + ':' : ''}${two((s / 60) % 60)}:${two(s % 60)}`
}
/** The words of a text source right now. */
export function words(text: string, now: Date, recorded: number) {
  return text.replace(/\{(time|date|timer|down:(\d+):(\d\d))\}/g, (_all, what: string, m?: string, s?: string) =>
    what === 'time' ? now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : what === 'date' ? now.toLocaleDateString() : what === 'timer' ? clock(recorded) : clock(Math.max(0, (Number(m) * 60 + Number(s)) * 1000 - recorded) + 999))
}
/** A file name without signs that a computer refuses. */
export function fileName(pattern: string, now: Date, part = 0) {
  const d = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`, t = `${two(now.getHours())}.${two(now.getMinutes())}.${two(now.getSeconds())}`
  return (pattern.replaceAll('{date}', d).replaceAll('{time}', t).replace(/[\\/:*?"<>|\x00-\x1f]/g, '-').replace(/^[. ]+|[. ]+$/g, '').trim() || 'Recording ' + d) + (part ? ` part ${part}` : '')
}

/** Sound of the last while, kept by its place in time, so that a recording can also begin in the past. */
export class Tape {
  private blocks: { at: number; data: Float32Array }[] = []
  /** The first sample that is still here and the first one that is not here yet. */
  from = 0
  to = 0
  constructor(readonly channels: number, public keep: number) {}
  /** `data` holds all channels one after the other for every sample. A gap becomes silence, an overlap is cut. */
  add(at: number, data: Float32Array) {
    let length = data.length / this.channels
    if (!this.blocks.length && !this.to) this.from = this.to = at
    if (at > this.to) this.push(this.to, new Float32Array(Math.min(at - this.to, 48000 * 600) * this.channels)), (this.to = at)
    if (at < this.to) {
      const cut = this.to - at
      if (cut >= length) return
      data = data.subarray(cut * this.channels)
      length -= cut
      at = this.to
    }
    this.push(at, data)
    this.to = at + length
    while (this.blocks.length > 1 && this.blocks[1].at <= this.to - this.keep) this.blocks.shift()
    this.from = this.blocks[0]?.at ?? this.to
  }
  private push(at: number, data: Float32Array) {
    if (data.length) this.blocks.push({ at, data })
  }
  /** Samples from `a` to `b`; what is not here is silent. */
  read(a: number, b: number) {
    const out = new Float32Array(Math.max(0, b - a) * this.channels)
    let lo = 0, hi = this.blocks.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (this.blocks[mid].at + this.blocks[mid].data.length / this.channels <= a) lo = mid + 1
      else hi = mid
    }
    for (let i = lo; i < this.blocks.length && this.blocks[i].at < b; i++) {
      const { at, data } = this.blocks[i], end = at + data.length / this.channels, x = Math.max(a, at), y = Math.min(b, end)
      if (y > x) out.set(data.subarray((x - at) * this.channels, (y - at) * this.channels), (x - a) * this.channels)
    }
    return out
  }
}
/** Cuts pauses out of the clock: every recorded stretch in session time, one after the other in the file. */
export class Spans {
  private list: { from: number; to: number; at: number }[] = []
  open(from: number) {
    const last = this.list[this.list.length - 1]
    if (last && last.to === Infinity) return
    this.list.push({ from, to: Infinity, at: last ? last.at + last.to - last.from : 0 })
  }
  close(to: number) {
    const last = this.list[this.list.length - 1]
    if (last && last.to === Infinity) last.to = Math.max(last.from, to)
  }
  get running() {
    return this.list[this.list.length - 1]?.to === Infinity
  }
  /** Time in the file, or undefined inside a pause. */
  at(t: number) {
    const s = this.list.find((x) => t >= x.from && t < x.to)
    return s && s.at + t - s.from
  }
  /** Stretches between two moments of the session. */
  between(a: number, b: number) {
    return this.list.map((s) => ({ from: Math.max(a, s.from), to: Math.min(b, s.to), at: s.at + Math.max(a, s.from) - s.from })).filter((s) => s.to > s.from)
  }
  length(now: number) {
    return this.list.reduce((n, s) => n + Math.max(0, Math.min(now, s.to) - s.from), 0)
  }
}
