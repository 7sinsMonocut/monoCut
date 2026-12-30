// Light copies of large videos. A phone cannot decode several 4K videos while it draws effects, so the preview plays a
// small copy with many key frames. The export always reads the original file.
import { BufferTarget, Conversion, Mp4OutputFormat, Output, StreamTarget } from 'mediabunny'
import { touch, light as small } from './device'
import { openInput } from './layers'

/** Videos up to this size are played as they are. */
const LARGE = 1920
const LONGEST = 1280,
  BITS = 4e6
/** All copies together, and how long an unused one stays. */
const ROOM = 3e9,
  DAYS = 30 * 86400000
const FOLDER = 'light',
  USED = 'monocut.light'

interface Copy { file: File; url: string; state: 'waiting' | 'making' | 'ready' | 'none'; share: number }
const copies = new WeakMap<File, Copy>()
const queue: Copy[] = []
const listeners = new Set<() => void>()
/** Called when a copy is finished, given up or has come further. */
export const onLight = (fn: () => void) => void listeners.add(fn)
const tell = () => listeners.forEach((fn) => fn())

let how = 'auto'
/** The choice of the person, handed over by the settings. */
export function lightCopies(choice: string) {
  if (choice === how) return
  how = choice
  tell()
}
const wished = () => {
  return how === 'always' || (how === 'auto' && (touch || small))
}
/** The address of the light copy. Empty while there is none; the first question puts the file in the queue. */
export function lightCopy(file?: File) {
  if (!file || !wished()) return ''
  let copy = copies.get(file)
  if (!copy) {
    copy = { file, url: '', state: 'waiting', share: 0 }
    copies.set(file, copy)
    // Sounds and pictures have no copy.
    if (/^(audio|image)\//.test(file.type)) copy.state = 'none'
    else {
      queue.push(copy)
      void run()
    }
  }
  return copy.url
}
/** What is being copied now, for the note in the preview. */
export const copying = () => {
  const now = queue.find((c) => c.state === 'making')
  return now && { name: now.file.name, share: now.share, more: queue.length - 1 }
}

// --- Taking turns with the rest ----------------------------------------------
const holds = new Set<string>()
let wake: (() => void)[] = [],
  pause = new AbortController(),
  current: Conversion | undefined
/** Playing and exporting come first. A phone has few video decoders, so an export takes all of them. */
export function hold(who: 'play' | 'export', on: boolean) {
  if (on) {
    holds.add(who)
    pause.abort()
    if (who === 'export') void current?.cancel().catch(() => {})
  } else if (holds.delete(who) && !holds.size) wake.splice(0).forEach((go) => go())
}
async function calm() {
  while (holds.size) await new Promise<void>((go) => wake.push(go))
}

let busy = false
async function run() {
  if (busy) return
  busy = true
  try {
    // The page shows its first pictures before the work starts.
    await new Promise((go) => setTimeout(go, 800))
    while (queue.length) {
      await calm()
      const copy = queue[0]
      try {
        const made = await make(copy)
        // An export has taken over: the same file has another turn afterwards.
        if (made === 'again') continue
        copy.url = made ? URL.createObjectURL(made) : ''
        copy.state = made ? 'ready' : 'none'
      } catch (e) {
        console.warn('No light copy of ' + copy.file.name, e)
        copy.state = 'none'
      }
      queue.shift()
      tell()
    }
  } finally {
    busy = false
  }
}

async function make(copy: Copy): Promise<Blob | 'again' | undefined> {
  const { file } = copy,
    input = openInput(file)
  let store: Store | undefined
  try {
    const video = await input.getPrimaryVideoTrack()
    if (!video) return
    const w = await video.getDisplayWidth(), h = await video.getDisplayHeight(), long = Math.max(w, h)
    if (long <= LARGE || !(await video.canDecode())) return
    const key = await keyOf(file), kept = await stored(key)
    if (kept) return kept
    const bytes = (await video.computeDuration()) * ((BITS + 2e5) / 8)
    store = await place(key, bytes)
    if (!store && bytes > 150e6) return
    copy.state = 'making'
    tell()
    const memory = new BufferTarget(), writer = store?.stream
    const output = new Output({
      format: new Mp4OutputFormat({ fastStart: writer ? false : 'in-memory' }),
      target: writer ? new StreamTarget(new WritableStream({ write: (chunk) => writer.write(chunk) }), { chunked: true, chunkSize: 1 << 20 }) : memory,
    })
    const even = (n: number) => Math.max(2, Math.round((n * LONGEST) / long / 2) * 2)
    const work = (current = await Conversion.init({
      input, output, showWarnings: false,
      video: { width: even(w), height: even(h), fit: 'fill', codec: 'avc', bitrate: BITS, keyFrameInterval: 0.5, allowTransformationMetadata: false },
    }))
    // Without its picture or its sound the copy would not be the same film.
    if (!work.isValid || work.discardedTracks.some((t) => t.track.type !== 'subtitle')) return
    let told = 0
    work.onProgress = (share) => {
      copy.share = share
      if (performance.now() - told < 500) return
      told = performance.now()
      tell()
    }
    while (work.state !== 'done') {
      await calm()
      pause = new AbortController()
      try {
        await work.execute({ pauseSignal: pause.signal })
      } catch (e) {
        if (work.state === 'canceled' && holds.has('export')) return 'again'
        throw e
      }
    }
    if (!store) return new Blob([memory.buffer!], { type: 'video/mp4' })
    const done = store
    store = undefined
    return await done.finish()
  } finally {
    current = undefined
    if (copy.state === 'making') copy.state = 'waiting'
    copy.share = 0
    await store?.drop()
    input.dispose()
  }
}

// --- The place on this device ------------------------------------------------
/** Tells two files apart without reading all of them. Names and dates change when a project is opened again. */
async function keyOf(file: File) {
  const piece = 1 << 16,
    parts = [0, Math.floor(file.size / 2), Math.max(0, file.size - piece)].map((at) => file.slice(at, at + piece)),
    sum = await crypto.subtle.digest('SHA-256', await new Blob(parts).arrayBuffer())
  return file.size.toString(36) + '-' + [...new Uint8Array(sum, 0, 12)].map((b) => b.toString(16).padStart(2, '0')).join('') + '.mp4'
}
type Folder = Omit<FileSystemDirectoryHandle, 'entries'> & { entries(): AsyncIterable<[string, FileSystemFileHandle]> }
const folder = async () => (await (await navigator.storage.getDirectory()).getDirectoryHandle(FOLDER, { create: true })) as unknown as Folder
function used(key?: string): Record<string, number> {
  try {
    const all = JSON.parse(localStorage.getItem(USED) ?? '{}')
    if (key) localStorage.setItem(USED, JSON.stringify({ ...all, [key]: Date.now() }))
    return all
  } catch {
    return {}
  }
}
async function stored(key: string) {
  try {
    const file = await (await (await folder()).getFileHandle(key)).getFile()
    if (!file.size) return
    used(key)
    return file.slice(0, file.size, 'video/mp4')
  } catch {
    // Not made yet, or this browser has no such place.
  }
}
interface Store { stream: FileSystemWritableFileStream; finish(): Promise<Blob>; drop(): Promise<void> }
/** A new file for a copy, after older ones have made room. Undefined where the browser keeps no files. */
async function place(key: string, bytes: number): Promise<Store | undefined> {
  try {
    const there = await folder(), when = used(), list: { name: string; size: number; at: number }[] = []
    for await (const [name, handle] of there.entries()) {
      const file = await handle.getFile()
      list.push({ name, size: file.size, at: when[name] ?? file.lastModified })
    }
    list.sort((a, b) => b.at - a.at)
    let sum = bytes
    for (const { name, size, at } of list) {
      sum += size
      // A film that is open keeps its copy, because it was used a moment ago.
      if (!size || Date.now() - at > DAYS || (sum > ROOM && Date.now() - at > 3600000)) await there.removeEntry(name).catch(() => {})
    }
    const { quota = 0, usage = 0 } = await navigator.storage.estimate()
    if (quota - usage < bytes * 3) return
    const handle = await there.getFileHandle(key, { create: true }), stream = await handle.createWritable()
    return {
      stream,
      async finish() {
        await stream.close()
        used(key)
        const file = await handle.getFile()
        return file.slice(0, file.size, 'video/mp4')
      },
      async drop() {
        await stream.abort().catch(() => {})
        await there.removeEntry(key).catch(() => {})
      },
    }
  } catch {
    return
  }
}
