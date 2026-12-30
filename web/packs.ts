// Optional parts that run in the browser. Each is downloaded once when it is wanted, checked against
// a fixed checksum and kept in this browser. Nothing here is loaded before somebody asks for it.
import { button, el } from './controls'
import { job, sheet } from './jobs'
import { PEOPLE_FILE } from './people'

interface Pack {
  name: string
  about: string
  license: string
  files: Record<string, { url: string; sha256: string; size: number }>
}
const VISION = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/'
export const PACKS: Record<string, Pack> = {
  // Newer versions report usage to Google, this one has no such code. Look before changing it.
  face: {
    name: 'Face tracking',
    about: 'Reads head, eyes and mouth from your webcam. It runs on this computer: no picture is stored or sent.',
    license: 'MediaPipe by Google, Apache-2.0',
    files: {
      code: { url: VISION + 'vision_bundle.mjs', size: 137735, sha256: '40f4123dfcd75cfa58add046919cc6f52fde66f009ff582997c09ba54c6ba27c' },
      loader: { url: VISION + 'wasm/vision_wasm_internal.js', size: 204284, sha256: '4a97e2520ba506c680ecd6ba6acfb146888afa0e2746d57f205352bc6ebb82eb' },
      binary: { url: VISION + 'wasm/vision_wasm_internal.wasm', size: 9574032, sha256: 'f00ec4731faa23b3e714d00e88d4d10e2df5c0a427d3a2b4ae6e3526fdd14ef7' },
      model: { url: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task', size: 3758596, sha256: '64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff' },
    },
  },
  people: {
    name: 'Realistic people',
    about: 'Eight people with real skin, eyes and hair. They speak, look and move like every other avatar.',
    license: 'Body: GNM by Google, Apache-2.0. Skin after Humanoit by Avetis Zakharyan and contributors, MIT',
    files: { data: PEOPLE_FILE },
  },
}
let opening: Promise<IDBDatabase> | undefined
const open = () =>
  (opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open('monocut-packs', 1)
    r.onupgradeneeded = () => void r.result.createObjectStore('files')
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  }))
const ask = async <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>) => {
  const store = (await open()).transaction('files', mode).objectStore('files')
  return new Promise<T>((resolve, reject) => {
    const r = fn(store)
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
}
const sum = async (bytes: ArrayBuffer) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('')
const mega = (n: number) => Math.max(1, Math.round(n / 1e6)) + ' MB'
/** The files of a pack, from this browser or from the internet. Nothing when the user says no. */
export async function pack(id: string): Promise<Record<string, ArrayBuffer> | undefined> {
  const { name, about, license, files } = PACKS[id],
    out: Record<string, ArrayBuffer> = {},
    list = Object.entries(files)
  for (const [part, f] of list) {
    const kept = await ask<ArrayBuffer | undefined>('readonly', (s) => s.get(f.sha256)).catch(() => undefined)
    if (kept) out[part] = kept
  }
  const missing = list.filter(([part]) => !out[part])
  if (!missing.length) return out
  const total = missing.reduce((n, [, f]) => n + f.size, 0)
  let go = false
  await sheet(name, (body, close) => {
    body.append(
      el('p', about),
      el('p', `It is an extra part and has to be downloaded once (${mega(total)}) from ${[...new Set(missing.map(([, f]) => new URL(f.url).host))].join(' and ')}. After that it works without internet.`),
      el('small', license),
      button('Download', () => ((go = true), close()), true),
    )
  })
  if (!go) return
  return job(`Downloading: ${name}`, async (j) => {
    let had = 0
    for (const [part, f] of missing) {
      const r = await fetch(f.url, { signal: j.signal, referrerPolicy: 'no-referrer', credentials: 'omit' }).catch((e) => {
        if (j.signal.aborted) throw e
        throw Error('The download did not start. Check the internet connection.')
      })
      if (!r.ok || !r.body) throw Error(`The download failed (${r.status}). Try again later.`)
      const bytes = new Uint8Array(f.size),
        reader = r.body.getReader()
      let at = 0
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        if (at + value.length > f.size) throw Error('A downloaded file is not the expected one. Nothing was installed.')
        bytes.set(value, at)
        at += value.length
        j.report((had + at) / total, `${mega(had + at)} of ${mega(total)}`)
      }
      if (at !== f.size || (await sum(bytes.buffer)) !== f.sha256) throw Error('A downloaded file is not the expected one. Nothing was installed.')
      had += f.size
      out[part] = bytes.buffer
      // Without room in this browser it still works until the page is closed.
      await ask('readwrite', (s) => s.put(bytes.buffer, f.sha256)).catch(() => {})
    }
    return out
  })
}
