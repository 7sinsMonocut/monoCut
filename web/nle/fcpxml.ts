// Timelines of Final Cut Pro (.fcpxml). Items lie in a row, one after the other, and everything else hangs
// on them: above, below or as a row of its own. Each item has its own clock, and what hangs on it uses that.
import { joined, played, rate, type Turn } from './davinci'
import { plainName } from './applefx'
import { finish, item, nameOf, pathOf, PICTURES, wayOf, type Known } from './exchange'
import { at, clocked, Curve, curve, join, map, stand, type Effect, type Foreign, type Knot, type Line, type Mask, type Media, type Num, type Pair, type Param, type Piece, type Timeline, type What, type Words } from './model'
import { kid, kids, type El } from './xml'

/** "1001/30000s" in seconds. */
function time(s: string | undefined): number | undefined {
  const m = /^\s*(-?[\d.]+)(?:\/(\d+))?s?\s*$/.exec(s ?? ''), v = m ? Number(m[1]) / (m[2] ? Number(m[2]) : 1) : NaN
  return Number.isFinite(v) ? v : undefined
}
const both = (s: string | undefined, x = 0, y = 0): [number, number] => {
  const v = (s ?? '').trim().split(/\s+/).map(Number)
  return [Number.isFinite(v[0]) && s?.trim() ? v[0] : x, Number.isFinite(v[1]) ? v[1] : s?.trim() && Number.isFinite(v[0]) && x === y && x ? v[0] : y]
}
const tint = (s: string | undefined) => {
  const v = (s ?? '').trim().split(/\s+/).map(Number)
  return v.length >= 3 && v.length <= 4 && v.every((n) => Number.isFinite(n) && n >= -0.01 && n <= 1.01) ? '#' + v.slice(0, 3).map((n) => Math.round(Math.max(0, Math.min(1, n)) * 255).toString(16).padStart(2, '0')).join('') : undefined
}
const MODES: Record<number, string> = {
  0: 'normal', 2: 'subtract', 3: 'darken', 4: 'multiply', 5: 'color-burn', 6: 'linear-burn', 8: 'add', 9: 'lighten', 10: 'screen', 11: 'color-dodge', 12: 'add', 14: 'overlay', 15: 'soft-light', 16: 'hard-light',
  17: 'vivid-light', 18: 'linear-light', 19: 'pin-light', 20: 'hard-mix', 22: 'difference', 23: 'exclusion', 31: 'add',
}
/** Elements that are items of a timeline. */
const STORY = new Set(['clip', 'asset-clip', 'video', 'audio', 'title', 'ref-clip', 'mc-clip', 'sync-clip', 'gap', 'spine', 'audition', 'live-drawing'])
const flag = (el: El | undefined, name: string, def = true) => (el?.a[name] === undefined ? def : el.a[name] !== '0')
const words = (el: El | undefined): string => (el ? el.text + el.kids.map(words).join('') : '')

/** Keys of a value or of one half of a pair. Times are on the clock of the item. */
function keysOf(param: El | undefined, when: (s: number) => number, part = 0, read = (s: string) => Number(s.trim().split(/\s+/)[part])): Num | undefined {
  const list = kids(kid(param, 'keyframeAnimation'), 'keyframe').map((k) => ({ t: when(time(k.a.time) ?? NaN), v: read(k.a.value ?? ''), how: k.a.interp ?? '', soft: k.a.curve !== 'linear' })).filter((k) => Number.isFinite(k.t) && Number.isFinite(k.v))
  if (!list.length) return
  return curve(list.map((k, i): Knot => {
    const next = list[i + 1], last = list[i - 1], b = next ? next.t - k.t : 0, a = last ? k.t - last.t : 0
    const flat = k.how === 'ease' || k.how === 'easeIn' || k.how === 'easeOut'
    // Between two others a smooth key goes on in one bend, without swinging past them.
    const slope = !last || !next || !k.soft || k.how || (next.v - k.v) * (k.v - last.v) <= 0 ? (next && last && k.soft && !k.how ? 0 : undefined) : (next.v - last.v) / (next.t - last.t)
    return {
      t: k.t, v: k.v,
      ...(next && (flat ? k.how !== 'easeIn' && { out: [b / 3, 0] as [number, number] } : slope !== undefined && { out: [b / 3, (slope * b) / 3] as [number, number] })),
      ...(last && (flat ? k.how !== 'easeOut' && { in: [a / 3, 0] as [number, number] } : slope !== undefined && { in: [a / 3, (slope * a) / 3] as [number, number] })),
    }
  }))
}
/** Every setting of an effect, also those in groups, by their words. */
function settings(el: El, when: (s: number) => number): Record<string, Param> {
  const out: Record<string, Param> = {}
  const go = (e: El, deep: number) => {
    for (const p of kids(e, 'param')) {
      const name = plainName(p.a.name ?? ''), value = p.a.value ?? '', key = out[name] === undefined ? name : name + '2', parts = value.trim().split(/\s+/)
      const moving = keysOf(p, when)
      if (moving !== undefined) {
        const first = kids(kid(p, 'keyframeAnimation'), 'keyframe')[0]?.a.value ?? ''
        out[key] = first.trim().split(/\s+/).length === 2 ? { x: moving, y: keysOf(p, when, 1) ?? 0 } : moving
      } else if (tint(value)) out[key] = tint(value)!
      else if (parts.length === 2 && parts.every((v) => v && Number.isFinite(Number(v)))) out[key] = { x: Number(parts[0]), y: Number(parts[1]) }
      else if (/^-?[\d.]+(\s*\(.*\))?(\s+\d+\s*\(.*\))?$/.test(value.trim())) out[key] = parseFloat(value)
      else if (value) out[key] = value
      if (deep < 20) go(p, deep + 1)
    }
  }
  go(el, 0)
  return out
}
const isNum = (v: Param | undefined): v is Num => typeof v === 'number' || v instanceof Curve
const num = (v: Param | undefined, def: number): Num => (isNum(v) ? v : def)
const isPlace = (v: Param | undefined): v is Pair => typeof v === 'object' && 'x' in v

export function readFcpxml(top: El, name: string, known?: Known): Foreign {
  const byId = new Map<string, El>(), media = new Map<string, Media>(), lines = new Map<string, Timeline>(), notes: string[] = [], tops: string[] = []
  const resources = kid(top, 'resources')
  for (const r of resources?.kids ?? []) if (r.a.id) byId.set(r.a.id, r)
  const format = (id: string | undefined) => {
    const f = byId.get(id ?? ''), said = /(\d{3,5})x(\d{3,5})|(\d{3,4})[pi]/.exec(f?.a.name ?? ''), h = Number(f?.a.height) || Number(said?.[2] ?? said?.[3]) || 0, w = Number(f?.a.width) || Number(said?.[1]) || Math.round((h * 16) / 9), long = time(f?.a.frameDuration), px = (f?.a.paspH && f.a.paspV ? Number(f.a.paspH) / Number(f.a.paspV) : 1) || 1
    return { w, h, fps: long ? rate(1 / long) : undefined, wide: px }
  }
  function mediaOf(asset: El): Media | undefined {
    const path = pathOf(asset.a.src || kid(asset, 'media-rep')?.a.src || ''), called = nameOf(path) || asset.a.name || ''
    if (!called) return
    const id = path || asset.a.id
    let m = media.get(id)
    if (!m) {
      const f = format(asset.a.format), length = time(asset.a.duration) ?? 0, picture = asset.a.hasVideo === '1', still = PICTURES.test(called) || (picture && !length && asset.a.hasAudio !== '1')
      m = { id, name: called, path, still, picture, sound: asset.a.hasAudio === '1', ...(f.w && f.h && !/Undefined/i.test(byId.get(asset.a.format)?.a.name ?? '') && { width: f.w, height: f.h }), ...(length > 0 && !still && { length: length * 1000 }), ...(f.wide !== 1 && { wide: f.wide }) }
      media.set(id, m)
    }
    return m
  }

  /** A timeline that is still being filled. */
  interface Open { line: Timeline; W: number; H: number; frame: number; layers: { piece: Piece; z: number[] }[]; sounds: { piece: Piece; z: number[] }[] }
  const open = (id: string, title: string, size: { w: number; h: number; fps?: number }): Open => {
    const W = size.w || 1920, H = size.h || 1080, fps = size.fps ?? 30, line: Timeline = { id, name: title || 'Timeline', width: W, height: H, fps, length: 0, pieces: [], sounds: [], marks: [], captions: [] }
    lines.set(id, line)
    return { line, W, H, frame: 1000 / fps, layers: [], sounds: [] }
  }
  /** Lanes become tracks, counted from the lowest. */
  const close = (o: Open): Timeline => {
    const less = (a: number[], b: number[]) => {
      for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) - (b[i] ?? 0)
      return 0
    }
    const ranked = (list: Open['layers']) => {
      const rows = list.map((x) => x.z).sort(less).filter((z, i, all) => !i || less(z, all[i - 1]) !== 0)
      return list.map(({ piece, z }) => ({ ...piece, track: rows.findIndex((r) => less(r, z) === 0) }))
    }
    o.line.pieces = ranked(o.layers)
    o.line.sounds = ranked(o.sounds)
    o.line.marks.sort((a, b) => a.at - b.at)
    return o.line
  }
  const reading = new Set<string>()
  function sequence(seq: El, id: string, title: string): Timeline {
    const have = lines.get(id)
    if (have || reading.has(id)) return have!
    reading.add(id)
    const o = open(id, title, format(seq.a.format)), spine = kid(seq, 'spine')
    if (spine) row(spine, o, 0, [0], 0)
    o.line.length = (time(seq.a.duration) ?? 0) * 1000
    return close(o)
  }

  /** Items one after the other. `start` is where the row begins, in seconds. */
  function row(spine: El, o: Open, start: number, z: number[], deep: number) {
    const items = spine.kids.filter((k) => STORY.has(k.tag) || k.tag === 'transition'), solid = items.filter((k) => k.tag !== 'transition'), zero = time(solid[0]?.a.offset) ?? 0
    let now = 0
    const own: Piece[] = [], heard: Piece[] = []
    for (const k of solid) {
      const offset = time(k.a.offset), at = offset === undefined ? now : offset - zero, before = [o.layers.length, o.sounds.length]
      put(k, o, start + at, z, deep + 1)
      own.push(...o.layers.slice(before[0]).filter((x) => x.z === z).map((x) => x.piece))
      heard.push(...o.sounds.slice(before[1]).filter((x) => x.z === z).map((x) => x.piece))
      now = at + (time(k.a.duration) ?? 0)
    }
    const joins = items.filter((k) => k.tag === 'transition').map((t) => {
      const from = (start + (time(t.a.offset) ?? 0) - zero) * 1000, effect = byId.get(kid(t, 'filter-video')?.a.ref ?? ''), called = effect?.a.name || t.a.name || 'Transition', color = kid(t, 'filter-video') && Object.values(settings(kid(t, 'filter-video')!, (s) => s)).find((v): v is string => typeof v === 'string' && v[0] === '#')
      return { start: from, end: from + (time(t.a.duration) ?? 0) * 1000, name: /^fade to color$/i.test(called) ? (color === '#ffffff' ? 'Dip To White' : 'Dip To Black') : called, ...wayOf(called) }
    })
    joined(own, joins, o.frame)
    joined(heard, joins, o.frame)
  }

  /** One item with everything that hangs on it. */
  function put(el: El, o: Open, start: number, z: number[], deep: number) {
    if (deep > 60) return
    if (el.tag === 'audition') {
      const first = el.kids.find((k) => STORY.has(k.tag))
      if (first) put({ ...first, a: { ...first.a, offset: el.a.offset ?? '0s' } }, o, start, z, deep + 1)
      return
    }
    if (el.tag === 'spine') return row(el, o, start, z, deep)
    const asset = byId.get(el.a.ref ?? ''), zero = time(el.a.start) ?? (el.tag === 'asset-clip' ? time(asset?.a.start) : el.tag === 'ref-clip' ? time(kid(asset, 'sequence')?.a.tcStart) : undefined) ?? 0
    const length = time(el.a.duration) ?? (el.tag === 'asset-clip' ? time(asset?.a.duration) : time(kid(asset, 'sequence')?.a.duration)) ?? 0
    const clip = { start, zero, length }
    if (el.tag !== 'gap' && length > 0) placeItem(el, o, clip, z, deep)
    for (const k of el.kids) {
      const lane = Number(k.a.lane)
      if (STORY.has(k.tag) && lane) put(k, o, start + (time(k.a.offset) ?? 0) - zero, [...z, lane], deep + 1)
      else if (k.tag === 'caption') {
        const from = (start + (time(k.a.offset) ?? 0) - zero) * 1000, said = kids(k, 'text').map(words).join('\n').trim()
        if (said && flag(k, 'enabled')) o.line.captions.push({ from, to: from + (time(k.a.duration) ?? 0) * 1000, words: { text: said, font: 'Open Sans', size: o.H * 0.05, color: '#ffffff', align: 'center' } })
      } else if (k.tag === 'marker' || k.tag === 'chapter-marker') {
        const when = start + (time(k.a.start) ?? 0) - zero
        if (when >= start - 1e-6 && when < start + length + 1e-6) o.line.marks.push({ at: when * 1000, label: (k.a.value ?? '').slice(0, 80) })
      }
      // Sound that hangs on what a gap holds.
      else if (el.tag === 'gap' && STORY.has(k.tag)) put(k, o, start + (time(k.a.offset) ?? 0) - zero, z, deep + 1)
    }
  }

  let inner = 0
  function placeItem(el: El, o: Open, clip: { start: number; zero: number; length: number }, z: number[], deep: number) {
    const { W, H } = o, start = clip.start * 1000, end = start + clip.length * 1000
    // Movements are kept on the time since the start of the item.
    const when = (s: number) => (s - clip.zero) * 1000
    const make = (what: What, from: number, sound: boolean, own?: Partial<Piece>): Piece => item({ name: el.a.name || byId.get(el.a.ref ?? '')?.a.name || (what.kind === 'media' && media.get(what.id)?.name) || 'Item', what, track: 0, start, end, from: from * 1000, hidden: !flag(el, 'enabled'), loud: sound, notes: [], ...own }, W, H)
    const pictures: { p: Piece; size: { w: number; h: number; wide?: number } }[] = [], sounds: Piece[] = [], asked = el.a.srcEnable
    const source = (ref: El, from: number, picture: boolean, sound: boolean) => {
      const m = mediaOf(ref)
      if (!m) return
      const seen = known?.get(m.id), at = m.still ? 0 : from - (time(ref.a.start) ?? 0)
      if (picture) pictures.push({ p: make({ kind: 'media', id: m.id }, at, false), size: { w: m.width ?? seen?.width ?? W, h: m.height ?? seen?.height ?? H, wide: m.wide } })
      if (sound) sounds.push(make({ kind: 'media', id: m.id }, at, true))
    }
    const nested = (line: Timeline, from: number, picture = true, sound = true) => {
      if (picture && line.pieces.length) pictures.push({ p: make({ kind: 'line', id: line.id }, from, false), size: { w: line.width, h: line.height } })
      if (sound && line.sounds.length) sounds.push(make({ kind: 'line', id: line.id }, from, true))
    }
    const ref = byId.get(el.a.ref ?? '')
    if (el.tag === 'asset-clip' && ref) source(ref, clip.zero, ref.a.hasVideo === '1' && asked !== 'audio', ref.a.hasAudio === '1' && asked !== 'video')
    else if (el.tag === 'ref-clip' && ref) {
      const seq = kid(ref, 'sequence')
      if (seq) nested(sequence(seq, 'media-' + ref.a.id, ref.a.name || el.a.name), clip.zero - (time(seq.a.tcStart) ?? 0), asked !== 'audio', asked !== 'video')
    } else if (el.tag === 'mc-clip' && ref) {
      const cam = kid(ref, 'multicam')
      for (const s of kids(el, 'mc-source')) {
        const angle = kids(cam, 'mc-angle').find((a) => a.a.angleID === s.a.angleID), id = `media-${ref.a.id}-${s.a.angleID}`, how = s.a.srcEnable ?? 'all'
        if (!angle || how === 'none') continue
        if (!lines.has(id)) {
          const inside = open(id, `${ref.a.name || 'Multicam'}: ${angle.a.name || s.a.angleID}`, format(cam?.a.format))
          row(angle, inside, time(angle.kids.find((k) => STORY.has(k.tag))?.a.offset) ?? 0, [0], deep + 1)
          close(inside)
        }
        nested(lines.get(id)!, clip.zero - (time(cam?.a.tcStart) ?? 0), how !== 'audio', how !== 'video')
      }
    } else if (el.tag === 'title') pictures.push(titled(el, ref, make, W, H))
    else if ((el.tag === 'video' || el.tag === 'audio') && ref) {
      if (ref.tag === 'effect') pictures.push({ p: make(generator(el, ref, W, H), 0, false), size: { w: W, h: H } })
      else source(ref, clip.zero, el.tag === 'video', el.tag === 'audio')
    } else if (el.tag === 'clip' || el.tag === 'sync-clip') {
      // What it holds lies on its own clock. Mostly that is one picture with its sound.
      const held = el.kids.filter((k) => STORY.has(k.tag) && !Number(k.a.lane)), one = held.length === 1 && held[0].tag === 'video' && byId.get(held[0].a.ref ?? '')?.tag === 'asset' && held[0].kids.every((k) => k.tag === 'audio' || !STORY.has(k.tag)) ? held[0] : undefined
      if (el.tag === 'clip' && one) {
        const at = (k: El, base = 0) => clip.zero - base - (time(k.a.offset) ?? 0) + (time(k.a.start) ?? 0), base = time(one.a.start) ?? 0
        source(byId.get(one.a.ref)!, at(one), true, false)
        const sound = one.kids.find((k) => k.tag === 'audio' && byId.get(k.a.ref ?? '')?.tag === 'asset')
        if (sound) source(byId.get(sound.a.ref)!, at(one) - (time(sound.a.offset) ?? base) + (time(sound.a.start) ?? 0), false, true)
      } else if (held.length) {
        const inside = open('inside-' + ++inner + '#', el.a.name || 'Clip', { w: format(el.a.format).w || W, h: format(el.a.format).h || H, fps: 1000 / o.frame }), first = Math.min(...held.map((k) => time(k.a.offset) ?? 0))
        for (const k of held) put(k, inside, (time(k.a.offset) ?? 0) - first, [0], deep + 1)
        nested(close(inside), clip.zero - first)
      }
    }
    if (el.tag === 'sync-clip' || el.tag === 'clip') for (const s of kids(el, 'sync-source')) if (s.kids.some((k) => k.tag === 'audio-role-source' && !flag(k, 'active'))) notes.push(`“${el.a.name}” had parts of its sound switched off. Here all of it is heard.`)
    const film = [...pictures.map((x) => x.p), ...sounds].filter((p) => (p.what.kind === 'media' && !media.get(p.what.id)?.still) || p.what.kind === 'line')
    const points = kids(kid(el, 'timeMap'), 'timept').map((t) => ({ x: time(t.a.time) ?? NaN, y: time(t.a.value) ?? NaN, soft: /smooth/.test(t.a.interp ?? ''), into: time(t.a.inTime) ?? 0, out: time(t.a.outTime) ?? 0 })).filter((t) => Number.isFinite(t.x) && Number.isFinite(t.y)).sort((a, b) => a.x - b.x)
    if (points.length > 1) {
      const turns = points.map((t, i): Turn => {
        const a = points[i - 1], b = points[i + 1], before = a ? (t.y - a.y) / (t.x - a.x || 1) : 0, after = b ? (b.y - t.y) / (b.x - t.x || 1) : 0
        return { x: t.x, y: t.y, ...(t.soft && a && b && (t.into || t.out) && { ease: [-t.into, -t.into * before, t.out, t.out * after] as Turn['ease'] }) }
      })
      for (const p of film) {
        // The map gives the clock of the source, which begins at its timecode.
        const late = clip.zero - p.from / 1000
        played(p, turns.map((q) => ({ ...q, y: q.y - late })), clip.zero)
      }
    }
    const lost: Effect[] = []
    for (const { p, size } of pictures) {
      if (el.tag !== 'title') shown(p, el, size, W, H, when, clip.length)
      else moved(p, el, W, H, when)
      p.effects.push(...filters(el, when, p, size), ...lost)
    }
    for (const p of sounds) {
      const v = kid(el, 'adjust-volume'), param = kids(v, 'param').find((x) => x.a.name === 'amount'), level = (s: string) => parseFloat(s.replace('−', '-')), keys = keysOf(param, when, 0, (s) => (/inf/i.test(s) ? -96 : level(s)))
      const db: Num = keys ?? (v?.a.amount ? level(v.a.amount) || 0 : 0), into = (time(kid(param, 'fadeIn')?.a.duration) ?? 0) * 1000, out = (time(kid(param, 'fadeOut')?.a.duration) ?? 0) * 1000, long = p.end - p.start
      const fade: Num = into || out ? curve([...(into ? [{ t: 0, v: 0 }] : []), { t: Math.min(into, long), v: 1 }, { t: Math.max(into, long - out), v: 1 }, ...(out ? [{ t: long, v: 0 }] : [])]) : 1
      p.gain = join([db, fade], (d, k) => (d <= -95 ? 0 : 10 ** (d / 20)) * k)
      p.pan = Math.max(-1, Math.min(1, (Number(kid(el, 'adjust-panner')?.a.amount) || 0) / 100))
      for (const f of kids(el, 'filter-audio')) if (flag(f, 'enabled')) p.effects.push({ match: 'Apple sound', name: byId.get(f.a.ref)?.a.name || f.a.name || 'Sound effect', on: true, p: {} })
      for (const tag of ['adjust-EQ', 'adjust-matchEQ', 'adjust-noiseReduction', 'adjust-humReduction', 'adjust-loudness', 'adjust-voiceIsolation']) if (kid(el, tag) && flag(kid(el, tag), 'enabled')) p.effects.push({ match: 'Apple sound', name: tag.slice(7).replace(/([A-Z])/g, ' $1').trim(), on: true, p: {} })
    }
    // Rows compare the very same list to find their own items.
    for (const { p } of pictures) o.layers.push({ piece: p, z })
    for (const p of sounds) o.sounds.push({ piece: p, z })
  }

  /** Place, size, cut edges and the way it is mixed. */
  function shown(p: Piece, el: El, size: { w: number; h: number; wide?: number }, W: number, H: number, when: (s: number) => number, seconds: number) {
    const fit = kid(el, 'adjust-conform')?.a.type ?? 'fit', t = kid(el, 'adjust-transform'), on = flag(t, 'enabled'), param = (name: string) => (on ? kids(t, 'param').find((x) => x.a.name === name) : undefined)
    const { w, h } = size, wide = size.wide ?? 1, base = fit === 'none' ? 1 : (fit === 'fill' ? Math.max : Math.min)(W / (w * wide), H / h)
    if (fit !== 'none') p.fit = fit === 'fill' ? 'cover' : 'contain'
    const a = p.place, pair = (name: string, x: number, y: number): Pair => {
      const still = both(on ? t?.a[name] : undefined, x, y)
      return { x: keysOf(param(name), when) ?? still[0], y: keysOf(param(name), when, 1) ?? still[1] }
    }
    const spot = pair('position', 0, 0), big = pair('scale', 1, 1), about = pair('anchor', 0, 0)
    // Steps count in percent of a height: that of the frame for the place, that of the picture for the anchor. Up is more.
    Object.assign(a, stand(w, h), { x: map(spot.x, (v) => W / 2 + (v / 100) * H), y: map(spot.y, (v) => H / 2 - (v / 100) * H), ax: map(about.x, (v) => w / 2 + ((v / 100) * h) / wide), ay: map(about.y, (v) => h / 2 - (v / 100) * h), sx: map(big.x, (v) => v * 100), turn: map(keysOf(param('rotation'), when) ?? (on ? Number(t?.a.rotation) || 0 : 0), (v) => 0 - v) })
    a.sy = typeof big.x === 'number' && big.x === big.y ? a.sx : map(big.y, (v) => v * 100)
    const crop = kid(el, 'adjust-crop')
    if (crop && flag(crop, 'enabled')) {
      const mode = crop.a.mode ?? 'trim', edges = (r: El | undefined) => ['left', 'top', 'right', 'bottom'].map((n): Num => keysOf(kids(r, 'param').find((x) => x.a.name === n), when) ?? (Number(r?.a[n]) || 0)), across = (v: Num) => map(v, (n) => (n * h) / (w * wide))
      if (mode === 'trim') {
        const [l, t2, r, b] = edges(kid(crop, 'trim-rect'))
        if ([l, t2, r, b].some((v) => v !== 0)) a.crop = { l: across(l), t: t2, r: across(r), b }
      } else {
        // The part that is left fills the frame. In a slow pan it goes from one part to another.
        const rects = (mode === 'pan' ? kids(crop, 'pan-rect') : kids(crop, 'crop-rect')).slice(0, 2).map(edges), long = seconds * 1000
        const edge = (i: number): Num => (rects.length > 1 ? curve([{ t: 0, v: at(rects[0][i]), out: [long / 3, 0] }, { t: long, v: at(rects[1][i]), in: [long / 3, 0] }]) : (rects[0]?.[i] ?? 0))
        const [l, t2, r, b] = [across(edge(0)), edge(1), across(edge(2)), edge(3)]
        if ([l, t2, r, b].some((v) => v !== 0)) {
          const more = join([l, t2, r, b], (l, t, r, b) => Math.min(W / (w * wide * Math.max(0.01, 1 - (l + r) / 100)), H / (h * Math.max(0.01, 1 - (t + b) / 100))) / base)
          a.sx = join([a.sx, more], (v, k) => v * k)
          a.sy = join([a.sy, more], (v, k) => v * k)
          a.ax = join([a.ax, l, r], (v, l, r) => v + ((l - r) / 200) * w)
          a.ay = join([a.ay, t2, b], (v, t, b) => v + ((t - b) / 200) * h)
          if (mode === 'crop') a.crop = { l, t: t2, r, b }
        }
      }
    }
    mixed(p, el, when)
    const corner = kid(el, 'adjust-corners')
    if (corner && flag(corner, 'enabled')) {
      const c = (name: string, x: number, y: number) => { const [dx, dy] = both(corner.a[name]); return [x + (dx * h) / (w * wide), y - dy] }, [a1, b1, c1, d1] = [c('topLeft', 0, 0), c('topRight', 100, 0), c('botLeft', 0, 100), c('botRight', 100, 100)]
      p.effects.push({ match: 'Apple distort', name: 'Distort', on: true, p: { ax: a1[0], ay: a1[1], bx: b1[0], by: b1[1], cx: c1[0], cy: c1[1], dx: d1[0], dy: d1[1] } })
    }
    if (kid(el, 'adjust-stabilization')) p.effects.push({ match: 'Apple stabilization', name: 'Stabilization', on: true, p: {} })
    if (kid(el, 'adjust-rollingShutter') && kid(el, 'adjust-rollingShutter')!.a.amount !== 'none') p.effects.push({ match: 'Apple rollingshutter', name: 'Rolling shutter', on: true, p: {} })
  }
  function mixed(p: Piece, el: El, when: (s: number) => number) {
    const b = kid(el, 'adjust-blend'), amount = kids(b, 'param').find((x) => x.a.name === 'amount'), mode = parseInt(b?.a.mode ?? '0')
    if (!b || !flag(b, 'enabled')) return
    p.place.alpha = map(keysOf(amount, when) ?? (b.a.amount === undefined ? 1 : Number(b.a.amount)), (v) => Math.max(0, Math.min(1, v)) * 100)
    if (MODES[mode]) p.blend = MODES[mode]
    else if (mode) p.notes!.push(`Its blend mode ${b.a.mode} is shown as normal.`)
  }
  /** A title that was moved, turned or made larger as a whole. */
  function moved(p: Piece, el: El, W: number, H: number, when: (s: number) => number) {
    const whole = item({ name: '', what: { kind: 'null' }, track: 0, start: p.start, end: p.end }, W, H), a = p.place, b = whole.place
    shown(whole, el, { w: W, h: H }, W, H, when, (p.end - p.start) / 1000)
    const x = join([a.x, b.ax], (v, c) => v - c), y = join([a.y, b.ay], (v, c) => v - c), rad = (deg: number) => (deg * Math.PI) / 180
    a.x = join([b.x, x, y, b.sx, b.sy, b.turn], (o, x, y, sx, sy, r) => o + (x * sx * Math.cos(rad(r)) - y * sy * Math.sin(rad(r))) / 100)
    a.y = join([b.y, x, y, b.sx, b.sy, b.turn], (o, x, y, sx, sy, r) => o + (x * sx * Math.sin(rad(r)) + y * sy * Math.cos(rad(r))) / 100)
    a.sx = join([a.sx, b.sx], (v, k) => (v * k) / 100)
    a.sy = b.sx === b.sy ? a.sx : join([a.sy, b.sy], (v, k) => (v * k) / 100)
    a.turn = join([a.turn, b.turn], (v, k) => v + k)
    a.alpha = b.alpha
    p.blend = whole.blend
    p.notes!.push(...whole.notes!)
  }

  function filters(el: El, when: (s: number) => number, p: Piece, size: { w: number; h: number }): Effect[] {
    const out: Effect[] = [], one = (f: El, masked = false) => {
      const e = byId.get(f.a.ref ?? ''), name = e?.a.name || f.a.name || 'Effect', on = flag(f, 'enabled'), p2 = settings(f, when)
      if (e?.a.uid === 'FFSuperEllipseMask' && on && !masked) return void p.masks.push(ellipse(p2, size))
      out.push({ match: 'Apple ' + plainName(name), name, on, p: p2 })
      if (masked && on) p.notes!.push(`“${name}” only acted inside of a mask. Here it acts on everything.`)
    }
    for (const f of el.kids) {
      if (f.tag === 'filter-video') one(f)
      else if (f.tag === 'filter-video-mask' && flag(f, 'enabled')) kids(f, 'filter-video').forEach((x) => one(x, true))
    }
    return out
  }
  /** The “Shape Mask”: something between a box and an ellipse. */
  function ellipse(s: Record<string, Param>, size: { w: number; h: number }): Mask {
    const box = isPlace(s.inputsize) ? s.inputsize : { x: size.w, y: size.h }, k = [size.w / (at(box.x) || size.w), size.h / (at(box.y) || size.h)], r = isPlace(s.radius) ? s.radius : { x: size.w / 6, y: size.h / 6 }, spot = isPlace(s.position) ? s.position : { x: 0, y: 0 }, big = isPlace(s.scale) ? s.scale : { x: num(s.scale, 1), y: num(s.scale, 1) }
    const rx = Math.abs(at(r.x) * at(big.x)) * k[0], ry = Math.abs(at(r.y) * at(big.y)) * k[1], round = Math.max(0, Math.min(1, at(num(s.curvature, 1)))), cx = size.w / 2, cy = size.h / 2, a = rx * round, b = ry * round, c = 0.5523
    const line: Line = { closed: true, points: ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).flatMap(([x, y], i) => {
      const flat = { x: cx + x * (rx - a), y: cy + y * ry }, tall = { x: cx + x * rx, y: cy + y * (ry - b) }, h1: [number, number] = [x * a * c, 0], v1: [number, number] = [0, y * b * c]
      const zero: [number, number] = [0, 0]
      return i % 2 ? [{ ...flat, in: zero, out: h1 }, { ...tall, in: v1, out: zero }] : [{ ...tall, in: zero, out: v1 }, { ...flat, in: h1, out: zero }]
    }) }
    return { name: 'Shape Mask', line, feather: map(num(s.feather, 0), (v) => Math.abs(v) * k[0] * 0.5), opacity: 100, grow: 0, invert: at(num(s.invertmask ?? s.invert, 0)) > 0, mode: 'add', x: map(spot.x, (v) => v * k[0]), y: map(spot.y, (v) => -v * k[1]), turn: map(num(s.rotation, 0), (v) => -v) }
  }

  function generator(el: El, ref: El, W: number, H: number): What {
    const s = settings(el, (x) => x), name = ref.a.name || el.a.name || 'Generator', uid = ref.a.uid ?? '', color = [s.fillcolor, s.color, ...Object.values(s)].find((v): v is string => typeof v === 'string' && v[0] === '#')
    if (/^shapes?$/i.test(name)) {
      const kind = at(num(s.shape, 4)), side = H * 0.5, fill = color ?? '#ffffff', w = kind === 4 ? side * 1.0 : side
      return { kind: 'shape', parts: [{ shape: kind === 1 || kind === 0 ? { kind: 'ellipse', w: side, h: side } : kind === 3 ? { kind: 'star', points: 5, outer: side / 2, inner: side / 4 } : { kind: 'rect', w, h: side }, paint: { color: fill }, x: W / 2, y: H / 2 }] }
    }
    if (color) return { kind: 'solid', color, w: W, h: H }
    if (/white/i.test(name)) return { kind: 'solid', color: '#ffffff', w: W, h: H }
    if (/solid|custom/i.test(name + uid) && !/vivid/i.test(name)) return { kind: 'solid', color: '#000000', w: W, h: H }
    return { kind: 'unknown', why: `“${name}”, something that Final Cut Pro makes itself` }
  }

  function titled(el: El, ref: El | undefined, make: (what: What, from: number, sound: boolean, own?: Partial<Piece>) => Piece, W: number, H: number) {
    const styles = new Map(kids(el, 'text-style-def').map((d) => [d.a.id, kid(d, 'text-style')])), runs = kids(el, 'text').flatMap((t, i) => [...(i ? [{ text: '\n', a: undefined }] : []), ...(t.kids.length ? t.kids.map((k) => ({ text: words(k), a: { ...styles.get(k.a.ref ?? '')?.a, ...k.a } })) : [{ text: t.text, a: undefined }])])
    const text = runs.map((r) => r.text).join('').replace(/\r\n?|\u2028/g, '\n').replace(/\n+$/, ''), a: Record<string, string> = runs.find((r) => r.a)?.a ?? {}, param = (name: string, last = false) => { const own = kids(el, 'param').filter((p) => p.a.name === name); return (last ? own[own.length - 1] : own[0])?.a.value }
    // A template counts in pixels of its own frame, and that is known from the box around its text.
    const edge = (name: string) => { const v = parseFloat(param(name) ?? ''); return Number.isFinite(v) ? v : undefined }, box = [edge('Left Margin'), edge('Top Margin'), edge('Right Margin'), edge('Bottom Margin')], framed = box.every((v) => v !== undefined) && /paragraph/i.test(param('Layout Method') ?? 'paragraph') ? (box as number[]) : undefined
    const tall = framed ? 2 * framed[1] * (Math.abs(framed[2] / framed[1] / (W / H) - 1) < 0.008 ? 1 : 1080 / 960) : 1080, k = H / tall, size = (Number(a.fontSize) || (framed ? 134 : 63)) * k, face = [a.font, a.fontFace].join(' '), away = both(a.shadowOffset)
    const outline = Math.abs(Number(a.strokeWidth) || 0), clear = Number((a.strokeColor ?? '').trim().split(/\s+/)[3] ?? 1), lines = text.split('\n').length, spread = Number(a.lineSpacing) || 0
    const w: Words = {
      text, font: a.font || 'Helvetica', size, color: tint(a.fontColor) ?? '#ffffff', align: a.alignment === 'left' || a.alignment === 'right' ? a.alignment : a.alignment === 'center' ? 'center' : /left/i.test([...kids(el, 'param')].filter((p) => p.a.name === 'Alignment').map((p) => p.a.value ?? '').find((v) => !/\d.*\d/.test(v)) ?? '') ? 'left' : 'center',
      bold: a.bold === '1' || /bold|heavy|black/i.test(face), italic: a.italic === '1' || /italic|oblique/i.test(face),
      ...(outline && clear > 0.01 && { outline: { color: tint(a.strokeColor) ?? '#000000', width: (outline * k) / 2 } }), ...(a.shadowColor && away[0] && { shadow: 70 }), ...(Number(a.kerning) && { tracking: (Number(a.kerning) * k * 1000) / size }), ...(spread && { leading: 100 + (spread * k * 100) / (1.2 * size) }),
    }
    const p = make({ kind: 'text', words: w }, 0, false), z = p.place, step = kids(el, 'param').find((x) => x.a.name === 'Position'), still = both(step?.a.value), zero = time(el.a.start) ?? 0, when = (s: number) => (s - zero) * 1000, dx = keysOf(step, when) ?? still[0], dy = keysOf(step, when, 1) ?? still[1], high = size * 1.2 * ((w.leading ?? 100) / 100)
    if (framed) {
      const how = kids(el, 'param').filter((x) => x.a.name === 'Alignment').map((x) => x.a.value ?? '').find((v) => /\d.*\d/.test(v)) ?? '', across = w.align === 'left' ? framed[0] : w.align === 'right' ? framed[2] : (framed[0] + framed[2]) / 2
      const first = /bottom/i.test(how) ? H / 2 - framed[3] * k - size * 0.25 - (lines - 1) * high : /middle/i.test(how) ? H / 2 - ((framed[1] + framed[3]) / 2) * k + size * 0.35 - ((lines - 1) / 2) * high : H / 2 - framed[1] * k + size * 0.95
      z.x = map(dx, (v) => W / 2 + (across + v) * k)
      z.y = map(dy, (v) => first - v * k)
    } else {
      z.x = map(dx, (v) => W / 2 + v * k)
      z.y = map(dy, (v) => H / 2 - v * k + size * 0.35 - ((lines - 1) / 2) * high)
    }
    z.ax = z.ay = 0
    if (!text.trim()) p.what = { kind: 'unknown', why: `“${el.a.name || ref?.a.name || 'Title'}”, a title without text` }
    else if (ref && !/basic|^text$|custom|^title$/i.test((ref.a.name ?? '') + (ref.a.uid ?? ''))) p.notes!.push(`The movement of the title “${ref.a.name}” is left out. Its text is here.`)
    if (runs.filter((r) => r.a && r.text.trim()).some((r) => r.a!.fontColor !== a.fontColor || r.a!.fontSize !== a.fontSize || r.a!.font !== a.font)) p.notes!.push('All of its text looks like its first letters.')
    return { p, size: { w: W, h: H } }
  }

  const walk = (el: El, deep: number) => {
    for (const k of el.kids) {
      if (k.tag === 'project') {
        const seq = kid(k, 'sequence')
        if (seq) tops.push(sequence(seq, 'project-' + tops.length, k.a.name || 'Project').id)
      } else if (deep < 20 && ['library', 'event', 'import-options'].includes(k.tag)) walk(k, deep + 1)
    }
  }
  walk(top, 0)
  for (const m of kids(resources, 'media')) {
    const seq = kid(m, 'sequence')
    if (seq) sequence(seq, 'media-' + m.a.id, m.a.name || 'Compound clip')
  }
  if (!tops.length) {
    // Only clips, as they lie in an event.
    const loose = (top.kids.flatMap((k) => [k, ...k.kids, ...k.kids.flatMap((x) => x.kids)])).filter((k) => STORY.has(k.tag) && k.tag !== 'spine')
    let n = 0
    for (const el of loose.slice(0, 200)) {
      const o = open('clip-' + n++, el.a.name || 'Clip', format(el.a.format ?? byId.get(el.a.ref ?? '')?.a.format ?? kid(byId.get(el.a.ref ?? ''), 'sequence')?.a.format))
      put(el, o, 0, [0], 0)
      close(o)
    }
  }
  if (!lines.size) throw Error('There is no timeline in this file.')
  return finish('Final Cut Pro', name.replace(/\.(fcpxml|xml)$/i, ''), media, lines, [...new Set(notes)], tops)
}
