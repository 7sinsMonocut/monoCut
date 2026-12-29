// Handles over the preview: click to select, drag to move, corners to resize,
// the round handle to rotate. Shapes and masks can be drawn point by point.
import { emit } from './bus'
import { arrival, drawOrder, findClip, Renderer } from './draw'
import { captionsVisible, layers, type Layer } from './layers'
import { frameOf, isPlaying, monitorTime, onFrame, sequence } from './monitor'
import { ClipTarget, choose, CueTarget, LayerTarget, onSelection, selection, target, type Target } from './target'
import { textBox } from './text'
import { drawHandles, handleKey, hit, is3d, isFree, press3d, setStage } from './workshop'

type Box = { cx: number; cy: number; w: number; h: number; rotation: number }
const NS = 'http://www.w3.org/2000/svg'
const maths = new Renderer()
let root: HTMLElement | null = null
let svg: SVGSVGElement
/** Set while the person is drawing a path or picking a color. */
let tool: { done(point: [number, number] | null): void; hint: string; /** The tool follows the pointer itself. */ down?(e: PointerEvent, at: (p: PointerEvent) => [number, number]): void } | undefined
const node = (tag: string, attrs: Record<string, string | number>) => {
  const n = document.createElementNS(NS, tag)
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v))
  return n
}
/** Where the picture sits inside the stage, in CSS pixels. */
export function view() {
  const r = root!.getBoundingClientRect(),
    { width: w, height: h } = sequence()
  const k = Math.min(r.width / w, r.height / h) || 1
  return { left: r.left + (r.width - w * k) / 2, top: r.top + (r.height - h * k) / 2, k, w, h, x: (r.width - w * k) / 2, y: (r.height - h * k) / 2 }
}
/** An item that is turning around has a width below zero for half of the time. */
const real = (b: Box) => ({ ...b, w: Math.abs(b.w), h: Math.abs(b.h) })
export function boxOf(t: Target): Box | undefined {
  const seq = sequence(),
    ms = monitorTime()
  // What stands in space has its own handles.
  if (is3d(t)) return
  if (t instanceof ClipTarget) {
    const c = t.clip
    if (ms < c.at || ms >= c.at + c.dur) return
    const frame = frameOf(c.id)
    return frame && real(maths.clipBox(c, ms, frame, seq.width, seq.height))
  }
  if (t instanceof LayerTarget) {
    const l = t.layer
    if (['adjust', 'camera', 'light'].includes(l.gen ?? '') || !drawOrder(layers, ms).includes(l)) return
    const frame = l.gen ? undefined : frameOf(l.id)
    if (!l.gen && !frame) return
    const box = real(maths.layerBox(layers, l, ms, frame, seq.width, seq.height))
    return l.gen === 'null' ? { ...box, h: Math.max(box.h, box.w * 0.3) } : box
  }
  if (t instanceof CueTarget) {
    const c = t.cue
    if (ms < c.startMs || ms >= c.endMs) return
    return textBox(c, seq.width, seq.height, ms)
  }
}
function inside(box: Box | undefined, x: number, y: number, slack: number) {
  if (!box) return false
  const a = (-box.rotation * Math.PI) / 180,
    dx = x - box.cx,
    dy = y - box.cy
  return Math.abs(dx * Math.cos(a) - dy * Math.sin(a)) <= Math.abs(box.w) / 2 + slack && Math.abs(dx * Math.sin(a) + dy * Math.cos(a)) <= Math.abs(box.h) / 2 + slack
}
function pick(x: number, y: number, slack: number): Target | undefined {
  const seq = sequence(),
    ms = monitorTime()
  if (captionsVisible(layers))
    for (const cue of seq.cues.slice().reverse()) {
      if (cue.startMs > ms || cue.endMs <= ms || layers.hidden.includes(cue.id)) continue
      const t = new CueTarget(cue)
      if (inside(boxOf(t), x, y, slack)) return t
    }
  for (const l of drawOrder(layers, ms).reverse()) {
    const t = new LayerTarget(l)
    if (inside(boxOf(t), x, y, slack)) return t
  }
  const i = findClip(seq.clips, ms)
  const clip = i >= 0 ? new ClipTarget(seq.clips[i]) : undefined
  if (clip && !is3d(clip)) return clip
}
let drawn = ''
export function drawGizmo() {
  if (!root?.isConnected) return
  const v = view()
  const t = selection.kind ? target() : undefined
  setStage(v)
  const deep = t && !isPlaying() && !tool && is3d(t) ? handleKey(t) : undefined
  // At the start of a transition the picture on screen is still the clip before this one.
  const coming = t instanceof ClipTarget && arrival(t.clip, monitorTime()) < 0.5 && sequence().clips[0] !== t.clip
  const box = t && !isPlaying() && !tool && !isFree() && !coming ? boxOf(t) : undefined
  // A clip that simply fills the frame needs no outline until it is moved.
  const quiet = t instanceof ClipTarget && box && !t.look
  const key = JSON.stringify([v.x, v.y, v.k, box, quiet, tool?.hint, points, guides, deep])
  if (key === drawn) return
  drawn = key
  svg.replaceChildren()
  for (const g of guides) svg.append(node('line', { ...line(g, v), class: 'guide' }))
  if (points.length) {
    const at = points.map(([x, y]) => [v.x + x * v.k, v.y + y * v.k])
    svg.append(node('polyline', { points: at.map((p) => p.join()).join(' '), class: 'pen' }))
    if (!tool?.down) for (const [x, y] of at) svg.append(node('circle', { cx: x, cy: y, r: 4, class: 'handle' }))
  }
  if (deep) return drawHandles(svg, t!)
  if (!box) return
  const g = node('g', { transform: `translate(${v.x + box.cx * v.k} ${v.y + box.cy * v.k}) rotate(${box.rotation})`, class: quiet ? 'quiet' : '' })
  const w = Math.abs(box.w) * v.k,
    h = Math.abs(box.h) * v.k
  g.append(node('rect', { x: -w / 2, y: -h / 2, width: w, height: h, class: 'frame' }))
  if (!t!.locked) {
    g.append(node('line', { x1: 0, y1: -h / 2, x2: 0, y2: -h / 2 - 22, class: 'frame' }))
    g.append(node('circle', { cx: 0, cy: -h / 2 - 22, r: 6, class: 'handle turn', 'data-grip': 'turn' }))
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]])
      g.append(node('rect', { x: (x * w) / 2 - 5, y: (y * h) / 2 - 5, width: 10, height: 10, rx: 2, class: 'handle', 'data-grip': 'size' }))
  }
  svg.append(g)
}
type Guide = ['x' | 'y', number]
let guides: Guide[] = []
const line = ([axis, at]: Guide, v: ReturnType<typeof view>) =>
  axis === 'x'
    ? { x1: v.x + at * v.k, x2: v.x + at * v.k, y1: v.y, y2: v.y + v.h * v.k }
    : { y1: v.y + at * v.k, y2: v.y + at * v.k, x1: v.x, x2: v.x + v.w * v.k }
let points: [number, number][] = []

export function mountGizmo() {
  root = document.querySelector('#gizmo')
  if (!root) return
  root.replaceChildren()
  svg = document.createElementNS(NS, 'svg')
  root.append(svg)
  drawn = ''
  root.onpointerdown = press
  root.ondblclick = () => {
    if (!tool && selection.kind === 'cue') document.querySelector<HTMLTextAreaElement>('#inspector textarea')?.focus()
  }
}
onFrame(() => drawGizmo())
// A paused preview draws no new frame, but the outline still has to move to the new selection.
onSelection.add(() => drawGizmo())

/** How far up an item is drawn. */
const height = (t: Target) => (t instanceof CueTarget ? 1e9 : t instanceof LayerTarget ? (t.layer.lane ?? 0) * 1e5 + layers.tracks.indexOf(t.layer) : -1)
/** Whether a flat item covers what stands in space at this point. */
function covered(e: PointerEvent) {
  const v = view(),
    [x, y] = [(e.clientX - v.left) / v.k, (e.clientY - v.top) / v.k]
  if ((e.target as Element).hasAttribute('data-grip')) return true
  if (isFree() || e.button || e.altKey || (e.target as Element).hasAttribute('data-axis')) return false
  const flat = pick(x, y, 4 / v.k)
  if (!flat) return false
  if (flat.id === selection.id) return true
  const deep = hit(e.clientX - v.left + v.x, e.clientY - v.top + v.y, 4)
  return !deep || height(flat) > height(deep)
}
function press(e: PointerEvent) {
  const v = view()
  setStage(v)
  if (!tool && !covered(e) && press3d(e)) return
  if (e.button) return
  const at = (p: PointerEvent): [number, number] => [(p.clientX - v.left) / v.k, (p.clientY - v.top) / v.k]
  if (tool) return tool.down ? tool.down(e, at) : tool.done(at(e))
  if (isPlaying()) return emit('cmd', 'shuttle-stop')
  const grip = (e.target as Element).getAttribute('data-grip')
  const start = at(e)
  let t: Target | undefined = target()
  if (!grip) {
    // Keep the current item when it is under the pointer, so covered items stay draggable.
    if (!selection.kind || !inside(boxOf(t), ...start, 4 / v.k) || t instanceof ClipTarget) t = pick(...start, 4 / v.k)
    if (!t) return choose('', '')
    if (t.id !== selection.id) choose(t.kind, t.id)
  }
  const item = t!
  const box = boxOf(item)
  if (!box || item.locked) return
  const x0 = item.get('x'),
    y0 = item.get('y'),
    scale0 = item.get('scale'),
    turn0 = item.get('rotation')
  const width0 = item instanceof LayerTarget ? item.layer.width : 0
  const tag = 'handle' + Date.now()
  let moved = false
  // Positions inside a parent are measured in the parent's space.
  const parent = item instanceof LayerTarget ? parentSpace(item.layer) : { k: 1, r: 0 }
  const move = (p: PointerEvent) => {
    const now = at(p)
    if (!moved && Math.hypot(now[0] - start[0], now[1] - start[1]) * v.k < 3) return
    moved = true
    guides = []
    if (grip === 'turn') {
      let a = (Math.atan2(now[1] - box.cy, now[0] - box.cx) * 180) / Math.PI + 90
      a = Math.round(p.shiftKey ? Math.round(a / 15) * 15 : Math.abs(a % 90) < 3 ? Math.round(a / 90) * 90 : a)
      item.set('rotation', turn0 + (((a - box.rotation + 540) % 360) - 180), tag)
    } else if (grip === 'size') {
      const k = Math.hypot(now[0] - box.cx, now[1] - box.cy) / Math.max(1, Math.hypot(start[0] - box.cx, start[1] - box.cy))
      if (item instanceof LayerTarget && item.layer.gen !== 'text' && !item.keyed('scale')) item.patch({ width: Math.max(1, Math.min(400, Math.round(width0 * k * 10) / 10)) }, tag)
      else item.set('scale', Math.round(scale0 * k * 10) / 10, tag)
    } else {
      let dx = now[0] - start[0],
        dy = now[1] - start[1]
      if (p.shiftKey) Math.abs(dx) > Math.abs(dy) ? (dy = 0) : (dx = 0)
      if (!p.altKey) {
        const reach = 7 / v.k
        const snap = (axis: 'x' | 'y', centre: number, half: number, size: number, d: number) => {
          for (const [edge, goal] of [[centre, size / 2], [centre - half, 0], [centre + half, size]])
            if (Math.abs(edge + d - goal) < reach) {
              guides.push([axis, goal])
              return goal - edge
            }
          return d
        }
        const flat = Math.abs(box.rotation % 180) < 1
        dx = snap('x', box.cx, flat ? box.w / 2 : 1e9, v.w, dx)
        dy = snap('y', box.cy, flat ? box.h / 2 : 1e9, v.h, dy)
      }
      const cos = Math.cos(-parent.r), sin = Math.sin(-parent.r)
      const round = (n: number) => Math.round(n * 100) / 100
      item.setAll({ x: round(x0 + ((dx * cos - dy * sin) / parent.k / v.w) * 100), y: round(y0 + ((dx * sin + dy * cos) / parent.k / v.h) * 100) }, tag)
    }
  }
  const end = () => {
    removeEventListener('pointermove', move)
    removeEventListener('pointerup', end)
    removeEventListener('pointercancel', end)
    guides = []
    drawGizmo()
  }
  addEventListener('pointermove', move)
  addEventListener('pointerup', end)
  addEventListener('pointercancel', end)
}
function parentSpace(l: Layer) {
  let k = 1,
    r = 0,
    up = l.look?.s?.parent
  const seen = new Set<string>()
  while (up && !seen.has(up)) {
    seen.add(up)
    const p = layers.tracks.find((t) => t.id === up)
    if (!p) break
    const t = new LayerTarget(p)
    k *= t.get('scale') / 100
    r += (t.get('rotation') * Math.PI) / 180
    up = p.look?.s?.parent
  }
  return { k: k || 1, r }
}
/** Collect points on the preview. Enter or a click on the first point finishes. */
export function drawPoints(hint: string): Promise<[number, number][]> {
  return new Promise((resolve) => {
    points = []
    root?.classList.add('drawing')
    emit('notice', hint)
    const finish = (keep: boolean) => {
      removeEventListener('keydown', keys, true)
      root?.classList.remove('drawing')
      const made = keep ? points : []
      tool = undefined
      points = []
      emit('notice', '')
      drawGizmo()
      resolve(made)
    }
    const keys = (e: KeyboardEvent) => {
      if (!['Enter', 'Escape', 'Backspace'].includes(e.key)) return
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Backspace') points.pop()
      else finish(e.key === 'Enter')
      drawGizmo()
    }
    addEventListener('keydown', keys, true)
    tool = {
      hint,
      done(p) {
        const first = points[0]
        if (p && first && points.length > 2 && Math.hypot(p[0] - first[0], p[1] - first[1]) < 12 / view().k) return finish(true)
        if (p) points.push(p)
        if (points.length >= 200) finish(true)
        drawGizmo()
      },
    }
    drawGizmo()
  })
}
/** An area drawn in one stroke, freely or as a box. Escape or a mere click gives nothing back. */
export function drawArea(hint: string, box: boolean): Promise<[number, number][]> {
  return new Promise((resolve) => {
    points = []
    root?.classList.add('drawing')
    emit('notice', hint)
    let stop = () => {}
    const finish = (made: [number, number][]) => {
      stop()
      removeEventListener('keydown', keys, true)
      root?.classList.remove('drawing')
      tool = undefined
      points = []
      emit('notice', '')
      drawGizmo()
      resolve(made)
    }
    const keys = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      finish([])
    }
    addEventListener('keydown', keys, true)
    tool = {
      hint,
      done() {},
      down(e, at) {
        stop()
        const from = at(e)
        points = [from]
        const move = (p: PointerEvent) => {
          const now = at(p),
            last = points[points.length - 1]
          if (box) points = [from, [now[0], from[1]], now, [from[0], now[1]]]
          else if (Math.hypot(now[0] - last[0], now[1] - last[1]) * view().k > 3) points.push(now)
          drawGizmo()
        }
        const up = () => {
          stop()
          const xs = points.map((p) => p[0]),
            ys = points.map((p) => p[1]),
            least = 8 / view().k
          if (points.length > 2 && Math.max(...xs) - Math.min(...xs) > least && Math.max(...ys) - Math.min(...ys) > least) return finish(points)
          points = []
          drawGizmo()
        }
        stop = () => {
          removeEventListener('pointermove', move)
          removeEventListener('pointerup', up)
          removeEventListener('pointercancel', up)
        }
        addEventListener('pointermove', move)
        addEventListener('pointerup', up)
        addEventListener('pointercancel', up)
      },
    }
    drawGizmo()
  })
}
/** One click on the preview, in frame pixels. */
export function pickPoint(hint: string): Promise<[number, number] | null> {
  return new Promise((resolve) => {
    root?.classList.add('drawing')
    emit('notice', hint)
    const finish = (p: [number, number] | null) => {
      removeEventListener('keydown', keys, true)
      root?.classList.remove('drawing')
      tool = undefined
      emit('notice', '')
      drawGizmo()
      resolve(p)
    }
    const keys = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      finish(null)
    }
    addEventListener('keydown', keys, true)
    tool = { hint, done: finish }
    drawGizmo()
  })
}
