// Ready-made grades: starting points on the Color page, stored as ordinary nodes.
import type { Curve, Look } from './look'

const HUES = { red: 0.005, orange: 0.085, yellow: 0.16, green: 0.33, cyan: 0.5, blue: 0.66, violet: 0.8 }
/** Curves over hue. A half leaves a color as it is: `hh` turns it into its neighbors, `hs` makes it paler or stronger. */
const hues = (curves: Record<string, Partial<Record<keyof typeof HUES, number>>>): Record<string, Curve> =>
  Object.fromEntries(Object.entries(curves).map(([name, own]) => [name, Object.entries(HUES).map(([hue, at]): [number, number] => [at, own[hue as keyof typeof HUES] ?? 0.5])]))
const node = (v: Record<string, number>, c?: Look['c'], more: Look = {}): Look => ({
  v: { ...Object.fromEntries(Object.entries(v).map(([name, x]) => ['n1.' + name, x])), ...more.v },
  s: { nodes: '1', ...more.s },
  ...(c ? { c: Object.fromEntries(Object.entries(c).map(([name, x]) => ['n1.' + name, x])) } : {}),
})
/** Starting points for anime edits and film looks. They are ordinary nodes and can be changed. */
export const GRADES: [string, Look][] = [
  ['Teal and orange', node({ 'low.r': -14, 'low.g': 2, 'low.b': 14, 'high.r': 13, 'high.g': 3, 'high.b': -13, contrast: 112, boost: 18 })],
  ['Anime pop', node({ contrast: 116, boost: 45, saturation: 108, highlights: 12, detail: 18 }, { m: [[0, 0], [0.25, 0.21], [0.75, 0.81], [1, 1]] })],
  ['Soft pastel', node({ contrast: 82, 'lift.m': 16, 'gamma.m': 14, saturation: 84, 'high.r': 5, 'high.b': 6 })],
  ['Night blue', node({ exposure: -0.55, temperature: -34, 'low.b': 14, saturation: 82, contrast: 112 })],
  ['Golden hour', node({ temperature: 30, 'high.r': 10, 'high.g': 4, 'low.b': 6, boost: 14, 'gamma.m': 5 })],
  ['Faded film', node({ saturation: 80, 'gamma.r': 3, 'low.g': 4 }, { m: [[0, 0.09], [0.28, 0.27], [0.72, 0.75], [1, 0.93]] })],
  ['Bleach bypass', node({ saturation: 42, contrast: 138, highlights: -14, detail: 24 })],
  ['Neon', node({ 'low.r': 9, 'low.b': 24, 'high.r': 9, 'high.g': -8, 'high.b': 14, boost: 55, contrast: 122 })],
  ['Black and white', node({ saturation: 0, contrast: 118, detail: 16 })],
  ['Dream glow', node({ blur: 24, exposure: 0.35, mix: 42, 'gamma.m': 8, saturation: 112 })],
  // For edits: deep blacks, one color for the shade, and leaves or skies that turn into another color.
  ['Deep and natural', node({ contrast: 112, exposure: -0.1, 'lift.m': 2, shadows: -8, saturation: 88, detail: 16 }, hues({ hs: { green: 0.36 } }))],
  ['Dark teal', node({ contrast: 118, exposure: -0.1, 'lift.g': 3, 'lift.b': 3.4, 'low.r': -8 }, hues({ hh: { green: 0.68, violet: 0.4 }, hs: { green: 0.24, violet: 0.16 } }))],
  ['Blue leaves', node({ contrast: 114, 'lift.m': 1.6, 'lift.b': 1, saturation: 90 }, hues({ hh: { green: 1, cyan: 0.72, yellow: 0.6 }, hs: { violet: 0.24, orange: 0.38 } }))],
  ['Emerald shade', node({ contrast: 106, 'lift.g': 5, 'lift.b': 3.2, 'low.r': -9, 'high.r': 6, 'high.b': -7, boost: 10 }, hues({ hh: { green: 0.66 } }))],
  ['Bright black and white', node({ saturation: 0, contrast: 116, exposure: 0.35, 'lift.m': 2, detail: 14 })],
  ['Dark black and white', node({ saturation: 0, contrast: 124, exposure: -0.4, 'lift.m': 2.4, detail: 18 })],
  ['Rust and sea', node({ contrast: 104, exposure: -0.05, 'lift.g': 4.4, 'lift.b': 4, 'low.r': -4, 'high.r': 7, 'high.b': -2 }, hues({ hh: { green: 0.86, violet: 0.98, blue: 0.8 }, hs: { green: 0.3, orange: 0.6 } }))],
  ['Olive mist', node({ contrast: 104, saturation: 74, 'lift.g': 2.6, 'lift.b': 3.6, 'middle.g': 4, 'middle.b': -8, 'high.g': 5, 'high.b': -12 }, hues({ hs: { green: 0.2, violet: 0.12, orange: 0.4 } }))],
  ['Blue hour', node({ contrast: 104, saturation: 46, 'lift.g': 2, 'lift.b': 6, 'middle.r': -16, 'middle.g': 2, 'middle.b': 26, 'high.r': -20, 'high.b': 18 }, hues({ hh: { green: 0.95 } }))],
  ['Cyan night', node({ contrast: 108, exposure: -0.06, 'lift.g': 1.4, 'lift.b': 7, 'low.r': -7, 'middle.r': -4, 'middle.b': 5 }, hues({ hh: { green: 0.88 }, hs: { green: 0.34, orange: 0.4 } }))],
  ['Cherry', node({ contrast: 106, 'lift.b': 5, 'lift.r': 1.2, 'lift.g': 0.8, 'middle.r': 13, 'middle.g': -12, 'middle.b': 14, 'high.r': 9, 'high.g': -10, 'high.b': 12 }, hues({ hh: { green: 0.84 }, hs: { green: 0.3 } }))],
  ['Violet shade', node({ contrast: 104, 'lift.r': 2, 'lift.g': 1, 'lift.b': 8, 'middle.b': 4, saturation: 86 }, hues({ hh: { green: 0.72, violet: 0.38 }, hs: { green: 0.32 } }))],
  ['Honey', node({ contrast: 112, exposure: 0.28, 'lift.r': 4.6, 'lift.g': 2.4, 'middle.r': 9, 'middle.g': 5, 'middle.b': -5, 'high.r': 5, 'high.g': 4, 'high.b': -9, saturation: 84 })],
  ['Dusk rose', node({ contrast: 122, 'lift.m': 1.6, 'lift.b': 1.4, 'middle.r': 14, 'middle.g': -3, 'middle.b': 3, 'high.r': 4 }, hues({ hs: { green: 0.12, cyan: 0.2, violet: 0.2 } }))],
  ['Burnt skin', node({ contrast: 136, 'lift.b': 3, 'middle.r': 12, 'middle.g': 1, 'middle.b': -10, 'high.r': 8, 'high.g': 3, 'high.b': -16, boost: 12 }, hues({ hs: { green: 0.18, cyan: 0.2, violet: 0.12 } }))],
  ['Violet and fire', node({ contrast: 112, 'lift.r': 4, 'lift.b': 8, 'low.g': -5, 'middle.r': 14, 'middle.b': -4, 'high.r': 14, 'high.g': 3, 'high.b': -20, boost: 14 }, hues({ hs: { green: 0.16, cyan: 0.2 } }))],
  ['Old postcard', node({ contrast: 100, saturation: 92, 'lift.g': 2, 'lift.b': 4, 'middle.r': 8, 'high.r': 5 }, hues({ hh: { green: 0, yellow: 0.24, violet: 1, blue: 0.7 }, hs: { green: 0.46, violet: 0.66 } }))],
  ['Ash and amber', node({ exposure: -0.15, contrast: 104, 'middle.r': 24, 'middle.g': -2, 'middle.b': -16, 'high.r': 6, 'high.b': -4 }, { ...hues({ hs: { green: 0.02, cyan: 0.03, blue: 0.08, violet: 0.05, yellow: 0.2, orange: 0.66 } }), m: [[0, 0.075], [0.25, 0.2], [0.75, 0.72], [1, 0.92]] })],
]
