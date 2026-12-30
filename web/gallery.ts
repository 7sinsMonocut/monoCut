// Live previews for the library: the real effects and backgrounds in small, moving under the pointer.
import { el } from './controls'
import type { Look } from './look'
import { shade } from './shade'
import { flowPass, isFlow } from './flow'
import { EFFECTS, only, stackAt, stepOf } from './stylize'
import { PROPS, value } from './look'
import { drawBackdrop } from './backdrop'
import { blend } from './draw'

const W = 160,
  H = 90
type Paint = (ctx: CanvasRenderingContext2D, seconds: number) => void
const waiting: (() => void)[] = []
let busy = 0
/** A few at a time, so opening a long list never stalls. */
function work() {
  busy = 0
  const until = performance.now() + 10
  while (waiting.length && performance.now() < until) waiting.shift()!()
  if (waiting.length) busy = requestAnimationFrame(work)
}
const seen = new IntersectionObserver((list) => {
  for (const e of list) {
    if (!e.isIntersecting) continue
    seen.unobserve(e.target)
    waiting.push((e.target as HTMLElement & { show: () => void }).show)
    busy ||= requestAnimationFrame(work)
  }
}, { rootMargin: '120px' })

/** Do something the first time an element comes into view. */
export function whenSeen(node: HTMLElement, show: () => void) {
  Object.assign(node, { show: () => node.isConnected && show() })
  seen.observe(node)
}
export function liveCard(label: string, about: string, paint: Paint, click: () => unknown) {
  const b = el('button', '', 'card'),
    c = el('canvas'),
    ctx = c.getContext('2d')!
  c.width = W
  c.height = H
  const show = (s: number) => {
    ctx.clearRect(0, 0, W, H)
    paint(ctx, s)
  }
  b.append(c, el('span', label))
  b.title = about ? `${label}: ${about}` : label
  b.dataset.find = `${label} ${about}`.toLowerCase()
  b.onclick = click
  let run = 0
  const play = () => {
    if (run || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const from = performance.now()
    const next = () => {
      if (!b.isConnected) return (run = 0)
      show(4 + (performance.now() - from) / 1000)
      run = requestAnimationFrame(next)
    }
    run = requestAnimationFrame(next)
  }
  const stop = () => {
    cancelAnimationFrame(run)
    if (run) show(4)
    run = 0
  }
  b.onpointerenter = b.onfocus = play
  b.onpointerleave = b.onblur = stop
  Object.assign(b, { show: () => b.isConnected && show(4) })
  seen.observe(b)
  return b
}
let scene: HTMLCanvasElement | undefined,
  drawn: HTMLCanvasElement | undefined
export const sampleArt = () => sample()
/** A small landscape that shows color, edges, bright spots and shade. */
function sample() {
  if (scene) return scene
  scene = el('canvas')
  scene.width = W
  scene.height = H
  const c = scene.getContext('2d')!,
    sky = c.createLinearGradient(0, 0, 0, H)
  for (const [at, color] of [[0, '#1c2f6b'], [0.45, '#b0609a'], [0.7, '#ffb27a']] as const) sky.addColorStop(at, color)
  c.fillStyle = sky
  c.fillRect(0, 0, W, H)
  c.fillStyle = '#fff6da'
  c.beginPath()
  c.arc(108, 46, 13, 0, 7)
  c.fill()
  for (const [color, y, a] of [['#53407f', 58, 9], ['#2c2857', 68, 7], ['#14142f', 78, 5]] as const) {
    c.fillStyle = color
    c.beginPath()
    c.moveTo(0, H)
    for (let x = 0; x <= W; x += 4) c.lineTo(x, y + Math.sin(x * 0.06 + a) * a + Math.sin(x * 0.17 + a) * 2.5)
    c.lineTo(W, H)
    c.fill()
  }
  c.drawImage(person(), 0, 0)
  return scene
}
/** A small person, for cards that move something. */
export const figure = () => person()
function person() {
  if (drawn) return drawn
  drawn = el('canvas')
  drawn.width = W
  drawn.height = H
  const c = drawn.getContext('2d')!
  c.fillStyle = '#e8506a'
  c.beginPath()
  c.moveTo(36, 78)
  c.quadraticCurveTo(38, 44, 52, 43)
  c.quadraticCurveTo(66, 44, 68, 78)
  c.fill()
  c.fillStyle = '#ffd9bd'
  c.beginPath()
  c.arc(52, 32, 11, 0, 7)
  c.fill()
  c.fillStyle = '#3a2a55'
  c.beginPath()
  c.arc(52, 29, 12.5, Math.PI * 0.95, Math.PI * 2.05)
  c.fill()
  return drawn
}
/** With `own`, a finished look instead of one effect at its first settings. */
export function effectArt(id: string, own?: Look): Paint {
  const e = EFFECTS[id],
    look: Look = own ?? { s: { fx: id } },
    around = e?.group === 'Around it' && id !== 'corners'
  return (ctx, seconds) => {
    const stack = stackAt(look, (n) => {
      if (own) return value(own, n, 0)
      // What is animated in use also moves here.
      if (e.group === 'Appear' && ['Shown', 'Gone'].some((w) => n.endsWith(w))) return 50 - 50 * Math.cos((seconds - 4) * 1.6 + 1.5)
      // Dots and lamps would vanish in a picture this small.
      if (/^fx(Halftone|Bulbs|Paint)Grain$/.test(n)) return PROPS[n].def * 3
      return PROPS[n].def * (around && !/Way|Power|Pulse|Soft/.test(n) ? 2.4 : 1)
    })
    if (around) {
      ctx.fillStyle = '#4b5568'
      ctx.fillRect(0, 0, W, H)
    }
    const picture = around ? person() : sample(), out = stack && shade().effects(picture, stack, H / 100, seconds, [(seconds - 4) % 1.4, 3600])
    if (out ?? own) ctx.drawImage(out ?? picture, 0, 0)
  }
}
let night: HTMLCanvasElement | undefined
/** The same place later and from the other side. */
function other() {
  if (night) return night
  night = el('canvas')
  night.width = W
  night.height = H
  const c = night.getContext('2d')!
  c.translate(W, 0)
  c.scale(-1, 1)
  c.drawImage(shade().effects(sample(), only('duotone', { mix: 88 }, { dark: '#0a1a3c', light: '#9fe8ff' }), H / 100, 0) ?? sample(), 0, 0)
  return night
}
/** The real transition between two small pictures, there and back. */
export function transitionArt(id: string): Paint {
  let small: HTMLCanvasElement | undefined
  return (ctx, seconds) => {
    const round = (seconds - 4) / 1.7,
      back = Math.floor(round) % 2 === 1,
      [a, b] = back ? [other(), sample()] : [sample(), other()],
      u = seconds === 4 ? 0.4 : Math.min(1, Math.max(0, ((round % 1) * 1.7 - 0.35) / 0.9))
    if (!id) return ctx.drawImage(seconds === 4 || u < 0.5 ? a : b, 0, 0)
    if (isFlow(id)) {
      const after = u >= 0.5, image = after ? b : a, middle: [number, number] = [0, 0],
        stack = flowPass(id, after, (ms) => (after ? 2 - 2 * u : 2 * u) + (after ? -ms : ms) / 200, 1, middle, middle)
      return ctx.drawImage(stack ? (shade().effects(image, stack, H / 100, seconds) ?? image) : image, 0, 0)
    }
    if (EFFECTS[id]?.two) {
      const out = shade().cross(a, b, stepOf(id, undefined, (n) => PROPS[n].def), u, H / 100, seconds)
      return ctx.drawImage(out ?? (u < 0.5 ? a : b), 0, 0)
    }
    blend(ctx, a, b, id, u, (image, w, h, amount) => {
      // Small and large again is blur enough here.
      small ??= el('canvas')
      const k = 1 + amount / 9
      small.width = w / k
      small.height = h / k
      small.getContext('2d')!.drawImage(image, 0, 0, small.width, small.height)
      return small
    }, (image, stack) => shade().effects(image, stack, H / 100, seconds) ?? image)
  }
}
export function backdropArt(look: Look): Paint {
  return (ctx, seconds) => {
    const out = drawBackdrop({ ...look, s: { ...look.s, clear: '' } }, seconds * 1000, W, H)
    if (out) ctx.drawImage(out, 0, 0)
  }
}
/** A field that narrows the cards below it. */
export function finder(root: HTMLElement, label: string) {
  const input = el('input', '', 'find')
  input.type = 'search'
  input.placeholder = label
  input.setAttribute('aria-label', label)
  input.oninput = () => {
    const words = input.value.toLowerCase().trim().split(/\s+/).filter(Boolean)
    for (const c of root.querySelectorAll<HTMLElement>('.card')) {
      const all = c.dataset.find ?? c.textContent!.toLowerCase()
      c.hidden = !words.every((w) => all.includes(w))
    }
    // A heading without cards says nothing.
    for (const g of root.querySelectorAll<HTMLElement>('.cards')) {
      g.hidden = ![...g.children].some((c) => !(c as HTMLElement).hidden)
      const title = g.previousElementSibling as HTMLElement | null
      if (title?.classList.contains('shelf-title')) title.hidden = g.hidden
    }
  }
  return input
}
