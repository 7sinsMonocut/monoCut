// Reads decoded sound and pictures for the analysis functions in dsp.ts.
import { CanvasSink, type InputAudioTrack } from 'mediabunny'
import { rate, Reader } from './audio'
import { openInput } from './layers'

export const HOP = 10
/** Run something on stereo 48 kHz blocks of a file's source range. */
export async function eachBlock(file: File, from: number, to: number, signal: AbortSignal, fn: (L: Float32Array, R: Float32Array, ms: number) => void, size = 24000) {
  const input = openInput(file)
  try {
    const track = (await input.getPrimaryAudioTrack()) as InputAudioTrack | null
    if (!track || !(await track.canDecode())) throw Error('There is no readable sound in ' + file.name + '.')
    const reader = new Reader(track, from, to)
    const L = new Float32Array(size),
      R = new Float32Array(size)
    let rest = performance.now()
    try {
      for (let ms = from; ms < to; ms += (size / rate) * 1000) {
        signal.throwIfAborted()
        await reader.read(L, R, signal)
        const n = Math.min(size, Math.round(((to - ms) / 1000) * rate))
        fn(L.subarray(0, n), R.subarray(0, n), ms)
        if (performance.now() - rest > 24) {
          await new Promise((r) => setTimeout(r))
          rest = performance.now()
        }
      }
    } finally {
      await reader.close()
    }
  } finally {
    input.dispose()
  }
}
/** RMS level in dBFS for every 10 ms. */
export async function levels(file: File, from: number, to: number, signal: AbortSignal) {
  const out: number[] = [],
    step = (rate * HOP) / 1000
  await eachBlock(file, from, to, signal, (L, R) => {
    for (let i = 0; i < L.length; i += step) {
      let e = 0
      const end = Math.min(L.length, i + step)
      for (let k = i; k < end; k++) e += (L[k] + R[k]) ** 2 / 4
      out.push(10 * Math.log10(e / Math.max(1, end - i) + 1e-12))
    }
  })
  return out
}
/** How strongly something new starts at each 10 ms step, over three bands. */
export async function onsets(file: File, from: number, to: number, signal: AbortSignal) {
  const out: number[] = [],
    step = (rate * HOP) / 1000
  let low = 0,
    mid = 0
  const before = [0, 0, 0]
  await eachBlock(file, from, to, signal, (L, R) => {
    for (let i = 0; i + step <= L.length; i += step) {
      const e = [0, 0, 0]
      for (let k = i; k < i + step; k++) {
        const x = (L[k] + R[k]) / 2
        low += 0.0195 * (x - low)
        mid += 0.23 * (x - mid)
        e[0] += low * low
        e[1] += (mid - low) ** 2
        e[2] += (x - mid) ** 2
      }
      let rise = 0
      for (let b = 0; b < 3; b++) {
        const now = Math.log(1 + (e[b] / step) * 4000)
        rise += Math.max(0, now - before[b]) * [1.4, 1, 0.8][b]
        // A short memory keeps one hit from counting twice.
        before[b] = Math.max(now, before[b] * 0.88)
      }
      out.push(rise)
    }
  })
  return Float32Array.from(out)
}
/** Small color-and-layout descriptors, `fps` per second of source. */
export async function descriptors(file: File, from: number, to: number, fps: number, signal: AbortSignal, step?: (done: number) => void) {
  const input = openInput(file)
  try {
    const track = await input.getPrimaryVideoTrack()
    if (!track || !(await track.canDecode())) throw Error('This video cannot be decoded here.')
    const sink = new CanvasSink(track, { width: 64, height: 36, fit: 'fill', poolSize: 1 })
    const first = await track.getFirstTimestamp()
    const times = Array.from({ length: Math.max(1, Math.floor(((to - from) / 1000) * fps)) }, (_, i) => first + from / 1000 + i / fps)
    const out: Float32Array[] = []
    const scratch = document.createElement('canvas')
    scratch.width = 64
    scratch.height = 36
    const ctx = scratch.getContext('2d', { willReadFrequently: true })!
    for await (const frame of sink.canvasesAtTimestamps(times)) {
      signal.throwIfAborted()
      if (frame) ctx.drawImage(frame.canvas, 0, 0)
      const d = ctx.getImageData(0, 0, 64, 36).data
      // 8×4 blocks of average color: notices new shots, ignores small motion.
      const v = new Float32Array(96)
      for (let y = 0; y < 36; y++)
        for (let x = 0; x < 64; x++) {
          const cell = ((y * 4) / 36 | 0) * 8 + (x >> 3),
            i = (y * 64 + x) * 4
          for (let c = 0; c < 3; c++) v[cell * 3 + c] += d[i + c] / (72 * 255 * 24)
        }
      out.push(v)
      if (out.length % 20 === 0) {
        step?.(out.length / times.length)
        await new Promise((r) => setTimeout(r))
      }
    }
    return out
  } finally {
    input.dispose()
  }
}
