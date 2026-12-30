import { tailOf } from './flow'
import { crowd } from './avatar'
import { hold } from './light'
import { awake } from './save'
import {
  Output, Mp4OutputFormat, WebMOutputFormat, WavOutputFormat, StreamTarget, BufferTarget, CanvasSource, CanvasSink,
  AudioBufferSource, canEncodeVideo, VideoSampleSink, VideoSampleSource, type Input, type InputVideoTrack, type VideoSample,
} from 'mediabunny'
import { Crew } from './encoders'
import { soundCodec } from './codec'
import { mix, rate } from './audio'
import { artReady } from './art'
import { CUT, Renderer, isPicture, showsSound, type Frame, type Sequence } from './draw'
import { Gif } from './gif'
import type { Film } from './native'
import { parts, stored } from './nest'
import { type Layers, isVisible, layerEnd, layers, lengthOf, openInput, primaryVisible, tracksFor } from './layers'
import { soundsOf } from './listen'
import { PROPS, text, unseen, value, type Look } from './look'
import { rateAt, sourceAt } from './warp'
import type { TextCue } from './project'
import { SceneRenderer, type Scene } from './scenes'
import { toSequence, type PlanClip } from './sequence'
import { WINDOW } from './visualize'

export interface Plan {
  urls: string[]
  kinds?: ('video' | 'image')[]
  clips: PlanClip[]
  textCues: TextCue[]
  width: number
  height: number
  settings: { format: 'webm' | 'mp4' | 'wav' | 'gif'; fps: number; mbps: number; eco: boolean; movie?: string }
  mangaScenes?: Scene[]
  /** Optional in and out points in timeline ms. */
  range?: [number, number] | null
}
interface Picture {
  id: string
  start: number
  end: number
  from: number
  /** Last source time that may be shown. */
  to: number
  /** Source time after some timeline milliseconds. */
  source: (ms: number) => number
  video?: InputVideoTrack
  image?: ImageBitmap
  /** A still that is unpacked shortly before it is shown. */
  still?: File
  max: number
}
/** Largest scale this look ever reaches, so decoding keeps enough detail. */
const largest = (look?: Look | null) => {
  const most = (name: string) => Math.max(...[value(look, name, 0), ...(look?.k?.[name]?.map((k) => k.v) ?? [])].map(Math.abs))
  return Math.max(100, (most('scale') * Math.max(most('scaleX'), most('scaleY'))) / 100) / 100
}

/** Sequential decoder pool. Each picture is decoded once, in order. */
class Decoder {
  private open = new Map<Picture, { stream?: ReturnType<CanvasSink['canvasesAtTimestamps']>; raw?: ReturnType<VideoSampleSink['samplesAtTimestamps']>; sample?: VideoSample; frame?: Frame }>()
  private waiting: Picture[]
  private now = new Map<string, Frame>()
  /** Unpacked stills with the pictures that use them. One still takes many times the size of its file. */
  private stills = new Map<File, { image: Promise<ImageBitmap>; users: Set<Picture> }>()
  /** With `raw`, pictures stay as the video chip gave them. See `untouched`. */
  constructor(pictures: Picture[], private fps: number, private origin: number, private end: number, private raw = false) {
    this.waiting = pictures.slice().sort((a, b) => a.start - b.start)
  }
  get = (id: string) => this.now.get(id)
  /** The decoded picture of this moment. Belongs to the decoder. */
  sample() {
    for (const { sample } of this.open.values()) if (sample) return sample
  }
  private unpack(t: Picture) {
    let still = this.stills.get(t.still!)
    if (!still) {
      still = { image: createImageBitmap(t.still!), users: new Set() }
      still.image.catch(() => {})
      this.stills.set(t.still!, still)
    }
    still.users.add(t)
    return still.image
  }
  private pack(t: Picture) {
    const still = t.still && this.stills.get(t.still)
    if (!still || !still.users.delete(t) || still.users.size) return
    this.stills.delete(t.still!)
    void still.image.then((image) => image.close(), () => {})
  }
  async advance(frame: number) {
    const ms = this.origin + (frame * 1000) / this.fps
    while (this.waiting.length && this.waiting[0].start <= ms) {
      const t = this.waiting.shift()!
      if (t.end <= ms) {
        this.pack(t)
        continue
      }
      const image = t.image ?? (t.still && (await this.unpack(t)))
      if (image) {
        this.open.set(t, { frame: { image, w: image.width, h: image.height } })
        continue
      }
      const video = t.video!
      const first = await video.getFirstTimestamp()
      const final = Math.max(first, (await video.computeDuration()) - 0.001)
      const { fps, origin, end } = this
      function* times() {
        for (let i = frame; origin + (i * 1000) / fps < Math.min(end, t.end); i++) {
          const source = Math.min(t.to, t.source(origin + (i * 1000) / fps - t.start))
          yield Math.min(final, first + Math.max(0, source) / 1000)
        }
      }
      if (this.raw) {
        this.open.set(t, { raw: new VideoSampleSink(video).samplesAtTimestamps(times()) })
        continue
      }
      const w = await video.getDisplayWidth(), h = await video.getDisplayHeight()
      const k = Math.min(1, t.max / Math.max(w, h))
      const sink = new CanvasSink(video, {
        poolSize: 2, alpha: true, fit: 'fill',
        width: Math.max(2, Math.round(w * k)), height: Math.max(2, Math.round(h * k)),
      })
      this.open.set(t, { stream: sink.canvasesAtTimestamps(times()) })
    }
    // The next few are unpacked while this one is on screen.
    for (const t of this.waiting.slice(0, 4)) if (t.still && t.start - ms < 20000) void this.unpack(t)
    this.now.clear()
    for (const [t, state] of this.open) {
      if (ms >= t.end) {
        await state.stream?.return(undefined)
        await state.raw?.return(undefined)
        state.sample?.close()
        this.open.delete(t)
        this.pack(t)
        continue
      }
      if (state.raw) {
        const next = (await state.raw.next()).value
        if (next) {
          state.sample?.close()
          state.sample = next
        } else if (!state.sample) throw Error('No decodable picture at this cut. Try trimming the source.')
        continue
      }
      if (state.stream) {
        const next = (await state.stream.next()).value
        // A source that ends a frame early holds its last picture.
        if (next) state.frame = { image: next.canvas, w: next.canvas.width, h: next.canvas.height }
        else if (!state.frame) throw Error('No decodable picture at this cut. Try trimming the source.')
      }
      if (state.frame) this.now.set(t.id, state.frame)
    }
  }
  async close() {
    for (const { stream, raw, sample } of this.open.values()) {
      await stream?.return(undefined)
      await raw?.return(undefined)
      sample?.close()
    }
    for (const { image } of this.stills.values()) void image.then((i) => i.close(), () => {})
    this.stills.clear()
  }
}
/**
 * Whether the finished video shows nothing but cut clips in their own size. Then every picture goes from the decoder
 * straight to the encoder: a 4K picture is 33 MB, and drawing it would copy it several times.
 */
async function untouched(seq: Sequence, data: Layers, pictures: Picture[], width: number, height: number) {
  const neutral = data.color ?? { brightness: 1, contrast: 1, saturation: 1 }
  if (!primaryVisible(data) || data.master || data.blur || data.visual !== 'off' || seq.cues.length) return false
  if (neutral.brightness !== 1 || neutral.contrast !== 1 || neutral.saturation !== 1) return false
  if (data.tracks.some((t) => !t.hidden && isPicture(data, t) && isVisible(data, t))) return false
  if (!pictures.length || pictures.length !== seq.clips.length || seq.clips.some((c) => c.kind !== 'video' || !unseen(c.look))) return false
  // One film has one description of its colors, so all sources have to agree, and HDR needs the drawing to become SDR.
  let colors = ''
  for (const video of new Set(pictures.map((p) => p.video!))) {
    if ((await video.getDisplayWidth()) !== width || (await video.getDisplayHeight()) !== height || (await video.getRotation()) || (await video.getFlip())) return false
    if ((await video.hasHighDynamicRange()) || (await video.canBeTransparent())) return false
    const { primaries, transfer, matrix, fullRange } = await video.getColorSpace(), mine = JSON.stringify([primaries, transfer, matrix, fullRange])
    if ((colors ||= mine) !== mine) return false
  }
  return true
}
export let exportNote = ''

export async function encode(
  plan: Plan,
  files: Map<string, File>,
  signal: AbortSignal,
  data: Layers = layers,
  previewStart?: number,
  disk?: FileSystemWritableFileStream,
  film?: Film,
) {
  const preview = previewStart !== undefined
  const format = preview && !['webm', 'mp4'].includes(plan.settings.format) ? 'webm' : plan.settings.format
  const sound = format === 'wav',
    gif = format === 'gif'
  exportNote = ''
  if (!sound && !gif && !film && (!window.isSecureContext || !('VideoEncoder' in window)))
    throw Error('Export needs a browser or WebView with WebCodecs.')
  const fps = Math.min(preview ? 24 : gif ? 15 : 60, plan.settings.fps)
  const longest = Math.max(plan.width, plan.height)
  const ratio = Math.min(1, (preview ? 640 : gif ? 640 : longest) / longest)
  const width = Math.max(2, Math.round((plan.width * ratio) / 2) * 2),
    height = Math.max(2, Math.round((plan.height * ratio) / 2) * 2)
  const bitrate = (preview ? 1 : plan.settings.mbps) * 1000000
  const inputs = new Map<File, Input>()
  function source(file?: File) {
    if (!file) throw Error('Source media unavailable. Reopen the project.')
    if (!inputs.has(file)) inputs.set(file, openInput(file))
    return inputs.get(file)!
  }
  const mp4 = format === 'mp4'
  // Only the caller commits the file, after a successful finalize.
  const target = disk
    ? new StreamTarget(new WritableStream({ write: (chunk) => disk.write(chunk) }), { chunked: true, chunkSize: 2 * 1024 * 1024 })
    : new BufferTarget()
  const output = gif || film
    ? undefined
    : new Output({
        format: sound ? new WavOutputFormat() : mp4 ? new Mp4OutputFormat(disk ? { fastStart: false } : {}) : new WebMOutputFormat(),
        target,
      })
  const pages = new SceneRenderer(files)
  const renderer = new Renderer()
  renderer.fine = 48
  if (!preview) hold('export', true)
  const rest = preview ? undefined : await awake()
  let crew: Crew | undefined, decoder: Decoder | undefined, blocks: ReturnType<typeof mix> | undefined
  try {
    const scenes = plan.mangaScenes ?? []
    // Panel-linked recordings start where their scene starts.
    const mixData: Layers = { ...data, tracks: tracksFor(data, scenes).map((t) => ({ ...t, panel: '' })) }
    const seq: Sequence = toSequence({ ...plan, width, height })
    if (!sound) await crowd(stored(mixData), (id) => data.library.get(id)?.model?.avatar)
    const pictures: Picture[] = []
    let elapsed = seq.total
    const showPrimary = primaryVisible(data) && !sound
    for (const [i, c] of seq.clips.entries()) {
      signal.throwIfAborted()
      const file = files.get(c.url)
      if (!file) throw Error('Source media unavailable. Reopen the project.')
      const next = seq.clips[i + 1]
      const tail = tailOf(next)
      const range = {
        id: c.id, start: c.at, end: c.at + c.dur + tail, from: c.from, to: c.to + tail * rateAt(c, c.dur), source: (ms: number) => sourceAt(c, ms),
        max: Math.max(width, height) * largest(c.look) * (text(c.look, 'fit') === 'cover' ? 1.8 : 1),
      }
      if (c.kind === 'image') {
        if (showPrimary) pictures.push({ ...range, still: file })
        continue
      }
      if (showPrimary) {
        const video = await source(file).getPrimaryVideoTrack()
        if (!video || !(await video.canDecode())) throw Error('Cannot decode this video. Try MP4 with H.264 video and AAC audio.')
        pictures.push({ ...range, video })
      }
    }
    for (const { t, lo, hi, top } of parts(mixData)) {
      signal.throwIfAborted()
      const face = t.gen === 'doll' && !sound && !t.hidden && isVisible(data, top) ? data.library.get(text(t.look, 'dollPic')) : undefined
      if (face?.kind === 'overlay' && !face.image) {
        // The head of a figure is a video.
        const start = Math.max(t.start, lo), late = start - t.start, video = await source(face.file).getPrimaryVideoTrack()
        if (video && (await video.canDecode()))
          pictures.push({ id: t.id + CUT, start, end: Math.min(layerEnd(t), hi), from: t.from, to: t.to, source: (ms: number) => sourceAt(t, ms + late), max: Math.max(width, height) * largest(t.look), video })
      }
      if (t.gen || data.library.get(t.assetId)?.kind === 'model') continue
      const item = data.library.get(t.assetId)!
      if (isPicture(data, t) && !t.hidden && isVisible(data, top) && !sound) {
        const start = Math.max(t.start, lo), late = start - t.start
        const range = {
          id: t.id, start, end: Math.min(layerEnd(t), hi), from: t.from, to: t.to, source: (ms: number) => sourceAt(t, ms + late),
          max: Math.max(width, height) * largest(t.look) * (t === top ? 1 : largest(top.look)) * Math.max(0.05, t.width / 100) * (text(t.look, 'space') ? 2.6 : 1.8),
        }
        if (item.image) pictures.push({ ...range, image: item.image })
        else {
          const video = await source(item.file).getPrimaryVideoTrack()
          if (!video) throw Error('Missing video layer.')
          pictures.push({ ...range, video })
        }
        const cut = t.look?.s?.cut ? data.library.get(t.look.s.cut) : undefined
        if (cut) {
          const by = value(t.look, 'cutFrom', 0), mask = { ...range, id: t.id + CUT, from: t.from - by, to: Math.max(1, t.to - by), source: (ms: number) => sourceAt(t, ms + late) - by }
          if (cut.image) pictures.push({ ...mask, image: cut.image })
          else {
            const video = await source(cut.file).getPrimaryVideoTrack()
            if (!video) throw Error('The mask of a layer is missing.')
            pictures.push({ ...mask, video })
          }
        }
      }
    }
    const sounds = await soundsOf(seq, mixData, files, source)
    seq.cues = plan.textCues.slice()
    for (const s of scenes) {
      s.keys.sort((a, b) => a.atMs - b.atMs)
      if (data.captions && s.narration.trim())
        seq.cues.push({
          id: s.id, text: s.narration, startMs: elapsed, endMs: elapsed + s.durationMs, kind: 'subtitle', fontFamily: 'system-ui',
          fontSize: 30, alignment: 'center', color: '#ffffff', outline: true, background: false, maxWidth: 90, positionX: 50, positionY: 87,
        })
      elapsed += s.durationMs
    }
    const total = elapsed || Math.max(lengthOf(mixData.tracks), seq.cues.reduce((v, c) => Math.max(v, c.endMs), 0))
    if (!total) throw Error('Add a clip, caption, or audio layer first.')
    const lo = preview ? Math.min(previewStart, total - 1) : Math.max(0, Math.min(plan.range?.[0] ?? 0, total - 1)),
      hi = preview ? Math.min(total, lo + 5000) : Math.max(lo + 1, Math.min(plan.range?.[1] ?? total, total))
    const began = performance.now()
    let told = 0, moved = 0
    /** Move the bar and say how much longer it takes, about once a second. */
    const report = (share: number) => {
      const now = performance.now()
      // Each step paints the page again, and with a long timeline that costs more than the video.
      if (now - moved < 250) return
      moved = now
      const bar = document.querySelector<HTMLProgressElement>('[role=dialog] progress'), text = document.querySelector('.export-left')
      if (bar) bar.value = Math.min(1, share)
      const left = ((now - began) / share) * (1 - share)
      if (!text || now - told < 1000 || now - began < 3000 || !(share > 0)) return
      told = now
      text.textContent = `${Math.floor(share * 100)}%, ${left < 55000 ? 'less than a minute' : `about ${Math.round(left / 60000)} min`} left`
    }
    if (sounds.length) blocks = mix(sounds, lo, hi, signal, mixData.mixer)
    if (sound) {
      if (!blocks) throw Error('There is no audible sound to export.')
      const track = new AudioBufferSource({ codec: 'pcm-s16' })
      output!.addAudioTrack(track)
      await output!.start()
      let at = lo
      for await (const block of blocks) {
        await track.add(block)
        at += 250
        report(Math.min(1, (at - lo) / (hi - lo)))
        // Keep the page responsive; audio mixes much faster than real time.
        if (at % 5000 < 250) await new Promise((r) => setTimeout(r))
      }
      await output!.finalize()
      return new Blob(target instanceof BufferTarget ? [target.buffer!] : [], { type: 'audio/wav' })
    }
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: gif })!
    const raw = !!output && !preview && !scenes.length && (await untouched(seq, mixData, pictures, width, height))
    let video: CanvasSource | VideoSampleSource | undefined, audio: AudioBufferSource | undefined
    if (output) {
      const size = { width, height, bitrate, frameRate: fps }
      const codec = mp4
        ? plan.settings.movie === 'hevc' && (await canEncodeVideo('hevc', size))
          ? 'hevc'
          : 'avc'
        : plan.settings.eco && (await canEncodeVideo('vp8', size))
          ? 'vp8'
          : (await canEncodeVideo('vp9', size))
            ? 'vp9'
            : 'vp8'
      if (!(await canEncodeVideo(codec, size))) throw Error('Video encoder unavailable. Try a smaller size or another format.')
      crew = codec === 'avc' && !preview ? await Crew.gather(canvas, fps, bitrate) : undefined
      if (!crew) video = raw ? new VideoSampleSource({ codec, bitrate }) : new CanvasSource(canvas, { codec, bitrate })
      output.addVideoTrack(crew?.source ?? video!, { frameRate: fps })
      if (blocks) {
        const options = { numberOfChannels: 2, sampleRate: rate, bitrate: 192000 }
        const chosen = await soundCodec(mp4, options)
        if (!chosen) throw Error('Audio encoder unavailable. Try another format.')
        if (mp4 && chosen === 'opus')
          exportNote = 'This browser has no AAC encoder, so the MP4 uses Opus sound. Some older players need AAC.'
        audio = new AudioBufferSource({ codec: chosen, bitrate: 192000 })
        output.addAudioTrack(audio)
      }
      await output.start()
    }
    if (film) {
      // The mixer runs once for the file, and again beside the pictures where they show the sound.
      for await (const block of blocks ?? []) {
        signal.throwIfAborted()
        await film.sound(block)
      }
      blocks = sounds.length && showsSound(mixData) ? mix(sounds, lo, hi, signal, mixData.mixer) : undefined
      await film.start(width, height, fps, bitrate)
    }
    const writer = gif ? new Gif(width, height) : undefined
    await artReady
    decoder = new Decoder(pictures, fps, lo, hi, raw)
    let sceneIndex = 0,
      sceneStart = seq.total,
      blockTime = lo - 250
    let block: AudioBuffer | undefined
    const heard = new Float32Array(WINDOW + 12000),
      drawn = showsSound(mixData)
    const stage = document.createElement('canvas')
    if (scenes.length) Object.assign(stage, { width, height })
    const stageCtx = stage.getContext('2d')!
    for (let frame = 0; (frame * 1000) / fps < hi - lo; frame++) {
      signal.throwIfAborted()
      const ms = lo + (frame * 1000) / fps
      while (sceneIndex < scenes.length && ms >= sceneStart + scenes[sceneIndex].durationMs) sceneStart += scenes[sceneIndex++].durationMs
      const scene = scenes[sceneIndex]
      if (scene) {
        stageCtx.clearRect(0, 0, width, height)
        await pages.draw(stageCtx, scene, ms - sceneStart, scenes[sceneIndex - 1])
      }
      await decoder.advance(frame)
      if (blocks && (audio || drawn) && ms >= blockTime + 250) {
        block = (await blocks.next()).value || undefined
        // The picture shows the sound that led up to it, so keep the end of the last block.
        heard.copyWithin(0, 12000)
        if (block) heard.set(block.getChannelData(0).subarray(0, 12000), WINDOW)
        if (block) await audio?.add(block)
        blockTime += 250
      }
      if (raw) {
        const sample = decoder.sample()
        if (!sample) throw Error('No decodable picture at this cut. Try trimming the source.')
        const time = frame / fps, length = Math.min(1 / fps, (hi - ms) / 1000)
        if (crew) {
          const picture = sample.toVideoFrame()
          try {
            await crew.add(picture, time, length)
          } finally {
            picture.close()
          }
        } else {
          const picture = sample.clone()
          picture.setTimestamp(time)
          picture.setDuration(length)
          try {
            await (video as VideoSampleSource).add(picture)
          } finally {
            picture.close()
          }
        }
        if (frame % 5 === 0) report((ms - lo) / (hi - lo))
        continue
      }
      const at = Math.max(0, Math.min(12000, Math.floor((ms - blockTime) * 48)))
      renderer.render(ctx, seq, mixData, ms, decoder.get, {
        before: () => scene && ctx.drawImage(stage, 0, 0),
        heard: block && heard.subarray(at, at + WINDOW),
      })
      if (writer) {
        writer.add(ctx.getImageData(0, 0, width, height).data, Math.round(((frame + 1) * 100) / fps) - Math.round((frame * 100) / fps))
        if (frame % 4 === 0) await new Promise((r) => setTimeout(r))
      } else if (film) await film.add(ctx.getImageData(0, 0, width, height))
      else await (crew ? crew.add(canvas, frame / fps, Math.min(1 / fps, (hi - ms) / 1000)) : (video as CanvasSource).add(frame / fps, Math.min(1 / fps, (hi - ms) / 1000)))
      if (frame % 5 === 0) report((ms - lo) / (hi - lo))
    }
    await crew?.finish()
    if (blocks && audio) for await (const rest of blocks) await audio.add(rest)
    signal.throwIfAborted()
    if (renderer.missing) exportNote = 'Pixel effects were skipped because WebGL2 is unavailable on this device.'
    if (film) {
      await film.done()
      return new Blob([])
    }
    if (writer) {
      const made = writer.finish()
      if (disk) await disk.write(made)
      return made
    }
    await output!.finalize()
    return new Blob(target instanceof BufferTarget ? [target.buffer!] : [], { type: 'video/' + format })
  } catch (error) {
    if (output?.state === 'started') await output.cancel()
    throw error
  } finally {
    if (!preview) hold('export', false)
    rest?.()
    await blocks?.return(undefined)
    crew?.close()
    await decoder?.close()
    renderer.close()
    pages.close()
    for (const item of inputs.values()) item.dispose()
  }
}
export { PROPS }
