// Starts the engine in a worker, or in this page where a worker cannot read the pictures of a camera.
import { Engine, type News, type Order, type Later } from './engine'
import { trial } from './trial'
import EngineWorker from './worker?worker&inline'

interface Processor {
  new (init: { track: MediaStreamTrack; maxBufferSize?: number }): { readable: ReadableStream<VideoFrame> }
}
const Processor = (globalThis as { MediaStreamTrackProcessor?: Processor }).MediaStreamTrackProcessor

export interface Host {
  order(o: Order, transfer?: Transferable[]): void
  /** The picture of a camera or a screen. */
  watch(id: string, stream: MediaStream, video: HTMLVideoElement): void
  close(): void
  /** The video elements of the sources have to play, because the pictures are taken from them. */
  readonly plays: boolean
}
/** A clock that a page in the background keeps. */
export function steady(): { later: Later; close(): void } {
  const waiting = new Map<number, () => void>()
  let n = 0
  try {
    const url = URL.createObjectURL(new Blob(['onmessage=e=>setTimeout(()=>postMessage(e.data[0]),e.data[1])'], { type: 'text/javascript' })), worker = new Worker(url)
    worker.onmessage = (e) => {
      const fn = waiting.get(e.data)
      waiting.delete(e.data)
      fn?.()
    }
    return { later: (fn, ms) => (waiting.set(++n, fn), worker.postMessage([n, ms])), close: () => (worker.terminate(), URL.revokeObjectURL(url)) }
  } catch {
    return { later: (fn, ms) => void setTimeout(fn, ms), close() {} }
  }
}
let able = false
/** Asks once whether a worker can draw and encode in this browser. Has to be answered before `host`. */
export const ready = (() => {
  let answer: Promise<boolean> | undefined
  return () => (answer ??= ask<boolean>('can', 3000, false).then((yes) => (able = yes)))
})()
/** Pictures a second that this device manages in Full HD, 0 when nobody knows. No answer in time is an answer too. */
export const speed = () => (able ? ask<number>('trial', 4500, 15) : trial(1920, 1080, !Processor))
function ask<T>(t: string, ms: number, or: T) {
  return new Promise<T>((ok) => {
    if (typeof OffscreenCanvas === 'undefined' || !('transferControlToOffscreen' in HTMLCanvasElement.prototype)) return ok(or)
    let worker: Worker | undefined
    const end = (v: T) => (clearTimeout(out), worker?.terminate(), ok(v)), out = setTimeout(() => end(or), ms)
    try {
      worker = new EngineWorker()
      worker.onmessage = (e) => end(e.data)
      worker.onerror = () => end(or)
      worker.postMessage({ t, live: !Processor })
    } catch {
      end(or)
    }
  })
}
export function host(program: HTMLCanvasElement, preview: HTMLCanvasElement, heard: (n: News) => void): Host {
  if (able) {
    const worker = new EngineWorker(), time = steady(), pumps = new Map<string, object>(), away = new Map<string, number>()
    let fps = 60
    worker.onmessage = (e: MessageEvent<News | { t: 'took'; id: string }>) => (e.data.t === 'took' ? void away.set(e.data.id, (away.get(e.data.id) ?? 1) - 1) : heard(e.data))
    worker.onerror = (e) => heard({ t: 'error', text: e.message || 'The recorder could not start.' })
    const a = program.transferControlToOffscreen(), b = preview.transferControlToOffscreen()
    worker.postMessage({ t: 'canvas', program: a, preview: b } satisfies Order, [a, b])
    return {
      plays: !Processor,
      order(o, transfer) {
        if (o.t === 'size') fps = o.fps
        if (o.t === 'drop') pumps.delete(o.id)
        worker.postMessage(o, transfer ?? [])
      },
      watch(id, stream, video) {
        const track = stream.getVideoTracks()[0]
        if (Processor) {
          if (!track) return
          const { readable } = new Processor({ track, maxBufferSize: 2 })
          return worker.postMessage({ t: 'stream', id, readable } satisfies Order, [readable as unknown as Transferable])
        }
        // Here only the page can see the pictures, so it hands them over one by one.
        const mine = {}
        let last = -1
        pumps.set(id, mine)
        away.set(id, 0)
        const pump = () => {
          if (pumps.get(id) !== mine) return
          if (video.readyState >= 2 && video.currentTime !== last && (away.get(id) ?? 0) < 2) {
            last = video.currentTime
            try {
              const frame = new VideoFrame(video, { timestamp: Math.round(performance.now() * 1000) })
              worker.postMessage({ t: 'frame', id, frame } satisfies Order, [frame])
              away.set(id, (away.get(id) ?? 0) + 1)
            } catch {
              // Not ready yet. The next look comes soon.
            }
          }
          time.later(pump, 1000 / fps)
        }
        pump()
      },
      close: () => (pumps.clear(), worker.terminate(), time.close()),
    }
  }
  const time = steady(),
    engine = new Engine(heard, time.later, (width, height) => {
      if (typeof OffscreenCanvas !== 'undefined') {
        const c = new OffscreenCanvas(width, height)
        if (new OffscreenCanvas(1, 1).getContext('webgl2')) return c
      }
      return Object.assign(document.createElement('canvas'), { width, height })
    })
  const order = (o: Order) => {
    try {
      engine.order(o)
    } catch (e) {
      heard({ t: 'error', text: String((e as Error)?.message ?? e) })
    }
  }
  order({ t: 'canvas', program, preview })
  return { plays: true, order, watch: (id, _stream, video) => order({ t: 'element', id, video }), close: () => (engine.close(), time.close()) }
}
