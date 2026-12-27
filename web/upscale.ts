// Enlarge manga panels 2x with a model that runs on this computer, through Local Tools.
import { BlobReader, BlobWriter, ZipReader, ZipWriter } from '@zip.js/zip.js'
import { local } from './local'

export type Enlarger = 'manga' | 'anime'
export const ENLARGERS: { id: Enlarger; name: string; note: string; size: string }[] = [
  { id: 'manga', name: 'MangaJaNai', note: 'Made for scanned manga. Keeps screentone clean. Its licence (CC BY-NC 4.0) does not allow commercial use.', size: '540 MB' },
  { id: 'anime', name: 'Real-ESRGAN anime', note: 'Small and fast, with bold smooth lines. Free for any use (BSD).', size: '3 MB' },
]
const read = async (b: Blob) => JSON.parse(await b.text()) as Record<Enlarger, boolean>
export const enlargers = async (signal = new AbortController().signal) => read(await local('upscale-state', {}, signal))
export const install = async (model: Enlarger, signal: AbortSignal) => read(await local('upscale-setup', { model }, signal))

/** Same order in and out. `height` is the height of the page the picture came from. */
export async function enlarge(model: Enlarger, pictures: { image: Blob; height: number }[], signal: AbortSignal, report: (done: number) => void) {
  const out: Blob[] = [],
    // Small groups, so progress moves and Cancel is quick.
    group = 16
  for (let from = 0; from < pictures.length; from += group) {
    signal.throwIfAborted()
    report(from)
    const part = pictures.slice(from, from + group),
      zip = new ZipWriter(new BlobWriter('application/zip'), { level: 0, useWebWorkers: false })
    for (const [i, p] of part.entries()) await zip.add(String(i), new BlobReader(p.image))
    const bytes = await zip.close()
    const reader = new ZipReader(new BlobReader(await local('upscale', { model, pictures: part.map((p, i) => ({ name: String(i), height: p.height })) }, signal, bytes)), { useWebWorkers: false })
    const found = new Map((await reader.getEntries()).map((e) => [e.filename, e]))
    for (const i of part.keys()) {
      const entry = found.get(String(i))
      if (!entry || entry.directory) throw Error('The enlarger left out a picture.')
      out.push(await entry.getData(new BlobWriter('image/jpeg')))
    }
    await reader.close()
  }
  return out
}
