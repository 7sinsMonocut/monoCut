// Waveform pictures for the timeline, made one file at a time in the background.
import { eachBlock } from './analyze'
import { rate } from './audio'
import { emit } from './bus'
import { openInput } from './layers'

const done = new Map<string, string>()
const queue: { id: string; file: File }[] = []
let working: AbortController | undefined
let resting = 0, wake: (() => void)[] = [], told = 0
/** Leave the computer to something more important, such as an export or a save. */
export async function undisturbed<T>(work: () => Promise<T>): Promise<T> {
  resting++
  try {
    return await work()
  } finally {
    if (!--resting) wake.splice(0).forEach((go) => go())
  }
}
/** URL of the picture, or empty while it is being made. */
export function waveform(id: string, file?: File) {
  const known = done.get(id)
  if (known !== undefined || !file) return known ?? ''
  done.set(id, '')
  queue.push({ id, file })
  void run()
  return ''
}
export function stopPeaks() {
  working?.abort()
  queue.length = 0
  for (const url of done.values()) if (url) URL.revokeObjectURL(url)
  done.clear()
}
async function run() {
  if (working) return
  working = new AbortController()
  const { signal } = working
  try {
    while (queue.length && !signal.aborted) {
      if (resting) await new Promise<void>((go) => wake.push(go))
      if (signal.aborted || !queue.length) return
      const { id, file } = queue.shift()!
      try {
        const url = await picture(file, signal)
        if (signal.aborted) return
        done.set(id, url)
        // Every new picture draws the whole timeline again, which is slow with hundreds of sounds.
        if (!queue.length || performance.now() - told > (queue.length > 20 ? 3000 : 300)) {
          emit('refit')
          told = performance.now()
        }
      } catch {
        // Files without sound simply have no waveform.
      }
    }
  } finally {
    working = undefined
    if (queue.length) void run()
  }
}
async function picture(file: File, signal: AbortSignal) {
  const input = openInput(file)
  let length = 0
  try {
    const track = await input.getPrimaryAudioTrack()
    if (!track) throw Error()
    length = ((await track.computeDuration()) - (await track.getFirstTimestamp())) * 1000
  } finally {
    input.dispose()
  }
  const width = Math.round(Math.max(400, Math.min(8000, length / 25))),
    height = 48
  const peaks = new Float32Array(width)
  await eachBlock(file, 0, length, signal, (L, R, ms) => {
    for (let i = 0; i < L.length; i += 4) {
      const x = Math.min(width - 1, Math.floor(((ms + (i / rate) * 1000) / length) * width))
      const v = Math.max(Math.abs(L[i]), Math.abs(R[i]))
      if (v > peaks[x]) peaks[x] = v
    }
  })
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fff'
  const top = Math.max(0.05, peaks.reduce((a, b) => Math.max(a, b), 0))
  for (let x = 0; x < width; x++) {
    const h = Math.max(1, Math.sqrt(peaks[x] / top) * height * 0.92)
    ctx.fillRect(x, (height - h) / 2, 1, h)
  }
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'))
  if (!blob) throw Error()
  return URL.createObjectURL(blob)
}
