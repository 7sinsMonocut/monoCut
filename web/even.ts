// Corrects every clip of an edit by itself, so that shots from different scenes sit side by side.
import { CanvasSink } from 'mediabunny'
import { extra } from './actions'
import { emit, toast } from './bus'
import { el } from './controls'
import { job, type Job } from './jobs'
import { openInput } from './layers'
import type { Look } from './look'
import { even } from './match'
import { fileOf, sequence } from './monitor'
import { NODES } from './nodes'

/** Levels and color strength for a part of a video or for a picture, from a few of its frames. */
export async function evenOut(file: File, from: number, to: number, signal?: AbortSignal): Promise<Record<string, number>> {
  const n = 5, w = 96, h = 54, c = el('canvas')
  Object.assign(c, { width: w, height: h * n })
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  let used = 0
  if (file.type.startsWith('image/')) {
    const image = await createImageBitmap(file)
    ctx.drawImage(image, 0, 0, w, h)
    image.close()
    used = 1
  } else {
    const input = openInput(file)
    try {
      const track = await input.getPrimaryVideoTrack()
      if (!track || !(await track.canDecode())) return {}
      const first = await track.getFirstTimestamp(), sink = new CanvasSink(track, { width: w, height: h, fit: 'fill', poolSize: 1 })
      for await (const f of sink.canvasesAtTimestamps(Array.from({ length: n }, (_, i) => first + (from + ((to - from) * (i + 0.5)) / n) / 1000))) {
        signal?.throwIfAborted()
        if (f) ctx.drawImage(f.canvas, 0, h * used++)
      }
    } finally {
      input.dispose()
    }
  }
  return used ? even(ctx.getImageData(0, 0, w, h * used).data) : {}
}
/** Puts a correction in front of the grade a look already has. */
export function correct(look: Look, values: Record<string, number>) {
  const order = look.s?.nodes ? look.s.nodes.split(',') : [],
    old = order.find((n) => look.s?.[`n${n}.name`] === 'Even'),
    node = old ?? Array.from({ length: NODES }, (_, i) => String(i + 1)).find((n) => !order.includes(n))
  if (!node || !Object.keys(values).length) return
  ;(look.s ??= {}).nodes = (old ? order : [node, ...order]).join(',')
  look.s[`n${node}.name`] = 'Even'
  for (const [name, v] of Object.entries(values)) (look.v ??= {})[`n${node}.${name}`] = v
}
extra['grade-each'] = async () => {
  const clips = sequence().clips
  if (!clips.length) return toast('Add some clips first')
  const made = await job('Balancing every clip…', async (j: Job) => {
    const out: [string, Look][] = []
    for (const [i, c] of clips.entries()) {
      j.signal.throwIfAborted()
      j.report(i / clips.length, `Clip ${i + 1} of ${clips.length}`)
      const file = fileOf(c.url)
      if (!file) continue
      const look = structuredClone(c.look ?? {}) as Look
      correct(look, await evenOut(file, c.from, c.to, j.signal))
      out.push([c.id, look])
    }
    return out
  })
  if (!made) return
  for (const [id, look] of made) emit('clip', { id, look, tag: 'grade-each' })
  toast(`${made.length} ${made.length === 1 ? 'clip' : 'clips'} balanced. Each one has its own node called “Even”.`)
}
