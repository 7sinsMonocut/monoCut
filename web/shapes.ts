// Shapes of speed ramps, as pure functions.
import type { Ease, Key } from './look'
import { Warp } from './warp'

/** Moments between 0 and 1 of the item, each with a speed compared to the others. */
type Shape = [number, number, Ease?][]
export const RAMPS: [string, string, Shape][] = [
  ['Slow middle', 'Fast, then slow motion, then fast again', [[0, 2.4], [0.28, 2.4], [0.42, 0.4], [0.62, 0.4], [0.78, 2.4], [1, 2.4]]],
  ['Fast middle', 'Slow, a quick jump forward, slow again', [[0, 0.5], [0.36, 0.5], [0.5, 4], [0.64, 0.5], [1, 0.5]]],
  ['Slow down', 'Starts fast and lands in slow motion', [[0, 3], [0.25, 3], [0.55, 0.45], [1, 0.45]]],
  ['Speed up', 'Slow motion that takes off', [[0, 0.45], [0.45, 0.45], [0.75, 3], [1, 3]]],
  ['Montage', 'Two quick jumps with slow parts between', [[0, 0.6], [0.2, 3], [0.36, 0.5], [0.52, 3], [0.68, 0.5], [0.84, 3], [1, 0.6]]],
]
/** Keys that play `from` to `to` with this shape in the time an even speed would need. */
export function shaped(shape: Shape, from: number, to: number): Key[] {
  // Speed is made for the timeline, keys live in the source: walk along to find where each moment is.
  const fine = 400,
    at = (u: number) => {
      const i = Math.max(1, shape.findIndex((p) => p[0] >= u)),
        [a, b] = [shape[i - 1], shape[i]],
        x = (u - a[0]) / (b[0] - a[0])
      return a[1] + (b[1] - a[1]) * x * x * (3 - 2 * x)
    }
  const way = [0]
  for (let i = 0; i < fine; i++) way.push(way[i] + at((i + 0.5) / fine) / fine)
  const keys = shape.map(([u, v, e]): Key => ({ t: Math.round(from + ((to - from) * way[Math.round(u * fine)]) / way[fine]), v: (v / way[fine]) * 100, e: e ?? 'smooth' }))
  // The last bit of difference goes into the speeds.
  for (let i = 0; i < 6; i++) {
    const off = new Warp(keys, from, to, 1).length / (to - from)
    for (const k of keys) k.v = Math.max(10, Math.min(800, k.v * off))
  }
  return keys.filter((k, i) => !i || k.t > keys[i - 1].t)
}
/** A burst of speed at each mark and slow motion after it. Every mark keeps its frame. */
export function pulses(marks: number[], from: number, to: number, burst: number): Key[] {
  const keys: Key[] = []
  const stops = [from, ...marks.filter((m) => m > from + 80 && m < to - 80), to]
  stops.slice(1).forEach((b, i) => {
    const a = stops[i],
      make = (low: number): Key[] => [
        { t: Math.round(a), v: burst, e: 'smooth' },
        { t: Math.round(a + (b - a) * 0.6), v: low, e: 'linear' },
        { t: Math.round(a + (b - a) * 0.82), v: low, e: 'in' },
      ]
    let lo = 10,
      hi = 100
    for (let k = 0; k < 24; k++) {
      const mid = (lo + hi) / 2
      if (new Warp([...make(mid), { t: Math.round(b), v: burst }], a, b, 1).length > b - a) lo = mid
      else hi = mid
    }
    keys.push(...make((lo + hi) / 2))
  })
  keys.push({ t: Math.round(to), v: burst, e: 'smooth' })
  return keys.filter((k, i) => !i || k.t > keys[i - 1].t)
}
