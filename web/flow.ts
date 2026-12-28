// Flow cuts: one camera move that runs through a cut. The old shot gathers speed, the new one arrives with the
// same speed and settles, and the cut lies exactly in the middle, where the picture moves fastest.
import { text, value, type Look } from './look'
import { only, type Stack } from './stylize'
import type { SeqClip } from './draw'
import { sourceAt } from './warp'

/** Where the camera is: sideways and down in shares of the frame, size as a logarithm, turn in degrees. */
interface Pose { x: number; y: number; zoom: number; turn: number }
export const isFlow = (kind: string) => kind.startsWith('flow-')
/** The time the shutter is open. The same for every frame rate, so preview and export agree. */
export const SHUTTER = 30
const FAR = 0.62

/** `t` is 0 far from the cut and 1 at the cut. `after` is the side of the new shot. */
export function flowPose(way: string, after: boolean, t: number, power: number, own: [number, number], other: [number, number]): Pose {
  const s = Math.sign(t) * Math.abs(t) ** 3 * power,
    side = after ? -1 : 1,
    pose: Pose = { x: 0, y: 0, zoom: 0, turn: 0 }
  if (way === 'left') pose.x = -FAR * s * side
  if (way === 'right') pose.x = FAR * s * side
  if (way === 'up') pose.y = -FAR * s * side
  if (way === 'down') pose.y = FAR * s * side
  if (way === 'in') pose.zoom = 0.85 * s * side
  if (way === 'out') pose.zoom = -0.85 * s * side
  if (way === 'near') pose.zoom = 0.5 * s * side
  if (way === 'through' && !after) pose.zoom = 1.5 * s
  if (way === 'ember') pose.zoom = 0.16 * s * side
  if (way === 'turn' || way === 'back') (pose.turn = 55 * s * side * (way === 'turn' ? 1 : -1)), (pose.zoom = 0.3 * Math.abs(s))
  // A picture that gets smaller shows its mirrored edges, so that side of the move is shorter.
  if (pose.zoom < 0) pose.zoom *= 0.55
  // Both points of interest meet half way, so the eye finds the new one where it left the old one.
  const meet = Math.max(0, Math.min(1, t)) ** 2
  pose.x += ((other[0] - own[0]) / 2) * meet
  pose.y += ((other[1] - own[1]) / 2) * meet
  return pose
}
/** The camera as an effect on a whole picture, blurred by its own movement. */
export function flowStack(way: string, after: boolean, at: (ms: number) => number, power: number, own: [number, number], other: [number, number]): Stack {
  const a = flowPose(way, after, at(-SHUTTER / 2), power, own, other),
    b = flowPose(way, after, at(SHUTTER / 2), power, own, other)
  return only('travel', {
    mx: own[0] * 100 + 50, my: own[1] * 100 + 50, x: a.x * 100, y: a.y * 100, zoom: a.zoom * 100, turn: a.turn, x2: b.x * 100, y2: b.y * 100, zoom2: b.zoom * 100, turn2: b.turn,
  })
}
/** The next character is already there before the picture behind it changes, see lead.ts. */
export const isLead = (kind: string) => kind.startsWith('flow-lead-')
/** The next shot opens inside the point of interest of the old one. */
export const isThrough = (kind: string) => kind === 'flow-through'
/** Everything a flow cut does to one picture. `under` leaves alone what stands in front of the shot. */
export type Pass = Stack & { under?: true }
export function flowPass(kind: string, after: boolean, at: (ms: number) => number, power: number, own: [number, number], other: [number, number]): Pass | undefined {
  const way = kind.slice(5)
  if (isLead(kind)) {
    const to = way.slice(5)
    return after ? { ...flowStack(to, true, at, power * 0.6, [0, 0], [0, 0]), under: true } : flowStack(to, false, at, power * 0.6, own, own)
  }
  // The opening ends exactly in the new shot, so there is nothing left to do after the cut.
  if (isThrough(kind)) return after ? undefined : flowStack(way, false, at, power, own, [-own[0], -own[1]])
  const move = flowStack(way, after, at, power, own, other)
  if (way !== 'ember') return move
  const t = Math.max(0, Math.min(1, at(0))), dark = t * t * (3 - 2 * t), meet = t * t,
    [x, y] = [0, 1].map((i) => (own[i] + ((other[i] - own[i]) / 2) * meet) * 100 + 50)
  return { steps: [...move.steps, ...only('ember', { x, y, power: Math.min(100, 118 * dark), reach: 30, level: 52, bloom: 90 }).steps], room: 0 }
}
type Shot = Pick<SeqClip, 'at' | 'dur' | 'from' | 'to' | 'speed' | 'look'>
/** Where the point of interest is when the shot comes in, or when it leaves. */
const focus = (c: Shot, leaving: boolean) => focusAt(c, leaving ? c.to : c.from)
const focusAt = (c: Shot, t: number): [number, number] => {
  return [value(c.look, 'focusX', t) / 100 - 0.5, value(c.look, 'focusY', t) / 100 - 0.5]
}
/** How long the old shot goes on under the new one. A flow cut needs nothing of that. */
export const tailOf = (next: Shot | undefined) => (next && text(next.look, 'trans') && !isFlow(text(next.look, 'trans')) ? Math.min(value(next.look, 'transMs', 0), next.dur) : 0)
/** The move at a moment, or nothing between the cuts. */
export function flowAt(clips: Shot[], i: number, ms: number): Pass | undefined {
  const c = clips[i],
    next = clips[i + 1]
  if (!c) return
  const half = (a: Shot | undefined, b: Shot) => Math.min(value(b.look, 'transMs', 0) / 2, b.dur * 0.6, a ? a.dur * 0.6 : Infinity)
  const run = (a: Shot | undefined, b: Shot, after: boolean) => {
    const kind = text(b.look, 'trans')
    if (!isFlow(kind)) return
    const h = half(a, b), far = Math.abs(ms - b.at)
    if (far >= h || (!a && !after)) return
    const into = focus(b, false), from = a ? focus(a, true) : into, own = after ? into : from, other = after ? from : into
    return flowPass(kind, after, (d) => 1 - (after ? ms + d - b.at : b.at - ms - d) / h, value(b.look, 'transPower', 0) / 100, own, other)
  }
  // The nearer cut wins when shots are very short.
  const before = run(clips[i - 1], c, true),
    ahead = next && run(c, next, false)
  return before && ahead ? (ms - c.at < next.at - ms ? before : ahead) : (before ?? ahead)
}
/** A light that starts on the point of interest of one shot, crosses the cut, and goes out on that of the next. */
export function lightAt(clips: Shot[], i: number, ms: number): Stack | undefined {
  const c = clips[i], next = clips[i + 1]
  if (!c) return
  for (const [a, b] of [[clips[i - 1], c], [c, next]] as [Shot | undefined, Shot | undefined][]) {
    const power = b && isFlow(text(b.look, 'trans')) ? value(b.look, 'transGlow', 0) : 0
    if (!a || !b || !power) continue
    const after = c === b, half = Math.min(value(b.look, 'transMs', 0) * 0.9, a.dur * 0.7, b.dur * 0.7), t = 1 - Math.abs(ms - b.at) / half
    if (t <= 0) continue
    const own = focusAt(c, sourceAt(c, ms - c.at)), one = focus(a, true), two = focus(b, false), meet = Math.min(1, t * 1.2) ** 2,
      [x, y] = [0, 1].map((k) => own[k] + ((one[k] + two[k]) / 2 - own[k]) * meet), glow = t * t * (3 - 2 * t)
    return only('spark', { x: x * 100 + 50, y: y * 100 + 50, power: power * glow, reach: 20 + 30 * glow, streak: 60 + 120 * glow, flick: 8 }, { ink: text(b.look, 'transInk') || '#5ab4ff' })
  }
}
