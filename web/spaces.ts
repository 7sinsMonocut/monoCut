// Color spaces: how cameras and other programs store light and color, and the way from one to another.
// A space is written "colors/curve", such as "sgamut3cine/slog3". The numbers are the ones the makers
// publish. The node shader in gradefx.ts does the same sums on the GPU.

/** Corners of the color range, red green blue and white, as x and y. */
type Gamut = [string, number[], number[]?]
const ACES = [0.32168, 0.33767]
export const GAMUTS: Record<string, Gamut> = {
  rec709: ['Rec.709', [0.64, 0.33, 0.3, 0.6, 0.15, 0.06]],
  p3: ['P3-D65', [0.68, 0.32, 0.265, 0.69, 0.15, 0.06]],
  rec2020: ['Rec.2020', [0.708, 0.292, 0.17, 0.797, 0.131, 0.046]],
  sgamut3cine: ['S-Gamut3.Cine', [0.766, 0.275, 0.225, 0.8, 0.089, -0.087]],
  sgamut3: ['S-Gamut3', [0.73, 0.28, 0.14, 0.855, 0.1, -0.05]],
  awg3: ['ARRI Wide Gamut 3', [0.684, 0.313, 0.221, 0.848, 0.0861, -0.102]],
  awg4: ['ARRI Wide Gamut 4', [0.7347, 0.2653, 0.1424, 0.8576, 0.0991, -0.0308]],
  vgamut: ['V-Gamut', [0.73, 0.28, 0.165, 0.84, 0.1, -0.03]],
  cinema: ['Canon Cinema Gamut', [0.74, 0.27, 0.17, 1.14, 0.08, -0.1]],
  rwg: ['REDWideGamutRGB', [0.780308, 0.304253, 0.121595, 1.493994, 0.095612, -0.084589]],
  bmdwide: ['Blackmagic Wide Gamut 5', [0.7177215, 0.3171181, 0.228041, 0.861569, 0.1005841, -0.0820452], [0.312717, 0.3290312]],
  dgamut: ['D-Gamut', [0.71, 0.31, 0.21, 0.88, 0.09, -0.08]],
  applewide: ['Apple Wide Gamut', [0.725, 0.301, 0.221, 0.814, 0.068, -0.076]],
  dwg: ['DaVinci Wide Gamut', [0.8, 0.313, 0.1682, 0.9877, 0.079, -0.1155]],
  ap0: ['ACES AP0', [0.7347, 0.2653, 0, 1, 0.0001, -0.077], ACES],
  ap1: ['ACES AP1', [0.713, 0.293, 0.165, 0.83, 0.128, 0.044], ACES],
}
/** One curve in one form for all of them. Above `cut`: a·log10(b·x+c)+d, below it: e·(x+h)^q+f. */
export interface Tone {
  name: string
  kind: 'line' | 'power' | 'toe' | 'log'
  /** For the finished picture on a screen, not for light as a camera sees it. */
  screen?: boolean
  a?: number; b?: number; c?: number; d?: number; e?: number; f?: number; h?: number; q?: number; cut?: number
}
/** Logs to the base of two and of e as ones to the base of ten. */
const TWO = Math.log2(10), E = Math.LN10
const LC4 = (() => {
  const a = (2 ** 18 - 16) / 117.45, b = (1023 - 95) / 1023, c = 95 / 1023, s = (7 * Math.LN2 * 2 ** (7 - (14 * c) / b)) / (a * b), t = (2 ** (14 * (-c / b) + 6) - 64) / a
  return { a: (b / 14) * TWO, b: a, c: 64, d: c - (6 * b) / 14, e: 1 / s, f: -t / s, cut: t }
})()
export const TONES: Record<string, Tone> = {
  linear: { name: 'Linear', kind: 'line' },
  g24: { name: 'Gamma 2.4', kind: 'power', q: 2.4, screen: true },
  g22: { name: 'Gamma 2.2', kind: 'power', q: 2.2, screen: true },
  g26: { name: 'Gamma 2.6', kind: 'power', q: 2.6, screen: true },
  srgb: { name: 'sRGB', kind: 'toe', a: 1.055, b: 12.92, q: 2.4, cut: 0.0031308, screen: true },
  rec709: { name: 'Rec.709', kind: 'toe', a: 1.09929683, b: 4.5, q: 1 / 0.45, cut: 0.01805397, screen: true },
  slog3: { name: 'S-Log3', kind: 'log', a: 261.5 / 1023, b: 1 / 0.19, c: 0.01 / 0.19, d: 420 / 1023, e: 76.2102946929 / 0.01125 / 1023, f: 95 / 1023, cut: 0.01125 },
  slog2: { name: 'S-Log2', kind: 'log', a: 0.432699 * (876 / 1023), b: 155 / 219 / 0.9, c: 0.037584, d: (0.616596 + 0.03) * (876 / 1023) + 64 / 1023, e: (3.53881278538813 / 0.9) * (876 / 1023), f: 0.030001222851889303 * (876 / 1023) + 64 / 1023, cut: 0 },
  logc3: { name: 'LogC3', kind: 'log', a: 0.24719, b: 5.555556, c: 0.052272, d: 0.385537, e: 5.367655, f: 0.092809, cut: 0.010591 },
  logc4: { name: 'LogC4', kind: 'log', ...LC4 },
  vlog: { name: 'V-Log', kind: 'log', a: 0.241514, b: 1, c: 0.00873, d: 0.598206, e: 5.6, f: 0.125, cut: 0.01 },
  clog2: { name: 'Canon Log 2', kind: 'log', a: 0.24136077, b: 87.09937546 / 0.9, c: 1, d: 0.092864125, e: (0.24136077 * 87.09937546) / 0.9 / E, f: 0.092864125, cut: 0 },
  clog3: { name: 'Canon Log 3', kind: 'log', a: 0.36726845, b: 14.98325 / 0.9, c: 1, d: 0.12240537, e: 1.9754798 / 0.9, f: 0.12512219, cut: 0.0126 },
  flog: { name: 'F-Log', kind: 'log', a: 0.344676, b: 0.555556, c: 0.009468, d: 0.790453, e: 8.735631, f: 0.092864, cut: 0.00089 },
  flog2: { name: 'F-Log2', kind: 'log', a: 0.245281, b: 5.555556, c: 0.064829, d: 0.384316, e: 8.799461, f: 0.092864, cut: 0.000889 },
  nlog: { name: 'N-Log', kind: 'log', a: (150 / 1023) * E, b: 1, c: 0, d: 619 / 1023, e: 650 / 1023, h: 0.0075, q: 1 / 3, cut: 0.328 },
  dlog: { name: 'D-Log', kind: 'log', a: 0.256663, b: 0.9892, c: 0.0108, d: 0.584555, e: 6.025, f: 0.0929, cut: 0.0078 },
  log3g10: { name: 'Log3G10', kind: 'log', a: 0.224282, b: 155.975327, c: 2.55975327, d: 0, e: 15.1927, f: 0.151927, cut: -0.01 },
  applelog: { name: 'Apple Log', kind: 'log', a: 0.08550479 * TWO, b: 1, c: 0.00964052, d: 0.69336945, e: 47.28711236, h: 0.05641088, q: 2, cut: 0.01 },
  bmdfilm5: { name: 'Blackmagic Film 5', kind: 'log', a: 0.08692876065491224 * E, b: 1, c: 0.005494072432257808, d: 0.5300133392291939, e: 8.283605932402494, f: 0.09246575342465753, cut: 0.005 },
  davinci: { name: 'DaVinci Intermediate', kind: 'log', a: 0.07329248 * TWO, b: 1, c: 0.0075, d: 0.07329248 * 7, e: 10.44426855, cut: 0.00262409 },
  acescct: { name: 'ACEScct', kind: 'log', a: TWO / 17.52, b: 1, c: 0, d: 9.72 / 17.52, e: 10.5402377416545, f: 0.0729055341958355, cut: 0.0078125 },
  cineon: { name: 'Cineon', kind: 'log', a: 300 / 1023, b: 0.9892, c: 0.0108, d: 685 / 1023, e: (0.9892 * 300) / 1023 / (0.0108 * E), f: 685 / 1023 + (300 / 1023) * Math.log10(0.0108), cut: 0 },
}
/** The usual pairs, in the order in which they are offered. */
export const SPACES: [string, string][] = [
  ['rec709/g24', 'Rec.709, gamma 2.4'],
  ['rec709/g22', 'Rec.709, gamma 2.2'],
  ['rec709/srgb', 'sRGB'],
  ['rec709/rec709', 'Rec.709, camera curve'],
  ['p3/srgb', 'Display P3'],
  ['p3/g26', 'P3-D65, gamma 2.6'],
  ['rec2020/g24', 'Rec.2020, gamma 2.4'],
  ['sgamut3cine/slog3', 'Sony S-Log3, S-Gamut3.Cine'],
  ['sgamut3/slog3', 'Sony S-Log3, S-Gamut3'],
  ['sgamut3/slog2', 'Sony S-Log2, S-Gamut'],
  ['awg3/logc3', 'ARRI LogC3, Wide Gamut 3'],
  ['awg4/logc4', 'ARRI LogC4, Wide Gamut 4'],
  ['vgamut/vlog', 'Panasonic V-Log, V-Gamut'],
  ['cinema/clog2', 'Canon Log 2, Cinema Gamut'],
  ['cinema/clog3', 'Canon Log 3, Cinema Gamut'],
  ['rec2020/flog', 'Fujifilm F-Log'],
  ['rec2020/flog2', 'Fujifilm F-Log2'],
  ['rec2020/nlog', 'Nikon N-Log'],
  ['dgamut/dlog', 'DJI D-Log, D-Gamut'],
  ['rwg/log3g10', 'RED Log3G10, Wide Gamut'],
  ['rec2020/applelog', 'Apple Log'],
  ['applewide/applelog', 'Apple Log 2'],
  ['bmdwide/bmdfilm5', 'Blackmagic Film, generation 5'],
  ['dwg/davinci', 'DaVinci Wide Gamut, Intermediate'],
  ['ap1/acescct', 'ACEScct'],
  ['ap1/linear', 'ACEScg, linear'],
  ['ap0/linear', 'ACES 2065-1, linear'],
  ['rec709/linear', 'Rec.709, linear'],
  ['rec709/cineon', 'Cineon film scan'],
]
export const HOME = 'rec709/g24'
export const isSpace = (s: string) => {
  const [gamut, tone, more] = s.split('/')
  return more === undefined && Object.hasOwn(GAMUTS, gamut) && Object.hasOwn(TONES, tone ?? '')
}
export const spaceName = (s: string) => SPACES.find((x) => x[0] === s)?.[1] ?? (isSpace(s) ? `${GAMUTS[s.split('/')[0]][0]}, ${TONES[s.split('/')[1]].name}` : s)

type M = number[]
const times = (a: M, b: M) => [0, 1, 2].flatMap((i) => [0, 1, 2].map((j) => a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j]))
const apply = (m: M, v: M) => [0, 1, 2].map((i) => m[i * 3] * v[0] + m[i * 3 + 1] * v[1] + m[i * 3 + 2] * v[2])
function inverse(m: M): M {
  const [a, b, c, d, e, f, g, h, i] = m, A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, det = a * A + b * B + c * C
  return [A, c * h - b * i, b * f - c * e, B, a * i - c * g, c * d - a * f, C, b * g - a * h, a * e - b * d].map((v) => v / det)
}
const white = ([x, y]: number[]) => [x / y, 1, (1 - x - y) / y]
/** Light of a space as XYZ. */
function toXyz([, p, w = [0.3127, 0.329]]: Gamut): M {
  const m = [p[0], p[2], p[4], p[1], p[3], p[5], 1 - p[0] - p[1], 1 - p[2] - p[3], 1 - p[4] - p[5]], s = apply(inverse(m), white(w))
  return m.map((v, i) => v * s[i % 3])
}
const CONE = [0.8951, 0.2664, -0.1614, -0.7502, 1.7135, 0.0367, 0.0389, -0.0685, 1.0296]
/** Nine numbers in rows that turn light of one space into light of another. White stays white. */
export function between(from: string, to: string): M {
  if (from === to) return [1, 0, 0, 0, 1, 0, 0, 0, 1]
  const a = GAMUTS[from], b = GAMUTS[to], [p, q] = [a, b].map((g) => apply(CONE, white(g[2] ?? [0.3127, 0.329]))), scale = [q[0] / p[0], 0, 0, 0, q[1] / p[1], 0, 0, 0, q[2] / p[2]]
  return times(inverse(toXyz(b)), times(times(inverse(CONE), times(scale, CONE)), toXyz(a)))
}
/** The value that is stored for an amount of light. */
export function store(t: Tone, x: number): number {
  const { a = 1, b = 1, c = 0, d = 0, e = 1, f = 0, h = 0, q = 1, cut = 0 } = t
  if (t.kind === 'line') return x
  if (t.kind === 'power') return Math.sign(x) * Math.abs(x) ** (1 / q)
  if (t.kind === 'toe') return x <= cut ? b * x : a * x ** (1 / q) - a + 1
  return x > cut ? a * Math.log10(b * x + c) + d : e * Math.max(0, x + h) ** q + f + (q === 1 && x + h < 0 ? e * (x + h) : 0)
}
/** The amount of light that a stored value means. */
export function light(t: Tone, y: number): number {
  const { a = 1, b = 1, c = 0, d = 0, e = 1, f = 0, h = 0, q = 1, cut = 0 } = t
  if (t.kind === 'line') return y
  if (t.kind === 'power') return Math.sign(y) * Math.abs(y) ** q
  if (t.kind === 'toe') return y <= b * cut ? y / b : ((y + a - 1) / a) ** q
  const u = (y - f) / e
  return y > store(t, cut) ? (10 ** ((y - d) / a) - c) / b : (q === 1 ? u : Math.max(0, u) ** (1 / q)) - h
}
/** Bright light bends softly into what a screen can show, and back. */
const KNEE = 0.6, REST = 1 - KNEE
export const rolled = (x: number) => (x > KNEE ? KNEE + (REST * (x - KNEE)) / (x - KNEE + REST) : x)
export const unrolled = (x: number) => (x > KNEE ? KNEE + (REST * (x - KNEE)) / Math.max(0.02, REST - (x - KNEE)) : x)
export interface Way { from: Tone; to: Tone; m: M; roll: number }
/** Everything the GPU needs to get from one space to another. */
export function way(from: string, to: string): Way {
  const [g, t] = from.split('/'), [h, u] = to.split('/'), a = TONES[t], b = TONES[u]
  return { from: a, to: b, m: between(g, h), roll: a.screen === b.screen || !!a.screen === !!b.screen ? 0 : b.screen ? 1 : -1 }
}
/** The same as the shader does, for tests and for single colors. */
export function convert(from: string, to: string, c: number[]): number[] {
  const w = way(from, to)
  let l = c.map((v) => light(w.from, v))
  if (w.roll < 0) l = l.map(unrolled)
  l = apply(w.m, l)
  if (w.roll > 0) l = l.map((v) => rolled(Math.max(0, v)))
  return l.map((v) => store(w.to, v))
}
/** One curve as twelve numbers for the shader. */
export function packed(t: Tone): number[] {
  return [['line', 'power', 'toe', 'log'].indexOf(t.kind), t.a ?? 1, t.b ?? 1, t.c ?? 0, t.d ?? 0, t.e ?? 1, t.f ?? 0, t.h ?? 0, t.q ?? 1, t.cut ?? 0, store(t, t.cut ?? 0), 0]
}
