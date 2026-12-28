// Panel sizes, kept for each workspace on this device, and the panel that fills the window.
import { extra } from './actions'

const KEY = 'monocut.panels'
type Sizes = Record<string, number>
const LIMITS: Record<string, [number, number]> = { left: [180, 900], right: [220, 900], bottom: [130, 900] }
let all: Record<string, Sizes> = {}
try {
  all = JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}
} catch {
  // Start with the usual sizes.
}
const root = document.documentElement
const editor = () => document.querySelector<HTMLElement>('main.editor')
const space = () => editor()?.dataset.space || 'edit'
let shown = ''
/** Use the sizes of the workspace on screen. */
function apply(force = false) {
  const now = space()
  if (now === shown && !force) return
  shown = now
  for (const name of Object.keys(LIMITS)) {
    const size = all[now]?.[name]
    if (typeof size === 'number') root.style.setProperty('--' + name, size + 'px')
    else root.style.removeProperty('--' + name)
  }
}
function keep(name: string, size?: number) {
  const sizes = (all[space()] ??= {})
  if (size === undefined) delete sizes[name]
  else sizes[name] = size
  try {
    localStorage.setItem(KEY, JSON.stringify(all))
  } catch {
    // The sizes then last until the page is closed.
  }
  apply(true)
}
new MutationObserver(() => apply()).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-space'] })

addEventListener('pointerdown', (e) => {
  const bar = (e.target as Element).closest?.<HTMLElement>('.splitter')
  const name = bar?.dataset.size
  if (!bar || !name || e.button) return
  e.preventDefault()
  const panel = name === 'left' ? bar.previousElementSibling : bar.nextElementSibling
  if (!panel) return
  const box = panel.getBoundingClientRect(),
    from = name === 'bottom' ? box.height : box.width,
    start = name === 'bottom' ? e.clientY : e.clientX,
    way = name === 'left' ? 1 : -1,
    [low, high] = LIMITS[name],
    most = Math.min(high, (name === 'bottom' ? innerHeight : innerWidth) * 0.7)
  bar.setPointerCapture(e.pointerId)
  const move = (m: PointerEvent) => root.style.setProperty('--' + name, Math.max(low, Math.min(most, from + way * ((name === 'bottom' ? m.clientY : m.clientX) - start))) + 'px')
  const up = () => {
    bar.removeEventListener('pointermove', move)
    const size = parseFloat(root.style.getPropertyValue('--' + name))
    if (size) keep(name, Math.round(size))
  }
  bar.addEventListener('pointermove', move)
  bar.addEventListener('lostpointercapture', up, { once: true })
})
addEventListener('dblclick', (e) => {
  const name = (e.target as Element).closest?.<HTMLElement>('.splitter')?.dataset.size
  if (name) keep(name)
})

let over: Element | null = null
addEventListener('pointerover', (e) => (over = (e.target as Element).closest?.('.shelf, .monitor, .controls-panel, .timeline') ?? over), { passive: true })
extra.maximize = () => {
  const main = editor()
  if (!main) return
  const big = main.querySelector('.big')
  big?.classList.remove('big')
  main.classList.toggle('has-big', !big && !!over?.isConnected)
  if (!big && over?.isConnected) over.classList.add('big')
}
extra['space-reset'] = () => {
  delete all[space()]
  keep('left')
}
extra.speed = () => {
  const box = document.querySelector<HTMLDetailsElement>('#inspector .speed')?.closest('details')
  if (!box) return
  box.open = true
  box.scrollIntoView({ block: 'nearest' })
  box.querySelector<HTMLInputElement>('input')?.focus()
}
