// The looks "Liquid glass" (glass.css) and "Android 17" (android.css on top of it), chosen in the settings.
// The usual look stays the default.
// This file switches it on and off, picks a cheaper version for weak devices, and makes the lenses:
// Chromium can bend what lies under an element with an SVG filter, like the rim of a drop of water does.
import './glass.css'
import './android.css'
import { light, phone } from './device'
import { extra } from './actions'
import { change, onSettings, SETTINGS, setting } from './settings'

SETTINGS.unshift({
  id: 'interface.look', group: 'Interface', label: 'Look', usual: '',
  note: 'Liquid glass is see-through like an iPhone, and tinted is easier to read. Android 17 has bold shapes in one color. The picture you edit is the same in all of them.',
  options: () => [['', 'Classic'], ['glass', 'Liquid glass'], ['tinted', 'Liquid glass, tinted'], ['android', 'Android 17']],
}, {
  id: 'interface.palette', group: 'Interface', label: 'Android colors', usual: '', note: 'For the Android 17 look.',
  options: () => [['', 'Blue'], ['green', 'Green'], ['rose', 'Rose'], ['amber', 'Amber'], ['violet', 'Violet']],
}, {
  id: 'interface.motion', group: 'Interface', label: 'Animations', usual: '',
  note: 'For liquid glass and Android 17. Many systems can switch animations off for all programs.',
  options: () => [['', 'Like the system'], ['on', 'Always'], ['off', 'Never']],
})

const KEY = 'monocut.look', root = document.documentElement
const FLOATING = '.menu, .toast, .recording, .palette, .sheet, .studio, [role=dialog], .shelf-tabs'
/** Only Chromium bends: other engines accept the rule and draw nothing. */
const bends = 'userAgentData' in navigator && !light
const known = new Set(['glass', 'tinted', 'android'])

/** Colors that move a pixel towards the middle, strongest at the rim: red sideways, green up and down. */
function lensMap(w: number, h: number, r: number, rim: number) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!, image = ctx.createImageData(w, h), d = image.data
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0; x < w; x++, i += 4) {
      // Distance to the edge of a rounded rectangle, and the direction to it.
      const px = x + 0.5 - w / 2, py = y + 0.5 - h / 2,
        qx = Math.abs(px) - w / 2 + r, qy = Math.abs(py) - h / 2 + r,
        corner = qx > 0 && qy > 0, out = corner ? Math.hypot(qx, qy) : Math.max(qx, qy),
        inside = r - out,
        bend = inside >= rim ? 0 : inside <= 0 ? 1 : (1 - inside / rim) ** 2,
        nx = corner ? qx / out : qx >= qy ? 1 : 0, ny = corner ? qy / out : qx >= qy ? 0 : 1
      d[i] = 128 - Math.sign(px) * nx * bend * 127
      d[i + 1] = 128 - Math.sign(py) * ny * bend * 127
      d[i + 2] = 128
      d[i + 3] = 255
    }
  ctx.putImageData(image, 0, 0)
  return canvas.toDataURL()
}

const SVG = 'http://www.w3.org/2000/svg'
const part = (name: string, values: Record<string, string | number>, ...inside: Element[]) => {
  const e = document.createElementNS(SVG, name)
  for (const [k, v] of Object.entries(values)) e.setAttribute(k, String(v))
  e.append(...inside)
  return e
}
const shelf = part('svg', { width: 0, height: 0, 'aria-hidden': 'true', style: 'position:absolute' })
const lenses = new Map<string, Element>()
let count = 0
/** One filter for every size, the last ones are kept. */
function lens(w: number, h: number, r: number) {
  const key = `${w} ${h} ${r}`
  let f = lenses.get(key)
  if (!f) {
    // Large windows get a coarser map: it is smooth anyway.
    const small = Math.min(1, 420 / Math.max(w, h)), size = (n: number) => Math.max(2, Math.round(n * small)), rim = Math.min(26, h / 2, w / 2)
    f = part('filter', { id: 'lens' + ++count, filterUnits: 'userSpaceOnUse', primitiveUnits: 'userSpaceOnUse', x: 0, y: 0, width: w, height: h, 'color-interpolation-filters': 'sRGB' },
      part('feImage', { href: lensMap(size(w), size(h), r * small, rim * small), x: 0, y: 0, width: w, height: h, preserveAspectRatio: 'none', result: 'map' }),
      part('feGaussianBlur', { in: 'SourceGraphic', stdDeviation: 9, result: 'soft' }),
      part('feDisplacementMap', { in: 'soft', in2: 'map', scale: 70, xChannelSelector: 'R', yChannelSelector: 'G' }))
    shelf.append(f)
  }
  lenses.delete(key)
  lenses.set(key, f)
  for (const [old, node] of lenses) {
    if (lenses.size <= 24) break
    lenses.delete(old)
    node.remove()
  }
  return `url(#${f.id}) saturate(1.7)`
}

const sizes = new ResizeObserver((list) => {
  for (const { target } of list) {
    const e = target as HTMLElement, w = e.offsetWidth, h = e.offsetHeight
    if (w < 40 || h < 24) continue
    const box = e.getBoundingClientRect()
    // Measured in the middle of its spring, it would be too small.
    places.set(e, new DOMRect(box.x + box.width / 2 - w / 2, box.y + (e.matches('.drop-menu') ? 0 : box.height / 2 - h / 2), w, h))
    const style = getComputedStyle(e), r = Math.min(parseFloat(style.borderTopLeftRadius) || 0, w / 2, h / 2)
    e.dataset.round = style.borderTopLeftRadius
    if (bends && !phone && root.dataset.look !== 'android' && style.backdropFilter !== 'none') e.style.setProperty('--lens', lens(w, h, Math.round(r)))
  }
})
/** Where floating things were last, because a removed one can no longer be measured. */
const places = new Map<HTMLElement, DOMRect>()
const moving = () => root.dataset.motion === 'on' && !!root.dataset.look
/** A menu or window that was closed leaves an empty pane behind, which shrinks away. */
function leave(e: HTMLElement) {
  const box = places.get(e)
  places.delete(e)
  if (!box || !moving()) return
  const ghost = document.createElement('div')
  ghost.className = 'ghost'
  ghost.setAttribute('aria-hidden', 'true')
  ghost.style.cssText = `left:${box.x}px;top:${box.y}px;width:${box.width}px;height:${box.height}px;border-radius:${e.dataset.round ?? '22px'}`
  // Not when the animation ends: it never does if movement is switched off in between.
  setTimeout(() => ghost.remove(), 220)
  document.body.append(ghost)
}
const find = (n: Node) => {
  if (!(n instanceof HTMLElement)) return
  if (n.matches(FLOATING)) sizes.observe(n)
  for (const e of n.querySelectorAll<HTMLElement>(FLOATING)) sizes.observe(e)
}
const arrivals = new MutationObserver((list) => {
  for (const m of list) {
    if (bends && !phone) m.addedNodes.forEach(find)
    m.removedNodes.forEach((n) => {
      if (!(n instanceof HTMLElement) || n.isConnected) return
      for (const e of n.matches(FLOATING) ? [n] : n.querySelectorAll<HTMLElement>(FLOATING)) {
        sizes.unobserve(e)
        leave(e)
      }
    })
  }
})

/** With the bar of tabs at the bottom, a tap has to bring its tools into view. */
document.addEventListener('click', (e) => {
  const tab = (e.target as Element | null)?.closest?.('.shelf-tabs button')
  if (!tab || !root.dataset.look || getComputedStyle(tab.parentElement!).position !== 'fixed') return
  requestAnimationFrame(() => {
    const body = document.querySelector('.shelf-body'), stage = document.querySelector('.monitor')
    if (!body) return
    const top = body.getBoundingClientRect().top - (stage?.getBoundingClientRect().height ?? 0) - 22
    scrollBy({ top, behavior: root.dataset.motion === 'on' ? 'smooth' : 'auto' })
  })
})

// --- Movement --------------------------------------------------------------------
/** The place of the last click, where a new look starts to spread. */
let spot = [0, 0]
addEventListener('pointerdown', (e) => {
  spot = [e.clientX, e.clientY]
  // Which way the drop behind the tabs is going to run.
  const tab = (e.target as Element).closest?.('.spaces button, .shelf-tabs button'), bar = tab?.parentElement
  if (!tab || !bar || !root.dataset.look) return
  const all = [...bar.children], from = all.findIndex((b) => b.getAttribute('aria-pressed') === 'true')
  bar.dataset.way = all.indexOf(tab) > from ? 'on' : 'back'
}, true)
const SHINES = '.home-card, .primary, .transport .controls, .spaces, .recent-project, .tool-row'
let lit: HTMLElement | null = null
addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse' || !moving() || root.dataset.look === 'android') return
  const now = (e.target as Element).closest?.<HTMLElement>(SHINES) ?? null
  if (now !== lit) {
    lit?.classList.remove('shine')
    now?.classList.add('shine')
    lit = now
  }
  if (!now) return
  const box = now.getBoundingClientRect()
  now.style.setProperty('--mx', e.clientX - box.x + 'px')
  now.style.setProperty('--my', e.clientY - box.y + 'px')
}, { passive: true })
addEventListener('pointerdown', (e) => {
  const pressed = moving() && root.dataset.look === 'android' && (e.target as Element).closest?.<HTMLElement>('.subtle, .primary, .menu button, .tools button, .recent-open')
  if (!pressed) return
  const box = pressed.getBoundingClientRect()
  pressed.style.setProperty('--rx', e.clientX - box.x + 'px')
  pressed.style.setProperty('--ry', e.clientY - box.y + 'px')
  pressed.classList.add('ripple')
  setTimeout(() => pressed.classList.remove('ripple'), 520)
}, { passive: true })
/** New content of a panel slides in: once for each change of the tab or the workspace. */
document.addEventListener('click', (e) => {
  if (!moving()) return
  const target = e.target as Element, way = (target.closest?.('.spaces, .shelf-tabs') as HTMLElement | null)?.dataset.way === 'back' ? -1 : 1
  // The contents move, never the scrolling box around them: Chromium can lose clicks on a box that was moved.
  const slide = (selector: string, from: Keyframe, ms: number, most = 18) =>
    requestAnimationFrame(() => document.querySelectorAll(selector).forEach((p, i) => i < most && p.animate([from, {}], { duration: ms, easing: 'cubic-bezier(.2,.9,.3,1)' })))
  if (target.closest?.('.shelf-tabs button')) slide('.shelf-body > *', { opacity: 0, translate: getComputedStyle(target.closest('.shelf-tabs')!).position === 'fixed' ? `${way * 26}px 0` : `0 ${way * 22}px` }, 300)
  else if (target.closest?.('.spaces button')) slide(':is(.shelf-body, .inspector, .grade, .mixer) > *', { opacity: 0, translate: `${way * 30}px 0` }, 340, 40)
  else if (target.closest?.('.play')) slide('.play svg', { scale: 0.4, opacity: 0 }, 220)
})

const calm = matchMedia('(prefers-reduced-motion:reduce)')
function move() {
  const wish = setting('interface.motion')
  root.dataset.motion = !light && (wish === 'on' || (wish !== 'off' && !calm.matches)) ? 'on' : 'off'
}
calm.addEventListener('change', move)

function put(look: string) {
  if (look) root.dataset.look = look
  else delete root.dataset.look
  if (light) root.dataset.glass = 'plain'
  arrivals.disconnect()
  sizes.disconnect()
  document.querySelectorAll<HTMLElement>(FLOATING).forEach((e) => e.style.removeProperty('--lens'))
  if (look) {
    document.body.append(shelf)
    find(document.body)
    arrivals.observe(document.body, { childList: true, subtree: true })
  } else {
    places.clear()
    lit?.classList.remove('shine')
    lit = null
  }
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', look ? '#10151f' : '#1d1d1d')
}
function wear(look: string, pour = false) {
  if (!known.has(look)) look = ''
  if ((root.dataset.look ?? '') === look) return
  if (!pour || root.dataset.motion !== 'on' || !document.startViewTransition) return put(look)
  root.style.setProperty('--px', (spot[0] || innerWidth / 2) + 'px')
  root.style.setProperty('--py', (spot[1] || innerHeight / 2) + 'px')
  root.classList.add('pouring')
  document.startViewTransition(() => put(look)).finished.finally(() => root.classList.remove('pouring'))
}
/** The entry in the Window menu goes from one look to the next. */
const ROUND = ['', 'glass', 'android']
extra.look = () => change('interface.look', ROUND[(ROUND.indexOf(String(setting('interface.look')).replace('tinted', 'glass')) + 1) % ROUND.length])

// The settings arrive a moment after the first picture. Until then the last look is used.
move()
try {
  wear(localStorage.getItem(KEY) ?? '')
} catch {
  // A blocked store: the look comes with the settings.
}
let started = false
onSettings(() => {
  const look = String(setting('interface.look') ?? '')
  move()
  root.dataset.palette = String(setting('interface.palette') ?? '')
  wear(look, started)
  started = true
  try {
    if (look) localStorage.setItem(KEY, look)
    else localStorage.removeItem(KEY)
  } catch {
    // Only the first moment after a start is affected.
  }
})
