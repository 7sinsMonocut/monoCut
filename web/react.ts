// Movement that follows the music. The bass of a song becomes ordinary keyframes, so
// preview and export agree and every key can still be edited afterwards.
import { extra, soundLayer, type Context } from './actions'
import { eachBlock } from './analyze'
import { rate } from './audio'
import { emit, toast } from './bus'
import { button, check, el, slide } from './controls'
import { job, sheet } from './jobs'
import { layers, layerSpan } from './layers'
import { PROPS, type Key, type Look } from './look'
import { sourceAt } from './warp'
import { sequence } from './monitor'
import { ClipTarget, CueTarget, LayerTarget, target } from './target'

/** Milliseconds between two steps of the measured bass. */
export const STEP = 10
/** Loudness of everything below about 150 Hz for each 10 ms. Feed it the sound in order. */
export class Bass {
  private out: number[] = []
  private a = 0
  private b = 0
  private sum = 0
  private count = 0
  push(L: Float32Array, R: Float32Array) {
    const n = (rate * STEP) / 1000
    for (let i = 0; i < L.length; i++) {
      this.a += 0.0195 * ((L[i] + R[i]) / 2 - this.a)
      this.b += 0.0195 * (this.a - this.b)
      this.sum += this.b * this.b
      if (++this.count < n) continue
      this.out.push(Math.sqrt(this.sum / n))
      this.sum = this.count = 0
    }
  }
  /** From 0 to about 1. */
  levels() {
    return level(this.out)
  }
}
export async function bassOf(file: File, from: number, to: number, signal: AbortSignal, report?: (done: number) => void) {
  const bass = new Bass()
  await eachBlock(file, from, to, signal, (L, R, ms) => {
    bass.push(L, R)
    report?.((ms - from) / (to - from))
  })
  return bass.levels()
}
/** Scaled so loud beats reach about 1, whatever the volume of the song. */
export function level(raw: ArrayLike<number>) {
  const sorted = Float32Array.from(raw).sort(),
    top = sorted[Math.floor(sorted.length * 0.97)] || 0
  // Nothing to follow in a song without bass.
  return Float32Array.from(raw, (v) => (top > 0.0005 ? Math.min(1.25, v / top) : 0))
}
export interface Amounts {
  /** Shrink with each beat, in percent of the size. */
  zoom: number
  /** Sideways and upward movement, in percent of the frame. */
  sway: number
  /** Red against green and blue, in percent of the frame height. */
  split: number
}
/** Measured in a well-known nightcore style: 1 % smaller and red 4 to 6 of 1080 lines away on a kick, back within a third of a second. */
export const USUAL: Amounts = { zoom: 1.1, sway: 0.5, split: 0.42 }
export interface Movement {
  x: Key[]
  y: Key[]
  scale: Key[]
  splitX: Key[]
  splitY: Key[]
}
/** Fewer keys that stay within `off` of the same line. */
export function thin(points: [number, number][], off: number): Key[] {
  const keep = new Uint8Array(points.length),
    todo: [number, number][] = [[0, points.length - 1]]
  if (!points.length) return []
  keep[0] = keep[points.length - 1] = 1
  while (todo.length) {
    const [a, b] = todo.pop()!
    let far = off, at = -1
    for (let i = a + 1; i < b; i++) {
      const line = points[a][1] + ((points[b][1] - points[a][1]) * (points[i][0] - points[a][0])) / (points[b][0] - points[a][0])
      const d = Math.abs(points[i][1] - line)
      if (d > far) (far = d), (at = i)
    }
    if (at > 0) (keep[at] = 1), todo.push([a, at], [at, b])
  }
  return points.filter((_, i) => keep[i]).map(([t, v]) => ({ t: Math.round(t), v: Math.round(v * 1000) / 1000, e: 'linear' as const }))
}
/** Offsets around zero (scale around 1) for every moment of the song. `speed` is how much faster the song plays than it was measured. */
export function movement(bass: Float32Array, speed: number, amounts: Amounts, seed = 7): Movement {
  let state = seed
  const random = () => ((state = (state * 48271) % 2147483647) / 2147483647) * 2 - 1
  const track: Record<keyof Movement, [number, number][]> = { x: [], y: [], scale: [], splitX: [], splitY: [] }
  // Seconds of the finished video per step.
  const dt = STEP / 1000 / speed,
    towards = (seconds: number) => 1 - Math.exp(-dt / seconds)
  const rise = towards(0.045), fall = towards(0.13), slow = towards(0.8), turn = towards(0.06)
  let kick = 0, energy = 0, phase = 0, before = 0, since = 1,
    way = [0.7, -0.5], red = [-0.8, 0.4]
  const now = { x: 0, y: 0, rx: 0, ry: 0 },
    // A look holds at most 20000 keys for each setting.
    every = Math.max(3, Math.ceil(bass.length / 19000))
  bass.forEach((v, i) => {
    kick += (v - kick) * (v > kick ? rise : fall)
    energy += (Math.min(1, v) - energy) * slow
    since += dt
    // A new beat pushes in a new direction.
    if (v > 0.55 && v > before * 1.12 && since > 0.24) {
      const a = random() * Math.PI, b = random() * Math.PI
      way = [Math.cos(a), Math.sin(a)]
      red = [Math.cos(b), Math.sin(b)]
      since = 0
    }
    before = Math.max(v, before * 0.9)
    // Quiet parts drift slowly and hardly at all, loud ones wander more and faster.
    phase += dt * (0.35 + 1.5 * energy)
    const calm = 0.25 + 0.75 * energy
    const goal = {
      x: amounts.sway * (calm * (0.6 * Math.sin(phase * 2.1) + 0.4 * Math.sin(phase * 3.7 + 1)) + 0.7 * kick * way[0]),
      y: amounts.sway * (calm * (0.6 * Math.sin(phase * 1.7 + 2) + 0.4 * Math.sin(phase * 4.3)) + 0.7 * kick * way[1]),
      rx: amounts.split * (0.25 * calm * Math.sin(phase * 2.6 + 4) + kick * red[0]),
      ry: amounts.split * (0.25 * calm * Math.sin(phase * 3.1) + kick * red[1]),
    }
    for (const k of ['x', 'y', 'rx', 'ry'] as const) now[k] += (goal[k] - now[k]) * turn
    if (i % every) return
    const t = (i * STEP) / speed
    track.x.push([t, now.x])
    // The frame is wider than it is tall; the same push looks the same in both directions.
    track.y.push([t, now.y * 1.6])
    track.scale.push([t, 1 - (amounts.zoom / 100) * kick])
    // The setting counts in hundredths of a percent of the frame height.
    track.splitX.push([t, now.rx * 100])
    track.splitY.push([t, now.ry * 100])
  })
  return {
    x: thin(track.x, amounts.sway * 0.03 + 1e-4), y: thin(track.y, amounts.sway * 0.05 + 1e-4), scale: thin(track.scale, 0.0004),
    splitX: thin(track.splitX, amounts.split * 2.5 + 1e-3), splitY: thin(track.splitY, amounts.split * 2.5 + 1e-3),
  }
}
/** Keys for one setting: the movement added to, or multiplied with, its usual value. */
export const around = (keys: Key[], base: number, times = 1): Key[] => keys.map((k) => ({ ...k, v: Math.round((base + k.v * times) * 1000) / 1000 }))
export const scaled = (keys: Key[], base: number, times = 1): Key[] => keys.map((k) => ({ ...k, v: Math.round(base * (1 + (k.v - 1) * times) * 1000) / 1000 }))
/** The part of a movement between two moments, with time starting at 0 again. */
export function part(keys: Key[], from: number, to: number): Key[] {
  if (!keys.length) return []
  const at = (t: number) => {
    const i = keys.findIndex((k) => k.t >= t)
    if (i < 0) return keys[keys.length - 1].v
    if (!i) return keys[0].v
    const a = keys[i - 1], b = keys[i]
    return a.v + ((b.v - a.v) * (t - a.t)) / (b.t - a.t)
  }
  const inside = keys.filter((k) => k.t > from && k.t < to).map((k) => ({ ...k, t: k.t - from }))
  const fix = (v: number) => Math.round(v * 1000) / 1000
  return [{ t: 0, v: fix(at(from)), e: 'linear' as const }, ...inside.filter((k) => k.t > 0), { t: Math.max(1, Math.round(to - from)), v: fix(at(to)), e: 'linear' as const }]
    .filter((k, i, all) => !i || k.t > all[i - 1].t)
}

const last = { ...USUAL, zoom: 100, sway: 100, split: 0, out: false }
/** After Effects calls this "convert audio to keyframes". */
async function dialog(_: Context) {
  const song = soundLayer(),
    clip = sequence().clips.find((c) => c.kind === 'video' && !c.muted)
  if (!song) throw Error(clip ? 'Detach the sound of the clip first, so there is a sound layer to follow.' : 'Add a song to an audio track first.')
  const t = target()
  if (t.locked) throw Error('This item is locked. Unlock it to edit.')
  if (t instanceof LayerTarget && layers.library.get(t.layer.assetId)?.kind === 'audio') throw Error('Select the picture, text or layer that should move, not the sound.')
  const whole = t.kind === 'master'
  await sheet('Move with the music', (body, close) => {
    body.append(
      el('p', whole ? 'Nothing is selected, so only the colors of the whole video can move. Select a clip, a layer or text to move it too.' : 'The selected item moves with the bass of the song. The result is keyframes, which you can still change.'),
      ...(whole ? [] : [
        slide('Zoom with each beat', last.zoom, 0, 500, 5, (v) => (last.zoom = v), '%'),
        check('Grow instead of shrink', last.out, (v) => (last.out = v)),
        slide('Movement', last.sway, 0, 500, 5, (v) => (last.sway = v), '%'),
      ]),
      ...(t instanceof CueTarget ? [] : [slide('3D glasses colors', last.split, 0, 300, 5, (v) => (last.split = v), '%')]),
      el('small', '100% is the strength most music videos use.'),
      button('Make it move', async () => {
        close()
        try {
          await apply(whole)
        } catch (e) {
          emit('error', String((e as Error)?.message ?? e))
        }
      }, true),
    )
  })
  async function apply(whole: boolean) {
    const file = layers.library.get(song!.assetId)!.file,
      speed = song!.speed ?? 1
    const bass = await job('Listening to the bass…', (j) => bassOf(file, song!.from, song!.to, j.signal, (d) => j.report(d)))
    if (!bass) return
    if (!bass.some((v) => v > 0)) throw Error('This sound has no bass to follow.')
    const m = movement(bass, speed, { zoom: ((USUAL.zoom * last.zoom) / 100) * (last.out ? -1 : 1), sway: (USUAL.sway * last.sway) / 100, split: (USUAL.split * last.split) / 100 })
    // Song time to the item's own clock.
    const start = t instanceof ClipTarget ? t.clip.at : t instanceof LayerTarget ? t.layer.start : t instanceof CueTarget ? t.cue.startMs : 0,
      from = t instanceof ClipTarget ? t.clip.from : t instanceof LayerTarget ? t.layer.from : 0,
      item = t instanceof ClipTarget ? t.clip : t instanceof LayerTarget ? t.layer : undefined,
      length = t instanceof ClipTarget ? t.clip.dur : t instanceof LayerTarget ? layerSpan(t.layer) : t instanceof CueTarget ? t.cue.endMs - t.cue.startMs : sequence().total
    const own = (keys: Key[]) => {
      const seen = new Set<number>()
      return part(keys, start - song!.start, start - song!.start + length).map((k) => ({ ...k, t: Math.round(item ? sourceAt(item, k.t) : k.t) })).filter((k) => !seen.has(k.t) && seen.add(k.t))
    }
    const base = { x: t.get('x'), y: t.get('y'), scale: t.get('scale') }
    t.change((look: Look) => {
      const k = (look.k ??= {})
      const put = (name: string, on: boolean, keys: () => Key[]) => {
        if (on) k[name] = keys().map((q) => ({ ...q, v: Math.max(PROPS[name].min, Math.min(PROPS[name].max, q.v)) }))
      }
      if (!whole) {
        put('scale', last.zoom > 0, () => scaled(own(m.scale), base.scale))
        put('x', last.sway > 0, () => around(own(m.x), base.x))
        put('y', last.sway > 0, () => around(own(m.y), base.y))
      }
      if (last.split > 0 && !(t instanceof CueTarget)) {
        ;(look.s ??= {}).splitWay = 'glasses'
        put('splitX', true, () => own(m.splitX))
        put('splitY', true, () => own(m.splitY))
      }
    })
    toast('It now moves with the music')
  }
}
extra.react = (c) => dialog(c)
