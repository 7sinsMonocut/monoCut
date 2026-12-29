// Projects of After Effects: compositions become timelines, their layers items on tracks of their own. Every
// value is read with its keyframes and put on the clock that build.ts expects.
import { around, at, clocked, Curve, facing, join, map, retime, times3, turning, upright, type Effect, type Foreign, type Mask, type Media, type Num, type Param, type Piece, type Place, type Timeline, type What, type Words } from './model'
import { documents } from './cos'
import { Chunk, Group, groupOf, nameOf, nums, openPreset, openRifx, textIn, valuesOf, type Part, type Values } from './rifx'
import { Expressions } from './express'
import { lettersOf } from './letters'
import { asLine, ends, hex, linesOf, numbers, rests, vectors, type Told } from './vectors'

interface Source { id: number; name: string; w: number; h: number; wide: number; kind: 'solid' | 'file' | 'comp'; color?: string; /** Seconds of the file for each second of the layer. */ rate: number; picture: boolean; sound: boolean; /** One picture without a clock. */ still?: boolean }
export interface Lay {
  id: number
  /** From the top, counted from 1. */
  index: number
  name: string
  kind: 'av' | 'light' | 'camera' | 'text' | 'shape' | 'other'
  source?: Source
  /** Seconds, and seconds of the composition for each second of the layer. */
  start: number
  stretch: number
  in: number
  out: number
  flag: { guide: boolean; follow: boolean; adjust: boolean; space: boolean; solo: boolean; twoNodes: boolean; toCamera: boolean; none: boolean; seen: boolean; heard: boolean; effects: boolean; blur: boolean; locked: boolean; collapse: boolean; keep: boolean }
  blend: number
  matte: number
  matteId: number
  parent: number
  lamp: number
  body: Group
  comp: Comp
  /** What a text says when the file does not. */
  sample?: Words
}
export interface Comp { id: number; name: string; w: number; h: number; wide: number; fps: number; length: number; back: string; layers: Lay[]; marks: { at: number; label: string }[] }
/** What the parameters of an effect are and what they are when the file does not say. */
type Defs = Map<string, Map<string, { type: number; name: string; usual?: Param }>>

const BLENDS: Record<number, string> = { 3: 'dissolve', 4: 'add', 5: 'multiply', 6: 'screen', 7: 'overlay', 8: 'soft-light', 9: 'hard-light', 10: 'darken', 11: 'lighten', 12: 'difference', 13: 'hue', 14: 'saturation', 15: 'color', 16: 'luminosity', 17: 'stencil-alpha', 18: 'stencil-luma', 19: 'silhouette-alpha', 20: 'silhouette-luma', 21: 'add', 22: 'add', 23: 'color-dodge', 24: 'color-burn', 25: 'exclusion', 26: 'difference', 27: 'color-dodge', 28: 'color-burn', 29: 'add', 30: 'linear-burn', 31: 'linear-light', 32: 'vivid-light', 33: 'pin-light', 34: 'hard-mix', 35: 'lighter-color', 36: 'darker-color', 37: 'subtract', 38: 'divide' }

const string = (c: Chunk | undefined) => c?.text ?? ''
/** Every item of the project with its folder unpacked. */
function* items(list: Chunk): Generator<Chunk> {
  for (const c of list.kids)
    if (c.id === ':Item') {
      yield c
      const inner = c.one(':Sfdr')
      if (inner) yield* items(inner)
    }
}
function footage(item: Chunk, id: number): { source: Source; media?: Media } | undefined {
  const pin = item.one(':Pin '), head = pin?.one('sspc')
  if (!pin || !head || head.size < 0xc4) return
  const d = head.view, w = d.getUint32(0x1e), h = d.getUint32(0x22), ratio = (at: number) => (d.getUint32(at + 4) ? d.getUint32(at) / d.getUint32(at + 4) : 0), fixed = (at: number) => d.getUint32(at) / 65536
  const wide = ratio(0x88) || 1, length = ratio(0x26) * 1000, code = String.fromCharCode(...head.data.subarray(0x16, 0x1a)), info = pin.one('opti'), native = fixed(0x3a), conform = fixed(0x94), own = string(item.one('Utf8'))
  if (code === 'Soli') {
    const c = info && info.size >= 0x1a ? [0x0e, 0x12, 0x16].map((at) => info.view.getFloat32(at) * 255) : [0, 0, 0]
    return { source: { id, name: own || (info ? new TextDecoder().decode(info.data.subarray(0x1a, 0x1a + 256)).split('\0')[0] : ''), w, h, wide, kind: 'solid', color: hex(c[0], c[1], c[2]), rate: 1, picture: true, sound: false } }
  }
  let path = ''
  try {
    path = String((JSON.parse(string(pin.one(':Als2')?.one('alas')) || '{}') as { fullpath?: string }).fullpath ?? '')
  } catch {
    // A path that cannot be read is like a file that was never there.
  }
  const row = d.getUint16(0xa8), texts = pin.all('Utf8').map((c) => c.text), layer = texts[0] ?? ''
  if (row === 2) path += (path.includes('\\') ? '\\' : '/') + texts[1] + String(d.getUint32(0xac)).padStart(d.getUint32(0xb4) & 15, '0') + (texts[2]?.startsWith('.') || !texts[2] ? '' : '.') + (texts[2] ?? '')
  else if (row === 1) path += (path.includes('\\') ? '\\' : '/') + (pin.one(':StVc')?.one('Utf8')?.text ?? '')
  const file = path.split(/[\\/]/).pop() ?? '', name = own || (layer && d.getInt32(0xc0) >= 0 ? `${layer}/${file}` : file) || (info ? new TextDecoder().decode(info.data.subarray(10)).replace(/[^\x20-\x7e\u00a0-\uffff]/g, '').trim() : '') || 'Missing', picture = w > 0 && h > 0, sound = d.getUint16(0x60) !== 0 || d.getFloat64(0xa0) > 0
  const still = picture && !length && !sound
  return {
    source: { id, name, w, h, wide, kind: 'file', rate: conform && native ? conform / native : 1, picture, sound, still },
    media: { id: String(id), name: file || name, path, width: w, height: h, ...(length && { length: length * (conform && native ? conform / native : 1) }), still, picture, sound, ...(row && { row: { fps: conform || native } }), ...(wide !== 1 && { wide }) },
  }
}

/** Parameters of an effect as the project keeps them once for all its uses. */
function learn(match: string, box: Chunk | undefined, defs: Defs) {
  const list = box?.one(':parT')
  if (!list || defs.has(match)) return
  const own = new Map<string, { type: number; name: string; usual?: Param }>()
  let id = ''
  for (const c of list.kids) {
    if (c.id === 'tdmn') id = c.text
    else if (c.id === 'pard' && id && c.size >= 0x90) {
      const d = c.view, type = d.getUint32(0x0c), fixed = (at: number) => d.getInt32(at) / 65536
      const usual: Param | undefined = type === 1 ? d.getInt32(0x8c) : type === 2 ? fixed(0x8c) : type === 3 ? fixed(0x3c) : type === 4 ? d.getUint8(0x3c) : type === 5 ? hex(d.getUint8(0x3d), d.getUint8(0x3e), d.getUint8(0x3f)) : type === 6 ? { x: fixed(0x44) / 100, y: fixed(0x48) / 100 } : type === 7 ? d.getInt16(0x3e) : type === 10 ? d.getFloat32(0x78) : type === 18 ? { x: d.getFloat64(0x50) / 100, y: d.getFloat64(0x58) / 100 } : undefined
      own.set(numberOf(id, match), { type, name: new TextDecoder().decode(c.data.subarray(0x10, 0x30)).split('\0')[0], ...(usual !== undefined && { usual }) })
    }
  }
  defs.set(match, own)
}
/** "ADBE Tint-0002" → "2". */
const numberOf = (id: string, match: string) => {
  const tail = id.startsWith(match + '-') ? id.slice(match.length + 1) : (/-(\d+)$/.exec(id)?.[1] ?? id)
  return /^\d+$/.test(tail) ? String(Number(tail)) : tail
}

export function readAfterEffects(b: Uint8Array, file: string): Foreign {
  const root = openRifx(b), fold = root.one(':Fold'), sources = new Map<number, Source>(), media = new Map<string, Media>(), comps = new Map<number, Comp>(), raw = new Map<number, Chunk>(), defs: Defs = new Map(), notes = new Set<string>()
  if (!fold) throw Error('This project is empty.')
  for (const e of root.one(':EfdG')?.all(':EfDf') ?? []) learn(string(e.one('tdmn')), e.one(':sspc'), defs)
  for (const item of items(fold)) {
    const head = item.one('idta')
    if (!head || head.size < 0x14) continue
    const kind = head.view.getUint16(0), id = head.view.getUint32(0x10)
    if (kind === 4) {
      const c = item.one('cdta')
      if (!c || c.size < 0xa0) continue
      const d = c.view, ratio = (at: number) => (d.getUint32(at + 4) ? d.getUint32(at) / d.getUint32(at + 4) : 0), name = string(item.one('Utf8'))
      const comp: Comp = { id, name, w: d.getUint16(0x8c), h: d.getUint16(0x8e), wide: ratio(0x90) || 1, fps: d.getUint32(0x9c) / 65536 || 25, length: ratio(0x2c), back: hex(d.getUint8(0x34), d.getUint8(0x35), d.getUint8(0x36)), layers: [], marks: [] }
      comps.set(id, comp)
      raw.set(id, item)
      sources.set(id, { id, name, w: comp.w, h: comp.h, wide: comp.wide, kind: 'comp', rate: 1, picture: true, sound: true })
    } else if (kind === 7) {
      const made = footage(item, id)
      if (!made) continue
      sources.set(id, made.source)
      if (made.media) media.set(String(id), made.media)
    }
  }
  for (const comp of comps.values()) {
    const item = raw.get(comp.id)!
    item.all(':Layr').forEach((c, i) => {
      const l = layer(c, i + 1, comp, sources)
      if (l) comp.layers.push(l)
    })
    comp.marks = marks(new Group(item.one(':SecL')?.one(':tdgp')))
  }
  // Effects are described at their first use, wherever that is.
  for (const comp of comps.values()) for (const l of comp.layers) for (const p of l.body.sub('ADBE Effect Parade').parts) learn(p.match, p.body.find((c) => c.id === ':sspc'), defs)
  const reader = new Reader(comps, defs, notes), lines = new Map<string, Timeline>()
  for (const comp of comps.values()) lines.set(String(comp.id), reader.timeline(comp))
  const inside = new Set([...comps.values()].flatMap((c) => c.layers.flatMap((l) => (l.source?.kind === 'comp' ? [String(l.source.id)] : []))))
  // A finished film is not inside of another one, and the one with the most in it comes first.
  const weigh = (id: string): number => {
    const seen = new Set<string>(), go = (x: string): number => (seen.has(x) ? 0 : (seen.add(x), (lines.get(x)?.pieces ?? []).reduce((n, p) => n + 1 + (p.what.kind === 'line' ? go(p.what.id) : 0), 0)))
    return go(id)
  }
  const order = [...lines.keys()].map((id) => ({ id, top: !inside.has(id), n: weigh(id) })).filter((x) => x.n).sort((a, b) => Number(b.top) - Number(a.top) || b.n - a.n).map((x) => x.id)
  return { app: 'After Effects', name: file.replace(/\.aep$/i, ''), media, lines, order, notes: [...notes] }
}
interface Branch { match: string; at: number; body?: Chunk; under: Branch[] }
/** An animation preset as a composition with one layer that has its settings. */
export function readAnimationPreset(b: Uint8Array, file: string): Foreign {
  const lines = new Map<string, Timeline>(), order: string[] = [], notes = new Set<string>(), title = file.replace(/\.ffx$/i, '')
  openPreset(b).all(':besc').forEach((box, n) => {
    const head = box.one('beso'), top: Branch = { match: '', at: 0, under: [] }, defs: Defs = new Map()
    if (!head || head.size < 0x20) return
    const ways = box.all(':tdsp').map((w) => w.all(':tdsi').map((s) => ({ match: string(s.one('tdmn')), at: s.one('tdix')?.view.getInt32(0) ?? -1 })))
    const bodies = box.kids.filter((c) => c.id[0] === ':' && c.id !== ':tdsp')
    // The bodies follow in the order of the ways.
    ways.forEach((way, i) => {
      if (!bodies[i] || !way.length || way[0].match === 'ADBE End of path sentinel') return
      let here = top
      for (const step of way) {
        let next = here.under.find((x) => x.match === step.match && x.at === step.at)
        if (!next) here.under.push((next = { ...step, under: [] }))
        here = next
      }
      here.body = bodies[i]
    })
    const list = (x: Branch): Chunk => Chunk.of(':tdgp', x.under.flatMap((y) => [Chunk.named('tdmn', y.match), y.body ?? list(y)]))
    const body = new Group(list(top)), d = head.view, w = d.getUint16(0x1c) || 1920, h = d.getUint16(0x1e) || 1080, fps = d.getUint32(0x10) / 65536 || 25, text = !!body.find('ADBE Text Properties'), shape = !!body.find('ADBE Root Vectors Group')
    for (const p of body.sub('ADBE Effect Parade').parts) learn(p.match, p.body.find((c) => c.id === ':sspc'), defs)
    const comp: Comp = { id: n + 1, name: title, w, h, wide: 1, fps, length: 12, back: '#000000', layers: [], marks: [] }
    const flag: Lay['flag'] = { guide: false, follow: false, adjust: false, space: false, solo: false, twoNodes: false, toCamera: false, none: false, seen: true, heard: false, effects: true, blur: false, locked: false, collapse: false, keep: false }
    comp.layers.push({
      id: 1, index: 1, name: title, kind: text ? 'text' : shape ? 'shape' : 'av', ...(!text && !shape && { source: { id: 1, name: title, w, h, wide: 1, kind: 'solid', color: '#808080', rate: 1, picture: true, sound: false } }),
      start: 0, stretch: 1, in: 0, out: 12, flag, blend: 0, matte: 0, matteId: 0, parent: 0, lamp: 0, body, comp,
      // Lengths in it are pixels, so they are taken for letters of a usual size.
      ...(text && { sample: { text: 'Title', font: '', size: h / 11, color: '#ffffff', align: 'center' as const } }),
    })
    const line = new Reader(new Map([[comp.id, comp]]), defs, notes).timeline(comp), first = Math.min(...line.pieces.flatMap((p) => moments(p)))
    if (!line.pieces.length) return
    // The first key comes where the item begins.
    if (Number.isFinite(first) && first) line.pieces = line.pieces.map((p) => clocked(p, (t) => t - first, (t) => t + first))
    lines.set(line.id, line)
    order.push(line.id)
  })
  return { app: 'After Effects', name: title, media: new Map(), lines, order, notes: [...notes] }
}
function layer(c: Chunk, index: number, comp: Comp, sources: Map<number, Source>): Lay | undefined {
  const h = c.one('ldta')
  if (!h || h.size < 0x9c) return
  const d = h.view, ratio = (at: number, by: number) => (d.getUint32(by) ? d.getInt32(at) / d.getUint32(by) : 0), a = d.getUint8(0x25), b = d.getUint8(0x26), f = d.getUint8(0x27), type = d.getUint8(0x83), source = sources.get(d.getUint32(0x28))
  const bit = (n: number, i: number) => ((n >> i) & 1) === 1
  return {
    id: d.getUint32(0), index, name: string(c.one('Utf8')) || source?.name || 'Layer', kind: (['av', 'light', 'camera', 'text', 'shape'] as const)[type] ?? 'other', ...(type === 0 && source && { source }),
    start: ratio(0x0c, 0x10), stretch: ratio(0x08, 0x6c) || 1, in: ratio(0x14, 0x18), out: ratio(0x1c, 0x20),
    flag: { guide: bit(a, 1), follow: bit(b, 0), adjust: bit(b, 1), space: bit(b, 2), solo: bit(b, 3), twoNodes: bit(b, 6), toCamera: bit(b, 5), none: bit(b, 7), seen: bit(f, 0), heard: bit(f, 1), effects: bit(f, 2), blur: bit(f, 3), locked: bit(f, 5), collapse: bit(f, 7), keep: bit(d.getUint8(0x67), 0) },
    blend: d.getUint8(0x63), matte: d.getUint8(0x6b), matteId: h.size >= 0xa4 ? d.getUint32(0xa0) : 0, parent: d.getUint32(0x84), lamp: d.getUint8(0x8b), body: new Group(c.one(':tdgp')), comp,
  }
}
function marks(g: Group): { at: number; label: string }[] {
  const p = g.find('ADBE Marker'), box = p?.body.find((c) => c.id === ':mrst'), v = p && valuesOf(p)
  const texts = box?.one(':mrky')?.all(':Nmrd').map((c) => string(c.one('Utf8'))) ?? []
  return (v?.keys ?? []).map((k, i) => ({ at: k.t, label: texts[i] ?? '' }))
}

/** The times of all keys in it. */
export function moments(v: unknown): number[] {
  if (v instanceof Curve) return v.times
  if (!v || typeof v !== 'object' || v instanceof Uint8Array) return []
  return Object.values(v).flatMap(moments).concat(Array.isArray(v) ? v.flatMap((x: { t?: unknown }) => (typeof x?.t === 'number' ? [x.t] : [])) : [])
}
const add = (a: Num, b: Num): Num => join([a, b], (x, y) => x + y)
/** Turns of a layer in space as the three that monoCut has. All are degrees, in the program's own directions. */
function turns(o: Num[], x: Num, y: Num, z: Num, way?: Num[]): { tilt: Num; spin: Num; turn: Num } {
  const none = (n: Num) => typeof n === 'number' && n === 0
  if (way) {
    const [tilt, spin, turn] = turning([...way, ...o, x, y, z], (v) => upright([facing(v[0], v[1], v[2]), around(0, v[3]), around(1, v[4]), around(2, v[5]), around(0, v[6]), around(1, v[7]), around(2, v[8])].reduce(times3)))
    return { tilt, spin, turn }
  }
  // About one or two axes the order does not matter here, and whole rounds stay whole.
  if (o.every(none)) {
    if (none(x) || none(y)) return { tilt: x, spin: y, turn: z }
  } else if (none(x) && none(y) && none(z) && (none(o[0]) || none(o[1])) && none(o[2])) return { tilt: o[0], spin: o[1], turn: z }
  else if (none(o[0]) && none(o[1]) && none(x) && none(y)) return { tilt: 0, spin: 0, turn: add(o[2], z) }
  // The same turn as first around the height, then to the front, then in the plane.
  const [tilt, spin, turn] = turning([...o, x, y, z], (v) => upright([around(0, v[0]), around(1, v[1]), around(2, v[2]), around(0, v[3]), around(1, v[4]), around(2, v[5])].reduce(times3)))
  return { tilt, spin, turn }
}

export class Reader {
  constructor(readonly comps: Map<number, Comp>, private defs: Defs, private notes: Set<string>) {}
  private formulas = new Expressions(this)
  private lost = new Map<Lay, { told: Told; scripts: Map<number, string> }>()
  private ruled = new Map<string, Num[] | undefined>()

  told(l: Lay): Told {
    let own = this.lost.get(l)
    if (!own) {
      const told: Told = { lost: new Set(), close: new Set(), script: (v, part) => {
        // A value is read several times, but calculated once.
        const id = `${l.comp.id}/${l.id}/${v.list.from}`
        if (!this.ruled.has(id)) {
          const got = this.formulas.over(l, v, part)
          for (const c of got.close ?? []) told.close.add('an expression: ' + c)
          if (got.lost) made.scripts.set(v.list.from, got.lost)
          this.ruled.set(id, got.v)
        }
        return this.ruled.get(id)
      } }
      const made = { scripts: new Map<number, string>(), told }
      this.lost.set(l, (own = made))
    }
    return own.told
  }
  /** What a parameter of an effect is, by the name of the property. */
  kind(match: string) {
    const [, effect, id] = /^(.*)-(\d+)$/.exec(match) ?? []
    return effect === undefined ? undefined : this.defs.get(effect)?.get(String(Number(id)))?.type
  }
  settings = (effect: string) => this.defs.get(effect) ?? new Map<string, { type: number; name: string; usual?: Param }>()
  number = numberOf
  marks = (l: Lay) => marks(l.body)
  /** Size of a layer in pixels: that of its source, or of the composition. */
  size = (l: Lay): [number, number] => (l.source ? [l.source.w, l.source.h] : [l.comp.w, l.comp.h])
  /** Where the zero point of the turning lies, in pixels. */
  anchor(l: Lay): Num[] {
    const g = l.body.sub('ADBE Transform Group'), [w, h] = this.size(l)
    if (!l.source) return numbers(g, 'ADBE Anchor Point', [0, 0, 0], this.told(l))
    const middle = l.flag.none ? 0 : 0.5, own = numbers(g, 'ADBE Anchor Point', [middle, middle, 0], this.told(l))
    return [map(own[0], (v) => v * w), map(own[1], (v) => v * h), map(own[2], (v) => v * h)]
  }
  position(l: Lay): Num[] {
    const g = l.body.sub('ADBE Transform Group'), told = this.told(l), { w, h } = l.comp, far = (w * l.comp.wide) / (2 * Math.tan((39.59775271 * Math.PI) / 360))
    const usual = l.kind === 'camera' ? [w / 2, h / 2, -far] : l.kind === 'light' ? [w / 2 + 0.03 * far, h / 2 - 0.03 * far, -far / 4] : [w / 2, h / 2, 0]
    if (g.value('ADBE Position')?.split) return [0, 1, 2].map((k) => numbers(g, 'ADBE Position_' + k, [usual[k]], told)[0])
    return numbers(g, 'ADBE Position', usual, told)
  }
  place(l: Lay): Place {
    const g = l.body.sub('ADBE Transform Group'), told = this.told(l), one = (match: string, usual: number) => numbers(g, match, [usual], told)[0]
    const [ax, ay, az] = this.anchor(l), [x, y, z] = this.position(l), hundred = (n: Num) => map(n, (v) => v * 100), [sx, sy] = numbers(g, 'ADBE Scale', [1, 1, 1], told).map(hundred)
    const place: Place = { x, y, ax, ay, sx, sy, turn: one('ADBE Rotate Z', 0), alpha: hundred(one('ADBE Opacity', 1)) }
    if (l.flag.space || l.kind === 'camera' || l.kind === 'light') {
      const rig = l.kind === 'camera' || l.kind === 'light', way = rig ? undefined : l.flag.follow ? this.heading([x, y, z]) : l.flag.toCamera ? this.away(l, [x, y, z]) : undefined
      const t = turns(this.orientation(g), one('ADBE Rotate X', 0), one('ADBE Rotate Y', 0), place.turn, way)
      Object.assign(place, { z, ...t })
      if (l.kind !== 'camera' && l.kind !== 'light' && Math.abs(at(az)) > 0.5) told.lost.add('a turning point in front of or behind the layer')
    }
    else if (l.flag.follow) {
      const way = this.heading([x, y])
      if (way) place.turn = add(place.turn, turning(way, ([a, b]) => [(Math.atan2(b, a) * 180) / Math.PI])[0])
    }
    // A layer that follows another one is placed from the turning point of that one.
    const up = l.parent ? l.comp.layers.find((q) => q.id === l.parent) : undefined
    if (up && up !== l) {
      const { w, h } = l.comp, own = this.clock(l), other = this.clock(up), rig = up.kind === 'camera' || up.kind === 'light'
      // A camera is placed at the spot that it looks at, one zoom in front of it.
      const [px, py, pz]: Num[] = !rig ? this.anchor(up) : l.flag.space || l.kind === 'camera' || l.kind === 'light' ? [0, 0, up.kind === 'camera' ? this.zoom(up) : 0] : [w / 2, h / 2, 0]
      // Each of the two has its own clock.
      const over = (n: Num) => retime(n, (t) => own.back(other.out(t)), (t) => other.back(own.out(t)))
      place.x = join([place.x, over(px)], (a, b) => w / 2 + a - b)
      place.y = join([place.y, over(py)], (a, b) => h / 2 + a - b)
      if (place.z !== undefined) place.z = join([place.z, over(pz)], (a, b) => a - b)
    }
    return place
  }
  /** Between the time of a layer and that of its composition. Milliseconds. */
  clock(l: Lay) {
    // A layer that runs backwards shows its last picture first, so all of it lies one picture earlier.
    const start = l.start * 1000 - (l.stretch < 0 ? 1000 / l.comp.fps : 0)
    return { out: (t: number) => start + t * l.stretch, back: (t: number) => (t - start) / l.stretch }
  }
  /** The direction in which a layer moves, or nothing when it stays where it is. */
  private heading(p: Num[]): Num[] | undefined {
    if (p.every(rests)) return
    const keys = [...new Set(p.flatMap((n) => (n instanceof Curve ? n.times : [])))].sort((a, b) => a - b), last = keys.length - 1
    const way = (t: number) => {
      let i = 0
      while (i < last - 1 && keys[i + 1] <= t) i++
      // Before it first moves it already looks where it will go, and at the end it keeps its direction.
      const a = keys[i], b = keys[i + 1], x = Math.max(a, Math.min(b, t))
      if (p.every((n) => !(n instanceof Curve) || n.holds.has(a)) && t < b) return p.map(() => 0)
      for (let step = Math.min(1, (b - a) / 4); ; step *= 4) {
        const to = Math.min(b, x + step), from = Math.max(a, to - step), d = p.map((n) => at(n, to) - at(n, from))
        if (Math.hypot(...d) > 1e-3 || step > b - a) return d
      }
    }
    // At a key it may turn at once.
    const times = keys.flatMap((t, i) => (i && i < last && t - keys[i - 1] > 2 ? [t - 1, t] : [t]))
    return p.map((_, k) => new Curve(times, (t) => way(t)[k]))
  }
  /** The direction from the camera to a layer that always turns to it. */
  private away(l: Lay, p: Num[]): Num[] {
    const { layers, w, h, wide } = l.comp, own = this.clock(l), c = layers.find((q) => q.kind === 'camera' && q.flag.seen), clock = c && this.clock(c)
    if (l.parent || c?.parent) this.told(l).close.add('it turns to the camera without counting what the layer or the camera hangs on')
    const eye: Num[] = c && clock ? this.position(c).map((n) => retime(n, (t) => own.back(clock.out(t)), (t) => clock.back(own.out(t)))) : [w / 2, h / 2, -(w * wide) / (2 * Math.tan((39.59775271 * Math.PI) / 360))]
    return p.map((n, k) => join([n, eye[k]], (a, b) => a - b))
  }
  private zoom = (l: Lay) => numbers(l.body.sub('ADBE Camera Options Group'), 'ADBE Camera Zoom', [(l.comp.w * l.comp.wide) / (2 * Math.tan((39.59775271 * Math.PI) / 360))], this.told(l))[0]
  private orientation(g: Group): Num[] {
    const p = g.find('ADBE Orientation'), box = p?.body.find((c) => c.id === ':otst'), rows = box?.one(':otky')?.all('otda').map((c) => [0, 8, 16].map((i) => (c.size >= i + 8 ? c.view.getFloat64(i) : 0))) ?? []
    if (!p || !rows.length) return [0, 0, 0]
    const v = valuesOf(p)
    if (rows.length < 2 || !v || v.keys.length < 2) return rows[0]
    // It turns the short way from one key to the next.
    const near = rows.map((r) => [...r])
    for (let i = 1; i < near.length; i++) for (let k = 0; k < 3; k++) near[i][k] += Math.round((near[i - 1][k] - near[i][k]) / 360) * 360
    const n = Math.min(near.length, v.keys.length)
    return nums({ ...v, joined: false, keys: v.keys.slice(0, n).map((k, i) => ({ ...k, v: near[i], linear: [true, true], auto: false })) })
  }

  masks(l: Lay): Mask[] {
    const told = this.told(l), [w, h] = l.source ? this.size(l) : [1, 1]
    return l.body.sub('ADBE Mask Parade').every('ADBE Mask Atom').flatMap((part, i): Mask[] => {
      const g = groupOf(part), head = part.body.find((c) => c.id === 'mkif'), mode = head && head.size >= 8 ? head.view.getUint32(4) : 1, own = linesOf(g.find('ADBE Mask Shape'), w, h) ?? { lines: [{ t: 0, v: [0, 0, 0, h, w, h, w, 0].flatMap((v, k, all) => (k % 2 ? [all[k - 1], v, 0, 0, 0, 0] : [])) }], closed: true }
      const lines = own.lines.filter((x) => x.v.length >= 12)
      if (!lines.length || !own.closed) return []
      if (mode === 4 || mode === 5) told.close.add(mode === 4 ? 'a mask that lightens adds instead' : 'a mask that darkens crosses instead')
      const soft = numbers(g, 'ADBE Mask Feather', [0, 0], told)
      return [{
        name: g.name || `Mask ${i + 1}`, line: lines.length > 1 ? lines.map((x) => ({ t: x.t, line: asLine(x.v), ...(x.hold && { hold: true }) })) : asLine(lines[0].v),
        feather: join(soft, (a, b) => (a + b) / 2), opacity: map(numbers(g, 'ADBE Mask Opacity', [1], told)[0], (v) => v * 100), grow: numbers(g, 'ADBE Mask Offset', [0], told)[0],
        invert: !!head && head.data[0] === 1, mode: (['none', 'add', 'subtract', 'intersect', 'add', 'intersect', 'other'] as const)[mode] ?? 'add',
      }]
    })
  }
  /** One parameter of an effect in the form that translations read. */
  private param(l: Lay, part: Part, type: number | undefined): Param | undefined {
    const box = part.body.find((c) => c.id === ':aRbs')
    if (box) return box.one(':aRbk')?.one('aRbp')?.data ?? box.one('aRbp')?.data
    const v = valuesOf(part)
    if (!v) return
    if (v.layer !== undefined) return v.layer
    const own = (v.script && this.told(l).script(v, part)) || undefined, first = v.keys[0]?.v ?? v.v
    if (type === 5 || (type === undefined && first.length === 4)) {
      const c = own?.length === 4 ? own.map((n) => at(n)) : first
      if (v.keys.length > 1) this.told(l).close.add('a color of an effect that changes stays as it begins')
      return c.length === 4 ? hex(c[1], c[2], c[3]) : undefined
    }
    const all = own ?? nums(v)
    if (all.length >= 2) return { x: all[0], y: all[1] }
    return all[0]
  }
  effects(l: Lay, masks: Mask[]): Effect[] {
    if (!l.flag.effects) return []
    const out: Effect[] = []
    for (const part of l.body.sub('ADBE Effect Parade').parts) {
      const box = part.body.find((c) => c.id === ':sspc'), list = box?.one(':tdgp')
      if (!box || !list) continue
      const g = new Group(list), known = this.defs.get(part.match), p: Record<string, Param> = {}
      for (const [id, d] of known ?? []) if (d.usual !== undefined) p[id] = d.usual
      let over: Num = 1
      const seen: number[] = []
      for (const q of g.parts) {
        if (q.match === 'ADBE Effect Built In Params') {
          const own = groupOf(q)
          over = numbers(own, 'ADBE Effect Mask Opacity', [1], this.told(l))[0]
          const walk = (x: Group) => x.parts.forEach((y) => {
            const m = valuesOf(y)?.mask
            if (m) seen.push(m)
            else if (y.body.some((c) => c.id === ':tdgp')) walk(groupOf(y))
          })
          walk(own)
          continue
        }
        if (q.match === 'ADBE Group End') continue
        const id = numberOf(q.match, part.match), value = this.param(l, q, known?.get(id)?.type)
        if (value !== undefined) p[id] = value
      }
      const name = nameOf(list) || textIn(box.one('fnam')) || part.match
      if (typeof over !== 'number' || over < 0.995) this.told(l).close.add(`the strength of “${name}” is always full`)
      const own = seen.map((m) => masks[m - 1]).filter(Boolean)
      out.push({ match: part.match, name, on: g.on, p, ...(own.length && { masks: own }) })
    }
    return out
  }
  private styles(l: Lay): Effect[] {
    const box = l.body.sub('ADBE Layer Styles'), out: Effect[] = []
    if (!box.on) return out
    const light = at(numbers(box.sub('ADBE Blend Options Group'), 'ADBE Global Angle2', [120], this.told(l))[0])
    for (const part of box.parts) {
      const kind = part.match.replace(/\/enabled$/, '')
      if (kind === part.match) continue
      const g = groupOf(part), p: Record<string, Param> = {}
      if (!g.on) continue
      for (const q of g.parts) {
        const v = this.param(l, q, undefined), grad = v === undefined && ends(q)
        if (v !== undefined) p[q.match.split('/').pop()!] = v
        if (grad) Object.assign(p, grad)
      }
      if (at((p.useGlobalAngle as Num) ?? 0) > 0) p.localLightingAngle = light
      out.push({ match: 'style ' + kind, name: STYLES[kind] ?? kind, on: true, p })
    }
    return out
  }
  private camera(l: Lay): What {
    const g = l.body.sub('ADBE Camera Options Group'), told = this.told(l), far = (l.comp.w * l.comp.wide) / (2 * Math.tan((39.59775271 * Math.PI) / 360)), one = (n: string, usual: number) => numbers(g, 'ADBE Camera ' + n, [usual], told)[0]
    const deep = at(one('Depth of Field', 0)) > 0
    return { kind: 'camera', zoom: one('Zoom', far), ...this.aim(l), ...(deep && { focus: one('Focus Distance', far), aperture: join([one('Aperture', (l.comp.w * l.comp.wide) / 76), one('Blur Level', 100)], (a, b) => (a * b) / 100) }) }
  }
  private aim(l: Lay) {
    if (!l.flag.twoNodes) return {}
    const [x, y, z] = numbers(l.body.sub('ADBE Transform Group'), 'ADBE Anchor Point', [l.comp.w / 2, l.comp.h / 2, 0], this.told(l))
    return { poi: { x, y, z } }
  }
  private light(l: Lay): What {
    const g = l.body.sub('ADBE Light Options Group'), told = this.told(l), one = (n: string, usual: number) => numbers(g, 'ADBE ' + n, [usual], told)[0], c = g.value('ADBE Light Color'), v = c?.keys[0]?.v ?? c?.v ?? [], lamp = (['sun', 'spot', 'point', 'all', 'all'] as const)[l.lamp] ?? 'point'
    if (l.lamp === 4) told.close.add('light from a picture around it became even light')
    return { kind: 'light', lamp, color: v.length >= 4 ? hex(v[1], v[2], v[3]) : '#ffffff', power: one('Light Intensity', 100), cone: one('Light Cone Angle', 90), soft: one('Light Cone Feather 2', 50), even: at(one('Light Falloff Type', 1)) < 2, shadow: at(one('Casts Shadows', 0)) > 0, ...(lamp === 'sun' || lamp === 'spot' ? this.aim(l) : {}) }
  }

  timeline(comp: Comp): Timeline {
    const { layers } = comp, n = layers.length, solo = layers.some((l) => l.flag.solo), parents = new Set(layers.map((l) => l.parent).filter(Boolean)), pieces: Piece[] = [], sounds: Piece[] = [], end = comp.length * 1000, lamps = layers.some((l) => l.kind === 'light' && l.flag.seen)
    const line: Timeline = { id: String(comp.id), name: comp.name, width: comp.w, height: comp.h, fps: comp.fps, length: end, pieces, sounds, marks: comp.marks, captions: [], ...(comp.back !== '#000000' && { back: comp.back }) }
    if (Math.abs(comp.wide - 1) > 0.01) this.notes.add(`“${comp.name}” has pixels that are not square. They are square here.`)
    // A matte is named, or it is the layer above.
    const matteOf = (l: Lay) => (l.matte ? (layers.find((q) => q.id === l.matteId) ?? layers[l.index - 2]) : undefined), mattes = new Set(layers.map(matteOf).filter((q) => q && !q.flag.seen))
    for (const l of layers) {
      const told = this.told(l), clock = this.clock(l), a = clock.out(l.in * 1000), b = clock.out(l.out * 1000), stretched = l.flag.none && parents.has(l.id), start = stretched ? 0 : Math.max(0, Math.min(a, b)), stop = stretched ? end : Math.min(end, Math.max(a, b))
      const track = n - l.index, off = !l.flag.seen || l.flag.guide || (solo && !l.flag.solo), map1 = l.body.value('ADBE Time Remapping'), remapped = l.source && l.source.kind !== 'solid' && map1 && (map1.keys.length > 1 || !!map1.script)
      if (stop - start < 0.5) {
        if (parents.has(l.id)) pieces.push(this.twin(l, track, end))
        continue
      }
      const list: { what: What; from: number; to: number; ax?: [number, number] }[] = []
      if (l.flag.none) list.push({ what: { kind: 'null' }, from: start, to: stop })
      else if (l.flag.adjust) list.push({ what: { kind: 'adjust', w: this.size(l)[0], h: this.size(l)[1] }, from: start, to: stop })
      else if (l.kind === 'text') list.push(...this.texts(l, start, stop))
      else if (l.kind === 'shape') list.push({ what: { kind: 'drawing', list: vectors(l.body.sub('ADBE Root Vectors Group'), told) }, from: start, to: stop })
      else if (l.kind === 'camera') list.push({ what: this.camera(l), from: start, to: stop })
      else if (l.kind === 'light') list.push({ what: this.light(l), from: start, to: stop })
      else if (l.kind === 'other' || !l.source) list.push({ what: { kind: 'unknown', why: l.source ? '3D models are not read from After Effects yet' : 'its source is missing in the project' }, from: start, to: stop })
      else if (l.source.kind === 'solid') list.push({ what: { kind: 'solid', color: l.source.color!, w: l.source.w, h: l.source.h }, from: start, to: stop })
      else if (l.source.kind === 'comp') list.push({ what: { kind: 'line', id: String(l.source.id) }, from: start, to: stop })
      else if (l.source.picture) list.push({ what: { kind: 'media', id: String(l.source.id) }, from: start, to: stop })
      const rate = l.source?.rate ?? 1, runs = l.source && l.source.kind !== 'solid' && !l.source.still && !l.flag.none && !l.flag.adjust, masks = this.masks(l)
      const place = this.place(l), effects = [...this.effects(l, masks), ...this.styles(l)], matte = matteOf(l), loud = numbers(l.body.sub('ADBE Audio Group'), 'ADBE Audio Levels', [0, 0], told)
      const letters = l.kind === 'text' ? lettersOf(l.body.sub('ADBE Text Properties'), told) : undefined
      const notes = () => {
        const own = this.lost.get(l)!
        const why = [...new Set(own.scripts.values())]
        return [...(why.length ? [`${own.scripts.size > 1 ? own.scripts.size + ' expressions' : 'an expression'} did not come over, only the keyframes: ${why.slice(0, 3).join(', ')}`] : []), ...told.close, ...[...told.lost].map((x) => x + ' did not come over')]
      }
      const base = (what: What, from: number, to: number): Piece => {
        const p: Piece = { id: `${comp.id}/${l.id}`, name: l.name, what, track, start: from, end: to, from: 0, speed: 1, place, blend: BLENDS[l.blend] ?? 'normal', effects, masks, gain: 1, pan: 0, loud: false, hidden: off, locked: l.flag.locked }
        if (l.parent) p.parent = `${comp.id}/${l.parent}`
        if (matte) p.matte = { by: `${comp.id}/${matte.id}`, kind: (['alpha', 'alpha-invert', 'luma', 'luma-invert'] as const)[l.matte - 1] ?? 'alpha' }
        if (mattes.has(l)) (p.stencil = true), (p.hidden = false)
        if (l.kind === 'text') (p.inner = true), (p.letters = letters)
        if (l.flag.space || l.kind === 'camera' || l.kind === 'light') p.space = true
        // The angle of the shutter is a setting of the whole project there. Nearly everyone leaves it at half a frame.
        if (l.kind === 'camera' ? layers.some((q) => q.flag.blur && q.flag.space) : l.flag.blur && !l.flag.adjust) p.open = 50
        if (p.space && lamps && at(numbers(l.body.sub('ADBE Material Options Group'), 'ADBE Accepts Lights', [1], told)[0]) > 0) p.lit = true
        const back = (t: number) => clock.back(t + from), out = (t: number) => clock.out(t) - from
        if (!runs) return clocked(p, out, back)
        if (remapped) {
          const v = (map1.script && told.script(map1, l.body.find('ADBE Time Remapping')!)) || nums(map1)
          return { ...clocked(p, out, back), own: true, remap: asCurve(retime(map(v[0], (s) => s * 1000 * rate), out, back)) }
        }
        // The time of the source runs through all movements of the layer.
        const x = clock.back(from) * rate, y = clock.back(to) * rate
        return { ...clocked(p, (t) => t * rate, (t) => t / rate), from: Math.min(x, y), speed: rate / Math.abs(l.stretch), ...(l.stretch < 0 && { back: true }) }
      }
      list.forEach((x, i) => {
        const p = base(x.what, x.from, x.to)
        if (i) p.id += '/' + i
        if (x.ax) p.place = { ...p.place, ax: map(p.place.ax, (v) => v - x.ax![0]), ay: map(p.place.ay, (v) => v - x.ax![1]) }
        pieces.push(p)
      })
      const own = notes()
      if (l.flag.keep) own.push('it is not limited to the shape of what lies below it')
      if (own.length && pieces.length) pieces[pieces.length - 1].notes = own
      // Its children go on moving with it where it is not seen.
      if (parents.has(l.id) && !stretched && layers.some((q) => q.parent === l.id && (this.clock(q).out(q.in * 1000) < start - 1 || this.clock(q).out(q.out * 1000) > stop + 1))) {
        for (const p of pieces) if (p.id.startsWith(`${comp.id}/${l.id}`)) p.id = p.id + '/seen'
        pieces.push(this.twin(l, track, end))
      }
      if (l.source?.sound && l.flag.heard && runs && !(solo && !l.flag.solo)) {
        const p = base(l.source.kind === 'comp' ? { kind: 'line', id: String(l.source.id) } : { kind: 'media', id: String(l.source.id) }, start, stop), level = clocked(loud, ...this.ways(p, clock, start, rate))
        sounds.push({ ...p, id: p.id + '/sound', effects: [], masks: [], blend: 'normal', matte: undefined, parent: undefined, stencil: undefined, space: undefined, loud: true, hidden: false, gain: join(level, (a, b) => 10 ** ((a + b) / 40)) })
      }
    }
    return line
  }
  private ways(p: Piece, clock: ReturnType<Reader['clock']>, start: number, rate: number): [(t: number) => number, (t: number) => number] {
    return p.own ? [(t) => clock.out(t) - start, (t) => clock.back(t + start)] : [(t) => t * rate, (t) => t / rate]
  }
  /** Only the movement of a layer, over the whole composition. */
  private twin(l: Lay, track: number, end: number): Piece {
    const clock = this.clock(l), p: Piece = { id: `${l.comp.id}/${l.id}`, name: l.name + ' (movement)', what: { kind: 'null' }, track, start: 0, end, from: 0, speed: 1, place: this.place(l), blend: 'normal', effects: [], masks: [], gain: 1, pan: 0, loud: false, hidden: false, ...(l.parent && { parent: `${l.comp.id}/${l.parent}` }), ...((l.flag.space || l.kind === 'camera') && { space: true }) }
    return clocked(p, clock.out, clock.back)
  }
  /** A text layer, once for every text it shows. */
  private texts(l: Lay, start: number, stop: number): { what: What; from: number; to: number; ax?: [number, number] }[] {
    const g = l.body.sub('ADBE Text Properties'), part = g.find('ADBE Text Document'), box = part?.body.find((c) => c.id === ':btds'), data = box?.one(':btdk'), v = part && valuesOf(part), clock = this.clock(l), told = this.told(l)
    if (!data) return l.sample ? [{ what: { kind: 'text', words: l.sample }, from: start, to: stop }] : []
    const all = documents(data.data), times = (v?.keys ?? []).map((k) => clock.out(k.t))
    const written = v?.script ? this.formulas.words(l, v, part!) : undefined
    if (written?.lost) this.lost.get(l)!.scripts.set(v!.list.from, written.lost)
    if (written?.list) {
      const { list } = written, d = all[0]
      for (const x of d.lost) told.close.add(x + ' became one style')
      return list.flatMap(({ at: when, text }, i) => {
        const from = Math.max(start, i ? when : start), to = Math.min(stop, list[i + 1]?.at ?? stop)
        return to - from < 0.5 || !text.trim() ? [] : [{ what: { kind: 'text' as const, words: { ...d.words, text } }, from, to, ...(d.corner && { ax: d.corner }) }]
      })
    }
    return all.flatMap((d, i) => {
      const from = i ? Math.max(start, times[i] ?? start) : start, to = Math.min(stop, times[i + 1] ?? stop)
      if (to - from < 0.5 || !d.words.text.trim()) return []
      for (const x of d.lost) told.close.add(x + ' became one style')
      return [{ what: { kind: 'text' as const, words: d.words }, from, to, ...(d.corner && { ax: d.corner }) }]
    })
  }
}
const STYLES: Record<string, string> = { dropShadow: 'Drop Shadow', innerShadow: 'Inner Shadow', outerGlow: 'Outer Glow', innerGlow: 'Inner Glow', bevelEmboss: 'Bevel and Emboss', chromeFX: 'Satin', solidFill: 'Color Overlay', gradientFill: 'Gradient Overlay', patternFill: 'Pattern Overlay', frameFX: 'Stroke' }
/** A standing value as a movement that stays. */
const asCurve = (n: Num): Curve => (n instanceof Curve ? n : new Curve([0], () => n))
