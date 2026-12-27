// The editor sends immutable source ranges. Decode only those ranges, on demand.
import {
  Input, BlobSource, MP4, QTFF, WEBM, MATROSKA, Output, Mp4OutputFormat,
  WebMOutputFormat, BufferTarget, CanvasSink, CanvasSource, AudioBufferSink,
  AudioBufferSource, canEncodeVideo, canEncodeAudio, type InputAudioTrack,
} from 'mediabunny'

interface Cut { source: number; start: number; end: number; muted: boolean }
interface TextCue { text: string; startMs: number; endMs: number; kind: 'title' | 'subtitle'; fontSize: number; fontFamily: string }
interface Plan {
  urls: string[]
  clips: Cut[]
  textCues: TextCue[]
  width: number
  height: number
  settings: { format: 'webm' | 'mp4'; fps: number; mbps: number; eco: boolean }
}

const rate = 48000

// Keep silent clips, gaps and mixed input rates aligned to the same output clock.
// Process a quarter second at a time instead of allocating a project-sized buffer.
async function* audioBlocks(track: InputAudioTrack | null, from: number, duration: number) {
  const stream = track && new AudioBufferSink(track).buffers(from, from + duration)
  let part = (await stream?.next())?.value
  const total = Math.round(duration * rate)
  const step = rate / 4
  try {
    for (let base = 0; base < total; base += step) {
      const length = Math.min(step, total - base)
      const block = new AudioBuffer({ numberOfChannels: 2, sampleRate: rate, length })
      while (part) {
        const { buffer, timestamp } = part
        const start = Math.round((timestamp - from) * rate) - base
        if (start >= length) break
        const stop = start + Math.round(buffer.length * rate / buffer.sampleRate)
        for (let c = 0; c < 2; c++) {
          const src = buffer.getChannelData(Math.min(c, buffer.numberOfChannels - 1))
          const dst = block.getChannelData(c)
          for (let j = Math.max(0, start); j < Math.min(stop, length); j++) {
            const x = (j - start) * buffer.sampleRate / rate
            const k = Math.min(Math.floor(x), src.length - 1)
            dst[j] = src[k] + (x - k) * (src[Math.min(k + 1, src.length - 1)] - src[k])
          }
        }
        if (stop > length) break
        part = (await stream!.next()).value
      }
      yield block
    }
  } finally {
    await stream?.return(undefined)
  }
}

export async function encode(plan: Plan, files: Map<string, File>, signal: AbortSignal) {
  const { width, height, clips, settings: { format, fps, mbps, eco } } = plan
  if (!window.isSecureContext || !('VideoEncoder' in window)) {
    throw Error('Video export needs WebCodecs. Use an updated browser or system WebView with WebCodecs.')
  }
  const inputs = new Map<number, Input>()
  const input = (id: number) => {
    if (!inputs.has(id)) {
      const file = files.get(plan.urls[id])
      if (!file) throw Error('Missing media. Import your files again.')
      inputs.set(id, new Input({ formats: [MP4, QTFF, WEBM, MATROSKA], source: new BlobSource(file) }))
    }
    return inputs.get(id)!
  }
  const mp4 = format === 'mp4'
  const target = new BufferTarget()
  const output = new Output({ format: mp4 ? new Mp4OutputFormat() : new WebMOutputFormat(), target })
  try {
    const bitrate = mbps * 1_000_000
    const size = { width, height, bitrate, frameRate: fps }
    const codec = mp4 ? 'avc' : eco && await canEncodeVideo('vp8', size) ? 'vp8' : await canEncodeVideo('vp9', size) ? 'vp9' : 'vp8'
    if (!await canEncodeVideo(codec, size)) {
      throw Error('Video encoder unavailable. Try a smaller size or switch format.')
    }
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d', { alpha: false })!
    const sortedCues = [...(plan.textCues || [])].sort((a,b) => a.startMs - b.startMs)
    let nextCue = 0
    let activeCues: TextCue[] = []
    const video = new CanvasSource(canvas, { codec, bitrate })
    output.addVideoTrack(video, { frameRate: fps })
    let audio: AudioBufferSource | undefined
    for (const clip of clips) {
      if (!clip.muted && await input(clip.source).getPrimaryAudioTrack()) {
        const codec = mp4 ? 'aac' : 'opus'
        if (!await canEncodeAudio(codec, { numberOfChannels: 2, sampleRate: rate, bitrate: 128000 })) {
          throw Error('Audio encoder unavailable. Try WebM, or mute all clips for silent export.')
        }
        audio = new AudioBufferSource({ codec, bitrate: 128000 })
        output.addAudioTrack(audio)
        break
      }
    }
    await output.start()
    const total = clips.reduce((sum, c) => sum + c.end - c.start, 0)
    const progress = document.querySelector('progress')
    let elapsed = 0
    for (const clip of clips) {
      signal.throwIfAborted()
      const file = input(clip.source)
      const track = await file.getPrimaryVideoTrack()
      if (!track || !await track.canDecode()) throw Error('Cannot decode video. Try an H.264 MP4 or VP9 WebM source.')
      const sound = clip.muted ? null : await file.getPrimaryAudioTrack()
      if (sound && !await sound.canDecode()) throw Error('Cannot decode this audio. Mute the clip to export without it.')
      const duration = clip.end - clip.start
      const from = clip.start / 1000
      const first = await track.getFirstTimestamp()
      const sink = new CanvasSink(track, { width, height, fit: 'contain', poolSize: 2 })
      const startFrame = Math.ceil(elapsed * fps / 1000)
      const endFrame = Math.ceil((elapsed + duration) * fps / 1000)
      function* times() {
        for (let i = startFrame; i < endFrame; i++) {
          yield Math.max(first, from + i / fps - elapsed / 1000)
        }
      }
      const blocks = audioBlocks(sound, from, duration / 1000)
      let audioEnd = elapsed / 1000
      let frame = startFrame
      try {
        for await (const picture of sink.canvasesAtTimestamps(times())) {
          signal.throwIfAborted()
          if (!picture) throw Error('No decodable picture at this cut. Try trimming the clip.')
          const at = frame++ / fps
          ctx.drawImage(picture.canvas, 0, 0)
          while (nextCue < sortedCues.length && sortedCues[nextCue].startMs <= at * 1000) {
            activeCues.push(sortedCues[nextCue++])
          }
          activeCues = activeCues.filter(cue => cue.endMs > at * 1000)
          for (const cue of activeCues) {
            const size = Math.max(12, Math.min(cue.fontSize * height / 540, height / 5))
            ctx.font = `600 ${size}px ${cue.fontFamily || 'sans-serif'}`
            ctx.textAlign = 'center'
            ctx.textBaseline = 'middle'
            ctx.lineWidth = Math.max(3, size / 7)
            ctx.strokeStyle = '#000'
            ctx.fillStyle = '#fff'
            ctx.shadowColor = '#000'
            ctx.shadowBlur = size / 5
            const lines = wrapCue(ctx,cue.text,width*.9)
            const base = cue.kind === 'title' ? height * .38 : height * .84
            const first = base - (lines.length - 1) * size * .62
            lines.forEach((line,index) => {
              const y = first + index * size * 1.24
              ctx.strokeText(line,width/2,y,width*.9)
              ctx.fillText(line,width/2,y,width*.9)
            })
            ctx.shadowBlur = 0
          }
          await video.add(at, Math.min(1 / fps, total / 1000 - at))
          if (audio && audioEnd <= at) {
            const block = (await blocks.next()).value
            if (block) {
              await audio.add(block)
              audioEnd += block.duration
            }
          }
          if (progress && frame % 5 === 0) progress.value = at * 1000 / total
        }
        if (audio) for await (const block of blocks) {
          signal.throwIfAborted()
          await audio.add(block)
        }
      } finally {
        await blocks.return(undefined)
      }
      elapsed += duration
    }
    signal.throwIfAborted()
    await output.finalize()
    signal.throwIfAborted()
    return new Blob([target.buffer!], { type: 'video/' + format })
  } catch (err) {
    if (output.state === 'started') await output.cancel()
    throw err
  } finally {
    for (const item of inputs.values()) item.dispose()
  }
}

function wrapCue(ctx: CanvasRenderingContext2D, text: string, maxWidth: number) {
  const output: string[] = []
  for (const paragraph of text.split('\n')) {
    let line = ''
    for (const word of paragraph.split(/\s+/)) {
      const candidate = line ? line + ' ' + word : word
      if (line && ctx.measureText(candidate).width > maxWidth) {
        output.push(line)
        line = word
      } else line = candidate
    }
    output.push(line)
  }
  return output
}
