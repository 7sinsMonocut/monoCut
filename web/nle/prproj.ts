// Reads projects of Premiere Pro (.prproj). The file is packed XML: a flat list of objects that point
// at each other by number. This follows the pointers from a sequence down to every item.
// Written from looking at files and at what Premiere itself reports about them.
import { count, kid, kids, readXml, said, type El } from './xml'
import { at, Curve, curve, map, stand, type Effect, type Foreign, type Join, type Knot, type Line, type Mask, type Media, type Num, type Param, type Piece, type Timeline, type What, type Words } from './model'

/** Premiere counts time in ticks: so many a millisecond. */
const TICK = 254016000
const ms = (ticks: number) => ticks / TICK
const hex = (r: number, g: number, b: number) => '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')
export const bytesOf = (base64: string) => {
  try {
    return Uint8Array.from(atob(base64.replace(/\s+/g, '')), (c) => c.charCodeAt(0))
  } catch {
    return new Uint8Array()
  }
}
/** Pictures that Premiere makes itself have a four-letter code instead of a path. */
const MADE: Record<string, string> = { BLAK: 'black', COLR: 'color', BARS: 'bars', BHDR: 'bars', TRNS: 'transparent', TRNV: 'transparent', TRSP: 'transparent', LEAD: 'leader', ADJL: 'adjust' }
const letters = (n: number) => String.fromCharCode((n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255)

const BLEND: Record<number, string> = {
  0: 'normal', 1: 'dissolve', 3: 'darken', 4: 'multiply', 5: 'color-burn', 6: 'linear-burn', 7: 'darker-color', 9: 'lighten', 10: 'screen', 11: 'color-dodge', 12: 'add', 13: 'lighter-color',
  15: 'overlay', 16: 'soft-light', 17: 'hard-light', 18: 'vivid-light', 19: 'linear-light', 20: 'pin-light', 21: 'hard-mix', 23: 'difference', 24: 'exclusion', 25: 'subtract', 26: 'divide',
  28: 'hue', 29: 'saturation', 30: 'color', 31: 'luminosity',
}

/** One value as it is written: a number, a place "x:y", yes or no, or a color as a huge number. */
export function single(s: string): number | [number, number] | string | undefined {
  if (s === 'true') return 1
  if (s === 'false') return 0
  if (s.includes(':')) {
    const [x, y] = s.split(':').map(Number)
    return Number.isFinite(x) && Number.isFinite(y) ? [x, y] : undefined
  }
  if (/^\d{12,20}$/.test(s)) {
    const v = BigInt(s), part = (by: bigint) => Number((v >> by) & 255n)
    return hex(part(40n), part(24n), part(8n))
  }
  const n = Number(s)
  return s && Number.isFinite(n) ? n : undefined
}
export interface Written { t: number; v: number | [number, number]; code: number; into: [number, number]; out: [number, number]; space?: [number, number, number, number] }
export function written(s: string): Written[] {
  const out: Written[] = []
  for (const row of s.split(';')) {
    const f = row.split(','), v = single(f[1] ?? '')
    if (typeof v !== 'number' && !Array.isArray(v)) continue
    const n = f.map(Number)
    out.push({ t: ms(n[0]), v, code: n[2] || 0, into: [n[4] || 0, n[5] || 1 / 6], out: [n[6] || 0, n[7] || 1 / 6], space: n.length >= 14 ? [n[10] || 0, n[11] || 0, n[12] || 0, n[13] || 0] : undefined })
  }
  return out.sort((a, b) => a.t - b.t)
}
const HOLD = 4, SMOOTH = 5
/** Slopes are given a second, and how far a handle reaches as a share of the way to the next key. */
export function numbers(keys: Written[], pick: (v: number | [number, number]) => number = (v) => v as number): Num {
  return curve(
    keys.map((k, i): Knot => {
      const next = keys[i + 1], last = keys[i - 1]
      const d = next ? next.t - k.t : 0, b = last ? k.t - last.t : 0
      return {
        t: k.t, v: pick(k.v), hold: k.code === HOLD,
        ...(next && (k.code === SMOOTH || next.code === SMOOTH) && { out: [k.out[1] * d, (k.out[0] * k.out[1] * d) / 1000] }),
        ...(last && (k.code === SMOOTH || last.code === SMOOTH) && { in: [k.into[1] * b, (k.into[0] * k.into[1] * b) / 1000] }),
      }
    }),
  )
}
/** A place over time: a share of the way along a line that may be bent. */
export function places(keys: Written[]): { x: Num; y: Num } {
  const bent = keys.some((k) => k.space?.some((v) => v))
  // The speed along the line, as a share of the way.
  const share: Knot[] = keys.map((k, i) => {
    const next = keys[i + 1], last = keys[i - 1], far = (a: Written, b: Written) => Math.hypot((a.v as number[])[0] - (b.v as number[])[0], (a.v as number[])[1] - (b.v as number[])[1]) || 1
    const d = next ? next.t - k.t : 0, b = last ? k.t - last.t : 0
    const reach = (slope: number, part: number, span: number, way: number) => Math.min(1, Math.max(0, (Math.abs(slope) * part * span) / 1000 / way))
    return {
      t: k.t, v: i, hold: k.code === HOLD,
      ...(next && (k.code === SMOOTH || next.code === SMOOTH) && { out: [k.out[1] * d, k.code === SMOOTH ? reach(k.out[0], k.out[1], d, far(k, next)) : k.out[1]] as [number, number] }),
      ...(last && (k.code === SMOOTH || last.code === SMOOTH) && { in: [k.into[1] * b, k.code === SMOOTH ? reach(k.into[0], k.into[1], b, far(last, k)) : k.into[1]] as [number, number] }),
    }
  })
  const way = curve(share)
  if (typeof way === 'number') return { x: (keys[0].v as number[])[0], y: (keys[0].v as number[])[1] }
  const axis = (n: 0 | 1) => (v: number) => {
    const i = Math.max(0, Math.min(keys.length - 2, Math.floor(v))), u = v - i, a = keys[i], b = keys[i + 1], p = (a.v as number[])[n], q = (b.v as number[])[n]
    if (!bent) return p + (q - p) * u
    const w = 1 - u, c = p + (a.space?.[2 + n] ?? 0), d = q + (b.space?.[n] ?? 0)
    return w * w * w * p + 3 * w * w * u * c + 3 * w * u * u * d + u * u * u * q
  }
  return { x: map(way, axis(0)), y: map(way, axis(1)) }
}

/** A cautious look into the tables that text is stored in. */
class Table {
  private view: DataView
  constructor(private bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  }
  u32 = (at: number) => this.view.getUint32(at, true)
  root = (at: number) => at + this.u32(at)
  slot(table: number, n: number) {
    const list = table - this.view.getInt32(table, true), size = this.view.getUint16(list, true)
    return 4 + n * 2 + 2 <= size && this.view.getUint16(list + 4 + n * 2, true) ? table + this.view.getUint16(list + 4 + n * 2, true) : 0
  }
  /** What a slot points at. */
  to(table: number, n: number) {
    const at = this.slot(table, n)
    return at ? at + this.u32(at) : 0
  }
  float(table: number, n: number, def: number) {
    const at = this.slot(table, n), v = at ? this.view.getFloat32(at, true) : def
    return Number.isFinite(v) ? v : def
  }
  byte(table: number, n: number, def = 0) {
    const at = this.slot(table, n)
    return at ? this.bytes[at] : def
  }
  list(at: number) {
    return at ? Array.from({ length: Math.min(4096, this.u32(at)) }, (_, i) => this.root(at + 4 + i * 4)) : []
  }
  text = (at: number) => (at ? new TextDecoder().decode(this.bytes.subarray(at + 4, at + 4 + this.u32(at))) : '')
  color(table: number, n: number) {
    const at = this.slot(table, n)
    return at ? hex(this.bytes[at], this.bytes[at + 1], this.bytes[at + 2]) : undefined
  }
}
/** Titles of versions before 2020, and those in exported XML files, are plain JSON. */
function jsonText(bytes: Uint8Array): Words | undefined {
  const all = new TextDecoder('utf-16le').decode(bytes.subarray(0, bytes.length & ~1)), t = JSON.parse(all.slice(0, all.lastIndexOf('}') + 1)).mTextParam, s = t?.mStyleSheet
  if (typeof s?.mText !== 'string') return
  const first = (name: string, def: unknown = undefined) => s[name]?.mParamValues?.[0]?.[1] ?? def, num = (v: unknown, def: number) => (Number.isFinite(Number(v)) ? Number(v) : def), color = (v: unknown) => hex((num(v, 0) >> 16) & 255, (num(v, 0) >> 8) & 255, num(v, 0) & 255)
  const font = String(first('mFontName', ''))
  return {
    text: s.mText.replace(/\r\n?|\u0003/g, '\n'), font, size: num(first('mFontSize'), 100), color: color(first('mFillColor', 0xffffff)), align: t.mAlignment === 2 ? 'center' : t.mAlignment === 1 ? 'right' : 'left',
    bold: !!first('mFauxBold') || /bold|black|heavy/i.test(font), italic: !!first('mFauxItalic') || /italic|oblique/i.test(font), upper: first('mCapsOption') === 1,
    ...(first('mStrokeVisible') && { outline: { color: color(first('mStrokeColor')), width: num(first('mStrokeWidth'), 1) } }),
    ...(t.mShadowVisible && { shadow: Math.min(100, num(t.mShadowOpacity, 75)) }),
    ...(t.mBackFillVisible && { box: { color: color(t.mBackFillColor), opacity: num(t.mBackFillOpacity, 75), pad: num(t.mBackFillSize, 0) } }),
    tracking: num(first('mTracking'), 0), ...(num(t.mLeading, 0) && { leading: 100 + (num(t.mLeading, 0) * 100) / (1.2 * num(first('mFontSize'), 100)) }),
    ...(t.mWidth > 0 && t.mHeight > 0 && { room: [t.mWidth, t.mHeight] as [number, number] }),
  }
}
export function textOf(bytes: Uint8Array): Words | undefined {
  try {
    if (bytes[8] === 0x7b && bytes[9] === 0) return jsonText(bytes.subarray(8))
    if (bytes.length < 24 || new DataView(bytes.buffer, bytes.byteOffset).getUint32(8, true) !== 0x11223344) return
    const t = new Table(bytes.subarray(12)), page = t.to(t.root(0), 0), runs = t.list(t.to(page, 0)), fonts = t.list(t.to(page, 1)).map((f) => t.text(f))
    const text = runs.map((r) => t.text(t.to(r, 0))).join('').replace(/\r\n?|\u0003/g, '\n')
    const style = runs.length ? t.to(runs[0], 1) : 0
    const font = fonts[0] ?? '', box = t.byte(page, 18), shadow = t.byte(page, 11)
    return {
      text, font, size: style ? t.float(style, 1, 100) : 100, color: (style && t.color(style, 2)) || '#ffffff', align: 'left',
      bold: /bold|black|heavy/i.test(font), italic: /italic|oblique/i.test(font),
      ...(style && t.byte(style, 5) ? { outline: { color: t.color(style, 4) ?? '#000000', width: t.float(style, 6, 1) } } : {}),
      ...(shadow ? { shadow: Math.min(100, t.float(page, 12, 75)) } : {}),
      ...(box ? { box: { color: t.color(page, 17) ?? '#000000', opacity: t.float(page, 19, 75), pad: t.float(page, 20, 0) } } : {}),
      tracking: style ? t.float(style, 8, 0) : 0,
    }
  } catch {
    return
  }
}
/** The line of a mask: a list of points with two handles each, as shares of the picture. */
export function lineOf(bytes: Uint8Array, w: number, h: number): Line | undefined {
  if (bytes.length < 8) return
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (v.getUint32(0, true) !== 2 || !v.getUint32(4, true)) return
  const n = v.getUint32(17, true)
  let at = 21
  if (n < 2 || n > 2000 || bytes.length < at + n * 28) return
  const points: Line['points'] = []
  for (let i = 0; i < n; i++, at += 28) {
    const f = [0, 1, 2, 3, 4, 5].map((k) => v.getFloat32(at + 4 + k * 4, true) * (k % 2 ? h : w))
    if (!f.every(Number.isFinite)) return
    points.push({ x: f[0], y: f[1], in: [f[2] - f[0], f[3] - f[1]], out: [f[4] - f[0], f[5] - f[1]] })
  }
  return { closed: bytes[at] !== 0 || at >= bytes.length, points }
}

export function readPremiere(xml: string, name: string): Foreign {
  const top = readXml(xml)
  if (top.tag !== 'PremiereData') throw Error('This is not a project of Premiere Pro.')
  const byId = new Map<string, El>(), byUid = new Map<string, El>()
  for (const el of top.kids) {
    if (el.a.ObjectID) byId.set(el.a.ObjectID, el)
    if (el.a.ObjectUID) byUid.set(el.a.ObjectUID, el)
  }
  const goto = (el: El | undefined) => (el?.a.ObjectRef ? byId.get(el.a.ObjectRef) : el?.a.ObjectURef ? byUid.get(el.a.ObjectURef) : undefined)
  const ref = (el: El | undefined, way: string) => goto(kid(el, way))
  const refs = (el: El | undefined, way: string) => kids(el, way).map(goto).filter((x): x is El => !!x)
  const all = (tag: string) => top.kids.filter((k) => k.tag === tag && (k.a.ObjectID || k.a.ObjectUID))
  const media = new Map<string, Media>(), codes = new Map<string, string>(), lines = new Map<string, Timeline>(), notes: string[] = []
  const rect = (el: El | undefined, way: string) => {
    const [l, t, r, b] = said(el, way).split(',').map(Number)
    return r > l && b > t ? { w: r - l, h: b - t } : undefined
  }

  function mediaOf(el: El): Media {
    const id = el.a.ObjectUID || el.a.ObjectID
    let m = media.get(id)
    if (!m) {
      const picture = ref(el, 'VideoStream'), sound = ref(el, 'AudioStream'), size = rect(picture, 'FrameRect')
      const path = said(el, 'ActualMediaFilePath') || said(el, 'FilePath'), title = said(el, 'Title')
      const [pw, ph] = said(picture, 'PixelAspectRatio', '1,1').split(',').map(Number), length = count(picture ?? sound, 'Duration')
      if (/^\d{9,10}$/.test(said(el, 'FilePath'))) codes.set(id, MADE[letters(count(el, 'FilePath'))] ?? 'unknown')
      const still = said(picture, 'IsStill') === 'true'
      media.set(id, (m = { id, name: title || path.split(/[\\/]/).pop() || 'Media', path, width: size?.w, height: size?.h, still, picture: !!picture || !sound, sound: !!sound, length: still || !length ? undefined : ms(length), ...(pw && ph && pw !== ph && { wide: pw / ph }) }))
    }
    return m
  }

  function param(el: El): { id: string; name: string; value: Param | undefined; keys?: Written[] } {
    const id = said(el, 'ParameterID'), label = said(el, 'Name'), blob = kid(el, 'StartKeyframeValue')
    const keys = said(el, 'IsTimeVarying') === 'false' ? [] : written(said(el, 'Keyframes'))
    const start = said(el, 'StartKeyframe').split(','), first = single(start[1] ?? '') ?? single(said(el, 'CurrentValue'))
    let value: Param | undefined
    if (blob) value = bytesOf(blob.text)
    else if (keys.length) value = Array.isArray(keys[0].v) ? places(keys) : numbers(keys)
    else if (Array.isArray(first)) value = { x: first[0], y: first[1] }
    else value = first
    return { id, name: label, value, keys }
  }
  /** Settings of one component, by their number. */
  const params = (c: El | undefined) => {
    const out: Record<string, Param> = {}
    refs(kid(c, 'Component') ?? kid(c, 'AudioComponent/Component'), 'Params/Param').forEach((p, i) => {
      const { id, value } = param(p)
      // Its own effects have no numbers for their settings, only an order.
      if (value !== undefined) out[id === '-1' ? i + 1 : id || 'i' + i] = value
    })
    return out
  }
  const num = (p: Record<string, Param>, id: string | number, def: number): Num => {
    const v = p[id]
    return typeof v === 'number' || (typeof v === 'object' && 'times' in v) ? (v as Num) : def
  }
  const pair = (p: Record<string, Param>, id: string | number, w: number, h: number, x = 0.5, y = 0.5) => {
    const v = p[id], has = typeof v === 'object' && 'x' in v ? v : { x, y }
    return { x: map(has.x, (n) => n * w), y: map(has.y, (n) => n * h) }
  }
  const matchOf = (c: El) => said(c, 'MatchName').replace(/^(AE|PR)\./, '')
  const MODES: Record<number, Mask['mode']> = { 0: 'add', 1: 'subtract', 2: 'intersect' }
  function masksOf(chain: El | undefined, w: number, h: number): Mask[] {
    const out: Mask[] = []
    for (const c of refs(chain, 'ComponentChain/Components/Component').concat(chain?.tag === 'VideoFilterComponent' ? refs(chain, 'SubComponents/SubComponent') : [])) {
      if (!/Mask/.test(matchOf(c))) continue
      const p = params(c), path = p[7]
      // Masks that follow something hold one line for each moment.
      const el = refs(kid(c, 'Component'), 'Params/Param').find((q) => said(q, 'ParameterID') === '7')
      const moving = said(el, 'Keyframes').split(';').map((row) => row.split(',')).filter((f) => f.length > 1 && f[1].length > 24)
      const first = path instanceof Uint8Array ? lineOf(path, w, h) : undefined
      const steps = moving.map((f) => ({ t: ms(Number(f[0])), line: lineOf(bytesOf(f[1]), w, h), hold: f[2] === '4' })).filter((s): s is { t: number; line: Line; hold: boolean } => !!s.line)
      if (!first && !steps.length) continue
      out.push({ name: said(c, 'Component/InstanceName') || said(c, 'Component/DisplayName', 'Mask'), line: steps.length > 1 ? steps : (first ?? steps[0].line), feather: num(p, 14, 0), opacity: num(p, 15, 100), grow: num(p, 16, 0), invert: !!at(num(p, 17, 0)), ...(at(num(p, 12, 0)) || p[12] instanceof Curve ? { turn: num(p, 12, 0) } : {}), mode: MODES[at(num(p, 21, 0))] ?? 'add' })
    }
    return out
  }
  function joinOf(el: El | undefined): Join | undefined {
    const c = kid(el, 'TransitionTrackItem') ?? el
    if (!c) return
    const from = count(c, 'TrackItem/Start'), to = count(c, 'TrackItem/End'), length = ms(to - from)
    if (!(length > 0)) return
    const inner = ref(c, 'Transition') ?? el!
    const part = kid(c, 'Alignment') ? Math.max(0, Math.min(1, count(c, 'Alignment') / (to - from))) : 0
    return { match: said(c, 'MatchName').replace(/^AE\./, '') || said(inner, 'MatchName').replace(/^AE\./, ''), name: said(c, 'DisplayName') || said(inner, 'DisplayName') || 'Transition', length, before: part * 100, way: count(el, 'Direction', count(c, 'Direction')), back: said(el, 'Reverse') === 'true' || said(c, 'Reverse') === 'true' }
  }

  function wordsPiece(chain: El[], W: number, H: number): { words: Words; p: Record<string, Param> }[] {
    const out: { words: Words; p: Record<string, Param> }[] = []
    for (const c of chain) {
      if (!/^(ADBE Text|GraphicAndType)$/.test(matchOf(c))) continue
      const p = params(c), blob = p[1], words = blob instanceof Uint8Array ? textOf(blob) : undefined
      if (words?.text.trim()) out.push({ words, p })
    }
    return out
  }

  let made = 0
  function pieces(track: El, index: number, sound: boolean, W: number, H: number): Piece[] {
    const out: Piece[] = [], inner = kid(track, 'ClipTrack'), off = said(inner, 'Track/IsMuted') === 'true' || said(inner, 'IsMuted') === 'true', locked = said(inner, 'Track/IsLocked') === 'true'
    for (const item of refs(inner, 'ClipItems/TrackItems/TrackItem')) {
      const own = kid(item, 'ClipTrackItem')
      if (!own) continue
      const sub = ref(own, 'SubClip'), clipEl = ref(sub, 'Clip'), clip = kid(clipEl, 'Clip'), source = ref(clip, 'Source')
      const start = ms(count(own, 'TrackItem/Start')), end = ms(count(own, 'TrackItem/End'))
      if (!(end > start) || !clip) continue
      const speed = count(clip, 'PlaybackSpeed', 1), label = said(sub, 'Name') || said(ref(sub, 'MasterClip'), 'Name')
      const mediaEl = ref(source, 'MediaSource/Media'), nest = ref(source, 'SequenceSource/Sequence')
      const m = mediaEl && mediaOf(mediaEl), code = m && codes.get(m.id)
      let from = ms(count(clip, 'InPoint')), base = 0
      // Stills begin an hour into their endless source.
      if (m?.still || code || !m) base = m?.still || code ? from : 0
      const chain = refs(ref(own, 'ComponentOwner/Components'), 'ComponentChain/Components/Component')
      const size = m?.width ? { w: m.width, h: m.height! } : nest ? sizeOf(nest) : { w: W, h: H }
      const byMatch = (name: string) => chain.find((c) => matchOf(c) === name)
      const motion = params(byMatch('ADBE Motion')), opacity = params(byMatch('ADBE Opacity'))
      const place = stand(W, H), pos = pair(motion, 1, W, H), anchor = pair(motion, 6, size.w, size.h), both = num(motion, 4, 1)
      Object.assign(place, { x: pos.x, y: pos.y, ax: anchor.x, ay: anchor.y, sy: num(motion, 2, 100), turn: num(motion, 5, 0), alpha: num(opacity, 1, 100) })
      place.sx = at(both) ? place.sy : num(motion, 3, 100)
      const crop = { l: num(motion, 8, 0), t: num(motion, 9, 0), r: num(motion, 10, 0), b: num(motion, 11, 0) }
      if (Object.values(crop).some((v) => v !== 0)) place.crop = crop
      const effects: Effect[] = []
      for (const c of chain) {
        const match = matchOf(c)
        if (['ADBE Motion', 'ADBE Opacity', 'ADBE Text', 'GraphicAndType'].includes(match) || (sound && c.tag !== 'AudioFilterComponent')) continue
        effects.push({ match, name: said(c, 'Component/DisplayName') || said(c, 'AudioComponent/Component/DisplayName') || match, on: said(c, 'Component/Bypass') !== 'true', p: params(c), ...(sound ? {} : { masks: masksOf(c, size.w, size.h) }) })
      }
      const shapes = wordsPiece(chain, W, H)
      let what: What
      if (shapes.length) what = { kind: 'text', words: shapes[0].words }
      else if (nest) what = { kind: 'line', id: line(nest).id }
      else if (code === 'black' || code === 'color') what = { kind: 'solid', color: code === 'black' ? '#000000' : (colorOf(source) ?? '#000000'), w: size.w, h: size.h }
      else if (code === 'adjust' || [clipEl, clip, sub, ref(sub, 'MasterClip'), kid(clipEl, 'VideoClip')].some((x) => said(x, 'IsAdjustmentLayer') === 'true' || said(x, 'AdjustmentLayer') === 'true')) what = { kind: 'adjust' }
      else if (code === 'transparent') what = { kind: 'unknown', why: 'a transparent picture without anything on it' }
      else if (code) what = { kind: 'unknown', why: `“${m!.name}”, a picture that Premiere makes itself` }
      else if (m) what = { kind: 'media', id: m.id }
      else what = { kind: 'unknown', why: `“${label || 'Item'}” has no source` }
      const piece: Piece = {
        id: 'p' + ++made, name: label || m?.name || 'Item', what, track: index, start, end, from: from - base, speed, place, blend: BLEND[at(num(opacity, 3, 0))] ?? 'normal', effects,
        masks: sound ? [] : [...masksOf(byMatch('ADBE Opacity'), size.w, size.h), ...masksOf(ref(own, 'SelectionComponents'), size.w, size.h)],
        gain: 1, pan: 0, loud: false, hidden: off || said(own, 'IsMuted') === 'true', locked,
        head: joinOf(ref(own, 'HeadTransition')), tail: joinOf(ref(own, 'TailTransition')), notes: [],
      }
      if (said(clip, 'PlayBackwards') === 'true') piece.back = true
      if (said(clipEl, 'ScaleToFramePolicy') === '1' || said(kid(clipEl, 'VideoClip'), 'ScaleToFramePolicy') === '1') piece.fit = 'contain'
      if (count(clip, 'TimeInterpolationType') === 2) piece.notes!.push('Optical flow is not used: slow motion repeats frames. “Smooth slow motion” makes new ones.')
      const remap = ref(clip, 'TimeRemapping') ?? kid(clip, 'TimeRemapping'), steps = remap && written(said(ref(remap, 'Keyframes'), 'Keyframes'))
      if (steps && steps.length > 1) {
        // Seconds of the source over the time of the item.
        const c = curve(steps.map((k) => ({ t: k.t - from, v: (k.v as number) * 1000 })))
        if (typeof c !== 'number') (piece.remap = c), (piece.speed = 1), (piece.from = c.at(0))
      }
      if (sound) {
        const levels = chain.filter((c) => c.tag === 'AudioFilterComponent' && !said(c, 'FilterMatchName')), p = params(levels[0])
        piece.gain = levels.length ? map(num(p, 'i1', LEVEL), (v) => v / LEVEL) : 1
        if (levels.length && at(num(p, 'i0', 0))) piece.hidden = true
        piece.loud = true
        piece.effects = piece.effects.filter((_, i) => i >= Math.max(1, levels.length))
      }
      if (base) shiftBy(piece, base)
      out.push(piece)
      // More lines of the same graphic become items of their own above it.
      if (shapes.length) {
        const parts = shapes.map(({ words, p }, i): Piece => {
          const q = i ? { ...piece, id: 'p' + ++made } : piece, own = pair(p, 3, W, H, 0.5, 0.5), about = pair(p, 9, W, H, 0, 0), sy = num(p, 4, 100)
          q.what = { kind: 'text', words }
          q.place = { ...stand(W, H), x: own.x, y: own.y, ax: about.x, ay: about.y, sx: at(num(p, 6, 1)) ? sy : num(p, 5, 100), sy, turn: num(p, 7, 0), alpha: num(p, 8, 100) }
          if (base) shiftPlace(q, base)
          return q
        })
        const moved = byMatch('ADBE Motion') || at(num(opacity, 1, 100)) !== 100
        if (moved) piece.notes!.push('Movement of a whole graphic was given to each of its lines.')
        out.push(...parts.slice(1))
      }
    }
    return out
  }
  const LEVEL = 0.17782794
  const clockShift = (n: Num, by: number): Num => (typeof n === 'number' ? n : shifted(n, by))
  const shifted = (c: Curve, by: number): Curve => new Curve(c.times.map((t) => t - by), (t) => c.at(t + by), new Set([...c.holds].map((t) => t - by)))
  function shiftPlace(p: Piece, by: number) {
    const place = p.place as unknown as Record<string, unknown>
    for (const [n, v] of Object.entries(place)) if (n !== 'crop') place[n] = clockShift(v as Num, by)
  }
  function shiftBy(p: Piece, by: number) {
    shiftPlace(p, by)
    for (const e of p.effects) for (const [n, v] of Object.entries(e.p)) if (typeof v === 'object' && !(v instanceof Uint8Array) && !('points' in v)) e.p[n] = 'x' in v ? { x: clockShift(v.x, by), y: clockShift(v.y, by) } : shifted(v, by)
    for (const m of [...p.masks, ...p.effects.flatMap((e) => e.masks ?? [])]) {
      for (const n of ['feather', 'opacity', 'grow'] as const) m[n] = clockShift(m[n], by)
      if (Array.isArray(m.line)) m.line = m.line.map((l) => ({ ...l, t: l.t - by }))
    }
  }
  /** Colors of a "Color matte" are kept with its source. */
  function colorOf(source: El | undefined): string | undefined {
    for (const way of ['MediaSource/Media', 'MediaSource/Content']) {
      const el = ref(source, way)
      for (const tag of ['Color', 'ColorMatteColor', 'ImporterPrefs']) {
        const raw = kid(el, tag)
        if (!raw) continue
        if (raw.a.Encoding === 'base64') {
          const b = bytesOf(raw.text)
          if (b.length >= 4) return hex(b[0], b[1], b[2])
        }
        const v = single(raw.text.trim())
        if (typeof v === 'string') return v
        if (typeof v === 'number') return hex(v & 255, (v >> 8) & 255, (v >> 16) & 255)
      }
    }
  }
  const groups = (seq: El) => kids(seq, 'TrackGroups/TrackGroup').map((g) => goto(kid(g, 'Second'))).filter((g): g is El => !!g)
  const sizeOf = (seq: El) => rect(groups(seq).find((g) => g.tag === 'VideoTrackGroup'), 'FrameRect') ?? { w: 1920, h: 1080 }

  const reading = new Set<string>()
  function line(seq: El): Timeline {
    const id = seq.a.ObjectUID || seq.a.ObjectID, have = lines.get(id)
    if (have) return have
    const { w, h } = sizeOf(seq), all = groups(seq), video = all.find((g) => g.tag === 'VideoTrackGroup'), audio = all.find((g) => g.tag === 'AudioTrackGroup')
    const t: Timeline = { id, name: said(seq, 'Name', 'Sequence'), width: w, height: h, fps: TICK * 1000 / count(video, 'TrackGroup/FrameRate', (TICK * 1000) / 30), length: 0, pieces: [], sounds: [], marks: [], captions: [] }
    lines.set(id, t)
    if (reading.has(id)) return t
    reading.add(id)
    refs(video, 'TrackGroup/Tracks/Track').forEach((track, i) => t.pieces.push(...pieces(track, i, false, w, h)))
    refs(audio, 'TrackGroup/Tracks/Track').forEach((track, i) => {
      const list = pieces(track, i, true, w, h), chain = refs(ref(track, 'AudioTrack/ComponentOwner/Components') ?? ref(track, 'ComponentOwner/Components'), 'ComponentChain/Components/Component')
      const fader = params(chain.find((c) => c.tag === 'AudioFader')), volume = num(fader, 'i0', 1), side = params(ref(track, 'AudioTrack/Panner'))
      for (const p of list) {
        if (volume !== 1 && typeof volume === 'number') p.gain = map(p.gain, (v) => v * volume)
        if (at(num(fader, 'i1', 0))) p.hidden = true
        const balance = at(num(side, 'i0', 0.5))
        if (balance !== 0.5) p.pan = Math.max(-1, Math.min(1, balance * 2 - 1))
      }
      if (typeof volume !== 'number') notes.push(`Volume movement of audio track ${i + 1} in “${t.name}” is left out.`)
      t.sounds.push(...list)
    })
    for (const m of refs(ref(seq, 'MarkerOwner/Markers'), 'Markers/Marker').length ? refs(ref(seq, 'MarkerOwner/Markers'), 'Markers/Marker') : kids(ref(seq, 'MarkerOwner/Markers'), 'Markers/Marker').map((k) => goto(kid(k, 'Second'))))
      try {
        const d = JSON.parse(said(m, 'DVAMarker') || '{}').DVAMarker
        if (d) t.marks.push({ at: ms(Number(d.mStartTime?.ticks ?? 0)), label: String(d.mName || d.mComment || '').slice(0, 80) })
      } catch {
        // A marker nobody can read is no reason to stop.
      }
    for (const g of all) if (g.tag === 'DataTrackGroup') for (const track of refs(g, 'TrackGroup/Tracks/Track')) t.captions.push(...captions(track))
    t.length = Math.max(1, ...t.pieces.map((p) => p.end), ...t.sounds.map((p) => p.end), ...t.captions.map((c) => c.to))
    return t
  }
  function captions(track: El): Timeline['captions'] {
    const out: Timeline['captions'] = [], inner = kid(track, 'ClipTrack') ?? kid(track, 'DataClipTrack/ClipTrack')
    for (const item of refs(inner, 'ClipItems/TrackItems/TrackItem')) {
      const own = kid(item, 'ClipTrackItem') ?? kid(item, 'DataClipTrackItem/ClipTrackItem') ?? item, start = ms(count(own, 'TrackItem/Start')), end = ms(count(own, 'TrackItem/End'))
      const texts: Words[] = []
      for (const block of refs(item, 'BlockVector/BlockVectorItem')) {
        const w = textOf(bytesOf(said(block, 'FormattedTextData')))
        if (w?.text.trim()) texts.push(w)
      }
      if (texts.length && end > start) out.push({ from: start, to: end, words: { ...texts[0], text: texts.map((w) => w.text).join('\n') } })
    }
    return out
  }

  /** An effect preset as a timeline with one picture that has its effects. */
  function preset(item: El) {
    const data = goto(kid(item, 'TreeItemBase/Data')), list = refs(data, 'FilterPresets/FilterPreset')
    if (data?.tag !== 'FilterPresetItem' || !list.length) return
    const W = 1920, H = 1080, place = stand(W, H), effects: Effect[] = [], masks: Mask[] = [], start = ms(count(list[0], 'AnchorInPoint')), length = Math.max(1, ms(count(list[0], 'AnchorOutPoint')) - start), name = said(item, 'TreeItemBase/Name', 'Preset')
    let blend = 'normal', heard = false
    for (const f of list) {
      const c = ref(f, 'Component'), match = c ? matchOf(c) : ''
      if (!c) continue
      const p = params(c)
      if (match === 'ADBE Motion') {
        const pos = pair(p, 1, W, H), anchor = pair(p, 6, W, H), crop = { l: num(p, 8, 0), t: num(p, 9, 0), r: num(p, 10, 0), b: num(p, 11, 0) }
        Object.assign(place, { x: pos.x, y: pos.y, ax: anchor.x, ay: anchor.y, sy: num(p, 2, 100), turn: num(p, 5, 0) })
        place.sx = at(num(p, 4, 1)) ? place.sy : num(p, 3, 100)
        if (Object.values(crop).some((v) => v !== 0)) place.crop = crop
      } else if (match === 'ADBE Opacity') {
        place.alpha = num(p, 1, 100)
        blend = BLEND[at(num(p, 3, 0))] ?? 'normal'
        masks.push(...masksOf(c, W, H))
      } else {
        if (c.tag === 'AudioFilterComponent') heard = true
        effects.push({ match: match || said(f, 'FilterMatchName').replace(/^AE\./, ''), name: said(c, 'Component/DisplayName') || said(c, 'AudioComponent/Component/DisplayName') || match || 'Effect', on: said(c, 'Component/Bypass') !== 'true', p, masks: heard ? [] : masksOf(c, W, H) })
      }
    }
    const piece: Piece = { id: 'p' + ++made, name, what: { kind: 'solid', color: '#808080', w: W, h: H }, track: 0, start: 0, end: length, from: 0, speed: 1, place, blend, effects, masks, gain: 1, pan: 0, loud: heard, hidden: false }
    if (start) shiftBy(piece, start)
    const id = 'preset ' + made, type = count(list[0], 'Type')
    lines.set(id, { id, name, width: W, height: H, fps: 30, length, pieces: [piece], sounds: [], marks: [], captions: [], ...(type === 0 ? { fit: 'stretch' as const } : type === 2 ? { fit: 'end' as const } : {}) })
  }
  const sequences = all('Sequence')
  if (!sequences.length) all('TreeItem').forEach(preset)
  sequences.forEach(line)
  // Sequences that lie in others are offered after the ones that hold everything.
  const inside = new Set([...lines.values()].flatMap((l) => [...l.pieces, ...l.sounds].map((p) => (p.what.kind === 'line' ? p.what.id : ''))))
  const order = [...lines.values()].filter((l) => l.pieces.length || l.sounds.length).sort((a, b) => Number(inside.has(a.id)) - Number(inside.has(b.id)) || b.pieces.length + b.sounds.length - a.pieces.length - a.sounds.length).map((l) => l.id)
  const version = kid(top, 'Project')?.a.Version ?? all('Project')[0]?.a.Version
  return { app: 'Premiere Pro', name: name.replace(/\.(prproj|prfpset)$/i, ''), media, lines, order, notes: version ? notes : notes }
}
