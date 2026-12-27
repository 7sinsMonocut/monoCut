import { AudioBufferSink, type InputAudioTrack, CanvasSink, type InputVideoTrack } from 'mediabunny'
import type { Layers } from './layers'

export const rate = 48000
export interface Range {
  start: number
  from: number
  to: number
  fade: number
  gain: number
}
export interface Sound extends Range {
  audio: InputAudioTrack
}
export interface Picture extends Range {
  video?: InputVideoTrack
  image?: ImageBitmap
  x: number
  y: number
  width: number
  opacity: number
  primary?: boolean
  z?: number
}
function envelope(t: Range, ms: number) {
  return t.fade
    ? Math.max(0, Math.min(1, (ms - t.start) / t.fade, (t.start + t.to - t.from - ms) / t.fade))
    : 1
}

// One sequential decoder per audible layer. The mixer retains a single decoded
// packet per layer across block boundaries, even when input rates differ.
export async function* mix(sounds: Sound[], begin: number, end: number, signal: AbortSignal) {
  const step = rate / 4
  const active = new Map<
    Sound,
    {
      stream: ReturnType<AudioBufferSink['buffers']>
      part?: { timestamp: number; buffer: AudioBuffer }
      origin: number
    }
  >()
  const sorted = sounds.slice().sort((a, b) => a.start - b.start)
  let index = 0
  try {
    for (let base = begin * 48; base < end * 48; base += step) {
      signal.throwIfAborted()
      const length = Math.min(step, end * 48 - base)
      const block = new AudioBuffer({ numberOfChannels: 2, sampleRate: rate, length })
      while (index < sorted.length && sorted[index].start * 48 < base + length) {
        const sound = sorted[index++]
        if ((sound.start + sound.to - sound.from) * 48 <= base) continue
        const origin = (await sound.audio.getFirstTimestamp()) + (sound.from - sound.start) / 1000
        const sink = new AudioBufferSink(sound.audio)
        const stream = sink.buffers(
          Math.max(begin, sound.start) / 1000 + origin,
          (sound.start + sound.to - sound.from) / 1000 + origin,
        )
        active.set(sound, { stream, origin, part: (await stream.next()).value || undefined })
      }
      for (const [t, state] of active) {
        const finish = (t.start + t.to - t.from) * 48 - base
        while (state.part) {
          signal.throwIfAborted()
          const { buffer, timestamp } = state.part
          const first = Math.round((timestamp - state.origin) * rate) - base
          if (first >= length) break
          const stop = first + Math.round((buffer.length * rate) / buffer.sampleRate)
          const lo = Math.max(0, first, t.start * 48 - base),
            hi = Math.min(length, stop, finish)
          for (let ch = 0; ch < 2; ch++) {
            const src = buffer.getChannelData(Math.min(ch, buffer.numberOfChannels - 1)),
              dst = block.getChannelData(ch)
            for (let j = lo; j < hi; j++) {
              const x = ((j - first) * buffer.sampleRate) / rate,
                k = Math.min(Math.floor(x), src.length - 1)
              dst[j] +=
                (src[k] + (x - k) * (src[Math.min(k + 1, src.length - 1)] - src[k])) *
                t.gain *
                envelope(t, (base + j) / 48)
            }
          }
          if (stop > length) break
          state.part = (await state.stream.next()).value || undefined
        }
        if (!state.part || finish <= length) {
          await state.stream.return(undefined)
          active.delete(t)
        }
      }
      for (let ch = 0; ch < 2; ch++) {
        const d = block.getChannelData(ch)
        for (let i = 0; i < length; i++) d[i] = Math.max(-1, Math.min(1, d[i]))
      }
      yield block
    }
  } finally {
    for (const { stream } of active.values()) await stream.return(undefined)
  }
}

export class Composite {
  private streams = new Map<Picture, ReturnType<CanvasSink['canvasesAtTimestamps']>>()
  private activeImages = new Set<Picture>()
  private next = 0
  constructor(
    private pictures: Picture[],
    private fps: number,
    private origin: number,
    private end: number,
  ) {
    pictures.sort((a, b) => a.start - b.start)
  }
  async draw(ctx: CanvasRenderingContext2D, frame: number, blur: number, colorFilter = '') {
    const { width, height } = ctx.canvas
    const ms = this.origin + (frame * 1000) / this.fps
    while (this.next < this.pictures.length && this.pictures[this.next].start <= ms) {
      const t = this.pictures[this.next++]
      const end = Math.min(this.end, t.start + t.to - t.from)
      if (end <= ms) continue
      if (t.image) {
        this.activeImages.add(t)
        continue
      }
      if (!t.video) continue
      const first = await t.video.getFirstTimestamp(),
        fps = this.fps,
        origin = this.origin
      function* times() {
        for (let i = frame; origin + (i * 1000) / fps < end; i++)
          yield first + (origin + (i * 1000) / fps - t.start + t.from) / 1000
      }
      const sink = new CanvasSink(t.video, {
        poolSize: 2,
        width: Math.max(2, Math.round((width * t.width) / 100)),
        ...(t.primary ? { height, fit: 'contain' as const } : { alpha: true }),
      })
      this.streams.set(t, sink.canvasesAtTimestamps(times()))
    }
    // A primary cut starting later than an active overlay must stay behind it.
    const ordered = [...new Set([...this.streams.keys(), ...this.activeImages])].sort(
      (a, b) => Number(!!b.primary) - Number(!!a.primary) || (a.z ?? 0) - (b.z ?? 0),
    )
    for (const t of ordered) {
      const layerEnd = t.start + t.to - t.from
      if (ms >= layerEnd) {
        const stream = this.streams.get(t)
        if (stream) await stream.return(undefined)
        this.streams.delete(t); this.activeImages.delete(t)
        continue
      }
      const stream = this.streams.get(t)
      const pic = stream ? (await stream.next()).value : undefined
      if (!t.image && !stream) continue
      if (!pic) {
        if (t.image) {
          ctx.save()
          ctx.globalAlpha = t.opacity * envelope(t, ms)
          const filters: string[] = []
          if (t.primary && blur) filters.push('blur(' + (blur * height) / 540 + 'px)')
          if (colorFilter) filters.push(colorFilter)
          if (filters.length) ctx.filter = filters.join(' ')
          const image = t.image!, iw = image.width, ih = image.height
          const scale = t.primary ? Math.min(width / iw, height / ih) : ((width * t.width) / 100) / iw
          const w = iw * scale, h = ih * scale
          ctx.drawImage(image, (width * t.x) / 100 - w / 2, (height * t.y) / 100 - h / 2, w, h)
          ctx.restore()
          continue
        }
        // Guard against container duration rounding by up to one frame at EOF.
        if (layerEnd - ms <= 1000 / this.fps + 2 && ms > t.start) {
          await stream!.return(undefined)
          this.streams.delete(t)
          continue
        }
        throw Error('No decodable picture at this cut. Try trimming the source.')
      }
      ctx.save()
      ctx.globalAlpha = t.opacity * envelope(t, ms)
      const filters: string[] = []
      if (t.primary && blur) filters.push('blur(' + (blur * height) / 540 + 'px)')
      if (colorFilter) filters.push(colorFilter)
      if (filters.length) ctx.filter = filters.join(' ')
      const c = pic.canvas
      ctx.drawImage(c, (width * t.x) / 100 - c.width / 2, (height * t.y) / 100 - c.height / 2)
      ctx.restore()
    }
  }
  async close() {
    for (const stream of this.streams.values()) await stream.return(undefined)
    const bitmaps = new Set(this.pictures.map((t) => t.image).filter((image): image is ImageBitmap => !!image))
    for (const image of bitmaps) image.close()
    this.activeImages.clear()
  }
}

export function visualize(
  ctx: CanvasRenderingContext2D,
  block: AudioBuffer,
  index: number,
  mode: Layers['visual'],
) {
  if (mode === 'off') return
  const { width: w, height: h } = ctx.canvas
  const d = block.getChannelData(0),
    n = 512,
    start = Math.max(0, Math.min(d.length - n, index))
  ctx.save()
  ctx.strokeStyle = ctx.fillStyle = 'white'
  ctx.lineWidth = Math.max(1, h / 360)
  if (mode === 'wave') {
    ctx.beginPath()
    for (let i = 0; i < n; i++)
      ctx.lineTo(w * (0.08 + (0.84 * i) / n), h * (0.5 + 0.35 * (d[start + i] || 0)))
    ctx.stroke()
  } else if (mode === 'pulse') {
    let energy = 0
    for (let i = 0; i < n; i++) energy += (d[start + i] || 0) ** 2
    const r = h * (0.16 + Math.sqrt(energy / n) * 0.32)
    const glow = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, r * 2)
    glow.addColorStop(0, '#ffffff55')
    glow.addColorStop(1, '#ffffff00')
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, w, h)
    ctx.beginPath()
    ctx.arc(w / 2, h / 2, r, 0, 2 * Math.PI)
    ctx.stroke()
  } else {
    // Goertzel bins on a short Hann window.
    const bins = 48
    for (let k = 1; k <= bins; k++) {
      const coeff = 2 * Math.cos((2 * Math.PI * k) / n)
      let a = 0,
        b = 0
      for (let i = 0; i < n; i++) {
        const next = (d[start + i] || 0) * windowFn[i] + coeff * a - b
        b = a
        a = next
      }
      const bar = Math.min(0.65, Math.sqrt(Math.max(0, a * a + b * b - coeff * a * b)) / 90) * h
      ctx.fillRect(w * (0.08 + (0.84 * (k - 1)) / bins), h * 0.7 - bar, (w * 0.7) / bins, bar + 1)
    }
  }
  ctx.restore()
}
const windowFn = Float32Array.from({ length: 512 }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / 511))
