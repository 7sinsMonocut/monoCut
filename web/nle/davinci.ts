// What the settings of an item in DaVinci Resolve mean, wherever they were written down: in a project
// or in a timeline that Resolve exported. Readers only have to find a setting by its name.
import { MODES } from './graderules'
import { at, Curve, curve, join, map, stand, type Num, type Piece } from './model'

export type Setting =
  | 'mode' | 'opacity' | 'fadeIn' | 'fadeOut'
  | 'pan' | 'tilt' | 'zoomX' | 'zoomY' | 'gang' | 'pitch' | 'yaw' | 'turn' | 'anchorX' | 'anchorY' | 'flipX' | 'flipY'
  | 'cropL' | 'cropR' | 'cropT' | 'cropB' | 'cropSoft' | 'scaling' | 'between'
  | 'volume' | 'soundIn' | 'soundOut' | 'side'
/** A setting of an item, on the time since its start. Nothing for one that was never touched. */
export type Settings = (name: Setting) => Num | undefined

const first = (n: Num) => (typeof n === 'number' ? n : at(n, n.times[0]))
const flat = (n: Num, v: number) => typeof n === 'number' && Math.abs(n - v) < 1e-9
/** Comes in and goes out in a straight line. `into` and `out` are milliseconds. */
export function fading(into: number, out: number, length: number): Num {
  into = Math.min(length, Math.max(0, into))
  out = Math.min(length - into, Math.max(0, out))
  if (into <= 0 && out <= 0) return 1
  return curve([...(into > 0 ? [{ t: 0, v: 0 }] : []), { t: into, v: 1 }, { t: length - out, v: 1 }, ...(out > 0 ? [{ t: length, v: 0 }] : [])])
}
/**
 * Puts a picture where it was. `size` is the size of its source, `W` and `H` that of the frame. Resolve
 * lays a source into the frame first, and counts steps and the anchor in shares of what is then seen.
 */
export function placed(p: Piece, get: Settings, size: { w: number; h: number; wide?: number }, W: number, H: number, frame: number) {
  const num = (name: Setting, def = 0) => get(name) ?? def, now = (name: Setting, def = 0) => first(num(name, def)), wide = size.wide ?? 1
  const way = now('scaling', 2), kx = W / (size.w * wide), ky = H / size.h, k = way === 1 ? 1 : way === 3 ? Math.max(kx, ky) : Math.min(kx, ky), [across, high] = way === 4 ? [kx, ky] : [k, k]
  if (way === 2 || way === 3) p.fit = way === 2 ? 'contain' : 'cover'
  const w = size.w * wide * across, h = size.h * high, own = way === 4 ? [across, high] : [1, 1]
  const x = get('zoomX'), y = get('zoomY'), both = now('gang', 1) !== 0, zoom = [x ?? (both ? y : undefined) ?? 1, y ?? (both ? x : undefined) ?? 1], flip = [now('flipX') ? -1 : 1, now('flipY') ? -1 : 1]
  const place = stand(size.w, size.h), ax = num('anchorX'), ay = num('anchorY')
  place.x = join([num('pan'), ax], (a, b) => W / 2 + w * (a + b))
  place.y = join([num('tilt'), ay], (a, b) => H / 2 - h * (a + b))
  place.ax = map(ax, (v) => (0.5 + flip[0] * v) * size.w)
  place.ay = map(ay, (v) => (0.5 - flip[1] * v) * size.h)
  place.sx = map(zoom[0], (v) => v * own[0] * flip[0] * 100)
  place.sy = zoom[1] === zoom[0] && own[0] === own[1] && flip[0] === flip[1] ? place.sx : map(zoom[1], (v) => v * own[1] * flip[1] * 100)
  place.turn = map(num('turn'), (v) => 0 - v)
  place.alpha = join([num('opacity', 100), fading(now('fadeIn') * frame, now('fadeOut') * frame, p.end - p.start)], (a, b) => Math.max(0, Math.min(100, a)) * b)
  const crop = { l: num('cropL'), t: num('cropT'), r: num('cropR'), b: num('cropB') }
  if (Object.values(crop).some((v) => !flat(v, 0))) {
    place.crop = { l: map(crop.l, (v) => v * 100), t: map(crop.t, (v) => v * 100), r: map(crop.r, (v) => v * 100), b: map(crop.b, (v) => v * 100) }
    if (now('cropSoft')) p.notes?.push('The soft edge of its crop is hard here.')
  }
  p.place = place
  p.blend = MODES[now('mode')] ?? 'normal'
  const [yaw, pitch] = [num('yaw'), num('pitch')]
  if (!flat(yaw, 0) || !flat(pitch, 0)) p.effects.push({ match: 'Resolve lean', name: 'Pitch and yaw', on: true, p: { yaw, pitch } })
  if (now('between') === 2) p.notes?.push('Blending of frames is not used: slow motion repeats frames. “Smooth slow motion” makes new ones.')
}
/** Whether a picture lies in the frame just as it is. */
export const untouched = (p: Piece, W: number, H: number) => {
  const a = p.place
  return !p.effects.length && !p.masks.length && p.blend === 'normal' && !a.crop && flat(a.sx, 100) && flat(a.sy, 100) && flat(a.turn, 0) && flat(a.x, W / 2) && flat(a.y, H / 2) && flat(a.ax, W / 2) && flat(a.ay, H / 2)
}
/** Loudness and side of a sound. */
export function heard(p: Piece, get: Settings, frame: number, track = 0) {
  const now = (name: Setting) => first(get(name) ?? 0)
  p.gain = join([get('volume') ?? 0, fading(now('soundIn') * frame, now('soundOut') * frame, p.end - p.start)], (v, k) => (v + track <= -96 ? 0 : 10 ** ((v + track) / 20)) * k)
  p.pan = map(get('side') ?? 0, (v) => Math.max(-1, Math.min(1, v / 100)))
}

/** A point of a speed map: seconds on the timeline and in the source, and how its corner is rounded. */
export interface Turn { x: number; y: number; ease?: [inX: number, inY: number, outX: number, outY: number] }
/** How a source is played: evenly, or along a line with corners. `at` is the second in the map where the item begins. */
export function played(p: Piece, points: Turn[], at: number) {
  points = points.filter((q) => Number.isFinite(q.x) && Number.isFinite(q.y)).sort((a, b) => a.x - b.x)
  if (points.length < 2) return
  const source = (x: number): number => {
    for (const q of points) {
      if (!q.ease || x < q.x + q.ease[0] || x > q.x + q.ease[2]) continue
      // The corner is a curve that leaves and arrives along the lines on both sides.
      const [ix, iy, ox, oy] = q.ease
      let lo = 0, hi = 1
      for (let i = 0; i < 40; i++) {
        const u = (lo + hi) / 2
        if (q.x + (1 - u) ** 3 * ix + u ** 3 * ox < x) lo = u
        else hi = u
      }
      return q.y + (1 - lo) ** 3 * iy + lo ** 3 * oy
    }
    let i = 1
    while (i < points.length - 1 && points[i].x < x) i++
    const a = points[i - 1], b = points[i]
    return b.x - a.x < 1e-9 ? b.y : a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x)
  }
  const length = p.end - p.start, line = (t: number) => source(at + t / 1000) * 1000, a = line(0), b = line(length)
  const inner = points.flatMap((q) => [q.x, ...(q.ease ? [q.x + q.ease[0], q.x + q.ease[2]] : [])]).map((x) => (x - at) * 1000).filter((t) => t > 1 && t < length - 1).sort((x, y) => x - y)
  if (inner.some((t) => Math.abs(line(t) - (a + ((b - a) * t) / length)) > 1)) {
    p.remap = new Curve([0, ...inner, length], line)
    p.from = a
    return
  }
  const speed = (b - a) / length
  p.speed = Math.abs(speed) < 1e-3 ? 0 : Math.abs(speed - 1) < 1e-4 ? 1 : Math.abs(speed)
  p.from = speed < -1e-3 ? b : a
  if (speed < -1e-3) p.back = true
}

/** Transitions by the numbers that Resolve gives them. */
export const JOINS: Record<number, string> = {
  18: 'Cross Dissolve', 20: 'Additive Dissolve', 22: 'Dip To Color Dissolve', 24: 'Center Wipe', 26: 'Edge Wipe', 28: 'Venetian Blind Wipe', 30: 'Clock Wipe', 32: 'Cross Iris', 34: 'Diamond Iris', 36: 'Oval Iris', 88: 'Triangle Iris', 90: 'Pentagon Iris', 92: 'Hexagon Iris', 94: 'Arrow Iris',
  96: 'Barn Door Wipe', 98: 'Slide', 100: 'Push', 104: 'Non-Additive Dissolve', 106: 'Band Wipe', 108: 'Radial Wipe', 110: 'X Wipe', 112: 'Eye Iris', 114: 'Split', 116: 'Spiral Wipe', 120: 'Blur Dissolve', 156: 'Square Iris',
}
/** Gives transitions to the items that they lie between. */
export function joined(items: Piece[], list: { start: number; end: number; name: string; way?: number; color?: string }[], frame: number) {
  for (const t of list) {
    const length = t.end - t.start, near = frame * 0.6
    if (!(length > 0)) continue
    const before = items.find((p) => p.end >= t.start - near && p.end <= t.end + near && p.start < t.start + near), after = items.find((p) => p !== before && p.start >= t.start - near && p.start <= t.end + near && p.end > t.end - near)
    const cut = after?.start ?? before?.end
    if (cut === undefined) continue
    const made = { match: '', name: t.name, ...(t.way !== undefined && { way: t.way }), ...(t.color && { color: t.color }), length, before: Math.max(0, Math.min(100, ((cut - t.start) / length) * 100)) }
    if (before && (!after || Math.abs(before.end - after.start) < near)) before.tail = made
    if (after) after.head = made
  }
}

const RATES = [23.976, 24, 25, 29.97, 30, 47.952, 48, 50, 59.94, 60, 119.88, 120]
/** A frame rate as it is meant: 23.976 stands for 24000/1001. */
export function rate(fps: number) {
  const near = RATES.find((r) => Math.abs(r - fps) < 0.006)
  return !near ? (fps > 0.5 && fps <= 1000 ? fps : 24) : Number.isInteger(near) ? near : (Math.round(near) * 1000) / 1001
}
