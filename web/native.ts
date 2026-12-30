// Videos made by the desktop program (desktop/src/engine.rs). It takes finished pictures and sound, codes them on the
// graphics card where that works, and writes them straight into the file the person has chosen.
import { rate } from './audio'
import { hevc } from './encoders'
import { emit, toast } from './bus'
import { desktop, opened } from './desktop'
import { openInput, opener } from './layers'

export type Kind = 'h264' | 'hevc' | 'prores' | 'dnxhr'
const able = new Set<string>()
const asked = desktop
  ? fetch('/video').then(async (r) => (r.ok ? ((await r.json()) as [string, string][]) : [])).then((list) => list.forEach(([kind]) => able.add(kind)), () => {})
  : hevc().then((can) => void (can && able.add('hevc')))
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

/** Can the page read the picture and the sound of this file? */
async function plays(file: File) {
  const input = openInput(file)
  try {
    const picture = await input.getPrimaryVideoTrack(), sound = await input.getPrimaryAudioTrack()
    return !!(picture || sound) && (!picture || (await picture.canDecode())) && (!sound || (await sound.canDecode()))
  } catch {
    return false
  } finally {
    input.dispose()
  }
}
const PART = 16 << 20
const copies = new WeakMap<File, Promise<File>>()
/** A copy that the page can read, made by desktop/src/reader.rs. */
async function copy(file: File) {
  const ask = async (path: string, body?: BodyInit) => {
    const got = await fetch('/read' + path, body === undefined ? {} : { method: 'POST', body })
    if (!got.ok) throw Error(`“${file.name}” cannot be read. ${await got.text()}`)
    return got
  }
  const known = opened.get(file), at = '/' + (await (await ask('', known === undefined ? 'new' : 'open ' + known)).text()),
    say = (share: number) => emit('notice', `Making a copy of “${file.name}” to work with: ${Math.floor(share * 100)}%`)
  let timer = 0
  try {
    say(0)
    if (known === undefined) for (let from = 0; from < file.size; from += PART) await ask(at, await file.slice(from, from + PART).arrayBuffer())
    timer = window.setInterval(() => void ask(at + '/done').then(async (r) => timer && say(+(await r.text()) / 1000), () => {}), 700)
    const { size, end } = (await (await ask(at + '/go', '')).json()) as { size: number; end: string }
    const parts: Blob[] = []
    for (let from = 0; from < size; from += PART) parts.push(await (await ask(`${at}?${from}&${PART}`)).blob())
    clearInterval(timer)
    timer = 0
    toast(`“${file.name}” was copied into a kind of video that monoCut can edit. Your file stays as it is.`)
    return new File(parts, file.name.replace(/\.[^.]+$/, '') + '.' + end, { type: end === 'wav' ? 'audio/wav' : 'video/' + end })
  } catch (e) {
    emit('notice', '')
    throw e
  } finally {
    clearInterval(timer)
    timer = 0
    await ask(at + '/drop', '').catch(() => {})
  }
}
opener.readable = async (file, failed = false) => {
  if (!desktop || file.type.startsWith('image/')) return file
  await asked
  if (!able.size) return file
  const made = copies.get(file)
  if (made) return made
  if (!failed && (await plays(file))) return file
  const making = copy(file)
  copies.set(file, making)
  making.catch(() => copies.delete(file))
  return making
}
