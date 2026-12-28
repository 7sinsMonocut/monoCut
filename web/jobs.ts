// A small dialog for work that takes a while or needs a choice first.
import { el } from './controls'

export interface Job {
  signal: AbortSignal
  /** Progress from 0 to 1, or NaN when it is unknown, and an optional line of text. */
  report(done: number, text?: string): void
}
let running = false
export async function job<T>(title: string, fn: (job: Job) => Promise<T>): Promise<T | undefined> {
  if (running) return
  running = true
  const stop = new AbortController()
  const dialog = el('dialog', '', 'sheet small'),
    bar = el('progress'),
    note = el('p', ''),
    cancel = el('button', 'Cancel', 'subtle')
  bar.max = 1
  dialog.setAttribute('aria-label', title)
  cancel.onclick = () => stop.abort()
  dialog.oncancel = (e) => {
    e.preventDefault()
    stop.abort()
  }
  dialog.onkeydown = (e) => e.stopPropagation()
  note.style.whiteSpace = 'pre-line'
  dialog.append(el('h2', title), bar, note, cancel)
  document.body.append(dialog)
  // Quick jobs finish without flashing a dialog.
  const show = setTimeout(() => dialog.showModal(), 250)
  try {
    return await fn({
      signal: stop.signal,
      report(done, text) {
        if (Number.isNaN(done)) bar.removeAttribute('value')
        else bar.value = Math.max(0, Math.min(1, done))
        if (text !== undefined) note.textContent = text
      },
    })
  } catch (error) {
    if (stop.signal.aborted) return
    throw error
  } finally {
    clearTimeout(show)
    dialog.close()
    dialog.remove()
    running = false
  }
}
/** A dialog with your own content. Resolves when it closes. */
export function sheet(title: string, fill: (body: HTMLElement, close: () => void) => void, wide = false) {
  return new Promise<void>((resolve) => {
    const dialog = el('dialog', '', wide ? 'sheet wide' : 'sheet'),
      head = el('header'),
      body = el('div', '', 'sheet-body'),
      x = el('button', '×', 'icon')
    const close = () => dialog.close()
    x.setAttribute('aria-label', 'Close')
    x.onclick = close
    dialog.setAttribute('aria-label', title)
    dialog.onkeydown = (e) => e.stopPropagation()
    dialog.onclose = () => {
      dialog.remove()
      resolve()
    }
    head.append(el('h2', title), x)
    dialog.append(head, body)
    fill(body, close)
    document.body.append(dialog)
    dialog.showModal()
  })
}
