// Speed ramps: keyframes for the speed in percent, at positions of the source. src/warp.rs holds
// the same arithmetic, because both sides have to agree on every length.
import { interpolate, type Key, type Look } from './look'

/** A part of a source that plays on the timeline. */
export interface Timed {
  from: number
  to: number
  speed?: number
  look?: Look | null
}
export class Warp {
  private step: number
  private at: Float64Array
  constructor(keys: Key[], private from: number, to: number, speed: number) {
    const length = Math.max(1, to - from),
      n = Math.ceil(length / Math.max(4, length / 20000))
    this.step = length / n
    this.at = new Float64Array(n + 1)
    let sum = 0
    for (let i = 0; i < n; i++) {
      const rate = (speed * interpolate(keys, from + (i + 0.5) * this.step)) / 100
      sum += this.step / Math.max(0.05, Math.min(16, rate))
      this.at[i + 1] = sum
    }
  }
  get length() {
    return this.at[this.at.length - 1]
  }
  /** Timeline milliseconds from the start to a source position. The speed at an edge goes on outside. */
  time(source: number) {
    const x = (source - this.from) / this.step,
      i = Math.max(0, Math.min(this.at.length - 2, Math.floor(x)))
    return this.at[i] + (x - i) * (this.at[i + 1] - this.at[i])
  }
  private cell(time: number) {
    let lo = 0,
      hi = this.at.length - 1
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (this.at[mid] <= time) lo = mid
      else hi = mid
    }
    return lo
  }
  /** Source position after some timeline milliseconds. */
  source(time: number) {
    const i = this.cell(time)
    return this.from + (i + (time - this.at[i]) / (this.at[i + 1] - this.at[i])) * this.step
  }
  rate(time: number) {
    const i = this.cell(time)
    return this.step / (this.at[i + 1] - this.at[i])
  }
}
const recent = new Map<string, Warp>()
/** The ramp of an item, or undefined at an even speed. */
export function warpOf(t: Timed): Warp | undefined {
  const still = t.look?.v?.speed,
    keys = t.look?.k?.speed?.length ? t.look.k.speed : still === undefined ? undefined : [{ t: 0, v: still }]
  if (!keys) return
  let id = `${t.from} ${t.to} ${t.speed ?? 1}`
  for (const k of keys) id += ` ${k.t} ${k.v} ${k.h ?? k.e ?? ''}`
  let found = recent.get(id)
  if (!found) {
    if (recent.size >= 64) recent.delete(recent.keys().next().value!)
    recent.set(id, (found = new Warp(keys, t.from, t.to, t.speed ?? 1)))
  }
  return found
}
/** Length on the timeline. */
export function spanOf(t: Timed) {
  const w = warpOf(t)
  return Math.max(1, Math.round(w ? Math.round(w.length * 1e4) / 1e4 : (t.to - t.from) / (t.speed ?? 1)))
}
/** Source position after `ms` on the timeline, counted from the start of the item. */
export const sourceAt = (t: Timed, ms: number) => warpOf(t)?.source(ms) ?? t.from + ms * (t.speed ?? 1)
/** Timeline milliseconds from the start of the item to a source position. */
export const timeOf = (t: Timed, source: number) => warpOf(t)?.time(source) ?? (source - t.from) / (t.speed ?? 1)
export const rateAt = (t: Timed, ms: number) => warpOf(t)?.rate(ms) ?? t.speed ?? 1
