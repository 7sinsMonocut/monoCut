// What the color page of DaVinci Resolve becomes in monoCut: its nodes as color nodes, and the effects
// that come with it. How lift, gamma, gain, offset and "Lum Mix" act was taken from published
// measurements; what nobody has measured is only near and said to be.
import { lastOf, missing, NODE_TABLE } from './find'
import type { Read, Said } from './fxmap'
import { isNum } from './drx'
import { Curve, isPoints, join, map, type Effect, type Num } from './model'
import { traced, type Paint } from './paint'
import { HOME } from '../spaces'

type Maker = (r: Read, p: Paint, e: Effect) => Said
const SAME: Said = { how: 'same' }
const close = (note?: string): Said => ({ how: 'close', note })
const left = (note?: string): Said => ({ how: 'left', note })
const once = (done: boolean, said: Said = close()): Said => (done ? said : left('the same effect twice on one item'))
const many = () => left('more color steps than monoCut has')
type Line = (v: number) => number

/** A path of curved pieces: a point, two handles, the next point. Gives the height at a place. */
export function bent(points: [number, number][], scale = 1): Line {
  const path: [number, number][] = [], q = points.map(([x, y]): [number, number] => [x / scale, y / scale]), curved = q.length % 3 === 1
  if (!curved) path.push(...q)
  else
    for (let i = 0; i + 3 < q.length; i += 3)
      for (let k = i ? 1 : 0; k <= 16; k++) {
        const u = k / 16, w = 1 - u, at = (n: 0 | 1) => w * w * w * q[i][n] + 3 * w * w * u * q[i + 1][n] + 3 * w * u * u * q[i + 2][n] + u * u * u * q[i + 3][n]
        path.push([at(0), at(1)])
      }
  if (!path.length) path.push(...q)
  path.sort((a, b) => a[0] - b[0])
  return (x) => {
    if (!path.length) return x
    let i = 0
    while (i < path.length - 1 && path[i + 1][0] < x) i++
    const a = path[i], b = path[i + 1]
    return !b || x <= a[0] ? a[1] : a[1] + ((b[1] - a[1]) * (x - a[0])) / Math.max(1e-9, b[0] - a[0])
  }
}
const flat = (f: Line, rest: Line, near = 0.003) => [0, 0.1, 0.25, 0.4, 0.5, 0.6, 0.75, 0.9, 1].every((x) => Math.abs(f(x) - rest(x)) < near)
/** Ways to lay one picture over another, by their number in the file. */
export const MODES = [
  'normal', 'add', 'subtract', 'difference', 'multiply', 'screen', 'overlay', 'hard-light', 'soft-light', 'darken', 'lighten', 'color-dodge', 'color-burn', 'exclusion', 'hue', 'saturation', 'color', 'luminosity',
  'divide', 'add', 'linear-burn', 'linear-light', 'vivid-light', 'pin-light', 'hard-mix', 'lighter-color', 'darker-color', 'normal',
]
/** The nearest one that a color node has. */
const NEAREST: Record<string, string> = { normal: '', 'color-dodge': 'screen', 'color-burn': 'multiply', exclusion: 'difference', hue: 'color', saturation: '', divide: 'screen', 'linear-burn': 'multiply', 'linear-light': 'hard-light', 'vivid-light': 'hard-light', 'pin-light': 'hard-light', 'hard-mix': 'hard-light', 'lighter-color': 'lighten', 'darker-color': 'darken' }
/** The zones of the HDR palette: whether they reach down or up, and to how many stops from middle gray. */
const ZONES: Record<string, [up: boolean, edge: number]> = { Black: [false, -4], Dark: [false, -1.5], Shadow: [false, 1], Light: [true, -1], Highlight: [true, 1.5], Specular: [true, 4], Global: [true, -99] }
const SLICES = [0, 25, 60, 120, 180, 240, 300]

/** Which color space a name of Resolve means. */
const COLORS: [RegExp, string][] = [
  [/^(TIMELINE|AUTO|USE|PROJECT)/, 'rec709'], [/DWG|DAVINCI/, 'dwg'], [/SGAMUT3_?CINE|S_GAMUT3_CINE/, 'sgamut3cine'], [/SGAMUT|S_GAMUT/, 'sgamut3'], [/LOGC4|WG_?4|AWG4/, 'awg4'], [/ARRI|ALEXA|AWG/, 'awg3'],
  [/VLOG|V_?GAMUT/, 'vgamut'], [/CINEMA_?GAMUT|CANON/, 'cinema'], [/RWG|RED_?WIDE/, 'rwg'], [/BMD|BLACKMAGIC/, 'bmdwide'], [/D_?GAMUT|DJI/, 'dgamut'], [/APPLE_?WG|APPLE_?WIDE/, 'applewide'],
  [/ACES.*(AP0|2065)|AP0/, 'ap0'], [/ACES|AP1/, 'ap1'], [/2020|2100|FGAMUT|FUJI|NIKON|APPLE_LOG/, 'rec2020'], [/P3/, 'p3'], [/709|SRGB/, 'rec709'],
]
const LIGHTS: [RegExp, string][] = [
  [/^(TIMELINE|AUTO|USE|PROJECT)/, 'g24'], [/DAV_?INTER|DAVINCI_INTER/, 'davinci'], [/SLOG_?3/, 'slog3'], [/SLOG_?2/, 'slog2'], [/LOGC_?4/, 'logc4'], [/LOGC|ARRI|ALEXA/, 'logc3'], [/VLOG/, 'vlog'],
  [/CANON.*2|CLOG_?2/, 'clog2'], [/CANON.*3|CLOG_?3/, 'clog3'], [/FLOG_?2/, 'flog2'], [/FLOG/, 'flog'], [/N_?LOG/, 'nlog'], [/DLOG/, 'dlog'], [/LOG3G10/, 'log3g10'], [/APPLE_?LOG/, 'applelog'], [/BMDFILM|BMD_FILM|BLACKMAGIC/, 'bmdfilm5'],
  [/ACESCCT|ACESCC/, 'acescct'], [/CINEON/, 'cineon'], [/LINEAR/, 'linear'], [/SRGB/, 'srgb'], [/TWOPOINTFOUR|2_?4/, 'g24'], [/TWOPOINTTWO|2_?2/, 'g22'], [/TWOPOINTSIX|2_?6/, 'g26'], [/APPLE_GAMMA|QUICKTIME/, 'g22'], [/709/, 'g24'],
]
const nameOf = (list: [RegExp, string][], v: unknown) => (typeof v === 'string' && v ? list.find(([re]) => re.test(v))?.[1] : list[0][1])

function space(p: Paint, e: Effect): Said {
  const [a, b, c, d] = [nameOf(COLORS, e.p.inputColorSpace), nameOf(LIGHTS, e.p.inputGamma), nameOf(COLORS, e.p.outputColorSpace), nameOf(LIGHTS, e.p.outputGamma)]
  if (!a || !b || !c || !d) return left(`a color space that monoCut does not know: ${[!a && e.p.inputColorSpace, !b && e.p.inputGamma, !c && e.p.outputColorSpace, !d && e.p.outputGamma].filter(Boolean).join(', ')}`)
  if (a === c && b === d) return SAME
  const n = p.node('Color space')
  if (!n) return many()
  p.s[n + '.from'] = `${a}/${b}`
  p.s[n + '.to'] = `${c}/${d}`
  return close('bright light bends into the picture in monoCut’s way')
}

function node(r: Read, p: Paint, e: Effect): Said {
  const v = e.p, has = (id: string) => v[id] !== undefined, num = (id: string, def = 0): Num => (isNum(v[id]) ? (v[id] as Num) : def)
  const used = (id: string, def = 0) => v[id] instanceof Curve || (typeof v[id] === 'number' && Math.abs((v[id] as number) - def) > 1e-4)
  const lost: string[] = [], rough: string[] = []
  let n = ''
  const put = (field: string, x: Num) => p.set(`${n}.${field}`, x)
  const keyed = Object.keys(v).some((k) => k.startsWith('83000') && Number('0x' + k) >= 0x8300002 && Number('0x' + k) <= 0x8300019), way = r.now('88300001')
  if (way === 2 && keyed) return left('it changes only colors that are picked by red, green and blue')
  if (way === 6 && has('830002a')) return left('it changes only colors that are picked with the 3D selection')
  if (Object.keys(v).some((k) => k.startsWith('8c2') || /mask/i.test(k))) lost.push('its mask')
  if (has('single')) return left('it works on one of the three colors only')
  const channels = ['c0000052', 'c0000053', 'c0000054'].map((id) => r.now(id, 1) !== 0)
  if (has('c0000096')) {
    // Hue, saturation and brightness as three channels: with only the middle one on, gain is saturation.
    const more = map(num('600001e', 1), (x) => x * 100)
    if (r.now('c0000096') !== 23 || channels[0] || !channels[1] || channels[2]) return left('it treats hue, saturation and brightness like three colors')
    if (!(n = p.node(e.name) ?? '')) return many()
    put('saturation', more)
    return p.idle(n) ? left('it works on the saturation alone') : close('near: works on the saturation alone')
  }
  if (channels.some((on) => !on)) lost.push('that it leaves some of the three colors alone')
  // Straight light: the picture is turned into it before the node and back afterwards.
  const now = Object.entries(p.s).filter(([k, s]) => k.endsWith('.to') && s).pop()?.[1] ?? HOME, straight = has('c0000097') && r.now('c0000097') === 6 && !now.endsWith('/linear')
  if (has('c0000097') && r.now('c0000097') !== 6) lost.push('the curve of light it works in')
  n = p.node(e.name) ?? ''
  if (!n) return many()

  // --- Wheels. The fourth value is the brightness, and "Lum Mix" says how far the three others leave it alone.
  const mixed = r.now('8600000b', 1), WHEELS: [string, string[], number, Line][] = [
    ['lift', ['6000018', '6000019', '600001a', '600001b'], 0, (x) => (x / 0.35) * 100],
    ['gain', ['600001d', '600001e', '600001f', '6000020'], 1, (x) => (Math.log2(Math.max(0.03, x)) / 1.2) * 100],
    ['gamma', ['6000022', '6000023', '6000024', '6000025'], 0, (x) => (Math.log2(Math.max(0.05, 1 + x)) / 1.6) * 100],
  ]
  for (const [wheel, ids, def, f] of WHEELS) {
    if (!ids.some((id) => used(id, def))) continue
    const [R, G, B, M] = ids.map((id) => map(num(id, def), f)), all = mixed > 0.001 ? M : join([R, G, B], (a, b, c) => (a + b + c) / 3), own = [R, G, B].map((c) => join([c, all], (a, b) => a - b))
    put(wheel + '.m', all)
    own.forEach((c, i) => put(`${wheel}.${'rgb'[i]}`, c))
    if (mixed > 0.001 && own.some((c) => c instanceof Curve || Math.abs(c) > 0.05)) put('keep', mixed * 100)
    if ([R, G, B, M].some((c) => typeof c === 'number' && Math.abs(c) > 200)) rough.push('a very strong ' + wheel)
  }
  ;['600007d', '600007e', '600007f'].forEach((id, i) => used(id) && put(`offset.${'rgb'[i]}`, map(num(id), (x) => ((x * 0.18) / 0.35) * 100)))
  ;[['low', 0xc2], ['middle', 0xc5], ['high', 0xc8]].forEach(([part, from]) =>
    ['r', 'g', 'b'].forEach((c, i) => {
      const id = (0x86000000 + (from as number) + i).toString(16)
      if (used(id)) (put(`${part}.${c}`, map(num(id), (x) => x * 100)), rough.push('log wheels'))
    }),
  )
  if (used('860000cb', 0.333)) put('lowEnd', map(num('860000cb'), (x) => x * 100))
  if (used('860000cc', 0.45)) put('highStart', map(num('860000cc'), (x) => (1 - x) * 100))

  // --- Sliders
  const slider = (id: string, field: string, f: Line, def = 0, about = '') => {
    if (!used(id, def)) return
    put(field, map(num(id, def), f))
    if (about) rough.push(about)
  }
  slider('860000c1', 'contrast', (x) => x * 100, 1, 'contrast')
  slider('860000c0', 'pivot', (x) => x * 100, 0.435)
  slider('6000005', 'saturation', (x) => x * 100, 1)
  slider('6000004', 'hue', (x) => x * 180, 0, 'turned hues')
  slider('86000115', 'temperature', (x) => x / 45, 0, 'temperature')
  slider('86000116', 'tint', (x) => x * 0.7, 0, 'tint')
  slider('86000113', 'detail', (x) => x * 0.5, 0, 'midtone detail')
  slider('86000112', 'boost', (x) => x, 0, 'color boost')
  slider('86000110', 'highlights', (x) => x * 0.8, 0, 'highlights')
  slider('86000111', 'shadows', (x) => x * 0.8, 0, 'shadows')
  const radius = ['86000052', '86000053', '86000054'].filter((id) => used(id)).map((id) => num(id))
  if (radius.length) {
    const mean = join(radius, (...all) => all.reduce((a, b) => a + b, 0) / all.length)
    put('blur', map(mean, (x) => (x > 0 ? Math.min(100, Math.sqrt(x) * 45) : 0)))
    put('sharpen', map(mean, (x) => (x < 0 ? Math.min(100, -x * 100) : 0)))
    rough.push('blur')
  }
  const strength = ['c300019', 'c30001a', 'c30001d', 'c30001e']
  if (strength.some((id, i) => used(id, i % 2 ? 0 : 1))) put('mix', join(strength.map((id, i) => num(id, i % 2 ? 0 : 1)), (g, o, G, O) => Math.max(0, Math.min(1, (g + o) * G + O)) * 100))
  const cross = [0xa7, 0xa8, 0xa9, 0xaa, 0xab, 0xac, 0xad, 0xae, 0xaf].map((k) => (0x86000000 + k).toString(16))
  if (cross.some((id, i) => used(id, i % 4 ? 0 : 1))) {
    cross.forEach((id, i) => put(`mx.${'rgb'[Math.floor(i / 3)]}${'rgb'[i % 3]}`, map(num(id, i % 4 ? 0 : 1), (x) => x * 100)))
  }

  // --- Curves over brightness, and the HDR zones, which become curves
  const parts: Record<'r' | 'g' | 'b' | 'm', Line[]> = { r: [], g: [], b: [], m: [] }
  const zones = Object.keys(ZONES).filter((z) => has(`zone.${z}.light`))
  if (zones.length) {
    const angle = { r: 104, g: 241, b: 347 }, say = (z: string, part: string, def = 0) => r.now(`zone.${z}.${part}`, def)
    const weight = (z: string, stops: number) => {
      const [up, edge] = ZONES[z], at = r.now(`edge.${z}`, edge), w = Math.max(0, Math.min(1, 0.5 + (stops - at) / 2))
      return z === 'Global' ? 1 : up ? w * w * (3 - 2 * w) : 1 - w * w * (3 - 2 * w)
    }
    const moved = (c: 'r' | 'g' | 'b' | 'm') => (x: number) => {
      const lin = x ** 2.4, stops = Math.log2(Math.max(1e-6, lin) / 0.18), turn = c === 'm' ? undefined : (angle[c] * Math.PI) / 180
      let by = 0
      for (const z of zones) by += weight(z, stops) * (c === 'm' ? say(z, 'light') : 1.5 * (say(z, 'x') * Math.cos(turn!) + say(z, 'y') * Math.sin(turn!)))
      return x * 2 ** (by / 2.4)
    }
    for (const c of ['r', 'g', 'b', 'm'] as const) parts[c].push(moved(c))
    const sat = zones.filter((z) => Math.abs(say(z, 'sat', 1) - 1) > 1e-3)
    if (sat.some((z) => z !== 'Global')) p.c[n + '.ls'] = traced((x) => 0.5 * sat.reduce((m, z) => m * (1 + (say(z, 'sat', 1) - 1) * weight(z, Math.log2(Math.max(1e-6, x ** 2.4) / 0.18))), 1))
    else if (sat.length) p.times(n + '.saturation', say('Global', 'sat', 1) * 100)
    rough.push('HDR wheels')
  }
  if (used('86000303')) parts.m.push((x) => x + r.now('86000303') * 0.1 * (1 - x))
  const own = { r: '86000506', g: '86000507', b: '86000508', m: '86000509' } as const, lines = Object.fromEntries(Object.entries(own).map(([c, id]) => [c, isPoints(v[id]) ? bent(v[id].points.filter((q) => q[0] > -1000), 1023) : undefined])) as Record<'r' | 'g' | 'b' | 'm', Line | undefined>
  const rest: Line = (x) => x, rgb = [lines.r, lines.g, lines.b].map((f) => f ?? rest), light = lines.m
  if (rgb.every((f) => flat(f, rgb[0]))) {
    // All four move together unless they were split, so the one for brightness says the same.
    if (!flat(rgb[0], rest)) parts.m.push(rgb[0])
    else if (light && !flat(light, rest)) (parts.m.push(light), rough.push('its curve for brightness'))
  } else {
    ;(['r', 'g', 'b'] as const).forEach((c, i) => parts[c].push(rgb[i]))
    if (light && !flat(light, rest) && !rgb.some((f) => flat(f, light))) rough.push('its curve for brightness')
  }
  for (const [c, list] of Object.entries(parts)) {
    const f: Line = (x) => list.reduce((y, g) => Math.max(0, Math.min(1, g(y))), x)
    if (list.length && !flat(f, rest, 0.002)) p.c[`${n}.${c}`] = traced(f)
  }

  // --- Curves over hue, brightness and saturation. Up is less in the file.
  const over: [string, string, Line][] = [
    ['86000400', 'hh', (y) => 0.5 + ((0.5 - y) * 360) / 180], ['86000401', 'hs', (y) => 1 - y], ['86000402', 'hl', (y) => 0.5 + (2 * (1 - y) - 1) / 1.6], ['86000403', 'ls', (y) => 1 - y], ['86000404', 'ss', (y) => 1 - y],
  ]
  for (const [id, name, f] of over) {
    const q = v[id]
    if (!isPoints(q) || q.points.length < 2) continue
    const line = bent(q.points)
    if (!flat(line, () => 0.5)) (p.c[`${n}.${name}`] = traced((x) => f(line(x)))), rough.push('curves over hue')
  }
  if (isPoints(v['86000405']) && !flat(bent(v['86000405'].points), () => 0.5)) lost.push('its curve of saturation against brightness')
  // --- Slices of colors
  if (['86000600', '86000602', '86000605'].some((id, i) => used(id, i === 1 ? 1 : 0)) || has('slice.0.sat')) {
    const [sat, hue, deep] = [1, 0, 0].map((def, k) => SLICES.map((_, i) => r.now(`slice.${i}.${['sat', 'hue', 'density'][k]}`, def)))
    const ring = (name: string, values: number[], def: number, f: Line) => {
      if (values.every((x) => Math.abs(x - def) < 1e-3)) return
      if (p.c[`${n}.${name}`]) return void lost.push('its slices of colors')
      p.c[`${n}.${name}`] = [...SLICES, 360].map((h, i): [number, number] => [h / 360, Math.max(0, Math.min(1, f(values[i % 7])))].map((x) => Math.round(x * 1e4) / 1e4) as [number, number])
    }
    ring('hs', sat, 1, (x) => x / 2)
    ring('hh', hue, 0, (x) => 0.5 - x / 4)
    ring('hl', deep.map((x) => x + r.now('86000600')), 0, (x) => 0.5 - x * 0.4)
    if (used('86000602', 1)) p.times(n + '.saturation', r.now('86000602', 1) * 100)
    if (used('86000605')) p.plus(n + '.hue', -r.now('86000605') * 45)
    rough.push('slices of colors')
  }
  if (r.now('86000138')) lost.push('the color warper')
  const mode = MODES[r.now('c0000043')] ?? 'normal'
  if (mode !== 'normal') {
    const near = NEAREST[mode] ?? mode
    if (near) p.s[n + '.laid'] = near
    if (near !== mode) (near ? rough : lost).push(`laid over the picture as “${mode.replace('-', ' ')}”`)
  }
  let script = ''
  if (typeof v[NODE_TABLE] === 'string' && v[NODE_TABLE]) {
    const name = lastOf(v[NODE_TABLE]), extra = p.extra?.(name)
    if (extra && 'lut' in extra) p.s[n + '.lut'] = extra.lut
    else if (extra) script = extra.plug
    else lost.push(missing(name))
  }
  if (script && p.effect(script)) rough.push('its script runs after all color nodes')
  if (['c400001', 'c400002', 'c400003', 'c400004'].some((id) => used(id))) lost.push('noise reduction')

  // A node that changes nothing needs no place either.
  if (p.idle(n)) return lost.length ? left(lost.join(', ')) : script ? close('near: ' + rough.join(', ')) : SAME
  // --- Which colors, and where
  if (keyed && way !== 6) {
    const q = (id: number, def = 0) => r.now((0x8300000 + id).toString(16), def) * 100, width = q(0xf, 1)
    p.s[n + '.select'] = '1'
    if (way !== 4 && width > 0 && width < 60) {
      // Half of it lies on either side until it is moved.
      put('qHue', (((q(0xe) + (q(0x10, 0.5) - 50) * (width / 100)) * 3.6) % 360 + 360) % 360)
      put('qWidth', width)
      put('qSoftHue', Math.min(50, q(0x11)))
    }
    if (way !== 4) (put('qSatHigh', q(0x12, 1) < q(0x13) + 0.5 ? 100 : q(0x12, 1)), put('qSatLow', q(0x13)), put('qSatSoft', Math.min(50, Math.max(q(0x14), q(0x15)))))
    put('qLumHigh', q(0x16, 1))
    put('qLumLow', q(0x17))
    put('qLumSoft', Math.min(50, Math.max(q(0x18), q(0x19))))
    rough.push('the selection of colors')
  }
  window(r, n, p, e, lost, rough)
  if (straight) {
    const light = now.split('/')[0] + '/linear', back = p.node('Back from straight light')
    if (back) Object.assign(p.s, { [n + '.from']: now, [n + '.to']: light, [back + '.from']: light, [back + '.to']: now })
    else lost.push('that it works in straight light')
  }
  const about = [...new Set(rough.filter(Boolean))]
  if (lost.length) return close('without ' + [...new Set(lost)].join(', '))
  return about.length ? close('near: ' + about.join(', ')) : SAME
}
/** A script that the person has as a file as well. */
function script(r: Read, p: Paint, e: Effect): Said {
  const path = e.p.DCTLs
  if (typeof path !== 'string' || !path) return left('a script, which runs only in Resolve')
  const name = lastOf(path), extra = p.extra?.(name)
  if (/\.dctle$/i.test(name)) return left(`the script “${name}” is locked by its maker and runs only in Resolve`)
  if (!extra) return left('the script ' + missing(name))
  if ('lut' in extra) return left()
  const set: Record<string, Num> = {}, rest: string[] = []
  for (const [k, v] of Object.entries(e.p)) if (/Param\d+$/.test(k)) {
    if (extra.stored[k] && isNum(v)) set[extra.stored[k]] = v
    else rest.push(k)
  }
  if (!p.effect(extra.plug, set)) return left('the same script twice on one item')
  const later = Object.keys(p.s).some((k) => /^n\d+\./.test(k))
  return later || rest.length ? close([later && 'the script runs after all color nodes', rest.length && `${rest.length} of its settings ${rest.length === 1 ? 'stays' : 'stay'} as usual`].filter(Boolean).join(', ')) : SAME
}
/** The switch that turns a window around, one for each kind. */
const OUTSIDE: Record<string, string> = { ellipse: '88500009', rect: '88700010', shape: '88d00003', linear: '88f00002' }
/** A window that limits a node. Resolve counts in pixels from the middle, upwards. */
function window(r: Read, n: string, p: Paint, e: Effect, lost: string[], rough: string[]) {
  const v = e.p, W = r.now('width', 1920), H = r.now('height', 1080), k = W / 1920, num = (id: string, def = 0): Num => (isNum(v[id]) ? (v[id] as Num) : def), put = (field: string, x: Num) => p.set(`${n}.${field}`, x)
  const kinds = [v['8500006'] !== undefined && 'ellipse', isPoints(v['8700014']) && 'rect', isPoints(v['8d00006']) && 'shape', v['8f00005'] !== undefined && v['8f0000b'] !== undefined && 'linear'].filter(Boolean)
  if (!kinds.length) return
  if (kinds.length > 1) lost.push('all but one of its windows')
  const kind = kinds[0], table = { ellipse: '88500010', rect: '8870001e', shape: '88d00014', linear: '88f0000d' }[kind as 'ellipse'], m = (i: number) => num(`${table}.${i}`, i === 1 || i === 5 ? 1 : 0)
  if (r.now(OUTSIDE[kind as string])) p.s[n + '.windowInvert'] = '1'
  // Where a point of the window lies in the picture, also while the window follows something.
  const place = (x: Num, y: Num) => ({ x: join([m(1), m(2), m(3), x, y], (a, b, c, px, py) => a * px + b * py + c), y: join([m(4), m(5), m(6), x, y], (a, b, c, px, py) => a * px + b * py + c) })
  const size = join([m(1), m(4)], (a, b) => Math.hypot(a, b) || 1), spin = join([m(1), m(4)], (a, b) => (-Math.atan2(b, a) * 180) / Math.PI)
  const middle = (x: Num, y: Num) => {
    const q = place(x, y)
    put('wX', map(q.x, (a) => 50 + (a / W) * 100))
    put('wY', map(q.y, (a) => 50 - (a / H) * 100))
  }
  if (kind === 'ellipse') {
    const reach = join([num('8850000d', 288 * k), num('8500006', 1), size], (a, b, c) => a * b * c), lean = num('8500004')
    p.s[n + '.window'] = 'ellipse'
    middle(num('850000b'), num('850000c'))
    put('wW', join([reach, lean], (a, b) => ((2 * a * 2 ** -b) / W) * 100))
    put('wH', join([reach, lean], (a, b) => ((2 * a * 2 ** b) / H) * 100))
    put('wRot', join([num('8500001'), spin], (a, b) => a * 180 + b))
    put('wSoft', join([num('8500005', 33), size, reach], (a, b, c) => Math.min(100, ((a * b) / Math.max(1, c)) * 100)))
  } else if (kind === 'rect' || kind === 'shape') {
    const pts = (v[kind === 'rect' ? '8700014' : '8d00006'] as { points: [number, number][] }).points, xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]), [l, t, b, u] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
    if (!pts.length) return
    p.s[n + '.window'] = 'rect'
    middle((l + t) / 2 + r.now(kind === 'rect' ? '8700015' : '8d00009'), (b + u) / 2 + r.now(kind === 'rect' ? '8700016' : '8d0000a'))
    put('wW', map(size, (s) => (((t - l) * s) / W) * 100))
    put('wH', map(size, (s) => (((u - b) * s) / H) * 100))
    put('wRot', spin)
    const soft = kind === 'rect' ? ['8700009', '870000a', '870000b', '870000c'].reduce((a, id) => a + r.now(id), 0) / 4 : 30
    put('wSoft', Math.min(100, (soft / Math.max(1, Math.min(t - l, u - b) / 2)) * 100))
    if (kind === 'shape') rough.push('a drawn window became a box')
  } else {
    p.s[n + '.window'] = 'linear'
    middle(num('8f00005'), num('8f00006'))
    put('wRot', join([num('8f00003'), spin], (a, b) => a * 180 + b))
    put('wSoft', map(num('8f0000b', 2500), (a) => Math.min(100, a / 100)))
  }
  rough.push('its window')
}

/** The plug-ins of Resolve that monoCut has something for. Settings that were never published are left at ours. */
export const RESOLVE: [RegExp, Maker][] = [
  [/^Resolve node$/, node],
  [/^Resolve forks$/, () => close('they run one after another, as monoCut’s color nodes do')],
  [/^Resolve old grade$/, () => left('saved by a version before 12, in another form')],
  [/^Resolve sizing$/, (r, p) => {
    const both = r.num('10310003', 1)
    return once(p.effect('frame', { x: map(r.num('10310005'), (v) => 50 + v * 100), y: map(r.num('10310006'), (v) => 50 - v * 100), wide: join([both, r.num('10310001', 1)], (a, b) => a * b * 100), tall: join([both, r.num('10310002', 1)], (a, b) => a * b * 100), turn: map(r.num('10310004'), (v) => -v) }))
  }],
  [/^Resolve lean$/, (r, p) => once(p.effect('pinned', lean(r.now('yaw'), r.now('pitch'))), r.moves('yaw', 'pitch') ? close('as it is at the beginning') : close())],
  [/colorspacetransform(v2)?$/, (_, p, e) => space(p, e)],
  [/\.(dctl|dcttransition)$/i, script],
  [/acestransform$|gamutlimiter$|gmsatcomp(v2)?$|chromaticadaptation$/, () => left('it works between color spaces. The nodes of monoCut have “Color space” for that')],
  [/filmgrain$/, (r, p) => (p.plus('grain', map(r.num('GrainStrength', 0.45), (v) => Math.min(60, Math.abs(v) * 45))), close())],
  [/filmlook$|dehancer|filmconvert|filmbox/i, (_, p) => {
    const n = p.node('Film look')
    if (!n) return many()
    p.c[n + '.m'] = [[0, 0.035], [0.22, 0.19], [0.5, 0.52], [0.8, 0.84], [1, 0.965]]
    p.set(n + '.saturation', 92)
    p.set(n + '.high.r', 5)
    p.set(n + '.low.b', 4)
    p.plus('grain', 12)
    return close('a film look of monoCut’s own')
  }],
  [/halation/i, (_, p) => once(p.effect('dream', { power: 45, haze: 0 }, { ink: '#ff5a32' }))],
  [/\.glow$/, (r, p) => once(p.effect('dream', { power: 60, haze: 8 }, { ink: r.color('glowColor') }))],
  [/gaussianblur$|boxblur$/, (r, p, e) => {
    const [a, b] = [r.now('HStrength', 0.5), r.now('VStrength', r.now('HStrength', 0.5))]
    if (e.p.HStrength !== undefined && Math.max(Math.abs(a), Math.abs(b)) < 1e-3) return SAME
    p.plus('blur', Math.min(100, Math.max(a, b) * 24))
    return close()
  }],
  [/directionalblur$/, (r, p) => once(p.effect('motion', { reach: map(r.num('BlurStrength', 0.25), (v) => Math.min(100, v * 20)), way: map(r.num('BlurAngle'), (v) => -v) }))],
  [/radialblur$/, (r, p) => once(p.effect('whirl', { turn: map(r.num('SmoothStrength', 0.25), (v) => Math.min(180, v * 40)) }))],
  [/zoomblur$/, (r, p) => once(p.effect('rush', { power: map(r.num('SmoothStrength', 0.25), (v) => Math.min(100, v * 100)) }))],
  [/tiltshiftblur$/, (_, p) => once(p.effect('tiltshift'))],
  [/lensblur$|aperturediffraction$/, (_, p, e) => (/blur/.test(e.match) ? (p.plus('blur', 10), close('soft instead of lens-shaped')) : once(p.effect('glints')))],
  [/lightray$/, (_, p) => once(p.effect('rays'))],
  [/lensflare(v\d)?$|lensreflections$/, (_, p) => once(p.effect('spark', { power: 90 }))],
  [/prismblur$|chromaticaberration$/, (_, p) => once(p.effect('fringe', { power: 45 }))],
  [/analogdamage$/, (_, p) => once(p.effect('tape'))],
  [/filmdamage$/, (_, p) => once(p.effect('oldfilm'))],
  [/scanline(v2)?$/, (_, p) => once(p.effect('crt'))],
  [/camerashake$/, (r, p) => once(p.effect('shaking', { power: map(r.num('MotionScale', 0.5), (v) => Math.min(100, v * 40)) }))],
  [/flickeraddition$/, (_, p) => once(p.effect('flicker'))],
  [/mosaicblur$/, (_, p) => once(p.effect('mosaic'))],
  [/\.mirror$/, (_, p) => once(p.effect('mirror'))],
  [/\.ripple$/, (_, p) => once(p.effect('ripple'))],
  [/\.waviness$/, (_, p) => once(p.effect('waves'))],
  [/\.vortex$/, (_, p) => once(p.effect('swirl'))],
  [/\.dent$|lensdistortion$/, (r, p) => once(p.effect('bulge', { power: map(r.num('distortionAmountR', 0.25), (v) => Math.max(-100, Math.min(100, v * 100))) }))],
  [/\.dropshadow$/, (_, p) => once(p.effect('shade'))],
  [/\.emboss$/, (_, p) => once(p.effect('emboss'))],
  [/\.(edgedetect|sketch)$/, (_, p, e) => once(p.effect(/sketch/.test(e.match) ? 'pencil' : 'ink'))],
  [/\.(watercolor|abstraction|stylize)$/, (_, p) => once(p.effect('paint'))],
  [/\.invertcolor$/, (_, p) => once(p.effect('negative'), SAME)],
  [/\.grid$/, (_, p) => once(p.effect('grid'))],
  [/\.(motiontrails|smear|stopmotion)$/, (_, p, e) => (/stop/.test(e.match) ? left('holds single frames. “Frame rate” of a clip does that here') : once(p.effect('ghosts')))],
  [/\.vignette$/, (_, p) => (p.plus('vignette', 45), close())],
  [/\.(sharpen|sharpenedge|sharpenedgeplugin|softsharpenskin|detailrecovery|texturepop|contrastpop)$/, (_, p) => once(p.effect('crisp', { mix: 60 }))],
  [/\.transform$/, () => left('its settings are not known')],
  [/\.(noisereduction|deband|deflicker|timelapsedeflicker|dustbuster(v2)?|deadpixelfixer(v2)?|patchreplacer|objectremoval|framereplacer|videorestoration|colorstabilizer)$/, () => left('it repairs the picture. “Clean up” of a clip does some of that here')],
  [/\.(beauty|facerefinement2?)$/, () => left('it works on faces')],
]
/** The tools of Fusion that change a picture. Their lengths count on the width of the frame. */
export const FUSION: [RegExp, Maker][] = [
  [/^Fusion (Blur|VariBlur|Defocus|SoftClip)$/, (r, p) => (p.plus('blur', map(r.num('XBlurSize', r.now('XDefocusSize', 1)), (v) => Math.min(100, Math.max(0, v) * 0.35))), close())],
  [/^Fusion (Sharpen|UnsharpMask)$/, (r, p) => (p.plus('sharpen', map(r.num('Amount', r.now('Gain', 1)), (v) => Math.min(100, v * 25))), close())],
  [/^Fusion (SoftGlow|Glow)$/, (r, p) => once(p.effect('dream', { power: map(r.num('Gain', 1), (v) => Math.min(200, v * 60)), reach: map(r.num('XGlowSize', 10), (v) => Math.max(0.5, Math.min(30, v * 0.35))), haze: 0 }))],
  [/^Fusion (BrightnessContrast|ColorCorrector|ColorGain)$/, (r, p, e) => {
    const n = p.node(e.name), m = /Corrector/.test(e.match) ? 'MasterRGB' : '', alone = (name: string, def: number) => (e.p[m + name] !== undefined ? r.num(m + name, def) : r.num(m ? 'Master' + name : name, def))
    if (!n) return many()
    p.set(n + '.gain.m', map(alone('Gain', 1), (v) => (Math.log2(Math.max(0.03, v)) / 1.2) * 100))
    p.set(n + '.lift.m', map(alone('Lift', 0), (v) => (v / 0.35) * 100))
    p.set(n + '.gamma.m', map(alone('Gamma', 1), (v) => (Math.log2(Math.max(0.05, v)) / 1.6) * 100))
    p.set(n + '.offset.m', map(alone('Brightness', 0), (v) => (v / 0.35) * 100))
    p.set(n + '.contrast', map(alone('Contrast', 0), (v) => Math.max(0, 1 + v) * 100))
    p.set(n + '.pivot', 50)
    p.set(n + '.saturation', map(r.num('Saturation', r.now('WheelSaturation1', r.now('MasterSaturation', 1))), (v) => v * 100))
    if (p.idle(n)) return SAME
    return /Gain$/.test(e.match) ? close('for all three colors alike') : close()
  }],
  [/^Fusion DirectionalBlur$/, (r, p) => {
    const kind = r.now('Type'), long = map(r.num('Length'), (v) => Math.abs(v) * 100)
    if (kind === 1) return once(p.effect('whirl', { turn: map(long, (v) => Math.min(180, v * 3.6)) }))
    return once(kind > 1 ? p.effect('rush', { power: map(long, (v) => Math.min(100, v * 2)) }) : p.effect('motion', { reach: map(long, (v) => Math.min(60, v)), way: map(r.num('Angle'), (v) => -v) }))
  }],
  [/^Fusion (FilmGrain|Grain)$/, (_, p) => (p.plus('grain', 20), close())],
  [/^Fusion Shadow$/, (_, p) => once(p.effect('shade'))],
  [/^Fusion CornerPositioner$/, (r, p) => {
    const set: Record<string, Num> = {}
    for (const [k, name, x, y] of [['a', 'TopLeft', 0, 0], ['b', 'TopRight', 100, 0], ['c', 'BottomLeft', 0, 100], ['d', 'BottomRight', 100, 100]] as const) {
      const at = r.place(name, x, y)
      Object.assign(set, { [k + 'x']: at.x, [k + 'y']: at.y })
    }
    return once(p.effect('pinned', set), SAME)
  }],
  [/^Fusion Vortex$/, (r, p) => once(p.effect('swirl', { ...r.place('Center') }))],
  [/^Fusion Drip$/, (_, p) => once(p.effect('ripple'))],
  [/^Fusion (Dent|LensDistort)$/, (_, p) => once(p.effect('bulge', { power: 30 }))],
  [/^Fusion Displace$/, (_, p) => once(p.effect('melt', { power: 15 }))],
  [/^Fusion Highlight$/, (_, p) => once(p.effect('glints'))],
  [/^Fusion HotSpot$/, (r, p) => once(p.effect('spark', { power: 90, ...r.place('PrimaryCenter') }))],
  [/^Fusion Rays$/, (r, p) => once(p.effect('rays', { ...r.place('Center') }))],
  [/^Fusion Trails$/, (_, p) => once(p.effect('ghosts'))],
]
/** Corners of a picture that leans away, in percent of its size. */
function lean(yaw: number, pitch: number): Record<string, Num> {
  const at = (right: number, up: number) => {
    const away = Math.max(0.2, 1 + yaw * right + pitch * up)
    return [50 + (50 * right) / away, 50 - (50 * up) / away]
  }
  const [a, b, c, d] = [at(-1, 1), at(1, 1), at(-1, -1), at(1, -1)]
  return { ax: a[0], ay: a[1], bx: b[0], by: b[1], cx: c[0], cy: c[1], dx: d[0], dy: d[1] }
}
