// The color page of DaVinci Resolve: what one grade holds, node after node, as effects in the plain
// form of model.ts. The settings keep the numbers that Resolve stores them under; graderules.ts says
// what they mean here. Written from looking at files and from public notes about the format.
import { curve, isPoints, join, map, type Effect, type Knot, type Line, type Mask, type Num, type Param } from './model'
import { Fields, fromHex, unpack } from './packed'
import { readXml, type El } from './xml'

/** What a setting is while a key does not name it. Zero for all others. */
export const NEUTRAL: Record<string, number> = {
  '600001d': 1, '600001e': 1, '600001f': 1, '6000020': 1, '6000005': 1, '860000c0': 0.435, '860000c1': 1, '860000cb': 0.333, '860000cc': 0.45, '8600000b': 1,
  '860000a7': 1, '860000ab': 1, '860000af': 1, c300019: 1, c30001d: 1, '86000602': 1, '8300016': 1, '8300012': 1, '8500006': 1, '8500012': 1, '8f00011': 1,
}
/** Tables of nine numbers that say where a window is, one for each kind of window. */
const PLACED = ['88500010', '8870001e', '88d00014', '88f0000d']

/** Settings of a whole node: how it is laid over the picture, which of three channels it touches, the colors and the light it works in. */
const WAYS = ['c0000043', 'c0000052', 'c0000053', 'c0000054', 'c0000096', 'c0000097']
const whole = (node: Fields, id: string) => {
  const v = node.sub(10)?.all(1).find((t) => t.whole(1).toString(16) === id)?.sub(2)
  return v && (v.has(4) ? v.num(4) : v.num(2) / 2)
}
/** Kinds of nodes: one that changes colors, one that lays layers over each other, and the two that take the colors apart and put them together. */
const COLOR = 44, LAYERS = 90, JOIN = 116, SPLIT = 117
/** One value of a setting. Most are a number, some a list of points or a row of parts with names. */
function take(id: string, v: Fields | undefined, out: Record<string, Param>) {
  if (!v) return (out[id] = 0)
  const points = v.sub(8) ?? v.sub(9)
  if (points) out[id] = { points: points.all(1).map((q): [number, number] => [q.num(1), q.num(2)]) }
  else if (v.has(10)) {
    const m = v.sub(10)
    if (m && PLACED.includes(id)) for (let i = 1; i <= 9; i++) out[`${id}.${i}`] = m.num(i)
  } else if (v.has(16))
    for (const zone of v.sub(16)?.all(1) ?? []) {
      const name = `zone.${zone.text(1)}`
      Object.assign(out, { [name + '.light']: zone.num(2), [name + '.y']: zone.num(3), [name + '.x']: zone.num(4), [name + '.sat']: zone.num(7, 1) })
    }
  else if (v.has(17)) for (const zone of v.sub(17)?.all(1) ?? []) out[`edge.${zone.text(1)}`] = zone.num(3)
  else if (v.has(24)) v.sub(24)?.all(1).forEach((s, i) => Object.assign(out, { [`slice.${i}.density`]: s.num(2), [`slice.${i}.sat`]: s.num(3, 1), [`slice.${i}.hue`]: s.num(4) }))
  else if (v.has(27)) out[id] = v.sub(27)?.all(1).length ?? 0
  else if (v.has(5)) out[id] = v.text(5)
  else if (v.has(1)) out[id] = v.num(1)
  else if (v.has(2)) out[id] = v.num(2)
  else out[id] = 0
}
/** The settings of a corrector: one state, or one for each key. */
function settings(c: Fields, when: (frame: number) => number, out: Record<string, Param>) {
  const states = c.all(6).map((k) => {
    const own: Record<string, Param> = {}, body = k.sub(2)
    for (const p of body?.all(3) ?? []) take(p.whole(1).toString(16), p.sub(2), own)
    return { t: when(k.num(1) / 2), hold: body?.num(1) === 1, own }
  })
  if (states.length === 1) return Object.assign(out, states[0].own)
  for (const id of new Set(states.flatMap((s) => Object.keys(s.own)))) {
    const values = states.map((s) => s.own[id]), known = values.find((v) => v !== undefined)!
    // Lists and names do not move.
    if (typeof known !== 'number') out[id] = known
    else out[id] = curve(states.map((s): Knot => ({ t: s.t, v: typeof s.own[id] === 'number' ? (s.own[id] as number) : (NEUTRAL[id] ?? (id.endsWith('.sat') ? 1 : 0)), hold: s.hold })))
  }
}
const NAMES: Record<string, string> = { halationplugin: 'Halation', filmlook: 'Film Look Creator', dctl: 'DCTL', acestransform: 'ACES Transform', gmsatcomp: 'Gamut Mapping', dcttransition: 'DCTL', facerefinement2: 'Face Refinement', lensreflections: 'Lens Reflections' }
// They are written in one word inside, so the known ones are listed here to be read more easily.
for (const n of 'Gaussian Blur,Box Blur,Lens Blur,Zoom Blur,Radial Blur,Directional Blur,Mosaic Blur,Tilt Shift Blur,Prism Blur,Color Space Transform,Chromatic Adaptation,Chromatic Aberration,Gamut Limiter,Film Grain,Film Damage,Analog Damage,Light Ray,Lens Flare,Aperture Diffraction,Camera Shake,Flicker Addition,Drop Shadow,Edge Detect,Invert Color,Lens Distortion,Motion Trails,Stop Motion,Noise Reduction,Detail Recovery,Texture Pop,Contrast Pop,Sharpen Edge,Soft Sharpen Skin,Face Refinement,Patch Replacer,Object Removal,Dead Pixel Fixer,Dust Buster,Color Stabilizer,Video Restoration'.split(',')) NAMES[n.replace(/ /g, '').toLowerCase()] = n
/** Names of plug-ins are written backwards from their maker: "com.maker.product.effect". */
export function plugName(id: string) {
  const own = (id.split('.').pop()!.replace(/^v?\d+$/, '') || id.split('.').slice(-2)[0] || id).replace(/v\d+$/, '')
  return NAMES[own] ?? own.replace(/plugin$/, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())
}
/** A plug-in with its settings, which carry their own names. */
export function plugin(o: Fields, on = true, name = ''): Effect {
  const p: Record<string, Param> = {}
  for (const q of o.all(5)) {
    const id = q.text(1), v = q.sub(2)
    if (!id || !v) continue
    if (v.has(7)) p[id] = '#' + [1, 2, 3].map((k) => Math.round(Math.max(0, Math.min(1, v.sub(7)!.num(k))) * 255).toString(16).padStart(2, '0')).join('')
    else if (v.has(5)) p[id] = v.text(5)
    else if (v.has(4)) p[id] = Math.floor((v.sub(4)?.num(1) ?? 0) / 2)
    else p[id] = v.num(2, v.num(3))
  }
  return { match: o.text(2) || 'Resolve plug-in', name: name || plugName(o.text(2) || 'Plug-in'), on: on && o.num(4, 1) !== 0, p }
}

/** The window of a node as a mask in pixels of the picture, for plug-ins that only act inside of it. */
export function windowOf(p: Record<string, Param>): Mask | undefined {
  const num = (id: string, def = 0): Num => (isNum(p[id]) ? (p[id] as Num) : def), now = (id: string, def = 0) => { const v = num(id, def); return typeof v === 'number' ? v : v.at(v.times[0]) }
  const W = now('width', 1920), H = now('height', 1080), round = p['8500006'] !== undefined, box = p['8700014'], drawn = p['8d00006'], table = round ? '88500010' : isPoints(box) ? '8870001e' : '88d00014', m = (i: number) => num(`${table}.${i}`, i === 1 || i === 5 ? 1 : 0)
  let line: Line, feather: number, dx: Num = 0, dy: Num = 0
  if (round) {
    const r = now('8850000d', (288 * W) / 1920) * now('8500006', 1), lean = now('8500004'), rx = r * 2 ** -lean, ry = r * 2 ** lean, a = now('8500001') * Math.PI, k = 0.5523
    const spin = (x: number, y: number): [number, number] => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)]
    line = { closed: true, points: ([[1, 0], [0, 1], [-1, 0], [0, -1]] as const).map(([x, y]) => { const [px, py] = spin(x * rx, y * ry), out = spin(-y * rx * k, x * ry * k); return { x: W / 2 + px, y: H / 2 + py, in: [-out[0], -out[1]], out } }) }
    ;(feather = now('8500005', 33)), (dx = num('850000b')), (dy = num('850000c'))
  } else if (isPoints(box) || isPoints(drawn)) {
    const list = (isPoints(box) ? box : (drawn as { points: [number, number][] })).points
    if (list.length < 3) return
    line = { closed: true, points: list.map(([x, y]) => ({ x: W / 2 + x, y: H / 2 - y, in: [0, 0], out: [0, 0] })) }
    feather = isPoints(box) ? now('8700009') : 0
    if (isPoints(box)) (dx = num('8700015')), (dy = num('8700016'))
  } else return
  // Its place in the picture, also while it follows something.
  const x = join([m(1), m(2), m(3), dx, dy], (a, b, c, px, py) => a * px + b * py + c), y = join([m(4), m(5), m(6), dx, dy], (a, b, c, px, py) => -(a * px + b * py + c))
  return {
    name: 'Window', line, feather, opacity: map(num('8500012', 1), (v) => v * 100), grow: 0, mode: 'add', invert: now(round ? '88500009' : isPoints(box) ? '88700010' : '88d00003') > 0, x, y,
    turn: join([m(1), m(4)], (a, b) => (-Math.atan2(b, a) * 180) / Math.PI), scale: join([m(1), m(4)], (a, b) => (Math.hypot(a, b) || 1) * 100),
  }
}
/** A grade as effects in the order in which the picture goes through them. `when` gives the time of a frame of the source. */
export function readGrade(body: Uint8Array | undefined, when: (frame: number) => number): Effect[] {
  if (!body || body.length < 12) return []
  const top = Fields.of(unpack(body))
  if (!top) return [{ match: 'Resolve old grade', name: 'Color grade', on: true, p: {} }]
  const clip = top.sub(1), nodes = clip?.all(7) ?? [], out: Effect[] = []
  if (!clip || !nodes.length) return out
  const frame = clip.sub(3), size = { width: frame?.num(1, 1920) || 1920, height: frame?.num(2, 1080) || 1080 }
  const links = clip.all(8).filter((l) => l.num(5, 64) === 64).sort((a, b) => a.num(4) - b.num(4)).map((l) => [l.num(1), l.num(3)]), last = clip.sub(10)?.sub(3)?.num(4) ?? 0
  const byId = new Map(nodes.map((n) => [n.num(1), n])), order: Fields[] = [], seen = new Set<number>()
  // Back from the node that gives the finished picture. What does not lead there does nothing.
  const walk = (id: number, deep = 0) => {
    const n = byId.get(id)
    if (!n || seen.has(id) || deep > 500) return
    seen.add(id)
    for (const [from, to] of links) if (to === id) walk(from, deep + 1)
    order.push(n)
  }
  if (byId.has(last)) walk(last)
  else for (const n of nodes) walk(n.num(1))
  // A mixer of layers lays its upper inputs over the lowest one in a mode of its own. Here the last node of each does that.
  const laid = new Map<number, number>()
  for (const n of order) if (n.num(8) === LAYERS) {
    const mode = whole(n, 'c0000043') ?? 0
    if (mode) for (const [from] of links.filter((l) => l[1] === n.num(1)).slice(1)) laid.set(from, mode)
  }
  // Between a splitter and a combiner every node sees only one of the three colors.
  const single = new Set<number>(), apart = (id: number, deep = 0) => {
    for (const [from, to] of links) if (to === id && !single.has(from) && byId.get(from)?.num(8) !== SPLIT && deep < 500) (single.add(from), apart(from, deep + 1))
  }
  for (const n of order) if (n.num(8) === JOIN) apart(n.num(1))
  const forked = order.some((n) => new Set(links.filter((l) => l[1] === n.num(1) && seen.has(l[0])).map((l) => l[0])).size > 1)
  order.forEach((n, i) => {
    if (n.num(8, COLOR) !== COLOR) return
    const p: Record<string, Param> = {}, on = n.num(7, 1) !== 0, name = n.text(6).trim() || `Color node ${i + 1}`
    for (const c of n.sub(9)?.all(1) ?? []) if (c.num(3, 1) !== 0) settings(c, when, p)
    // How the whole node works: laid over what comes in, or in other colors than usual.
    for (const id of WAYS) {
      const v = whole(n, id)
      if (v !== undefined) p[id] = v
    }
    if (laid.has(n.num(1))) p.c0000043 = laid.get(n.num(1))!
    if (single.has(n.num(1))) p.single = 1
    if (Object.keys(p).some((k) => !PLACED.some((id) => k.startsWith(id)) && k !== '88300031')) out.push({ match: 'Resolve node', name, on, p: { ...p, ...size } })
    for (const t of n.sub(10)?.all(1) ?? []) {
      const o = t.sub(2)?.sub(21)
      if (!o) continue
      const e = plugin(o, on), where = windowOf(p)
      if (where) e.masks = [where]
      // Windows and sizes are given in pixels of this frame.
      out.push(where ? { ...e, p: { ...e.p, ...size } } : e)
    }
  })
  if (forked && out.length > 1) out.push({ match: 'Resolve forks', name: 'Color nodes side by side', on: true, p: {} })
  // The frame of the whole clip can be moved here as well.
  const sizing: Record<string, Param> = {}
  for (const c of top.sub(3)?.sub(9)?.all(1) ?? []) settings(c, when, sizing)
  if (Object.keys(sizing).some((k) => k.startsWith('1031'))) out.push({ match: 'Resolve sizing', name: 'Sizing on the color page', on: true, p: sizing })
  return out
}
/** The grade of a still that was saved as a file (.drx). */
export function readStill(xml: string): { name: string; effects: Effect[] } {
  const all: El[] = [], top = readXml(xml), dig = (e: El) => (all.push(e), e.kids.forEach(dig))
  dig(top)
  const said = (tag: string) => all.find((e) => e.tag === tag)?.text.trim() ?? '', bodies = all.filter((e) => e.tag === 'Body').map((e) => fromHex(e.text))
  if (!bodies.length) throw Error('This is not a grade of DaVinci Resolve.')
  // The first is the clip, a second one would be the whole timeline at that time.
  for (const b of bodies) {
    const effects = readGrade(b, (f) => (f * 1000) / 24)
    if (effects.length) return { name: said('Label') || said('Name') || 'Grade', effects }
  }
  return { name: 'Grade', effects: [] }
}
export const isNum = (v: Param | undefined): v is Num => typeof v === 'number' || (typeof v === 'object' && 'times' in v)
