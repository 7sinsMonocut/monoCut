// How a character moves: one set of controls for every kind of avatar. Voice, mouse, webcam,
// gestures and AI only write these settings, and the avatars only read them.
import { eyelid } from './face'
import { value, type Key, type Look, type Prop } from './look'

/** Left and right are always as seen in the picture. Angles in degrees, everything else from 0 or −1 to 1. */
export interface Arm {
  /** 0 hangs down, 90 points to the side, 180 up. */
  up: number
  front: number
  bend: number
  /** Where the forearm goes when it bends: 0 forward, 90 up when the arm points to the side. */
  way: number
  fist: number
  /** The first finger stays out of a fist. */
  point: number
}
export interface Body {
  yaw: number
  pitch: number
  roll: number
  lookX: number
  lookY: number
  open: number
  wide: number
  shutL: number
  shutR: number
  brow: number
  smile: number
  joy: number
  anger: number
  sorrow: number
  surprise: number
  calm: number
  turn: number
  lean: number
  tilt: number
  /** Share of the height. */
  rise: number
  breath: number
  left: Arm
  right: Arm
}
// Plain functions, because the list of all settings asks for these while files are still loading.
function set(label: string, def: number, min: number, max: number, unit = ''): Prop {
  return { group: 'avatar', label, def, min, max, step: 1, unit }
}
export function puppetProps(): Record<string, Prop> {
  return {
    headYaw: set('Head turn', 0, -70, 70, '°'),
    headPitch: set('Head up', 0, -45, 45, '°'),
    headRoll: set('Head tilt', 0, -45, 45, '°'),
    lookX: set('Eyes sideways', 0, -100, 100),
    lookY: set('Eyes up', 0, -100, 100),
    winkL: set('Left eye shut', 0, 0, 100),
    winkR: set('Right eye shut', 0, 0, 100),
    brow: set('Eyebrows', 0, -100, 100),
    joy: set('Happy', 0, 0, 100),
    anger: set('Angry', 0, 0, 100),
    sorrow: set('Sad', 0, 0, 100),
    surprise: set('Surprised', 0, 0, 100),
    calm: set('Relaxed', 0, 0, 100),
    bodyTurn: set('Body turn', 0, -60, 60, '°'),
    bodyLean: set('Body lean', 0, -40, 40, '°'),
    bodyTilt: set('Body tilt', 0, -30, 30, '°'),
    armLUp: set('Left arm up', 14, 0, 180, '°'),
    armLFront: set('Left arm front', 0, -60, 150, '°'),
    armLBend: set('Left elbow', 14, 0, 150, '°'),
    armLWay: set('Left forearm', 0, -180, 180, '°'),
    handL: set('Left fist', 22, 0, 100),
    pointL: set('Left finger points', 0, 0, 100),
    armRUp: set('Right arm up', 14, 0, 180, '°'),
    armRFront: set('Right arm front', 0, -60, 150, '°'),
    armRBend: set('Right elbow', 14, 0, 150, '°'),
    armRWay: set('Right forearm', 0, -180, 180, '°'),
    handR: set('Right fist', 22, 0, 100),
    pointR: set('Right finger points', 0, 0, 100),
  }
}
export const MOODS: [string, string][] = [['', 'Neutral'], ['joy', 'Happy'], ['anger', 'Angry'], ['sorrow', 'Sad'], ['surprise', 'Surprised'], ['calm', 'Relaxed']]
const wander = (s: number, seed: number) => Math.sin(s * 0.61 + seed) * 0.6 + Math.sin(s * 1.37 + seed * 2.3) * 0.4
const spot = (n: number) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453
  return x - Math.floor(x)
}
/** The character at one moment of its own time, with breathing, blinking and small glances of its own. */
export function bodyAt(look: Look | null | undefined, at: number, ms: number, seed: number): Body {
  const get = (n: string) => value(look, n, at),
    s = ms / 1000,
    life = get('breath') / 100,
    talk = Math.min(1, get('mouthOpen') / 70),
    lively = !!look?.s?.lively,
    lid = eyelid(look, at, ms, seed) / 100
  // Eyes rest on one point and jump to the next.
  const cell = Math.floor(s / 2.3 + seed * 0.1),
    glance = lively && !look?.k?.lookX?.length && spot(cell + seed) > 0.62 ? [(spot(cell * 3 + seed) - 0.5) * 0.7, (spot(cell * 5 + seed) - 0.6) * 0.35] : [0, 0]
  const arm = (side: 'L' | 'R', way: number): Arm => ({
    up: get(`arm${side}Up`) + life * (1.4 + 1.2 * Math.sin(s * 1.9 + seed)) + life * talk * 2,
    front: get(`arm${side}Front`) + life * 2 * wander(s * 0.8 + way, seed), bend: get(`arm${side}Bend`) + life * talk * 6, way: get(`arm${side}Way`), fist: get('hand' + side) / 100, point: get('point' + side) / 100,
  })
  return {
    yaw: get('headYaw') + life * 4 * wander(s * 0.7, seed), pitch: get('headPitch') + life * (2 * wander(s * 0.9, seed + 4) + talk * 2.5 * Math.sin(s * 5.1)), roll: get('headRoll') + life * 2.6 * wander(s * 0.6, seed + 8),
    lookX: get('lookX') / 100 + glance[0], lookY: get('lookY') / 100 + glance[1],
    open: get('mouthOpen') / 100, wide: get('mouthWide') / 100, shutL: Math.max(lid, get('winkL') / 100), shutR: Math.max(lid, get('winkR') / 100),
    brow: get('brow') / 100, smile: get('smile') / 100, joy: get('joy') / 100, anger: get('anger') / 100, sorrow: get('sorrow') / 100, surprise: get('surprise') / 100, calm: get('calm') / 100,
    turn: get('bodyTurn') + life * 1.6 * wander(s * 0.5, seed + 2), lean: get('bodyLean'), tilt: get('bodyTilt') + life * 1.2 * wander(s * 0.45, seed + 6),
    rise: (get('hop') / 100) * 0.03 * talk, breath: life * Math.sin(s * 1.9 + seed),
    left: arm('L', 0), right: arm('R', 5),
  }
}
export const seedOf = (id: string) => [...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 997, 7) / 7

// --- Gestures ---------------------------------------------------------------
type Step = [ms: number, value: number]
export interface Gesture {
  name: string
  about: string
  /** Changes to the resting value at times from its start. The first and last ones are usually 0. */
  keys: Record<string, Step[]>
}
const g = (name: string, about: string, keys: Record<string, Step[]>): Gesture => ({ name, about, keys })
/** Goes to a value, stays there and comes back. */
const stay = (v: number, from = 250, to = 1500, back = 350): Step[] => [[0, 0], [from, v], [to, v], [to + back, 0]]
const swing = (base: number, by: number, from: number, step: number, times: number, back = 300): Step[] => [
  [0, 0], [from, base], ...Array.from({ length: times }, (_, i): Step => [from + step * (i + 1), base + (i % 2 ? -by : by)]), [from + step * (times + 1), base], [from + step * (times + 1) + back, 0],
]
export const GESTURES: Record<string, Gesture> = {
  nod: g('Nod', 'Yes', { headPitch: [[0, 0], [160, -14], [320, 3], [480, -11], [700, 0]] }),
  no: g('Shake head', 'No', { headYaw: [[0, 0], [150, -18], [330, 18], [510, -15], [690, 11], [880, 0]] }),
  tilt: g('Tilt head', 'Curious', { headRoll: stay(17, 260, 1300), headPitch: stay(4, 260, 1300), brow: stay(45, 200, 1300) }),
  wave: g('Wave', 'Hello and goodbye', { armRUp: stay(76, 350, 1900), armRWay: stay(90, 350, 1900), armRBend: swing(80, 24, 350, 220, 6), handR: stay(-22, 200, 1900), headRoll: stay(7, 300, 1800), joy: stay(70, 250, 1900) }),
  cheer: g('Cheer', 'Both arms up', { armLUp: stay(140, 230, 1300), armRUp: stay(140, 230, 1300), armLBend: stay(14, 230, 1300), armRBend: stay(14, 230, 1300), handL: stay(70, 200, 1300), handR: stay(70, 200, 1300), headPitch: stay(9, 230, 1300), joy: stay(100, 180, 1500) }),
  shrug: g('Shrug', 'Who knows', { armLUp: stay(20, 220, 1000), armRUp: stay(20, 220, 1000), armLBend: stay(92, 220, 1000), armRBend: stay(92, 220, 1000), armLWay: stay(38, 220, 1000), armRWay: stay(38, 220, 1000), handL: stay(-22, 200, 1000), handR: stay(-22, 200, 1000), headRoll: stay(10, 220, 1000), brow: stay(60, 200, 1000) }),
  think: g('Think', 'Hand at the chin, eyes up', { armRUp: stay(6, 400, 2400), armRFront: stay(42, 400, 2400), armRBend: stay(118, 400, 2400), armRWay: stay(-28, 400, 2400), handR: stay(50, 300, 2400), headRoll: stay(9, 400, 2400), headPitch: stay(5, 400, 2400), lookX: stay(-45, 350, 2300), lookY: stay(60, 350, 2300) }),
  point: g('Point', 'Shows to the side', { armLUp: stay(72, 220, 1500), armLFront: stay(18, 220, 1500), handL: stay(20, 200, 1500), headYaw: stay(-18, 260, 1500), lookX: stay(-50, 200, 1500) }),
  hips: g('Hands on hips', 'Proud or angry', { armLUp: stay(34, 300, 2200), armRUp: stay(34, 300, 2200), armLBend: stay(86, 300, 2200), armRBend: stay(86, 300, 2200), armLWay: stay(-90, 300, 2200), armRWay: stay(-90, 300, 2200), handL: stay(50, 300, 2200), handR: stay(50, 300, 2200), headPitch: stay(4, 300, 2200) }),
  bow: g('Bow', 'Thank you', { bodyLean: stay(32, 420, 1200, 450), headPitch: stay(-18, 420, 1200, 450) }),
  jump: g('Startle', 'Sudden surprise', { surprise: stay(100, 70, 900, 400), bodyLean: stay(-10, 80, 500, 400), headPitch: stay(8, 80, 500, 400), armLUp: stay(26, 80, 700), armRUp: stay(26, 80, 700), armLBend: stay(80, 90, 700), armRBend: stay(80, 90, 700), brow: stay(100, 70, 900) }),
  around: g('Look around', 'Searches', { headYaw: [[0, 0], [400, -30], [1000, -30], [1500, 30], [2100, 30], [2500, 0]], lookX: [[0, 0], [250, -80], [1000, -70], [1250, 80], [2100, 70], [2400, 0]] }),
  sigh: g('Sigh', 'Everything sinks', { headPitch: [[0, 0], [500, 6], [1200, -20], [2000, -18], [2600, 0]], bodyLean: [[0, 0], [500, -4], [1200, 9], [2000, 8], [2600, 0]], blink: [[0, 0], [900, 0], [1200, 100], [1900, 100], [2200, 0]], sorrow: stay(50, 900, 2100, 500) }),
  laugh: g('Laugh', 'Shakes', { joy: stay(100, 180, 1700), bodyLean: swing(6, 4, 200, 130, 10), headPitch: swing(9, 5, 200, 130, 10), blink: stay(100, 200, 1600, 200) }),
  left: g('Look left', 'A short glance', { headYaw: stay(-26, 220, 1100), headRoll: stay(-4, 220, 1100), lookX: stay(-50, 160, 1000) }),
  right: g('Look right', 'A short glance', { headYaw: stay(26, 220, 1100), headRoll: stay(4, 220, 1100), lookX: stay(50, 160, 1000) }),
  closer: g('Lean in', 'Now it gets interesting', { bodyLean: stay(15, 320, 1700, 450), headPitch: stay(-4, 320, 1700, 450), brow: stay(40, 250, 1700) }),
  sway: g('Sway', 'From side to side', { bodyTilt: [[0, 0], [400, -5], [1200, 5], [2000, -5], [2800, 5], [3200, 0]], headRoll: [[0, 0], [500, 4], [1300, -4], [2100, 4], [2900, -4], [3300, 0]] }),
  groove: g('Move to the beat', 'Head and shoulders', { headPitch: swing(-5, 7, 130, 230, 8, 230), bodyTilt: [[0, 0], [460, -4], [920, 4], [1380, -4], [1840, 4], [2300, 0]], bodyTurn: [[0, 0], [460, 7], [920, -7], [1380, 7], [1840, -7], [2300, 0]] }),
  shoulders: g('Shake the shoulders', 'Loosen up', { bodyTurn: swing(0, 11, 60, 110, 9, 160), bodyTilt: swing(0, 2, 60, 110, 9, 160) }),
  explain: g('Explain', 'The hands talk along', { armLUp: stay(-4, 260, 2300), armRUp: stay(-4, 260, 2300), armLBend: swing(98, 12, 260, 330, 5), armRBend: swing(98, -12, 260, 330, 5), armLWay: stay(24, 260, 2300), armRWay: stay(24, 260, 2300), handL: stay(-18, 260, 2300), handR: stay(-18, 260, 2300), headPitch: swing(-2, 3, 260, 330, 5) }),
  tie: g('Fix the tie', 'Ready for business', { armRUp: stay(0, 420, 1900), armRFront: stay(24, 420, 1900), armRBend: stay(98, 420, 1900), armRWay: stay(-42, 420, 1900), handR: stay(50, 300, 1900), headRoll: [[0, 0], [600, 0], [850, 7], [1150, -6], [1450, 5], [1800, 0]], headPitch: stay(5, 500, 1700) }),
  offer: g('Shake hands', 'Nice to meet you', { armRUp: stay(6, 350, 1800), armRFront: stay(-4, 350, 1800), armRBend: swing(70, 13, 350, 170, 7), armRWay: stay(24, 350, 1800), handR: stay(-10, 350, 1800), bodyLean: stay(6, 350, 1800), joy: stay(60, 300, 1800) }),
}
/** Ways to stand that last until the next one. What a pose does not name goes back to rest. */
export const POSES: Record<string, { name: string; v: Record<string, number> }> = {
  rest: { name: 'Arms down', v: {} },
  crossed: { name: 'Arms crossed', v: { armLUp: 2, armLFront: 20, armLBend: 89, armLWay: -90, handL: 25, armRUp: 0, armRFront: 20, armRBend: 93, armRWay: -84, handR: 18 } },
  finger: { name: 'Finger up', v: { armLUp: 14, armLFront: 20, armLBend: 140, armLWay: 18, handL: 100, pointL: 100 } },
  chin: { name: 'Hand at the chin', v: { armLUp: 4, armLFront: 52, armLBend: 120, armLWay: -42, handL: 78, pointL: 45, armRUp: 2, armRFront: 20, armRBend: 89, armRWay: -90, handR: 25 } },
  open: { name: 'Open hands', v: { armLUp: 18, armLFront: 8, armLBend: 78, armLWay: 34, handL: 0, armRUp: 18, armRFront: 8, armRBend: 78, armRWay: 34, handR: 0 } },
  hips: { name: 'Hands on hips', v: { armLUp: 36, armLFront: -20, armLBend: 92, armLWay: -42, handL: 75, armRUp: 36, armRFront: -20, armRBend: 92, armRWay: -42, handR: 75 } },
  show: { name: 'Shows to the left', v: { armLUp: 58, armLFront: 14, armLBend: 24, armLWay: 30, handL: 0 } },
  showR: { name: 'Shows to the right', v: { armRUp: 58, armRFront: 14, armRBend: 24, armRWay: 30, handR: 0 } },
}
export const POSED = [...new Set(Object.values(POSES).flatMap((p) => Object.keys(p.v)))]
/** The keyframes of a gesture over the settings that are there: `t` turns times from its start into item time. */
export function gestureKeys(look: Look, id: string, base: (name: string) => number, t: (ms: number) => number, strength = 1, limit: (name: string, v: number) => number = (_n, v) => v) {
  const k = (look.k ??= {})
  for (const [name, steps] of Object.entries(GESTURES[id].keys)) {
    const rest = base(name),
      fresh = steps.map(([ms, v]): Key => ({ t: Math.max(0, Math.round(t(ms))), v: limit(name, rest + v * strength), e: 'smooth' })).filter((q, i, all) => !i || q.t > all[i - 1].t),
      a = fresh[0].t,
      b = fresh[fresh.length - 1].t
    k[name] = [...(k[name] ?? []).filter((q) => q.t < a), ...fresh, ...(k[name] ?? []).filter((q) => q.t > b)]
  }
}
