// The plain functions that expressions know wherever they stand: easing, vectors, colors and random numbers.
import { calc, num, text, worth } from './formula'

export const list = (v: unknown): number[] => {
  const x = worth(v)
  return Array.isArray(x) ? x.map(num) : [num(x)]
}
export const back = (v: number[]) => (v.length === 1 ? v[0] : v)
export const each = (a: unknown, b: unknown, f: (x: number, y: number) => number) => {
  const x = list(a), y = list(b)
  return back(Array.from({ length: Math.max(x.length, y.length) }, (_, i) => f(x[i] ?? 0, y[i] ?? 0)))
}
/** The same number for the same seed, from 0 to 1. */
export const chance = (...seed: number[]) => {
  let h = 2166136261
  for (const s of seed) for (const n of [Math.floor(s), Math.round((s % 1) * 1e6)]) {
    h = Math.imul(h ^ (n | 0), 16777619)
    h = Math.imul(h ^ (h >>> 15), 2246822507)
  }
  h = Math.imul(h ^ (h >>> 13), 3266489909)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}
/** A soft line through random points, from -1 to 1. */
export const drift = (x: number, ...seed: number[]) => {
  const i = Math.floor(x), f = x - i, [a, b, c, d] = [-1, 0, 1, 2].map((k) => chance(i + k, ...seed) * 2 - 1)
  return Math.max(-1, Math.min(1, b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)))))
}
const EASE: Record<string, (u: number) => number> = { linear: (u) => u, ease: (u) => u * u * (3 - 2 * u), easeIn: (u) => u * u * (2 - u), easeOut: (u) => u * (1 + u - u * u) }
const between = (kind: string) => (...a: unknown[]) => {
  const [t, lo, hi, x, y] = a.length > 3 ? a : [a[0], 0, 1, a[1], a[2]], from = num(lo), to = num(hi), u = to === from ? Number(num(t) >= to) : (num(t) - from) / (to - from)
  const k = EASE[kind](Math.max(0, Math.min(1, u)))
  return each(x, y, (p, q) => p + (q - p) * k)
}
export const long = (v: number[]) => Math.hypot(...v)
export const TOOLS = new Map<string, (...a: unknown[]) => unknown>([
  ...Object.keys(EASE).map((k): [string, (...a: unknown[]) => unknown] => [k, between(k)]),
  ['add', (a, b) => calc('+', list(a), list(b))], ['sub', (a, b) => calc('-', list(a), list(b))], ['mul', (a, b) => calc('*', a, b)], ['div', (a, b) => calc('/', a, b)],
  ['clamp', (v, a, b) => back(list(v).map((x, i) => Math.max(Math.min(list(a)[i] ?? num(a), list(b)[i] ?? num(b)), Math.min(Math.max(list(a)[i] ?? num(a), list(b)[i] ?? num(b)), x))))],
  ['dot', (a, b) => list(a).reduce((s, x, i) => s + x * (list(b)[i] ?? 0), 0)], ['cross', (a, b) => { const [x, y, z = 0] = list(a), [p, q, r = 0] = list(b); return [y * r - z * q, z * p - x * r, x * q - y * p] }],
  ['normalize', (a) => { const v = list(a), n = long(v) || 1; return v.map((x) => x / n) }], ['length', (a, b) => long(b === undefined ? list(a) : (list(calc('-', list(a), list(b)))))],
  ['degreesToRadians', (a) => (num(a) * Math.PI) / 180], ['radiansToDegrees', (a) => (num(a) * 180) / Math.PI],
  ['lookAt', (a, b) => { const [x, y, z = 0] = list(calc('-', list(b), list(a))); return [(Math.atan2(-y, Math.hypot(x, z)) * 180) / Math.PI, (Math.atan2(x, z) * 180) / Math.PI, 0] }],
  ['noise', (v) => { const x = list(v); return drift(x[0], 7, Math.floor(x[1] ?? 0)) * (1 - ((x[1] ?? 0) % 1)) + drift(x[0], 7, Math.floor(x[1] ?? 0) + 1) * ((x[1] ?? 0) % 1) }],
  ['rgbToHsl', (v) => { const [r, g, b, a = 1] = list(v), hi = Math.max(r, g, b), lo = Math.min(r, g, b), d = hi - lo, l = (hi + lo) / 2; return [d ? ((hi === r ? (g - b) / d + 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4) % 6) / 6 : 0, d ? d / (1 - Math.abs(2 * l - 1)) : 0, l, a] }],
  ['hslToRgb', (v) => { const [h, s, l, a = 1] = list(v), k = (n: number) => { const q = (n + h * 12) % 12; return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(q - 3, 9 - q, 1)) }; return [k(0), k(8), k(4), a] }],
  ['hexToRgb', (v) => { const s = text(v).replace(/^#|^0x/, ''), n = parseInt(s, 16) || 0; return s.length > 6 ? [(n >>> 24) / 255, ((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255] : [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, 1] }],
])
