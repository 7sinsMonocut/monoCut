// Color tables as text for a project, and the ones that presets and stills need in every project.
// Those stay in this browser for as long as a preset or a still names them.
import { emit } from './bus'
import { coarser, luts, type Lut } from './fx'
import type { Look } from './look'

export type TableText = Omit<Lut, 'data'> & { data: string }
/** The tables a look uses: one for the whole item, and one for each color node. */
export const tableIds = (look?: Look | null) => Object.entries(look?.s ?? {}).filter(([n, v]) => v && (n === 'lut' || /^n\d+\.lut$/.test(n))).map(([, v]) => v)
export function writeTable(lut: Lut): TableText {
  let text = ''
  for (let i = 0; i < lut.data.length; i += 8192) text += String.fromCharCode(...lut.data.subarray(i, i + 8192))
  return { name: lut.name, size: lut.size, data: btoa(text) }
}
/** The tables of a file by their id. A damaged one is an error. */
export function readTables(raw: unknown, wrong = 'Invalid LUT in this file.'): Map<string, Lut> {
  const all = Object.entries((raw ?? {}) as Record<string, TableText>), out = new Map<string, Lut>()
  if (all.length > 1000) throw Error('There are too many LUTs in this file.')
  for (const [id, l] of all) {
    if (!/^[-a-z0-9]{1,80}$/i.test(id) || !Number.isInteger(l?.size) || l.size < 2 || l.size > 65 || typeof l.data !== 'string') throw Error(wrong)
    const data = Uint8Array.from(atob(l.data), (c) => c.charCodeAt(0))
    if (data.length !== l.size ** 3 * 3) throw Error(wrong)
    out.set(id, { name: String(l.name).slice(0, 80), size: l.size, data })
  }
  return out
}

let opening: Promise<IDBDatabase> | undefined
const open = () =>
  (opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open('monocut-tables', 1)
    r.onupgradeneeded = () => void r.result.createObjectStore('tables')
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  }))
const kept = new Set<string>()
/** Keep the tables of these looks, because they are used outside of a project from now on. */
export async function keepTables(looks: (Look | null | undefined)[]) {
  const fresh = new Set(looks.flatMap(tableIds).filter((id) => luts.has(id) && !kept.has(id)))
  if (!fresh.size) return
  try {
    const tx = (await open()).transaction('tables', 'readwrite')
    for (const id of fresh) tx.objectStore('tables').put(coarser(luts.get(id)!), id)
    await new Promise<void>((resolve, reject) => ((tx.oncomplete = () => resolve()), (tx.onabort = tx.onerror = () => reject(tx.error))))
    for (const id of fresh) kept.add(id)
  } catch {
    emit('error', 'This browser could not keep the color table. It is there until you close monoCut.')
  }
}
/** At the start: bring them back, and forget the ones that nothing names any more. */
async function wake() {
  const db = await open(), wanted = ['monocut.presets', 'monocut.stills'].map((key) => localStorage.getItem(key) ?? '').join()
  const cursor = db.transaction('tables', 'readwrite').objectStore('tables').openCursor()
  cursor.onsuccess = () => {
    const at = cursor.result
    if (!at) return
    const id = String(at.key)
    if (!wanted.includes(id)) at.delete()
    else {
      kept.add(id)
      if (!luts.has(id)) luts.set(id, at.value as Lut)
    }
    at.continue()
  }
}
if (typeof indexedDB !== 'undefined' && typeof localStorage !== 'undefined') void wake().catch(() => {})
