// Everything a command can do on the media side. Results go back as events.
import { descriptors, eachBlock, HOP, levels, onsets } from './analyze'
import { emit, toast } from './bus'
import { el, num } from './controls'
import { beats, Loudness, matchGain, sceneCuts, silences } from './dsp'
import { job, sheet } from './jobs'
import { apart } from './nest'
import { addFile, freeLane, isVideoLane, layers, layerSpan, type Layer } from './layers'
import type { Look } from './look'
import { putKey } from './look'
import { sourceAt, timeOf } from './warp'
import { frameOf, grab, sequence } from './monitor'
import { palette } from './palette'
import { remember } from './save'
import { CueTarget, LayerTarget, target } from './target'

export interface Context {
  kind: string
  id: string
  position: number
  total: number
  clip: { id: string; source: number; start: number; end: number; muted: boolean; speed?: number; look?: Look | null } | null
  clipAt: number
  sourceTime: number
  url: string | null
  name: string | null
  sourceKind: string | null
  width: number
  height: number
  fps: number
  range: [number, number] | null
  /** Timeline markers in ms. */
  markers?: number[]
}
export type Pages = Map<string, { url: string; name: string; width: number; height: number }>
type Handler = (c: Context, files: Map<string, File>, pages: Pages) => unknown
/** Feature modules add their commands here. */
export const extra: Record<string, Handler> = {}

export function save(blob: Blob, name: string) {
  const a = el('a')
  a.href = remember(blob)
  a.download = name
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 60000)
}
const clipFile = (c: Context, files: Map<string, File>) => {
  const file = c.url && files.get(c.url)
  if (!c.clip || !file) throw Error('Select a clip on the main track first.')
  return { clip: c.clip, file, speed: c.clip.speed ?? 1 }
}
/** The sound someone most likely means: the selected layer, else the longest one. */
export function soundLayer(): Layer | undefined {
  const t = target()
  if (t instanceof LayerTarget && layers.library.get(t.layer.assetId)?.kind === 'audio') return t.layer
  return layers.tracks
    .filter((x) => !x.panel && layers.library.get(x.assetId)?.kind === 'audio')
    .sort((a, b) => layerSpan(b) - layerSpan(a))[0]
}
export function addLayer(fields: Partial<Layer>, position: number, length = 5000) {
  const layer: Layer = {
    id: crypto.randomUUID(), assetId: '', start: Math.round(position), from: 0, to: length, gain: 0, panel: '', locked: false,
    x: 50, y: 50, width: 40, opacity: 1, fade: 0, lane: 0, ...fields,
  }
  layer.lane = freeLane(layers, !isVideoLane(layers, layer), layer.start, layer.start + layerSpan(layer))
  layers.tracks.push(layer)
  emit('edit')
  emit('select', { kind: 'layer', id: layer.id })
  return layer
}
const handlers: Record<string, Handler> = {
  palette: (c) => palette((c as unknown as { commands: Parameters<typeof palette>[0] }).commands),
  toast: () => {},
  async still() {
    save(await grab(), 'frame.png')
    toast('Frame saved as a picture')
  },
  async fullscreen() {
    const stage = document.querySelector('#stage')
    if (document.fullscreenElement) await document.exitFullscreen()
    else await stage?.requestFullscreen?.()
  },
  unnest() {
    const t = target()
    if (!(t instanceof LayerTarget) || t.layer.gen !== 'nest') return
    if (t.layer.locked) throw Error('This item is locked. Unlock it to edit.')
    const made = apart(layers, t.layer), top = Math.max(0, ...made.map((x) => x.lane ?? 0)), base = t.layer.lane ?? 0
    // What lies above moves up, so that the order stays.
    if (made.some((x) => (x.lane ?? 0) !== base)) for (const x of layers.tracks) if (x !== t.layer && isVideoLane(layers, x) && !x.panel && (x.lane ?? 0) > base) x.lane = Math.min(63, (x.lane ?? 0) + top - base)
    layers.tracks = layers.tracks.flatMap((x) => (x === t.layer || x.id === t.layer.id ? made.map((m) => ({ ...m, lane: Math.min(63, m.lane ?? 0) })) : [x]))
    emit('edit')
    toast(`${made.length} layers`)
  },
  'edit-text': () => document.querySelector<HTMLTextAreaElement>('#inspector textarea')?.focus(),
  'style-all'() {
    const t = target()
    if (!(t instanceof CueTarget)) return
    const { id, text, startMs, endMs, ...style } = t.cue
    for (const cue of sequence().cues)
      if (cue.id !== id && cue.kind === t.cue.kind && !layers.locked.includes(cue.id)) emit('cue', { cue: { ...cue, ...structuredClone(style) }, tag: 'style-all' })
    toast('Style applied to every ' + (t.cue.kind === 'title' ? 'title' : 'caption'))
  },
  async detach(c, files) {
    const { clip, file, speed } = clipFile(c, files)
    const id = crypto.randomUUID()
    const layer = await addFile(layers, file, 'audio', c.clipAt, id)
    if (!layer) return
    Object.assign(layer, { from: clip.start, to: clip.end, link: clip.id, sync: true, ...(speed !== 1 ? { speed } : {}) })
    layer.lane = 0
    if (clip.look?.k?.speed) layer.look = { k: { speed: structuredClone(clip.look.k.speed) } }
    layers.tracks.pop()
    layer.lane = freeLane(layers, true, layer.start, layer.start + layerSpan(layer))
    layers.tracks.push(layer)
    emit('clip', { id: clip.id, muted: true })
    emit('edit')
  },
  async freeze(c) {
    const frame = c.clip && frameOf(c.clip.id)
    if (!frame) throw Error('Move the playhead onto a video clip first.')
    const canvas = el('canvas')
    canvas.width = frame.w
    canvas.height = frame.h
    canvas.getContext('2d')!.drawImage(frame.image, 0, 0)
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'))
    if (blob) await addSource(new File([blob], 'Freeze frame.png', { type: 'image/png' }), { insert: true, length: 2000 })
  },
  async 'lift-to-overlay'(c, files) {
    const { clip, file, speed } = clipFile(c, files)
    const layer = await addFile(layers, file, 'overlay', c.clipAt)
    if (!layer) return
    Object.assign(layer, { from: c.sourceKind === 'image' ? 0 : clip.start, to: c.sourceKind === 'image' ? clip.end - clip.start : clip.end, width: 100, gain: clip.muted ? 0 : 1 })
    if (speed !== 1) layer.speed = speed
    if (clip.look) layer.look = structuredClone(clip.look)
    emit('cmd', 'lift')
    emit('select', { kind: 'layer', id: layer.id })
  },
  async scenes(c, files) {
    const { clip, file, speed } = clipFile(c, files)
    const fps = 8
    const found = await job('Looking for scene changes…', async (j) => sceneCuts(await descriptors(file, clip.start, clip.end, fps, j.signal, j.report)))
    if (!found) return
    if (!found.length) return toast('No scene changes found in this clip')
    emit('splits', found.map((i) => Math.round(c.clipAt + (i / fps) * 1000 / speed)))
    toast(found.length + (found.length === 1 ? ' cut added' : ' cuts added'))
  },
  silence: (c, files) => silenceDialog(c, files),
  async beats(c, files) {
    const layer = soundLayer()
    let file: File, start: number, from: number, to: number, speed: number
    if (layer) ({ start, from, to, speed = 1 } = layer), (file = layers.library.get(layer.assetId)!.file)
    else {
      const clip = clipFile(c, files)
      ;({ file, speed } = clip)
      start = c.clipAt
      from = clip.clip.start
      to = clip.clip.end
    }
    const found = await job('Listening for the beat…', async (j) => beats(await onsets(file, from, to, j.signal), HOP))
    if (!found) return
    if (found.times.length < 2) return toast('No steady beat found')
    const step = Math.max(1, Math.ceil(found.times.length / 480))
    const markers = found.times
      .filter((_, i) => i % step === 0)
      .map((t, i) => ({ id: crypto.randomUUID(), atMs: Math.round(start + t / speed), label: 'Beat ' + (i + 1) }))
      .filter((m) => !c.total || m.atMs <= c.total)
    emit('markers', { markers, prefix: 'Beat ' })
    toast(`${Math.round(found.bpm)} BPM. Markers added; cuts and layers now snap to them.`)
  },
  async loudness(c, files) {
    const t = target()
    const layer = t instanceof LayerTarget ? t.layer : undefined
    const { file, from, to } = layer
      ? { file: layers.library.get(layer.assetId)!.file, from: layer.from, to: layer.to }
      : (({ clip, file }) => ({ file, from: clip.start, to: clip.end }))(clipFile(c, files))
    const meter = await job('Measuring loudness…', async (j) => {
      const m = new Loudness()
      await eachBlock(file, from, to, j.signal, (L, R, ms) => {
        m.push(L, R)
        j.report((ms - from) / (to - from))
      })
      return m
    })
    if (!meter) return
    const now = meter.integrated()
    if (!Number.isFinite(now)) throw Error('This is silent, so there is nothing to match.')
    const gain = matchGain(now, meter.peakDb())
    target().set('volume', Math.max(1, Math.min(400, Math.round(100 * 10 ** (gain / 20)))), '')
    toast(`Was ${now.toFixed(1)} LUFS, now about ${(now + gain).toFixed(1)}`)
  },
  duck: (c, files) => duck(c, files),
}
async function silenceDialog(c: Context, files: Map<string, File>) {
  const { clip, file, speed } = clipFile(c, files)
  const list = await job('Listening for pauses…', (j) => levels(file, clip.start, clip.end, j.signal))
  if (!list) return
  // Start halfway between the room noise and the speech in this recording.
  const sorted = list.slice().sort((a, b) => a - b)
  const quiet = sorted[Math.floor(sorted.length * 0.1)],
    loud = sorted[Math.floor(sorted.length * 0.85)]
  const o = { threshold: Math.round(Math.max(-60, Math.min(-18, quiet + (loud - quiet) * 0.45))), min: 500, pad: 120 }
  await sheet('Remove silent parts', (body, close) => {
    const info = el('p'),
      canvas = el('canvas', '', 'levels')
    canvas.width = 560
    canvas.height = 90
    let ranges: [number, number][] = []
    const update = () => {
      ranges = silences(list, HOP, o)
      const total = ranges.reduce((s, [a, b]) => s + b - a, 0)
      info.textContent = ranges.length ? `${ranges.length} pauses, ${(total / 1000 / speed).toFixed(1)} seconds shorter.` : 'No pauses match these settings.'
      const ctx = canvas.getContext('2d')!
      ctx.clearRect(0, 0, 560, 90)
      ctx.fillStyle = '#ffffff30'
      const all = list.length * HOP
      for (const [a, b] of ranges) ctx.fillRect((a / all) * 560, 0, ((b - a) / all) * 560, 90)
      ctx.fillStyle = '#e7e7e9'
      for (let x = 0; x < 560; x++) {
        const v = Math.max(-70, ...list.slice(Math.floor((x / 560) * list.length), Math.floor(((x + 1) / 560) * list.length) + 1))
        ctx.fillRect(x, 90 - ((v + 70) / 70) * 90, 1, ((v + 70) / 70) * 90)
      }
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 90 - ((o.threshold + 70) / 70) * 90, 560, 1)
      go.disabled = !ranges.length
    }
    const go = el('button', 'Remove them', 'primary')
    go.onclick = () => {
      emit('extract', ranges.map(([a, b]) => [Math.round(c.clipAt + a / speed), Math.round(c.clipAt + b / speed)]))
      close()
    }
    const live = (field: HTMLElement) => field
    body.append(
      el('p', 'Highlighted parts are quiet and will be cut out. Music, overlays and captions follow when “Follow cuts” is on.'),
      canvas,
      live(num('Quieter than (dB)', o.threshold, -70, -5, (v) => ((o.threshold = v), update()))),
      live(num('Longer than (ms)', o.min, 150, 10000, (v) => ((o.min = v), update()), 50)),
      live(num('Keep around speech (ms)', o.pad, 0, 2000, (v) => ((o.pad = v), update()), 10)),
      info,
      go,
    )
    update()
  })
}
/** Lower the selected music wherever someone is speaking. */
/** Where somebody speaks, in timeline time. Listens to everything with sound that `skip` does not leave out. */
export async function speechSpans(files: Map<string, File>, skip: (t: Layer) => boolean) {
  const seq = sequence()
  const speech: { file: File; from: number; to: number; at: number; speed: number; look?: Look | null }[] = []
  for (const clip of seq.clips) if (clip.kind === 'video' && !clip.muted && files.has(clip.url)) speech.push({ file: files.get(clip.url)!, from: clip.from, to: clip.to, at: clip.at, speed: clip.speed, look: clip.look })
  for (const t of layers.tracks) {
    const item = layers.library.get(t.assetId)
    if (!skip(t) && !t.muted && !t.look?.s?.sfx && !t.panel && item?.kind === 'audio') speech.push({ file: item.file, from: t.from, to: t.to, at: t.start, speed: t.speed ?? 1, look: t.look })
  }
  return job('Finding speech…', async (j) => {
    const out: [number, number][] = []
    for (const [i, s] of speech.entries()) {
      j.report(i / speech.length)
      let list: number[]
      try {
        list = await levels(s.file, s.from, s.to, j.signal)
      } catch {
        if (j.signal.aborted) throw Error()
        continue
      }
      let from = 0
      const add = (a: number, b: number) => b - a > 150 && out.push([s.at + timeOf(s, s.from + a), s.at + timeOf(s, s.from + b)])
      for (const [a, b] of silences(list, HOP, { threshold: -42, min: 450, pad: 0 })) {
        add(from, a)
        from = b
      }
      add(from, s.to - s.from)
    }
    return out.sort((a, b) => a[0] - b[0])
  })
}
async function duck(c: Context, files: Map<string, File>) {
  const music = soundLayer()
  if (!music) throw Error('Add music to an audio track first.')
  const spans = await speechSpans(files, (t) => t === music)
  if (!spans) return
  if (!spans.length) return toast('No speech found to duck under')
  const joined: [number, number][] = []
  for (const [a, b] of spans) {
    const last = joined[joined.length - 1]
    if (last && a - last[1] < 700) last[1] = Math.max(last[1], b)
    else joined.push([a, b])
  }
  const full = music.gain * 100,
    low = Math.max(1, full * 0.22)
  const look = structuredClone(music.look ?? {}) as Look
  if (look.k) delete look.k.volume
  const at = (ms: number) => sourceAt(music, ms - music.start)
  for (const [a, b] of joined) {
    if (b < music.start || a > music.start + layerSpan(music)) continue
    for (const [ms, v] of [[a - 350, full], [a, low], [b, low], [b + 600, full]]) putKey(look, 'volume', Math.max(music.from, at(ms)), v, 'smooth')
  }
  if (!look.k?.volume) return toast('No speech overlaps this music')
  music.look = look
  emit('edit')
  toast('Music now dips under ' + joined.length + (joined.length === 1 ? ' part' : ' parts') + ' with speech')
}
/** Hand a new media file to the editor. */
export async function addSource(file: File, how: { insert?: boolean; append?: boolean; replace?: string; length?: number; /** Keep the clip as it is and only change its footage. */ swap?: { speed?: number; look?: Look }; part?: [number, number] }) {
  const { probe } = await import('./media')
  const source = JSON.parse(await probe(file))
  if (how.length) source.duration = how.length
  emit('source', { source, insert: !!how.insert, append: !!how.append, replace: how.replace ?? null, swap: how.swap, part: how.part })
  return source
}
let settle: (name: string, c: Context) => Promise<boolean> = async () => false
/** Finds something to work on before a tool starts, see bin.ts. */
export const useSettle = (fn: typeof settle) => (settle = fn)
export async function action(name: string, c: Context, files: Map<string, File>, pages: Pages) {
  if (name === 'toast') return toast(String(c))
  const run = handlers[name] ?? extra[name]
  if (!run) return emit('error', 'Unknown command: ' + name)
  try {
    if (await settle(name, c)) return
    await run(c, files, pages)
  } catch (error) {
    emit('error', String((error as Error)?.message ?? error))
  }
}
