import { Engine, type Order } from './engine'
import { trial } from './trial'

const here = self as unknown as { postMessage(m: unknown, t?: Transferable[]): void; onmessage: ((e: MessageEvent<Order | { t: 'can' } | { t: 'trial'; live: boolean }>) => void) | null }
let engine: Engine | undefined
here.onmessage = ({ data }) => {
  try {
    if (data.t === 'can') return here.postMessage(typeof VideoEncoder !== 'undefined' && !!new OffscreenCanvas(1, 1).getContext('webgl2'))
    if (data.t === 'trial') return void trial(1920, 1080, data.live).then((rate) => here.postMessage(rate))
    engine ??= new Engine((news, transfer) => here.postMessage(news, transfer ?? []), (fn, ms) => void setTimeout(fn, ms), (w, h) => new OffscreenCanvas(w, h))
    engine.order(data)
    if (data.t === 'frame') here.postMessage({ t: 'took', id: data.id })
  } catch (error) {
    here.postMessage(data.t === 'can' ? false : { t: 'error', text: String((error as Error)?.message ?? error) })
  }
}
