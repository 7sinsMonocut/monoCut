import {
  Output,
  Mp4OutputFormat,
  WebMOutputFormat,
  StreamTarget,
  BufferTarget,
  CanvasSource,
  AudioBufferSource,
  canEncodeVideo,
  canEncodeAudio,
  type Input,
} from 'mediabunny'
import {
  type Layers,
  captionsVisible,
  filterCss,
  isAudible,
  isVisible,
  layers,
  lengthOf,
  openInput,
  primaryAudible,
  primaryVisible,
  tracksFor,
} from './layers'
import type { TextCue } from './project'
import { Composite, mix, rate, visualize, type Sound, type Picture } from './mixer'
import { SceneRenderer, type Scene } from './scenes'

export interface Plan {
  urls: string[]
  kinds?: ('video' | 'image')[]
  clips: { source: number; start: number; end: number; muted: boolean }[]
  textCues: TextCue[]
  width: number
  height: number
  settings: { format: 'webm' | 'mp4'; fps: number; mbps: number; eco: boolean }
  mangaScenes?: Scene[]
}
function drawText(ctx: CanvasRenderingContext2D, c: TextCue, ms: number, karaoke: boolean) {
  const { width, height } = ctx.canvas
  const size = Math.max(10, Math.min((c.fontSize * height) / 540, height / 5))
  ctx.save()
  ctx.font = '600 ' + size + 'px ' + (c.fontFamily || 'sans-serif')
  ctx.textAlign = c.alignment
  ctx.textBaseline = 'middle'
  ctx.lineWidth = Math.max(2, size / 7)
  ctx.strokeStyle = '#000'
  ctx.lineJoin = 'round'
  const maxWidth = (width * c.maxWidth) / 100,
    x = (width * c.positionX) / 100
  const lines: string[] = []
  for (const paragraph of c.text.split('\n')) {
    let line = ''
    for (const word of paragraph.split(/\s+/)) {
      const next = line ? line + ' ' + word : word
      if (line && ctx.measureText(next).width > maxWidth) {
        lines.push(line)
        line = word
      } else line = next
    }
    lines.push(line)
  }
  const first = (height * c.positionY) / 100 - (lines.length - 1) * size * 0.62
  lines.forEach((line, i) => {
    const y = first + i * size * 1.24,
      m = Math.min(maxWidth, ctx.measureText(line).width)
    const left = c.alignment === 'left' ? x : c.alignment === 'right' ? x - m : x - m / 2
    if (c.background) {
      ctx.fillStyle = '#000b'
      ctx.fillRect(left - size * 0.15, y - size * 0.62, m + size * 0.3, size * 1.24)
    }
    if (c.outline) ctx.strokeText(line, x, y, maxWidth)
    ctx.fillStyle = c.color
    if (karaoke && c.kind === 'subtitle') {
      ctx.globalAlpha = 0.45
      ctx.fillText(line, x, y, maxWidth)
      ctx.globalAlpha = 1
      ctx.save()
      ctx.beginPath()
      ctx.rect(
        left,
        y - size,
        Math.max(0, Math.min(1, ((ms - c.startMs) / (c.endMs - c.startMs)) * lines.length - i)) * m,
        size * 2,
      )
      ctx.clip()
      ctx.fillText(line, x, y, maxWidth)
      ctx.restore()
    } else ctx.fillText(line, x, y, maxWidth)
  })
  ctx.restore()
}

export async function encode(
  plan: Plan,
  files: Map<string, File>,
  signal: AbortSignal,
  data: Layers = layers,
  previewStart?: number,
  disk?: FileSystemWritableFileStream,
) {
  if (!window.isSecureContext || !('VideoEncoder' in window))
    throw Error('Export needs a browser or WebView with WebCodecs.')
  const preview = previewStart !== undefined
  const {
    settings: { format, eco },
  } = plan
  const fps = preview ? Math.min(24, plan.settings.fps) : plan.settings.fps
  const ratio = preview ? Math.min(1, 640 / Math.max(plan.width, plan.height)) : 1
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
    ? new StreamTarget(new WritableStream({ write: (chunk) => disk.write(chunk) }), {
        chunked: true,
        chunkSize: 2 * 1024 * 1024,
      })
    : new BufferTarget()
  const output = new Output({
    format: mp4 ? new Mp4OutputFormat(disk ? { fastStart: false } : {}) : new WebMOutputFormat(),
    target,
  })
  const pages = new SceneRenderer(files)
  let compositor: Composite | undefined, blocks: ReturnType<typeof mix> | undefined
  try {
    const scenes = plan.mangaScenes ?? []
    const tracks = tracksFor(data, scenes)
    const sounds: Sound[] = [],
      pictures: Picture[] = []
    let elapsed = 0
    for (const c of plan.clips) {
      signal.throwIfAborted()
      const range = { start: elapsed, from: c.start, to: c.end, gain: 1, fade: 0 }
      const file = files.get(plan.urls[c.source])
      if (!file) throw Error('Source media unavailable. Reopen the project.')
      if (plan.kinds?.[c.source] === 'image') {
        if (primaryVisible(data)) pictures.push({ ...range, image: await createImageBitmap(file), x: 50, y: 50, width: 100, opacity: 1, primary: true })
      } else {
        const input = source(file), video = await input.getPrimaryVideoTrack()
        if (!video || !(await video.canDecode())) throw Error('Cannot decode this video. Try MP4 with H.264 video and AAC audio.')
        if (primaryVisible(data)) pictures.push({ ...range, video, x: 50, y: 50, width: 100, opacity: 1, primary: true })
        const audio = primaryAudible(data, c.muted) && (await input.getPrimaryAudioTrack())
        if (audio) sounds.push({ ...range, audio })
      }
      elapsed += c.end - c.start
    }
    for (const [z, t] of tracks.entries()) {
      signal.throwIfAborted()
      const item = data.library.get(t.assetId)!,
        input = source(item.file)
      if (item.kind === 'overlay' && isVisible(data, t)) {
        const video = await input.getPrimaryVideoTrack()
        if (!video) throw Error('Missing video layer.')
        pictures.push({ ...t, video, z: z + (t.lane ?? 0) * 1000 })
      }
      const audio = isAudible(data, t) && (await input.getPrimaryAudioTrack())
      if (audio) sounds.push({ ...t, audio })
    }
    for (const sound of sounds)
      if (!(await sound.audio.canDecode()))
        throw Error('Cannot decode audio. Mute that track or convert it to WAV.')
    const cues = captionsVisible(data) ? plan.textCues.filter((c) => !data.hidden.includes(c.id)) : []
    for (const s of scenes) {
      s.keys.sort((a, b) => a.atMs - b.atMs)
      if (data.captions && s.narration.trim())
        cues.push({
          id: s.id,
          text: s.narration,
          startMs: elapsed,
          endMs: elapsed + s.durationMs,
          kind: 'subtitle',
          fontFamily: 'system-ui',
          fontSize: 30,
          alignment: 'center',
          color: '#ffffff',
          outline: true,
          background: false,
          maxWidth: 90,
          positionX: 50,
          positionY: 87,
        })
      elapsed += s.durationMs
    }
    const total =
      elapsed ||
      Math.max(
        lengthOf(tracks),
        cues.reduce((v, c) => Math.max(v, c.endMs), 0),
      )
    if (!total) throw Error('Add a clip, caption, or audio layer first.')
    const start = Math.min(previewStart ?? 0, total - 1),
      end = preview ? Math.min(total, start + 5000) : total
    const size = { width, height, bitrate, frameRate: fps }
    const codec = mp4
      ? 'avc'
      : eco && (await canEncodeVideo('vp8', size))
        ? 'vp8'
        : (await canEncodeVideo('vp9', size))
          ? 'vp9'
          : 'vp8'
    if (!(await canEncodeVideo(codec, size)))
      throw Error('Video encoder unavailable. Try a smaller size or another format.')
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d', { alpha: false })!
    const video = new CanvasSource(canvas, { codec, bitrate })
    output.addVideoTrack(video, { frameRate: fps })
    let audio: AudioBufferSource | undefined
    if (sounds.length) {
      const codec = mp4 ? 'aac' : 'opus'
      if (!(await canEncodeAudio(codec, { numberOfChannels: 2, sampleRate: rate, bitrate: 128000 })))
        throw Error('Audio encoder unavailable. Try WebM.')
      audio = new AudioBufferSource({ codec, bitrate: 128000 })
      output.addAudioTrack(audio)
      blocks = mix(sounds, start, end, signal)
    }
    compositor = new Composite(pictures, fps, start, end)
    await output.start()
    const progress = document.querySelector('progress')
    cues.sort((a, b) => a.startMs - b.startMs)
    let cueIndex = 0,
      sceneIndex = 0,
      sceneStart = 0,
      blockTime = start - 250
    let active: TextCue[] = [],
      block: AudioBuffer | undefined
    const colorFilter = filterCss(data, height, false)
    for (let frame = 0; (frame * 1000) / fps < end - start; frame++) {
      signal.throwIfAborted()
      const ms = start + (frame * 1000) / fps
      ctx.fillStyle = '#101010'
      ctx.fillRect(0, 0, width, height)
      while (sceneIndex < scenes.length && ms >= sceneStart + scenes[sceneIndex].durationMs)
        sceneStart += scenes[sceneIndex++].durationMs
      if (scenes[sceneIndex])
        await pages.draw(ctx, scenes[sceneIndex], ms - sceneStart, scenes[sceneIndex - 1])
      await compositor.draw(ctx, frame, data.blur, colorFilter)
      if (audio && blocks && ms >= blockTime + 250) {
        block = (await blocks.next()).value || undefined
        if (block) await audio.add(block)
        blockTime += 250
      }
      if (block) visualize(ctx, block, Math.floor((ms - blockTime) * 48), data.visual)
      while (cueIndex < cues.length && cues[cueIndex].startMs <= ms) active.push(cues[cueIndex++])
      active = active.filter((c) => c.endMs > ms)
      for (const cue of active) drawText(ctx, cue, ms, data.karaoke)
      await video.add(frame / fps, Math.min(1 / fps, (end - ms) / 1000))
      if (progress && frame % 5 === 0) progress.value = (ms - start) / (end - start)
    }
    if (blocks && audio) for await (const block of blocks) await audio.add(block)
    signal.throwIfAborted()
    await output.finalize()
    return new Blob(target instanceof BufferTarget ? [target.buffer!] : [], { type: 'video/' + format })
  } catch (error) {
    if (output.state === 'started') await output.cancel()
    throw error
  } finally {
    await blocks?.return(undefined)
    await compositor?.close()
    pages.close()
    for (const item of inputs.values()) item.dispose()
  }
}
