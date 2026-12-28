// How a beat edit is planned: a steady beat, the best place of the song, the best moments of the clips, and an
// order in which every shot hands something on to the next: the same place on the screen, colors, a movement.
import { sceneCuts } from './dsp'

export type Point = [x: number, y: number]
/** One small picture of a clip, 64 × 36 RGBA. */
export type Small = Uint8ClampedArray
export const W = 64, H = 36
/** What one small picture shows: where the eye goes (0 to 1), its average color, and how the picture moves. */
export interface Seen { point: Point; color: [number, number, number]; light: number; move: Point; change: number; cells: Float32Array }
export interface Shot {
  clip: number
  /** Part of the source in ms. */
  from: number
  to: number
  /** Where the eye is at the start and at the end. */
  first: Point
  last: Point
  in: [number, number, number]
  out: [number, number, number]
  move: Point
  lively: number
}

const luma = (d: Small, i: number) => (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) / 255
/** Looks at one picture, with the one before it when there is one. */
export function look(d: Small, before?: Small): Seen {
  const color: [number, number, number] = [0, 0, 0],
    cells = new Float32Array(96), grey = new Float32Array(W * H), old = before && new Float32Array(W * H)
  for (let y = 0, i = 0; y < H; y++)
    for (let x = 0; x < W; x++, i++) {
      const cell = (((y * 4) / H) | 0) * 8 + (x >> 3)
      grey[i] = luma(d, i * 4)
      if (old) old[i] = luma(before!, i * 4)
      for (let c = 0; c < 3; c++) {
        color[c] += d[i * 4 + c] / (255 * W * H)
        cells[cell * 3 + c] += d[i * 4 + c] / (72 * 255 * 24)
      }
    }
  // The shift of the whole picture that explains the change best.
  let move: Point = [0, 0], change = 0
  if (old) {
    const cost = (dx: number, dy: number) => {
      let s = 0
      for (let y = 4; y < H - 4; y += 2) for (let x = 5; x < W - 5; x += 2) s += Math.abs(grey[y * W + x] - old[(y - dy) * W + x - dx])
      return s / ((H - 8) * (W - 10) / 4)
    }
    const still = (change = cost(0, 0))
    let best = still * 0.9 - 0.002
    for (let dy = -4; dy <= 4; dy++) for (let dx = -5; dx <= 5; dx++) {
      const c = cost(dx, dy)
      if (c < best) (best = c), (move = [dx / W, dy / H])
    }
  }
  // Edges, strong colors and things that change draw the eye, a little more so near the middle.
  let sum = 0, px = 0, py = 0
  for (let y = 0; y < 9; y++)
    for (let x = 0; x < 16; x++) {
      let edge = 0, strong = 0, news = 0
      for (let j = y * 4; j < y * 4 + 4; j++)
        for (let k = x * 4; k < x * 4 + 4; k++) {
          const i = j * W + k
          edge += Math.abs(grey[i] - grey[k < W - 1 ? i + 1 : i - 1]) + Math.abs(grey[i] - grey[j < H - 1 ? i + W : i - W])
          strong += (Math.abs(d[i * 4] / 255 - color[0]) + Math.abs(d[i * 4 + 1] / 255 - color[1]) + Math.abs(d[i * 4 + 2] / 255 - color[2])) / 3
          if (old) news += Math.abs(grey[i] - old[i])
        }
      const u = (x + 0.5) / 16, v = (y + 0.5) / 9
      const w = ((edge + strong + news * 0.8) / 16 * Math.exp(-(((u - 0.5) / 0.42) ** 2 + ((v - 0.48) / 0.45) ** 2) * 0.5)) ** 3
      sum += w
      px += w * u
      py += w * v
    }
  return { point: sum > 1e-9 ? [px / sum, py / sum] : [0.5, 0.5], color, light: color[0] * 0.3 + color[1] * 0.59 + color[2] * 0.11, move, change, cells }
}

/** A song keeps its tempo, single found beats wobble. Returns times on an even grid when one fits. */
export function steady(times: number[]) {
  const n = times.length
  if (n < 8) return times
  const mx = (n - 1) / 2, my = times.reduce((a, b) => a + b, 0) / n
  let xy = 0, xx = 0
  times.forEach((t, i) => ((xy += (i - mx) * (t - my)), (xx += (i - mx) ** 2)))
  const step = xy / xx, first = my - step * mx, off = times.map((t, i) => Math.abs(t - first - i * step)).sort((a, b) => a - b)
  return off[Math.floor(n * 0.9)] < 45 ? times.map((_, i) => first + i * step) : times
}
const mark = (t: number, onset: ArrayLike<number>, hop: number) => {
  let m = 0
  for (let i = Math.max(0, Math.round(t / hop) - 4); i <= Math.min(onset.length - 1, Math.round(t / hop) + 4); i++) m = Math.max(m, onset[i])
  return m
}
/** A shot stays for about 0.6 s. Songs are often counted twice as fast as they feel. */
export const pace = (beat: number) => [1, 2, 4].reduce((a, b) => (Math.abs(Math.log((beat * b) / 620)) < Math.abs(Math.log((beat * a) / 620)) ? b : a))
/** Every `per`th beat, on the side with the stronger hits. */
export function thin(times: number[], per: number, onset: ArrayLike<number>, hop: number) {
  let best: number[] = times, top = -1
  for (let k = 0; k < per; k++) {
    const part = times.filter((_, i) => i % per === k), v = part.reduce((s, t) => s + mark(t, onset, hop), 0) / part.length
    if (v > top) (top = v), (best = part)
  }
  return best
}
/** The beat where the song opens up most, with `count` beats of music after it. `power` has one value per `hop` ms. */
export function bestStart(times: number[], power: ArrayLike<number>, hop: number, count: number) {
  const room = Math.max(0, times.length - 1 - count)
  const mean = (a: number, b: number) => {
    let s = 0, n = 0
    for (let i = Math.max(0, Math.round(a / hop)); i < Math.min(power.length, Math.round(b / hop)); i++) (s += power[i]), n++
    return n ? s / n : 0
  }
  let best = 0, top = -Infinity
  for (let i = 0; i <= room; i++) {
    const beat = times[i + 1] - times[i], end = times[Math.min(times.length - 1, i + count)]
    const after = mean(times[i], times[i] + beat * 8)
    const v = (i < 4 ? 0 : after - mean(times[i] - beat * 8, times[i] - beat * 0.2)) + 1.5 * mean(times[i], end)
      // The hit itself is on this beat and not on the next one.
      + (i < 4 ? 0 : 0.5 * (mean(times[i], times[i] + beat / 2) - mean(times[i] - beat / 2, times[i])))
    if (v > top) (top = v), (best = i)
  }
  return best
}

const gap = (a: number[], b: number[]) => Math.hypot(...a.map((x, i) => x - b[i]))
/** Every part of a clip that is about `need` ms long and has no cut inside. `picky` leaves out black and empty ones. */
export function moments(clip: number, seen: Seen[], fps: number, need: number, picky = true): Shot[] {
  const cuts = [0, ...sceneCuts(seen.map((s) => s.cells)), seen.length], out: Shot[] = [], step = 1000 / fps, long = Math.max(2, Math.round(need / step))
  for (let c = 0; c + 1 < cuts.length; c++) {
    // A picture beside a cut may still show the other shot.
    const a = cuts[c] + (c ? 1 : 0), b = cuts[c + 1] - (c + 2 < cuts.length ? 1 : 0), n = Math.min(long, b - a)
    if (n * step < need * 0.45) continue
    for (let i = a; i + n <= b; i += Math.max(1, Math.floor(n / 2))) {
      const part = seen.slice(i, i + n), light = part.reduce((s, p) => s + p.light, 0) / n
      const spread = Math.max(...part.map((p) => p.cells.reduce((s, x) => s + Math.abs(x - part[0].cells[0]), 0)))
      if (picky && (light < 0.015 || spread < 0.06)) continue
      const move = part.slice(1).reduce<Point>((m, p) => [m[0] + p.move[0], m[1] + p.move[1]], [0, 0])
      const change = part.slice(1).reduce((s, p) => s + p.change, 0) / Math.max(1, n - 1)
      out.push({
        clip, from: Math.round(i * step), to: Math.round((i + n) * step), first: part[0].point, last: part[n - 1].point, in: part[0].color, out: part[n - 1].color, move,
        lively: Math.min(1, change * 9) + Math.min(0.5, light) + 0.25 * Math.min(1, spread) - (n < long ? 0.2 : 0),
      })
    }
  }
  return out
}
/** How badly `b` follows `a`. */
export function strain(a: Shot, b: Shot) {
  const pull = Math.hypot(...a.move) * Math.hypot(...b.move)
  const against = pull > 0.002 ? (1 - (a.move[0] * b.move[0] + a.move[1] * b.move[1]) / pull) / 2 : 0.25
  return 1.6 * gap(a.last, b.first) + 0.9 * gap(a.out, b.in) + 0.35 * against + (a.clip === b.clip ? (Math.abs(b.from - a.to) < 1500 || Math.abs(a.from - b.from) < 1500 ? 1 : 0.15) : 0)
}
/** `count` shots: the liveliest parts of all clips in turn, none twice before all were used. */
export function choose(found: Shot[][], count: number): Shot[] {
  const lists = found.map((l) => [...l].sort((a, b) => b.lively - a.lively)).filter((l) => l.length)
  if (!lists.length) return []
  const out: Shot[] = [], used = new Set<Shot>()
  for (const overlap of [false, true])
    for (let more = true; more && out.length < count; ) {
      more = false
      for (const l of lists) {
        const s = l.find((s) => !used.has(s) && (overlap || !out.some((o) => o.clip === s.clip && o.from < s.to && o.to > s.from)))
        if (!s || out.length >= count) continue
        used.add(s)
        out.push(s)
        more = true
      }
    }
  for (let i = 0; out.length < count; i++) out.push(out[i])
  return out
}
/** Puts shots into an order in which each one leads into the next. */
export function chain(shots: Shot[], first?: Shot): Shot[] {
  const left = [...shots], out = left.splice(first ? left.indexOf(first) : left.reduce((b, s, i) => (s.lively > left[b].lively ? i : b), 0), 1)
  while (left.length) {
    const last = out[out.length - 1]
    let at = 0, low = Infinity
    left.forEach((s, i) => {
      const c = strain(last, s)
      if (c < low) (low = c), (at = i)
    })
    out.push(...left.splice(at, 1))
  }
  // Moving single shots repairs the bad links that are left over at the end.
  const link = (a?: Shot, b?: Shot) => (a && b ? strain(a, b) : 0)
  for (let pass = 0; pass < 3; pass++)
    for (let i = 1; i < out.length; i++) {
      const s = out[i], gain = link(out[i - 1], s) + link(s, out[i + 1]) - link(out[i - 1], out[i + 1])
      let best = 1e-6, to = -1
      const rest = out.filter((_, k) => k !== i)
      for (let j = 1; j <= rest.length; j++) {
        const g = gain - (link(rest[j - 1], s) + link(s, rest[j]) - link(rest[j - 1], rest[j]))
        if (g > best) (best = g), (to = j)
      }
      if (to >= 0) (rest.splice(to, 0, s), out.splice(0, out.length, ...rest))
    }
  return out
}
/** The camera move into each shot: along with what moves, otherwise from the old point of interest to the new one. */
export function ways(shots: Shot[], strong: (i: number) => boolean): string[] {
  const out: string[] = [], calm = ['in', 'turn', 'out', 'in', 'back']
  let turn = 0
  shots.forEach((s, i) => {
    const a = shots[i - 1]
    let way = ''
    const along = (x: number, y: number) => (Math.abs(x) >= Math.abs(y) ? (x < 0 ? 'left' : 'right') : y < 0 ? 'up' : 'down')
    if (!a || strong(i)) way = 'in'
    else {
      const x = a.move[0] + s.move[0], y = a.move[1] + s.move[1], dx = s.first[0] - a.last[0], dy = s.first[1] - a.last[1]
      if (Math.hypot(x, y) > 0.16) way = along(x, y)
      else if (Math.hypot(dx, dy) > 0.16) way = along(dx, dy)
      else way = calm[turn++ % calm.length]
    }
    if (out[i - 1] === way && out[i - 2] === way) way = calm[turn++ % calm.length] === way ? 'out' : calm[(turn - 1) % calm.length]
    out.push(way)
  })
  return out
}
/** The strongest beats, at least four apart. `onset` has one value per `hop` ms. */
export function strongest(times: number[], onset: ArrayLike<number>, hop: number): number[] {
  const at = times.map((t) => mark(t, onset, hop))
  const out: number[] = []
  for (const i of at.map((_, i) => i).sort((a, b) => at[b] - at[a])) if (out.length < times.length / 8 && out.every((o) => Math.abs(o - i) >= 4)) out.push(i)
  return out.sort((a, b) => a - b)
}
/** Where the strongest sudden sound starts, as a step in `db` (one value per `hop` ms), or -1 when nothing stands out. */
export function hit(db: ArrayLike<number>, hop: number): number {
  let best = 9, at = -1
  const back = Math.round(200 / hop), wide = Math.max(1, Math.round(40 / hop))
  for (let i = 1; i + wide <= db.length; i++) {
    let top = -120
    for (let k = i; k < i + wide; k++) top = Math.max(top, db[k])
    if (top < -30) continue
    const before = Array.from({ length: Math.min(back, i) }, (_, k) => Math.max(-60, db[i - 1 - k])).sort((a, b) => a - b), rise = top - before[before.length >> 1]
    // Loud hits count for more than soft ones that come out of silence.
    const worth = Math.min(rise, 30) + (top + 30) * 0.5
    if (rise > 9 && worth > best) (best = worth), (at = i)
  }
  if (at < 0) return -1
  // Back to the step where it really begins.
  while (at > 0 && at + 1 < db.length && db[at] - db[at - 1] < 3 && db[at + 1] > db[at] + 3) at++
  return at
}
/** A color for a light that belongs to two shots: their mean, as bright as it gets and a little towards white. */
export function lightOf(a: number[], b: number[]): string {
  const mean = a.map((v, i) => (v + b[i]) / 2), low = Math.min(...mean), top = Math.max(1e-6, Math.max(...mean) - low * 0.7)
  return '#' + mean.map((v) => Math.round(Math.min(1, 0.3 + 0.7 * ((v - low * 0.7) / top)) * 255).toString(16).padStart(2, '0')).join('')
}
/** The order with a calm and rather dark shot in front, so that a title on it can be read. */
export function opening(shots: Shot[]): Shot[] {
  const light = (s: Shot) => Math.max(...s.in) + Math.hypot(...s.move) * 0.5, first = shots.reduce((b, s) => (light(s) < light(b) - 0.02 ? s : b), shots[0])
  return chain(shots, first)
}
