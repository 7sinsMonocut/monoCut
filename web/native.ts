// Videos made by the desktop program (desktop/src/engine.rs). It takes finished pictures and sound, codes them on the
// graphics card where that works, and writes them straight into the file the person has chosen.
import { rate } from './audio'
import { desktop } from './desktop'

export type Kind = 'h264' | 'hevc' | 'prores' | 'dnxhr'
const able = new Set<string>()
const asked = desktop
  ? fetch('/video').then(async (r) => (r.ok ? ((await r.json()) as [string, string][]) : [])).then((list) => list.forEach(([kind]) => able.add(kind)), () => {})
  : Promise.resolve()
export const canMake = (kind: string) => able.has(kind)
let looked = false
void asked.then(() => (looked = true))
/** The desktop program runs, but there is no ffmpeg for the other kinds of video. */
export const lacksEngine = () => desktop && looked && !able.size

export class Film {
  private count = 0
  private under = new Set<Promise<void>>()
  private failed?: Error
  private heard: Float32Array<ArrayBuffer> = new Float32Array(rate * 2 * 8)
  private filled = 0
  private constructor(private kind: Kind, private job: number, readonly name: string, readonly folder: string) {}

  /** Asks where to save. Undefined when the person closed the dialog. */
  static async choose(kind: Kind, name: string) {
    const got = await fetch('/save', { method: 'POST', body: '-\n' + name })
    if (got.status === 204) return
    if (!got.ok) throw Error('The video cannot be saved there: ' + (await got.text()))
    const at = (await got.json()) as { job: number; name: string; folder: string }
    return new Film(kind, at.job, at.name, at.folder)
  }
  private async post(what: string | number, body: BodyInit = '') {
    const got = await fetch(`/video/${this.job}/${what}`, { method: 'POST', body })
    if (!got.ok) throw Error((await got.text()) || 'The desktop program does not answer.')
  }
  /** All of the sound comes before the first picture. */
  async sound(block: AudioBuffer) {
    const L = block.getChannelData(0), R = block.getChannelData(1)
    for (let i = 0; i < L.length; i++) {
      this.heard[this.filled++] = L[i]
      this.heard[this.filled++] = R[i]
      if (this.filled === this.heard.length) await this.flush()
    }
  }
  private async flush() {
    if (this.filled) await this.post('sound', this.heard.slice(0, this.filled))
    this.filled = 0
  }
  async start(width: number, height: number, fps: number, bitrate: number) {
    await this.flush()
    await this.post('start', [this.kind, width, height, fps, bitrate].join(' '))
  }
  async add(picture: ImageData) {
    const sent: Promise<void> = this.post(this.count++, picture.data as Uint8ClampedArray<ArrayBuffer>).catch((e) => void (this.failed ??= e)).finally(() => this.under.delete(sent))
    this.under.add(sent)
    // A few pictures are under way at a time, so that nobody waits and the memory stays small.
    while (this.under.size > 3) await Promise.race(this.under)
    if (this.failed) throw this.failed
  }
  async done() {
    await Promise.all(this.under)
    if (this.failed) throw this.failed
    await this.post('done')
  }
  async stop() {
    await this.post('stop').catch(() => {})
  }
}
/**
 * Whether the desktop program makes this video, and as what. An ordinary MP4 is as fast in the page, which uses the
 * graphics card as well. A large one goes straight into its file, so that it needs no room in the memory.
 */
export async function native({ format, movie }: { format: string; movie?: string }, large: boolean): Promise<Kind | undefined> {
  if (!desktop || format !== 'mp4') return
  await asked
  if (movie && able.has(movie)) return movie as Kind
  if (!able.has('h264')) return
  if (large) return 'h264'
  const here = await globalThis.VideoEncoder?.isConfigSupported({ codec: 'avc1.640028', width: 1280, height: 720, framerate: 30, bitrate: 4e6 }).catch(() => undefined)
  return here?.supported ? undefined : 'h264'
}
