// Working in 3D: a free view beside the camera view, handles to move, turn and size things along
// their axes, and the Blender keys G, R and S with X, Y, Z and typed numbers.
import { Matrix4, Quaternion, Vector3 } from 'three'
import { addLayer, extra } from './actions'
import { emit, toast } from './bus'
import { el } from './controls'
import { clipPose, findClip, Renderer } from './draw'
import { captionsVisible, layers, type Layer, type Layers } from './layers'
import { freeView, frameOf, isPlaying, monitorTime, sequence } from './monitor'
import { active, cameraOf, cameraView, corners, inSpace, orbit, parents, placeOf, pose, posed, project, reader, tallness, type View } from './space'
import { ClipTarget, choose, CueTarget, LayerTarget, onSelection, selection, target, type Target } from './target'
import { textBox } from './text'

type Mode = 'move' | 'turn' | 'size'
type Axis = 'x' | 'y' | 'z'
const NS = 'http://www.w3.org/2000/svg'
const AXES: Axis[] = ['x', 'y', 'z']
const maths = new Renderer()
let mode: Mode = 'move'
/** The free view, or undefined while looking through the camera. */
let free: { target: Vector3; turn: number; tilt: number; distance: number } | undefined
let grid = true

const ratio = () => sequence().width / sequence().height || 16 / 9
export const inWorkshop = () => document.querySelector<HTMLElement>('main.editor')?.dataset.space === '3d'
const MARKS = ['camera', 'light', 'null']
/** Whether an item is handled in 3D: it stands in space, or it is a camera or a light. */
export function is3d(t: Target | undefined): boolean {
  if (t instanceof LayerTarget) return inSpace(layers, t.layer) || ['camera', 'light'].includes(t.layer.gen ?? '') || (t.layer.gen === 'null' && inWorkshop())
  return !!t && (t instanceof ClipTarget || t instanceof CueTarget) && t.text('space') === '1'
}
const freeMatrix = (f: NonNullable<typeof free>) => orbit(f.target, new Quaternion().setFromRotationMatrix(new Matrix4().makeRotationY(f.turn).multiply(new Matrix4().makeRotationX(f.tilt))), f.distance)
const viewNow = (): View => {
  if (!free) return cameraOf(layers, monitorTime(), ratio())
  const tall = tallness(50, ratio())
  return { matrix: freeMatrix(free), tall, focus: free.distance, aperture: 0, haze: 0, hazeColor: '#000000' }
}
const showView = () => freeView(free ? () => ({ view: viewNow(), lines: marks, grid }) : undefined)
/** Lines that show where cameras and lights are. */
function marks(data: Layers): Float32Array {
  const out: number[] = [],
    ms = monitorTime(),
    r = ratio(),
    line = (a: Vector3, b: Vector3) => out.push(a.x, a.y, a.z, b.x, b.y, b.z)
  for (const t of active(data, ms, 'camera')) {
    const v = cameraView(data, t, ms, r),
      far = 28,
      h = (v.tall * far) / 2,
      p = (x: number, y: number, z: number) => new Vector3(x, y, z).applyMatrix4(v.matrix),
      eye = p(0, 0, 0),
      c = [p(-h * r, -h, -far), p(h * r, -h, -far), p(h * r, h, -far), p(-h * r, h, -far)]
    c.forEach((q, i) => (line(eye, q), line(q, c[(i + 1) % 4])))
    line(c[2], p(0, h * 1.5, -far))
    line(c[3], p(0, h * 1.5, -far))
    line(eye, p(0, 0, -v.focus))
  }
  for (const t of active(data, ms, 'light')) {
    const at = new Vector3().setFromMatrixPosition(placeOf(data, t, ms, r))
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 6,
        d = new Vector3(Math.cos(a) * 5, Math.sin(a) * 5, 0)
      line(at.clone().add(d), at.clone().sub(d))
    }
    line(at, new Vector3(at.x, -50, at.z))
  }
  return Float32Array.from(out)
}

interface Body {
  place: Matrix4
  parent: Matrix4
  size: [number, number, number]
}
function body(t: Target): Body | undefined {
  const { width: W, height: H, clips } = sequence(),
    ms = monitorTime(),
    r = ratio()
  if (t instanceof ClipTarget) {
    if (clips[findClip(clips, ms)]?.id !== t.id) return
    const frame = frameOf(t.id)
    if (!frame) return
    const box = maths.clipBox(t.clip, ms, frame, W, H)
    return { place: pose(posed(reader(t.look, t.time), clipPose(t.clip, ms)), r), parent: new Matrix4(), size: [(Math.abs(box.w) / H) * 100, (Math.abs(box.h) / H) * 100, 0] }
  }
  if (t instanceof CueTarget) {
    if (ms < t.cue.startMs || ms >= t.cue.endMs || !captionsVisible(layers)) return
    const box = textBox(t.cue, W, H, ms)
    return { place: pose(reader(t.look, ms - t.cue.startMs), r, t.cue.positionX, t.cue.positionY), parent: new Matrix4(), size: [(box.w / H) * 100, (box.h / H) * 100, 0] }
  }
  if (!(t instanceof LayerTarget)) return
  const l = t.layer
  if (ms < l.start || ms >= l.start + (l.to - l.from) / (l.speed ?? 1)) return
  const parent = parents(layers, l, ms, r),
    place = placeOf(layers, l, ms, r)
  if (MARKS.includes(l.gen ?? '')) return { place, parent, size: [10, 10, 10] }
  const size = maths.extent(layers, l, ms, l.gen ? undefined : frameOf(l.id), W, H)
  return size && { place, parent, size }
}
/** Directions the settings of an item work along, in the world. */
function axes(b: Body, t: Target, turning: boolean) {
  const q = new Quaternion(),
    up = new Vector3(),
    size = new Vector3()
  b.parent.decompose(up, q, size)
  const turn = (t.get('turn') * Math.PI) / 180,
    tilt = (t.get('tilt') * Math.PI) / 180
  const out: Record<Axis, Vector3> = { x: new Vector3(1, 0, 0), y: new Vector3(0, 1, 0), z: new Vector3(0, 0, 1) }
  if (turning) {
    // Turn comes first, then tilt, then rotation, so each works on what the ones before left.
    const a = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), turn)
    out.x.applyQuaternion(a)
    out.z.applyQuaternion(a.clone().multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), tilt)))
  } else if (mode === 'size') {
    const own = new Quaternion()
    pose((n, d) => t.get(n) ?? d ?? 0, 1).decompose(up, own, size)
    for (const a of AXES) out[a].applyQuaternion(own)
  }
  for (const a of AXES) out[a].applyQuaternion(q)
  return out
}
const middle = (b: Body) => new Vector3().setFromMatrixPosition(b.place)
type Frame2 = { x: number; y: number; k: number; w: number; h: number }
let box2: Frame2 | undefined
/** Where the picture sits on the stage. */
export const setStage = (v: Frame2) => (box2 = v)
export const isFree = () => !!free
const onScreen = (view: View, p: Vector3, v: Frame2) => {
  const at = project(view, p, v.w, v.h)
  return at && ([v.x + at[0] * v.k, v.y + at[1] * v.k, at[2]] as [number, number, number])
}
const node = (tag: string, attrs: Record<string, string | number>) => {
  const n = document.createElementNS(NS, tag)
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v))
  return n
}
/** World length that is `px` pixels long at a distance. */
const reach = (view: View, distance: number, v: Frame2, px: number) => (px * distance * view.tall) / (v.h * v.k)

/** Changes whenever the handles have to be drawn again. */
export const handleKey = (t: Target) => {
  const b = body(t)
  return b && [viewNow().matrix.elements, b.place.elements, b.size, mode, !!modal, modal?.axis, t.get('turn'), t.get('tilt')]
}
export function drawHandles(svg: SVGSVGElement, t: Target) {
  const v = box2!
  const b = body(t)
  if (!b) return
  const view = viewNow(),
    g = node('g', { class: 'space' })
  const edges = corners(b.place, b.size).map((p) => onScreen(view, p, v))
  const link = (i: number, j: number) => {
    const p = edges[i], q = edges[j]
    if (p && q) g.append(node('line', { x1: p[0], y1: p[1], x2: q[0], y2: q[1], class: 'frame' }))
  }
  if (t instanceof LayerTarget && MARKS.includes(t.layer.gen ?? '') && !free && t.layer.gen === 'camera') {
    // Looking through the camera there is nothing of it to take hold of.
    svg.append(g)
    return
  }
  if (edges.length === 8) for (const [i, j] of [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]]) link(i, j)
  else for (const [i, j] of [[0, 1], [1, 3], [3, 2], [2, 0]]) link(i, j)
  const at = middle(b),
    c = onScreen(view, at, v)
  if (c && !t.locked) {
    const way = axes(b, t, mode === 'turn'),
      long = reach(view, c[2], v, 78)
    for (const a of AXES) {
      if (modal && modal.axis && modal.axis !== a) continue
      if (mode === 'turn') {
        const side = Math.abs(way[a].y) < 0.9 ? new Vector3(0, 1, 0).cross(way[a]).normalize() : new Vector3(1, 0, 0).cross(way[a]).normalize(),
          other = way[a].clone().cross(side)
        const ring: string[] = []
        for (let i = 0; i <= 64; i++) {
          const p = onScreen(view, at.clone().addScaledVector(side, Math.cos((i * Math.PI) / 32) * long * 0.85).addScaledVector(other, Math.sin((i * Math.PI) / 32) * long * 0.85), v)
          if (p) ring.push(p[0].toFixed(1) + ',' + p[1].toFixed(1))
        }
        g.append(node('polyline', { points: ring.join(' '), class: 'axis ' + a }), node('polyline', { points: ring.join(' '), class: 'grab', 'data-axis': a }))
        continue
      }
      if (mode === 'size' && !(t instanceof LayerTarget && t.layer.gen === 'solid')) continue
      const end = onScreen(view, at.clone().addScaledVector(way[a], long), v)
      if (!end || Math.hypot(end[0] - c[0], end[1] - c[1]) < 9) continue
      const ends = { x1: c[0], y1: c[1], x2: end[0], y2: end[1] }
      g.append(node('line', { ...ends, class: 'axis ' + a }))
      const turn = (Math.atan2(end[1] - c[1], end[0] - c[0]) * 180) / Math.PI
      g.append(mode === 'move'
        ? node('path', { d: 'M8 0L-6 -6L-6 6Z', transform: `translate(${end[0]} ${end[1]}) rotate(${turn})`, class: 'tip ' + a })
        : node('rect', { x: end[0] - 5, y: end[1] - 5, width: 10, height: 10, class: 'tip ' + a }))
      g.append(node('line', { ...ends, class: 'grab', 'data-axis': a }))
    }
    g.append(node('circle', { cx: c[0], cy: c[1], r: 6, class: 'handle', 'data-axis': 'all' }))
  }
  svg.append(g)
}

/** What a drag or a key changes, from the values at its start. */
function change(t: Target, kind: Mode, axis: Axis | undefined, from: { b: Body; view: View; values: Record<string, number>; width: number }, dx: number, dy: number, tag: string, exact?: number, fine = false) {
  const v = box2!,
    { b, view, values } = from,
    at = middle(b),
    c = onScreen(view, at, v)
  if (!c) return
  const round = (n: number, d = 100) => Math.round(n * d) / d,
    r = ratio()
  const slow = fine ? 0.1 : 1
  if (kind === 'move') {
    let local: Vector3
    if (axis) {
      const way = axes(b, t, false)[axis],
        length = reach(view, c[2], v, 60),
        end = onScreen(view, at.clone().addScaledVector(way, length), v)
      if (!end) return
      const sx = (end[0] - c[0]) / length, sy = (end[1] - c[1]) / length,
        by = exact ?? ((dx * sx + dy * sy) / Math.max(1e-6, sx * sx + sy * sy)) * slow
      const size = new Vector3().setFromMatrixScale(b.parent).x || 1
      local = new Vector3(+(axis === 'x'), +(axis === 'y'), +(axis === 'z')).multiplyScalar(by / (exact === undefined ? size : 1))
    } else {
      const k = (c[2] * view.tall * slow) / (v.h * v.k)
      const world = new Vector3(dx * k, -dy * k, 0).applyQuaternion(new Quaternion().setFromRotationMatrix(view.matrix))
      local = world.applyMatrix4(new Matrix4().extractRotation(b.parent).invert()).divideScalar(new Vector3().setFromMatrixScale(b.parent).x || 1)
    }
    const next: Record<string, number> = {}
    if (Math.abs(local.x) > 1e-4) next.x = round(values.x + local.x / r)
    if (Math.abs(local.y) > 1e-4) next.y = round(values.y - local.y)
    if (Math.abs(local.z) > 1e-4) next.z = round(values.z - local.z)
    // Values that went back to where they started have to be written as well.
    t.setAll({ x: values.x, y: values.y, ...(axis === 'z' || next.z !== undefined || t.get('z') !== values.z ? { z: values.z } : {}), ...next }, tag)
  } else if (kind === 'turn') {
    const a = axis ?? 'z',
      name = a === 'x' ? 'tilt' : a === 'y' ? 'turn' : 'rotation'
    let by = exact ?? 0
    if (exact === undefined) {
      const way = axes(b, t, true)[a],
        toEye = new Vector3().setFromMatrixPosition(view.matrix).sub(at).normalize(),
        facing = way.dot(toEye)
      if (Math.abs(facing) > 0.35 && from.values.px !== undefined) {
        const now = Math.atan2(from.values.py + dy - c[1], from.values.px + dx - c[0]),
          first = Math.atan2(from.values.py - c[1], from.values.px - c[0])
        by = (((((now - first) * 180) / Math.PI + 540) % 360) - 180) * -Math.sign(facing)
      } else {
        // Seen from the side a ring is a line, so the way across it counts.
        const across = way.clone().applyQuaternion(new Quaternion().setFromRotationMatrix(view.matrix).invert())
        by = (dx * across.y + dy * across.x) * 0.6
      }
      by *= slow
    }
    // The rotation of a flat picture runs clockwise.
    t.set(name, round(values[name] + (a === 'z' ? -by : by), 10), tag)
  } else {
    const start = Math.max(12, Math.hypot(values.px - c[0], values.py - c[1])),
      k = exact ?? Math.max(0.02, 1 + ((Math.hypot(values.px + dx - c[0], values.py + dy - c[1]) - start) / start) * slow)
    if (axis && t instanceof LayerTarget && t.layer.gen === 'solid') {
      if (axis === 'y') t.set('ratio', round(values.ratio * k), tag)
      else if (axis === 'z') t.set('deep', round(values.deep * k), tag)
      else {
        t.patch({ width: Math.max(1, Math.min(400, round(from.width * k))) }, tag)
        t.setAll({ ratio: round(values.ratio / k), deep: round(values.deep / k) }, tag)
      }
    } else if (t instanceof LayerTarget && !t.keyed('scale') && !MARKS.includes(t.layer.gen ?? '')) t.patch({ width: Math.max(1, Math.min(400, round(from.width * k))) }, tag)
    else if (t instanceof LayerTarget && t.layer.gen === 'camera') t.set('dist', round(values.dist * k), tag)
    else if (t instanceof LayerTarget && t.layer.gen === 'light') t.set('power', round(values.power * k), tag)
    else t.set('scale', round(values.scale * k), tag)
  }
}
const start = (t: Target, x: number, y: number) => {
  const b = body(t)
  if (!b) return
  const names = ['x', 'y', 'z', 'turn', 'tilt', 'rotation', 'scale', 'ratio', 'deep', 'dist', 'power']
  return { b, view: viewNow(), values: { ...Object.fromEntries(names.map((n) => [n, t.get(n)])), px: x, py: y } as Record<string, number>, width: t instanceof LayerTarget ? t.layer.width : 0 }
}

/** The item in space under a point of the stage. */
export function hit(x: number, y: number, slack: number): Target | undefined {
  if (!box2) return
  const v = box2,
    view = viewNow(),
    ms = monitorTime(),
    seq = sequence(),
    clip = seq.clips[findClip(seq.clips, ms)]
  const all: Target[] = [
    ...(clip ? [new ClipTarget(clip)] : []), ...layers.tracks.filter((t) => !t.panel).map((t) => new LayerTarget(t)), ...seq.cues.map((c) => new CueTarget(c)),
  ].filter((t) => is3d(t) && (free || !(t instanceof LayerTarget) || !MARKS.includes(t.layer.gen ?? '')) && !(t instanceof LayerTarget && t.layer.hidden))
  let best: Target | undefined,
    near = Infinity
  for (const t of all) {
    const b = body(t),
      points = b && corners(b.place, b.size).map((p) => onScreen(view, p, v)).filter((p) => p !== undefined)
    if (!b || !points || points.length < 3) continue
    const shape = hull(points.map((p): [number, number] => [p[0], p[1]])),
      distance = points.reduce((s, p) => s + p[2], 0) / points.length
    if (distance < near && within(shape, x, y, slack)) (best = t), (near = distance)
  }
  return best
}
type P = [number, number]
function hull(points: P[]): P[] {
  const p = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]),
    side = (o: P, a: P, b: P) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const half = (list: P[]) => {
    const out: P[] = []
    for (const q of list) {
      while (out.length > 1 && side(out[out.length - 2], out[out.length - 1], q) <= 0) out.pop()
      out.push(q)
    }
    return out.slice(0, -1)
  }
  return [...half(p), ...half(p.reverse())]
}
const within = (shape: P[], x: number, y: number, slack: number) =>
  shape.length > 2 && shape.every((a, i) => {
    const b = shape[(i + 1) % shape.length],
      length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    return ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / length > -slack
  })

const stagePoint = (e: PointerEvent | MouseEvent): P => {
  const r = document.querySelector('#gizmo')!.getBoundingClientRect()
  return [e.clientX - r.left, e.clientY - r.top]
}
function dragging(e: PointerEvent, move: (dx: number, dy: number, m: PointerEvent) => void, done?: () => void) {
  const from = [e.clientX, e.clientY]
  let moved = false
  const go = (m: PointerEvent) => {
    if (!moved && Math.hypot(m.clientX - from[0], m.clientY - from[1]) < 3) return
    moved = true
    move(m.clientX - from[0], m.clientY - from[1], m)
  }
  const end = () => {
    removeEventListener('pointermove', go)
    removeEventListener('pointerup', end)
    removeEventListener('pointercancel', end)
    done?.()
  }
  addEventListener('pointermove', go)
  addEventListener('pointerup', end)
  addEventListener('pointercancel', end)
}
/** Take a press on the stage. False leaves it to the handles of flat items. */
export function press3d(e: PointerEvent): boolean {
  if (modal) {
    finish(e.button === 0)
    return true
  }
  if (inWorkshop() && (e.button === 1 || (e.button === 0 && e.altKey))) {
    e.preventDefault()
    travel(e, e.shiftKey)
    return true
  }
  if (e.button || isPlaying()) return false
  const [x, y] = stagePoint(e),
    grip = (e.target as Element).getAttribute('data-axis')
  let t: Target | undefined = selection.kind ? target() : undefined
  if (!grip) {
    const found = hit(x, y, 4)
    if (!found) {
      if (!free) return false
      travel(e, false, () => choose('', ''))
      return true
    }
    // A floor is under everything, so a drag on it turns the view and only a click selects it.
    if (free && found instanceof LayerTarget && found.text('mesh') === 'floor' && found.id !== selection.id) {
      travel(e, false, () => choose(found.kind, found.id))
      return true
    }
    if (!is3d(t) || found.id !== t!.id) {
      choose(found.kind, found.id)
      t = found
    }
  }
  if (!t || !is3d(t) || t.locked) return !!t
  const from = start(t, x, y),
    item = t,
    tag = 'space' + Date.now()
  if (!from) return true
  const kind = grip ? mode : 'move',
    axis = grip && grip !== 'all' ? (grip as Axis) : undefined
  dragging(e, (dx, dy, m) => change(item, kind, axis, from, dx, dy, tag, undefined, m.shiftKey))
  return true
}

// --- The free view ---------------------------------------------------------------------------------
/** Leave the camera at the place it stands, without a jump. */
function leave() {
  if (free) return
  const view = cameraOf(layers, monitorTime(), ratio()),
    turn = new Quaternion().setFromRotationMatrix(view.matrix),
    ahead = new Vector3(0, 0, -1).applyQuaternion(turn),
    distance = Math.max(20, view.focus)
  free = { target: new Vector3().setFromMatrixPosition(view.matrix).addScaledVector(ahead, distance), turn: Math.atan2(-ahead.x, -ahead.z), tilt: Math.asin(Math.max(-1, Math.min(1, ahead.y))), distance }
  bar()
}
function travel(e: PointerEvent, slide: boolean, click?: () => void) {
  let last = [0, 0],
    moved = false
  dragging(e, (dx, dy) => {
    leave()
    moved = true
    const f = free!,
      sx = dx - last[0], sy = dy - last[1]
    last = [dx, dy]
    if (slide) {
      const k = (f.distance * tallness(50, ratio())) / Math.max(1, box2 ? box2.h * box2.k : 600)
      f.target.add(new Vector3(-sx * k, sy * k, 0).applyQuaternion(new Quaternion().setFromRotationMatrix(freeMatrix(f))))
    } else {
      f.turn -= sx * 0.008
      f.tilt = Math.max(-1.55, Math.min(1.55, f.tilt - sy * 0.008))
    }
    showView()
  }, () => !moved && click?.())
}
function lookFrom(turn: number, tilt: number) {
  leave()
  Object.assign(free!, { turn, tilt })
  showView()
}
function through() {
  free = undefined
  showView()
  bar()
}
/** Put the selected thing, or everything, into the middle of the free view. */
function center() {
  leave()
  const b = selection.kind && is3d(target()) ? body(target()) : undefined
  free!.target.copy(b ? middle(b) : new Vector3())
  free!.distance = b ? Math.max(30, Math.hypot(...b.size) * 3.2) : 330
  showView()
}
function cameraHere() {
  if (!free) return toast('Turn the free view first: drag beside the objects.')
  const { target: at, turn, tilt } = free,
    dist = (free.distance / (100 / tallness(50, ratio()))) * 100,
    deg = (a: number) => Math.round((a * 1800) / Math.PI) / 10,
    values = { x: 50 + at.x / ratio(), y: 50 - at.y, z: -at.z, turn: deg(turn), tilt: deg(tilt), rotation: 0, dist: Math.max(1, Math.round(dist * 10) / 10), lens: 50 }
  const have = active(layers, monitorTime(), 'camera')[0]
  const camera = have ?? addCamera()
  const t = new LayerTarget(camera)
  t.setText('aim', '')
  new LayerTarget(layers.tracks.find((l) => l.id === camera.id)!).setAll(values, 'camera-here')
  choose('layer', camera.id)
  through()
  toast(have ? 'The camera stands here now' : 'Camera added here')
}
export function addCamera(look: Layer['look'] = {}) {
  return addLayer({ gen: 'camera', name: 'Camera', width: 10, look }, 0, Math.max(5000, sequence().total))
}

// --- Keys ------------------------------------------------------------------------------------------
let modal: { t: Target; kind: Mode; axis?: Axis; from: NonNullable<ReturnType<typeof start>>; tag: string; typed: string; dx: number; dy: number } | undefined
let pointer: P = [0, 0],
  hovering = false
function begin(kind: Mode) {
  const t = selection.kind ? target() : undefined
  if (!t || !is3d(t)) return toast('Select something that stands in 3D first')
  if (t.locked) return emit('error', 'This item is locked. Unlock it to edit.')
  const from = start(t, ...pointer)
  if (!from) return
  mode = kind
  modal = { t, kind, from, tag: 'space' + Date.now(), typed: '', dx: 0, dy: 0 }
  bar()
  onFrameNow()
}
function step(fine = false) {
  if (!modal) return
  const { t, kind, axis, from, tag, typed, dx, dy } = modal,
    exact = typed && Number.isFinite(Number(typed)) ? Number(typed) : undefined
  // A typed number without an axis works sideways, around the line of sight, or on the whole size.
  change(t, kind, axis ?? (exact !== undefined && kind === 'move' ? 'x' : undefined), from, dx, dy, tag, exact, fine)
  bar()
}
function finish(keep: boolean) {
  const m = modal
  modal = undefined
  if (m && !keep) {
    const { px: _x, py: _y, ...values } = m.from.values
    const names = m.kind === 'move' ? ['x', 'y', 'z'] : m.kind === 'turn' ? ['turn', 'tilt', 'rotation'] : ['scale', 'ratio', 'deep', 'dist', 'power'].filter((n) => m.t.get(n) !== values[n])
    m.t.setAll(Object.fromEntries(names.map((n) => [n, values[n]])), m.tag)
    if (m.kind === 'size' && m.t instanceof LayerTarget) m.t.patch({ width: m.from.width }, m.tag)
  }
  bar()
  onFrameNow()
}
addEventListener('pointermove', (e) => {
  const stage = document.querySelector('#gizmo')
  if (!stage) return
  const r = stage.getBoundingClientRect(),
    now: P = [e.clientX - r.left, e.clientY - r.top]
  hovering = now[0] >= 0 && now[1] >= 0 && now[0] <= r.width && now[1] <= r.height
  if (modal) {
    modal.dx += now[0] - pointer[0]
    modal.dy += now[1] - pointer[1]
    pointer = now
    if (!modal.typed) step(e.shiftKey)
  }
  pointer = now
}, { passive: true })
addEventListener('keydown', (e) => {
  if (!inWorkshop() || (!hovering && !modal) || e.ctrlKey || e.metaKey || document.querySelector('[role=dialog],dialog[open]')) return
  const tag = (e.target as Element).tagName
  if (['TEXTAREA', 'SELECT'].includes(tag) || (tag === 'INPUT' && !['range', 'checkbox'].includes((e.target as HTMLInputElement).type))) return
  const key = e.key.toLowerCase()
  const run = ((): (() => void) | undefined => {
    if (modal) {
      const m = modal
      if (key === 'enter' || key === ' ') return () => finish(true)
      if (key === 'escape') return () => finish(false)
      if (AXES.includes(key as Axis)) return () => ((m.axis = m.axis === key ? undefined : (key as Axis)), step(), onFrameNow())
      if (/^[0-9.-]$/.test(key)) return () => ((m.typed = key === '-' ? (m.typed.startsWith('-') ? m.typed.slice(1) : '-' + m.typed) : m.typed + key), step())
      if (key === 'backspace') return () => ((m.typed = m.typed.slice(0, -1)), step())
      return () => {}
    }
    if (e.altKey) return
    if (e.shiftKey) return
    return { g: () => begin('move'), r: () => begin('turn'), s: () => begin('size'), 0: through, 1: () => lookFrom(0, 0), 3: () => lookFrom(Math.PI / 2, 0), 7: () => lookFrom(0, -1.55), '.': center }[key]
  })()
  if (!run) return
  e.preventDefault()
  e.stopImmediatePropagation()
  run()
}, true)
addEventListener('wheel', (e) => {
  if (!inWorkshop() || !(e.target as Element).closest?.('#stage')) return
  e.preventDefault()
  leave()
  free!.distance = Math.max(4, Math.min(8000, free!.distance * Math.exp((e.deltaY * (e.deltaMode ? 24 : 1)) / 700)))
  showView()
}, { passive: false })

// --- The bar over the preview ------------------------------------------------------------------------
let tools: HTMLElement | undefined
const NAMES: Record<Mode, string> = { move: 'Move', turn: 'Turn', size: 'Size' }
function bar() {
  const stage = document.querySelector('#stage')
  if (!inWorkshop() || !stage) return tools?.remove()
  if (!tools) tools = el('div', '', 'space-bar')
  if (tools.parentElement !== stage) stage.append(tools)
  const press = (label: string, title: string, on: boolean | undefined, click: () => unknown) => {
    const b = el('button', label)
    b.title = title
    if (on !== undefined) b.setAttribute('aria-pressed', String(on))
    b.onclick = () => (click(), bar(), onFrameNow())
    return b
  }
  const hint = modal ? `${NAMES[modal.kind]}${modal.axis ? ' along ' + modal.axis.toUpperCase() : ''}${modal.typed ? ': ' + modal.typed : ''}. X, Y, Z choose an axis, numbers are exact, click to finish, Esc to cancel` : ''
  tools.replaceChildren(
    ...(['move', 'turn', 'size'] as Mode[]).map((m, i) => press(NAMES[m], `${NAMES[m]} the selected item (${'GRS'[i]})`, mode === m, () => (mode = m))),
    el('i'),
    press('Camera', 'Look through the camera (0)', !free, through), press('Free view', 'Look around without moving the camera. Drag beside the objects, wheel to come closer.', !!free, () => (leave(), showView())),
    ...(free ? [press('Front', 'From the front (1)', undefined, () => lookFrom(0, 0)), press('Side', 'From the right (3)', undefined, () => lookFrom(Math.PI / 2, 0)), press('Top', 'From above (7)', undefined, () => lookFrom(0, -1.55)),
      press('Center', 'Selected item in the middle (.)', undefined, center), press('Grid', 'Show the floor grid', grid, () => ((grid = !grid), showView())), press('Camera here', 'Put the camera where you are looking from', undefined, cameraHere)] : []),
    ...(hint ? [el('small', hint)] : []),
  )
}
const onFrameNow = () => onSelection.forEach((f) => f())
// Only a change of workspace counts: the bar itself changes the page as well.
let was = false
new MutationObserver(() => {
  const now = inWorkshop()
  if (now === was && (!now || tools?.isConnected)) return
  was = now
  if (!now && free) through()
  else bar()
}).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-space'] })
extra['view-camera'] = () => through()
extra['view-free'] = () => (leave(), showView())
extra['camera-here'] = () => cameraHere()
