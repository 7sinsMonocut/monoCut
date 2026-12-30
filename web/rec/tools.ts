// The recorder with monoCut Local Tools beside it: sound of the whole computer on Linux, live streaming,
// and shortcuts that work in front of other programs.
import { desktop } from '../desktop'
import { connected, onConnect, post } from '../local'

export interface Can { sound: boolean; stream: boolean }
let answer: Promise<Can> | undefined
export const tools = () => (answer ??= connected ? post('live/can').then((r) => r.json() as Promise<Can>).then((can) => (desktop ? { ...can, sound: false } : can)).catch(() => ({ sound: false, stream: false })) : Promise.resolve({ sound: false, stream: false }))
onConnect(() => (answer = undefined))
/** The device name of the channel that plays what the loudspeakers play. */
export const COMPUTER = 'monocut:computer'

/** Calls `use` with sound as 48 kHz stereo until the returned function is called. `over` hears about an end that nobody asked for. */
export async function computerSound(use: (data: Float32Array<ArrayBuffer>) => void, over: () => void) {
  const stop = new AbortController(), answer = await post('live/sound', '', { signal: stop.signal })
  if (!answer.body) throw Error('The sound of the computer cannot be recorded here.')
  const reader = answer.body.getReader()
  void (async () => {
    let rest = new Uint8Array(0)
    try {
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        // Parts can end in the middle of a sample.
        const all = new Uint8Array(rest.length + value.length), whole = all.length - (all.length % 4)
        all.set(rest)
        all.set(value, rest.length)
        rest = all.slice(whole)
        if (whole) use(Float32Array.from(new Int16Array(all.buffer, 0, whole / 2), (v) => v / 32768))
      }
    } catch {
      // Stopped, or the tools were closed.
    }
    if (!stop.signal.aborted) over()
  })()
  return () => stop.abort()
}

/** Takes the growing file of a broadcast and sends it on, piece by piece and in order. */
export class Feed {
  readonly id = crypto.randomUUID()
  size = 0
  failed?: Error
  /** Bytes that still wait, because the connection is slower than the picture. */
  behind = 0
  private waiting: Uint8Array<ArrayBuffer>[] = []
  private busy?: Promise<void>
  constructor(private over: (why: string) => void) {}
  static async open(address: string, kbps: number, over: (why: string) => void) {
    const feed = new Feed(over)
    await post('live/open', JSON.stringify({ id: feed.id, address, kbps }))
    return feed
  }
  readonly stream = new WritableStream<{ data: Uint8Array<ArrayBuffer>; position: number }>({
    write: ({ data }) => {
      if (this.failed) throw this.failed
      this.waiting.push(data.slice())
      this.size += data.length
      this.behind += data.length
      if (this.behind > 4e7) this.fail('The connection is too slow for this quality. Choose fewer Mbit/s.')
      this.busy ??= this.send()
    },
  })
  private fail(why: string) {
    if (this.failed) return
    this.failed = Error(why)
    this.over(why)
  }
  private async send() {
    while (this.waiting.length && !this.failed) {
      const part = new Blob(this.waiting)
      this.waiting = []
      try {
        await post('live/part', part, { headers: { 'X-Job': this.id } })
        this.behind -= part.size
      } catch (e) {
        this.fail((e as Error).message)
      }
    }
    this.busy = undefined
  }
  async rest() {
    await this.busy
  }
  async close() {
    await this.rest()
    await post('live/close', '{}', { headers: { 'X-Job': this.id } }).catch(() => {})
  }
}

/** Presses of `monocut-tools press …`, until the returned function is called. */
export function presses(does: (what: string) => void) {
  const stop = new AbortController()
  void (async () => {
    while (!stop.signal.aborted) {
      try {
        for (const what of (await (await post('live/presses', '{}', { signal: stop.signal })).json()) as string[]) does(what)
      } catch {
        await new Promise((r) => setTimeout(r, 5000))
      }
    }
  })()
  return () => stop.abort()
}
