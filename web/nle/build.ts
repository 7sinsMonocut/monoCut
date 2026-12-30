// Turns what a reader found in a project of another editor into a monoCut project: the lowest track
// becomes the main track, everything above it layers, sequences inside of sequences nests. It keeps
// account of what is the same, what is only close and what is left out.
import { CHANGES, PICKS, told, type Animator } from '../animator'
import type { Layer } from '../layers'
import { BLENDS, interpolate, type Handles, type Key, type Look } from '../look'
import type { Nest } from '../nest'
import { lineAt, type Outline, type OutlineAt } from '../outlines'
import type { Project, ProjectAsset, ProjectClip, TextCue } from '../project'
import { spanOf } from '../warp'
import { around as covered, remade } from '../drawing'
import { BLEND, transition, translate, type How } from './fxmap'
import { around, at, clocked, Curve, facing, frozenAt, grid, isPair, join, map, retime, stand, times3, turning, upright, type Foreign, type Join, type Line, type Mask, type Moment, type Num, type Piece, type Raw, type Shape, type Timeline, type What, type Words } from './model'
import { LENGTHS, type RawAnimator } from './letters'
import { movement, Paint, still } from './paint'

/** A color table by its id, or an effect of the library with the names under which Resolve keeps its settings. */
export type Extra = { lut: string } | { plug: string; stored: Record<string, string> }
/** A file of the person that belongs to a source of the project. */
export interface Found {
  file: File
  kind: 'video' | 'image' | 'audio' | 'table'
  /** What a table or a script became here. */
  extra?: Extra
  width: number
  height: number
  /** Milliseconds, as the player, the decoder of pictures and the decoder of sound give them. */
  plays: number
  seen: number
  heard: number
}
/** What only a browser can do. */
export interface Kit {
  found(id: string): Found | undefined
  /** One picture of a video. */
  still(found: Found, ms: number): Promise<File | undefined>
  /** A part of a file played backwards. */
  back(found: Found, from: number, to: number, sound: boolean): Promise<Found | undefined>
  /** A picture with some words on it, or plain black. */
  card(name: string, w: number, h: number, words: string[]): Promise<File>
  letters(cue: TextCue, W: number, H: number): { w: number; h: number; size: number; advance: number; base: number }
  /** Whether a font is on this computer. */
  face(name: string): Promise<boolean>
  /** A color table or a script by the path that a grade gives. */
  extra?(path: string): Extra | undefined
  report?(done: number, text: string): void
}
export interface Row { how: How; kind: string; name: string; note?: string; count: number; where: string }
export interface Scene { layers: Layer[]; nests: Record<string, Nest>; assets: ProjectAsset[]; files: Map<string, File>; rows: Row[] }
export interface Built { project: Project; assets: Map<string, File>; rows: Row[] }

const STILL = 3600000
const uid = () => crypto.randomUUID()
/** A time on the timeline, and one in a source. Rounded so that no picture before or after is caught. */
const down = (ms: number) => Math.max(0, Math.floor(ms + 0.002)), up = (ms: number) => Math.max(0, Math.ceil(ms - 0.002))
const stamp = (ms: number) => { const s = Math.floor(ms / 1000); return (s >= 3600 ? Math.floor(s / 3600) + ':' + String(Math.floor(s / 60) % 60).padStart(2, '0') : Math.floor(s / 60)) + ':' + String(s % 60).padStart(2, '0') }

const later = (p: Piece, by: number): Piece => (by ? clocked(p, (t) => t - by, (t) => t + by) : p)
const frozen = (p: Piece, ms: number): Piece => frozenAt(p, ms)
const turned = (p: Piece, end: number): Piece => clocked(p, (t) => end - t, (t) => end - t)

/** An item whose movements count from its start, on the clock of the source in one stretch. A stretch that runs backwards plays a file of its own. */
function playing(p: Piece, r: Run, since: number): Piece {
  if (r.way === 'back') return clocked(p, (t) => (t - since) * r.speed, (t) => since + t / r.speed)
  if (!r.ramp || !p.remap) return clocked(p, (t) => r.from + (t - since) * r.speed, (t) => since + (t - r.from) / (r.speed || 1))
  const c = p.remap, end = since + r.end - r.start
  return clocked(p, (t) => (t < since ? r.from + (t - since) * r.speed : t > end ? r.to + (t - end) * r.speed : c.at(t)), (s) => {
    if (s <= r.from) return since + (s - r.from) / r.speed
    if (s >= r.to) return end + (s - r.to) / r.speed
    let lo = since, hi = end
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2
      if (c.at(mid) < s) lo = mid
      else hi = mid
    }
    return (lo + hi) / 2
  })
}

/** The same item, begun earlier. What moves on the time since its start stays where it was. */
function sooner(p: Piece, by: number): Piece {
  const film = p.what.kind === 'media' || p.what.kind === 'line', q = { ...p, start: p.start - by, from: p.from - by * (film ? p.speed : 1) }
  return by && p.own && film ? clocked(q, (t) => t + by, (t) => t - by) : q
}
/** A sound whose movements count from its start, on the clock of its source. */
function sourced(s: Piece): Piece {
  if (!s.own) return s
  const [r] = runs(s)
  return { ...(r.way === 'back' ? clocked(s, (t) => r.to - t * r.speed, (t) => (r.to - t) / r.speed) : playing(s, r, r.start - s.start)), own: false }
}
/** A stretch of an item that plays in one way. */
interface Run { start: number; end: number; from: number; to: number; speed: number; ramp?: Key[]; way: 'on' | 'still' | 'back' }
export function runs(p: Piece): Run[] {
  const length = p.end - p.start
  if (!p.remap) {
    const speed = Math.abs(p.speed) || 1
    if (Math.abs(p.speed) < 0.001) return [{ start: p.start, end: p.end, from: p.from, to: p.from, speed: 1, way: 'still' }]
    return [{ start: p.start, end: p.end, from: p.from, to: p.from + length * speed, speed, way: p.back ? 'back' : 'on' }]
  }
  const c = p.remap, stops = [0, ...c.times.filter((t) => t > 0 && t < length), length], steps: [number, number][] = [[0, c.at(0)]]
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1], b = stops[i], n = [0.25, 0.5, 0.75].every((u) => Math.abs(c.at(a + (b - a) * u) - (c.at(a) + (c.at(b) - c.at(a)) * u)) < 1) ? 1 : Math.min(24, Math.max(4, Math.ceil((b - a) / 60)))
    for (let k = 1; k <= n; k++) steps.push([a + ((b - a) * k) / n, c.at(a + ((b - a) * k) / n)])
  }
  const out: (Run & { rates: [number, number][] })[] = []
  for (let i = 1; i < steps.length; i++) {
    const [t0, s0] = steps[i - 1], [t1, s1] = steps[i], rate = (s1 - s0) / Math.max(1e-6, t1 - t0), way = rate < -0.03 ? 'back' : rate < 0.03 ? 'still' : 'on'
    let last = out[out.length - 1]
    if (last?.way !== way) out.push((last = { start: p.start + t0, end: 0, from: s0, to: s0, speed: 1, way, rates: [] }))
    last.end = p.start + t1
    if (way === 'back') last.from = s1
    else if (way === 'on') last.to = s1
    last.rates.push([Math.min(s0, s1), Math.abs(rate)])
  }
  return out.map(({ rates, ...r }) => {
    if (r.way === 'still') return r
    const [lo, hi] = [Math.min(...rates.map((x) => x[1])), Math.max(...rates.map((x) => x[1]))]
    if (hi - lo < 0.004) return { ...r, speed: hi }
    // Speeds of a ramp go up to 800 percent of the speed of the item.
    const base = Math.max(1, hi / 8), keys: Key[] = []
    if (r.way === 'back') return { ...r, speed: (r.to - r.from) / (r.end - r.start) }
    for (const [s, v] of rates) {
      const t = Math.max(0, Math.round(s)), k: Key = { t, v: Math.round(Math.max(10, (v / base) * 100) * 100) / 100, e: 'hold' }
      if (keys.length && t <= keys[keys.length - 1].t) keys[keys.length - 1] = k
      else keys.push(k)
    }
    return { ...r, speed: base, ramp: keys }
  })
}

/** What a transition does to the two items around it. */
interface Blend { id: string; how: How; length: number; before: number; join: Join }
interface Put { layer: Layer; z: number }

class Builder {
  private rows = new Map<string, Row>()
  private assets: ProjectAsset[] = []
  private files = new Map<string, File>()
  private used = new Map<File, Record<string, string>>()
  private nests: Record<string, Nest> = {}
  private nestIds = new Map<string, string>()
  private backs = new Map<string, Promise<Found | undefined>>()
  private W = 1920
  private H = 1080
  private frame = 40
  constructor(private f: Foreign, private kit: Kit) {}

  private say(how: How, kind: string, name: string, note = '', where = '') {
    const key = [how, kind, name, note].join('|'), row = this.rows.get(key)
    if (row) row.count++
    else this.rows.set(key, { how, kind, name, count: 1, where, ...(note && { note }) })
  }
  private asset(file: File, kind: ProjectAsset['kind'], length: number) {
    let known = this.used.get(file)
    if (!known) this.used.set(file, (known = {}))
    if (known[kind]) return known[kind]
    const id = uid()
    this.assets.push({ id, name: file.name.slice(0, 200), kind, path: 'media/' + id, size: file.size, sha256: '0'.repeat(64), durationMs: length })
    this.files.set(id, file)
    return (known[kind] = id)
  }

  /** Size of an item in pixels as its settings count them, and the share of it that is shown at 100 percent. */
  private sizeOf(p: Piece): { w: number; h: number; k: number; wide: number } {
    const { W, H } = this, w = p.what
    let size = { w: W, h: H }, wide = 1
    if (w.kind === 'media') {
      const m = this.f.media.get(w.id), found = this.kit.found(w.id)
      size = { w: m?.width || found?.width || W, h: m?.height || found?.height || H }
      wide = m?.wide ?? 1
    } else if (w.kind === 'line') {
      const l = this.f.lines.get(w.id)
      if (l) size = { w: l.width, h: l.height }
    } else if (w.kind === 'solid') size = { w: w.w, h: w.h }
    const [fw, fh] = [W / (size.w * wide), H / size.h]
    return { ...size, wide, k: p.fit === 'contain' ? Math.min(fw, fh) : p.fit === 'cover' ? Math.max(fw, fh) : 1 }
  }

  private masks(p: Paint, list: Mask[], box: { w: number; h: number; x?: number; y?: number; k?: number }) {
    const { w, h, x = 0, y = 0, k = 1 } = box
    for (const m of list) {
      if (m.mode === 'none') continue
      const steps = Array.isArray(m.line) ? m.line : [{ t: 0, line: m.line }]
      if (steps[0].line.points.length < 2 || p.m.length >= 64) continue
      const turn = (still(m.turn ?? 0) * Math.PI) / 180, size = still(m.scale ?? 100) / 100, mx = still(m.x ?? 0), my = still(m.y ?? 0)
      if ([m.x, m.y, m.turn, m.scale].some((v) => v instanceof Curve)) this.say('close', 'Masks', m.name || 'Mask', 'its line stands still instead of moving as a whole')
      const numbers = (l: Line) => {
        const n = l.points.length, cx = l.points.reduce((a, q) => a + q.x, 0) / n, cy = l.points.reduce((a, q) => a + q.y, 0) / n
        const spin = (dx: number, dy: number) => [(dx * Math.cos(turn) - dy * Math.sin(turn)) * size, (dx * Math.sin(turn) + dy * Math.cos(turn)) * size]
        return l.points.flatMap((q) => {
          const [px, py] = spin(q.x - cx, q.y - cy), a = spin(...q.in), b = spin(...q.out)
          return [((cx + px + mx - x) * k) / w, ((cy + py + my - y) * k) / h, (a[0] * k) / w, (a[1] * k) / h, (b[0] * k) / w, (b[1] * k) / h].map((v) => Math.round(Math.max(-20000, Math.min(20000, v * 100))  * 1e3) / 1e3)
        })
      }
      const lines = grid<{ t: number; line: Line; hold?: boolean }>(steps).map((s): OutlineAt => ({ t: s.t, p: numbers(s.line), ...(s.hold && { e: 'hold' as const }) }))
      const o: Outline = { lines }
      if (m.name) o.name = m.name.slice(0, 80)
      if (m.mode !== 'add') o.mode = m.mode === 'subtract' ? 'sub' : m.mode === 'intersect' ? 'int' : 'dif'
      if (m.invert) o.invert = true
      const part = (v: Num) => map(v, (n) => (n * k * 100) / h), put = (name: 'feather' | 'grow' | 'alpha', v: Num, lo: number, hi: number, def: number) => {
        const made = movement(v, 0.05, this.frame, lo, hi)
        if (made !== def) o[name] = made
      }
      put('feather', part(m.feather), 0, 1000, 0)
      put('grow', part(m.grow), -1000, 1000, 0)
      put('alpha', m.opacity, 0, 100, 100)
      p.m.push(o)
      this.say('same', 'Masks', m.name || 'Mask')
    }
  }
  private effects(p: Paint, piece: Piece, list: Piece['effects']) {
    p.extra = this.kit.extra
    for (const e of list) {
      if (!e.on) continue
      const said = translate(e, p)
      this.say(said.how, 'Effects', e.name || e.match, said.note, piece.name + ' at ' + stamp(piece.start))
    }
  }
  /** Place, size, turn and strength. `base` is the shown width in pixels at 100 percent of the item in monoCut. */
  private stand(p: Paint, piece: Piece, size: { w: number; h: number; k: number; wide: number }, k: number, anchor?: { x: Num; y: Num }) {
    const { W, H } = this, a = piece.place
    p.set('x', map(a.x, (v) => (v / W) * 100))
    p.set('y', map(a.y, (v) => (v / H) * 100))
    p.set('anchorX', anchor ? anchor.x : map(a.ax, (v) => (v / size.w) * 100))
    p.set('anchorY', anchor ? anchor.y : map(a.ay, (v) => (v / size.h) * 100))
    p.set('rotation', a.turn)
    p.set('opacity', a.alpha)
    const sx = map(a.sx, (v) => v * k), sy = map(a.sy, (v) => v * k), same = a.sx === a.sy || (sx instanceof Curve && sy instanceof Curve && sx.times.every((t) => Math.abs(sx.at(t) - sy.at(t)) < 0.01))
    const least = (n: Num) => (typeof n === 'number' ? n : Math.min(...n.times.map((t) => n.at(t))))
    if (same && least(sx) >= 1) p.set('scale', sx)
    else (p.set('scaleX', sx), p.set('scaleY', sy))
    if (a.crop) for (const [name, v] of [['cropL', a.crop.l], ['cropT', a.crop.t], ['cropR', a.crop.r], ['cropB', a.crop.b]] as const) p.plus(name, v)
    p.zoom = Math.abs(still(sy)) / 100
    if (piece.space) {
      p.s.space = '1'
      if (a.z !== undefined) p.set('z', map(a.z, (v) => (v / H) * 100))
      if (a.tilt !== undefined) p.set('tilt', a.tilt)
      if (a.spin !== undefined) p.set('turn', map(a.spin, (v) => -v))
      if (piece.lit) p.s.lit = '1'
    }
  }
  private blend(p: Paint, name: string, piece: Piece) {
    if (name === 'normal') return
    const [own, how] = BLEND[name] ?? (BLENDS.includes(name) ? [name, 'same' as How] : ['', 'left' as How])
    if (own) p.s.blend = own
    this.say(how, 'Blend modes', name.replace(/-/g, ' '), how === 'close' ? (own ? 'shown as ' + own.replace(/-/g, ' ') : 'shown as normal') : '', piece.name)
  }

  private joinOf(j: Join): Blend {
    const { id, how } = transition(j.match, j.name, j.way, j.back)
    return { id, how, length: j.length, before: (j.length * j.before) / 100, join: j }
  }
  private sayJoin(b: Blend, note = '') {
    const how: How = note && b.how === 'same' ? 'close' : b.how
    this.say(how, 'Transitions', b.join.name, note || (how === 'close' ? 'monoCut’s own transition of that kind' : ''))
  }

  /** The source of a media item as the kind that is asked for, or a card that says what is missing. */
  private async source(p: Piece, r: Run, main: boolean): Promise<{ id: string; kind: string; from: number; to: number; length: number; piece: Piece; speed: number; ramp?: Key[]; sound: boolean } | undefined> {
    const id = p.what.kind === 'media' ? p.what.id : '', m = this.f.media.get(id)
    let found = this.kit.found(id)
    // Movements that run on the time since the start are put on the clock of what this stretch plays.
    const since = r.start - p.start, mine = p.own ? playing(p, r, since) : undefined
    const span = r.end - r.start, picture = async (file: File, piece: Piece) => ({ id: this.asset(file, main ? 'image' : 'overlay', main ? 5000 : STILL), kind: 'image', from: 0, to: Math.min(STILL, span), length: STILL, piece, speed: 1, sound: false })
    if (!found || found.kind === 'audio') {
      const size = this.sizeOf(p), name = m?.name ?? p.name
      let card = this.cards.get(id)
      if (!card) this.cards.set(id, (card = this.kit.card('Missing ' + name.replace(/\.[^.]*$/, '') + '.png', size.w, size.h, ['Missing', name])))
      this.say('left', 'Files', name, 'a card stands in its place')
      return picture(await card, p.own ? later(p, since) : later(p, r.from))
    }
    if (found.kind === 'image') return picture(found.file, p.own ? later(p, since) : r.way === 'still' ? frozen(p, r.from) : later(p, r.from))
    if (r.way === 'still') {
      const file = await this.kit.still(found, r.from)
      if (file) return picture(file, p.own ? later(p, since) : frozen(p, r.from))
      this.say('close', 'Speed', 'Frozen picture', 'plays very slowly instead')
      return { id: this.asset(found.file, main ? 'video' : 'overlay', main ? found.plays : found.seen), kind: 'video', from: r.from, to: r.from + span / 10, length: main ? found.plays : found.seen, piece: p.own ? clocked(p, (t) => r.from + (t - since) / 10, (t) => since + (t - r.from) * 10) : frozen(p, r.from), speed: 0.1, sound: false }
    }
    let { from, to } = r, piece = mine ?? p
    if (r.way === 'back') {
      const key = [id, Math.round(from), Math.round(to)].join()
      let made = this.backs.get(key)
      if (!made) this.backs.set(key, (made = this.kit.back(found, Math.max(0, from), Math.min(to, found.seen), false)))
      const other = await made
      if (other) {
        found = other
        if (!mine) piece = turned(p, to)
        to -= from
        from = 0
        this.say('same', 'Speed', 'Played backwards')
      } else {
        if (mine) piece = clocked(p, (t) => from + (t - since) * r.speed, (t) => since + (t - from) / r.speed)
        this.say('left', 'Speed', 'Played backwards', 'it plays forwards', p.name)
      }
    }
    const length = main ? Math.min(found.plays, found.seen + 100) : found.seen
    return { id: this.asset(found.file, main ? 'video' : 'overlay', main ? found.plays : length), kind: 'video', from, to, length, piece, speed: r.speed, ramp: r.ramp, sound: found.heard > 0 }
  }
  private cards = new Map<string, Promise<File>>()

  /** The settings of a media item, whether it lies on the main track or above. */
  private lookOf(piece: Piece, main: boolean, effects: Piece['effects'], own?: Mask[]): { look: Look; width: number } {
    const size = this.sizeOf(piece), { W, H } = this, w = size.w * size.wide, share = (w / W) * 100
    // The main track lays a picture into the frame first, layers have a width of their own.
    const width = main ? 100 : Math.max(1, Math.min(400, share)), k = main ? 1 / Math.min(W / w, H / size.h) : share / width
    const p = new Paint(size.w, size.h, H)
    this.stand(p, piece, size, k * size.k)
    p.zoom = (Math.abs(still(piece.place.sy)) / 100) * size.k
    this.effects(p, piece, effects)
    this.masks(p, [...piece.masks, ...(own ?? [])], size)
    if (piece.open) p.set('motionBlur', piece.open)
    if (!main) this.blend(p, piece.blend, piece)
    return { look: p.look(this.frame), width }
  }

  private base(p: Piece, r: { start: number; end: number }, fields: Partial<Layer>): Layer {
    const start = down(r.start), end = Math.max(start + 1, down(r.end))
    const layer: Layer = { id: uid(), assetId: '', start, from: 0, to: Math.min(STILL, end - start), gain: 0, panel: '', locked: !!p.locked, x: 50, y: 50, width: 100, opacity: 1, fade: 0, name: p.name.slice(0, 200) || 'Item', ...fields }
    if (p.hidden) layer.hidden = true
    return layer
  }

  /** The layers for one item, from the lowest to the highest. */
  private async layersOf(p: Piece): Promise<Layer[]> {
    const what = p.what, plain = p.effects.filter((e) => !e.masks?.length), masked = p.effects.filter((e) => e.masks?.length && e.on)
    // An effect with a mask lies on a copy of the item that is only seen inside of the mask.
    const passes: { effects: Piece['effects']; masks?: Mask[]; copy: boolean }[] = [{ effects: plain, copy: false }, ...masked.map((e) => ({ effects: [...plain, e], masks: e.masks, copy: true }))]
    const out: Layer[] = []
    for (const pass of passes) {
      if (what.kind === 'adjust' && !pass.effects.length && passes.length > 1) continue
      const rows = pass.copy ? new Map(this.rows) : undefined
      if (what.kind === 'media') {
        for (const r of runs(p)) {
          const s = await this.source(p, r, false)
          if (!s) continue
          let start = r.start, from = s.from
          // Before the first picture of a file there is nothing to see.
          if (from < 0) (start -= from / s.speed), (from = 0)
          const begin = down(start), end = down(r.end), a = Math.min(up(from), s.length - 1), wanted = s.ramp ? s.to : a + (end - begin) * s.speed
          if (end <= begin || a < 0) continue
          const { look, width } = this.lookOf(s.piece, false, pass.effects, pass.masks)
          if (s.ramp) (look.k ??= {}).speed = s.ramp
          const speed = Math.max(0.1, Math.min(16, s.speed)), loud = p.loud && s.sound && !pass.copy
          out.push(this.base(p, { start: begin, end }, {
            assetId: s.id, from: a, to: Math.max(a + 1, Math.min(s.length, Math.round(wanted))), width, gain: loud ? 1 : 0, muted: !loud, ...(speed !== 1 && { speed }), ...(filled(look) && { look }),
          }))
        }
      } else {
        // What is made here has no beginning of its own, so its clock starts with it. A nest keeps the one of its sequence.
        out.push(...(await this.gen(what.kind === 'line' ? p : later(p, p.from), { start: p.start, end: p.end }, pass.effects, pass.masks)))
      }
      if (rows) this.rows = merged(rows, this.rows, pass.effects[pass.effects.length - 1])
    }
    return out
  }

  private async gen(p: Piece, r: { start: number; end: number }, effects: Piece['effects'], own?: Mask[]): Promise<Layer[]> {
    const { W, H } = this, what = p.what, size = this.sizeOf(p)
    if (what.kind === 'unknown') return this.say('left', 'Items', p.name, what.why, stamp(p.start)), []
    if (what.kind === 'adjust') {
      const paint = new Paint(W, H, H, true)
      paint.zoom = 1
      paint.set('opacity', p.place.alpha)
      this.effects(paint, p, effects)
      this.masks(paint, [...p.masks, ...(own ?? [])], { w: W, h: H })
      this.blend(paint, p.blend, p)
      const { x, y, ax, ay, sx, sy, turn } = p.place, all = [x, y, ax, ay, sx, sy, turn], own1 = what.w ?? W, own2 = what.h ?? H, corners = (v: number[]) => {
        const r = (v[6] * Math.PI) / 180, spot = (px: number, py: number) => [v[0] + (((px - v[2]) * v[4]) / 100) * Math.cos(r) - (((py - v[3]) * v[5]) / 100) * Math.sin(r), v[1] + (((px - v[2]) * v[4]) / 100) * Math.sin(r) + (((py - v[3]) * v[5]) / 100) * Math.cos(r)]
        return [spot(0, 0), spot(own1, 0), spot(own1, own2), spot(0, own2)]
      }
      // It rules the area where its own picture would lie. One that is not the whole frame gets that area as a mask.
      const whole = (c: number[][]) => [[0, 0], [W, 0], [W, H], [0, H]].every(([px, py]) => c.every(([ax, ay], i) => { const [bx, by] = c[(i + 1) % 4]; return (bx - ax) * (py - ay) - (by - ay) * (px - ax) >= -0.6 * Math.hypot(bx - ax, by - ay) }))
      const times = [...new Set(all.flatMap((n) => (n instanceof Curve ? n.times : [])))].sort((a, b) => a - b), moments: { t: number; v: number[][] }[] = []
      if (!times.length) moments.push({ t: 0, v: corners(all.map((n) => at(n))) })
      else for (let i = 0; i < times.length; i++) for (let k = 0; k < (i < times.length - 1 ? 12 : 1); k++) {
        const t = times[i] + (((times[i + 1] ?? times[i]) - times[i]) * k) / 12
        moments.push({ t, v: corners(all.map((n) => at(n, t))) })
      }
      if (!moments.every((m) => whole(m.v)) && paint.m.length < 64) {
        const mode = paint.m.length ? ('int' as const) : undefined
        paint.m.push({ name: 'Its area', ...(mode && { mode }), lines: grid(moments).map((m): OutlineAt => ({ t: m.t, p: m.v.flatMap(([px, py]) => [Math.max(-20000, Math.min(20000, (px / W) * 100)), Math.max(-20000, Math.min(20000, (py / H) * 100)), 0, 0, 0, 0]).map((v) => Math.round(v * 1e3) / 1e3) })) })
      }
      return [this.base(p, r, { gen: 'adjust', look: paint.look(this.frame) })]
    }
    if (what.kind === 'null') {
      const paint = new Paint(size.w, size.h, H)
      this.stand(paint, p, size, 1)
      return [this.base(p, r, { gen: 'null', width: 10, look: paint.look(this.frame) })]
    }
    if (what.kind === 'text') return [await this.text(p, what.words, r, effects, own)]
    if (what.kind === 'shape') return this.shapes(p, what.parts, r, effects, own)
    if (what.kind === 'solid') {
      const { look, width } = this.lookOf(p, false, effects, own)
      look.v = { ...look.v, ratio: Math.max(0.1, Math.min(1000, (what.h / what.w) * 100)) }
      look.s = { ...look.s, fill: what.color }
      return [this.base(p, r, { gen: 'rect', width, look })]
    }
    if (what.kind === 'line') {
      const nest = await this.nest(what.id)
      if (!nest) return this.say('left', 'Items', p.name, 'the sequence inside is empty'), []
      const all: Layer[] = [], ready = p.own ? undefined : this.lookOf(p, false, effects, own)
      for (const run of runs(p)) {
        let { from, to } = run, speed = run.speed, inside = nest
        const since = run.start - p.start, mine = p.own ? playing(p, run, since) : p
        let { look, width } = ready ?? this.lookOf(mine, false, effects, own)
        if (run.way === 'still') {
          // The sequence as it is at that moment, for as long as it is needed.
          inside = this.changed(nest, 'at ' + Math.round(run.from), (l) => held(l, Math.round(run.from)))
          ;({ look, width } = this.lookOf(p.own ? later(p, since) : frozen(p, run.from), false, effects, own))
          ;(from = 0), (to = run.end - run.start), (speed = 1)
        } else if (run.way === 'back') {
          const length = this.nests[nest].length, back = this.changed(nest, 'back', (l) => mirrored(l, length))
          if (this.nests[nest].tracks.some((l) => !l.gen)) this.say('close', 'Speed', p.name, 'played backwards, the films inside of it still play forwards')
          inside = back
          ;(from = Math.max(0, length - run.to)), (to = length - run.from)
          ;({ look, width } = this.lookOf(p.own ? clocked(p, (t) => from + (t - since) * speed, (t) => since + (t - from) / speed) : clocked(p, (t) => length - t, (t) => length - t), false, effects, own))
        } else if (run.ramp) this.say('close', 'Speed', p.name, 'a ramp on a sequence became one even speed')
        if (run.ramp) speed = (to - from) / (run.end - run.start)
        speed = Math.max(0.1, Math.min(16, speed))
        const late = Math.max(0, -from / speed), start = down(run.start + late), end = down(run.end), a = Math.min(STILL - 2, up(from + late * speed))
        if (end > start) all.push(this.base(p, { start, end }, { gen: 'nest', width, from: a, to: Math.max(a + 1, Math.min(STILL, Math.round(a + (end - start) * speed))), ...(speed !== 1 && { speed }), look: { ...look, s: { ...look.s, nest: inside } } }))
      }
      return all
    }
    if (what.kind === 'drawing') return this.drawing(p, what.list, r, effects, own)
    if (what.kind === 'camera') return this.camera(p, what, r)
    if (what.kind === 'light') return this.light(p, what, r)
    return []
  }
  /** A nest again with other times inside. */
  private changed(nest: string, how: string, each: (l: Layer) => Layer | undefined): string {
    const key = nest + ' ' + how, known = this.nestIds.get(key)
    if (known) return known
    const id = uid(), from = this.nests[nest]
    this.nestIds.set(key, id)
    // Layers that follow others or point at them need the new names.
    const names = new Map<string, string>(), tracks = from.tracks.flatMap((l) => {
      const made = each(l)
      if (!made) return []
      const own = uid()
      names.set(l.id, own)
      return [{ ...made, id: own }]
    })
    for (const l of tracks) for (const n of ['parent', 'aim']) if (l.look?.s?.[n]) l.look = { ...l.look, s: { ...l.look.s, [n]: names.get(l.look.s[n]) ?? '' } }
    this.nests[id] = { ...from, tracks }
    return id
  }

  private drawing(p: Piece, list: Raw[], r: { start: number; end: number }, effects: Piece['effects'], own?: Mask[]): Layer[] {
    const { W, H } = this, near = this.frame, steps = remade(list, (v, lo, hi) => movement(v, 0.05, near, lo, hi), (c) => (typeof c === 'string' ? c : eased(grid(c)).map(({ v, ...k }) => ({ ...k, c: v }))), rows, rows)
    const box = covered(steps, 0, r.end - r.start)
    if (!box) return this.say('left', 'Items', p.name, 'a shape without a line or a color'), []
    const fine = box.map((v, i) => (i < 2 ? Math.floor(v) : Math.ceil(v) + 1)) as [number, number, number, number], [x, y, w, h] = fine
    const share = (w / W) * 100, width = Math.max(1, Math.min(400, share)), paint = new Paint(w, h, H), a = p.place
    this.stand(paint, { ...p, place: { ...a, ax: map(a.ax, (v) => v - x), ay: map(a.ay, (v) => v - y) } }, { w, h, k: 1, wide: 1 }, share / width)
    paint.zoom = Math.abs(still(a.sy)) / 100
    this.effects(paint, p, centred(effects, W / w, H / h, (-x - w / 2) / w, (-y - h / 2) / h))
    this.masks(paint, [...p.masks, ...(own ?? [])], { w, h, x, y })
    if (p.open) paint.set('motionBlur', p.open)
    this.blend(paint, p.blend, p)
    const look = paint.look(near)
    look.v = { ...look.v, ratio: Math.max(0.1, Math.min(1000, (h / w) * 100)) }
    look.d = { box: fine, list: steps }
    this.say('same', 'Items', 'Shape layer')
    return [this.base(p, r, { gen: 'drawing', width, look })]
  }
  /** What a camera or a light looks at, put into three turns in the plane of the frame. */
  private aimed(p: Piece, poi: { x: Num; y: Num; z: Num } | undefined): Num[] {
    const a = p.place, own = [a.tilt ?? 0, a.spin ?? 0, a.turn]
    if (!poi) return own
    return turning([a.x, a.y, a.z ?? 0, poi.x, poi.y, poi.z, ...own], (v) => {
      const look = facing(v[3] - v[0], v[4] - v[1], v[5] - v[2])
      return upright([look, around(1, v[7]), around(0, v[6]), around(2, v[8])].reduce(times3))
    })
  }
  private camera(p: Piece, what: Extract<Piece['what'], { kind: 'camera' }>, r: { start: number; end: number }): Layer[] {
    const { W, H } = this, paint = new Paint(W, H, H), a = p.place, [tilt, spin, turn] = this.aimed(p, what.poi), all = [a.x, a.y, a.z ?? 0, tilt, spin, what.zoom]
    // Its place is the spot on the picture plane that it looks at. From there it stands back as far as its lens needs.
    const spot = (k: 0 | 1 | 2) => join(all, (x, y, z, t, s, far) => {
      const m = times3(around(1, s), around(0, t))
      return [x, y, z][k] + m[k * 3 + 2] * far
    })
    paint.set('x', map(spot(0), (v) => (v / W) * 100))
    paint.set('y', map(spot(1), (v) => (v / H) * 100))
    paint.set('z', map(spot(2), (v) => (v / H) * 100))
    paint.set('tilt', tilt)
    paint.set('turn', map(spin, (v) => -v))
    paint.set('rotation', turn)
    paint.set('lens', map(what.zoom, (v) => (36 * v) / (H * Math.max(1, W / H))))
    if (what.aperture !== undefined && what.focus !== undefined) {
      paint.set('focus', join([what.focus, what.zoom], (f, far) => (f / far) * 100))
      paint.set('aperture', join([what.aperture, what.focus], (n, f) => (n / (2 * Math.max(1, f)) / 0.12) * 100))
    }
    this.say('same', 'Items', 'Camera')
    if (p.open) paint.set('motionBlur', p.open)
    return [this.base(p, r, { gen: 'camera', width: 10, look: paint.look(this.frame) })]
  }
  private light(p: Piece, what: Extract<Piece['what'], { kind: 'light' }>, r: { start: number; end: number }): Layer[] {
    const { W, H } = this, paint = new Paint(W, H, H), a = p.place, [tilt, spin, turn] = this.aimed(p, what.poi)
    paint.set('x', map(a.x, (v) => (v / W) * 100))
    paint.set('y', map(a.y, (v) => (v / H) * 100))
    paint.set('z', map(a.z ?? 0, (v) => (v / H) * 100))
    paint.set('power', what.power)
    // The turn of a lamp that shines everywhere still turns what hangs on it.
    paint.set('tilt', tilt)
    paint.set('turn', map(spin, (v) => -v))
    paint.set('rotation', turn)
    if (what.lamp === 'spot') {
      if (what.cone !== undefined) paint.set('cone', what.cone)
      if (what.soft !== undefined) paint.set('soft', what.soft)
    }
    Object.assign(paint.s, { lamp: what.lamp, fill: what.color, ...(what.even && what.lamp !== 'sun' && what.lamp !== 'all' && { even: '1' }), ...(!what.shadow && { shadow: 'off' }) })
    this.say('close', 'Items', 'Light', 'monoCut’s own light with the same place, color and strength')
    return [this.base(p, r, { gen: 'light', width: 10, look: paint.look(this.frame) })]
  }

  private async nest(id: string): Promise<string | undefined> {
    const known = this.nestIds.get(id), line = this.f.lines.get(id)
    if (known) return this.nests[known] ? known : undefined
    if (!line?.pieces.length) return
    const own = uid()
    this.nestIds.set(id, own)
    const { W, H, frame } = this
    Object.assign(this, { W: line.width, H: line.height, frame: 1000 / line.fps })
    const tracks = this.lanes(await this.pile(line.pieces))
    Object.assign(this, { W, H, frame })
    this.nests[own] = { name: line.name.slice(0, 200), width: line.width, height: line.height, length: Math.max(1, Math.round(line.length)), tracks }
    this.say('same', 'Items', 'Sequence inside of a sequence')
    return own
  }

  private async faceOf(w: Words): Promise<{ face: string; weight: string; italic: string }> {
    if (!w.font) return { face: 'sans-serif', weight: w.bold ? '700' : '400', italic: w.italic ? '1' : '' }
    // The full name of a font already says how heavy it is.
    if (await this.kit.face(w.font)) return this.say('same', 'Fonts', w.font), { face: w.font, weight: '400', italic: '' }
    const [family, style = ''] = w.font.split('-'), spaced = family.replace(/([a-z])([A-Z])/g, '$1 $2')
    const weight = /black|heavy/i.test(style) ? '900' : /extra ?bold|ultra/i.test(style) ? '800' : /semi|demi/i.test(style) ? '600' : /bold/i.test(style) || w.bold ? '700' : /medium/i.test(style) ? '500' : /light|thin/i.test(style) ? '300' : '400', italic = /ital|obli/i.test(style) || w.italic ? '1' : ''
    for (const name of [family, spaced]) if (await this.kit.face(name)) return this.say('same', 'Fonts', w.font), { face: name, weight, italic }
    this.say('close', 'Fonts', w.font, 'not on this computer, so a usual one is shown. Install it or add its file')
    return { face: spaced.slice(0, 120), weight, italic }
  }
  private async text(p: Piece, w: Words, r: { start: number; end: number }, effects: Piece['effects'], own?: Mask[]): Promise<Layer> {
    const { W, H } = this, { face, weight, italic } = await this.faceOf(w), size = Math.max(1, Math.min(4000, (w.size * 540) / H))
    const s: Record<string, string> = { words: w.text.slice(0, 10000), face, weight, fill: w.color, ...(italic && { italic }), ...(w.align !== 'center' && { align: w.align }), ...(w.upper && { upper: '1' }) }
    const v: Record<string, number> = { size: Math.round(size * 100) / 100, ...(w.tracking && { spacing: Math.max(-20, Math.min(100, w.tracking / 10)) }), ...(w.leading && { leading: Math.max(60, Math.min(300, w.leading)) }), ...(w.room && { wide: Math.min(400, (w.room[0] / W) * 100) }) }
    // The line is drawn on both sides of the edge, and the letter lies over its inner half.
    if (w.outline && w.outline.width > 0) (s.outlined = '1'), (s.outlineColor = w.outline.color), (v.outlineW = Math.min(60, ((w.outline.width * 2) / w.size) * 100))
    if (w.shadow) v.shadow = Math.min(100, w.shadow * 0.6)
    if (w.box) (s.boxed = '1'), (s.boxColor = w.box.color), (v.boxOpacity = Math.min(100, w.box.opacity)), (v.boxPad = Math.min(100, (w.box.pad / w.size) * 100))
    const cue: TextCue = { id: 'measure', text: s.words, startMs: 0, endMs: 1000, kind: 'title', fontSize: v.size, fontFamily: face, positionX: 50, positionY: 50, maxWidth: v.wide || 1e5, alignment: w.align, color: w.color, outline: false, background: false, look: { v, s: { weight, ...(italic && { italic }), ...(w.upper && { upper: '1' }) } } }
    const box = this.kit.letters(cue, W, H)
    // Its own zero point: where the first line begins, on the line that the letters stand on.
    const left = w.room ? (w.align === 'left' ? 0 : w.align === 'right' ? box.w - w.room[0] : (box.w - w.room[0]) / 2) : w.align === 'left' ? 0 : w.align === 'right' ? box.w : box.w / 2, top = w.room ? 0 : box.advance / 2 + box.base
    const paint = new Paint(box.w, box.h, H), a = p.place
    this.stand(paint, p, { w: box.w, h: box.h, k: 1, wide: 1 }, 1, { x: map(a.ax, (n) => ((left + n) / box.w) * 100), y: map(a.ay, (n) => ((top + n) / box.h) * 100) })
    this.effects(paint, p, p.inner ? centred(effects, W / box.w, H / box.h, left / box.w - 0.5, top / box.h - 0.5) : effects)
    const sx = still(a.sx) / 100 || 1, sy = still(a.sy) / 100 || 1
    // Masks of a graphic count from the corner of the frame, those of a layer from its own zero point.
    this.masks(paint, [...p.masks, ...(own ?? [])], p.inner ? { w: box.w, h: box.h, x: -left, y: -top } : { w: box.w * sx, h: box.h * sy, x: still(a.x) - sx * (left + still(a.ax)), y: still(a.y) - sy * (top + still(a.ay)) })
    if (p.open) paint.set('motionBlur', p.open)
    this.blend(paint, p.blend, p)
    const look = paint.look(this.frame)
    look.v = { ...look.v, ...v }
    look.s = { ...look.s, ...s }
    this.say('same', 'Items', 'Text')
    if (p.letters?.length) look.a = this.letters(p.letters, w.size)
    return this.base(p, r, { gen: 'text', look, name: w.text.trim().split('\n')[0].slice(0, 80) || p.name })
  }

  /** Letter animators on monoCut's clock, with lengths as percent of the letter height. */
  private letters(list: RawAnimator[], size: number): Animator[] {
    const near = this.frame, limits = new Map(CHANGES.map(([n, , lo, hi]) => [n, [lo, hi]])), value = (v: Num, lo: number, hi: number) => movement(v, 0.05, near, lo, hi)
    return list.slice(0, 32).map((a) => {
      const out: Record<string, unknown> = { ...(a.name && { name: a.name }), ...(a.around && { around: a.around }), ...(a.late && { late: a.late }), ...(a.lateBy && { lateBy: a.lateBy }), ...(a.order && { order: a.order }) }
      for (const [n, [lo, hi]] of limits) {
        const v = a[n as keyof RawAnimator] as Num | undefined
        if (v !== undefined) out[n] = value((LENGTHS as readonly string[]).includes(n) ? map(v, (x) => (x / size) * 100) : v, lo, hi)
      }
      for (const n of ['color', 'line'] as const) {
        const c = a[n]
        if (c !== undefined) out[n] = typeof c === 'string' ? c : eased(grid(c)).map(({ v, ...k }) => ({ ...k, c: v }))
      }
      out.pick = a.pick.slice(0, 16).map((p) => {
        const made: Record<string, unknown> = { ...p }
        for (const [n, , lo, hi] of PICKS[p.is].fields) if (made[n] !== undefined) made[n] = value(made[n] as Num, lo, hi)
        if (p.is === 'formula' && told(p.code, 500, 1, 8, 100, 4000) === undefined) this.say('left', 'Effects', a.name || 'Letter animator', 'its formula uses something that monoCut does not know')
        return made
      })
      this.say('same', 'Effects', 'Letter animator')
      return out as unknown as Animator
    })
  }

  private async shapes(p: Piece, parts: Extract<Piece['what'], { kind: 'shape' }>['parts'], r: { start: number; end: number }, effects: Piece['effects'], own?: Mask[]): Promise<Layer[]> {
    const { W, H } = this, made: Layer[] = []
    for (const part of parts) {
      const box = boxOf(part.shape), sx = part.sx ?? 100, sy = part.sy ?? 100
      const inner: Piece = { ...p, effects: [], masks: [], blend: 'normal', hidden: false, space: false, place: { x: map(part.x, (v) => v + W / 2), y: map(part.y, (v) => v + H / 2), ax: map(part.ax ?? 0, (v) => v - box.x), ay: map(part.ay ?? 0, (v) => v - box.y), sx, sy, turn: part.turn ?? 0, alpha: part.alpha ?? 100 } }
      const share = (box.w / W) * 100, width = Math.max(1, Math.min(400, share)), paint = new Paint(box.w, box.h, H)
      this.stand(paint, inner, { w: box.w, h: box.h, k: 1, wide: 1 }, share / width)
      const look = this.outline(paint, part.shape, box), c = part.paint
      look.v = { ...look.v, ratio: Math.max(0.1, Math.min(1000, (box.h / box.w) * 100)), ...(c.line && c.width && { strokeW: Math.min(100, (c.width * 540) / H) }), ...(c.angle !== undefined && { angle: c.angle }) }
      look.s = { ...look.s, fill: c.color ?? '', ...(c.to && { fill2: c.to }), ...(c.line && { strokeColor: c.line }) }
      made.push(this.base(p, r, { gen: box.gen, width, look, name: p.name }))
    }
    if (!made.length) return this.say('left', 'Items', p.name, 'a shape without a line or a color'), []
    this.say('same', 'Items', 'Shape')
    // Several shapes that move together are a nest of their own, as large as the frame.
    const id = uid(), first = made[0].start
    this.nests[id] = { name: p.name.slice(0, 200) || 'Shapes', width: Math.round(W), height: Math.round(H), length: Math.max(1, made[0].to), tracks: made.map((l, i) => ({ ...l, start: l.start - first, lane: Math.min(63, i) })) }
    const place = { ...p.place, ax: map(p.place.ax, (v) => v + W / 2), ay: map(p.place.ay, (v) => v + H / 2) }, { look, width } = this.lookOf({ ...p, place, what: { kind: 'solid', color: '', w: W, h: H } }, false, effects, own)
    look.s = { ...look.s, nest: id }
    return [this.base(p, r, { gen: 'nest', width, look })]
  }
  private outline(paint: Paint, s: Shape, box: Boxed): Look {
    if (s.kind === 'path' && s.draw !== undefined) paint.set('draw', s.draw)
    if (s.kind === 'rect' && s.round) paint.set('radius', join([s.round], (v) => Math.min(100, (v * 200) / Math.max(1, Math.min(box.w, box.h)))))
    if (s.kind === 'star' || s.kind === 'polygon') {
      paint.set('sides', s.points)
      if (s.inner !== undefined) paint.set('inner', join([s.inner, s.outer], (a, b) => (a / Math.max(0.01, b)) * 100))
    }
    if ((s.kind === 'rect' || s.kind === 'ellipse') && (s.w instanceof Curve || s.h instanceof Curve)) {
      paint.set('scaleX', join([paint.get('scaleX'), s.w], (a, b) => (a * b) / box.w))
      paint.set('scaleY', join([paint.get('scaleY'), s.h], (a, b) => (a * b) / box.h))
    }
    const look = paint.look(this.frame)
    if (s.kind === 'path') {
      look.p = drawn(s.line, 512).map(([x, y]) => [Math.round(((x - box.x) / box.w) * 1e5) / 1e3, Math.round(((y - box.y) / box.h) * 1e5) / 1e3])
      if (s.line.closed) look.s = { ...look.s, closed: '1' }
    }
    return look
  }

  /** Everything on the tracks above the main one, with its height in the pile. */
  private async pile(pieces: Piece[], shift = 0): Promise<Put[]> {
    const out: Put[] = [], tracks = new Map<number, Piece[]>(), byId = new Map(pieces.map((p) => [p.id, p])), ids = new Map<string, string>(), shapes: [Layer, string][] = []
    for (const p of pieces) tracks.set(p.track, [...(tracks.get(p.track) ?? []), p])
    for (const [track, list] of [...tracks].sort((a, b) => a[0] - b[0])) {
      list.sort((a, b) => a.start - b.start)
      let last: { p: Piece; layers: Layer[]; sub: number } | undefined
      for (const p of list) {
        if (p.stencil) continue
        this.step(p.name)
        const near = last && Math.abs(last.p.end - p.start) < this.frame / 2 ? last : undefined
        const head = p.head ? this.joinOf(p.head) : near?.p.tail ? this.joinOf(near.p.tail) : undefined
        let q = p, start = p.start, end = p.end
        const lone = p.tail && !list.some((o) => o !== p && Math.abs(o.start - p.end) < this.frame / 2)
        if (head && near && !p.remap) {
          // Both items are seen while one becomes the other.
          const room = p.what.kind === 'media' && this.kit.found(p.what.id)?.kind === 'video' ? p.from / p.speed : Infinity, before = Math.max(0, Math.min(head.before, room))
          start -= before
          q = sooner(p, before)
          for (const l of near.layers) grow(l, down(p.start + head.length - head.before) - down(p.start), this.assets)
        }
        let layers = await this.layersOf(q)
        if (p.matte) {
          layers = await this.matte(p, q, layers, byId)
          const up = byId.get(p.matte.by)?.parent
          // The shape follows what its own item follows.
          if (up && layers[0]?.look?.s?.matte && layers[1]) shapes.push([layers[1], up])
        }
        for (const l of layers) if (!ids.has(p.id) || l.gen !== 'adjust') ids.set(p.id, ids.get(p.id) ?? l.id)
        const sub = near && head ? 5 - near.sub : 0
        if (head && layers.length) {
          const length = Math.round(near ? p.start + head.length - head.before - start : head.length)
          if (near) this.meet(head, near.layers, layers, sub > near.sub, length)
          else this.edge(head, layers, 'in', length)
        }
        if (lone && layers.length) this.edge(this.joinOf(p.tail!), layers, 'out', Math.round(p.tail!.length))
        layers.forEach((layer, i) => out.push({ layer, z: (track + shift) * 100 + sub * 10 + i }))
        last = { p: { ...p, end }, layers, sub }
      }
    }
    for (const [layer, id] of shapes) {
      const up = ids.get(id)
      if (up) layer.look = { ...layer.look, s: { ...layer.look?.s, parent: up } }
    }
    // Items that follow others name them by their new number.
    for (const p of pieces) {
      const own = ids.get(p.id), up = p.parent && ids.get(p.parent), layer = own && out.find((o) => o.layer.id === own)?.layer
      if (!layer || !up) continue
      layer.look = { ...layer.look, s: { ...layer.look?.s, parent: up } }
      const over = out.find((o) => o.layer.id === up)?.layer.look, uneven = !!(over?.k?.scaleX || over?.k?.scaleY) || Math.abs(over?.v?.scaleX ?? 100) !== Math.abs(over?.v?.scaleY ?? 100)
      if (uneven && !p.space && (layer.look.k?.rotation || (layer.look.v?.rotation ?? 0) % 90)) this.say('close', 'Items', p.name, 'it is slanted by the uneven size of the item it follows. Here it keeps its corners')
    }
    return out
  }
  private async matte(p: Piece, q: Piece, layers: Layer[], byId: Map<string, Piece>): Promise<Layer[]> {
    const by = byId.get(p.matte!.by)
    if (!by) return layers
    const shape = (await this.layersOf({ ...by, stencil: false, hidden: false, blend: 'normal' })).slice(0, 1), base = layers[0]
    if (!shape.length || !base) return layers
    if (layers.length > 1) this.say('close', 'Masks', p.name, 'effects with a mask of their own are left out where another layer gives the shape')
    // Without the shape nothing of the item is seen.
    const lo = Math.max(base.start, shape[0].start), hi = Math.min(q.end, by.end)
    if (hi - lo < 1) return []
    if (lo > base.start) (base.from = Math.round(base.from + (lo - base.start) * (base.speed ?? 1))), (base.start = lo)
    base.to = Math.max(base.from + 1, Math.min(base.to, Math.round(base.from + (down(hi) - lo) * (base.speed ?? 1))))
    base.look = { ...base.look, s: { ...base.look?.s, matte: p.matte!.kind } }
    this.say('same', 'Masks', 'Shape from another layer')
    return [base, shape[0]]
  }
  private set(l: Layer, v: Record<string, number>) {
    l.look = { ...l.look, v: { ...l.look?.v, ...v } }
  }
  /** One item after another on an upper track. The higher one comes or goes over the other. */
  private meet(b: Blend, a: Layer[], c: Layer[], above: boolean, length: number) {
    const fade = Math.max(50, Math.min(60000, length))
    if (above) this.edge(b, c, 'in', fade)
    else this.edge(b, a, 'out', fade)
  }
  /** A transition on one side only. */
  private edge(b: Blend, layers: Layer[], side: 'in' | 'out', length: number) {
    const wipe = /^(wipe|slide|push|whip)-(left|right|up|down)$/.exec(b.id), fx = wipe ? 'wipe' : b.id === 'clock' ? 'clock' : b.id === 'blinds' || b.id === 'strips' ? 'slats' : b.id === 'iris' ? 'bloom' : ''
    for (const l of layers) {
      const list = l.look?.s?.fx ?? '', name = 'fx' + fx[0]?.toUpperCase() + fx.slice(1)
      if (!fx || list.split(',').includes(fx) || l.gen === 'adjust') {
        this.set(l, { [side === 'in' ? 'fadeIn' : 'fadeOut']: Math.max(0, Math.min(60000, length)) })
        continue
      }
      const rate = l.speed ?? 1, from = side === 'in' ? l.from : Math.max(l.from, Math.round(l.to - length * rate)), to = Math.max(from + 1, Math.round(from + length * rate))
      l.look = { ...l.look, s: { ...l.look?.s, fx: list ? list + ',' + fx : fx }, k: { ...l.look?.k, [name + 'Shown']: side === 'in' ? [{ t: from, v: 0 }, { t: to, v: 100 }] : [{ t: from, v: 100 }, { t: to, v: 0 }] } }
      const way = wipe ? { left: 180, right: 0, up: 270, down: 90 }[wipe[2]]! : 0
      this.set(l, wipe ? { fxWipeWay: side === 'in' ? way : (way + 180) % 360, fxWipeSoft: 0 } : fx === 'slats' ? { fxSlatsAfter: 0 } : {})
    }
    this.sayJoin(b, !fx && !['dissolve', 'black'].includes(b.id) ? 'became a fade, because it lies on an upper track' : '')
  }
  /** Lanes for a pile: the same order from bottom to top, and never two items at once on one lane. */
  private lanes(list: Put[]): Layer[] {
    list.sort((a, b) => a.z - b.z || a.layer.start - b.layer.start)
    const ends = new Map<number, [number, number][]>()
    for (const p of list) {
      const own = p.layer, a = own.start, b = a + spanOf(own)
      // A neighbor may touch it, and the sums of ramps are a hair off.
      while ((ends.get(p.z) ?? []).some(([x, y]) => x < b - 3 && y > a + 3)) p.z += 0.01
      ends.set(p.z, [...(ends.get(p.z) ?? []), [a, b]])
    }
    list.sort((a, b) => a.z - b.z)
    const heights = [...new Set(list.map((p) => p.z))]
    if (heights.length <= 60) for (const p of list) p.layer.lane = heights.indexOf(p.z)
    else {
      // Very tall piles: every item goes as low as those under it at the same time allow.
      const done: { a: number; b: number; lane: number }[] = []
      let cut = false
      for (const { layer } of list) {
        const a = layer.start, b = a + spanOf(layer), lane = done.reduce((n, d) => (d.a < b - 3 && d.b > a + 3 ? Math.max(n, d.lane + 1) : n), 0)
        if (lane > 63) cut = true
        done.push({ a, b, lane })
        layer.lane = Math.min(63, lane)
      }
      if (cut) this.say('close', 'Items', 'More than 64 layers at once', 'the highest ones share a track')
    }
    return list.map((p) => p.layer)
  }

  /** Items that can lie on the main track: whole media files, one after another. */
  private onMain(line: Timeline): Piece[] {
    const own = line.pieces.filter((p) => p.track === 0).sort((a, b) => a.start - b.start)
    const fits = own.filter((p) => p.what.kind === 'media' && !p.hidden && p.blend === 'normal' && !p.parent && !p.matte && !p.stencil && !p.space && !own.some((o) => o !== p && o.start < p.end - 1 && o.end > p.start + 1))
    const covered = fits.reduce((n, p) => n + p.end - p.start, 0)
    return covered > line.length * 0.4 ? fits : []
  }
  private async primary(list: Piece[], quiet: Map<Piece, Piece>, above: Put[]): Promise<ProjectClip[]> {
    const clips: ProjectClip[] = []
    let pos = 0, last: { p: Piece; clip?: ProjectClip } | undefined
    const black = async () => this.asset((this.dark ??= await this.kit.card('Black.png', 64, Math.max(2, Math.round((64 * this.H) / this.W)), [])), 'image', 5000)
    const fill = async (until: number, look?: Look) => {
      const span = until - pos
      if (span < 1) return
      const speed = span < 100 ? Math.min(16, Math.ceil((1000 / span)) / 10) : 1, clip: ProjectClip = { id: uid(), assetId: await black(), inMs: 0, outMs: Math.max(100, Math.round(span * speed)), muted: true, ...(speed !== 1 && { speed }), ...(look && { look }) }
      clips.push(clip)
      pos += spanOf({ from: 0, to: clip.outMs, speed })
      return clip
    }
    for (let i = 0; i < list.length; i++) {
      let p = list[i]
      const next = list[i + 1], joined = last && Math.abs(last.p.end - p.start) < this.frame / 2, touches = next && Math.abs(next.start - p.end) < this.frame / 2
      this.step(p.name)
      const head = p.head ? this.joinOf(p.head) : joined && last!.p.tail ? this.joinOf(last!.p.tail) : undefined
      // Where the next picture begins to come in, this one ends on the main track. It keeps playing below.
      const cutOf = (b: Blend, q: Piece) => q.start - Math.max(0, Math.min(b.before, q.remap || this.kit.found((q.what as { id: string }).id)?.kind !== 'video' ? b.before : q.from / q.speed))
      let end = p.end, trans: { trans: string; ms: number } | undefined
      if (touches) {
        const b = next.head ? this.joinOf(next.head) : p.tail ? this.joinOf(p.tail) : undefined
        if (b && !next.remap) end = Math.max(p.start + 100, cutOf(b, next))
      }
      if (head && joined && !p.remap) {
        const cut = Math.max(cutOf(head, p), pos), before = p.start - cut
        trans = { trans: head.id, ms: before + head.length - head.before }
        p = sooner(p, before)
        this.sayJoin(head)
      } else if (head && p.start >= 1) {
        trans = { trans: head.id, ms: head.length }
        this.sayJoin(head)
      }
      const tail = !touches && p.tail ? this.joinOf(p.tail) : undefined
      if (tail && i < list.length - 1) end -= tail.length
      if (down(p.start) > pos) await fill(down(p.start), undefined)
      const loud = quiet.get(p) ?? quiet.get(list[i]), masked = p.effects.filter((e) => e.masks?.length && e.on), plain = p.effects.filter((e) => !e.masks?.length)
      const parts = runs({ ...p, end: Math.max(end, p.start + 1) })
      let first = true, own: ProjectClip | undefined
      for (const r of parts) {
        const s = await this.source(p, r, true)
        if (!s) continue
        let from = s.from
        if (from < 0) (await fill(down(r.start - from / s.speed))), (from = 0)
        const wanted = down(r.end) - pos, a = Math.min(up(from), Math.max(0, s.length - 100))
        if (wanted < 1) continue
        let speed = Math.max(0.1, Math.min(16, s.speed)), to = Math.min(s.length, s.ramp ? Math.round(s.to) : Math.round(a + wanted * speed))
        if (to - a < 100) {
          if (s.kind === 'image') (speed = Math.min(16, Math.ceil(1000 / wanted) / 10)), (to = Math.max(100, Math.round(wanted * speed)))
          else {
            // Too short for the main track, so it lies above it.
            const z = 10 + (clips.length % 2)
            for (const [n, layer] of (await this.layersOf({ ...p, start: r.start, end: r.end, from: r.from, remap: undefined, speed: r.speed, loud: !!loud })).entries()) above.push({ layer, z: z + n })
            await fill(down(r.end))
            first = false
            continue
          }
        }
        const { look } = this.lookOf(s.piece, true, plain)
        if (s.ramp) (look.k ??= {}).speed = s.ramp
        if (first && trans && trans.ms >= 50) {
          look.s = { ...look.s, trans: trans.trans }
          look.v = { ...look.v, transMs: Math.round(Math.max(100, Math.min(5000, trans.ms))) }
        }
        if (first && head && p.start < 1) (look.v = { ...look.v, fadeIn: Math.round(Math.min(60000, head.length)) }), this.sayJoin(head, head.id === 'dissolve' || head.id === 'black' ? '' : 'became a fade in')
        if (r === parts[parts.length - 1] && tail && i === list.length - 1) (look.v = { ...look.v, fadeOut: Math.round(Math.min(60000, tail.length)) }), this.sayJoin(tail, tail.id === 'dissolve' || tail.id === 'black' ? '' : 'became a fade out')
        if (loud) this.sound(look, loud)
        own = { id: uid(), assetId: s.id, inMs: a, outMs: to, muted: !(loud && s.sound), ...(speed !== 1 && { speed }), ...(filled(look) && { look }) }
        clips.push(own)
        pos += spanOf({ from: a, to, speed, look })
        first = false
      }
      if (tail && i < list.length - 1) {
        // Fades into the empty place behind it.
        await fill(Math.max(down(next.start), pos + 100), { s: { trans: tail.id }, v: { transMs: Math.round(Math.max(100, Math.min(5000, tail.length))) } })
        this.sayJoin(tail)
      }
      if (masked.length) for (const [n, layer] of (await this.layersOf({ ...p, end })).slice(1).entries()) above.push({ layer, z: 20 + n })
      last = { p: list[i], clip: own }
    }
    return clips
  }
  private dark?: File

  /** Loudness, side and effects of a sound. */
  private sound(look: Look, s: Piece) {
    const p = new Paint(1, 1, 1)
    if (s.gain !== 1) p.set('volume', map(s.gain, (v) => v * 100))
    if (s.pan !== 0) p.set('pan', map(s.pan, (v) => v * 100))
    if (Math.abs(s.speed) !== 1) p.s.pitch = 'shift'
    for (const e of s.effects) {
      if (!e.on) continue
      const own = SOUNDS.find(([re]) => re.test(e.name) || re.test(e.match))
      if (own) for (const [n, v] of Object.entries(own[1])) p.set(n, v)
      this.say(own ? 'close' : 'left', 'Sound effects', e.name || e.match, own ? 'monoCut’s own effect of that kind, with its usual settings' : '', s.name)
    }
    const made = p.look(this.frame)
    if (made.v) look.v = { ...look.v, ...made.v }
    if (made.k) look.k = { ...look.k, ...made.k }
    if (made.s) look.s = { ...look.s, ...made.s }
  }
  /** The sounds of a sequence with those of the sequences inside of it. */
  private heard(line: Timeline, deep = 0): Piece[] {
    const out: Piece[] = []
    for (const s of line.sounds.map(sourced)) {
      if (s.what.kind !== 'line') {
        out.push(s)
        continue
      }
      const inner = this.f.lines.get(s.what.id)
      if (!inner || deep > 8 || s.hidden) continue
      const rate = Math.abs(s.speed) || 1, out2 = (t: number) => s.start + (t - s.from) / rate
      for (const q of this.heard(inner, deep + 1)) {
        const start = Math.max(s.start, out2(q.start)), end = Math.min(s.end, out2(q.end))
        if (end - start < 1) continue
        const from = q.from + (s.from + (start - s.start) * rate - q.start) * q.speed
        // Its own loudness runs on the clock of the sequence.
        const over = retime(s.gain, (t) => q.from + (t - q.start) * q.speed, (t) => q.start + (t - q.from) / q.speed)
        out.push({ ...q, id: s.id + '/' + q.id, start, end, from, speed: q.speed * rate, gain: join([q.gain, over], (a, b) => a * b), pan: q.pan || s.pan, effects: [...q.effects, ...s.effects], track: s.track + q.track, head: start === s.start ? s.head : q.head, tail: end === s.end ? s.tail : q.tail })
      }
    }
    return out
  }
  private async sounds(list: Piece[]): Promise<Layer[]> {
    const out: Put[] = []
    for (const s of list) {
      if (s.what.kind !== 'media') continue
      this.step(s.name)
      let found = this.kit.found(s.what.id)
      if (!found || !found.heard) {
        this.say('left', 'Sounds', this.f.media.get(s.what.id)?.name ?? s.name, found ? 'the file has no sound that can be played here' : 'the file is missing', stamp(s.start))
        continue
      }
      const before = s.head ? (s.head.length * s.head.before) / 100 : 0, after = s.tail ? s.tail.length * (1 - s.tail.before / 100) : 0
      const p = s.remap ? s : { ...s, start: s.start - Math.min(before, s.from / s.speed), end: s.end + after, from: Math.max(0, s.from - before * s.speed) }
      const parts = runs(p).filter((r) => r.way !== 'still')
      for (const r of parts) {
        let { from, to } = r, piece = s, start = r.start
        if (r.way === 'back') {
          const key = ['sound', s.what.id, Math.round(from), Math.round(to)].join()
          let made = this.backs.get(key)
          if (!made) this.backs.set(key, (made = this.kit.back(found, Math.max(0, from), Math.min(to, found.heard), true)))
          const other = await made
          if (other) (found = other), (piece = turned(s, to)), (to -= from), (from = 0)
        }
        if (from < 0) (start -= from / r.speed), (from = 0)
        const begin = down(start), end = down(r.end), a = up(from), speed = Math.max(0.1, Math.min(16, r.speed)), last = Math.min(found.heard, r.ramp ? Math.round(to) : Math.round(a + (end - begin) * speed))
        if (last - a < 1 || end <= begin) continue
        const look: Look = {}
        this.sound(look, piece)
        if (r.ramp) (look.k ??= {}).speed = r.ramp
        const volume = look.v?.volume
        if (volume !== undefined) delete look.v!.volume
        if (r === parts[0] && s.head) look.v = { ...look.v, fadeIn: Math.round(Math.min(60000, s.head.length)) }
        if (r === parts[parts.length - 1] && s.tail) look.v = { ...look.v, fadeOut: Math.round(Math.min(60000, s.tail.length)) }
        for (const j of [s.head, s.tail]) if (j) this.say('same', 'Transitions', j.name)
        const layer = this.base(s, { start: begin, end }, { assetId: this.asset(found.file, 'audio', found.heard), from: a, to: last, gain: volume === undefined ? 1 : Math.min(4, volume / 100), width: 50, ...(speed !== 1 && { speed }), ...(filled(look) && { look }) })
        if (s.hidden) (layer.muted = true), delete layer.hidden
        out.push({ layer, z: s.track * 100 })
      }
    }
    return this.lanes(out)
  }

  private done = 0
  private all = 1
  private step(name: string) {
    this.kit.report?.(Math.min(1, this.done++ / this.all), name)
  }
  /** One item of a preset as a look. */
  async preset(id: string): Promise<{ look: Look; rows: Row[]; kind: What['kind'] } | undefined> {
    const line = this.f.lines.get(id), p = line?.pieces[0]
    if (!line || !p) return
    Object.assign(this, { W: line.width, H: line.height, frame: 1000 / line.fps })
    if (p.loud) {
      const look: Look = {}
      this.sound(look, p)
      return { look, kind: p.what.kind, rows: this.sorted() }
    }
    // An effect inside of a mask would need a copy of the item.
    for (const e of p.effects) if (e.masks?.length) (delete e.masks), this.say('close', 'Effects', e.name, 'it works on the whole picture, not only inside of its mask')
    const [layer] = await this.layersOf({ ...p, start: 0, end: line.length })
    for (const note of [...(p.notes ?? []), ...this.f.notes]) this.say('close', 'Items', p.name, note)
    return { look: layer?.look ?? {}, kind: p.what.kind, rows: this.sorted().filter((r) => r.kind !== 'Items' || r.how !== 'same') }
  }
  private sorted() {
    const order = { left: 0, close: 1, same: 2 }
    return [...this.rows.values()].sort((a, b) => order[a.how] - order[b.how] || a.kind.localeCompare(b.kind))
  }
  /** A timeline as one layer for a project that is open. What can be heard in it gets layers of its own. */
  async scene(id: string, W: number, H: number): Promise<Scene> {
    const line = this.f.lines.get(id)
    if (!line) throw Error('This project has no such sequence.')
    Object.assign(this, { W, H, frame: 1000 / line.fps })
    const fit = { ...stand(line.width, line.height), x: W / 2, y: H / 2 }, layers = await this.layersOf({ id: 'scene', name: line.name, what: { kind: 'line', id }, track: 0, start: 0, end: line.length, from: 0, speed: 1, place: fit, fit: 'contain', blend: 'normal', effects: [], masks: [], gain: 1, pan: 0, loud: false, hidden: false })
    const sounds = await this.sounds(this.heard(line)), own = [...this.rows.entries()].find(([, r]) => r.name === 'Sequence inside of a sequence')
    // The layer itself is not worth a line in the list.
    if (own && !--own[1].count) this.rows.delete(own[0])
    for (const p of line.pieces) for (const note of p.notes ?? []) this.say('close', 'Items', p.name, note)
    for (const note of this.f.notes) this.say('left', 'Other', note)
    return { layers: [...layers, ...sounds], nests: this.nests, assets: this.assets, files: this.files, rows: this.sorted() }
  }
  async run(id: string): Promise<Built> {
    const line = this.f.lines.get(id)
    if (!line) throw Error('This project has no such sequence.')
    this.W = line.width
    this.H = line.height
    this.frame = 1000 / line.fps
    this.all = line.pieces.length + line.sounds.length + [...this.f.lines.values()].reduce((n, l) => n + (l === line ? 0 : l.pieces.length), 0) + 1
    if (line.back) {
      // The color behind everything is a layer of its own at the bottom.
      const back: Piece = { id: 'back', name: 'Background', what: { kind: 'solid', color: line.back, w: line.width, h: line.height }, track: -1, start: 0, end: line.length, from: 0, speed: 1, place: stand(line.width, line.height), blend: 'normal', effects: [], masks: [], gain: 1, pan: 0, loud: false, hidden: false }
      if (!this.onMain(line).length) line.pieces = [back, ...line.pieces.filter((p) => p.id !== 'back')]
    }
    const main = this.onMain(line), sounds = this.heard(line), quiet = new Map<Piece, Piece>()
    // Sound that belongs to its picture stays with it.
    for (const [i, p] of main.entries()) {
      if (p.head || p.tail || p.remap || p.back || (main[i + 1]?.head && Math.abs(main[i + 1].start - p.end) < 2)) continue
      const own = sounds.find((s) => s.what.kind === 'media' && p.what.kind === 'media' && s.what.id === p.what.id && !s.hidden && !s.head && !s.tail && !s.remap && !s.back && Math.abs(s.start - p.start) < 2 && Math.abs(s.end - p.end) < 2 && Math.abs(s.from - p.from) < 2 && Math.abs(s.speed - p.speed) < 0.001 && ![...quiet.values()].includes(s))
      if (own && (this.kit.found((p.what as { id: string }).id)?.heard ?? 0) > 0 && (p.end - p.start) * p.speed >= 100) quiet.set(p, own)
    }
    const above: Put[] = [], clips = await this.primary(main, quiet, above)
    const rest = line.pieces.filter((p) => !main.includes(p)), tracks = [...above, ...(await this.pile(rest, main.length ? 1 : 0))]
    const kept = new Set(quiet.values()), layers = [...this.lanes(tracks), ...(await this.sounds(sounds.filter((s) => !kept.has(s))))]
    const cues: TextCue[] = []
    for (const c of line.captions) {
      const w = c.words, from = down(c.from), to = down(c.to)
      if (to <= from || !w.text.trim()) continue
      const { weight, italic } = await this.faceOf(w)
      cues.push({ id: uid(), text: w.text.slice(0, 9000), startMs: from, endMs: to, kind: 'subtitle', fontSize: Math.max(8, Math.min(512, Math.round((w.size * 540) / this.H))), fontFamily: 'sans-serif', positionX: 50, positionY: Math.round(c.y ?? 84), maxWidth: 90, alignment: w.align === 'left' ? 'center' : w.align, color: w.color, outline: !w.box, background: !!w.box, look: { s: { weight, ...(italic && { italic }) } } })
    }
    if (cues.length) this.say('same', 'Items', `${cues.length} captions`)
    const count = new Map<string, number>()
    for (const p of line.pieces) if (p.what.kind === 'media' || p.what.kind === 'solid' || p.what.kind === 'adjust') count.set(p.what.kind, (count.get(p.what.kind) ?? 0) + 1)
    for (const [kind, n] of count) for (let i = 0; i < n; i++) this.say('same', 'Items', { media: 'Clip or picture', solid: 'Colored area', adjust: 'Adjustment layer' }[kind]!)
    for (const p of line.pieces) for (const note of p.notes ?? []) this.say('close', 'Items', p.name, note, stamp(p.start))
    for (const note of this.f.notes) this.say(/^An edit list/.test(note) ? 'close' : 'left', 'Other', note)
    const fps = [24, 25, 30, 48, 60].reduce((a, b) => (Math.abs(b - line.fps) < Math.abs(a - line.fps) - 0.01 ? b : a), 24), W = Math.round(line.width), H = Math.round(line.height)
    if (Math.abs(fps - line.fps) > 0.5) this.say('close', 'Other', 'Frame rate', `${Math.round(line.fps * 100) / 100} pictures a second became ${fps}`)
    const edge = [854, 1280, 1920, 2560, 3840].find((e) => e >= Math.max(W, H)) ?? 3840
    if (!clips.length && !layers.length && !cues.length) throw Error('There is nothing in this sequence that monoCut can show.')
    const project: Project = {
      schemaVersion: 1, projectId: uid(), revision: 0, title: (this.f.lines.size > 1 ? line.name : this.f.name || line.name).slice(0, 64) || 'Project', assets: this.assets, clips, textCues: cues,
      exportSettings: { format: 'mp4', edge, fps, mbps: edge > 1920 ? 24 : 12, frame: `${Math.max(16, Math.min(8192, W))}x${Math.max(16, Math.min(8192, H))}` },
      plugins: {
        studio: { version: 1, tracks: layers, nests: this.nests, visual: 'off', blur: 0, captions: true, karaoke: false, styles: [], locked: [], hidden: [] },
        ...(line.marks.length && { markers: line.marks.slice(0, 500).map((m) => ({ id: uid(), atMs: Math.max(0, Math.round(m.at)), label: m.label.slice(0, 80) })) }),
      },
    }
    if (line.marks.length > 500) this.say('close', 'Other', 'Markers', 'the first 500 of ' + line.marks.length)
    return { project, assets: this.files, rows: this.sorted() }
  }
}
/** What sounds do in other programs and what comes near it here. */
const SOUNDS: [RegExp, Record<string, number>][] = [
  [/reverb|convolution/i, { reverb: 35 }], [/delay|echo/i, { echo: 35 }], [/high ?pass|low ?cut/i, { lowCut: 120 }], [/low ?pass|high ?cut/i, { highCut: 6000 }],
  [/de-?ess/i, { deess: 50 }], [/de-?noise|noise (gate|reduction)|gate/i, { gate: 35 }], [/compress|dynamic|limiter|multiband|loudness|maximi/i, { compress: 45 }], [/^bass/i, { bass: 4 }], [/^treble/i, { treble: 4 }],
  [/distort|tube|analog|warm/i, { warm: 45 }], [/vinyl|guitar/i, { warm: 40, crackle: 25 }], [/chorus|flang|wobble/i, { wobble: 35 }],
]
const filled = (l: Look) => !!(l.v || l.k || l.s || l.c || l.p || l.m || l.d)
const eased = <T>(list: Moment<T>[]) => list.map(({ hold, ...m }) => ({ ...m, ...(hold && { e: 'hold' as const }) }))
const rows = (list: Moment<number[]>[]) => eased(grid(list)).map(({ v, ...k }) => ({ ...k, p: v.map((x) => Math.round(x * 1e3) / 1e3) }))
/** Places in effects of layers without a size of their own count on the whole frame. Here they are put on the item: `x` and `y` say where the middle of the frame lies in it. */
const centred = (list: Piece['effects'], kx: number, ky: number, x: number, y: number) =>
  list.map((e) => ({ ...e, p: Object.fromEntries(Object.entries(e.p).map(([n, v]) => [n, isPair(v) ? { x: map(v.x, (s) => 0.5 + x + (s - 0.5) * kx), y: map(v.y, (s) => 0.5 + y + (s - 0.5) * ky) } : v])) }))
/** A layer as it is at one moment, for as long as one likes. Nothing when it is not there then. */
function held(l: Layer, ms: number): Layer | undefined {
  const span = spanOf(l)
  if (ms < l.start || ms >= l.start + span) return l.gen === 'null' ? { ...l, start: 0, from: 0, to: STILL, speed: 1 } : undefined
  const at = l.from + (ms - l.start) * (l.speed ?? 1), look = l.look && stopped(l.look, at)
  if (l.gen) return { ...l, start: 0, from: 0, to: STILL, speed: 1, ...(look && { look }) }
  // A film goes on as slowly as it can.
  return { ...l, start: 0, from: Math.round(at), speed: 0.1, muted: true, ...(look && { look }) }
}
function stopped(look: Look, at: number): Look {
  const v = { ...look.v }
  for (const [n, k] of Object.entries(look.k ?? {})) v[n] = interpolate(k, at)
  return { ...look, v, k: undefined, ...(look.d && { d: { ...look.d, list: remade(look.d.list, (x) => (typeof x === 'number' ? x : interpolate(x, at)), (c) => c, (p) => [{ t: 0, p: lineAt(p, at) }], (g) => [{ t: 0, p: lineAt(g, at) }]) } }), ...(look.m && { m: look.m.map((o) => ({ ...o, lines: [{ t: 0, p: lineAt(o.lines, at) }] })) }) }
}
/** The curve that led to a key now leads away from it. */
const backwards = (k?: { h?: Handles }) => ({ h: k?.h && ([1 - k.h[2], k.h[3], 1 - k.h[0], k.h[1]] as Handles) })
/** A layer of a nest that runs backwards. */
function mirrored(l: Layer, length: number): Layer {
  const span = spanOf(l), start = Math.max(0, Math.round(length - l.start - span)), turn = l.from + l.to, flip = <K extends { t: number; e?: string; h?: Handles }>(keys: K[]): K[] =>
    keys.map((k, i) => ({ ...k, t: Math.max(0, turn - k.t), e: ({ in: 'out', out: 'in' } as Record<string, string>)[keys[i - 1]?.e ?? ''] ?? keys[i - 1]?.e, ...backwards(keys[i - 1]) })).reverse().filter((k, i, all) => !i || k.t > all[i - 1].t) as K[]
  if (!l.gen || !l.look) return { ...l, start }
  const { look } = l
  return { ...l, start, look: { ...look, ...(look.k && { k: Object.fromEntries(Object.entries(look.k).map(([n, k]) => [n, flip(k)])) }), ...(look.m && { m: look.m.map((o) => ({ ...o, lines: flip(o.lines) })) }), ...(look.d && { d: { ...look.d, list: remade(look.d.list, (x) => (typeof x === 'number' ? x : flip(x)), (c) => (typeof c === 'string' ? c : flip(c)), flip, flip) } }) } }
}
/** Effects of the copies were counted with the item itself. Only the one with the mask is new. */
function merged(before: Map<string, Row>, after: Map<string, Row>, own: { name: string; match: string } | undefined) {
  const out = new Map<string, Row>()
  for (const [key, row] of after) {
    const old = before.get(key)
    if (old && !(row.kind === 'Effects' && row.name === (own?.name || own?.match))) out.set(key, old)
    else out.set(key, row)
  }
  return out
}
/** Let an item end later, as far as its file goes. */
function grow(l: Layer, by: number, assets: ProjectAsset[]) {
  const end = l.gen ? STILL : (assets.find((a) => a.id === l.assetId)?.durationMs ?? l.to)
  l.to = Math.min(end, Math.round(l.to + by * (l.speed ?? 1)))
}
interface Boxed { x: number; y: number; w: number; h: number; gen: string }
/** The box around a shape, counted from its own zero point. */
export function boxOf(s: Shape): Boxed {
  const most = (n: Num) => Math.max(0.5, typeof n === 'number' ? n : Math.max(...n.times.map((t) => n.at(t))))
  if (s.kind === 'path') {
    const p = drawn(s.line, 512), xs = p.map((q) => q[0]), ys = p.map((q) => q[1]), x = Math.min(...xs), y = Math.min(...ys)
    return { x, y, w: Math.max(1, Math.max(...xs) - x), h: Math.max(1, Math.max(...ys) - y), gen: 'path' }
  }
  const [w, h] = s.kind === 'rect' || s.kind === 'ellipse' ? [most(s.w), most(s.h)] : [most((s as { outer: Num }).outer) * 2, most((s as { outer: Num }).outer) * 2]
  return { x: -w / 2, y: -h / 2, w, h, gen: s.kind }
}
/** A bent line as points, no more than `most`. */
export function drawn(l: Line, most: number): [number, number][] {
  const n = l.points.length, spans = l.closed ? n : n - 1, steps = Math.max(1, Math.min(24, Math.floor((most - 1) / Math.max(1, spans)))), out: [number, number][] = []
  for (let i = 0; i < spans; i++) {
    const a = l.points[i], b = l.points[(i + 1) % n], bent = a.out.some((v) => Math.abs(v) > 0.01) || b.in.some((v) => Math.abs(v) > 0.01)
    for (let k = 0; k < (bent ? steps : 1); k++) {
      const u = k / steps, w = 1 - u, one = (p: number, c: number, d: number, q: number) => w * w * w * p + 3 * w * w * u * c + 3 * w * u * u * d + u * u * u * q
      out.push([one(a.x, a.x + a.out[0], b.x + b.in[0], b.x), one(a.y, a.y + a.out[1], b.y + b.in[1], b.y)])
    }
  }
  if (!l.closed && n) out.push([l.points[n - 1].x, l.points[n - 1].y])
  return out.slice(0, most)
}

export const build = (f: Foreign, id: string, kit: Kit): Promise<Built> => new Builder(f, kit).run(id)
export const sceneOf = (f: Foreign, id: string, kit: Kit, W: number, H: number) => new Builder(f, kit).scene(id, W, H)
export const presetOf = (f: Foreign, id: string, kit: Kit) => new Builder(f, kit).preset(id)
