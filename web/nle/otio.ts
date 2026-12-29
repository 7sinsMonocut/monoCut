// Timelines in the OpenTimelineIO form (.otio): JSON that many programs write. DaVinci Resolve adds the
// settings of every clip to it, and those are read with the same meaning as in its projects.
import { heard, joined, placed, rate, type Setting } from './davinci'
import { cdl, finish, frameOf, inFile, item, nameOf, pathOf, PICTURES, SOUNDS, wayOf, type Known } from './exchange'
import { at, curve, join, stand, type Effect, type Foreign, type Knot, type Media, type Num, type Param, type Piece, type Timeline, type What } from './model'

type Obj = Record<string, unknown>
const obj = (x: unknown): Obj => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Obj) : {})
const list = (x: unknown): Obj[] => (Array.isArray(x) ? x.map(obj) : [])
const text = (x: unknown) => (typeof x === 'string' ? x : '')
const kind = (o: Obj) => text(o.OTIO_SCHEMA).split('.')[0]
/** Seconds. */
const time = (x: unknown): number | undefined => {
  const o = obj(x), v = Number(o.value), r = Number(o.rate)
  return Number.isFinite(v) && r > 0 ? v / r : undefined
}
const span = (x: unknown) => {
  const from = time(obj(x).start_time), length = time(obj(x).duration)
  return from !== undefined && length !== undefined ? { from, length } : undefined
}
const media = (c: Obj): Obj => obj(obj(c.media_references)[text(c.active_media_reference_key) || 'DEFAULT_MEDIA'] ?? c.media_reference)

/** Where Resolve keeps each setting: in which group, under which name, and which of a pair. */
const PLACES: Record<Setting, [group: string, id: string, part?: 0 | 1] | undefined> = {
  mode: ['Composite', 'composite mode'], opacity: ['Composite', 'opacity'], fadeIn: ['Video Faders', 'videoFaderIn'], fadeOut: ['Video Faders', 'videoFaderOut'],
  pan: ['Transform', 'transformationPan'], tilt: ['Transform', 'transformationTilt'], zoomX: ['Transform', 'transformationZoomX'], zoomY: ['Transform', 'transformationZoomY'], gang: undefined,
  pitch: ['Transform', 'transformationPitch'], yaw: ['Transform', 'transformationYaw'], turn: ['Transform', 'transformationRotationAngle'], anchorX: ['Transform', 'transformationAnchorPoint', 0], anchorY: ['Transform', 'transformationAnchorPoint', 1],
  flipX: ['Transform', 'transformationFlipX'], flipY: ['Transform', 'transformationFlipY'], cropL: ['Cropping', 'cropLeft'], cropR: ['Cropping', 'cropRight'], cropT: ['Cropping', 'cropTop'], cropB: ['Cropping', 'cropBottom'], cropSoft: ['Cropping', 'cropSoftness'],
  scaling: ['Retime and Scaling', 'scale'], between: undefined, volume: ['Fairlight Clip Volume and Fades', 'volume'], soundIn: ['Fairlight Clip Volume and Fades', 'faderIn'], soundOut: ['Fairlight Clip Volume and Fades', 'faderOut'], side: ['Fairlight Clip Pan', 'pan'],
}
const OWN = new Set([...Object.values(PLACES).flatMap((p) => (p ? [p[0]] : [])), 'Dynamic Zoom', 'Fairlight Equaliser Band', 'Source Transform', 'Source Cropping', 'Source Looks', 'Immersive Transform', 'Immersive Output Transform'])

/** One setting with its keys. Those count frames since the start of the item. */
function valueOf(p: Obj, frame: number, part?: 0 | 1): Param | undefined {
  const pick = (v: unknown) => (part === undefined ? v : Array.isArray(v) ? v[part] : undefined), plain = pick(p['Parameter Value'])
  const keys = Object.entries(obj(p['Key Frames'])).map(([f, k]): Knot => {
    const o = obj(k), side = (name: string): [number, number] | undefined => {
      const h = obj(o[name])[name]
      return Array.isArray(h) && h.length > 1 && part === undefined ? [Number(h[0]), Number(h[1])] : undefined
    }
    const out = side('OutBez'), into = side('InBez')
    return { t: Number(f) * frame, v: Number(pick(o.Value)), ...(out && { out: [out[0] * frame, out[1]] }), ...(into && { in: [-into[0] * frame, -into[1]] }) }
  })
  if (keys.length) return curve(keys)
  if (typeof plain === 'boolean') return plain ? 1 : 0
  return typeof plain === 'number' || typeof plain === 'string' ? plain : undefined
}
const isNum = (v: Param | undefined): v is Num => typeof v === 'number' || (typeof v === 'object' && 'times' in v)

export function readOtio(json: string, name: string, known?: Known): Foreign {
  let top: Obj
  try {
    top = obj(JSON.parse(json))
  } catch {
    throw Error('This file is damaged.')
  }
  const sources = new Map<string, Media>(), lines = new Map<string, Timeline>(), notes: string[] = [], tops: string[] = []
  let resolve = json.includes('"Resolve_OTIO"'), n = 0

  const lengthOf = (o: Obj, deep = 0): number => {
    const own = span(o.source_range)
    if (own) return own.length
    if (deep > 60) return 0
    const inner = list(o.children)
    if (kind(o) === 'Track') return inner.reduce((sum, c) => sum + (kind(c) === 'Transition' ? 0 : lengthOf(c, deep + 1)), 0)
    if (kind(o) === 'Stack') return Math.max(0, ...inner.map((c) => lengthOf(c, deep + 1)))
    return span(media(o).available_range)?.length ?? 0
  }
  /** The first rate that a cut is given in. */
  const rateOf = (o: Obj, deep = 0): number | undefined => {
    const r = Number(obj(obj(o.source_range).duration).rate)
    if (r > 0) return r
    if (deep < 60) for (const c of list(o.children)) {
      const found = rateOf(c, deep + 1)
      if (found) return found
    }
  }
  function mediaOf(c: Obj, sound: boolean): Media | undefined {
    const ref = media(c), url = text(ref.target_url) || text(obj(obj(ref.metadata).Resolve_OTIO)['Media Url'])
    let path = pathOf(url), row: Media['row']
    if (kind(ref) === 'ImageSequenceReference') {
      path = pathOf(text(ref.target_url_base)).replace(/[\\/]?$/, '/') + text(ref.name_prefix) + String(Number(ref.start_frame) || 0).padStart(Number(ref.frame_zero_padding) || 0, '0') + text(ref.name_suffix)
      row = { fps: rate(Number(ref.rate) || 24) }
    }
    const called = nameOf(path) || text(ref.name) || text(c.name)
    if (!called) return
    const id = path || called
    let m = sources.get(id)
    if (!m) {
      const box = obj(ref.available_image_bounds), lo = obj(box.min), hi = obj(box.max), w = Number(hi.x) - Number(lo.x), h = Number(hi.y) - Number(lo.y), length = span(ref.available_range)?.length
      const still = !row && PICTURES.test(called)
      // Boxes of pictures may count in shares instead of pixels.
      m = { id, name: called, path, still, picture: false, sound: false, ...(row && { row }), ...(w >= 16 && h >= 16 && { width: Math.round(w), height: Math.round(h) }), ...(length && !still && { length: length * 1000 }) }
      sources.set(id, m)
    }
    if (sound || SOUNDS.test(called)) m.sound = true
    else m.picture = true
    return m
  }
  function made(c: Obj, W: number, H: number): { what: What; name: string } {
    const ref = media(c), parts = list(obj(ref.parameters).Resolve_OTIO), first = parts[0] ?? {}, called = text(first['Effect Name']) || text(ref.generator_kind) || text(ref.name) || text(c.name) || 'Generator'
    const get = (id: RegExp) => list(first.Parameters).find((p) => id.test(text(p['Parameter ID'])))?.['Parameter Value']
    const color = /#[\da-f]{6}/i.exec(text(get(/^color$/i)))?.[0]
    if (/solid|matte|^color$|black/i.test(called)) return { name: called, what: { kind: 'solid', color: color ?? '#000000', w: W, h: H } }
    const words = text(get(/^(rich )?text$|styledtext/i)).replace(/<br\s*\/?>|<\/p>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim()
    if (words) return { name: called, what: { kind: 'text', words: { text: words, font: text(get(/font/i)) || 'Open Sans', size: H * 0.08, color: '#ffffff', align: 'center' } } }
    return { name: called, what: { kind: 'unknown', why: `“${called}”, something that the other program makes itself` } }
  }

  function line(o: Obj, title: string, deep: number): Timeline {
    const id = 't' + ++n, stack = kind(o) === 'Timeline' ? obj(o.tracks) : o, all = kind(stack) === 'Stack' ? list(stack.children).map((c) => (kind(c) === 'Track' ? c : { OTIO_SCHEMA: 'Track.1', kind: 'Video', children: [c] })) : [stack]
    const fps = rate(rateOf(stack) ?? (Number(obj(o.global_start_time).rate) || 24)), frame = 1000 / fps, seen: { id: string; length: number }[] = []
    const sounding = (t: Obj) => /audio/i.test(text(t.kind))
    for (const t of all) if (!sounding(t)) for (const c of list(t.children)) if (kind(c) === 'Clip') {
      const m = kind(media(c)) !== 'GeneratorReference' && mediaOf(c, false)
      if (m) seen.push({ id: m.id, length: lengthOf(c) })
    }
    // The form has no place for the size of the frame.
    const { W, H } = frameOf(seen, sources, known), t: Timeline = { id, name: title || 'Timeline', width: W, height: H, fps, length: lengthOf(stack) * 1000, pieces: [], sounds: [], marks: [], captions: [] }
    lines.set(id, t)
    if (deep > 40) return t
    const silent = !all.some(sounding)
    let v = 0, a = 0
    for (const track of all) {
      const sound = sounding(track), index = sound ? a++ : v++, off = track.enabled === false, own: Piece[] = [], joins: Parameters<typeof joined>[1] = []
      let now = 0
      for (const c of list(track.children)) {
        const type = kind(c)
        if (type === 'Transition') {
          const before = (time(c.in_offset) ?? 0) * 1000, after = (time(c.out_offset) ?? 0) * 1000, meta = obj(obj(c.metadata).Resolve_OTIO), called = text(c.name) || text(meta['Transition Type']) || text(c.transition_type).replace(/_/g, ' ') || 'Transition'
          joins.push({ start: now - before, end: now + after, name: called, ...wayOf(called) })
          continue
        }
        const length = lengthOf(c) * 1000, start = now
        now += length
        if (type === 'Gap' || !(length > 0)) continue
        const range = span(c.source_range), p = item({ name: text(c.name) || 'Item', what: { kind: 'unknown', why: 'an item without a source' }, track: index, start, end: now, hidden: off || c.enabled === false, loud: sound || silent }, W, H)
        let size = { w: W, h: H }
        if (type === 'Clip') {
          const ref = media(c)
          if (kind(ref) === 'GeneratorReference') p.what = made(c, W, H).what
          else {
            const m = mediaOf(c, sound), more = m && known?.get(m.id)
            if (m) {
              p.what = { kind: 'media', id: m.id }
              size = { w: m.width ?? more?.width ?? W, h: m.height ?? more?.height ?? H }
              const usable = span(ref.available_range)
              p.from = m.still ? 0 : inFile(range?.from ?? usable?.from ?? 0, usable?.from, more) * 1000
            }
          }
        } else if (type === 'Stack' || type === 'Track') {
          const inside = line(c, text(c.name), deep + 1)
          p.what = { kind: 'line', id: inside.id }
          p.from = (range?.from ?? 0) * 1000
          size = { w: inside.width, h: inside.height }
        }
        const groups = new Map<string, Obj>(), extra: Effect[] = []
        for (const e of list(c.effects)) {
          const type = kind(e), meta = obj(obj(e.metadata).Resolve_OTIO), called = text(meta['Effect Name']) || text(e.effect_name) || text(e.name)
          if (type === 'LinearTimeWarp' || type === 'FreezeFrame') {
            const speed = type === 'FreezeFrame' ? 0 : Number(e.time_scalar)
            if (Number.isFinite(speed)) (p.speed = Math.abs(speed) < 1e-3 ? 0 : Math.abs(speed)), speed < -1e-3 && (p.back = true)
          } else if (meta.Enabled === false || e.enabled === false) continue
          else if (OWN.has(called)) groups.set(called, meta)
          else if (called && called !== 'Resolve Effect') {
            const params = list(meta.Parameters)
            // Resolve lists these for every clip, also when nothing was changed in them.
            if (resolve && /^(Lens Correction|Fairlight Clip (Pitch|Equaliser))$/.test(called) && !params.length && called !== 'Fairlight Clip Equaliser') continue
            const p2: Record<string, Param> = {}
            for (const q of params) {
              const v = valueOf(q, frame)
              if (v !== undefined) p2[text(q['Parameter ID'])] = v
            }
            extra.push({ match: 'Resolve ' + called, name: called.replace(/^Fairlight Clip /, ''), on: true, p: p2 })
          }
        }
        const get = (setting: Setting): Num | undefined => {
          const where = PLACES[setting]
          if (!where) return
          const params = list(groups.get(where[0])?.Parameters), q = params.find((x) => x['Parameter ID'] === where[1]), v = q && valueOf(q, frame, where[2])
          // Width and height are listed one by one, so one that is not there is at its usual size.
          if (!q && setting === 'zoomY' && params.some((x) => x['Parameter ID'] === 'transformationZoomX')) return 1
          if (!q && setting === 'zoomX' && params.some((x) => x['Parameter ID'] === 'transformationZoomY')) return 1
          return isNum(v) && !(setting === 'scaling' && v === 0) ? v : undefined
        }
        if (sound) (heard(p, get, frame), p.effects.push(...extra))
        else {
          p.effects.push(...extra)
          if (p.what.kind === 'text') Object.assign(p.place, { ax: 0, ay: -p.what.words.size * 0.35 })
          else if (groups.size || resolve) {
            placed(p, get, size, W, H, frame)
            zoomed(p, list(groups.get('Dynamic Zoom')?.Parameters), W, H, frame)
          } else (p.fit = 'contain'), (p.place = { ...stand(size.w, size.h), x: W / 2, y: H / 2 })
          const grade = obj(obj(c.metadata).cdl), sop = obj(grade.asc_sop), color = cdl(['slope', 'offset', 'power'].flatMap((k) => (Array.isArray(sop[k]) ? (sop[k] as unknown[]).map(Number) : [])), Number(grade.asc_sat ?? 1))
          if (color) p.effects.push(color)
        }
        for (const m of list(c.markers)) {
          const at = span(m.marked_range)
          if (at && !sound) t.marks.push({ at: start + (at.from - (range?.from ?? 0)) * 1000, label: (text(m.name) || text(m.comment)).slice(0, 80) })
        }
        own.push(p)
      }
      joined(own, joins, frame)
      ;(sound ? t.sounds : t.pieces).push(...own)
      for (const m of [...list(track.markers)]) mark(t, m)
    }
    for (const m of list(stack.markers)) mark(t, m)
    t.marks = t.marks.filter((m) => m.at >= 0 && m.at <= t.length + 1).sort((x, y) => x.at - y.at)
    return t
  }
  const mark = (t: Timeline, m: Obj) => {
    const at = span(m.marked_range)
    if (at) t.marks.push({ at: at.from * 1000, label: (text(m.name) || text(m.comment)).slice(0, 80) })
  }
  const begin = (o: Obj, deep = 0) => {
    if (kind(o) === 'SerializableCollection' && deep < 20) list(o.children).forEach((c) => begin(c, deep + 1))
    else if (['Timeline', 'Stack', 'Track'].includes(kind(o))) {
      resolve = JSON.stringify(o).includes('"Resolve_OTIO"')
      tops.push(line(o, text(o.name) || name.replace(/\.otio$/i, ''), 0).id)
    }
  }
  begin(top)
  if (!tops.length) throw Error('This is not a timeline in the OpenTimelineIO form.')
  return finish(json.includes('"Resolve_OTIO"') ? 'DaVinci Resolve (OTIO)' : 'OpenTimelineIO', name.replace(/\.otio$/i, ''), sources, lines, notes, tops)
}

/** A slow zoom from one part of the picture to another, which Resolve does with the finished picture of a clip. */
function zoomed(p: Piece, params: Obj[], W: number, H: number, frame: number) {
  const of = (id: string) => params.find((x) => x['Parameter ID'] === id), scale = of('dynamicZoomScale'), middle = of('dynamicZoomCenter')
  if (!scale) return
  const ease = Number(of('dynamicZoomEase')?.['Parameter Value']) || 0, soft = (n: Param | undefined, def: number): Num => {
    if (!isNum(n)) return def
    if (typeof n === 'number' || !ease) return n
    const a = n.times[0], b = n.times[n.times.length - 1], [u, v] = [at(n, a), at(n, b)], d = (b - a) / 3
    return curve([{ t: a, v: u, ...(ease !== 2 && { out: [d, 0] }) }, { t: b, v, ...(ease !== 1 && { in: [d, 0] }) }])
  }
  const s = soft(valueOf(scale, frame), 1), x = middle ? soft(valueOf(middle, frame, 0), 0) : 0, y = middle ? soft(valueOf(middle, frame, 1), 0) : 0, a = p.place
  const by = (v: number) => 1 / Math.max(0.01, v)
  a.x = join([a.x, x, s], (v, m, k) => W / 2 + (v - W / 2 - m * W) * by(k))
  a.y = join([a.y, y, s], (v, m, k) => H / 2 + (v - H / 2 + m * H) * by(k))
  const same = a.sx === a.sy
  a.sx = join([a.sx, s], (v, k) => v * by(k))
  a.sy = same ? a.sx : join([a.sy, s], (v, k) => v * by(k))
}
