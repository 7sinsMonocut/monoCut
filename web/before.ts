// Before and after: the preview without colors and effects beside the finished one. Cuts, places,
// masks, text and movement stay, so both show the same moment.
import { extra } from './actions'
import { toast } from './bus'
import { el } from './controls'
import { Renderer } from './draw'
import { layers, type Layer, type Layers } from './layers'
import { PROPS, type Look } from './look'
import { composeWith, draw, onFrame, sequence } from './monitor'
import { nodeStrings } from './nodes'

type Mode = 'split' | 'side' | 'before'
const MODES: [Mode, string, string][] = [
  ['split', 'Split', 'Both in one picture, with an edge to drag'],
  ['side', 'Side by side', 'The whole picture twice'],
  ['before', 'Before', 'Only the picture without colors and effects'],
]
let mode: Mode | undefined
let last: Mode = 'split'
let edge = 0.5
let renderer: Renderer | undefined
let box: { root: HTMLElement; tags: HTMLElement[]; line: HTMLElement; modes: HTMLElement } | undefined

const GROUPS = new Set(['color', 'wheels', 'grade', 'effects', 'light'])
const NODE = nodeStrings()
const colors = (name: string) => GROUPS.has(PROPS[name]?.group ?? '') || !!PROPS[name]?.group.startsWith('fx:')
const words = (name: string) => /^fx([A-Z]|$)/.test(name) || name in NODE || ['lut', 'splitWay', 'lightColor'].includes(name)
const without = <T>(part: Record<string, T> | undefined, drop: (name: string) => boolean) => part && Object.fromEntries(Object.entries(part).filter(([n]) => !drop(n)))
/** A look without its colors and effects. */
const bare = (look: Look): Look => ({ ...look, v: without(look.v, colors), k: without(look.k, colors), s: without(look.s, words), c: undefined })
const plain = <T extends { look?: Look | null }>(item: T): T => (item.look ? { ...item, look: bare(item.look) } : item)
const tracks = (list: Layer[]) => list.map(plain)
const bareLayers = (data: Layers): Layers => ({
  ...data,
  tracks: tracks(data.tracks),
  ...(data.master && { master: bare(data.master) }),
  ...(data.nests && { nests: Object.fromEntries(Object.entries(data.nests).map(([id, n]) => [id, { ...n, tracks: tracks(n.tracks) }])) }),
})
const sheets = [el('canvas'), el('canvas')]
function sheet(i: number, from: HTMLCanvasElement) {
  const c = sheets[i]
  if (c.width !== from.width || c.height !== from.height) (c.width = from.width), (c.height = from.height)
  return c.getContext('2d', { alpha: false })!
}
function paint(ctx: CanvasRenderingContext2D) {
  if (!mode) return
  const { canvas } = ctx, { width: w, height: h } = canvas, old = sheet(0, canvas), seq = sequence()
  composeWith((renderer ??= new Renderer()), old, { ...seq, clips: seq.clips.map(plain), cues: seq.cues.map(plain) }, bareLayers(layers))
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.globalAlpha = 1
  ctx.globalCompositeOperation = 'source-over'
  if (mode === 'before') ctx.drawImage(old.canvas, 0, 0)
  else if (mode === 'split') {
    const x = Math.round(w * edge)
    if (x > 0) ctx.drawImage(old.canvas, 0, 0, x, h, 0, 0, x, h)
  } else {
    const now = sheet(1, canvas)
    now.drawImage(canvas, 0, 0)
    ctx.fillStyle = '#000'
    ctx.fillRect(0, 0, w, h)
    // Pictures that are taller than wide leave more of the frame unused, but both stay whole.
    const pw = w / 2 - 1, ph = (pw * h) / w
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(old.canvas, 0, (h - ph) / 2, pw, ph)
    ctx.drawImage(now.canvas, w / 2 + 1, (h - ph) / 2, pw, ph)
  }
  ctx.restore()
  place(canvas)
}
function build(stage: HTMLElement) {
  const root = el('div', '', 'before'), line = el('i'), modes = el('div', '', 'seg'), tags = [el('b', 'Before'), el('b', 'After')]
  for (const [id, name, title] of MODES) {
    const b = el('button', name)
    b.title = title
    b.dataset.mode = id
    b.onclick = () => show(id)
    modes.append(b)
  }
  const close = el('button', '×')
  close.title = 'Show the finished picture only'
  close.setAttribute('aria-label', 'Close before and after')
  close.onclick = () => show(undefined)
  modes.append(close)
  line.setAttribute('aria-label', 'Edge between before and after')
  line.onpointerdown = (e) => {
    e.preventDefault()
    e.stopPropagation()
    line.setPointerCapture(e.pointerId)
    line.onpointermove = (m) => {
      const r = root.getBoundingClientRect()
      edge = Math.max(0, Math.min(1, (m.clientX - r.left) / r.width))
      draw()
      place()
    }
    line.onlostpointercapture = () => (line.onpointermove = null)
  }
  root.append(line, ...tags, modes)
  stage.append(root)
  box = { root, line, modes, tags }
}
/** Lay the edge and the names over the picture. */
function place(canvas = document.querySelector<HTMLCanvasElement>('#monitor')) {
  const stage = document.querySelector<HTMLElement>('#stage')
  if (!mode || !stage || !canvas) return
  if (box?.root.parentElement !== stage) build(stage)
  const { root, line, modes, tags } = box!, k = Math.min(stage.clientWidth / canvas.width, stage.clientHeight / canvas.height), w = canvas.width * k, h = canvas.height * k
  Object.assign(root.style, { width: w + 'px', height: h + 'px', left: (stage.clientWidth - w) / 2 + 'px', top: (stage.clientHeight - h) / 2 + 'px' })
  root.dataset.mode = mode
  root.style.setProperty('--edge', edge * 100 + '%')
  line.hidden = mode !== 'split'
  tags[1].hidden = mode === 'before'
  for (const b of modes.children) b.setAttribute('aria-pressed', String((b as HTMLElement).dataset.mode === mode))
}
function show(now: Mode | undefined) {
  mode = now
  if (mode) last = mode
  else {
    box?.root.remove()
    box = undefined
    renderer?.close()
    renderer = undefined
  }
  // Handles would lie beside the item they belong to.
  document.querySelector('#stage')?.classList.toggle('apart', mode === 'side')
  document.querySelector('#before-button')?.setAttribute('aria-pressed', String(!!mode))
  place()
  draw()
}
const changed = (l?: Look | null) => !!l && (!!l.c || [l.v, l.k].some((part) => Object.keys(part ?? {}).some(colors)) || Object.keys(l.s ?? {}).some(words))
extra['before-after'] = () => {
  show(mode ? undefined : last)
  if (mode && ![layers.master, ...sequence().clips.map((c) => c.look), ...layers.tracks.map((t) => t.look), ...Object.values(layers.nests ?? {}).flatMap((n) => n.tracks.map((t) => t.look))].some(changed)) toast('There are no colors or effects yet, so both sides look the same')
}
onFrame(paint)
