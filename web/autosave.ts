// Projects kept in this browser. Media is stored once per checksum, so an hour
// of autosaves costs one copy of the footage.
import { emit } from './bus'
import { monitorCanvas } from './monitor'
import { typeOf, type Project } from './project'

interface Saved {
  id: string
  title: string
  at: number
  thumb: string
  project: Project
}
let opening: Promise<IDBDatabase> | undefined
function open() {
  return (opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('monocut', 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore('projects', { keyPath: 'id' })
      request.result.createObjectStore('media')
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  }))
}
const ask = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
const settled = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = tx.onabort = () => reject(tx.error ?? Error('Storage is full.'))
  })
function picture() {
  const from = monitorCanvas()
  if (!from || from.width < 4) return ''
  const canvas = document.createElement('canvas')
  canvas.width = 192
  canvas.height = 108
  const k = Math.min(192 / from.width, 108 / from.height)
  const ctx = canvas.getContext('2d')!
  ctx.fillRect(0, 0, 192, 108)
  ctx.drawImage(from, 96 - (from.width * k) / 2, 54 - (from.height * k) / 2, from.width * k, from.height * k)
  return canvas.toDataURL('image/jpeg', 0.7)
}
type Build = (payload: string) => Promise<{ project: Project; files: Map<string, File> }>
let build: Build
export const useBuilder = (fn: Build) => (build = fn)
let timer = 0,
  waiting = '',
  queue: Promise<void> = Promise.resolve(),
  warned = false
async function store(made: ReturnType<Build>, thumb: string) {
  try {
    const { project, files } = await made
    const db = await open()
    const tx = db.transaction(['projects', 'media'], 'readwrite')
    const done = settled(tx)
    const media = tx.objectStore('media')
    const known = new Set((await ask(media.getAllKeys())) as string[])
    for (const asset of project.assets) if (!known.has(asset.sha256)) media.put(files.get(asset.id)!, asset.sha256)
    tx.objectStore('projects').put({ id: project.projectId, title: project.title, at: Date.now(), thumb, project } satisfies Saved)
    await done
    await sweep()
    warned = false
  } catch (error) {
    // Report once per problem, then keep trying quietly.
    if (!warned) emit('error', 'This project could not be autosaved (' + String((error as Error)?.message ?? error) + '). Use Save to keep a .monocut file.')
    warned = true
  }
}
/** Remove media that no stored project uses any more. */
async function sweep() {
  const db = await open()
  const tx = db.transaction(['projects', 'media'], 'readwrite')
  const done = settled(tx)
  const used = new Set((await ask<Saved[]>(tx.objectStore('projects').getAll())).flatMap((p) => p.project.assets.map((a) => a.sha256)))
  const media = tx.objectStore('media')
  for (const key of await ask(media.getAllKeys())) if (!used.has(String(key))) media.delete(key)
  await done
}
export function autosave(payload: string) {
  waiting = payload
  clearTimeout(timer)
  timer = window.setTimeout(flush, 900)
}
/** Start saving now. Files are collected before this returns. */
export function flush() {
  clearTimeout(timer)
  if (!waiting) return queue
  const made = build(waiting)
  made.catch(() => {})
  waiting = ''
  const thumb = picture()
  return (queue = queue.then(() => store(made, thumb)))
}
addEventListener('pagehide', () => void flush())
document.addEventListener('visibilitychange', () => document.hidden && void flush())

export async function localProjects() {
  try {
    await flush()
    const all = await ask<Saved[]>((await open()).transaction('projects').objectStore('projects').getAll())
    const day = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
    return JSON.stringify(all.sort((a, b) => b.at - a.at).map((p) => ({ id: p.id, title: p.title, when: day.format(p.at), thumb: p.thumb })))
  } catch {
    return '[]'
  }
}
export async function localProject(id: string) {
  const db = await open()
  const saved = await ask<Saved | undefined>(db.transaction('projects').objectStore('projects').get(id))
  if (!saved) return
  const media = db.transaction('media').objectStore('media')
  const found = await Promise.all(saved.project.assets.map((a) => ask<Blob | undefined>(media.get(a.sha256))))
  const assets = new Map<string, File>(),
    once = new Map<string, File>()
  saved.project.assets.forEach((a, i) => {
    if (!found[i]) throw Error('Stored media is missing: ' + a.name)
    // The same media used in two ways is one file again.
    const key = a.sha256 + a.name
    if (!once.has(key)) once.set(key, new File([found[i]], a.name, { type: found[i].type || typeOf(a.name) }))
    assets.set(a.id, once.get(key)!)
  })
  return { project: saved.project, assets }
}
export async function localRevision(id: string) {
  try {
    const saved = await ask<Saved | undefined>((await open()).transaction('projects').objectStore('projects').get(id))
    return saved?.project.revision
  } catch {
    return undefined
  }
}
export function removeLocal(id: string) {
  queue = queue.then(async () => {
    const tx = (await open()).transaction('projects', 'readwrite')
    const done = settled(tx)
    tx.objectStore('projects').delete(id)
    await done
    await sweep()
  }).catch(() => {})
}
