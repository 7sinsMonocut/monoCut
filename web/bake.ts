// Renders a new source file from part of an old one.
import {
  AudioBufferSource, BufferTarget, canEncodeAudio, canEncodeVideo, CanvasSink, CanvasSource, Mp4OutputFormat, Output, WebMOutputFormat, type AudioCodec,
} from 'mediabunny'
import { rate, Reader } from './audio'
import type { Job } from './jobs'
import { openInput } from './layers'

/** The same range played backwards, picture and sound. */
export async function reverse(file: File, from: number, to: number, { signal, report }: Job) {
  if (to - from > 10 * 60000) throw Error('Reverse works on clips up to 10 minutes. Split the clip first.')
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
    const bitrate = Math.min(24e6, Math.max(2e6, width * height * fps * 0.12))
    const size = { width, height, bitrate, frameRate: fps }
    const mp4 = await canEncodeVideo('avc', size)
    const codec = mp4 ? 'avc' : (await canEncodeVideo('vp9', size)) ? 'vp9' : 'vp8'
    const target = new BufferTarget()
    output = new Output({ format: mp4 ? new Mp4OutputFormat() : new WebMOutputFormat(), target })
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d', { alpha: false })!
    const picture = new CanvasSource(canvas, { codec, bitrate })
    output.addVideoTrack(picture, { frameRate: fps })
    const audio = await input.getPrimaryAudioTrack()
    let sound: AudioBufferSource | undefined
    if (audio && (await audio.canDecode())) {
      const options = { numberOfChannels: 2, sampleRate: rate, bitrate: 192000 }
      let chosen: AudioCodec | undefined
      for (const name of (mp4 ? ['aac', 'opus'] : ['opus']) as AudioCodec[]) if (!chosen && (await canEncodeAudio(name, options))) chosen = name
      if (chosen) output.addAudioTrack((sound = new AudioBufferSource({ codec: chosen, bitrate: 192000 })))
    }
    await output.start()
    const origin = await video.getFirstTimestamp()
    const total = Math.max(1, Math.round(((to - from) / 1000) * fps))
    const sink = new CanvasSink(video, { width, height, fit: 'fill' })
    // Hold one short run of frames at a time, bounded by pixels in memory.
    const run = Math.max(4, Math.min(48, Math.floor(6e7 / (width * height))))
    let out = 0
    for (let end = total; end > 0; end -= run) {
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
      L.reverse()
      R.reverse()
      for (let i = 0; i < n; i += rate) {
        signal.throwIfAborted()
        const block = new AudioBuffer({ numberOfChannels: 2, sampleRate: rate, length: Math.min(rate, n - i) })
        block.copyToChannel(L.subarray(i, i + rate), 0)
        block.copyToChannel(R.subarray(i, i + rate), 1)
        await sound.add(block)
      }
    }
    await output.finalize()
    return new File([target.buffer!], file.name.replace(/\.[^.]+$/, '') + ' reversed.' + (mp4 ? 'mp4' : 'webm'), { type: mp4 ? 'video/mp4' : 'video/webm' })
  } catch (error) {
    if (output?.state === 'started') await output.cancel()
    throw error
  } finally {
    input.dispose()
  }
}
