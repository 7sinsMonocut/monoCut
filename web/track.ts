// Follows a part of a video through time: position, size and turn. Used by grade windows and by
// text or layers that stick to something moving.
import { CanvasSink } from 'mediabunny'
import { extra } from './actions'
import { emit, toast } from './bus'
import { clipTime, findClip, Renderer, type SeqClip } from './draw'
import { pickPoint } from './gizmo'
import { job, type Job } from './jobs'
import { layers, openInput } from './layers'
import type { Key, Look } from './look'
import { fileOf, frameOf, monitorTime, sequence } from './monitor'
import { CueTarget, LayerTarget, target } from './target'

export interface Region { x: number; y: number; w: number; h: number }
/** Where the region is at a source time: center and size from 0 to 1, turn in degrees. */
export interface Spot { t: number; x: number; y: number; size: number; turn: number; sure: number }
interface Gray { d: Uint8Array; w: number; h: number }
interface Place { x: number; y: number; size: number; turn: number }
const WIDE = 384,
  GRID = 40,
  FPS = 24
/** Frames before the playhead have to wait in memory. */
const MOST_BEFORE = 2400

export class Tracker {
  private points: [number, number][] = []
  private first: Float32Array
  private now: Float32Array
  private speed = { x: 0, y: 0 }
  private lost = 0
  constructor(frame: Gray, public place: Place, w: number, h: number) {
    const nx = Math.max(6, Math.min(GRID, Math.round(w))),
      ny = Math.max(6, Math.min(GRID, Math.round(h)))
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) this.points.push([((i + 0.5) / nx - 0.5) * w, ((j + 0.5) / ny - 0.5) * h])
    this.first = this.read(frame, place, 1)
    this.now = this.first.slice()
  }
  /** Brightness under the grid, with the mean removed and one overall strength. */
  private read(f: Gray, p: Place, step: number) {
    const n = Math.ceil(this.points.length / step),
      out = new Float32Array(n),
      a = (p.turn * Math.PI) / 180,
      c = Math.cos(a) * p.size,
      s = Math.sin(a) * p.size
    let mean = 0
    for (let k = 0; k < n; k++) {
      const [gx, gy] = this.points[k * step],
        x = Math.max(0, Math.min(f.w - 1.001, p.x + gx * c - gy * s)),
        y = Math.max(0, Math.min(f.h - 1.001, p.y + gx * s + gy * c)),
        ix = x | 0,
        iy = y | 0,
        u = x - ix,
        v = y - iy,
        at = iy * f.w + ix
      mean += out[k] = (f.d[at] * (1 - u) + f.d[at + 1] * u) * (1 - v) + (f.d[at + f.w] * (1 - u) + f.d[at + f.w + 1] * u) * v
    }
    mean /= n
    let power = 0
    for (let k = 0; k < n; k++) power += (out[k] -= mean) * out[k]
    power = Math.sqrt(power) || 1
    for (let k = 0; k < n; k++) out[k] /= power
    return out
  }
  private score(f: Gray, p: Place, step = 1) {
    const v = this.read(f, p, step)
    let a = 0,
      b = 0,
      pa = 0,
      pb = 0
    for (let k = 0; k < v.length; k++) {
      const q = this.now[k * step],
        r = this.first[k * step]
      a += v[k] * q
      b += v[k] * r
      pa += q * q
      pb += r * r
    }
    // Mostly how it looked a moment ago, partly how it looked at first, so it does not creep away.
    return (0.6 * a) / Math.sqrt(pa || 1) + (0.4 * b) / Math.sqrt(pb || 1)
  }
  /** Find the region in the next frame. Returns how sure it is, from 0 to 1, or -1 when it is gone. */
  next(f: Gray): number {
    const guess = { ...this.place, x: this.place.x + this.speed.x, y: this.place.y + this.speed.y }
    let best = guess,
      top = -2
    const reach = 26 + Math.hypot(this.speed.x, this.speed.y),
      look = (list: Place[], step = 1) => {
        for (const p of list) {
          if (p.x < 0 || p.y < 0 || p.x > f.w || p.y > f.h) continue
          const s = this.score(f, p, step)
          if (s > top) (top = s), (best = p)
        }
      }
    const wide: Place[] = []
    for (let y = -reach; y <= reach; y += 3) for (let x = -reach; x <= reach; x += 3) if (x * x + y * y <= reach * reach) wide.push({ ...guess, x: guess.x + x, y: guess.y + y })
    // Every seventh grid point is enough to find the neighborhood.
    look(wide, 7)
    top = -2
    for (const d of [2, 1, 0.5, 0.25]) {
      const c = best
      look([c, ...[[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1], [-1, 1], [1, -1]].map(([x, y]) => ({ ...c, x: c.x + x * d, y: c.y + y * d }))])
    }
    for (const d of [0.03, 0.012]) {
      look([1 - d, 1 + d].map((k) => ({ ...best, size: Math.max(0.2, Math.min(5, best.size * k)) })))
      look([-d, d].map((k) => ({ ...best, turn: best.turn + k * 90 })))
    }
    if (top < 0.5) {
      // Something may be passing in front: wait where it should be.
      this.speed.x *= 0.6
      this.speed.y *= 0.6
      this.place = { ...this.place, x: this.place.x + this.speed.x, y: this.place.y + this.speed.y }
      return ++this.lost > 8 ? -1 : Math.max(0, top)
    }
    this.lost = 0
    this.speed = { x: this.speed.x * 0.4 + (best.x - this.place.x) * 0.6, y: this.speed.y * 0.4 + (best.y - this.place.y) * 0.6 }
    this.place = best
    if (top > 0.75) {
      const v = this.read(f, best, 1)
      for (let k = 0; k < v.length; k++) this.now[k] = this.now[k] * 0.88 + v[k] * 0.12
    }
    return top
  }
}
/** Follow a region from `at` to both ends of a source range. */
export async function follow(file: File, from: number, to: number, at: number, region: Region, j: Job): Promise<{ spots: Spot[]; lost: number[] }> {
  const input = openInput(file)
  try {
    const track = await input.getPrimaryVideoTrack()
    if (!track || !(await track.canDecode())) throw Error('This video cannot be decoded here.')
    const w = WIDE,
      h = Math.max(16, Math.round((WIDE * track.displayHeight) / track.displayWidth))
    const sink = new CanvasSink(track, { width: w, height: h, fit: 'fill', poolSize: 1 }),
      first = await track.getFirstTimestamp()
    from = Math.max(from, at - (MOST_BEFORE / FPS) * 1000)
    const times: number[] = []
    for (let n = Math.ceil(((from - at) / 1000) * FPS); at + (n * 1000) / FPS <= to; n++) times.push(at + (n * 1000) / FPS)
    const scratch = document.createElement('canvas')
    scratch.width = w
    scratch.height = h
    const ctx = scratch.getContext('2d', { willReadFrequently: true })!
    const start: Place = { x: region.x * w, y: region.y * h, size: 1, turn: 0 },
      spot = (t: number, p: Place, sure: number): Spot => ({ t: Math.round(t), x: p.x / w, y: p.y / h, size: p.size, turn: p.turn, sure })
    const before: { t: number; f: Gray }[] = [],
      after: Spot[] = [],
      lost: number[] = []
    let tracker: Tracker | undefined, begin: Gray | undefined
    let i = 0,
      rest = performance.now()
    for await (const frame of sink.canvasesAtTimestamps(times.map((t) => first + t / 1000))) {
      j.signal.throwIfAborted()
      const t = times[i++]
      if (!frame) continue
      ctx.drawImage(frame.canvas, 0, 0)
      const px = ctx.getImageData(0, 0, w, h).data,
        d = new Uint8Array(w * h)
      for (let k = 0; k < d.length; k++) d[k] = (px[k * 4] * 77 + px[k * 4 + 1] * 150 + px[k * 4 + 2] * 29) >> 8
      const f = { d, w, h }
      if (t < at - 1) before.push({ t, f })
      else if (!tracker) {
        begin = f
        tracker = new Tracker(f, start, region.w * w, region.h * h)
        after.push(spot(t, start, 1))
      } else {
        const sure = tracker.next(f)
        if (sure < 0) {
          lost.push(t)
          break
        }
        after.push(spot(t, tracker.place, sure))
      }
      if (performance.now() - rest > 24) {
        j.report((i / times.length) * 0.9)
        await new Promise((r) => setTimeout(r))
        rest = performance.now()
      }
    }
    const back: Spot[] = []
    if (begin && before.length) {
      const reverse = new Tracker(begin, start, region.w * w, region.h * h)
      for (const { t, f } of before.reverse()) {
        const sure = reverse.next(f)
        if (sure < 0) {
          lost.push(t)
          break
        }
        back.push(spot(t, reverse.place, sure))
      }
    }
    return { spots: [...back.reverse(), ...after], lost }
  } finally {
    input.dispose()
  }
}
/** Only the keys that are needed to stay within `slack` of every value. */
export function thin(list: Key[], slack: number): Key[] {
  if (list.length < 3) return list
  const keep = new Set([0, list.length - 1]),
    todo = [[0, list.length - 1]]
  while (todo.length) {
    const [a, b] = todo.pop()!
    let far = slack,
      at = -1
    for (let i = a + 1; i < b; i++) {
      const u = (list[i].t - list[a].t) / (list[b].t - list[a].t),
        off = Math.abs(list[i].v - (list[a].v + (list[b].v - list[a].v) * u))
      if (off > far) (far = off), (at = i)
    }
    if (at > 0) (keep.add(at), todo.push([a, at], [at, b]))
  }
  return list.filter((_, i) => keep.has(i))
}
/** Put new keys into a look and drop the older ones they cover. */
export function putTrack(look: Look, name: string, keys: Key[], slack: number) {
  if (!keys.length) return
  const a = keys[0].t,
    b = keys[keys.length - 1].t
  const old = (look.k?.[name] ?? []).filter((k) => k.t < a || k.t > b)
  const list = thin(keys, slack).map((k) => ({ t: Math.round(k.t), v: Math.round(k.v * 100) / 100, e: 'linear' as const }))
  ;(look.k ??= {})[name] = [...old, ...list].sort((p, q) => p.t - q.t).filter((k, i, all) => !i || k.t > all[i - 1].t)
}
export const lostNote = (lost: number[]) => (lost.length ? ' It was lost at one end, so check there.' : '')

const maths = new Renderer()
const clipHere = (): SeqClip | undefined => sequence().clips[findClip(sequence().clips, monitorTime())]
/** Text or a layer that sticks to something in the main video. */
extra.follow = async () => {
  const t = target()
  if (!(t instanceof CueTarget || t instanceof LayerTarget)) return emit('error', 'Select text or a layer first. It will follow what you click in the video.')
  if (t.locked) return emit('error', 'This item is locked. Unlock it to edit.')
  const clip = clipHere(),
    file = clip?.kind === 'video' ? fileOf(clip.url) : undefined
  if (!clip || !file) return emit('error', 'There is no video under the playhead to follow.')
  const p = await pickPoint('Click what the selected item should follow')
  const frame = frameOf(clip.id)
  if (!p || !frame) return
  const seq = sequence(),
    ms = monitorTime()
  const inPicture = (x: number, y: number, at: number) => {
    const b = maths.clipBox(clip, at, frame, seq.width, seq.height),
      a = (-b.rotation * Math.PI) / 180,
      dx = x - b.cx,
      dy = y - b.cy
    return [(dx * Math.cos(a) - dy * Math.sin(a)) / b.w + 0.5, (dx * Math.sin(a) + dy * Math.cos(a)) / b.h + 0.5]
  }
  const inFrame = (x: number, y: number, at: number) => {
    const b = maths.clipBox(clip, at, frame, seq.width, seq.height),
      a = (b.rotation * Math.PI) / 180,
      dx = (x - 0.5) * b.w,
      dy = (y - 0.5) * b.h
    return [((b.cx + dx * Math.cos(a) - dy * Math.sin(a)) / seq.width) * 100, ((b.cy + dx * Math.sin(a) + dy * Math.cos(a)) / seq.height) * 100]
  }
  const [x, y] = inPicture(p[0], p[1], ms)
  if (x < 0 || y < 0 || x > 1 || y > 1) return emit('error', 'Click inside the video.')
  const [start, end] = t instanceof CueTarget ? [t.cue.startMs, t.cue.endMs] : [t.layer.start, t.layer.start + (t.layer.to - t.layer.from) / (t.layer.speed ?? 1)]
  const a = Math.max(start, clip.at),
    b = Math.min(end, clip.at + clip.dur)
  if (ms < a || ms > b) return emit('error', 'Move the playhead to where the selected item is visible.')
  const high = 0.12,
    wide = (high * frame.h) / frame.w
  const got = await job('Following…', (j) => follow(file, clipTime(clip, a), clipTime(clip, b), clipTime(clip, ms), { x, y, w: wide, h: high }, j))
  if (!got || got.spots.length < 2) return
  const now = target()
  if (now.id !== t.id) return
  const own = (at: number) => (now instanceof LayerTarget ? now.layer.from + (at - now.layer.start) * (now.layer.speed ?? 1) : at - start),
    offset = [now.get('x') - inFrame(x, y, ms)[0], now.get('y') - inFrame(x, y, ms)[1]]
  const keys: [Key[], Key[]] = [[], []]
  for (const s of got.spots) {
    const at = clip.at + (s.t - clip.from) / clip.speed,
      f = inFrame(s.x, s.y, at)
    for (const i of [0, 1]) keys[i].push({ t: Math.max(0, Math.round(own(at))), v: Math.max(-100, Math.min(200, f[i] + offset[i])) })
  }
  now.change((look) => (putTrack(look, 'x', keys[0], 0.08), putTrack(look, 'y', keys[1], 0.08)))
  toast('The item now follows the video.' + lostNote(got.lost))
}
export const videoFile = (t: LayerTarget | { clip: SeqClip }) => (t instanceof LayerTarget ? (layers.library.get(t.layer.assetId)?.image ? undefined : layers.library.get(t.layer.assetId)?.file) : t.clip.kind === 'video' ? fileOf(t.clip.url) : undefined)
