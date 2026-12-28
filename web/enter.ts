// The layers of cuts in which the next shot reaches into the old one: its character walks in before the picture behind
// it changes, or the whole shot opens inside an eye.
import type { Layer } from './layers'
import { interpolate, value, type Key, type Look } from './look'

/** How long the next character is there before its shot. */
export const LEAD = 320
/** Footage has to go on, but hardly: the slowest speed there is. */
const SLOW = 0.1
const keys = (from: number, ms: number, list: [number, number, Key['e']?][]): Key[] => list.map(([u, v, e = 'linear']) => ({ t: Math.round(from + ms * SLOW * u), v: Math.round(v * 100) / 100, e }))
/** How much of each edge of the picture a character is cut off by, 0 to 1. `alpha` is its mask, one value for each pixel. */
export function cropped(alpha: ArrayLike<number>, w: number, h: number) {
  const part = (n: number, at: (i: number) => number) => Array.from({ length: n }, (_, i) => (alpha[at(i)] > 127 ? 1 : 0)).reduce<number>((a, b) => a + b, 0) / n
  return { top: part(w, (i) => i), bottom: part(w, (i) => (h - 1) * w + i), left: part(h, (i) => i * w), right: part(h, (i) => i * w + w - 1) }
}
/** A character must not show an edge where the picture ended. Keeps the wish when that works, else takes a way that does. */
export function wayFor(edges: ReturnType<typeof cropped>, wish = 'up') {
  // What becomes visible on the way: who rises from below shows the upper edge.
  const shows = { up: edges.top, right: edges.right, left: edges.left, down: edges.bottom } as Record<string, number>
  if (wish === 'near' || (shows[wish] ?? 1) < 0.06) return wish
  return ['up', 'right', 'left', 'down'].find((w) => shows[w] < 0.06) ?? 'near'
}
/** Everything as it is at one moment, without its movement. */
function held(look: Look | null | undefined, t: number): Look {
  const out: Look = { v: { ...look?.v }, s: { ...look?.s }, k: {} }
  for (const [name, list] of Object.entries(look?.k ?? {})) if (name !== 'speed') out.v![name] = interpolate(list, t)
  return out
}
/** The character of a shot, on its way to the place where the shot finds it. `sub` lies over that shot. */
export function leadLayer(sub: Layer, kind: string, ms = LEAD): Layer {
  const way = kind.replace('flow-lead-', ''), from = sub.from, look = held(sub.look, from),
    x = value(sub.look, 'x', from, sub.x), y = value(sub.look, 'y', from, sub.y), size = value(sub.look, 'scale', from),
    side = { up: [0, 105], down: [0, -105], left: [105, 0], right: [-105, 0], near: [0, 0] }[way] ?? [0, 0]
  delete look.s!.shot
  for (const name of ['x', 'y', 'scale', 'fadeIn', 'fadeOut']) delete look.v![name]
  // Fast at first, then it settles: at the cut it stands exactly where the next shot begins.
  const path = (off: number, base: number): [number, number, Key['e']?][] => [[0, base + off], [0.45, base + off * 0.2], [0.75, base + off * 0.04], [1, base]]
  if (side[0]) look.k!.x = keys(from, ms, path(side[0], x))
  if (side[1]) look.k!.y = keys(from, ms, path(side[1], y))
  look.k!.scale = keys(from, ms, way === 'near' ? [[0, size * 2.6], [0.4, size * 1.35], [0.75, size * 1.05], [1, size]] : [[0, size * 1.16], [0.75, size * 1.02], [1, size]])
  if (way === 'near') {
    // Out of focus while it passes the lens. A slow fade would show both pictures through each other.
    const soft = value(sub.look, 'blur', from)
    delete look.v!.blur
    look.k!.blur = keys(from, ms, [[0, soft + 42], [0.4, soft + 12], [0.75, soft]])
    look.k!.opacity = keys(from, ms, [[0, 0], [0.14, 100]])
  }
  return { ...structuredClone(sub), id: crypto.randomUUID(), name: 'Enters first', start: Math.round(sub.start - ms), from, to: Math.round(from + ms * SLOW), speed: SLOW, gain: 0, fade: 0, x, y, look }
}
/** The next shot in a round opening that grows out of a point of the old shot. `focus` is that point in percent. */
export function windowLayer(whole: Layer, focus: [number, number], ms = LEAD): Layer {
  const from = whole.from, look = held(whole.look, from), off = [focus[0] - 50, focus[1] - 50], size = value(whole.look, 'scale', from),
    x = value(whole.look, 'x', from, whole.x), y = value(whole.look, 'y', from, whole.y), big = size * (1.12 + Math.max(Math.abs(off[0]), Math.abs(off[1])) / 45)
  for (const name of ['x', 'y', 'scale', 'fadeIn', 'fadeOut']) delete look.v![name]
  for (const name of ['shot', 'cut', 'trans']) delete look.s![name]
  delete look.v!.cutFrom
  // The old shot carries its point to the middle with the square of the time.
  const bend = [0, 0.2, 0.4, 0.6, 0.8, 1], move = (o: number, base: number) => keys(from, ms, bend.map((u) => [u, base + o * (1 - u * u)]))
  Object.assign(look.s!, { mask: 'ellipse' })
  Object.assign(look.v!, { maskX: 50, maskY: 50, maskFeather: 14 })
  Object.assign(look.k!, { x: move(off[0], x), y: move(off[1], y), scale: keys(from, ms, [[0, big], [0.55, size + (big - size) * 0.55], [1, size, 'out']]) })
  const wide = [0.5, 2, 7, 24, 78, 230], ratio = 16 / 9
  look.k!.maskW = keys(from, ms, bend.map((u, i) => [u, wide[i]]))
  look.k!.maskH = keys(from, ms, bend.map((u, i) => [u, Math.min(300, wide[i] * ratio)]))
  return { ...structuredClone(whole), id: crypto.randomUUID(), name: 'Opens in the eye', start: Math.round(whole.start - ms), from, to: Math.round(from + ms * SLOW), speed: SLOW, gain: 0, fade: 0, x, y, look }
}
/** A thing that flies into the lens at each cut and comes out of it in the next shot. `cuts` are times on the timeline. */
export function throughLens(t: Layer, cuts: number[], ms = 260): Look {
  const look = structuredClone(t.look ?? {}), pace = t.speed ?? 1, had = (name: string, base: number, at: number) => value(t.look, name, at, base)
  look.k ??= {}
  const spans = cuts.map((c) => { const mid = t.from + (c - t.start) * pace; return { mid, a: Math.max(t.from, mid - ms * pace), b: Math.min(t.to, mid + ms * 1.25 * pace) } })
  // Turning goes on in the same direction, so it lands as it stood before.
  const put = (name: string, base: number, at: (s: (typeof spans)[number], i: number) => [number, number, Key['e']?][]) => {
    const fresh = spans.flatMap((s, i) => at(s, i)).map(([q, v, e = 'linear']): Key => ({ t: Math.round(q), v: Math.round(v * 100) / 100, e }))
    const old = (look.k![name] ?? []).filter((k) => !spans.some((s) => k.t > s.a && k.t < s.b))
    const list = [...(old.length ? old : [{ t: Math.round(t.from), v: had(name, base, t.from), e: 'linear' as const }]), ...fresh].sort((x, y) => x.t - y.t)
    look.k![name] = list.filter((k, i) => !i || k.t > list[i - 1].t)
  }
  put('scale', 100, ({ a, mid, b }) => { const p = had('scale', 100, a), q = had('scale', 100, b), big = (n: number) => Math.min(1000, n); return [[a, p, 'in'], [mid, big(Math.max(p, q) * 8), 'out'], [b, q]] })
  for (const [name, base] of [['x', t.x], ['y', t.y]] as const) put(name, base, ({ a, mid, b }) => [[a, had(name, base, a), 'in'], [mid, 50, 'out'], [b, had(name, base, b)]])
  put('blur', 0, ({ a, mid, b }) => { const p = had('blur', 0, a), q = had('blur', 0, b); return [[a, p, 'in'], [mid, 32, 'out'], [b, q]] })
  // The turn that was made in earlier cuts stays, a whole turn looks the same.
  const turned = (i: number) => i * 360
  look.k.rotation = (look.k.rotation ?? []).map((k) => ({ ...k, v: k.v + turned(spans.filter((s) => k.t >= s.b).length) }))
  if (!look.k.rotation.length) delete look.k.rotation
  put('rotation', 0, ({ a, mid, b }, i) => { const p = had('rotation', 0, a) + turned(i), q = had('rotation', 0, b) + turned(i + 1); return [[a, p, 'in'], [mid, (p + q) / 2, 'out'], [b, q]] })
  return look
}
/** Faint copies that follow a moving thing a moment later. */
export function trail(t: Layer, many = 3, gap = 16): Layer[] {
  return Array.from({ length: many }, (_, i) => {
    const n = many - i, look = structuredClone(t.look ?? {}), soft = 3 + n * 3
    if (look.k?.blur?.length) look.k.blur = look.k.blur.map((k) => ({ ...k, v: Math.min(100, k.v + soft) }))
    else (look.v ??= {}).blur = Math.min(100, (look.v?.blur ?? 0) + soft)
    ;(look.s ??= {}).blend = 'lighter'
    return { ...structuredClone(t), id: crypto.randomUUID(), name: 'Trail', start: Math.round(t.start + n * gap), opacity: t.opacity * (0.36 - n * 0.06), gain: 0, look }
  })
}
