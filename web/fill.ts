// Fill a part of the frame with a picture model: remove something, put something there, or paint on
// past the edges. Only the area changes. It becomes a layer of its own, so the video stays as it is.
import { extra } from './actions'
import { emit, toast } from './bus'
import { button, check, el, num, select } from './controls'
import { drawOrder, findClip, isPicture, Renderer, type SeqClip } from './draw'
import { openExtensions, ready, type Extension } from './extensions'
import { drawArea } from './gizmo'
import { job, sheet } from './jobs'
import { addFile, layerEnd, layers, STILL_MS, type Layer, type Layers } from './layers'
import { connected, local } from './local'
import type { Key, Look } from './look'
import { hasMoves } from './moves'
import { frameOf, isPlaying, monitorTime, sequence } from './monitor'
import { ClipTarget, LayerTarget, target } from './target'
import { putTrack } from './track'
import { unzip } from './unzip'

type Box = ReturnType<Renderer['clipBox']>
type Rect = { x: number; y: number; w: number; h: number }
/** Drawn by hand, or everything that this picture leaves empty. Frame pixels. */
type Area = { points: [number, number][] } | { around: Box }
/** What the area was taken from. */
interface Place {
  area: Area
  ms: number
  crop: Rect
  /** Size of the picture for the model. */
  w: number
  h: number
  /** How far the paint reaches past the drawn line, in frame pixels. */
  over: number
  whole: HTMLCanvasElement
  lane: number
  base: SeqClip | Layer | undefined
}
interface Made { file: File; rect: Rect; url: string }
const AIR = ['adjust', 'null', 'camera', 'light'],
  ALIVE = ['sound', 'mouth', 'doll']
const state = { words: '', model: '', count: 2, seen: false, here: false, move: true }
const maths = new Renderer()
const SAME = 'Same art style, light and perspective as the rest of the picture.'
const wordsFor = (words: string, edges: boolean) =>
  edges ? `Remove the gray shape. The picture continues there to its edges, as one single scene without a border. ${words ? words.replace(/[.\s]*$/, '. ') : ''}${SAME}`
  : words ? `Put this into the gray area, large and clearly visible: ${words.replace(/[.\s]*$/, '. ')}${SAME}`
  : `Remove the gray shape. Replace it with the background that continues around it, as if nothing was ever there. No people, no objects. ${SAME}`

const canvasOf = (w: number, h: number) => {
  const c = el('canvas')
  c.width = w
  c.height = h
  return c
}
const pen = (c: HTMLCanvasElement) => c.getContext('2d', { willReadFrequently: true })!

/** The pictures the area is made from, lowest first. Things that move by themselves are left out. */
function pictures(ms: number) {
  const all = drawOrder(layers, ms).filter((t) => !AIR.includes(t.gen ?? '') && !ALIVE.includes(t.gen ?? '')),
    t = target()
  if (state.seen && t instanceof ClipTarget) return []
  const i = state.seen && t instanceof LayerTarget ? all.findIndex((x) => x.id === t.id) : -1
  return i < 0 ? all : all.slice(0, i + 1)
}
/** The frame without captions, finish or anything above `shown`. */
function compose(ms: number, shown: Layer[]) {
  const seq = sequence(),
    top = shown.at(-1),
    order = drawOrder(layers, ms),
    end = top ? order.indexOf(top) : -1
  const tracks = layers.tracks.filter((t) => {
    if (['null', 'camera', 'light'].includes(t.gen ?? '')) return true
    return shown.includes(t) || (t.gen === 'adjust' && order.indexOf(t) >= 0 && order.indexOf(t) < end)
  })
  const data: Layers = { ...layers, tracks, visual: 'off', captions: false, color: undefined, master: undefined },
    canvas = canvasOf(seq.width, seq.height),
    own = new Renderer()
  own.render(pen(canvas), seq, data, ms, (id) => frameOf(id), { paused: true })
  own.close()
  return canvas
}
/** Paint the area in white, `grow` frame pixels larger. The canvas is already moved and scaled. */
function stamp(ctx: CanvasRenderingContext2D, area: Area, grow: number) {
  const { width: W, height: H } = sequence()
  ctx.fillStyle = ctx.strokeStyle = '#fff'
  if ('points' in area) {
    ctx.beginPath()
    for (const [x, y] of area.points) ctx.lineTo(x, y)
    ctx.closePath()
    ctx.fill()
    if (grow <= 0) return
    ctx.lineJoin = 'round'
    ctx.lineWidth = grow * 2
    ctx.stroke()
  } else {
    const b = area.around
    ctx.fillRect(-W, -H, W * 3, H * 3)
    ctx.globalCompositeOperation = 'destination-out'
    ctx.translate(b.cx, b.cy)
    ctx.rotate((b.rotation * Math.PI) / 180)
    ctx.fillRect(grow - b.w / 2, grow - b.h / 2, Math.max(0, b.w - grow * 2), Math.max(0, b.h - grow * 2))
  }
}
/** How much of each pixel belongs to the area, from 0 to 255. */
function cover(p: Pick<Place, 'area' | 'crop' | 'w' | 'h'>, grow: number) {
  const c = canvasOf(p.w, p.h),
    ctx = pen(c)
  ctx.setTransform(p.w / p.crop.w, 0, 0, p.h / p.crop.h, (-p.crop.x * p.w) / p.crop.w, (-p.crop.y * p.h) / p.crop.h)
  stamp(ctx, p.area, grow)
  const px = ctx.getImageData(0, 0, p.w, p.h).data,
    out = new Uint8ClampedArray(p.w * p.h)
  for (let i = 0; i < out.length; i++) out[i] = px[i * 4 + 3]
  return out
}
/** Three soft passes. The edge of the picture counts as going on, so an area at the edge stays full. */
export function soften(d: Uint8ClampedArray, w: number, h: number, r: number) {
  r = Math.max(1, Math.round(r))
  const pass = (from: Uint8ClampedArray, n: number, many: number, step: number, next: number) => {
    const to = new Uint8ClampedArray(from.length)
    for (let j = 0; j < many; j++) {
      const at = (i: number) => from[j * next + Math.max(0, Math.min(n - 1, i)) * step]
      let sum = 0
      for (let i = -r; i <= r; i++) sum += at(i)
      for (let i = 0; i < n; i++) {
        to[j * next + i * step] = sum / (r * 2 + 1)
        sum += at(i + r + 1) - at(i - r)
      }
    }
    return to
  }
  for (let k = 0; k < 3; k++) d = pass(pass(d, w, h, 1, w), h, w, w, 1)
  return d
}
/**
 * Models shift colors a little. The difference is known around the hole and spreads smoothly into it,
 * so no edge can be seen. Changes `made`.
 */
export function matchAround(whole: Uint8ClampedArray, made: Uint8ClampedArray, hole: Uint8ClampedArray, w: number, h: number) {
  const cell = 12,
    gw = Math.ceil(w / cell),
    gh = Math.ceil(h / cell),
    n = gw * gh,
    off = new Float32Array(n * 3),
    count = new Uint16Array(n)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      if (hole[i]) continue
      const g = ((y / cell) | 0) * gw + ((x / cell) | 0)
      count[g]++
      for (let c = 0; c < 3; c++) off[g * 3 + c] += whole[i * 4 + c] - made[i * 4 + c]
    }
  // What the model painted right inside can be a little lighter or darker than what is right outside.
  const inner = new Float32Array(n * 3),
    outer = new Float32Array(n * 3),
    many = new Uint16Array(n)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x,
        g = ((y / cell) | 0) * gw + ((x / cell) | 0),
        from = hole[i] ? made : whole,
        to = hole[i] ? inner : outer
      if (hole[i]) many[g]++
      for (let c = 0; c < 3; c++) to[g * 3 + c] += from[i * 4 + c]
    }
  const near = (g: number, reach: number) => {
    const list: number[] = [],
      gx = g % gw,
      gy = (g / gw) | 0
    for (let y = Math.max(0, gy - reach); y <= Math.min(gh - 1, gy + reach); y++) for (let x = Math.max(0, gx - reach); x <= Math.min(gw - 1, gx + reach); x++) list.push(y * gw + x)
    return list
  }
  const steps = new Map<number, number[]>()
  for (let g = 0; g < n; g++) {
    if (count[g] >= 20 || many[g] < 72) continue
    const out = near(g, 2).filter((o) => count[o] >= 72)
    if (!out.length) continue
    const step = [0, 1, 2].map((c) => out.reduce((sum, o) => sum + outer[o * 3 + c] / count[o], 0) / out.length - inner[g * 3 + c] / many[g])
    // A larger difference is something that was painted there, not a shift.
    if (Math.max(...step.map(Math.abs)) < 18) steps.set(g, step)
  }
  const open: number[] = [],
    mean = [0, 0, 0],
    fixed = new Map<number, number[]>()
  for (const g of steps.keys()) {
    const around = near(g, 5).flatMap((o) => (steps.has(o) ? [steps.get(o)!] : []))
    if (around.length > 3) fixed.set(g, [0, 1, 2].map((c) => around.reduce((sum, v) => sum + v[c], 0) / around.length))
  }
  let known = 0
  for (let g = 0; g < n; g++) {
    const step = fixed.get(g)
    if (count[g] < 20 && !step) {
      open.push(g)
      continue
    }
    known++
    for (let c = 0; c < 3; c++) mean[c] += off[g * 3 + c] = step ? step[c] : Math.max(-40, Math.min(40, off[g * 3 + c] / count[g]))
  }
  if (!known) return
  for (const g of open) for (let c = 0; c < 3; c++) off[g * 3 + c] = mean[c] / known
  for (let turn = 0; turn < 300; turn++)
    for (const g of open) {
      const x = g % gw,
        l = x ? g - 1 : g,
        r = x < gw - 1 ? g + 1 : g,
        u = g >= gw ? g - gw : g,
        d = g < n - gw ? g + gw : g
      for (let c = 0; c < 3; c++) off[g * 3 + c] += 1.7 * ((off[l * 3 + c] + off[r * 3 + c] + off[u * 3 + c] + off[d * 3 + c]) / 4 - off[g * 3 + c])
    }
  for (let y = 0; y < h; y++) {
    const gy = Math.max(0, Math.min(gh - 1, (y + 0.5) / cell - 0.5)),
      y0 = gy | 0,
      y1 = Math.min(gh - 1, y0 + 1),
      v = gy - y0
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      if (!hole[i]) continue
      const gx = Math.max(0, Math.min(gw - 1, (x + 0.5) / cell - 0.5)),
        x0 = gx | 0,
        x1 = Math.min(gw - 1, x0 + 1),
        s = gx - x0
      for (let c = 0; c < 3; c++) {
        const a = off[(y0 * gw + x0) * 3 + c] * (1 - s) + off[(y0 * gw + x1) * 3 + c] * s,
          b = off[(y1 * gw + x0) * 3 + c] * (1 - s) + off[(y1 * gw + x1) * 3 + c] * s
        made[i * 4 + c] += a * (1 - v) + b * v
      }
    }
  }
}
const png = (c: HTMLCanvasElement) => new Promise<Blob>((ok, bad) => c.toBlob((b) => (b ? ok(b) : bad(Error('The picture could not be saved.'))), 'image/png'))

/** The part of the frame that is shown to the model: the area with enough around it. */
function cropOf(area: Area): Rect {
  const { width: W, height: H } = sequence()
  if (!('points' in area)) return { x: 0, y: 0, w: W, h: H }
  const xs = area.points.map((p) => Math.max(0, Math.min(W, p[0]))),
    ys = area.points.map((p) => Math.max(0, Math.min(H, p[1]))),
    [l, r, t, b] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  let w = Math.max((r - l) * 1.9, W * 0.25),
    h = Math.max((b - t) * 1.9, H * 0.25)
  w = Math.min(W, Math.max(w, h / 1.8))
  h = Math.min(H, Math.max(h, w / 1.8))
  return { x: Math.max(0, Math.min(W - w, (l + r - w) / 2)), y: Math.max(0, Math.min(H - h, (t + b - h) / 2)), w, h }
}
/** The topmost picture that can really be seen in the area. */
function under(ms: number, shown: Layer[], area: Area): SeqClip | Layer | undefined {
  const seq = sequence(),
    clip = seq.clips[findClip(seq.clips, ms)]
  if (!('points' in area)) return clip ?? shown[0]
  const w = 240,
    h = Math.max(2, Math.round((w * seq.height) / seq.width)),
    spot = cover({ area, crop: { x: 0, y: 0, w: seq.width, h: seq.height }, w, h }, 0)
  const small = (list: Layer[]) => {
    const c = canvasOf(w, h)
    pen(c).drawImage(compose(ms, list), 0, 0, w, h)
    return pen(c).getImageData(0, 0, w, h).data
  }
  let now = shown.length ? small(shown) : undefined
  for (let i = shown.length - 1; i >= 0; i--) {
    const less = small(shown.slice(0, i))
    let seen = 0,
      all = 0
    for (let k = 0; k < spot.length; k++) {
      if (spot[k] < 128) continue
      all++
      if (Math.abs(now![k * 4] - less[k * 4]) + Math.abs(now![k * 4 + 1] - less[k * 4 + 1]) + Math.abs(now![k * 4 + 2] - less[k * 4 + 2]) > 12) seen++
    }
    if (seen > all * 0.4) return shown[i]
    now = less
  }
  return clip
}
function placeOf(area: Area): Place {
  const ms = monitorTime(),
    shown = pictures(ms),
    crop = cropOf(area),
    k = Math.sqrt((1280 * 800) / (crop.w * crop.h)),
    side = (n: number) => Math.max(256, Math.min(1920, Math.round((n * k) / 16) * 16)),
    [w, h] = [side(crop.w), side(crop.h)]
  const whole = canvasOf(w, h),
    ctx = pen(whole)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(compose(ms, shown), crop.x, crop.y, crop.w, crop.h, 0, 0, w, h)
  return { area, ms, crop, w, h, over: Math.max(20 / (w / crop.w), Math.min(crop.w, crop.h) * 0.02), whole, lane: shown.length ? Math.min(62, Math.max(...shown.map((t) => t.lane ?? 0)) + 1) : 0, base: under(ms, shown, area) }
}
/** The picture for the model, with the area cut out. */
function ask(p: Place) {
  const c = canvasOf(p.w, p.h),
    ctx = pen(c),
    hole = cover(p, p.over)
  ctx.drawImage(p.whole, 0, 0)
  const px = ctx.getImageData(0, 0, p.w, p.h)
  for (let i = 0; i < hole.length; i++) px.data[i * 4 + 3] = hole[i] ? 0 : 255
  ctx.putImageData(px, 0, 0)
  return png(c)
}
/** Only the area, with a soft edge and the colors of its surroundings. */
async function cut(p: Place, answer: Blob, name: string): Promise<Made> {
  const image = await createImageBitmap(answer),
    c = canvasOf(p.w, p.h),
    ctx = pen(c)
  ctx.drawImage(image, 0, 0, p.w, p.h)
  image.close()
  const made = ctx.getImageData(0, 0, p.w, p.h),
    { w, h } = p
  matchAround(pen(p.whole).getImageData(0, 0, w, h).data, made.data, cover(p, p.over), w, h)
  const soft = soften(cover(p, p.over / 2), w, h, ((p.over / 2) * w) / p.crop.w / 3)
  let [l, t, r, b] = [w, h, -1, -1]
  for (let i = 0; i < soft.length; i++) {
    if (!(made.data[i * 4 + 3] = soft[i])) continue
    const x = i % w,
      y = (i / w) | 0
    if (x < l) l = x
    if (x > r) r = x
    if (y < t) t = y
    if (y > b) b = y
  }
  if (r < l) throw Error('The area is outside of the frame.')
  ctx.putImageData(made, 0, 0)
  const part = canvasOf(r - l + 1, b - t + 1),
    look = canvasOf(w, h)
  pen(part).drawImage(c, -l, -t)
  pen(look).drawImage(p.whole, 0, 0)
  pen(look).drawImage(c, 0, 0)
  const kx = p.crop.w / w,
    ky = p.crop.h / h
  return {
    file: new File([await png(part)], name + '.png', { type: 'image/png' }), url: URL.createObjectURL(await png(look)),
    rect: { x: p.crop.x + l * kx, y: p.crop.y + t * ky, w: part.width * kx, h: part.height * ky },
  }
}
const isClip = (b: SeqClip | Layer): b is SeqClip => 'at' in b

/** Put a finished area on the timeline, exactly where it was drawn. */
async function put(p: Place, m: Made) {
  const { width: W, height: H } = sequence(),
    assetId = crypto.randomUUID(),
    base = p.base && (isClip(p.base) ? sequence().clips.find((c) => c.id === (p.base as SeqClip).id) : layers.tracks.find((t) => t.id === p.base!.id))
  let start = base ? (isClip(base) ? base.at : base.start) : p.ms,
    end = base ? (isClip(base) ? base.at + base.dur : layerEnd(base)) : p.ms + 5000
  if (state.here || p.ms < start || p.ms >= end) start = p.ms
  start = Math.round(start)
  end = Math.max(start + 100, Math.min(start + STILL_MS, Math.round(end)))
  await addFile(layers, m.file, 'overlay', 0, assetId, true)
  const layer: Layer = {
    id: crypto.randomUUID(), assetId, start, from: 0, to: end - start, gain: 0, panel: '', locked: false, muted: false, solo: false, hidden: false, lane: p.lane,
    x: ((m.rect.x + m.rect.w / 2) / W) * 100, y: ((m.rect.y + m.rect.h / 2) / H) * 100, width: (m.rect.w / W) * 100, opacity: 1, fade: 0, name: m.file.name.replace(/\.png$/, ''),
  }
  if (base && state.move) stick(layer, base, p.ms)
  // Right above the pictures it belongs to: what is higher moves up.
  if (layers.tracks.some((t) => !t.panel && isPicture(layers, t) && (t.lane ?? 0) === p.lane && t.start < end && layerEnd(t) > start))
    for (const t of layers.tracks) if (!t.panel && isPicture(layers, t) && (t.lane ?? 0) >= p.lane) t.lane = Math.min(62, (t.lane ?? 0) + 1)
  layers.tracks.push(layer)
  emit('edit')
  emit('select', { kind: 'layer', id: layer.id })
}
/** The area moves along when the picture under it is moved, scaled or turned. */
export function stick(layer: Layer, base: SeqClip | Layer, ms: number) {
  const { width: W, height: H } = sequence()
  if (base.look?.s?.space) return
  if (!isClip(base)) {
    const look: Look = (layer.look = { ...layer.look, s: { ...layer.look?.s, parent: base.id } }),
      own = { ...layer, x: 50, y: 50 },
      zero = maths.layerBox(layers, own, ms, { w: 1, h: 1 }, W, H),
      k = zero.w / ((W * layer.width) / 100) || 1,
      r = (-zero.rotation * Math.PI) / 180,
      dx = (layer.x / 100) * W - zero.cx,
      dy = (layer.y / 100) * H - zero.cy
    layer.x = 50 + ((dx * Math.cos(r) - dy * Math.sin(r)) / k / W) * 100
    layer.y = 50 + ((dx * Math.sin(r) + dy * Math.cos(r)) / k / H) * 100
    layer.width = Math.max(1, Math.min(400, layer.width / k))
    if (zero.rotation) look.v = { ...look.v, rotation: -zero.rotation }
    return
  }
  const frame = frameOf(base.id),
    keys = base.look?.k
  if (!frame || !(hasMoves(base.look) || ['x', 'y', 'scale', 'rotation'].some((n) => keys?.[n]?.length))) return
  const now = maths.clipBox(base, ms, frame, W, H),
    x = (layer.x / 100) * W - now.cx,
    y = (layer.y / 100) * H - now.cy,
    step = Math.max(1000 / 30, layer.to / 4000),
    path: Record<string, Key[]> = { x: [], y: [], scale: [], rotation: [] }
  for (let t = 0; ; t = Math.min(layer.to, t + step)) {
    const b = maths.clipBox(base, Math.min(layer.start + t, base.at + base.dur - 1), frame, W, H),
      k = b.w / now.w,
      turn = b.rotation - now.rotation,
      r = (turn * Math.PI) / 180
    const at = { x: ((b.cx + (x * Math.cos(r) - y * Math.sin(r)) * k) / W) * 100, y: ((b.cy + (x * Math.sin(r) + y * Math.cos(r)) * k) / H) * 100, scale: k * 100, rotation: turn }
    for (const [name, v] of Object.entries(at)) path[name].push({ t: Math.round(t), v })
    if (t >= layer.to) break
  }
  const look: Look = (layer.look ??= {})
  for (const [name, list] of Object.entries(path)) {
    const rest = name === 'scale' ? 100 : name === 'rotation' ? 0 : list[0].v
    if (list.some((q) => Math.abs(q.v - rest) > 0.02)) putTrack(look, name, list, name === 'rotation' ? 0.05 : 0.04)
  }
}
/** What the clip under the playhead leaves empty, when that is worth filling. */
function edges(): Area | undefined {
  const seq = sequence(),
    ms = monitorTime(),
    clip = seq.clips[findClip(seq.clips, ms)],
    low = clip ? undefined : pictures(ms)[0],
    frame = frameOf((clip ?? low)?.id ?? '')
  if (!frame) return
  const around = clip ? maths.clipBox(clip, ms, frame, seq.width, seq.height) : maths.layerBox(layers, low!, ms, frame, seq.width, seq.height),
    d = cover({ area: { around }, crop: { x: 0, y: 0, w: seq.width, h: seq.height }, w: 160, h: 90 }, 0),
    part = d.reduce((s, v) => s + v, 0) / 255 / d.length
  return part > 0.01 && part < 0.95 ? { around } : undefined
}
async function choose(): Promise<Area | undefined> {
  const empty = edges(),
    t = target()
  let way = ''
  await sheet('Fill an area', (body, close) => {
    const pick = (name: string, label: string, about: string) => {
      const b = button(label, () => ((way = name), close()))
      b.append(el('small', about))
      return b
    }
    const picks = el('div', '', 'picks')
    picks.append(pick('free', 'Draw around it', 'Hold the mouse button and circle it in the preview. Include its shadow and loose hair.'), pick('box', 'Drag a box', 'For signs, corners and everything with straight edges.'))
    if (empty) picks.append(pick('edges', 'Fill the empty edges', 'The picture is painted on until it fills the frame.'))
    body.append(el('p', 'Remove something, or put something new there. Only the area changes, and it becomes a layer of its own.'), picks)
    if (t instanceof LayerTarget && isPicture(layers, t.layer)) body.append(check('Ignore everything above the selected layer', state.seen, (v) => (state.seen = v)))
    else if (t instanceof ClipTarget && layers.tracks.some((x) => !x.panel && isPicture(layers, x))) body.append(check('Ignore the layers above the clip', state.seen, (v) => (state.seen = v)))
  })
  if (way === 'edges') return empty
  if (!way) return
  const points = await drawArea(way === 'box' ? 'Drag a box over the area. Escape stops.' : 'Hold the mouse button and draw around the area. Escape stops.', way === 'box')
  return points.length ? { points } : undefined
}
async function work(p: Place, list: Extension[]) {
  const edge = !('points' in p.area),
    results: Made[] = []
  let again = false
  const before = canvasOf(p.w, p.h),
    ctx = pen(before)
  ctx.drawImage(p.whole, 0, 0)
  ctx.setTransform(p.w / p.crop.w, 0, 0, p.h / p.crop.h, (-p.crop.x * p.w) / p.crop.w, (-p.crop.y * p.h) / p.crop.h)
  if ('points' in p.area) {
    const line = p.w / p.crop.w
    ctx.beginPath()
    for (const [x, y] of p.area.points) ctx.lineTo(x, y)
    ctx.closePath()
    ctx.fillStyle = '#ffffff2e'
    ctx.fill()
    for (const [color, width, dash] of [['#000', 5, []], ['#fff', 2.5, [10, 7]]] as [string, number, number[]][]) {
      ctx.strokeStyle = color
      ctx.lineWidth = width / line
      ctx.setLineDash(dash.map((n) => n / line))
      ctx.stroke()
    }
  }
  await sheet(edge ? 'Fill the empty edges' : 'Fill this area', (body, close) => {
    const fail = (e: unknown) => {
      body.querySelector('.problem')?.remove()
      const note = el('p', String((e as Error)?.message ?? e), 'problem')
      note.setAttribute('role', 'alert')
      body.prepend(note)
    }
    const show = () => {
      body.replaceChildren()
      const model = list.find((e) => e.id === state.model)!,
        words = el('textarea'),
        shown = el('div', '', 'fill-view')
      words.rows = 2
      words.maxLength = 1500
      words.value = state.words
      words.placeholder = edge ? 'What is there? Leave it empty to continue the picture.' : 'What should be there? For example: a red balloon. Leave it empty to remove what is there.'
      words.setAttribute('aria-label', 'What should be there')
      const go = button('', async () => {
        try {
          results.unshift(...((await paint(p, model, edge)) ?? []))
          for (const old of results.splice(12)) URL.revokeObjectURL(old.url)
          show()
        } catch (e) {
          fail(e)
        }
      }, true)
      const name = () => (go.textContent = edge ? 'Fill the edges' : state.words.trim() ? 'Put it there' : 'Remove what is there')
      words.oninput = () => ((state.words = words.value), name())
      name()
      go.classList.add('go')
      shown.append(before)
      const options = el('div', '', 'fields')
      if (list.length > 1) options.append(select('Model', model.id, list.map((e) => [e.id, e.name]), (v) => ((state.model = v), show())))
      options.append(
        num('Pictures to choose from', state.count, 1, 4, (v) => (state.count = v)),
        select('On the timeline', state.here ? 'here' : 'shot', [['shot', 'For the whole shot'], ['here', 'From the playhead on']], (v) => (state.here = v === 'here')),
        check('Move with the picture under it', state.move, (v) => (state.move = v)),
      )
      const line = el('div', '', 'line')
      line.append(button('Choose another area', () => ((again = true), close())))
      body.append(shown, words, options, ...model.busy.map((b) => el('p', b, 'warning')), line, go)
      if (!results.length) return
      const grid = el('div', '', 'made')
      for (const m of results) {
        const item = el('figure'),
          pic = el('img'),
          use = button('Use this one', async () => {
            try {
              await put(p, m)
              state.words = ''
              close()
              toast('The area is a layer of its own. If the camera moves, use Follow the video.')
            } catch (e) {
              fail(e)
            }
          }, true)
        pic.src = m.url
        pic.alt = m.file.name
        item.append(pic, use)
        grid.append(item)
      }
      body.append(grid)
      grid.scrollIntoView({ block: 'nearest' })
    }
    show()
  }, true)
  for (const m of results) URL.revokeObjectURL(m.url)
  return again
}
async function paint(p: Place, model: Extension, edge: boolean) {
  const words = state.words.trim(),
    base = words.replace(/[^\p{L}\p{N} ]/gu, '').split(/\s+/).slice(0, 5).join(' ') || (edge ? 'Filled edges' : 'Filled area')
  return job('Filling the area…', async (j) => {
    j.report(NaN, 'This runs on your computer.')
    const got = await unzip(await local('image', {
      prompt: wordsFor(words, edge), width: p.w, height: p.h, count: state.count, seed: Math.floor(Math.random() * 1e9), model: model.id, fill: true,
    }, j.signal, await ask(p), (d, t) => j.report(d, t)))
    const out: Made[] = []
    for (const [, blob] of [...got].sort(([a], [b]) => a.localeCompare(b))) out.push(await cut(p, blob, base))
    if (!out.length) throw Error('The model returned nothing.')
    return out
  })
}
extra.fill = async () => {
  if (!connected) throw Error('Filling an area needs the AI tools. Choose Set up AI tools under Extensions.')
  const seq = sequence(),
    ms = monitorTime()
  if (findClip(seq.clips, ms) < 0 && !pictures(ms).length) throw Error('Move the playhead to a picture or a video first.')
  if (isPlaying()) emit('cmd', 'shuttle-stop')
  const list = (await ready('images')).filter((e) => e.fill)
  if (!list.length) {
    toast('Install FLUX.2 klein to fill areas')
    return openExtensions('images')
  }
  if (!list.some((e) => e.id === state.model)) state.model = list[0].id
  for (;;) {
    const area = await choose()
    if (!area || !(await work(placeOf(area), list))) return
  }
}
