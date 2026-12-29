// The XML of Final Cut Pro 7, which Premiere Pro, DaVinci Resolve and many others still write to pass on a
// timeline. All of them follow it a little differently, and that is told apart here by the numbers.
import { Curve, curve, join, map, stand, type Effect, type Foreign, type Knot, type Media, type Num, type Pair, type Param, type Piece, type Timeline, type What, type Words } from './model'
import { joined, played, rate } from './davinci'
import { plainName } from './applefx'
import { cdl, finish, item, nameOf, numbersIn, pathOf, PICTURES, together, wayOf, type Known } from './exchange'
import { bytesOf, numbers, places, single, textOf, written } from './prproj'
import { count, kid, kids, said, type El } from './xml'

const hex = (r: number, g: number, b: number) => '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')
const yes = (s: string) => /^(true|1|yes)$/i.test(s)
const MODES: Record<string, string> = { normal: 'normal', add: 'add', subtract: 'subtract', difference: 'difference', multiply: 'multiply', screen: 'screen', overlay: 'overlay', hardlight: 'hard-light', softlight: 'soft-light', darken: 'darken', lighten: 'lighten' }
/** Pictures whose points are not square: how much wider they are shown. */
const WIDE: Record<string, number> = { 'ntsc-601': 0.9091, 'pal-601': 1.0940, 'dvcprohd-720p': 1.3333, 'hd-(960x720)': 1.3333, 'hd-(1280x1080)': 1.5, 'hd-(1440x1080)': 1.3333 }

function rateOf(el: El | undefined): number | undefined {
  const base = count(kid(el, 'rate'), 'timebase')
  return base > 0 ? rate(yes(said(el, 'rate/ntsc')) && base % 25 ? (base * 1000) / 1001 : base) : undefined
}
type Value = { num?: number; pair?: [number, number]; color?: string; text?: string }
function valueOf(el: El | undefined): Value {
  if (!el) return {}
  if (kid(el, 'horiz')) return { pair: [count(el, 'horiz'), count(el, 'vert')] }
  if (kid(el, 'red')) return { color: hex(count(el, 'red'), count(el, 'green'), count(el, 'blue')) }
  const s = el.text.trim(), n = Number(s)
  return s === '' ? {} : /^(true|false)$/i.test(s) ? { num: yes(s) ? 1 : 0 } : Number.isFinite(n) ? { num: n } : { text: s }
}

export function readXmeml(top: El, name: string, known?: Known): Foreign {
  const media = new Map<string, Media>(), lines = new Map<string, Timeline>(), notes: string[] = [], files = new Map<string, El>(), sequences = new Map<string, El>(), tops: string[] = []
  // Everything is written out once and then only named by its number.
  const walk = (el: El, deep: number) => {
    if (el.tag === 'file' && el.a.id && el.kids.length && !files.has(el.a.id)) files.set(el.a.id, el)
    if (el.tag === 'sequence' && kid(el, 'media')) {
      el.a.id ||= 'own-' + sequences.size
      if (!sequences.has(el.a.id)) sequences.set(el.a.id, el)
    }
    if (deep < 300) for (const k of el.kids) walk(k, deep + 1)
  }
  walk(top, 0)
  let premiere = false
  const find = (el: El): boolean => (/Premiere/i.test(el.a.authoringApp ?? '') || /^ppro/.test(el.tag) || el.kids.some(find))
  premiere = find(top)

  function mediaOf(el: El, clip: El, sound: boolean): Media | undefined {
    const file = files.get(el.a.id) ?? el, link = pathOf(said(file, 'pathurl')), called = nameOf(link) || nameOf(said(file, 'name'))
    // Some items only have a name, such as a nested timeline that was not written out. A file of that name can stand in.
    const path = link || (kid(file, 'media') && !said(file, 'mediaSource') ? called : '')
    if (!path || !called) return
    let m = media.get(path)
    if (!m) {
      const v = kid(file, 'media/video'), shape = kid(v, 'samplecharacteristics'), w = count(shape, 'width'), h = count(shape, 'height'), fps = rateOf(file) ?? 24, n = count(file, 'duration'), still = PICTURES.test(called) && (n <= 1 || yes(said(clip, 'stillframe')) || !/\.(exr|dpx|tga|tiff?)$/i.test(called))
      const wide = (WIDE[said(shape, 'pixelaspectratio').toLowerCase()] ?? 1) * (yes(said(shape, 'anamorphic')) ? 4 / 3 : 1)
      m = { id: path, name: called, path, still, picture: !!v, sound: !!kid(file, 'media/audio'), ...(w > 0 && h > 0 && { width: w, height: h }), ...(n > 1 && !still && { length: (n * 1000) / fps }), ...(wide !== 1 && { wide }) }
      media.set(path, m)
    }
    if (sound) m.sound = true
    else m.picture = true
    return m
  }

  const reading = new Set<string>()
  function line(el: El): Timeline {
    const id = el.a.id, have = lines.get(id)
    if (have) return have
    const own = sequences.get(id) ?? el, video = kid(own, 'media/video'), audio = kid(own, 'media/audio'), shape = kid(video, 'format/samplecharacteristics'), fps = rateOf(own) ?? rateOf(shape) ?? 24, frame = 1000 / fps
    const largest = kids(video, 'track').flatMap((t) => kids(t, 'clipitem')).map((c) => files.get(kid(c, 'file')?.a.id ?? '') ?? kid(c, 'file')).map((f) => ({ w: count(f, 'media/video/samplecharacteristics/width'), h: count(f, 'media/video/samplecharacteristics/height') })).find((s) => s.w > 0 && s.h > 0)
    const W = count(shape, 'width') || largest?.w || 1920, H = count(shape, 'height') || largest?.h || 1080
    const t: Timeline = { id, name: said(own, 'name', 'Sequence'), width: W, height: H, fps, length: 0, pieces: [], sounds: [], marks: [], captions: [] }
    lines.set(id, t)
    if (reading.has(id)) return t
    reading.add(id)
    const all = (group: El | undefined, sound: boolean) => kids(group, 'track').forEach((track, index) => {
      // Premiere takes a stereo track apart into one for each side.
      if (sound && Number(track.a.currentExplodedTrackIndex) > 0) return
      const off = said(track, 'enabled', 'TRUE').toUpperCase() === 'FALSE', made: Piece[] = [], joins = kids(track, 'transitionitem').map((j) => {
        const start = count(j, 'start'), end = count(j, 'end'), side = said(j, 'alignment', 'center').toLowerCase(), called = said(j, 'effect/name') || said(j, 'effect/effectid', 'Transition')
        const color = kids(kid(j, 'effect'), 'parameter').map((p) => valueOf(kid(p, 'value')).color).find(Boolean)
        return { start, end, cut: side.startsWith('start') ? start : side.startsWith('end') ? end : (start + end) / 2, name: color && /dip|fade/i.test(called) && parseInt(color.slice(1, 3), 16) > 200 && parseInt(color.slice(5, 7), 16) > 200 ? 'Dip To White' : called, ...wayOf(called) }
      })
      for (const [i, el] of track.kids.entries()) {
        if (el.tag !== 'clipitem' && el.tag !== 'generatoritem') continue
        const near = (step: 1 | -1) => { const k = track.kids[i + step]; return k?.tag === 'transitionitem' ? joins[track.kids.slice(0, i + step).filter((x) => x.tag === 'transitionitem').length] : undefined }
        made.push(...itemOf(el, index, off, sound, { W, H, fps, frame }, near(-1), near(1)))
      }
      joined(made, joins.map((j) => ({ ...j, start: j.start * frame, end: j.end * frame })), frame)
      ;(sound ? t.sounds : t.pieces).push(...made)
    })
    all(video, false)
    all(audio, true)
    t.sounds = together(t.sounds)
    mattes(t.pieces)
    for (const m of kids(own, 'marker')) t.marks.push({ at: count(m, 'in') * frame, label: (said(m, 'name') || said(m, 'comment')).slice(0, 80) })
    return t
  }

  interface Edge { start: number; end: number; cut: number }
  function itemOf(el: El, track: number, off: boolean, sound: boolean, { W, H, fps, frame }: { W: number; H: number; fps: number; frame: number }, before?: Edge, after?: Edge): Piece[] {
    let start = count(el, 'start', -1), end = count(el, 'end', -1), into = Math.max(0, count(el, 'in')), out = count(el, 'out', -1)
    const own = rateOf(el) ?? fps, long = out > into ? out - into : 0, ends = (x: number, e: Edge | undefined, k: 'start' | 'end') => (x >= 0 ? [x] : e ? [e.cut, e[k]] : [])
    // An edge inside of a transition is left out. Some programs mean the whole transition then, some only the cut in it.
    const starts = ends(start, before, 'start'), stops = ends(end, after, 'end')
    let best = Infinity
    const pick = (a: number, b: number) => {
      const off = Math.abs(b - a - (long * fps) / own)
      if (b > a && off < best - 0.6) (best = off), (start = a), (end = b)
    }
    if (starts.length && stops.length) for (const a of starts) for (const b of stops) pick(a, b)
    else if (starts.length) pick(starts[0], starts[0] + long)
    else if (stops.length) pick(stops[0] - long, stops[0])
    if (!(end > start) || end <= 0) return []
    // The frames of a clip may be counted in its own rate or in that of the timeline.
    const unit = 1000 / (Math.abs((long * fps) / own - (end - start)) <= Math.abs(long - (end - start)) ? own : fps)
    let from = into * unit
    const begin = before && start < before.cut ? before.cut : start, stop = after && end > after.cut ? after.cut : end
    const p = item({ name: said(el, 'name', 'Item'), what: { kind: 'unknown', why: 'an item without a source' }, track, start: begin * frame, end: stop * frame, hidden: off || said(el, 'enabled', 'TRUE').toUpperCase() === 'FALSE', locked: yes(said(el, 'locked')), loud: sound }, W, H)
    from += (begin - start) * frame
    if (!(p.end > p.start)) return []
    // Keys count the frames of the clip as it is played.
    const when = (f: number) => f * unit - from
    const file = kid(el, 'file'), nest = kid(el, 'sequence'), effects = [kid(el, 'effect'), ...kids(el, 'filter').map((f) => (said(f, 'enabled', 'TRUE').toUpperCase() === 'FALSE' ? undefined : kid(f, 'effect')))].filter((x): x is El => !!x && !yes(said(x, 'pproBypass')))
    const id = (e: El) => said(e, 'effectid').toLowerCase(), one = (name: string) => effects.find((e) => id(e) === name)
    let size: { w: number; h: number; wide?: number } = { w: W, h: H }
    const words = sound ? [] : effects.filter((e) => /^graphicandtype$|adbe text/.test(id(e))).flatMap((e) => { const g = graphic(e, W, H); return g ? [g] : [] })
    const m = file && !words.length ? mediaOf(file, el, sound) : undefined, source = file && (files.get(file.a.id) ?? file), kind = said(source, 'name') || p.name
    if (nest) {
      const inside = line(nest)
      p.what = { kind: 'line', id: inside.id }
      size = { w: inside.width, h: inside.height }
    } else if (m) {
      const seen = known?.get(m.id)
      p.what = { kind: 'media', id: m.id }
      size = { w: m.width ?? seen?.width ?? W, h: m.height ?? seen?.height ?? H, wide: m.wide }
    } else if (sound) return []
    else if (el.tag === 'generatoritem' || said(source, 'mediaSource')) p.what = generated(effects[0], kind, W, H)
    if (m?.still) from = 0
    p.from = from
    const spots = one('timeremap')
    if (spots && p.what.kind !== 'unknown' && !m?.still) remapped(p, spots, into + (begin - start), unit, m)
    else if (!spots && m && kid(el, 'pproTicksIn') && !m.still) p.from = count(el, 'pproTicksIn') / 254016000 + (begin - start) * frame
    if (sound) {
      for (const e of effects) {
        const get = settings(e, when)
        if (id(e) === 'audiolevels') p.gain = num(get.level, 1)
        else if (id(e) === 'audiopan') p.pan = map(num(get.pan, 0), (v) => Math.max(-1, Math.min(1, v)))
        else if (id(e) !== 'timeremap') p.effects.push(effectOf(e, when))
      }
      return [p]
    }
    if (!words.length) motion(p, one('basic'), one('crop'), one('opacity'), size, W, H, when, !!nest && premiere)
    for (const e of effects)
      if (!['basic', 'crop', 'opacity', 'timeremap'].includes(id(e)) && !(el.tag === 'generatoritem' && e === effects[0]) && !/^graphicandtype$|adbe text/.test(id(e))) {
        const made = id(e) === 'distort' ? corners(p, e, size, when) : effectOf(e, when)
        if (made) p.effects.push(made)
      }
    const color = kid(el, 'colorinfo'), sat = numbersIn(said(color, 'asc_sat'))[0], grade = cdl(said(color, 'asc_sop') ? numbersIn(said(color, 'asc_sop')) : [1, 1, 1, 0, 0, 0, 1, 1, 1], sat)
    if (grade) p.effects.push(grade)
    const mode = said(el, 'compositemode', 'normal').toLowerCase().replace(/[^a-z]/g, '')
    if (/^travelmatte|^travelingmatte/.test(mode)) p.matte = { by: '', kind: /luma/.test(mode) ? 'luma' : 'alpha' }
    else p.blend = MODES[mode] ?? 'normal'
    if (!MODES[mode] && !p.matte) p.notes!.push(`Its blend mode “${said(el, 'compositemode')}” is not known here.`)
    if (!words.length) return [p]
    const alpha = num(settings(one('opacity'), when).opacity, 100)
    return words.map((w, i) => ({ ...p, id: p.id + (i ? '-' + i : ''), what: { kind: 'text', words: w.words }, from: 0, speed: 1, place: { ...w.place, alpha: typeof w.place.alpha === 'number' ? map(alpha, (v) => (v * (w.place.alpha as number)) / 100) : w.place.alpha }, effects: i ? [] : p.effects }))
  }
  /** The clip under a traveling matte gives its shape and is not seen itself. */
  function mattes(list: Piece[]) {
    for (const p of list) {
      if (!p.matte || p.matte.by) continue
      const under = list.filter((q) => q.track < p.track && q.start < p.end && q.end > p.start).sort((a, b) => b.track - a.track)[0]
      if (under) (p.matte.by = under.id), (under.stencil = true)
      else delete p.matte
    }
  }
  return (() => {
    for (const s of sequences.values()) line(s)
    for (const s of [...kids(top, 'sequence'), ...kids(top, 'project/children/sequence')]) tops.push(s.a.id)
    if (!lines.size) throw Error('There is no timeline in this file.')
    const resolve = [...sequences.values()].some((s) => JSON.stringify(s).includes('FxPlugWrapper:C18E8B62'))
    return finish(premiere ? 'Premiere Pro (XML)' : resolve ? 'DaVinci Resolve (XML)' : 'Final Cut Pro (XML)', name.replace(/\.xml$/i, ''), media, lines, notes, tops)
  })()
}

const num = (v: Param | undefined, def: number): Num => (typeof v === 'number' || v instanceof Curve ? v : def)
const pair = (v: Param | undefined, x = 0, y = 0): Pair => (typeof v === 'object' && 'x' in v ? v : { x, y })
/** A key with handles. They are given as how far and in which direction, and only level ones can be told for sure. */
function knot(k: El, v: number, when: (f: number) => number): Knot {
  const side = (name: string): { out?: [number, number] } => {
    const r = count(kid(k, name), 'horiz'), a = count(kid(k, name), 'vert')
    return r > 0 && Math.abs(Math.sin(a)) < 0.05 ? { out: [when(r) - when(0), 0] } : {}
  }
  const out = side('outbez').out, into = side('inbez').out
  return { t: when(count(k, 'when')), v, ...(out && { out }), ...(into && { in: into }), hold: /hold|step/i.test(said(k, 'interpolation/name')) }
}
/** The settings of an effect by their names inside, and by the words that people see. */
function settings(e: El | undefined, when: (f: number) => number): Record<string, Param> {
  const out: Record<string, Param> = {}
  for (const p of kids(e, 'parameter')) {
    const id = said(p, 'parameterid'), label = plainName(said(p, 'name')), keys = kids(p, 'keyframe'), v = valueOf(kid(p, 'value'))
    let made: Param | undefined
    if (keys.length) {
      const all = keys.map((k) => ({ k, v: valueOf(kid(k, 'value')) })), nums = (pick: (v: Value) => number | undefined) => curve(all.map(({ k, v }) => knot(k, pick(v) ?? NaN, when)))
      made = all[0].v.pair ? { x: nums((v) => v.pair?.[0]), y: nums((v) => v.pair?.[1]) } : all[0].v.num !== undefined ? nums((v) => v.num) : (all[0].v.color ?? all[0].v.text)
    } else if (v.text && /^-?\d+,/.test(v.text)) {
      // Premiere writes its own effects in the words of its projects.
      const rows = written(v.text), s = single(v.text.split(',')[1] ?? '')
      made = Array.isArray(s) ? { x: s[0], y: s[1] } : s
      const moving = kids(p, 'Keyframes').map((k) => written(k.text)).find((r) => r.length) ?? (rows.length > 1 ? rows : undefined)
      if (moving) made = Array.isArray(moving[0].v) ? places(moving) : numbers(moving)
    } else made = v.num ?? v.color ?? v.text ?? (v.pair && { x: v.pair[0], y: v.pair[1] })
    if (made === undefined) continue
    if (id) out[id] = made
    if (label && out[label] === undefined) out[label] = made
  }
  return out
}
function effectOf(e: El, when: (f: number) => number): Effect {
  const inside = said(e, 'effectid').replace(/^AE\./, ''), name = said(e, 'name') || inside
  return { match: /ADBE|^(Impact|CC )/.test(inside) ? inside : 'Apple ' + plainName(name), name, on: true, p: settings(e, when) }
}
function motion(p: Piece, basic: El | undefined, crop: El | undefined, opacity: El | undefined, size: { w: number; h: number }, W: number, H: number, when: (f: number) => number, nest: boolean) {
  const b = settings(basic, when), c = settings(crop, when), { w, h } = size, a = p.place, mid = pair(b.center), about = pair(b.centerOffset)
  // Places count in shares of the picture itself, not of the frame. Premiere sees timelines inside of others from their corner.
  const first = (n: Num) => (typeof n === 'number' ? n : n.at(n.times[0])), shift = nest && first(mid.x) < -0.25 && first(mid.y) < -0.25 ? 0.5 : 0
  const at = (m: Num, o: Num, all: number, long: number) => join([m, o], (x, y) => all / 2 + (x + shift + y) * long)
  Object.assign(a, stand(w, h), { x: at(mid.x, about.x, W, w), y: at(mid.y, about.y, H, h), ax: map(about.x, (v) => w / 2 + v * w), ay: map(about.y, (v) => h / 2 + v * h), sx: num(b.scale, 100), turn: num(b.rotation, 0), alpha: num(settings(opacity, when).opacity, 100) })
  a.sy = a.sx
  const cut = { l: num(c.left, 0), t: num(c.top, 0), r: num(c.right, 0), b: num(c.bottom, 0) }
  for (const [k, n] of [['l', 'leftcrop'], ['t', 'topcrop'], ['r', 'rightcrop'], ['b', 'bottomcrop']] as const) if (cut[k] === 0) cut[k] = num(b[n], 0)
  if (Object.values(cut).some((v) => v !== 0)) a.crop = cut
}
/** Corners that were pulled, as steps in pixels of the picture; besides a change of the shape in percent. */
function corners(p: Piece, e: El, size: { w: number; h: number }, when: (f: number) => number): Effect | undefined {
  const s = settings(e, when), out: Record<string, Param> = {}, shape = num(s.aspect, 0)
  if (shape !== 0) p.place.sy = join([p.place.sy, shape], (v, k) => v * (k < 0 ? 100 / (100 - k) : (100 + k) / 100))
  let any = false
  for (const [id, k, x, y] of [['ulcorner', 'a', 0, 0], ['urcorner', 'b', 1, 0], ['llcorner', 'c', 0, 1], ['lrcorner', 'd', 1, 1]] as const) {
    if (s[id] === undefined) continue
    const v = pair(s[id], x - 0.5, y - 0.5)
    out[k + 'x'] = map(v.x, (n) => (0.5 + (Math.abs(n) > 3 ? n / size.w : n)) * 100)
    out[k + 'y'] = map(v.y, (n) => (0.5 + (Math.abs(n) > 3 ? n / size.h : n)) * 100)
    any ||= [out[k + 'x'], out[k + 'y']].some((n, i) => typeof n !== 'number' || Math.abs(n - (i ? y : x) * 100) > 0.01)
  }
  return any ? { match: 'Apple distort', name: 'Distort', on: true, p: out } : undefined
}
/** How the source is played. The table says which frame of the source is seen at which frame of the clip. */
function remapped(p: Piece, e: El, into: number, unit: number, m: Media | undefined) {
  const param = (name: string) => kids(e, 'parameter').find((q) => said(q, 'parameterid') === name), table = kids(param('graphdict'), 'keyframe').map((k) => ({ x: (count(k, 'when') * unit) / 1000, y: (count(k, 'value') * unit) / 1000 }))
  const back = yes(said(param('reverse'), 'value'))
  if (table.length > 1) return played(p, table, (into * unit) / 1000)
  let speed = Math.abs(count(param('speed'), 'value', 100))
  // One program writes 0.25 for 25 percent.
  if (speed > 0 && speed <= 4 && !param('variablespeed')) speed *= 100
  const long = p.end - p.start, k = speed / 100
  p.speed = k < 1e-3 ? 0 : k
  p.from = into * unit * (k < 1e-3 ? 1 : k)
  if (back) {
    p.back = true
    if (m?.length) p.from = Math.max(0, m.length - p.from - long * k)
  }
}
function generated(e: El | undefined, kind: string, W: number, H: number): What {
  const name = [said(e, 'name'), said(e, 'effectid'), kind].join(' '), s = settings(e, (f) => f)
  const words = typeof s.str === 'string' ? s.str : typeof s.text === 'string' ? s.text : ''
  if (words.trim()) {
    const color = [s.fontcolor, s.color, s.textcolor].find((v): v is string => typeof v === 'string' && v[0] === '#'), style = num(s.fontstyle, 1), at = num(s.fontalign, 2)
    return { kind: 'text', words: { text: words.replace(/\r\n?/g, '\n'), font: typeof s.fontname === 'string' ? s.fontname : 'Open Sans', size: typeof s.fontsize === 'number' ? s.fontsize : H * 0.08, color: color ?? '#ffffff', align: at === 1 ? 'left' : at === 3 ? 'right' : 'center', bold: style === 2 || style === 4, italic: style === 3 || style === 4 } }
  }
  if (/adjustment/i.test(name)) return { kind: 'adjust' }
  if (/transparent/i.test(name)) return { kind: 'null' }
  const color = Object.values(s).find((v): v is string => typeof v === 'string' && /^#[\da-f]{6}$/.test(v))
  if (/\b(color|solid|matte)\b/i.test(name) && !/bars|gradient/i.test(name)) return { kind: 'solid', color: color ?? '#000000', w: W, h: H }
  if (/\bslug\b|black/i.test(name)) return { kind: 'solid', color: '#000000', w: W, h: H }
  return { kind: 'unknown', why: `“${said(e, 'name') || kind || 'Generator'}”, something that the other program makes itself` }
}
/** A line of a graphic of Premiere, with its own place. */
function graphic(e: El, W: number, H: number): { words: Words; place: Piece['place'] } | undefined {
  const source = kids(e, 'parameter').find((p) => said(p, 'parameterid') === '1'), words = textOf(bytesOf(said(source, 'value')))
  if (!words?.text.trim()) return
  const s = settings(e, (f) => f), at = pair(s[3], 0.5, 0.5), about = pair(s[9]), tall = num(s[4], 100)
  return { words, place: { ...stand(W, H), x: map(at.x, (v) => v * W), y: map(at.y, (v) => v * H), ax: map(about.x, (v) => v * W), ay: map(about.y, (v) => v * H), sx: num(s[6], 1) === 1 ? tall : num(s[5], 100), sy: tall, turn: num(s[7], 0), alpha: num(s[8], 100) } }
}
