// Live playback. Media elements supply decoded pictures and sound; the shared
// Renderer composes them. Preview and export therefore agree frame for frame.
import { settingsAt, worklet, type Sound } from './audio'
import { emit } from './bus'
import { CUT, Renderer, findClip, isPicture, showsSound, type Frame, type Sequence } from './draw'
import { isAudible, isVisible, layerEnd, layers, primaryAudible, primaryVisible } from './layers'
import { heardAt } from './listen'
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
  audible: boolean
  picture: boolean
  primary: boolean
}
interface Player {
  el: HTMLMediaElement
  url: string
  own: boolean
  strip?: AudioNode
  gain?: GainNode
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
    sound = new AudioContext({ latencyHint: 'interactive' })
    const split = sound.createChannelSplitter(2)
    meters = [0, 1].map((ch) => {
      const a = sound!.createAnalyser()
      a.fftSize = WINDOW
      split.connect(a, ch)
      return a
    })
    const url = URL.createObjectURL(new Blob([worklet()], { type: 'text/javascript' }))
    try {
      await sound.audioWorklet.addModule(url)
      master = new AudioWorkletNode(sound, 'mc-master', { outputChannelCount: [2] })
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
function connect(p: Player) {
  if (p.strip || p.gain || !sound || !master || sound.state !== 'running') return
  const input = sound.createMediaElementSource(p.el)
  if (master instanceof AudioWorkletNode) p.strip = new AudioWorkletNode(sound, 'mc-strip', { outputChannelCount: [2] })
  else p.strip = p.gain = sound.createGain()
  input.connect(p.strip).connect(master)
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
    const tail = next && text(next.look, 'trans') ? Math.min(value(next.look, 'transMs', 0), next.dur) : 0
    if (c.at + c.dur + tail <= from) continue
    out.push({
      id: c.id, url: c.url, kind: c.kind, start: c.at, end: c.at + c.dur, from: c.from, to: c.to, speed: c.speed, gain: 1, fade: 0,
      look: c.look, picture: seen, primary: true, audible: c.kind === 'video' && from < c.at + c.dur && primaryAudible(layers, c.muted),
    })
  }
  for (const t of layers.tracks) {
    if (t.panel || t.gen || t.start >= to || layerEnd(t) <= from) continue
    const item = layers.library.get(t.assetId)
    if (!item || item.kind === 'font' || item.kind === 'model') continue
    const picture = isPicture(layers, t) && isVisible(layers, t),
      audible = !item.image && isAudible(layers, t)
    if (!picture && !audible) continue
    out.push({
      id: t.id, file: item.file, url: '', kind: item.image ? 'image' : item.kind === 'audio' ? 'audio' : 'video', start: t.start, end: layerEnd(t),
      from: t.from, to: t.to, speed: t.speed ?? 1, gain: t.gain, fade: t.fade, look: t.look, picture, audible, primary: false,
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
  if (p && !n.file && p.url !== n.url) {
    release(n.id)
    p = undefined
  }
  if (!p) {
    const el = document.createElement(n.kind === 'audio' ? 'audio' : 'video')
    el.preload = 'auto'
    if (el instanceof HTMLVideoElement) el.playsInline = true
    const url = n.file ? URL.createObjectURL(n.file) : n.url
    el.src = url
    el.onseeked = el.onloadeddata = () => draw()
    el.onerror = () => emit('error', 'Preview unavailable for this media. Try H.264 MP4, or convert the file.')
    p = { el, url, own: !!n.file, used: now }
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
    if (audible) connect(p)
    const s = settingsAt(n as unknown as Sound, Math.max(position, n.start))
    if (p.strip) {
      if (p.strip instanceof AudioWorkletNode) p.strip.port.postMessage(s)
      else p.gain!.gain.value = s.gain
    } else el.volume = Math.max(0, Math.min(1, s.gain))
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
    const cut = layers.library.get(layers.tracks.find((t) => t.id === id.slice(0, -CUT.length))?.look?.s?.cut ?? '')?.image
    if (cut) return { image: cut, w: cut.width, h: cut.height }
  }
  const clip = seq.clips.find((c) => c.id === id)
  const image = clip?.kind === 'image' ? still(clip.url) : clip ? undefined : layers.library.get(layers.tracks.find((t) => t.id === id)?.assetId ?? '')?.image
  if (image) return { image, w: image.width, h: image.height }
  const el = players.get(id)?.el
  if (el instanceof HTMLVideoElement && el.readyState >= 2 && el.videoWidth) return { image: el, w: el.videoWidth, h: el.videoHeight }
}
/** Current undecorated picture of one clip or layer. */
export const frameOf = (id: string) => frames(id)
const wave = new Float32Array(2048)
/** Samples behind the sound pictures: live while playing, decoded for the playhead while paused. */
let heard = new Float32Array(WINDOW),
  heardFor = '',
  hearing = new AbortController()
async function hear() {
  const key = [position, JSON.stringify(seq.clips.map((c) => [c.at, c.look])), JSON.stringify(layers.tracks)].join()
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
function compose() {
  const canvas = monitorCanvas()
  if (!canvas) return
  const box = canvas.parentElement!
  const fit = Math.min(box.clientWidth / seq.width, box.clientHeight / seq.height) * Math.min(2, devicePixelRatio)
  const k = Math.min(1, Math.max(0.05, fit), (eco ? 640 : 1440) / Math.max(seq.width, seq.height))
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
/** Compose on the next animation frame once the needed pictures are decoded. */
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
  // Playback never waits long for the sound device; it may be missing entirely.
  starting ??= startSound().catch(() => {})
  await Promise.race([starting, new Promise((r) => setTimeout(r, 400))])
  starting = undefined
  if (!playing) return
  last = performance.now()
  stalledSince = 0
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
  const ids = new Set([...seq.clips.map((c) => c.id), ...layers.tracks.flatMap((t) => [t.id, t.id + CUT])])
  for (const id of [...players.keys()]) if (!ids.has(id)) release(id)
  draw()
}
export function resetMonitor() {
  playing = false
  cancelAnimationFrame(loopId)
  for (const id of [...players.keys()]) release(id)
  for (const image of stills.values()) if (image !== 'loading') image.close()
  stills.clear()
  seq = EMPTY
  position = 0
  range = null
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
  own.render(canvas.getContext('2d', { alpha: false })!, seq, layers, position, frames, { heard: sound, paused: true })
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, type))
  own.close()
  if (!blob) throw Error('Could not capture this frame.')
  return blob
}
addEventListener('resize', () => draw())
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) draw()
})
document.fonts.addEventListener('loadingdone', () => draw())
