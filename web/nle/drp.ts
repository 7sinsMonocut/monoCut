// Projects and timelines of DaVinci Resolve (.drp, .drt): a zip of XML files whose elements keep most of
// what they say in binary blocks. Written from looking at such files and from public notes about them.
import { BlobReader, ZipReader } from '@zip.js/zip.js'
import { heard, JOINS, joined, placed, played, rate, untouched, type Setting, type Settings, type Turn } from './davinci'
import { plugin, readGrade } from './drx'
import { compose } from './fusion'
import { curve, map, stand, type Effect, type Foreign, type Knot, type Media, type Num, type Piece, type Timeline, type Words } from './model'
import { bytesIn, doubles, Fields, fromHex, inflate, numberIn, table, unpack } from './packed'
import { count, kid, kids, readXml, said, type El } from './xml'

/** The most that the files of one project may hold together. */
const MOST = 1024 * 1024 * 1024
const PICTURES = /\.(png|jpe?g|gif|webp|bmp|tiff?|tga|exr|dpx|psd|heic|avif|svg)$/i

const blob = (el: El | undefined, way: string) => {
  const text = said(el, way)
  return text ? fromHex(text) : undefined
}
const flagged = (el: El | undefined) => (count(el, 'Flags') & 2) !== 0
/** Frames: a whole number, and behind a line what is left of one. */
function frames(el: El, way: string): number {
  const [whole, rest] = said(el, way, '0').split('|'), more = rest ? doubles(fromHex(rest))[0] : 0
  const n = Number(whole) + (more > 0 && more < 1 ? more : 0)
  return Number.isFinite(n) ? n : 0
}
/** Every element below one, with those that it lies in. */
function walk(el: El, each: (el: El, over: El[]) => void) {
  const over: El[] = [], go = (e: El) => {
    each(e, over)
    over.push(e)
    for (const k of e.kids) go(k)
    over.pop()
  }
  go(el)
}
const first = (el: El | undefined, tag: string): El | undefined => {
  for (const k of el?.kids ?? []) {
    const found = k.tag === tag ? k : first(k, tag)
    if (found) return found
  }
}
function sizeIn(b: Uint8Array | undefined) {
  if (!b || b.length < 16) return
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), w = Number(v.getBigUint64(0)), h = Number(v.getBigUint64(8))
  return w >= 1 && h >= 1 && w <= 65536 && h <= 65536 ? { w, h } : undefined
}

/** The numbers of the settings: which group, and which one in it. */
const PLACES: Record<Setting, [group: number, id: number, part?: 0 | 1]> = {
  mode: [2, 0], opacity: [2, 1], pan: [4, 40], tilt: [4, 41], zoomX: [4, 42], zoomY: [4, 43], gang: [4, 44], pitch: [4, 45], yaw: [4, 46], turn: [4, 47], anchorX: [4, 48, 0], anchorY: [4, 48, 1], flipX: [4, 50], flipY: [4, 51],
  cropL: [6, 54], cropR: [6, 55], cropT: [6, 56], cropB: [6, 57], cropSoft: [6, 58], between: [44, 91], scaling: [44, 92], fadeIn: [72, 137], fadeOut: [72, 138], volume: [124, 95], soundIn: [124, 97], soundOut: [124, 98], side: [144, 0],
}
type Stated = { num?: Num; pair?: [Num, Num]; text?: string; color?: string; plug?: Fields; doc?: Uint8Array }
/** Colors are four numbers of two bytes each, the first of them the opacity. */
const tint = (b: Uint8Array | undefined) => (b && b.length >= 9 && b[0] === 1 ? '#' + [3, 5, 7].map((i) => b[i].toString(16).padStart(2, '0')).join('') : undefined)
/** What an item says of itself: groups of settings, each a number, a pair, a text or a plug-in. */
class Said {
  readonly groups: { kind: number; values: Map<number, Stated> }[] = []
  constructor(b: Uint8Array | undefined, when: (frame: number) => number) {
    for (const g of (b && Fields.of(unpack(b)))?.all(1) ?? []) {
      const values = new Map<number, Stated>()
      for (const p of g.all(9)) {
        const v = p.sub(3), one = v?.sub(1), keys = p.raw(10), made: Stated = {}
        if (one?.has(2)) made.num = one.num(2)
        else if (one?.has(3)) made.text = one.text(3)
        else if (one?.has(4)) made.num = one.num(4)
        else if (one?.has(5)) made.num = one.num(5)
        else if (one?.has(7)) {
          const b2 = one.raw(7), pair = b2 && b2.length >= 16 ? doubles(b2, false) : [one.sub(7)?.num(1) ?? 0, one.sub(7)?.num(2) ?? 0]
          made.pair = [pair[0], pair[1]]
        }
        if (one?.has(6)) made.color = tint(one.raw(6))
        if (one?.has(8)) made.doc = one.raw(8)
        const moving = keys && keysIn(keys, when)
        if (moving?.length === 1) made.num = moving[0]
        else if (moving?.length === 2) made.pair = [moving[0], moving[1]]
        made.plug = v?.sub(2)
        values.set(p.num(1), made)
      }
      this.groups.push({ kind: g.num(1), values })
    }
  }
  value = (kind: number, id: number) => this.groups.find((g) => g.kind === kind && g.values.has(id))?.values.get(id)
  get: Settings = (name) => {
    const [kind, id, part] = PLACES[name], v = this.value(kind, id) ?? (name === 'side' ? [...(this.groups.find((g) => g.kind === kind)?.values.values() ?? [])].find((x) => x.num !== undefined) : undefined)
    return part === undefined ? v?.num : v?.pair?.[part]
  }
}
/** Keys: a frame, how it goes on, and a number or two of them. */
function keysIn(b: Uint8Array, when: (frame: number) => number): Num[] | undefined {
  if (b.length < 20) return
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), long = -v.getInt32(0)
  if (long < 16 || long > b.length - 4) return
  const wide = long % 16 === 0 ? 16 : long % 24 === 0 ? 24 : 0
  if (!wide) return
  // 48 bytes are three keys of a number or two of a pair. Only one way gives frames that go on.
  const read = (size: number) => {
    const n = (size - 8) / 8, rows = Array.from({ length: long / size }, (_, i) => ({ f: v.getUint32(4 + i * size, true), v: Array.from({ length: n }, (_, k) => v.getFloat64(12 + i * size + k * 8, true)) }))
    return rows.every((r, i) => r.f < 1e8 && r.v.every((x) => Number.isFinite(x) && Math.abs(x) < 1e9 && (x === 0 || Math.abs(x) > 1e-9)) && (!i || r.f > rows[i - 1].f)) ? rows : undefined
  }
  const rows = (long % 16 === 0 ? read(16) : undefined) ?? (long % 24 === 0 ? read(24) : undefined)
  if (!rows) return
  return rows[0].v.map((_, k) => curve(rows.map((r): Knot => ({ t: when(r.f), v: r.v[k] }))))
}

/** The points of a speed map. Nothing where the source plays as it is. */
function turns(b: Uint8Array | undefined): Turn[] {
  if (!b || b.length < 9) return []
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), old = v.getUint32(0) === 0 && v.getUint32(4) === 1
  if ((b[0] === 2 && b.length % 8 === 1) || old) {
    // A second where the source ends, or from where to where the timeline and the source go.
    const n = old ? doubles(b.subarray(8)) : doubles(b.slice(1), false)
    return n.length === 5 && n[2] > n[1] ? [{ x: n[1], y: n[3] }, { x: n[2], y: n[4] }] : []
  }
  const t = table(b), raw = bytesIn(t, 'KeyframesBA')
  if (!raw) {
    const [x, y] = [numberIn(t, 'XMax'), numberIn(t, 'LastValidYOffset')]
    return x > 0 && t.LastValidYOffset !== undefined ? [{ x: 0, y: 0 }, { x, y }] : []
  }
  const parts = table(raw), names = Object.keys(parts)
  if (names.length) return names.flatMap((k): Turn[] => { const p = table(bytesIn(parts, k)); return Object.keys(p).length ? [{ x: numberIn(p, 'X'), y: numberIn(p, 'Y') }] : [] })
  const f = Fields.of(unpack(raw)), out = (f?.all(1) ?? []).map((p): Turn => {
    const h = doubles(p.raw(3))
    return { x: p.num(1), y: p.num(2), ...(h.length >= 4 && (h[0] < 0 || h[2] > 0) && { ease: [Math.min(0, h[0]), h[1], Math.max(0, h[2]), h[3]] as Turn['ease'] }) }
  })
  if (f && (f.has(2) || !out.some((q) => Math.abs(q.x) < 1e-9))) out.unshift({ x: 0, y: f.num(2) })
  return out
}

/** Titles with styles of their own: the text, and how its first letters look. */
function rich(b: Uint8Array | undefined, H: number): Words | undefined {
  if (!b || b.length < 60) return
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), wide = new TextDecoder('utf-16le')
  let at = -1
  for (let i = 4; i < Math.min(b.length - 40, 64); i++)
    // Two sizes that differ by ten lie before the letters.
    if (v.getUint32(i, true) === v.getUint32(i + 4, true) + 10 && v.getUint32(i + 4, true) >= 4) {
      at = i + 8
      break
    }
  if (at < 0) return
  const long = v.getUint32(at - 4, true) - 4
  if (long < 1 || long > 1e6 || at + long > b.length) return
  const text = wide.decode(b.subarray(at, at + (long & ~1))).replace(/\0/g, '').replace(/\r\n?|\u2028|\u2029/g, '\n')
  if (!text.trim()) return
  const rest = wide.decode(b.subarray(at + long, at + long + ((b.length - at - long) & ~1))), odd = wide.decode(b.subarray(at + long + 1, at + long + 1 + ((b.length - at - long - 1) & ~1)))
  const tint = /#[0-9a-f]{6}/i.exec(rest)?.[0] ?? /#[0-9a-f]{6}/i.exec(odd)?.[0], font = (/[A-Za-z][\w .-]{2,60}/.exec(rest) ?? /[A-Za-z][\w .-]{2,60}/.exec(odd))?.[0].trim()
  return { text, font: font || 'Open Sans', size: H * 0.08, color: tint?.toLowerCase() ?? '#ffffff', align: 'center' }
}

/** Levels of the mixer for each sound track: decibels, or nothing where it is silent. */
export function mixer(b: Uint8Array): (number | undefined)[] {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), end = b.length - 12, row = (at: number) => {
    const n = at <= end && v.getUint32(at, true) === 1 && v.getUint32(at + 4, true) <= 0xffff ? v.getUint32(at + 8, true) : 0
    return n > 0 && n <= 4096 ? n : 0
  }
  for (let at = 0; at < end; at++) {
    if (!row(at)) continue
    // Rows that follow each other: what it is, and one number for each strip. One of them has the names.
    const rows: { item: number; n: number; from: number }[] = []
    let p = at, names: string[] | undefined
    for (let n = row(p); n && !(names && rows[rows.length - 1].from > at + 4e6); n = row(p)) {
      const item = v.getUint32(p + 4, true)
      let q = p + 12
      if (item === 0xbc) {
        const own: string[] = []
        for (let i = 0; i < n && q + 4 <= b.length; i++) {
          const long = v.getUint32(q, true)
          if (long > 1000 || q + 4 + long > b.length) break
          own.push(new TextDecoder().decode(b.subarray(q + 4, q + 4 + long)))
          q += 4 + long
        }
        if (own.length < n) break
        names ??= own
      } else {
        q += n * 4
        if (q > b.length) break
      }
      rows.push({ item, n, from: p + 12 })
      p = q
    }
    const has = (item: number) => {
      const r = rows.find((x) => x.item === item && x.n === names?.length)
      return r && Array.from({ length: r.n }, (_, i) => v.getInt32(r.from + i * 4, true))
    }
    const strips = names && has(0x458), fader = names && has(1), silent = names && has(2)
    // Only the table of the tracks has levels, an equalizer and numbers of tracks. The others are buses and groups.
    if (strips && fader && has(0xdf) && !/^(Bus|VCA|Mapping|Folder)/.test(names![0])) {
      const out: (number | undefined)[] = []
      strips.forEach((s, i) => s >= 0 && s < 4096 && (out[s] = silent?.[i] ? undefined : Math.max(-120, Math.min(20, fader[i] / 10))))
      if (out.length) return out
    }
    if (rows.length > 3) at = p - 1
  }
  return []
}

interface Sequence { id: string; name: string; el: El; kind: string; pool?: string }

/** A project from the XML files in it, by their names. */
export async function resolveProject(files: Map<string, string>, name: string): Promise<Foreign> {
  const media = new Map<string, Media>(), lines = new Map<string, Timeline>(), notes: string[] = [], sequences = new Map<string, Sequence>(), pool = new Map<string, El>(), tracks = new Map<string, El[]>(), marks = new Map<string, El>()
  let title = '', lost = 0
  for (const [path, text] of files) {
    if (/(^|\/)Gallery\.xml$/i.test(path) || !text.trim()) continue
    let top: El
    try {
      top = readXml(text)
    } catch (e) {
      if (/(^|\/)project\.xml$/i.test(path)) throw e
      notes.push(`“${path.split('/').pop()}” in this project is damaged.`)
      continue
    }
    if (/(^|\/)project\.xml$/i.test(path)) title = said(top, 'ProjectName')
    walk(top, (el, over) => {
      if (el.tag === 'Sm2TiTrack') {
        // Layers that lie inside of a track are only heard or seen where the one on top has a hole.
        if (over.some((o) => o.tag === 'Sm2TiTrack')) lost += kids(el, 'Items/Element').length
        else tracks.set(said(el, 'Sequence'), [...(tracks.get(said(el, 'Sequence')) ?? []), el])
      } else if (el.tag === 'Sm2Sequence' && el.a.DbId) {
        const own = [...over].reverse(), up = own.find((o) => /^Sm2Mp(?!Folder)/.test(o.tag)), named = own.find((o) => kid(o, 'Name') && o.tag !== 'Sm2MpFolder')
        sequences.set(el.a.DbId, { id: el.a.DbId, name: said(up, 'Name') || said(named, 'Name', 'Timeline'), el, kind: up?.tag ?? '', pool: up?.a.DbId })
      } else if (/^Sm2Mp(?!Folder)/.test(el.tag) && el.a.DbId) pool.set(el.a.DbId, el)
      else if (el.tag === 'Sm2SequenceLockableBlob') marks.set(said(el, 'BlobOwner'), el)
    })
  }
  if (!tracks.size && !sequences.size && !pool.size) throw Error('This is not a project of DaVinci Resolve.')
  if (lost) notes.push(`${lost} items in extra layers inside of a track are left out.`)
  const inPool = new Map([...sequences.values()].map((s) => [s.pool, s]))

  function mediaOf(id: string, el: El | undefined, item: El): Media | undefined {
    const key = id || said(item, 'MediaFilePath'), have = media.get(key)
    if (have || !key) return have
    const picture = first(el, 'BtVideoInfo'), sound = first(el, 'BtAudioInfo'), info = [blob(picture, 'Clip'), blob(sound, 'Clip')].map((b) => Fields.of(b && unpack(b))).find((f) => f?.has(2))
    const folder = info?.text(1).replace(/[\\/]+$/, '') ?? '', file = info?.text(2) ?? '', path = file ? (folder ? folder + (folder.includes('\\') ? '\\' : '/') : '') + file : said(item, 'MediaFilePath')
    if (!el && !path) return
    const time = table(blob(picture, 'Time')), size = sizeIn(bytesIn(table(blob(picture, 'Geometry')), 'Resolution')), n = numberIn(time, 'NumFrames'), fps = rate(doubles(bytesIn(time, 'FrameRate'))[0] ?? 0)
    // A number of pictures that count up: "name.[0001-0100].png".
    const row = /\[(\d+)-(\d+)\]/.exec(file || path), called = said(el, 'Name') || path.split(/[\\/]/).pop() || said(item, 'Name', 'Media')
    const heard2 = table(bytesIn(table(blob(sound, 'TracksBA')), '0')), samples = numberIn(heard2, 'Duration'), hertz = numberIn(heard2, 'SampleRate')
    const still = !row && (n === 1 || (!n && !!picture && PICTURES.test(path)) || (!el && PICTURES.test(path))), sounds = !!sound || (!el && item.tag === 'Sm2TiAudioClip')
    const length = still ? 0 : picture && n > 1 ? (n * 1000) / fps : samples > 0 && hertz > 0 ? (samples * 1000) / hertz : 0
    const m: Media = {
      id: key, name: row ? called.replace(row[0], row[1]) : /\.[^.\\/ ]{1,5}$/.test(called) || !file ? called : file, path: row ? path.replace(row[0], row[1]) : path, still, picture: !!picture || (!el && !sounds), sound: sounds,
      ...(size && { width: size.w, height: size.h }), ...(length > 0 && { length }), ...(row && { row: { fps } }),
    }
    media.set(key, m)
    return m
  }
  const sizeOf = (s: Sequence | undefined) => sizeIn(blob(s?.el, 'Resolution'))

  const gradeOf = (el: El | undefined, fps: number): Effect[] => {
    const list = kid(el, 'pLmVerTable/ListMgt::LmVersionTable'), all = kids(list, 'Locals/Element').flatMap((e) => e.kids.filter((k) => k.tag === 'ListMgt::LmVersion')), own = all.find((v) => v.a.DbId === said(list, 'pActive')) ?? all[0]
    if (!own || said(own, 'HasCorrection') === 'false') return []
    try {
      return readGrade(blob(own, 'Body'), (f) => (f * 1000) / fps)
    } catch {
      return [{ match: 'Resolve old grade', name: 'Color grade', on: true, p: {} }]
    }
  }
  /** Windows count in pixels of the frame that the grade was made for. Here they count in pixels of the item. */
  const fitted = (list: Effect[], w: number, h: number): Effect[] =>
    list.map((e) => {
      const fw = Number(e.p.width) || w, fh = Number(e.p.height) || h
      if (!e.masks?.length || (fw === w && fh === h)) return e
      const x = w / fw, y = h / fh, line = (l: Piece['masks'][0]['line']) => (Array.isArray(l) ? l : { ...l, points: l.points.map((q) => ({ x: q.x * x, y: q.y * y, in: [q.in[0] * x, q.in[1] * y] as [number, number], out: [q.out[0] * x, q.out[1] * y] as [number, number] })) })
      const by = (n: Num, k: number) => map(n, (v) => v * k)
      return { ...e, masks: e.masks.map((m) => ({ ...m, line: line(m.line), feather: by(m.feather, x), grow: by(m.grow, x), ...(m.x !== undefined && { x: by(m.x, x) }), ...(m.y !== undefined && { y: by(m.y, y) }) })) }
    })

  /** What a composition of Fusion says, as text. */
  async function composition(el: El): Promise<string | undefined> {
    const own = kid(el, 'CompositionTable/Sm2TiCompositionTable'), packed = blob(own, 'CompositionBA')
    if (!packed || packed.length < 8) return
    try {
      const t = table(await inflate(packed.subarray(4))), data = bytesIn(t, `${count(own, 'ActiveCompositionIdx')}_data`) ?? bytesIn(t, '0_data')
      if (!data) return
      const plain = new TextDecoder().decode(data)
      if (!/Compressed\s*=\s*true/.test(plain.slice(0, 4000))) return plain
      // The tools are packed once more behind the head.
      for (let i = data.indexOf(0x78), n = 0; i >= 0 && n < 200; i = data.indexOf(0x78, i + 1), n++)
        if ([1, 0x5e, 0x9c, 0xda].includes(data[i + 1]) && ((data[i] << 8) | data[i + 1]) % 31 === 0)
          try {
            const text = new TextDecoder().decode(await inflate(data.subarray(i)))
            if (text.includes('{')) return text
          } catch {
            // Not the beginning of it.
          }
    } catch {
      return
    }
  }

  let made = 0
  /** One item of a track. It becomes several when a composition of its own makes it. */
  async function item(el: El, track: number, off: boolean, sound: boolean, line: Timeline, base: number): Promise<Piece[]> {
    const { width: W, height: H, fps } = line, frame = 1000 / fps, start = (frames(el, 'Start') - base) * frame, end = start + frames(el, 'Duration') * frame, into = frames(el, 'In'), kind = said(el, 'PrettyType')
    if (!(end > start) || end <= 0) return []
    const at = said(el, 'MediaRef'), under = pool.get(at), inside = inPool.get(at), own = new Said(blob(el, 'EffectFiltersBA'), (f) => (f - into) * frame)
    const p: Piece = {
      id: 'r' + ++made, name: said(el, 'Name') || kind || 'Item', what: { kind: 'unknown', why: `“${kind || 'Item'}”, something that Resolve makes itself` }, track, start, end, from: 0, speed: 1, place: stand(W, H), blend: 'normal', effects: [], masks: [], gain: 1, pan: 0, loud: false, hidden: off || flagged(el), own: true, notes: [],
    }
    let size: { w: number; h: number; wide?: number } = { w: W, h: H }
    if (inside) {
      let id = inside.id
      if (inside.kind === 'Sm2MpMulticamClip') {
        // One of several cameras. The one that is seen lies on a track of its own.
        const f = blob(el, 'FieldsBlob'), angle = Fields.of(f && unpack(f))?.sub(1)?.text(3) ?? ''
        id = angled(inside, angle, sound)
      }
      p.what = { kind: 'line', id }
      size = sizeOf(inside) ?? size
    } else if (/adjustment/i.test(kind)) p.what = { kind: 'adjust' }
    else if (/solid color/i.test(kind)) p.what = { kind: 'solid', color: colorOf(own) ?? '#000000', w: W, h: H }
    else if (under || said(el, 'MediaFilePath')) {
      const m = mediaOf(at, under, el)
      if (m) {
        p.what = { kind: 'media', id: m.id }
        size = { w: m.width ?? W, h: m.height ?? H }
      }
    }
    const still = p.what.kind === 'media' && media.get(p.what.id)?.still
    if ((p.what.kind === 'media' && !still) || p.what.kind === 'line') {
      const second = into / fps, way = turns(blob(el, 'MediaTimemapBA'))
      p.from = second * 1000
      // A file whose last picture lies between two of the timeline does not play faster for that.
      if (way.length !== 2 || Math.abs(way[1].x - way[0].x - (way[1].y - way[0].y)) > 2 / Math.min(fps, 24) || Math.abs(way[0].x - way[0].y) > 1e-6) played(p, way, second)
    }
    if (sound) {
      heard(p, own.get, frame)
      p.loud = true
      for (const g of own.groups) for (const v of g.values.values()) if (v.plug) p.effects.push(plugin(v.plug))
      if (own.groups.some((g) => g.kind === 128 && g.values.size)) p.effects.push({ match: 'Resolve Equalizer', name: 'Equalizer', on: true, p: {} })
      return [p]
    }
    const work = await composition(el), plugs: Effect[] = []
    for (const g of own.groups)
      for (const v of g.values.values()) {
        if (g.kind === 50 && v.plug) plugs.push(plugin(v.plug))
        else if (g.kind === 148 && v.text) plugs.push({ match: 'Fusion ' + v.text.replace(/\s/g, ''), name: v.text, on: true, p: {} })
      }
    p.effects = [...plugs, ...fitted(gradeOf(el, fps), size.w, size.h)]
    if (own.groups.some((g) => g.kind === 118 && [...g.values.values()].some((v) => v.pair || v.num))) p.notes!.push('“Dynamic zoom” is left out. “Slow zoom” in the motions of monoCut does the same.')
    placed(p, own.get, size, W, H, frame)
    const letters = own.groups.map((g) => [...g.values.values()].find((v) => v.doc)).find(Boolean)
    if (!work && p.what.kind === 'unknown' && letters) {
      const words = rich(letters.doc, H), spot = own.groups.map((g) => g.values.get(17)?.pair).find(Boolean)
      if (words) return wrapped([{ ...p, id: 'r' + ++made, what: { kind: 'text', words }, place: { ...stand(W, H), ax: 0, ay: -words.size * 0.35, x: typeof spot?.[0] === 'number' ? spot[0] * W : W / 2, y: typeof spot?.[1] === 'number' ? (1 - spot[1]) * H : H / 2 }, effects: [], blend: 'normal', notes: ['The font and size of this title may differ.'] }], p, line)
    }
    if (!work) return [p]
    try {
      // The clip goes into the composition as it is, and what comes out is laid into the frame.
      const bare = { ...p, effects: [], blend: 'normal', place: stand(size.w, size.h), notes: [] }
      if (p.what.kind !== 'unknown') Object.assign(bare, { fit: 'contain', place: { ...stand(size.w, size.h), x: W / 2, y: H / 2 } })
      const { pieces, notes: said2 } = compose(work, bare, W, H, fps)
      if (pieces.length) {
        pieces[0].notes = [...(pieces[0].notes ?? []), ...said2.map((s) => `Fusion: ${s}.`)]
        return wrapped(pieces, p, line)
      }
      if (p.what.kind === 'unknown') p.what.why = said2[0] ? `Fusion: ${said2[0]}` : 'an empty composition of Fusion'
      else p.notes!.push(...said2.map((s) => `Fusion: ${s}.`))
    } catch {
      p.notes!.push('Its composition of Fusion cannot be read.')
    }
    return [p]
  }
  /** Items that stand for one. They stay by themselves when nothing is done to them together, otherwise they become a timeline inside. */
  function wrapped(list: Piece[], p: Piece, line: Timeline): Piece[] {
    const { width: W, height: H } = line, plain = untouched({ ...p, effects: p.effects.filter((e) => e.on) }, W, H)
    if (plain && p.place.alpha === 100) return list
    const length = p.end - p.start, id = 'inside-' + p.id
    lines.set(id, { id, name: p.name, width: W, height: H, fps: line.fps, length, pieces: list.map((q, i) => ({ ...q, track: i, start: 0, end: length, hidden: false })), sounds: [], marks: [], captions: [] })
    return [{ ...p, what: { kind: 'line', id }, from: 0, speed: 1, back: undefined, remap: undefined, fit: undefined }]
  }
  const colorOf = (own: Said) => own.groups.flatMap((g) => [...g.values.values()]).find((v) => v.color)?.color
  /** Only one camera of a clip with several. */
  function angled(s: Sequence, angle: string, sound: boolean): string {
    const own = (tracks.get(s.id) ?? []).filter((t) => (said(t, 'Type') === '1') === sound), one = own.filter((t) => angle && table(blob(t, 'FieldsBlob')).AngleId === angle)
    if (!one.length) return s.id
    const id = `${s.id}#${angle}#${sound ? 1 : 0}`
    if (!lines.has(id)) {
      lines.set(id, empty(s, id))
      waiting.push(async () => fill(lines.get(id)!, s, one))
    }
    return id
  }
  const waiting: (() => Promise<void>)[] = []
  function empty(s: Sequence, id = s.id): Timeline {
    const size = sizeOf(s) ?? { w: 1920, h: 1080 }
    return { id, name: s.name, width: size.w, height: size.h, fps: rate(doubles(blob(s.el, 'FrameRate'))[0] ?? 24), length: 0, pieces: [], sounds: [], marks: [], captions: [] }
  }
  async function fill(line: Timeline, s: Sequence, own: El[]) {
    const { fps, width: W, height: H } = line, all = own.flatMap((t) => kids(t, 'Items/Element').flatMap((e) => e.kids.slice(0, 1))), low = all.length ? Math.min(...all.map((e) => frames(e, 'Start'))) : 0
    // The first frame has a number of its own, mostly that of one hour. It is kept in seconds.
    const sec = doubles(blob(s.el, 'MediaExtents'))[0] ?? 0, round = 60 * Math.round(fps), exact = Math.round(sec * fps), even = Math.round(sec * Math.round(fps))
    const zero = [exact, even].find((f) => f % round === 0 && f <= low) ?? [exact, even].find((f) => f <= low) ?? low, frame = 1000 / fps
    const fields = table(blob(s.el, 'FieldsBlob')), model = bytesIn(fields, 'FLStudioModelBA')
    let levels: (number | undefined)[] = []
    if (model && model.length > 8)
      try {
        levels = mixer(await inflate(model.subarray(4)))
      } catch {
        // Without the mixer every track is as loud as its items.
      }
    let v = 0, a = 0
    for (const t of own) {
      const type = said(t, 'Type', '0'), items = kids(t, 'Items/Element').flatMap((e) => e.kids.slice(0, 1)), sound = type === '1', index = sound ? a++ : type === '0' ? v++ : 0, off = flagged(t)
      if (type === '2') {
        if (!off)
          for (const e of items) {
            const f = blob(e, 'FieldsBlob'), text = (said(e, 'Name') || Fields.of(f && unpack(f))?.text(14) || '').replace(/<\/?(b|i|u|font)[^>]*>/gi, ''), from = (frames(e, 'Start') - zero) * frame
            if (text.trim() && !flagged(e)) line.captions.push({ from, to: from + frames(e, 'Duration') * frame, words: { text, font: 'Open Sans', size: H * 0.05, color: '#ffffff', align: 'center' } })
          }
        continue
      }
      const list: Piece[] = [], joins: { start: number; end: number; name: string }[] = [], level = levels.length > index ? levels[index] : 0
      for (const e of items)
        if (e.tag === 'Sm2TiTransition') {
          const start = (frames(e, 'Start') - zero) * frame, own = new Said(blob(e, 'EffectFiltersBA'), (f) => f * frame), name = own.groups.map((g) => JOINS[g.kind]).find(Boolean) ?? (said(e, 'PrettyType') || said(e, 'Name', 'Transition')), color = /dip to/i.test(name) && colorOf(own)
          joins.push({ start, end: start + frames(e, 'Duration') * frame, name: color && parseInt(color.slice(1, 3), 16) + parseInt(color.slice(3, 5), 16) + parseInt(color.slice(5), 16) > 600 ? 'Dip To White' : name })
        } else {
          const parts = await item(e, index, off || (sound && level === undefined), sound, line, zero)
          if (sound && level) for (const p of parts) p.gain = map(p.gain, (v) => v * 10 ** (level / 20))
          list.push(...parts)
        }
      joined(list, joins, frame)
      ;(sound ? line.sounds : line.pieces).push(...list)
    }
    const b = blob(marks.get(s.id), 'FieldsBlob'), f = Fields.of(unpack(bytesIn(table(b), 'BlobData') ?? new Uint8Array()))
    for (const m of f?.sub(2)?.all(2) ?? f?.all(2).flatMap((x) => x.all(2)) ?? []) {
      const at = zigzag(m.sub(1)?.num(1) ?? 0), text = m.raw(2), inner = text && text.length > 8 ? Fields.of(text.subarray(8)) : undefined, one = inner?.sub(1) ?? inner
      line.marks.push({ at: at * frame, label: (one?.text(4) || one?.text(3) || one?.text(5) || '').slice(0, 80) })
    }
    line.marks.sort((x, y) => x.at - y.at)
    line.length = Math.max(1, ...line.pieces.map((p) => p.end), ...line.sounds.map((p) => p.end), ...line.captions.map((c) => c.to))
    const grade = gradeOf(s.el, fps)
    if (grade.length && line.pieces.length) line.pieces.push({ id: 'r' + ++made, name: 'Grade of the timeline', what: { kind: 'adjust' }, track: v, start: 0, end: line.length, from: 0, speed: 1, place: stand(W, H), blend: 'normal', effects: fitted(grade, W, H), masks: [], gain: 1, pan: 0, loud: false, hidden: false, own: true, notes: [] })
  }
  for (const [id, own] of tracks) {
    // A track may belong to a timeline that nothing describes.
    const s = sequences.get(id) ?? { id, name: name.replace(/\.dr[pt]$/i, '') || 'Timeline', el: { tag: 'Sm2Sequence', a: {}, kids: [], text: '' }, kind: '' }
    const line = empty(s)
    lines.set(id, line)
    await fill(line, s, own)
  }
  for (let n = 0; waiting.length && n < 10000; n++) await waiting.shift()!()
  for (const s of sequences.values()) if (!lines.has(s.id)) lines.set(s.id, empty(s))
  // Timelines that lie in others, and clips made of others, are offered after the ones that hold everything.
  const inner = new Set([...lines.values()].flatMap((l) => [...l.pieces, ...l.sounds].map((p) => (p.what.kind === 'line' ? p.what.id.split('#')[0] : '')))), part = (l: Timeline) => Number(inner.has(l.id)) + 2 * Number(/Compound|Multicam|Fusion/.test(sequences.get(l.id)?.kind ?? ''))
  const order = [...lines.values()].filter((l) => !l.id.startsWith('inside-') && !l.id.includes('#') && (l.pieces.length || l.sounds.length)).sort((a, b) => part(a) - part(b) || b.pieces.length + b.sounds.length - a.pieces.length - a.sounds.length).map((l) => l.id)
  return { app: 'DaVinci Resolve', name: title || name.replace(/\.dr[pt]$/i, ''), media, lines, order, notes }
}
const zigzag = (n: number) => (n % 2 ? -(n + 1) / 2 : n / 2)

/** Recordings of a video mixer (ATEM) carry the same ending: lines that say when which camera was on air. */
function switched(text: string, name: string): Foreign {
  const rows = text.split(/\r?\n/).flatMap((l) => { try { return [JSON.parse(l)] } catch { return [] } }), head = rows[0]
  if (!head || !Array.isArray(head.sources)) throw Error('This is not a project of DaVinci Resolve.')
  const mode = /(\d+)[pi]([\d.]+)/.exec(String(head.videoMode ?? '')), H = Number(mode?.[1]) || 1080, fps = rate(Number(mode?.[2]) > 1000 ? Number(mode![2]) / 100 : Number(mode?.[2]) || 25), W = Math.round((H * 16) / 9)
  const second = (code: unknown) => { const [h, m, s, f] = String(code ?? '').split(/[:;.]/).map(Number); return ((((h * 60 + m) * 60 + s) * Math.round(fps) + f) / Math.round(fps)) * 1000 || 0 }
  const media = new Map<string, Media>(), zero = second(head.masterTimecode), source = new Map<number, { name: string; what: Piece['what']; late: number }>()
  for (const s of head.sources) {
    const id = Number(s._index_), called = String(s.name ?? 'Source')
    if (s.type === 'Color') {
      const { h = 0, s: sat = 0, l = 0 } = s.color ?? {}, tone = (n: number) => { const k = (n + h * 12) % 12; return Math.round((l - sat * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255).toString(16).padStart(2, '0') }
      source.set(id, { name: called, what: { kind: 'solid', color: '#' + tone(0) + tone(8) + tone(4), w: W, h: H }, late: 0 })
    } else if (s.file) {
      const path = String(s.file), key = 's' + id
      media.set(key, { id: key, name: path.split('/').pop()!, path, width: W, height: H, picture: true, sound: true, still: PICTURES.test(path) })
      source.set(id, { name: called, what: { kind: 'media', id: key }, late: second(s.startTimecode) - zero })
    } else source.set(id, { name: called, what: { kind: 'unknown', why: `“${called}” of the mixer` }, late: 0 })
  }
  const cuts = rows.flatMap((r) => { const b = r.mixEffectBlocks?.find((x: { _index_?: number; source?: number }) => !x._index_ && x.source !== undefined); return b ? [{ at: second(r.masterTimecode) - zero, source: Number(b.source) }] : [] }), last = Math.max(0, ...rows.map((r) => (r.masterTimecode ? second(r.masterTimecode) - zero : 0)))
  const pieces: Piece[] = [], length = Math.max(last, cuts[cuts.length - 1]?.at ?? 0) + 5000
  cuts.forEach((c, i) => {
    const s = source.get(c.source), end = cuts[i + 1]?.at ?? length
    if (s && end > c.at) pieces.push({ id: 'c' + i, name: s.name, what: s.what, track: 0, start: c.at, end, from: s.what.kind === 'media' ? Math.max(0, c.at - s.late) : 0, speed: 1, place: stand(W, H), fit: 'contain', blend: 'normal', effects: [], masks: [], gain: 1, pan: 0, loud: false, hidden: false, own: true, notes: [] })
  })
  const line: Timeline = { id: 'mixer', name: name.replace(/\.drp$/i, ''), width: W, height: H, fps, length, pieces, sounds: pieces.filter((p) => p.what.kind === 'media').map((p) => ({ ...p, id: p.id + 's', loud: true })), marks: [], captions: [] }
  return { app: 'an ATEM video mixer', name: line.name, media, lines: new Map([[line.id, line]]), order: pieces.length ? [line.id] : [], notes: ['Titles and pictures that the mixer laid over the cameras are left out.'] }
}

export async function readResolve(file: Blob, name: string): Promise<Foreign> {
  const head = new Uint8Array(await file.slice(0, 2).arrayBuffer())
  if (head[0] !== 0x50 || head[1] !== 0x4b) {
    if (head[0] === 0x7b && file.size < 64 * 1024 * 1024) return switched(await file.text(), name)
    throw Error('This is not a project of DaVinci Resolve.')
  }
  const zip = new ZipReader(new BlobReader(file), { useWebWorkers: false }), files = new Map<string, string>()
  let size = 0
  try {
    for (const e of await zip.getEntries()) {
      if (e.directory || !/\.xml$/i.test(e.filename) || /(^|\/)Gallery\.xml$/i.test(e.filename)) continue
      // A small file can unpack into a huge one, so it is counted while it comes.
      const parts: BlobPart[] = []
      await e.getData(new WritableStream<Uint8Array>({
        write(part) {
          if ((size += part.length) > MOST) throw Error('This project file is too large to read here.')
          parts.push(part as BlobPart)
        },
      }))
      files.set(e.filename, await new Blob(parts).text())
    }
  } finally {
    await zip.close()
  }
  return resolveProject(files, name)
}
