// Renders a new source file from part of an old one.
import { soundCodec } from './codec'
import {
  AudioBufferSource, BufferTarget, canEncodeVideo, CanvasSink, CanvasSource, Mp4OutputFormat, Output, WebMOutputFormat,
} from 'mediabunny'
import { rate, Reader } from './audio'
import type { Job } from './jobs'
import { openInput } from './layers'

/** The same range played backwards, picture and sound. */
export const reverse = (file: File, from: number, to: number, job: Job) => bake(file, from, to, job, 0)
/** The same range with `times` as many frames. Those in between are a mix of their two neighbors. */
export const mixed = (file: File, from: number, to: number, times: number, job: Job) => bake(file, from, to, job, times)
/** Sound played backwards, as a WAV file. */
export async function reverseSound(file: File, from: number, to: number, { signal }: Job) {
  if (to - from > 20 * 60000) throw Error('Reverse works on sound up to 20 minutes. Split it first.')
  const input = openInput(file)
  try {
    const track = await input.getPrimaryAudioTrack()
    if (!track || !(await track.canDecode())) throw Error('This sound cannot be decoded here.')
    const n = Math.max(1, Math.round(((to - from) / 1000) * rate)),
      L = new Float32Array(n),
      R = new Float32Array(n),
      reader = new Reader(track, from, to)
    await reader.read(L, R, signal)
    await reader.close()
    const out = new DataView(new ArrayBuffer(44 + n * 4)),
      words = (at: number, s: string) => [...s].forEach((c, i) => out.setUint8(at + i, c.charCodeAt(0)))
    words(0, 'RIFF')
    out.setUint32(4, 36 + n * 4, true)
    words(8, 'WAVEfmt ')
    out.setUint32(16, 16, true)
    out.setUint16(20, 1, true)
    out.setUint16(22, 2, true)
    out.setUint32(24, rate, true)
    out.setUint32(28, rate * 4, true)
    out.setUint16(32, 4, true)
    out.setUint16(34, 16, true)
    words(36, 'data')
    out.setUint32(40, n * 4, true)
    const at = (v: number) => Math.round(Math.max(-1, Math.min(1, v)) * 32767)
    for (let i = 0; i < n; i++) {
      out.setInt16(44 + i * 4, at(L[n - 1 - i]), true)
      out.setInt16(46 + i * 4, at(R[n - 1 - i]), true)
    }
    return new File([out], file.name.replace(/\.[^.]+$/, '') + ' reversed.wav', { type: 'audio/wav' })
  } finally {
    input.dispose()
  }
}
/** Pictures per second of a video. */
export async function frameRate(file: File) {
  const input = openInput(file)
  try {
    const video = await input.getPrimaryVideoTrack()
    return video ? Math.max(1, Math.min(240, (await video.computePacketStats(120)).averagePacketRate || 30)) : 0
  } finally {
    input.dispose()
  }
}
/** `times` is zero to play backwards, or how many frames come from each one. */
async function bake(file: File, from: number, to: number, { signal, report }: Job, times: number) {
  const backwards = !times
  if (to - from > 10 * 60000) throw Error((backwards ? 'Reverse' : 'This') + ' works on clips up to 10 minutes. Split the clip first.')
  const input = openInput(file)
  let output: Output | undefined
  try {
    const video = await input.getPrimaryVideoTrack()
    if (!video || !(await video.canDecode())) throw Error('This video cannot be decoded here.')
    const w = await video.getDisplayWidth(), h = await video.getDisplayHeight()
    const k = Math.min(1, 1920 / Math.max(w, h))
    const width = Math.round((w * k) / 2) * 2, height = Math.round((h * k) / 2) * 2
    const stats = await video.computePacketStats(120)
    const fps = Math.max(10, Math.min(60, Math.round(stats.averagePacketRate) || 30))
    const made = fps * Math.max(1, times)
    const bitrate = Math.min(40e6, Math.max(2e6, width * height * Math.min(made, 90) * 0.12))
    const size = { width, height, bitrate, frameRate: made }
    const mp4 = await canEncodeVideo('avc', size)
    const codec = mp4 ? 'avc' : (await canEncodeVideo('vp9', size)) ? 'vp9' : 'vp8'
    const target = new BufferTarget()
    output = new Output({ format: mp4 ? new Mp4OutputFormat() : new WebMOutputFormat(), target })
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d', { alpha: false })!
    const picture = new CanvasSource(canvas, { codec, bitrate })
    output.addVideoTrack(picture, { frameRate: made })
    const audio = await input.getPrimaryAudioTrack()
    let sound: AudioBufferSource | undefined
    if (audio && (await audio.canDecode())) {
      const options = { numberOfChannels: 2, sampleRate: rate, bitrate: 192000 }
      const chosen = await soundCodec(mp4, options)
      if (chosen) output.addAudioTrack((sound = new AudioBufferSource({ codec: chosen, bitrate: 192000 })))
    }
    await output.start()
    const origin = await video.getFirstTimestamp()
    const total = Math.max(1, Math.round(((to - from) / 1000) * fps))
    const sink = new CanvasSink(video, { width, height, fit: 'fill' })
    // Hold one short run of frames at a time, bounded by pixels in memory.
    const run = Math.max(4, Math.min(48, Math.floor(6e7 / (width * height))))
    let out = 0
    if (!backwards) {
      // The frame before the one that was just decoded.
      const last = document.createElement('canvas')
      last.width = width
      last.height = height
      const keep = last.getContext('2d', { alpha: false })!
      let first = true
      const put = async (next: CanvasImageSource) => {
        for (let i = 0; i < times; i++) {
          ctx.globalAlpha = 1
          ctx.drawImage(last, 0, 0)
          ctx.globalAlpha = i / times
          if (i) ctx.drawImage(next, 0, 0)
          await picture.add(out / made, 1 / made)
          out++
        }
      }
      for await (const frame of sink.canvasesAtTimestamps(Array.from({ length: total }, (_, i) => origin + from / 1000 + (i + 0.5) / fps))) {
        signal.throwIfAborted()
        if (!frame) continue
        if (!first) await put(frame.canvas)
        first = false
        keep.drawImage(frame.canvas, 0, 0)
        report((out / (total * times)) * 0.9)
      }
      if (first) throw Error('This video could not be read.')
      while (out < total * times) await put(last)
    }
    for (let end = backwards ? total : 0; end > 0; end -= run) {
      const begin = Math.max(0, end - run)
      const held: ImageBitmap[] = []
      const times = Array.from({ length: end - begin }, (_, i) => origin + from / 1000 + (begin + i + 0.5) / fps)
      for await (const frame of sink.canvasesAtTimestamps(times)) {
        signal.throwIfAborted()
        if (frame) held.push(await createImageBitmap(frame.canvas))
        else if (held.length) held.push(await createImageBitmap(held[held.length - 1]))
      }
      for (const image of held.reverse()) {
        ctx.drawImage(image, 0, 0)
        image.close()
        await picture.add(out / fps, 1 / fps)
        out++
      }
      report((out / total) * 0.9)
    }
    if (sound && audio) {
      const n = Math.round(((to - from) / 1000) * rate)
      const L = new Float32Array(n), R = new Float32Array(n)
      const reader = new Reader(audio, from, to)
      await reader.read(L, R, signal)
      await reader.close()
      if (backwards) (L.reverse(), R.reverse())
      for (let i = 0; i < n; i += rate) {
        signal.throwIfAborted()
        const block = new AudioBuffer({ numberOfChannels: 2, sampleRate: rate, length: Math.min(rate, n - i) })
        block.copyToChannel(L.subarray(i, i + rate), 0)
        block.copyToChannel(R.subarray(i, i + rate), 1)
        await sound.add(block)
      }
    }
    await output.finalize()
    return new File([target.buffer!], file.name.replace(/\.[^.]+$/, '') + (backwards ? ' reversed.' : ' smooth.') + (mp4 ? 'mp4' : 'webm'), { type: mp4 ? 'video/mp4' : 'video/webm' })
  } catch (error) {
    if (output?.state === 'started') await output.cancel()
    throw error
  } finally {
    input.dispose()
  }
}
