// Drawing by hand on the preview, frame by frame: pens, areas, a paint bucket, a rubber, the pictures before and
// after shining through, and a strip with all pictures over the tracks. What is drawn is a layer like any other.
import { addLayer, extra } from './actions'
import { emit, toast } from './bus'
import { el } from './controls'
import { boxOf } from './gizmo'
import { closeGraph } from './graph'
import { line, pickOne, press, section, sync } from './inspector'
import { layers, ownLane, type Layer } from './layers'
import { text } from './look'
import { isPlaying, monitorTime, onFrame, sequence } from './monitor'
import { calm, celAt, dotsOf, drawCel, drawStroke, flood, framesOf, lengthOf, MOST_CELS, pack, startOf, type Cel, type Dot, type Film, type Stroke } from './sketch'
import { LayerTarget, onSelection, target } from './target'
import { area, outlines, simple } from './trace'
import { timeOf } from './warp'

type Tool = 'pen' | 'ink' | 'marker' | 'shape' | 'fill' | 'rub'
const TOOLS: [Tool, string, string, string][] = [
  ['pen', 'Pen', 'p', 'An even line'],
  ['ink', 'Ink', 'b', 'A line that gets thicker with the pressure of the pen. With a mouse a slow line is thicker'],
  ['marker', 'Marker', 'm', 'A wide line that shows what is under it'],
  ['shape', 'Shape', 's', 'Draw around an area to fill it'],
  ['fill', 'Fill', 'g', 'Click into an area with lines around it. Small holes in the lines do not matter'],
  ['rub', 'Rubber', 'e', 'Rub out'],
]
const INKS = ['#111114', '#ffffff', '#e5484d', '#f5a524', '#ffd60a', '#30a46c', '#0091ff', '#8e4ec6', '#ffd9c2', '#7a4a2b']
const state = { tool: 'ink' as Tool, color: INKS[0], size: { pen: 7, ink: 12, marker: 46, shape: 0, fill: 0, rub: 40 }, under: false, before: 1, after: 0 }
let shown = false
let box: { root: HTMLElement; strip: HTMLElement; tools: HTMLElement; count: HTMLElement; hold: HTMLInputElement; fps: HTMLInputElement; end: HTMLSelectElement; color: HTMLInputElement; size: HTMLInputElement; under: HTMLElement; befores: HTMLSelectElement; afters: HTMLSelectElement } | undefined
let paper: { root: HTMLElement; ghost: HTMLCanvasElement; live: HTMLCanvasElement } | undefined

const own = () => {
  const t = target()
  return t instanceof LayerTarget && t.layer.gen === 'sketch' && t.layer.look?.f ? t : undefined
}
const film = () => own()?.layer.look!.f
/** The picture under the playhead. After the end it is the last one. */
function here(): number {
  const t = own(), f = film()
  if (!t || !f) return 0
  const i = celAt(f, t.time)
  return i < 0 ? f.cels.length - 1 : i
}
/** `seen` is a time in the film that the layer has to reach. */
function change(next: Film, tag = '', seen = 0) {
  const t = own()
  if (!t) return
  const l = t.layer, was = lengthOf(l.look!.f!), now = lengthOf(next), fields: Partial<Layer> = { look: { ...l.look, f: next } }
  // The layer grows with the film as long as nobody has cut it.
  const to = Math.ceil(Math.max(seen, now > was && l.from === 0 && l.to >= was - 1 ? now : 0))
  if (to > l.to) {
    fields.to = to
    fields.lane = ownLane(layers, { ...l, to })
  }
  t.patch(fields, tag)
}
const cel = (f: Film, i: number, fn: (c: Cel) => Cel): Film => ({ ...f, cels: f.cels.map((c, n) => (n === i ? fn(c) : c)) })
function go(i: number, f = film()) {
  const t = own()
  if (!t || !f) return
  i = Math.max(0, Math.min(f.cels.length - 1, i))
  const at = Math.max(t.layer.from, startOf(f, i))
  if (isPlaying()) emit('cmd', 'shuttle-stop')
  emit('seek', Math.ceil(t.layer.start + timeOf(t.layer, at)))
}
function add(copy: boolean) {
  const f = film(), i = here()
  if (!f || own()!.locked) return emit('error', 'This item is locked. Unlock it to edit.')
  if (f.cels.length >= MOST_CELS) return emit('error', 'This drawing has as many pictures as it can hold.')
  const next = { ...f, cels: [...f.cels.slice(0, i + 1), { n: f.cels[i].n, s: copy ? [...f.cels[i].s] : [] }, ...f.cels.slice(i + 1)] }
  const l = own()!.layer, seq = sequence(), last = startOf(next, i + 2)
  if (seq.clips.length && l.start + timeOf({ ...l, to: Math.max(l.to, last) }, startOf(next, i + 1)) >= seq.total - 1) return emit('error', 'The video ends here. Add something to the main track to go on drawing.')
  change(next, '', last)
  go(i + 1, next)
}
function remove() {
  const f = film(), i = here()
  if (!f) return
  if (f.cels.length < 2) return change(cel(f, i, (c) => ({ ...c, s: [] })))
  const next = { ...f, cels: f.cels.filter((_, n) => n !== i) }
  change(next)
  go(Math.min(i, next.cels.length - 1), next)
}
function hold(n: number) {
  const f = film(), i = here()
  if (!f || !Number.isFinite(n)) return
  const next = cel(f, i, (c) => ({ ...c, n: Math.max(1, Math.min(1000, Math.round(n))) }))
  change(next, 'hold')
  go(i, next)
}

/** From the screen to the units of the film. */
function placing() {
  const t = own(), f = film(), b = t && boxOf(t)
  if (!t || !f || !b || !paper) return
  const seq = sequence(), r = paper.root.getBoundingClientRect(), k = r.width / seq.width, a = (b.rotation * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a),
    mx = text(t.look, 'flipX') ? -1 : 1, my = text(t.look, 'flipY') ? -1 : 1
  return {
    /** Units of the film in one pixel of the screen. */
    unit: f.w / Math.max(1e-6, b.w * k),
    to(e: { clientX: number; clientY: number }): [number, number] {
      const x = (e.clientX - r.left) / k - b.cx, y = (e.clientY - r.top) / k - b.cy
      return [((mx * (x * cos + y * sin)) / b.w + 0.5) * f.w, ((my * (y * cos - x * sin)) / b.h + 0.5) * f.h]
    },
    /** Lets a canvas over the preview be drawn on in units of the film. */
    on(ctx: CanvasRenderingContext2D) {
      const d = ctx.canvas.width / seq.width
      ctx.setTransform(d, 0, 0, d, 0, 0)
      ctx.translate(b.cx, b.cy)
      ctx.rotate(a)
      ctx.scale((mx * b.w) / f.w, (my * b.h) / f.h)
      ctx.translate(-f.w / 2, -f.h / 2)
    },
  }
}
const wipe = (c: HTMLCanvasElement) => {
  const ctx = c.getContext('2d')!
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, c.width, c.height)
  return ctx
}
let ghosts = ''
const names = new WeakMap<object, number>()
let named = 0
const nameOf = (o: object) => names.get(o) ?? (names.set(o, ++named), named)
let sheet: HTMLCanvasElement | undefined
/** The pictures before are red and those after it blue, fainter with every step. */
function shine() {
  if (!paper) return
  const f = film(), i = here(), p = placing(), c = paper.ghost, playing = isPlaying()
  const list = !f || !p || playing ? [] : [
    ...Array.from({ length: state.before }, (_, n) => ({ i: i - n - 1, n, ink: '#ff3b30' })), ...Array.from({ length: state.after }, (_, n) => ({ i: i + n + 1, n, ink: '#0a84ff' })),
  ].filter((g) => f.cels[g.i]?.s.length)
  const b = own() && boxOf(own()!), key = JSON.stringify([c.width, c.height, b, own()?.look?.s?.flipX, own()?.look?.s?.flipY, list.map((g) => [nameOf(f!.cels[g.i]), g.n, g.ink])])
  if (key === ghosts) return
  ghosts = key
  const ctx = wipe(c)
  for (const g of list.reverse()) {
    sheet ??= el('canvas')
    const k = Math.min(1, 1400 / Math.max(f!.w, f!.h))
    sheet.width = Math.round(f!.w * k)
    sheet.height = Math.round(f!.h * k)
    const s = sheet.getContext('2d')!
    drawCel(s, f!, g.i)
    s.setTransform(1, 0, 0, 1, 0, 0)
    s.globalCompositeOperation = 'source-atop'
    s.globalAlpha = 0.75
    s.fillStyle = g.ink
    s.fillRect(0, 0, sheet.width, sheet.height)
    s.globalAlpha = 1
    s.globalCompositeOperation = 'source-over'
    p!.on(ctx)
    ctx.globalAlpha = 0.38 / (g.n + 1)
    ctx.drawImage(sheet, 0, 0, f!.w, f!.h)
  }
}

let penSeen = 0
let busy = false
function down(e: PointerEvent) {
  if (e.button || busy) return
  // A hand that rests on the screen beside the pen draws nothing.
  if (e.pointerType === 'pen') penSeen = e.timeStamp
  else if (e.pointerType === 'touch' && penSeen && e.timeStamp - penSeen < 20000) return
  e.preventDefault()
  e.stopPropagation()
  ;(document.activeElement as HTMLElement | null)?.blur?.()
  if (isPlaying()) return emit('cmd', 'shuttle-stop')
  const t = own(), f = film(), p = placing()
  if (!t || !f) return
  if (t.locked) return emit('error', 'This item is locked. Unlock it to edit.')
  if (!p) return emit('error', 'The drawing cannot be seen here. Move the playhead onto it, and turn it off in 3D while you draw.')
  const i = here(), { tool, color } = state, base = f.cels[i].s
  if (base.length >= 5000) return emit('error', 'This picture is full. Go on in a new one.')
  if (tool === 'fill') return pour(f, i, ...p.to(e))
  busy = true
  const size = state.size[tool], dots: Dot[] = [], id = e.pointerId, tag = 'stroke' + e.timeStamp, ctx = wipe(paper!.live)
  let press = 0.55, last = e
  const soft = tool === 'ink', steady = p.unit * 3
  const note = (q: PointerEvent) => {
    const [x, y] = p.to(q), was = dots.at(-1)
    if (!soft) press = 1
    else if (q.pointerType === 'pen') press = Math.max(0.06, q.pressure ** 0.85)
    else if (was) {
      // Fast lines are thin. Measured on the screen, so that it feels the same at every size.
      const speed = Math.hypot(q.clientX - last.clientX, q.clientY - last.clientY) / Math.max(1, q.timeStamp - last.timeStamp)
      press += (Math.max(0.3, 1 - speed * 0.28) - press) * 0.25
    }
    last = q
    dots.push([x, y, press])
  }
  const made = (done: boolean): Stroke => {
    const way = calm(dots, steady)
    // Without a pen the ends get thin by themselves.
    if (done && soft && e.pointerType !== 'pen' && way.length > 4) {
      const n = Math.min(6, Math.floor(way.length / 2))
      way.forEach((d, k) => (d[2] *= Math.min(1, (Math.min(k, way.length - 1 - k) + 1) / n)))
    }
    return { c: color, w: tool === 'shape' ? 0 : size, ...(tool === 'marker' && { a: 45 }), ...(tool === 'shape' ? { is: 'area' as const } : tool === 'rub' ? { is: 'rub' as const } : {}), ...(state.under && tool !== 'rub' && { u: true as const }), p: pack(way) }
  }
  const put = (s: Stroke) => change(cel(f, i, (c) => ({ ...c, s: [...base, s] })), tag)
  let asked = 0
  const show = () => {
    asked = 0
    if (!busy) return
    // The rubber works on the picture itself, everything else is laid over it until the pen is lifted.
    if (tool === 'rub') return put(made(false))
    wipe(paper!.live)
    p.on(ctx)
    drawStroke(ctx, made(false), [calm(dots, steady)])
  }
  const move = (q: PointerEvent) => {
    if (q.pointerId !== id) return
    const all = q.getCoalescedEvents?.() ?? []
    for (const one of all.length ? all : [q]) note(one)
    asked ||= requestAnimationFrame(show)
  }
  const stop = (q: PointerEvent) => {
    if (q.pointerId !== id) return
    removeEventListener('pointermove', move, true)
    removeEventListener('pointerup', stop, true)
    removeEventListener('pointercancel', stop, true)
    cancelAnimationFrame(asked)
    busy = false
    // A gesture of the system took the pointer away: nothing was meant to be drawn.
    if (q.type === 'pointercancel') return void wipe(paper!.live)
    if (tool !== 'shape' || dots.length > 2) put(made(true))
    fresh = true
  }
  note(e)
  asked = requestAnimationFrame(show)
  addEventListener('pointermove', move, true)
  addEventListener('pointerup', stop, true)
  addEventListener('pointercancel', stop, true)
}
/** The line over the preview goes when the picture under it has it. */
let fresh = false

const within = (loops: Dot[][], x: number, y: number) => {
  let hit = false
  for (const l of loops) for (let i = 0, j = l.length - 1; i < l.length; j = i++) if (l[i][1] > y !== l[j][1] > y && x < ((l[j][0] - l[i][0]) * (y - l[i][1])) / (l[j][1] - l[i][1]) + l[i][0]) hit = !hit
  return hit
}
function pour(f: Film, i: number, x: number, y: number) {
  if (x < 0 || y < 0 || x >= f.w || y >= f.h) return
  const k = Math.min(1, 1200 / Math.max(f.w, f.h)), c = el('canvas'), list = f.cels[i].s
  c.width = Math.round(f.w * k)
  c.height = Math.round(f.h * k)
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  drawCel(ctx, f, i)
  const { data } = ctx.getImageData(0, 0, c.width, c.height), at = (Math.floor(y * k) * c.width + Math.floor(x * k)) * 4, paint = [1, 3, 5].map((n) => parseInt(state.color.slice(n, n + 2), 16))
  if (data[at + 3] > 200) {
    // Filled already: the area gets another color.
    const old = list.map((s) => s.is === 'area' && [1, 3, 5].every((n, j) => Math.abs(parseInt(s.c.slice(n, n + 2), 16) - data[at + j]) < 6) && within(dotsOf(s), x, y)).lastIndexOf(true)
    if (old >= 0) return change(cel(f, i, (q) => ({ ...q, s: q.s.map((s, n) => (n === old ? { ...s, c: state.color } : s)) })))
    if (paint.every((v, j) => Math.abs(v - data[at + j]) < 3)) return
  }
  const got = flood(data, c.width, c.height, x * k, y * k, 4)
  if (!got) return toast('Click into an area, not onto a line')
  const loops = outlines(got, c.width, c.height).filter((l) => Math.abs(area(l)) > 4).map((l) => simple(l, 0.6).map(([u, v]): Dot => [(u + 0.5) / k, (v + 0.5) / k, 1])).filter((l) => l.length > 2)
  if (!loops.length) return
  const clear = data[at + 3] < 90
  change(cel(f, i, (q) => ({ ...q, s: [...q.s, { c: state.color, w: 0, is: 'area', ...(clear && { u: true as const }), p: loops.map(pack).join(' ') }] })))
}

function lay() {
  const stage = document.querySelector<HTMLElement>('#stage'), monitor = document.querySelector<HTMLCanvasElement>('#monitor')
  if (!shown || !stage || !monitor) return
  if (paper?.root.parentElement !== stage) {
    const root = el('div', '', 'paper'), ghost = el('canvas'), live = el('canvas')
    root.append(ghost, live)
    root.addEventListener('pointerdown', down)
    root.addEventListener('contextmenu', (e) => e.preventDefault())
    root.setAttribute('aria-label', 'Drawing surface')
    stage.append(root)
    paper = { root, ghost, live }
    ghosts = ''
    new ResizeObserver(() => (lay(), shine())).observe(stage)
  }
  const { width: W, height: H } = sequence(), k = Math.min(stage.clientWidth / W, stage.clientHeight / H), w = W * k, h = H * k, d = Math.min(2, devicePixelRatio || 1)
  Object.assign(paper!.root.style, { width: w + 'px', height: h + 'px', left: (stage.clientWidth - w) / 2 + 'px', top: (stage.clientHeight - h) / 2 + 'px' })
  paper!.root.dataset.tool = state.tool
  for (const c of [paper!.ghost, paper!.live]) if (c.width !== Math.round(w * d) || c.height !== Math.round(h * d)) (c.width = Math.round(w * d)), (c.height = Math.round(h * d))
}

const thumbs = new WeakMap<Cel, HTMLCanvasElement>()
const later = new IntersectionObserver((all) => {
  for (const { target: b, isIntersecting } of all) {
    const f = film(), i = Number((b as HTMLElement).dataset.i), c = f?.cels[i]
    if (!isIntersecting || !c || b.querySelector('canvas')) continue
    let pic = thumbs.get(c)
    if (!pic || pic.isConnected) {
      pic = el('canvas')
      pic.height = 108
      pic.width = Math.max(20, Math.min(240, Math.round((108 * f.w) / f.h)))
      drawCel(pic.getContext('2d')!, f, i)
      thumbs.set(c, pic)
    }
    b.prepend(pic)
  }
})
let strip: Cel[] = []
function paint() {
  const t = own(), f = film()
  if (!box || !t || !f) return
  if (f.cels.length !== strip.length || f.cels.some((c, i) => c !== strip[i])) {
    const old = [...box.strip.children] as HTMLElement[]
    f.cels.forEach((c, i) => {
      if (old[i] && strip[i] === c) return
      const b = el('button', '', 'cel')
      b.dataset.i = String(i)
      b.setAttribute('aria-label', `Picture ${i + 1}`)
      b.append(el('span', String(i + 1)), ...(c.n > 1 ? [el('small', '×' + c.n)] : []))
      b.onclick = () => (go(i), b.blur())
      if (old[i]) old[i].replaceWith(b)
      else box!.strip.append(b)
      later.observe(b)
    })
    for (const b of old.slice(f.cels.length)) b.remove()
    strip = f.cels
  }
  const i = here()
  ;[...box.strip.children].forEach((b, n) => {
    if (b.getAttribute('aria-pressed') === String(n === i)) return
    b.setAttribute('aria-pressed', String(n === i))
    if (n === i) b.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  })
  const set = (input: HTMLInputElement | HTMLSelectElement, v: string) => document.activeElement !== input && (input.value = v)
  box.count.textContent = `${i + 1} / ${f.cels.length}`
  set(box.hold, String(f.cels[i].n))
  set(box.fps, String(f.fps))
  set(box.end, f.end ?? '')
  set(box.color, state.color)
  set(box.befores, String(state.before))
  set(box.afters, String(state.after))
  const sized = state.size[state.tool] > 0
  box.size.disabled = !sized
  if (sized) set(box.size, String(state.size[state.tool]))
  box.under.setAttribute('aria-pressed', String(state.under))
  for (const b of box.tools.children) b.setAttribute('aria-pressed', String((b as HTMLElement).dataset.tool === state.tool))
}
function choose(tool: Tool) {
  state.tool = tool
  if (paper) paper.root.dataset.tool = tool
  paint()
}
function typed(e: KeyboardEvent) {
  if (!shown || document.querySelector('dialog[open]') || (e.target as HTMLElement).closest?.('input:not([type=range]):not([type=color]),textarea,select,[contenteditable]')) return
  if (e.ctrlKey || e.metaKey || e.altKey) return
  const key = e.key.toLowerCase(), t = TOOLS.find((x) => x[2] === key), step = (by: number) => (state.size[state.tool] &&= Math.max(1, Math.min(300, Math.round(state.size[state.tool] * by + Math.sign(by - 1)))))
  if (t) choose(t[0])
  else if (key === 'arrowleft' || key === ',') go(here() - 1)
  else if (key === 'arrowright' || key === '.') go(here() + 1)
  else if (key === 'n') add(false)
  else if (key === 'd') add(true)
  else if (key === 'delete' || key === 'backspace') remove()
  else if (key === '[' || key === ']') step(key === ']' ? 1.15 : 1 / 1.15), paint()
  else if (key === 'o') (state.before = state.before ? 0 : 1), paint(), shine()
  else if (key === 'escape') open(false)
  else return
  e.preventDefault()
  e.stopImmediatePropagation()
}
function build(root: HTMLElement) {
  const tool = (words: string, title: string, click: () => void) => {
    const b = el('button', words, 'subtle')
    b.title = title
    b.onclick = () => (click(), b.blur())
    return b
  }
  const mini = <T extends HTMLElement>(name: string, input: T, label = name) => {
    const l = el('label', '', 'mini')
    input.setAttribute('aria-label', label)
    l.append(el('span', name), input)
    return l
  }
  const number = (min: number, max: number, set: (v: number) => void) => {
    const input = el('input')
    Object.assign(input, { type: 'number', min, max, step: 1, onchange: () => (input.value && input.checkValidity() && set(input.valueAsNumber), input.blur()) })
    return input
  }
  const pick = (options: [string, string][], set: (v: string) => void) => {
    const input = el('select')
    for (const [id, name] of options) input.add(new Option(name, id))
    input.onchange = () => (set(input.value), input.blur())
    return input
  }
  const tools = el('div', '', 'seg'), color = el('input'), inks = el('div', '', 'inks'), size = el('input'), count = el('b', '', 'count'), strip_ = el('div', '', 'cels')
  for (const [id, name, key, about] of TOOLS) {
    const b = tool(name, `${about} (${key.toUpperCase()})`, () => choose(id))
    b.dataset.tool = id
    tools.append(b)
  }
  Object.assign(color, { type: 'color', oninput: () => ((state.color = color.value.toLowerCase()), state.tool === 'rub' && choose('ink')) })
  color.setAttribute('aria-label', 'Color of the pen')
  for (const c of INKS) {
    const b = tool('', c, () => ((state.color = c), (color.value = c), state.tool === 'rub' && choose('ink')))
    b.style.background = c
    b.setAttribute('aria-label', 'Color ' + c)
    inks.append(b)
  }
  Object.assign(size, { type: 'range', min: 1, max: 200, step: 1, oninput: () => (state.size[state.tool] = size.valueAsNumber), onchange: () => size.blur() })
  const under = tool('Behind', 'New lines lie under what is there already', () => ((state.under = !state.under), paint())),
    steps: [string, string][] = ['None', '1', '2', '3', '4'].map((n, i) => [String(i), n]), glow = (side: 'before' | 'after') => pick(steps, (v) => ((state[side] = Number(v)), shine())),
    befores = glow('before'), afters = glow('after'), times = number(1, 1000, hold), fps = number(1, 60, (v) => film() && (change({ ...film()!, fps: v }), go(here()))),
    end = pick([['', 'Last one stays'], ['loop', 'Again and again'], ['gone', 'Nothing']], (v) => {
      const { end: _, ...f } = film()!
      change(v ? { ...f, end: v as 'loop' | 'gone' } : f)
    }), close = tool('×', 'Back to the timeline (Esc)', () => open(false))
  close.setAttribute('aria-label', 'Close the drawing')
  const first = el('div', '', 'graph-head'), second = el('div', '', 'graph-head')
  first.append(tools, color, inks, mini('Size', size, 'Width of the pen'), under, close)
  second.append(tool('+ New', 'A new picture after this one (N)', () => add(false)), tool('Copy', 'The same picture once more, to change it a little (D)', () => add(true)), tool('Delete', 'Delete this picture (Del)', remove),
    tool('‹', 'The picture before (←)', () => go(here() - 1)), count, tool('›', 'The next picture (→)', () => go(here() + 1)),
    mini('Hold', times, 'Frames this picture is held'), mini('Per second', fps, 'Pictures per second'), mini('Then', end, 'After the last picture'), mini('Show before', befores, 'Pictures before that shine through'), mini('after', afters, 'Pictures after that shine through'))
  root.replaceChildren(first, second, strip_)
  for (const kind of ['click', 'dblclick', 'contextmenu'] as const) root.addEventListener(kind, (e) => e.stopPropagation())
  box = { root, strip: strip_, tools, count, hold: times, fps, end, color, size, under, befores, afters }
  strip = []
}
function open(on: boolean) {
  if (on && !own()) return
  if (on) closeGraph()
  if (on !== shown) (on ? addEventListener : removeEventListener)('keydown', typed as EventListener, true)
  shown = on
  if (!on) {
    paper?.root.remove()
    paper = undefined
  }
  document.querySelector('#stage')?.classList.toggle('flipping', on)
  flipPanel()
}
/** Called after every render of the editor. */
export function flipPanel() {
  const root = document.querySelector<HTMLElement>('#flip')
  if (!root) return void (box = undefined)
  if (shown && !own()) return open(false)
  root.hidden = !shown
  if (!shown) return
  if (box?.root !== root) build(root)
  document.querySelector('#stage')?.classList.add('flipping')
  lay()
  paint()
  shine()
}
onSelection.add(() => shown && !busy && flipPanel())
let was = ''
onFrame(() => {
  if (!shown) return
  if (fresh && paper) (fresh = false), wipe(paper.live)
  const key = monitorTime() + ',' + isPlaying()
  if (key === was) return
  was = key
  paint()
  shine()
})

extra.sketch = () => {
  if (own()) return open(!shown)
  const { width, height } = sequence(), k = 1920 / Math.max(width, height)
  addLayer({ gen: 'sketch', name: 'Drawing', width: 100, look: { v: { ratio: (height / width) * 100 }, f: { w: Math.round(width * k), h: Math.round(height * k), fps: 12, cels: [{ n: 1, s: [] }] } } }, monitorTime())
  // It is chosen after the editor has heard of it.
  const wait = () => (own() ? open(true) : tries-- > 0 && requestAnimationFrame(wait))
  let tries = 60
  wait()
}
export function filmPanel() {
  const words = el('p'), seconds = (f: Film) => (lengthOf(f) / 1000).toFixed(1)
  sync(() => {
    const f = film()
    if (f) words.textContent = `${f.cels.length} ${f.cels.length === 1 ? 'picture' : 'pictures'}, ${framesOf(f)} frames, ${seconds(f)} s`
  })
  section('Drawing by hand', [], words, line(press('Draw…', () => own() && open(true), 'Draw on the preview, frame by frame'), press('Fit length', () => {
    const t = own()
    if (t) t.patch({ from: 0, to: Math.max(100, Math.ceil(lengthOf(film()!))) })
  }, 'The layer ends with its last picture')), pickOne('After the last picture', [['', 'It stays'], ['loop', 'Again and again'], ['gone', 'Nothing']], () => film()?.end ?? '', (v) => {
    const { end: _, ...f } = film()!
    change(v ? { ...f, end: v as 'loop' | 'gone' } : f)
  }))
}
