// The color grade of an item: up to sixteen nodes, one after the other. Each has its own wheels,
// curves, color selection and window. Settings are ordinary look properties named "n1.lift.r",
// so keyframes, undo, copying and saving work on them like on everything else.
import type { Curve, Look, Prop } from './look'
import { HOME, isSpace } from './spaces'

export const NODES = 16
export const WHEELS = ['lift', 'gamma', 'gain', 'offset'] as const
export const LOGS = ['low', 'middle', 'high'] as const
export const PARTS = ['m', 'r', 'g', 'b'] as const
type Row = [label: string, def: number, min: number, max: number, step?: number, unit?: string]
const TITLES: Record<string, string> = { lift: 'Lift', gamma: 'Gamma', gain: 'Gain', offset: 'Offset', low: 'Shadow', middle: 'Midtone', high: 'Highlight' }
const COLORS: Record<string, string> = { m: 'level', r: 'red', g: 'green', b: 'blue' }
export const FIELDS: Record<string, Row> = {
  exposure: ['Exposure', 0, -4, 4, 0.02],
  contrast: ['Contrast', 100, 0, 300, 1, '%'],
  pivot: ['Pivot', 43.5, 0, 100, 0.5, '%'],
  saturation: ['Saturation', 100, 0, 300, 1, '%'],
  boost: ['Boost', 0, -100, 100],
  hue: ['Hue rotate', 0, -180, 180, 1, '°'],
  temperature: ['Temperature', 0, -100, 100],
  tint: ['Tint', 0, -100, 100],
  shadows: ['Shadows', 0, -100, 100],
  highlights: ['Highlights', 0, -100, 100],
  detail: ['Detail', 0, -100, 100],
  blur: ['Blur', 0, 0, 100],
  sharpen: ['Sharpen', 0, 0, 100],
  mix: ['Strength', 100, 0, 100, 1, '%'],
  /** How far red, green and blue of the wheels change the color alone. */
  keep: ['Keep brightness', 0, 0, 100, 1, '%'],
  lowEnd: ['Low range', 33, 0, 100, 0.5, '%'],
  highStart: ['High range', 55, 0, 100, 0.5, '%'],
  qHue: ['Hue center', 0, 0, 360, 1, '°'],
  qWidth: ['Hue width', 100, 0, 100, 0.5, '%'],
  qSoftHue: ['Hue softness', 5, 0, 50, 0.5, '%'],
  qSatLow: ['Saturation from', 0, 0, 100, 0.5, '%'],
  qSatHigh: ['Saturation to', 100, 0, 100, 0.5, '%'],
  qSatSoft: ['Saturation softness', 5, 0, 50, 0.5, '%'],
  qLumLow: ['Brightness from', 0, 0, 100, 0.5, '%'],
  qLumHigh: ['Brightness to', 100, 0, 100, 0.5, '%'],
  qLumSoft: ['Brightness softness', 5, 0, 50, 0.5, '%'],
  qBlur: ['Selection blur', 0, 0, 100],
  wX: ['Window X', 50, -50, 150, 0.1, '%'],
  wY: ['Window Y', 50, -50, 150, 0.1, '%'],
  wW: ['Window width', 50, 1, 300, 0.5, '%'],
  wH: ['Window height', 50, 1, 300, 0.5, '%'],
  wRot: ['Window rotation', 0, -3600, 3600, 0.5, '°'],
  wSoft: ['Window softness', 25, 0, 100, 0.5, '%'],
}
for (const wheel of [...WHEELS, ...LOGS]) for (const part of PARTS) FIELDS[`${wheel}.${part}`] = [`${TITLES[wheel]} ${COLORS[part]}`, 0, -100, 100, 0.1]
/** How much of each color goes into each: "mx.rg" is the green that goes into red. */
export const MIXER = ['r', 'g', 'b'].flatMap((to) => ['r', 'g', 'b'].map((from) => `mx.${to}${from}`))
for (const name of MIXER) FIELDS[name] = [`${COLORS[name[4]][0].toUpperCase() + COLORS[name[4]].slice(1)} in ${COLORS[name[3]]}`, name[3] === name[4] ? 100 : 0, -400, 400, 1, '%']
export const wheelTitle = (wheel: string) => TITLES[wheel]
/** Curves over brightness, over hue, over brightness and over saturation. */
export const RGB_CURVES = ['m', 'r', 'g', 'b'] as const
export const HUE_CURVES = ['hh', 'hs', 'hl', 'ls', 'ss'] as const
export const WINDOWS = ['', 'ellipse', 'rect', 'linear']
/** How what a node made is laid over what came in. */
export const LAID: [string, string][] = [
  ['', 'In place of the picture'], ['screen', 'Screen'], ['add', 'Add'], ['subtract', 'Subtract'], ['multiply', 'Multiply'], ['overlay', 'Overlay'], ['soft-light', 'Soft light'], ['hard-light', 'Hard light'],
  ['darken', 'Darken'], ['lighten', 'Lighten'], ['difference', 'Difference'], ['color', 'Color'], ['luminosity', 'Brightness'],
]
/** Camera pictures that are stored flat, and what turns them into an ordinary picture. */
export const CAMERAS: [string, string][] = [
  ['', 'Ordinary picture'],
  ['slog3', 'Sony S-Log3, S-Gamut3.Cine'],
  ['logc3', 'ARRI LogC3, Wide Gamut'],
  ['vlog', 'Panasonic V-Log, V-Gamut'],
]

const each = <T>(make: (node: string) => [string, T][]) => Object.fromEntries(Array.from({ length: NODES }, (_, i) => make(`n${i + 1}`)).flat())
export const nodeProps = () =>
  each<Prop>((node) => Object.entries(FIELDS).map(([name, [label, def, min, max, step = 1, unit = '']]) => [`${node}.${name}`, { group: 'grade', label, def, min, max, step, unit }]))
const yes = (v: string) => v === '' || v === '1'
export const nodeStrings = (): Record<string, (v: string) => boolean> => ({
  camera: (v) => CAMERAS.some((c) => c[0] === v),
  /** Order of the nodes in use, such as "1,3,2". */
  nodes: (v) => v === '' || (/^\d\d?(,\d\d?)*$/.test(v) && v.split(',').every((n, i, all) => Number(n) >= 1 && Number(n) <= NODES && n === String(Number(n)) && all.indexOf(n) === i)),
  gradeOff: yes,
  ...each<(v: string) => boolean>((node) => [
    [node + '.off', yes],
    [node + '.name', (v) => v.length <= 40],
    [node + '.select', yes],
    [node + '.selectInvert', yes],
    [node + '.window', (v) => WINDOWS.includes(v)],
    [node + '.windowInvert', yes],
    [node + '.laid', (v) => LAID.some((l) => l[0] === v)],
    // The color space the picture comes in, and the one this node makes of it before anything else.
    [node + '.from', (v) => v === '' || isSpace(v)],
    [node + '.to', (v) => v === '' || isSpace(v)],
    // A color table (.cube) that the colors go through at the end of this node.
    [node + '.lut', (v) => /^[-a-z0-9]{0,80}$/i.test(v)],
  ]),
})
/** Whether a setting belongs to a color node. */
export const isNodeName = (name: string) => /^n([1-9]|1[0-6])\./.test(name)
export const isNodeCurve = (name: string) => isNodeName(name) && /^n\d+\.(m|r|g|b|hh|hs|hl|ls|ss)$/.test(name)
export const order = (look: Look | null | undefined) => (look?.s?.nodes ? look.s.nodes.split(',').map(Number) : [])

export interface NodeAt {
  id: number
  n: Record<string, number>
  select: boolean
  selectInvert: boolean
  window: string
  windowInvert: boolean
  laid: string
  lut: string
  /** Three rows of 256 RGBA numbers: red green blue master, hue curves, saturation over saturation. */
  curves?: Float32Array
  curveKey: string
  hueCurves: boolean
  /** From one color space to another, and whether that is all this node does. */
  space?: [from: string, to: string]
  plain: boolean
}
/** What to show of one node: its color selection, or the picture before or after it. */
export type Peek = 'matte' | 'input' | 'output'
export interface Grade { camera: string; nodes: NodeAt[] }

const tables = new Map<string, Float32Array>()
/** Smooth line through the points without overshooting them. `loop` joins the ends, for hue. */
export function floats(points: Curve | undefined, loop = false): Float32Array | undefined {
  if (!points || points.length < 2) return
  let p = points.slice().sort((a, b) => a[0] - b[0]).filter((q, i, a) => !i || q[0] - a[i - 1][0] > 1e-4)
  if (p.length < 2) return
  if (loop) {
    // The first and last point are the same hue.
    if (p[0][0] < 1e-3 && p[p.length - 1][0] > 0.999) p = p.slice(0, -1)
    p = [...p.slice(-2).map(([x, y]): [number, number] => [x - 1, y]), ...p, ...p.slice(0, 2).map(([x, y]): [number, number] => [x + 1, y])]
  }
  const n = p.length,
    d = p.slice(1).map((q, i) => (q[1] - p[i][1]) / (q[0] - p[i][0])),
    m = p.map((_, i) => (i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2))
  for (let i = 0; i < n - 1; i++) {
    if (!d[i]) {
      m[i] = m[i + 1] = 0
      continue
    }
    const s = Math.hypot(m[i] / d[i], m[i + 1] / d[i])
    if (s > 3) (m[i] *= 3 / s, (m[i + 1] *= 3 / s))
  }
  const out = new Float32Array(256)
  for (let i = 0, j = 0; i < 256; i++) {
    const x = i / 255
    while (j < n - 2 && x > p[j + 1][0]) j++
    if (x <= p[0][0]) out[i] = p[0][1]
    else if (x >= p[n - 1][0]) out[i] = p[n - 1][1]
    else {
      const h = p[j + 1][0] - p[j][0],
        u = (x - p[j][0]) / h
      out[i] = p[j][1] * (1 + 2 * u) * (1 - u) ** 2 + h * m[j] * u * (1 - u) ** 2 + p[j + 1][1] * u * u * (3 - 2 * u) + h * m[j + 1] * u * u * (u - 1)
    }
  }
  return out
}
function curvesOf(look: Look, node: string) {
  const own = Object.entries(look.c ?? {}).filter(([name]) => name.startsWith(node + '.'))
  if (!own.length) return
  const key = JSON.stringify(own)
  let table = tables.get(key)
  if (!table) {
    table = new Float32Array(256 * 4 * 3)
    const get = (name: string) => floats((look.c as Record<string, Curve>)[`${node}.${name}`], name[0] === 'h')
    const rows = [['r', 'g', 'b', 'm'], ['hh', 'hs', 'hl', 'ls'], ['ss']].map((row) => row.map(get))
    for (let i = 0; i < 256; i++) for (let row = 0; row < 3; row++) for (let j = 0; j < 4; j++) table[(row * 256 + i) * 4 + j] = rows[row][j]?.[i] ?? (row ? 0.5 : i / 255)
    if (tables.size > 128) tables.clear()
    tables.set(key, table)
  }
  return { key, table, hue: own.some(([name]) => (HUE_CURVES as readonly string[]).includes(name.slice(node.length + 1))) }
}
/** The grade at one instant, or undefined when it changes nothing. `value` reads one property. `shown` is listed even when it does nothing. */
export function gradeAt(look: Look, value: (name: string) => number, shown = 0): Grade | undefined {
  const camera = look.s?.camera ?? ''
  if (!camera && !look.s?.nodes) return
  if (look.s?.gradeOff && !shown) return
  const nodes: NodeAt[] = []
  for (const id of order(look)) {
    const node = 'n' + id
    if (look.s?.[node + '.off'] && id !== shown) continue
    const n: Record<string, number> = {}
    const laid = look.s?.[node + '.laid'] ?? '', lut = look.s?.[node + '.lut'] ?? ''
    let used = id === shown || !!laid || !!lut
    for (const [name, row] of Object.entries(FIELDS)) {
      n[name] = value(`${node}.${name}`)
      if (n[name] !== row[1] && name !== 'mix' && name !== 'keep' && !/^[qw][A-Z]|^lowEnd$|^highStart$|^pivot$/.test(name)) used = true
    }
    const curves = curvesOf(look, node), from = look.s?.[node + '.from'] ?? '', to = look.s?.[node + '.to'] || HOME, space: NodeAt['space'] = from && from !== to ? [from, to] : undefined
    if (!used && !curves && !space) continue
    nodes.push({
      id, n, lut, space, plain: !used && !curves, curves: curves?.table, curveKey: curves?.key ?? '', hueCurves: !!curves?.hue,
      select: !!look.s?.[node + '.select'], selectInvert: !!look.s?.[node + '.selectInvert'],
      window: look.s?.[node + '.window'] ?? '', windowInvert: !!look.s?.[node + '.windowInvert'], laid,
    })
  }
  return camera || nodes.length ? { camera, nodes } : undefined
}
