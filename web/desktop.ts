// The desktop program (desktop/). Its Rust side opens and writes the files and shows the dialogs of the system.
// The page never sees a path: it asks, and gets numbers for a place and for a job.
import { extra } from './actions'
import { emit } from './bus'
import { button, el } from './controls'

interface Shell { version: string; system: string }
const shell = (window as unknown as { MonoCutDesktop?: Shell }).MonoCutDesktop
const tell = (text: string) => (window as unknown as { ipc: { postMessage(text: string): void } }).ipc.postMessage(text)
const PART = 16 << 20
export const showSaved = () => tell('show:')
/** With Local Tools the page comes from another address, and saves like in a browser. */
const own = !!shell && /^(monocut\.)?localhost$/.test(location.hostname)
export const desktop = own

/** Where a project file came from, and the place of the project that is open now. */
/** Opened files, by their number in /open. */
export const opened = new WeakMap<File, number>()
const places = new WeakMap<File, number>()
let place: number | undefined, coming: number | undefined
/** From media.ts: a project file is being read, and later it is on screen or was refused. */
export const reading = (file: File) => (coming = places.get(file))
export const settled = (accepted: boolean) => {
  if (accepted) place = coming
  coming = undefined
}
export const forget = () => (place = undefined)

/** Write a file through the program. False when the person closed the dialog. */
async function write(blob: Blob, name: string, known?: number) {
  const post = async (path: string, body?: BodyInit) => {
    const got = await fetch(path, { method: 'POST', body: body ?? '' })
    if (!got.ok) throw Error('The file could not be saved: ' + ((await got.text()) || got.status))
    return got
  }
  const asked = await post('/save', `${known ?? '-'}\n${name}`)
  if (asked.status === 204) return undefined
  const at = (await asked.json()) as { job: number; place: number; name: string; folder: string }
  try {
    for (let from = 0; from < blob.size; from += PART) await post('/save/' + at.job, await blob.slice(from, from + PART).arrayBuffer())
    await post(`/save/${at.job}/done`)
  } catch (e) {
    await post(`/save/${at.job}/stop`).catch(() => {})
    throw e
  }
  return at
}
let note: HTMLElement | undefined
function said(text: string) {
  note?.remove()
  const line = el('div', '', 'toast saved')
  line.setAttribute('role', 'status')
  line.append(el('span', text), button('Show in folder', () => tell('show:')), button('✕', () => line.remove()))
  line.lastElementChild!.setAttribute('aria-label', 'Close')
  document.body.append((note = line))
  setTimeout(() => line.remove(), 9000)
}

/** The program reads the opened files in parts, so that a project of several GB fits as well. */
async function fetched() {
  const list = (await (await fetch('/open')).json()) as { name: string; size: number; place: number }[], files: File[] = []
  for (const [i, { name, size, place }] of list.entries()) {
    if (i < count) continue
    const parts: Blob[] = []
    for (let at = 0; at < size; at += PART) {
      const got = await fetch(`/open/${i}?${at}&${PART}`)
      if (!got.ok) throw Error(`“${name}” cannot be read.`)
      parts.push(await got.blob())
    }
    const file = new File(parts, name)
    opened.set(file, i)
    if (/\.monocut$/i.test(name)) places.set(file, place)
    files.push(file)
  }
  return files
}
/** Hand files over through the file fields of the page, as if they were chosen there. */
async function hand(find: string, files: File[]) {
  for (let i = 0; i < 100; i++) {
    const field = document.querySelector<HTMLInputElement>(find)
    if (field) {
      const list = new DataTransfer()
      files.forEach((f) => list.items.add(f))
      field.files = list.files
      field.dispatchEvent(new Event('change', { bubbles: true }))
      return
    }
    await new Promise((r) => setTimeout(r, 100))
  }
}
let count = 0
async function open() {
  const files = await fetched()
  count += files.length
  const project = files.find((f) => /\.(monocut|prproj|aep|drp|drt|fcpxml|otio|edl)$/i.test(f.name))
  if (project) return hand('input[type=file][accept^=".monocut"]', [project])
  if (!files.length) return
  // Media needs a project to go into.
  const start = document.querySelector<HTMLButtonElement>('.project-home .home-new .home-button')
  start?.click()
  await hand('main.editor input[type=file][accept^="video/"]', files)
}

if (shell) {
  const start = () => void open().catch((e) => emit('error', String((e as Error)?.message ?? e)))
  addEventListener('monocut-open', start)
  const ready = setInterval(() => {
    if (!document.querySelector('main')) return
    clearInterval(ready)
    start()
  }, 100)
  addEventListener('monocut-saved', (e) => {
    const { name, ok } = (e as CustomEvent<{ name: string; ok: boolean }>).detail
    if (ok) said('Saved in Downloads: ' + name)
    else emit('error', 'The file could not be saved. Is there enough space in the Downloads folder?')
  })
}
if (own) {
  // Every "Download" of the editor goes through the dialog of the system.
  document.addEventListener('click', (e) => {
    const a = (e.target as Element)?.closest?.<HTMLAnchorElement>('a[download]')
    if (!a?.href.startsWith('blob:')) return
    e.preventDefault()
    void (async () => {
      const project = a.download.endsWith('.monocut'), blob = await (await fetch(a.href)).blob(), dialog = a.closest('[role=dialog]')
      const at = await write(blob, a.download, project ? place : undefined)
      if (!at) return
      if (project) place = at.place
      dispatchEvent(new CustomEvent('monocut-written', { detail: { name: at.name, size: blob.size, ok: true } }))
      if (dialog) [...dialog.querySelectorAll('button')].find((b) => /^(Close|Done)$/.test(b.title || b.getAttribute('aria-label') || b.innerText.trim()))?.click()
      said(`Saved in ${at.folder}: ${at.name}`)
    })().catch((problem) => emit('error', String((problem as Error)?.message ?? problem)))
  }, true)
  // A finished project file needs no second click.
  new MutationObserver(() => {
    const ready = document.querySelector<HTMLAnchorElement>('[role=dialog] a[download$=".monocut"]:not([data-sent])')
    if (!ready) return
    ready.dataset.sent = '1'
    ready.click()
  }).observe(document.body, { childList: true, subtree: true })
  // "Browse projects" and "Open": the program knows where the file is, a file field of the page would not.
  document.addEventListener('click', (e) => {
    if (!(e.target as Element)?.matches?.('input[type=file][accept^=".monocut"]')) return
    e.preventDefault()
    void fetch('/ask', { method: 'POST', body: '' }).then((r) => (r.status === 200 ? open() : undefined)).catch((problem) => emit('error', String((problem as Error)?.message ?? problem)))
  }, true)
  extra['save-as'] = () => {
    forget()
    emit('cmd', 'save')
  }
}
