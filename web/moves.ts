// Animations that belong to an item: how it comes in, how it leaves and what it does in between.
// They hang on its start and end, so trimming keeps them whole. To add one, write one entry.
import type { Look, Prop } from './look'

export interface Pose {
  /** Shift in frame widths and frame heights. */
  x: number
  y: number
  /** Size sideways and up. */
  w: number
  h: number
  /** Degrees. */
  turn: number
  alpha: number
}
const rest = (): Pose => ({ x: 0, y: 0, w: 1, h: 1, turn: 0, alpha: 1 })
type Move = [name: string, about: string, at: (u: number, k: number) => Partial<Pose>]
const out3 = (u: number) => 1 - (1 - u) ** 3,
  in3 = (u: number) => u ** 3,
  over = (u: number) => 1 + 2.70158 * (u - 1) ** 3 + 1.70158 * (u - 1) ** 2,
  spring = (u: number) => (u >= 1 ? 1 : 1 - Math.exp(-6 * u) * Math.cos(u * 15)),
  fall = (u: number) => {
    const n = 7.5625, d = 2.75
    if (u < 1 / d) return n * u * u
    if (u < 2 / d) return n * (u -= 1.5 / d) * u + 0.75
    if (u < 2.5 / d) return n * (u -= 2.25 / d) * u + 0.9375
    return n * (u -= 2.625 / d) * u + 0.984375
  },
  soon = (u: number) => Math.min(1, u * 2.5)
const grow = (s: number): Partial<Pose> => ({ w: Math.max(0, s), h: Math.max(0, s) })

/** `u` runs from 0 (not there) to 1 (in place), `k` is the strength, 1 as usual. Leaving runs them backwards. */
export const ENTER: Record<string, Move> = {
  fade: ['Fade', 'Becomes visible', (u) => ({ alpha: u })],
  pop: ['Pop', 'Jumps up a little too large', (u, k) => ({ ...grow(1 - (1 - over(u)) * Math.min(1, 0.6 * k)), alpha: soon(u) })],
  grow: ['Grow', 'From nothing to full size', (u) => grow(out3(u))],
  shrink: ['Fall into place', 'From large to its size', (u, k) => ({ ...grow(1 + (1 - out3(u)) * 1.2 * k), alpha: soon(u) })],
  slam: ['Slam', 'Hits the screen hard', (u, k) => ({ ...grow(1 + (1 - Math.min(1, u * 2)) ** 2 * 3 * k), x: u > 0.5 ? Math.sin(u * 90) * (1 - u) * 0.02 * k : 0, y: u > 0.5 ? Math.cos(u * 110) * (1 - u) * 0.03 * k : 0, alpha: soon(u) })],
  snap: ['Snap zoom', 'Shoots back to its size, for beats', (u, k) => grow(1 + (1 - u) ** 5 * 0.45 * k)],
  tip: ['Tip in', 'Turned and large, then straight', (u, k) => ({ ...grow(1 + (1 - out3(u)) * 0.35 * k), turn: (1 - out3(u)) * 9 * k, alpha: soon(u) })],
  left: ['From the left', 'Slides in from outside', (u) => ({ x: -(1 - out3(u)) * 1.1 })],
  right: ['From the right', 'Slides in from outside', (u) => ({ x: (1 - out3(u)) * 1.1 })],
  top: ['From above', 'Slides in from outside', (u) => ({ y: -(1 - out3(u)) * 1.1 })],
  bottom: ['From below', 'Slides in from outside', (u) => ({ y: (1 - out3(u)) * 1.1 })],
  rise: ['Rise', 'A short way up', (u, k) => ({ y: (1 - out3(u)) * 0.08 * k, alpha: u })],
  sink: ['Sink', 'A short way down', (u, k) => ({ y: -(1 - out3(u)) * 0.08 * k, alpha: u })],
  drop: ['Drop and bounce', 'Falls from above and bounces', (u) => ({ y: -(1 - fall(u)) * 1.1 })],
  spring: ['Spring', 'Swings into its size', (u, k) => ({ ...grow(1 - (1 - spring(u)) * Math.min(1, 0.9 * k)), alpha: soon(u) })],
  whip: ['Whip', 'Shoots in and overshoots', (u) => ({ x: -(1 - over(u)) * 1.1, turn: (1 - out3(u)) * -8 })],
  spin: ['Spin', 'Turns while it grows', (u, k) => ({ ...grow(out3(u)), turn: -(1 - out3(u)) * 360 * k, alpha: soon(u) })],
  roll: ['Roll', 'Rolls in like a wheel', (u, k) => ({ x: -(1 - out3(u)) * 1.1, turn: -(1 - out3(u)) * 540 * k })],
  swing: ['Swing', 'Hangs and settles', (u, k) => ({ turn: (1 - spring(u)) * 35 * k, alpha: soon(u) })],
  flip: ['Turn around', 'Like a card', (u) => ({ w: Math.max(0.01, Math.sin((u * Math.PI) / 2)), alpha: soon(u) })],
  fold: ['Fold open', 'From a line to its height', (u) => ({ h: Math.max(0.01, out3(u)) })],
  stretch: ['Stretch', 'Like rubber', (u, k) => ({ w: 1 + (1 - spring(u)) * 0.7 * k, h: 1 - (1 - spring(u)) * Math.min(0.95, 0.6 * k), alpha: soon(u) })],
  blink: ['Blink', 'Flickers on like a lamp', (u) => ({ alpha: u >= 1 ? 1 : [0, 0.8, 0.1, 0.9, 0.2, 0.3, 1, 0.5][Math.floor(u * 8)] })],
  far: ['From far away', 'Comes closer slowly', (u, k) => ({ ...grow(1 - (1 - (1 - (1 - u) ** 2)) * Math.min(0.95, 0.35 * k)), alpha: Math.min(1, u * 1.5) })],
}
const wave = (u: number) => Math.sin(u * Math.PI * 2),
  jitter = (u: number, n: number) => Math.sin(u * 127.1 + n * 31.7) * 0.6 + Math.sin(u * 311.7 + n * 12.9) * 0.4
/** `u` counts periods, `k` is the strength. */
export const LOOP: Record<string, Move> = {
  float: ['Float', 'Up and down', (u, k) => ({ y: wave(u) * 0.018 * k })],
  drift: ['Drift', 'Wanders without a pattern', (u, k) => ({ x: (wave(u) + wave(u * 0.37 + 0.2)) * 0.007 * k, y: (wave(u * 0.71) + wave(u * 0.23 + 0.6)) * 0.01 * k, turn: wave(u * 0.43) * 0.7 * k })],
  sway: ['Sway', 'Tips from side to side', (u, k) => ({ turn: wave(u) * 3 * k })],
  breathe: ['Breathe', 'Slowly larger and smaller', (u, k) => grow(1 + wave(u) * 0.025 * k)],
  pulse: ['Pulse', 'A short beat each time', (u, k) => grow(1 + Math.exp(-(u - Math.floor(u)) * 7) * 0.1 * k)],
  beat: ['Beat and tilt', 'A push each time, tipping left and right in turn', (u, k) => {
    const n = Math.floor(u), hit = Math.exp(-(u - n) * 6)
    return { ...grow(1 + (0.04 + hit * 0.09) * k), turn: (n % 2 ? -1 : 1) * hit * 1.6 * k }
  }],
  hand: ['Hand-held', 'Like a camera held by someone', (u, k) => ({ ...grow(1 + 0.035 * k), x: (wave(u * 0.31) + 0.5 * wave(u * 0.83 + 0.3) + 0.2 * wave(u * 2.3)) * 0.005 * k, y: (wave(u * 0.27 + 0.4) + 0.5 * wave(u * 0.97) + 0.2 * wave(u * 2.9 + 0.1)) * 0.007 * k, turn: (wave(u * 0.23) + 0.4 * wave(u * 0.71 + 0.6)) * 0.35 * k })],
  heart: ['Heartbeat', 'Two beats, then a pause', (u, k) => {
    const f = u - Math.floor(u)
    return grow(1 + (Math.exp(-((f - 0.12) ** 2) / 0.0016) + 0.6 * Math.exp(-((f - 0.34) ** 2) / 0.0022)) * 0.09 * k)
  }],
  hop: ['Hop', 'Bounces on the ground', (u, k) => {
    const f = u - Math.floor(u),
      up = 4 * f * (1 - f),
      squash = Math.exp(-Math.min(f, 1 - f) * 26) * 0.12 * k
    return { y: -up * 0.05 * k + squash * 0.04, w: 1 + squash, h: 1 - squash }
  }],
  jelly: ['Jelly', 'Wobbles like rubber', (u, k) => ({ w: 1 + wave(u) * 0.05 * k, h: 1 - wave(u) * 0.05 * k })],
  tremble: ['Tremble', 'Nervous and fast', (u, k) => ({ x: jitter(Math.floor(u * 40), 1) * 0.004 * k, y: jitter(Math.floor(u * 40), 2) * 0.007 * k, turn: jitter(Math.floor(u * 40), 3) * 0.6 * k })],
  turn: ['Turn', 'Always around', (u) => ({ turn: (u * 360) % 360 })],
  circle: ['Circle', 'Goes round', (u, k) => ({ x: wave(u) * 0.02 * k, y: wave(u + 0.25) * 0.035 * k })],
  eight: ['Figure eight', 'Goes round twice', (u, k) => ({ x: wave(u) * 0.03 * k, y: wave(u * 2) * 0.022 * k })],
  pendulum: ['Pendulum', 'Swings from above', (u, k) => ({ turn: wave(u) * 9 * k, x: -wave(u) * 0.03 * k })],
  coin: ['Coin', 'Turns around itself', (u) => ({ w: Math.cos(u * Math.PI * 2) || 0.01 })],
  glow: ['Fade in and out', 'Comes and goes', (u, k) => ({ alpha: 1 - Math.min(1, 0.5 * k) * (0.5 + 0.5 * wave(u + 0.25)) })],
  blink: ['Blink', 'On and off', (u) => ({ alpha: u - Math.floor(u) < 0.5 ? 1 : 0 })],
}
export const names = (list: Record<string, Move>, none = 'None'): [string, string][] => [['', none], ...Object.entries(list).map(([id, m]): [string, string] => [id, m[0]])]
const setting = (label: string, def: number, min: number, max: number, step: number, unit: string): Prop => ({ group: 'moves', label, def, min, max, step, unit })
export const moveProps = (): Record<string, Prop> => ({
  enterMs: setting('In time', 500, 0, 10000, 50, 'ms'),
  leaveMs: setting('Out time', 500, 0, 10000, 50, 'ms'),
  moveAmt: setting('Power', 100, 0, 300, 1, '%'),
  loopMs: setting('One round', 2000, 50, 60000, 50, 'ms'),
  loopAmt: setting('Loop power', 100, 0, 500, 1, '%'),
})
const known = (list: object) => (v: string) => v === '' || Object.hasOwn(list, v)
export const moveStrings = () => ({ enter: known(ENTER), leave: known(ENTER), loop: known(LOOP) })
export const hasMoves = (look: Look | null | undefined) => !!(look?.s?.enter || look?.s?.leave || look?.s?.loop)

function add(p: Pose, q: Partial<Pose>) {
  p.x += q.x ?? 0
  p.y += q.y ?? 0
  p.w *= q.w ?? 1
  p.h *= q.h ?? 1
  p.turn += q.turn ?? 0
  p.alpha *= q.alpha ?? 1
}
/** Where the animations put an item, `local` milliseconds after it starts. `read` gives settings at that moment. */
export function moveAt(look: Look | null | undefined, local: number, length: number, read: (name: string) => number): Pose | undefined {
  if (!hasMoves(look)) return
  const s = look!.s!,
    p = rest(),
    k = read('moveAmt') / 100,
    // Short items still finish both.
    share = Math.min(1, length / Math.max(1, (s.enter ? read('enterMs') : 0) + (s.leave ? read('leaveMs') : 0))),
    a = read('enterMs') * share,
    b = read('leaveMs') * share
  if (ENTER[s.enter] && local < a) add(p, ENTER[s.enter][2](Math.max(0, local / a), k))
  if (ENTER[s.leave] && length - local < b) add(p, ENTER[s.leave][2](Math.max(0, (length - local) / b), k))
  if (LOOP[s.loop]) add(p, LOOP[s.loop][2](local / Math.max(1, read('loopMs')), read('loopAmt') / 100))
  return p
}
