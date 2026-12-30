// Live playback. Media elements supply decoded pictures and sound; the shared
// Renderer composes them. Preview and export therefore agree frame for frame.
import { CanvasSink } from 'mediabunny'
import { tailOf } from './flow'
import { channelAt, MASTER, outOf, settingsAt, worklet, type Sound, type StripSettings } from './audio'
import { emit } from './bus'
import { artReady } from './art'
import { CUT, Renderer, findClip, isPicture, showsSound, type Frame, type Sequence } from './draw'
import { findPart, parts } from './nest'
import { isAudible, isVisible, layerEnd, layers, layerTrackId, openInput, primaryAudible, primaryVisible } from './layers'
import { heardAt } from './listen'
import { copying, hold, lightCopy, onLight } from './light'
import { Space } from './scene'
import { WINDOW } from './visualize'
import { text, value, type Look } from './look'
import { rateAt, sourceAt as itemTime } from './warp'
import { toSequence } from './sequence'

interface Need {
  id: string
  file?: File
  url: string
  kind: 'video' | 'audio' | 'image'
  start: number
  end: number
  from: number
  to: number
  /** How much later a mask file starts than its layer. */
  late?: number
  speed: number
  gain: number
  fade: number
  look?: Look | null
  channel?: string
  audible: boolean
  picture: boolean
  primary: boolean
}
interface Player {
  el: HTMLMediaElement
  url: string
  own: boolean
  /** The source this belongs to, and the light copy that plays instead of it. */
  source: string
  light: string
  strip?: AudioNode
  /** Mixer channel the strip is plugged into. */
  channel?: string
  used: number
}
const EMPTY: Sequence = { width: 1280, height: 720, total: 0, clips: [], cues: [] }
let seq = EMPTY
let files = new Map<string, File>()
const players = new Map<string, Player>()
const stills = new Map<string, ImageBitmap | 'loading'>()
let renderer = new Renderer()
let position = 0,
  playing = false,
  speed = 1,
  eco = false,
  loop = 0,
  range: [number, number] | null = null
let last = 0,
  lastTick = 0,
  lastDraw = 0,
  stalledSince = 0,
  wanted = 0,
  waiting = 0
let free: Renderer['free']
/** Show the 3D workshop from another point than the camera, or go back to the camera. */
export function freeView(view: Renderer['free']) {
  free = view
  draw()
}
const hooks = new Set<(ctx: CanvasRenderingContext2D) => void>()
/** Run after each composed frame: on-screen handles, scopes, color picker. */
export const onFrame = (fn: (ctx: CanvasRenderingContext2D) => void) => hooks.add(fn)
export const monitorTime = () => position
export const isPlaying = () => playing
export const sequence = () => seq
export const monitorCanvas = () => document.querySelector<HTMLCanvasElement>('#monitor')
export const fileOf = (url: string) => files.get(url)
export const useFiles = (map: Map<string, File>) => (files = map)

let sound: AudioContext | undefined,
  master: AudioNode | undefined,
  meters: AnalyserNode[] = [],
  starting: Promise<void> | undefined
async function startSound() {
  if (!sound) {
    sound = new AudioContext({ latencyHint: 'interactive', sampleRate: 48000 })
    const split = sound.createChannelSplitter(2)
    meters = [0, 1].map((ch) => {
      const a = sound!.createAnalyser()
      a.fftSize = WINDOW
      split.connect(a, ch)
      return a
    })
    const url = URL.createObjectURL(new Blob([worklet()], { type: 'text/javascript' }))
    try {
      // A page opened from a file may not load a blob here, but it may load the text itself.
      await sound.audioWorklet.addModule(url).catch(() => sound!.audioWorklet.addModule('data:text/javascript;charset=utf-8,' + encodeURIComponent(worklet())))
      const end = new AudioWorkletNode(sound, 'mc-master', { outputChannelCount: [2] })
      end.port.onmessage = (e) => blocks?.(e.data[0], e.data[1])
      end.port.postMessage(!!blocks)
      master = end
    } catch {
      // Older WebViews: volume and pan still work, tone controls apply on export.
      master = sound.createGain()
    } finally {
      URL.revokeObjectURL(url)
    }
    master.connect(sound.destination)
    master.connect(split)
  }
  if (sound.state !== 'running') await sound.resume()
}
/** Mixer channels. Each is a strip of its own, so it is also where levels are read. */
const desk = new Map<string, { node: AudioNode; out: string; told: string }>()
/** Peaks of left and right and how many dB the compressor takes away, read by the mixer. */
export const levels = new Map<string, { peaks: [number, number]; cut: number; at: number }>()
function channel(id: string): AudioNode {
  const known = desk.get(id)
  if (known) return known.node
  const worklets = master instanceof AudioWorkletNode,
    node = worklets ? new AudioWorkletNode(sound!, 'mc-strip', { outputChannelCount: [2], processorOptions: { meter: true } }) : sound!.createGain()
  desk.set(id, { node, out: '', told: '' })
  if (node instanceof AudioWorkletNode) node.port.onmessage = (e) => levels.set(id, { peaks: [e.data[0], e.data[1]], cut: e.data[2], at: performance.now() })
  adjust(id)
  return node
}
/** Settings and routing of a channel at the playhead. */
function adjust(id: string) {
  const c = desk.get(id)!,
    out = id === MASTER ? 'end' : outOf(layers.mixer, id),
    settings = channelAt(layers.mixer?.[id], position)
  if (c.out !== out) {
    if (c.out) c.node.disconnect()
    c.out = out
    c.node.connect(out === 'end' ? master! : channel(out))
    if (ear?.on === c.node) c.node.connect(ear.node)
  }
  tune(c.node, settings, c)
}
function tune(node: AudioNode, s: StripSettings, memory?: { told: string }) {
  // Crackle belongs to the sound and stops with it.
  if (!playing) s.crackle = 0
  if (memory) {
    const now = JSON.stringify(s)
    if (memory.told === now) return
    memory.told = now
  }
  if (node instanceof AudioWorkletNode) node.port.postMessage(s)
  else (node as GainNode).gain.value = s.gain
}
let ear: { id: string; node: AnalyserNode; on?: AudioNode } | undefined
/** Frequency levels in dB of one clip, layer or channel. False when nothing plays. */
export function spectrumOf(id: string, out: Float32Array<ArrayBuffer>) {
  if (!sound || !playing) return false
  ear ??= { id, node: Object.assign(sound.createAnalyser(), { fftSize: 4096, smoothingTimeConstant: 0.75 }) }
  ear.id = id
  const on = desk.get(id)?.node ?? players.get(id)?.strip
  if (ear.on !== on) {
    try {
      ear.on?.disconnect(ear.node)
    } catch {
      // It was unplugged together with its clip.
    }
    ear.on = on
    on?.connect(ear.node)
  }
  if (on) ear.node.getFloatFrequencyData(out)
  return !!on
}
let blocks: ((L: Float32Array, R: Float32Array) => void) | undefined
/** Hear the finished mix in blocks of a tenth of a second, for measuring loudness. */
export function measure(fn?: (L: Float32Array, R: Float32Array) => void) {
  blocks = fn
  if (master instanceof AudioWorkletNode) master.port.postMessage(!!fn)
}
function connect(p: Player, to: string) {
  if (!sound || !master || sound.state !== 'running') return
  if (p.strip) {
    // The layer went to another track.
    if (p.channel !== to) {
      p.strip.disconnect()
      p.strip.connect(channel(to))
      p.channel = to
      if (ear?.on === p.strip) p.strip.connect(ear.node)
    }
    return
  }
  const input = sound.createMediaElementSource(p.el)
  if (master instanceof AudioWorkletNode) p.strip = new AudioWorkletNode(sound, 'mc-strip', { outputChannelCount: [2] })
  else p.strip = sound.createGain()
  input.connect(p.strip).connect(channel(to))
  p.channel = to
  p.el.volume = 1
}
function release(id: string) {
  const p = players.get(id)
  if (!p) return
  players.delete(id)
  p.el.pause()
  p.el.onseeked = p.el.onloadeddata = p.el.onerror = null
  if (p.strip instanceof AudioWorkletNode) p.strip.port.postMessage(null)
  p.strip?.disconnect()
  p.el.removeAttribute('src')
  p.el.load()
  if (p.own) URL.revokeObjectURL(p.url)
}
/** Everything that could be seen or heard inside a window of the timeline. */
function needs(from: number, to: number): Need[] {
  const out: Need[] = []
  const seen = primaryVisible(layers)
  let i = findClip(seq.clips, Math.max(0, from))
  if (i < 0) i = from >= seq.total ? seq.clips.length : 0
  for (let k = Math.max(0, i - 1); k < seq.clips.length; k++) {
    const c = seq.clips[k],
      next = seq.clips[k + 1]
    if (c.at >= to) break
    const tail = tailOf(next)
    if (c.at + c.dur + tail <= from) continue
    out.push({
      id: c.id, url: c.url, kind: c.kind, start: c.at, end: c.at + c.dur, from: c.from, to: c.to, speed: c.speed, gain: 1, fade: 0,
      look: c.look, channel: 'V1', picture: seen, primary: true, audible: c.kind === 'video' && from < c.at + c.dur && primaryAudible(layers, c.muted),
    })
  }
  for (const { t, lo, hi, top } of parts(layers)) {
    // A figure can have a video as its head.
    const face = t.gen === 'doll' && t.look?.s?.dollPic ? layers.library.get(t.look.s.dollPic) : undefined
    if (face?.kind === 'overlay' && !face.image && !t.hidden && isVisible(layers, top) && Math.max(t.start, lo) < to && Math.min(layerEnd(t), hi) > from)
      out.push({
        id: t.id + CUT, file: face.file, url: '', kind: 'video', start: t.start, end: layerEnd(t), from: t.from, to: t.to, speed: t.speed ?? 1, look: t.look, gain: 0, fade: 0, picture: true, audible: false, primary: false,
      })
    if (top.panel || t.gen || Math.max(t.start, lo) >= to || Math.min(layerEnd(t), hi) <= from) continue
    const item = layers.library.get(t.assetId)
    if (!item || item.kind === 'font' || item.kind === 'model') continue
    const picture = isPicture(layers, t) && !t.hidden && isVisible(layers, top),
      audible = t === top && !item.image && isAudible(layers, t)
    if (!picture && !audible) continue
    out.push({
      id: t.id, file: item.file, url: '', kind: item.image ? 'image' : item.kind === 'audio' ? 'audio' : 'video', start: t.start, end: layerEnd(t),
      from: t.from, to: t.to, speed: t.speed ?? 1, gain: t.gain, fade: t.fade, look: t.look, channel: layerTrackId(layers, top), picture, audible, primary: false,
    })
    // The mask of a layer plays along with it.
    const cut = picture && t.look?.s?.cut ? layers.library.get(t.look.s.cut) : undefined
    if (cut && !cut.image)
      out.push({
        id: t.id + CUT, file: cut.file, url: '', kind: 'video', start: t.start, end: layerEnd(t), from: t.from, to: t.to, late: value(t.look, 'cutFrom', 0),
        speed: t.speed ?? 1, look: t.look, gain: 0, fade: 0, picture, audible: false, primary: false,
      })
  }
  return out
}
function player(n: Need, now: number) {
  let p = players.get(n.id)
  const light = n.kind === 'video' ? lightCopy(n.file ?? files.get(n.url)) : ''
  // A finished copy takes over while nothing moves.
  if (p && ((!n.file && p.source !== n.url) || (!playing && p.light !== light))) {
    release(n.id)
    p = undefined
  }
  if (!p) {
    const el = document.createElement(n.kind === 'audio' ? 'audio' : 'video')
    el.preload = 'auto'
    if (el instanceof HTMLVideoElement) el.playsInline = true
    const url = light || (n.file ? URL.createObjectURL(n.file) : n.url)
    el.src = url
    el.onseeked = el.onloadeddata = () => draw()
    el.onerror = () => emit('error', 'Preview unavailable for this media. Try H.264 MP4, or convert the file.')
    p = { el, url, own: !!n.file && !light, source: n.url, light, used: now }
    players.set(n.id, p)
  }
  p.used = now
  return p
}
const sourceAt = (n: Need, ms: number) => Math.max(0, itemTime(n, ms - n.start) - (n.late ?? 0))
function seekTo(el: HTMLMediaElement, ms: number) {
  const s = ms / 1000
  // Land inside the frame: exact boundaries can round to the previous picture.
  const target = Number.isFinite(el.duration) ? Math.min(s + 0.001, Math.max(0, el.duration - 0.001)) : s + 0.001
  if (Math.abs(el.currentTime - target) > 0.0005) el.currentTime = target
}
/** Bring media elements in line with the clock. Returns false while buffering. */
function follow(now: number, force: boolean) {
  const ahead = playing && speed > 0 ? 1500 * speed : 0
  const all = needs(position, position + 1 + ahead)
  let ready = true
  for (const n of all) {
    if (n.kind === 'image') {
      if (n.primary) still(n.url)
      continue
    }
    const p = player(n, now),
      el = p.el,
      active = n.start <= position
    const target = sourceAt(n, Math.max(position, n.start))
    const audible = n.audible && playing && speed > 0 && active
    if (audible) connect(p, n.channel ?? MASTER)
    const s = settingsAt(n as unknown as Sound, Math.max(position, n.start))
    if (p.strip) tune(p.strip, s)
    else el.volume = Math.max(0, Math.min(1, s.gain))
    el.muted = !audible
    if (el.readyState < 1) {
      el.addEventListener('loadedmetadata', () => (playing ? follow(performance.now(), false) : follow(performance.now(), true)), { once: true })
      if (active) ready = false
      continue
    }
    const pace = rateAt(n, position - n.start)
    let rate = Math.max(0.0625, Math.min(16, pace * Math.abs(speed)))
    const leader = n.id.endsWith(CUT) ? players.get(n.id.slice(0, -CUT.length))?.el : undefined
    if (leader && playing && !leader.seeking && !el.seeking) {
      // Two videos drift apart by a few frames, which would show at the edge. Lean towards the picture it belongs to.
      const off = el.currentTime - leader.currentTime + (n.late ?? 0) / 1000
      rate *= 1 - Math.max(-0.3, Math.min(0.3, off * 6))
    }
    if (Math.abs(el.playbackRate - rate) > 0.004) el.playbackRate = rate
    el.preservesPitch = text(n.look, 'pitch') !== 'shift'
    const drift = el.currentTime * 1000 - target
    if (playing && speed > 0 && active) {
      const ended = el.ended || target >= el.duration * 1000 - 30
      if (Math.abs(drift) > (n.primary ? 220 : 130) * Math.max(1, rate) && !el.seeking && !ended) seekTo(el, target)
      if (el.paused && !ended && !el.error) void el.play().catch(() => {})
      if (n.primary && position < n.end && !el.seeking && !el.paused && !ended)
        // Steer the clock gently towards the picture that carries dialogue.
        position += Math.max(-8, Math.min(8, (drift / pace) * 0.15))
      if ((el.seeking || el.readyState < 3) && !ended && !el.error) ready = false
    } else {
      if (!el.paused) el.pause()
      if (force || (Math.abs(drift) > 20 && !el.seeking)) seekTo(el, target)
      if (active && (el.seeking || el.readyState < 2) && !el.error) ready = false
    }
  }
  for (const id of desk.keys()) adjust(id)
  // Reuse recently seen elements while scrubbing, but bound decoder memory.
  const keep = new Set(all.map((n) => n.id))
  const idle = [...players].filter(([id]) => !keep.has(id)).sort((a, b) => b[1].used - a[1].used)
  idle.forEach(([id, p], i) => {
    if (i >= (eco ? 1 : 4)) release(id)
    else if (!p.el.paused) p.el.pause()
  })
  return ready
}
function still(url: string) {
  const known = stills.get(url)
  if (known) return known === 'loading' ? undefined : known
  const file = files.get(url)
  if (!file) return
  stills.set(url, 'loading')
  createImageBitmap(file).then(
    (image) => {
      stills.set(url, image)
      draw()
    },
    () => stills.delete(url),
  )
}
const frames = (id: string): Frame | undefined => {
  if (id.endsWith(CUT)) {
    const cut = layers.library.get(findPart(layers, id.slice(0, -CUT.length))?.look?.s?.cut ?? '')?.image
    if (cut) return { image: cut, w: cut.width, h: cut.height }
  }
  const clip = seq.clips.find((c) => c.id === id)
  const image = clip?.kind === 'image' ? still(clip.url) : clip ? undefined : layers.library.get(findPart(layers, id)?.assetId ?? '')?.image
  if (image) return { image, w: image.width, h: image.height }
  const el = players.get(id)?.el
  if (el instanceof HTMLVideoElement && el.readyState >= 2 && el.videoWidth) return { image: el, w: el.videoWidth, h: el.videoHeight }
}
/** Current undecorated picture of one clip or layer. */
export const frameOf = (id: string) => frames(id)
/** The same pictures from the original files, for a still that is kept. The preview may play light copies. */
export async function originals(ids = [...players].filter(([, p]) => p.light).map(([id]) => id)) {
  const sharp = new Map<string, Frame>()
  await Promise.all(needs(position, position + 1).map(async (n) => {
    if (!ids.includes(n.id) || !players.get(n.id)?.light || n.start > position) return
    const file = n.file ?? files.get(n.url)
    if (!file) return
    const input = openInput(file)
    try {
      const video = await input.getPrimaryVideoTrack()
      if (!video || !(await video.canDecode())) return
      const first = await video.getFirstTimestamp(), last = Math.max(first, (await video.computeDuration()) - 0.001),
        got = await new CanvasSink(video, { alpha: true }).getCanvas(Math.min(last, first + sourceAt(n, position) / 1000 + 0.001))
      if (got) sharp.set(n.id, { image: got.canvas, w: got.canvas.width, h: got.canvas.height })
    } catch {
      // The picture of the copy is still a picture.
    } finally {
      input.dispose()
    }
  }))
  return (id: string) => sharp.get(id) ?? frames(id)
}
const wave = new Float32Array(2048)
/** Samples behind the sound pictures: live while playing, decoded for the playhead while paused. */
let heard = new Float32Array(WINDOW),
  heardFor = '',
  hearing = new AbortController()
async function hear() {
  const key = [position, JSON.stringify(seq.clips.map((c) => [c.at, c.look])), JSON.stringify([layers.tracks, layers.mixer, layers.trackFlags])].join()
  if (playing || key === heardFor) return
  heardFor = key
  hearing.abort()
  const { signal } = (hearing = new AbortController())
  await new Promise((r) => setTimeout(r, 90))
  if (signal.aborted || playing) return
  const made = await heardAt(seq, layers, files, position, signal).catch(() => undefined)
  if (!made || signal.aborted || playing) return
  heard = made
  draw()
}
/** Preview sizes to fall back to while playing. A paused picture is always sharp. */
const STEPS = [1, 0.7, 0.5, 0.35]
let step = 0,
  late = 0,
  frame = 16
/** Lower the size when frames keep coming late, and stay there: going up and down would flicker. */
function pace(dt: number) {
  frame += (dt - frame) * 0.1
  late = frame > 48 ? late + dt : 0
  if (late < 1200 || step === STEPS.length - 1) return
  step++
  late = 0
  frame = 16
}
function compose() {
  const canvas = monitorCanvas()
  if (!canvas) return
  const box = canvas.parentElement!
  const fit = Math.min(box.clientWidth / seq.width, box.clientHeight / seq.height) * Math.min(2, devicePixelRatio)
  const k = Math.min(1, Math.max(0.05, fit), ((eco ? 640 : 1440) * (playing ? STEPS[step] : 1)) / Math.max(seq.width, seq.height))
  const w = Math.max(2, Math.round(seq.width * k)),
    h = Math.max(2, Math.round(seq.height * k))
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w
    canvas.height = h
  }
  const ctx = canvas.getContext('2d', { alpha: false })!
  if (showsSound(layers) && playing) {
    if (meters[0]) meters[0].getFloatTimeDomainData(heard)
    else heard.fill(0)
    heardFor = ''
  }
  renderer.free = free
  // A soft background costs one picture per lens point, so playing uses fewer.
  renderer.fine = playing ? (eco ? 4 : 10) : 32
  renderer.render(ctx, seq, layers, position, frames, { heard, paused: !playing })
  lastDraw = performance.now()
  for (const hook of hooks) hook(ctx)
}
/** The picture of this moment made by another renderer, or from other data. */
export function composeWith(own: Renderer, ctx: CanvasRenderingContext2D, plan: Sequence, data: typeof layers) {
  own.fine = renderer.fine
  own.render(ctx, plan, data, position, frames, { heard, paused: !playing })
}
/** Compose on the next animation frame once the needed pictures are decoded. */
Space.later = () => draw()
export function draw() {
  if (playing || wanted) return
  if (showsSound(layers)) void hear()
  wanted = requestAnimationFrame(() => {
    wanted = 0
    if (playing) return
    const ready = follow(performance.now(), false)
    clearTimeout(waiting)
    if (ready) compose()
    // Do not flash black between scrub positions; give a slow decoder a moment.
    else waiting = window.setTimeout(compose, 400)
  })
}
function meter() {
  const canvas = document.querySelector<HTMLCanvasElement>('#meter')
  if (!canvas) return
  const ctx = canvas.getContext('2d')!,
    { width, height } = canvas
  ctx.clearRect(0, 0, width, height)
  for (const ch of [0, 1]) {
    let peak = 0
    if (playing && meters[ch]) {
      meters[ch].getFloatTimeDomainData(wave)
      for (const x of wave) peak = Math.max(peak, Math.abs(x))
    }
    const db = 20 * Math.log10(peak + 1e-6),
      u = Math.max(0, Math.min(1, (db + 60) / 60))
    const y = ch * (height / 2) + 1,
      size = height / 2 - 2
    ctx.fillStyle = '#ffffff1c'
    ctx.fillRect(0, y, width, size)
    ctx.fillStyle = db > -1.5 ? '#ffffff' : '#c9c9cf'
    ctx.fillRect(0, y, width * u, size)
    ctx.fillStyle = '#0008'
    for (const mark of [-12, -6]) ctx.fillRect(((mark + 60) / 60) * width, y, 1, size)
  }
}
const limits = (): [number, number] => (range ? [range[0], Math.min(seq.total, range[1])] : [0, seq.total])
function tick(now: number) {
  if (!playing) return
  const dt = Math.min(250, now - last)
  last = now
  const ready = follow(now, false)
  if (ready) pace(dt)
  if (ready || speed < 0) {
    stalledSince = 0
    position += dt * speed
  } else {
    stalledSince ||= now
    // A damaged source must not freeze the transport forever.
    if (now - stalledSince > 3000) position += dt * speed
  }
  const [lo, hi] = limits()
  if (position >= hi || (speed < 0 && position <= lo)) {
    position = speed < 0 ? lo : hi
    emit('ended')
    if (loop && speed > 0) {
      position = lo
      follow(now, true)
    } else {
      pause()
      return
    }
  }
  if (now - lastDraw > (eco ? 40 : 14)) compose()
  if (now - lastTick > (eco ? 200 : 70)) {
    lastTick = now
    meter()
    emit('tick')
  }
  loopId = requestAnimationFrame(tick)
}
let loopId = 0
export function pause() {
  playing = false
  hold('play', false)
  cancelAnimationFrame(loopId)
  for (const p of players.values()) if (!p.el.paused) p.el.pause()
  meter()
  draw()
}
export async function play(at: number, rate: number, repeat: boolean) {
  position = at
  speed = rate
  loop = Number(repeat)
  const [lo, hi] = limits()
  if (speed > 0 && (position >= hi - 1 || position < lo)) position = lo
  if (playing) return
  playing = true
  hold('play', true)
  // Playback never waits long for the sound device; it may be missing entirely.
  starting ??= startSound().catch(() => {})
  await Promise.race([starting, new Promise((r) => setTimeout(r, 400))])
  starting = undefined
  if (!playing) return
  last = performance.now()
  stalledSince = late = 0
  frame = 16
  follow(last, true)
  loopId = requestAnimationFrame(tick)
}
export function seek(at: number) {
  position = Math.max(0, Math.min(seq.total, at))
  if (playing) follow(performance.now(), true)
  else draw()
}
export function setSequence(json: string) {
  const plan = JSON.parse(json)
  seq = toSequence(plan)
  eco = plan.eco
  range = plan.range ?? null
  position = Math.min(position, seq.total)
  const urls = new Set(seq.clips.map((c) => c.url))
  for (const [url, image] of stills)
    if (!urls.has(url)) {
      if (image !== 'loading') image.close()
      stills.delete(url)
    }
  const ids = new Set([...seq.clips.map((c) => c.id), ...parts(layers).flatMap(({ t }) => [t.id, t.id + CUT])])
  for (const id of [...players.keys()]) if (!ids.has(id)) release(id)
  // Everything on the timeline gets its light copy, not only what is on screen.
  for (const c of seq.clips) if (c.kind === 'video') lightCopy(files.get(c.url))
  for (const { t } of parts(layers)) {
    const item = layers.library.get(t.assetId)
    if (item?.kind === 'overlay' && !item.image) lightCopy(item.file)
  }
  draw()
}
// Figures may have been drawn before their pictures were there.
void artReady.then(() => draw())
export function resetMonitor() {
  playing = false
  hold('play', false)
  cancelAnimationFrame(loopId)
  for (const id of [...players.keys()]) release(id)
  for (const image of stills.values()) if (image !== 'loading') image.close()
  stills.clear()
  seq = EMPTY
  position = 0
  range = null
  step = 0
}
let sampler: Renderer | undefined
let sample: HTMLCanvasElement | undefined
/** The picture now, small, for measuring. `peek` stops the grade of one item at a node. */
export function capture(width = 320, peek?: Renderer['peek']) {
  sample ??= document.createElement('canvas')
  sample.width = width
  sample.height = Math.max(2, Math.round((width * seq.height) / seq.width))
  const ctx = sample.getContext('2d', { alpha: false, willReadFrequently: true })!
  sampler ??= new Renderer()
  sampler.peek = peek
  sampler.render(ctx, seq, layers, position, frames, { heard, paused: true })
  return ctx
}
/** Show one step of a grade in the preview, or the finished picture again. */
export function peekAt(peek?: Renderer['peek']) {
  renderer.peek = peek
  draw()
}
/** Render one full-quality still from the current position. */
export async function grab(type = 'image/png') {
  const canvas = document.createElement('canvas')
  canvas.width = seq.width
  canvas.height = seq.height
  const own = new Renderer()
  const sound = showsSound(layers) ? await heardAt(seq, layers, files, position, new AbortController().signal).catch(() => undefined) : undefined
  own.render(canvas.getContext('2d', { alpha: false })!, seq, layers, position, await originals(), { heard: sound, paused: true })
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, type))
  own.close()
  if (!blob) throw Error('Could not capture this frame.')
  return blob
}
addEventListener('resize', () => draw())
/** Says what is going on, and changes over to a finished copy. */
onLight(() => {
  const now = copying(), stage = document.querySelector('#stage')
  let note = document.querySelector('#light-note')
  if (now && stage) {
    if (!note) stage.append((note = Object.assign(document.createElement('small'), { id: 'light-note' })))
    note.textContent = `Light copy for the preview: ${Math.floor(now.share * 100)}%` + (now.more ? `, ${now.more} more to do` : '')
    note.setAttribute('title', now.name + ' is large. The preview plays a small copy, the export reads the original.')
  } else note?.remove()
  if (!now) draw()
})
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) draw()
})
document.fonts.addEventListener('loadingdone', () => draw())
