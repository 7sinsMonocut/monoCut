// From a tracked face to the controls of an avatar. The avatar is a mirror: it goes to the side you go to.

/** Where the head is when it looks straight at the camera. */
export interface Head {
  yaw: number
  pitch: number
  roll: number
  x: number
  y: number
  z: number
}
/** How somebody looks when they look straight at the camera and do nothing. */
export interface Rest extends Head {
  face: Record<string, number>
}
const DEG = 180 / Math.PI,
  far = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v))
/** Read the head from a column-major matrix: x to the right of the camera picture, y up, z to the camera. */
export function headOf(m: ArrayLike<number>): Head {
  const size = Math.hypot(m[8], m[9], m[10]) || 1,
    fx = m[8] / size, fy = m[9] / size, fz = m[10] / size
  return { yaw: -Math.atan2(fx, fz) * DEG, pitch: Math.asin(far(fy, -1, 1)) * DEG, roll: Math.atan2(m[1], Math.hypot(m[5], m[9])) * DEG, x: m[12], y: m[13], z: m[14] }
}
export function mimic(head: Head, rest: Rest, s: Record<string, number>): Record<string, number> {
  const g = (n: string) => s[n] ?? 0,
    pair = (n: string, from = s) => ((from[n + 'Left'] ?? 0) + (from[n + 'Right'] ?? 0)) / 2,
    // Everybody has other brows, lips and eyes, so what counts is the difference to the own resting face.
    sideways = (f: Record<string, number>) => (f.eyeLookInLeft ?? 0) + (f.eyeLookOutRight ?? 0) - (f.eyeLookOutLeft ?? 0) - (f.eyeLookInRight ?? 0),
    upward = (f: Record<string, number>) => pair('eyeLookUp', f) - pair('eyeLookDown', f),
    brows = (f: Record<string, number>) => (f.browInnerUp ?? 0) * 0.6 + pair('browOuterUp', f) * 0.7 - pair('browDown', f) * 1.1,
    lips = (f: Record<string, number>) => pair('mouthStretch', f) * 0.8 + pair('mouthSmile', f) * 0.5 - Math.max(f.mouthPucker ?? 0, (f.mouthFunnel ?? 0) * 1.4) * 1.2,
    since = (read: (f: Record<string, number>) => number) => read(s) - read(rest.face),
    away = Math.max(20, Math.abs(rest.z)),
    aside = Math.atan2(-(head.x - rest.x), away) * DEG,
    yaw = head.yaw - rest.yaw,
    pitch = head.pitch - rest.pitch,
    // Lids go down with the eyes, which is not a blink.
    lid = (side: string) => far((g('eyeBlink' + side) - Math.min(0.45, rest.face['eyeBlink' + side] ?? 0) - g('eyeLookDown' + side) * 0.2 - 0.08) / 0.25)
  let left = lid('Left'), right = lid('Right'), both = 0
  // Few people can wink cleanly, so eyes that nearly agree close together.
  if (Math.abs(left - right) < 0.45) ((both = (left + right) / 2), (left = right = 0))
  const smile = pair('mouthSmile'),
    // Behind closed lids the eyes stay where they are.
    seen = 1 - Math.max(both, Math.min(left, right)),
    open = far((g('jawOpen') - g('mouthClose') * 0.6 - 0.03) / 0.5)
  return {
    headYaw: far(yaw * 1.15, -60, 60),
    headPitch: far(pitch * 1.1, -40, 40),
    headRoll: far(head.roll - rest.roll, -40, 40),
    bodyTurn: far(yaw * 0.3, -25, 25),
    bodyTilt: far(aside * 0.9, -25, 25),
    // Coming closer leans forward.
    bodyLean: far(((head.z - rest.z) / away) * 45, -15, 25),
    lookX: far(since(sideways) * 80 * seen, -100, 100),
    lookY: far(since(upward) * 130 * seen, -100, 100),
    blink: both * 100,
    winkL: left * 100,
    winkR: right * 100,
    brow: far(since(brows) * 130, -100, 100),
    joy: far((smile - 0.4) / 0.5) * 100,
    mouthOpen: open * 100,
    mouthWide: far(since(lips) * 110, -100, 100),
  }
}
/** Seconds each control takes to follow: lids and lips at once, the body slowly. */
const PACE: Record<string, number> = { blink: 0.015, winkL: 0.03, winkR: 0.03, mouthOpen: 0.03, mouthWide: 0.05, lookX: 0.05, lookY: 0.06, headYaw: 0.07, headPitch: 0.07, headRoll: 0.08, brow: 0.1, joy: 0.14, bodyTurn: 0.22, bodyTilt: 0.2, bodyLean: 0.25 }
export function follower() {
  const now: Record<string, number> = {}
  return (to: Record<string, number>, seconds: number) => {
    for (const [n, v] of Object.entries(to)) now[n] = n in now ? now[n] + (v - now[n]) * (1 - Math.exp(-seconds / (PACE[n] ?? 0.08))) : v
    return { ...now }
  }
}
