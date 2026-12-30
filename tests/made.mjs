// Writes a project file by hand, for what no button makes yet.
import { createHash } from 'node:crypto'
import { deflateSync, gzipSync } from 'node:zlib'
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
export async function zipped(dir, name, { assets = [], clips = [], studio = {}, textCues = [], plugins = {} }) {
  const at = join(dir, name + '-files')
  mkdirSync(join(at, 'media'), { recursive: true })
  const list = assets.map(({ file, ...a }) => {
    const bytes = readFileSync(file), path = 'media/' + a.id
    copyFileSync(file, join(at, path))
    return { ...a, name: basename(file), path, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') }
  })
  const base = { version: 1, tracks: [], visual: 'off', blur: 0, captions: true, karaoke: false, styles: [], locked: [], hidden: [] }
  writeFileSync(join(at, 'project.json'), JSON.stringify({ schemaVersion: 1, projectId: name, revision: 0, title: name, assets: list, clips, textCues, exportSettings: {}, plugins: { ...plugins, studio: { ...base, ...studio } } }))
  const out = join(dir, name + '.monocut')
  execFileSync('zip', ['-q', '-0', '-X', out, 'project.json', ...list.map((a) => a.path)], { cwd: at })
  return out
}

const TICK = 254016000
/** Effect presets of Premiere Pro: a name, how it is laid onto a clip (0 stretched, 1 from its start, 2 to its end), seconds and components. */
export function premierePresets(list) {
  const out = []
  let id = 10
  const add = (tag, inner) => (out.push(`<${tag} ObjectID="${++id}">${inner}</${tag}>`), id)
  for (const { name, type = 0, seconds = 1, parts } of list) {
    const from = 3600 * 1000 * TICK
    const filters = parts.map(({ match, p }) => {
      const params = Object.entries(p).map(([n, v]) => {
        const keys = Array.isArray(v) ? v.map(([t, x]) => `${from + t * 1000 * TICK},${x},0,0,0,0.1667,0,0.1667;`).join('') : ''
        return add('VideoComponentParam', `<ParameterID>${n}</ParameterID><IsTimeVarying>${!!keys}</IsTimeVarying><Keyframes>${keys}</Keyframes><StartKeyframe>-91445760000000000,${keys ? v[0][1] : v},0,0,0,0,0,0</StartKeyframe>`)
      })
      const c = add('VideoFilterComponent', `<Component><DisplayName>${match.replace(/^\w+\.ADBE /, '')}</DisplayName><Params>${params.map((n, i) => `<Param Index="${i}" ObjectRef="${n}"/>`).join('')}</Params></Component><MatchName>${match}</MatchName>`)
      return add('FilterPreset', `<Type>${type}</Type><Component ObjectRef="${c}"/><AnchorInPoint>${from}</AnchorInPoint><AnchorOutPoint>${from + seconds * 1000 * TICK}</AnchorOutPoint>`)
    })
    const data = add('FilterPresetItem', `<FilterPresets>${filters.map((n, i) => `<FilterPreset Index="${i}" ObjectRef="${n}"/>`).join('')}</FilterPresets>`)
    add('TreeItem', `<TreeItemBase><Name>${name}</Name><Data ObjectRef="${data}"/></TreeItemBase>`)
  }
  return `<?xml version="1.0"?><PremiereData Version="3">${out.join('')}</PremiereData>`
}
/**
 * A small project the way Premiere writes one: a flat list of objects that point at each other.
 * `lines`: [{ name, w, h, fps, video: [[item]], audio: [[item]] }]. An item has start and end, `media` or `line`,
 * from, speed, motion, opacity, effects: [{ match, name, p }], head and tail: { match, name, length, before }.
 */
export function premiere(lines, media) {
  const out = []
  let last = 0
  const put = (tag, inner, uid) => {
    const id = uid ?? ++last
    out.push(`<${tag} ${uid ? 'ObjectUID' : 'ObjectID'}="${id}" ClassID="0" Version="1">${inner}</${tag}>`)
    return uid ? `ObjectURef="${id}"` : `ObjectRef="${id}"`
  }
  const tick = (ms) => Math.round(ms * TICK)
  const value = (v) => (Array.isArray(v) ? v.join(':') : /^#/.test(v) ? String([1, 3, 5].reduce((n, i) => (n << 16n) | (BigInt(parseInt(v.slice(i, i + 2), 16)) << 8n), 255n << 8n)) : String(v))
  // A value on its own, or keys as [milliseconds, value] with straight lines between them.
  const param = (id, v, i) => {
    const keys = Array.isArray(v) && Array.isArray(v[0]) ? v : undefined
    return `<Param Index="${i}" ${put('VideoComponentParam', `<Name/><ParameterID>${id}</ParameterID><IsTimeVarying>${!!keys}</IsTimeVarying><StartKeyframe>-91445760000000000,${value(keys ? keys[0][1] : v)},0,0,0,0,0,0</StartKeyframe>${keys ? `<Keyframes>${keys.map(([t, q]) => `${tick(t)},${value(q)},0,0,0,0,0,0;`).join('')}</Keyframes>` : ''}`)}/>`
  }
  const effect = ({ match, name = match, p = {} }, tag = 'VideoFilterComponent') => put(tag, `<Component Version="1"><Params Version="1">${Object.entries(p).map(([id, v], i) => param(id, v, i)).join('')}</Params><DisplayName>${name}</DisplayName></Component><MatchName>AE.${match}</MatchName>`)
  const files = Object.fromEntries(Object.entries(media).map(([id, m]) => {
    const picture = m.w && put('VideoStream', `<FrameRect>0,0,${m.w},${m.h}</FrameRect><Duration>${tick(m.length ?? 3600000)}</Duration><IsStill>${!m.length}</IsStill>`), sound = m.sound && put('AudioStream', `<Duration>${tick(m.length)}</Duration>`)
    return [id, put('Media', `<FilePath>C:\\Films\\${m.name}</FilePath><Title>${m.name}</Title>${picture ? `<VideoStream ${picture}/>` : ''}${sound ? `<AudioStream ${sound}/>` : ''}`, 'media-' + id)]
  }))
  const join = (j, at) => put('VideoTransitionTrackItem', `<TransitionTrackItem Version="1"><TrackItem Version="1"><Start>${tick(at - j.length * j.before)}</Start><End>${tick(at + j.length * (1 - j.before))}</End></TrackItem><Alignment>${tick(j.length * j.before)}</Alignment><DisplayName>${j.name}</DisplayName><MatchName>${j.match}</MatchName></TransitionTrackItem>`)
  const item = (o, sound) => {
    const kind = sound ? 'Audio' : 'Video'
    const source = o.line ? put(kind + 'SequenceSource', `<SequenceSource Version="1"><Sequence ObjectURef="line-${o.line}"/></SequenceSource>`) : put(kind + 'MediaSource', `<MediaSource Version="1"><Media ${files[o.media]}/></MediaSource>`)
    const from = o.from ?? 0, speed = o.speed ?? 1
    const clip = put(kind + 'Clip', `<Clip Version="1"><Source ${source}/><InPoint>${tick(from)}</InPoint><OutPoint>${tick(from + (o.end - o.start) * speed)}</OutPoint><PlaybackSpeed>${speed}</PlaybackSpeed></Clip>`)
    const sub = put('SubClip', `<Clip ${clip}/><Name>${o.name ?? media[o.media]?.name ?? o.line}</Name>`)
    const chain = sound ? [] : [effect({ match: 'ADBE Motion', p: { 1: [0.5, 0.5], 2: 100, 4: 'true', 5: 0, 6: [0.5, 0.5], ...o.motion } }), effect({ match: 'ADBE Opacity', p: { 1: o.opacity ?? 100, 3: o.blend ?? 0 } }), ...(o.effects ?? []).map((e) => effect(e))]
    const parts = put(kind + 'ComponentChain', `<ComponentChain Version="1"><Components Version="1">${chain.map((c, i) => `<Component Index="${i}" ${c}/>`).join('')}</Components></ComponentChain>`)
    return put(kind + 'ClipTrackItem', `<ClipTrackItem Version="1"><ComponentOwner Version="1"><Components ${parts}/></ComponentOwner><TrackItem Version="1"><Start>${tick(o.start)}</Start><End>${tick(o.end)}</End></TrackItem><SubClip ${sub}/>${o.head ? `<HeadTransition ${join(o.head, o.start)}/>` : ''}${o.tail ? `<TailTransition ${join(o.tail, o.end)}/>` : ''}</ClipTrackItem>`)
  }
  for (const [n, l] of lines.entries()) {
    const track = (list, sound, i) => put(sound ? 'AudioClipTrack' : 'VideoClipTrack', `<ClipTrack Version="1"><Track Version="1"/><ClipItems Version="1"><TrackItems Version="1">${list.map((o, k) => `<TrackItem Index="${k}" ${item(o, sound)}/>`).join('')}</TrackItems></ClipItems></ClipTrack>`, `track-${n}-${sound ? 'a' : 'v'}${i}`)
    const group = (tracks, sound) => put(sound ? 'AudioTrackGroup' : 'VideoTrackGroup', `<TrackGroup Version="1"><Tracks Version="1">${(tracks ?? []).map((list, i) => `<Track Index="${i}" ${track(list, sound, i)}/>`).join('')}</Tracks><FrameRate>${tick(1000 / l.fps)}</FrameRate></TrackGroup>${sound ? '' : `<FrameRect>0,0,${l.w},${l.h}</FrameRect>`}`)
    put('Sequence', `<TrackGroups Version="1"><TrackGroup Version="1" Index="0"><First>0</First><Second ${group(l.video, false)}/></TrackGroup><TrackGroup Version="1" Index="1"><First>1</First><Second ${group(l.audio, true)}/></TrackGroup></TrackGroups><Name>${l.name}</Name>`, 'line-' + l.name)
  }
  return gzipSync(`<?xml version="1.0" encoding="UTF-8" ?>\n<PremiereData Version="3">${out.join('\n')}</PremiereData>`)
}

const letters = new TextEncoder()
const bytes = (size, write) => {
  const b = Buffer.alloc(size)
  write(b)
  return b
}
const chunk = (id, data) => Buffer.concat([Buffer.from(id), bytes(4, (b) => b.writeUInt32BE(data.length)), data, Buffer.alloc(data.length & 1)])
const said = (id, text) => chunk(id, Buffer.from(letters.encode(text)))
const box = (kind, ...kids) => chunk('LIST', Buffer.concat([Buffer.from(kind), ...kids]))
const named = (match) => chunk('tdmn', bytes(40, (b) => b.write(match)))
/**
 * A small project the way After Effects writes one: chunks inside of chunks, and groups of properties by their name.
 * `items`: { id, comp, w, h, fps, seconds, layers }, { id, solid, color, w, h } or { id, file, w, h, seconds }.
 * A layer, from the top: { id, name, kind, source, in, out, start, stretch, flags, parent, matte, by, props }. `props` are
 * pairs of a name and what it holds: a number, several, { v, keys: [[seconds, value, "ease" or "hold"]], script }, more
 * pairs, { effect, name, p, names }, { line } or { words }.
 */
/** An animation preset: settings with the ways of names that lead to them. */
export const animationPreset = (ways, w = 1280, h = 720, fps = 30) => afterEffects({ ways, w, h, fps })
export function afterEffects(items) {
  const share = (b, at, v) => (b.writeInt32BE(Math.round(v * 24000), at), b.writeUInt32BE(24000, at + 4))
  const property = (spec) => {
    const { v, keys = [], script, joined = keys.length > 0 && Array.isArray(keys[0][1]), layer } = typeof spec === 'object' && !Array.isArray(spec) ? spec : { v: spec }
    const row = (x) => (Array.isArray(x) ? x : [x]), dims = row(v ?? keys[0]?.[1] ?? 0).length, size = joined ? 0x38 + dims * 24 : 8 + dims * 40
    const parts = [chunk('tdsb', bytes(4, (b) => b.writeUInt32BE(1))), chunk('tdb4', bytes(124, (b) => {
      b.writeUInt16BE(dims, 2)
      b.writeUInt16BE(joined ? 2 | 8 : 0, 4)
      b.writeUInt32BE(600, 12)
      for (let i = 0; i < 4; i++) b.writeDoubleBE(1, 0x18 + i * 8)
    }))]
    if (layer) parts.push(chunk('tdpi', bytes(4, (b) => b.writeInt32BE(layer))))
    if (!keys.length) parts.push(chunk('cdat', bytes(dims * 8, (b) => row(v).forEach((n, i) => b.writeDoubleBE(n, i * 8)))))
    else
      parts.push(box('list', chunk('lhd3', bytes(52, (b) => (b.writeUInt32BE(keys.length, 8), b.writeUInt32BE(size, 16)))), chunk('ldat', Buffer.concat(keys.map(([t, value, how]) => bytes(size, (b) => {
        const kind = how === 'hold' ? 3 : how === 'ease' ? 2 : 1
        b.writeInt32BE(Math.round(t * 600), 0)
        b.writeUInt8(kind === 3 ? 1 : kind, 4)
        b.writeUInt8(kind, 5)
        // Speed nothing, over a third of the time.
        for (let i = 0; i < (joined ? 1 : dims); i++) for (const at of joined ? [0x20, 0x30] : [8 + (dims * 2 + i) * 8, 8 + (dims * 4 + i) * 8]) b.writeDoubleBE(1 / 3, at)
        row(value).forEach((n, i) => b.writeDoubleBE(n, (joined ? 0x38 : 8) + i * 8))
      }))))))
    if (script) parts.push(said('Utf8', script))
    return box('tdbs', ...parts)
  }
  const effects = new Map()
  const holds = (match, v) => {
    if (v?.effect) {
      // Its settings are only described the first time.
      const first = !effects.has(v.effect), id = (n) => `${v.effect}-${String(n).padStart(4, '0')}`, list = Object.entries(v.p ?? {})
      effects.set(v.effect, true)
      const about = (type, name = '') => chunk('pard', bytes(0x94, (b) => (b.writeUInt32BE(type, 0x0c), b.write(name, 0x10))))
      return box('sspc', chunk('fnam', said('Utf8', v.name ?? v.effect)), ...(first ? [box('parT', ...list.flatMap(([n, x]) => [named(id(n)), about(Array.isArray(x) && x.length === 4 ? 5 : 10, v.names?.[n])]))] : []), group(list.map(([n, x]) => [id(n), x])))
    }
    if (v?.line) {
      // Points in shares of the layer, with their handles on themselves.
      const flat = v.line.flatMap((p, i) => [p, p, v.line[(i + 1) % v.line.length]].flat())
      return box('om-s', property(0), box('omks', box('shap', chunk('shph', bytes(24, () => {})), box('list', chunk('lhd3', Buffer.alloc(52)), chunk('ldat', bytes(flat.length * 4, (b) => flat.forEach((n, i) => b.writeFloatBE(n, i * 4))))))))
    }
    if (v?.words) return box('btds', property(0), chunk('LIST', Buffer.from(`btdk<</0<</1<</0[<</0<</0<</0(${v.font})>>>>>>]>>>>/1<</1[<</0<</0(${v.words})/5<</0[<</0<</0<</5<</0 2>>>>>>>>]>>/6<</0[<</0<</0<</6<</0 0/1 ${v.size}/53<</0<</1[1 1 1 1]>>>>>>>>>>>>]>>>>>>]>>>>`)))
    return Array.isArray(v?.[0]) || (Array.isArray(v) && !v.length) ? group(v) : property(v)
  }
  const group = (pairs) => box('tdgp', chunk('tdsb', bytes(4, (b) => b.writeUInt32BE(1))), ...pairs.flatMap(([match, v]) => [named(match), ...(match === 'ADBE Mask Atom' ? [chunk('mkif', bytes(8, (b) => b.writeUInt32BE(1, 4)))] : []), holds(match, v)]), named('ADBE Group End'))
  const layer = (l) => {
    const f = l.flags ?? {}, bits = (...list) => list.reduce((n, on, i) => n | (on ? 1 << i : 0), 0)
    return box('Layr', chunk('ldta', bytes(0xa4, (b) => {
      b.writeUInt32BE(l.id, 0)
      b.writeInt32BE(Math.round((l.stretch ?? 1) * 100), 0x08)
      b.writeUInt32BE(100, 0x6c)
      share(b, 0x0c, l.start ?? 0)
      share(b, 0x14, l.in ?? 0)
      share(b, 0x1c, l.out)
      b.writeUInt8(bits(false, f.guide), 0x25)
      b.writeUInt8(bits(f.follow, f.adjust, f.space, f.solo, false, f.toCamera, f.twoNodes, f.none), 0x26)
      b.writeUInt8(bits(!f.hidden, true, true), 0x27)
      b.writeUInt32BE(l.source ?? 0, 0x28)
      b.writeUInt8(l.blend ?? 2, 0x63)
      b.writeUInt8(l.matte ?? 0, 0x6b)
      b.writeUInt8(['av', 'light', 'camera', 'text', 'shape'].indexOf(l.kind ?? 'av'), 0x83)
      b.writeUInt32BE(l.parent ?? 0, 0x84)
      b.writeUInt32BE(l.by ?? 0, 0xa0)
    })), said('Utf8', l.name), group(l.props ?? []))
  }
  const item = (o) => {
    const head = chunk('idta', bytes(84, (b) => (b.writeUInt16BE(o.comp ? 4 : 7, 0), b.writeUInt32BE(o.id, 0x10))))
    if (o.comp)
      return box('Item', head, said('Utf8', o.comp), chunk('cdta', bytes(204, (b) => {
        share(b, 0x2c, o.seconds)
        b.writeUInt16BE(o.w, 0x8c)
        b.writeUInt16BE(o.h, 0x8e)
        b.writeUInt32BE(1, 0x90)
        b.writeUInt32BE(1, 0x94)
        b.writeUInt32BE(o.fps * 65536, 0x9c)
      })), ...o.layers.map(layer))
    const size = bytes(0x104, (b) => {
      if (o.solid) b.write('Soli', 0x16)
      b.writeUInt32BE(o.w, 0x1e)
      b.writeUInt32BE(o.h, 0x22)
      share(b, 0x26, o.seconds ?? 0)
      b.writeUInt32BE((o.fps ?? 0) * 65536, 0x3a)
      b.writeUInt32BE(1, 0x88)
      b.writeUInt32BE(1, 0x8c)
      b.writeInt32BE(-1, 0xc0)
    })
    if (o.solid) return box('Item', head, said('Utf8', o.solid), box('Pin ', chunk('sspc', size), chunk('opti', bytes(0x1a + 256, (b) => (b.write('Soli'), [1, 3, 5].forEach((at, i) => b.writeFloatBE(parseInt(o.color.slice(at, at + 2), 16) / 255, 0x0e + i * 4)), b.write(o.solid, 0x1a))))))
    return box('Item', head, said('Utf8', ''), box('Pin ', chunk('sspc', size), chunk('opti', Buffer.alloc(16)), box('Als2', said('alas', JSON.stringify({ fullpath: 'C:\\Films\\' + o.file })))))
  }
  if (items.ways) {
    // A preset: first every way of names to a setting, then the settings in the same order.
    const way = (list) => box('tdsp', chunk('tdot', bytes(4, () => {})), chunk('tdpl', bytes(4, (b) => b.writeUInt32BE(list.length))), ...list.map((match) => box('tdsi', chunk('tdix', bytes(4, (b) => b.writeInt32BE(0))), named(match))))
    const head = chunk('beso', bytes(56, (b) => (b.writeUInt32BE(items.fps * 65536, 0x10), b.writeUInt16BE(items.w, 0x1c), b.writeUInt16BE(items.h, 0x1e))))
    const all = Buffer.concat([Buffer.from('FaFX'), chunk('head', Buffer.alloc(16)), box('besc', head, ...items.ways.flatMap(([list]) => [way(list), said('tdsn', '')]), way(['ADBE End of path sentinel']), ...items.ways.map(([list, v]) => holds(list[list.length - 1], v)))])
    return Buffer.concat([Buffer.from('RIFX'), bytes(4, (b) => b.writeUInt32BE(all.length)), all])
  }
  const inner = Buffer.concat([Buffer.from('Egg!'), box('Fold', ...items.map(item))])
  return Buffer.concat([Buffer.from('RIFX'), bytes(4, (b) => b.writeUInt32BE(inner.length)), inner])
}

/** Numbered fields, as Resolve keeps nearly everything: [number, value]. Bytes and lists of fields are nested, `{ whole }` is a number without a point. */
const count7 = (n) => (n < 128 ? [n] : [(n % 128) + 128, ...count7(Math.floor(n / 128))])
export const fields = (...list) => Buffer.concat(list.flatMap(([n, v]) => {
  if (v === undefined) return []
  if (typeof v === 'object' && 'whole' in v) return [Buffer.from([...count7(n * 8), ...count7(v.whole)])]
  if (typeof v === 'object' && 'float' in v) return [Buffer.from(count7(n * 8 + 5)), bytes(4, (b) => b.writeFloatLE(v.float))]
  if (typeof v === 'number') return [Buffer.from(count7(n * 8 + 1)), bytes(8, (b) => b.writeDoubleLE(v))]
  const data = Buffer.isBuffer(v) ? v : typeof v === 'string' ? Buffer.from(v) : fields(...v)
  return [Buffer.from([...count7(n * 8 + 2), ...count7(data.length)]), data]
}))
const wide = (text) => Buffer.from(text, 'utf16le').swap16()
/** A table with names: numbers, texts and bytes. */
const named2 = (o) => Buffer.concat([bytes(8, (b) => (b.writeUInt32BE(1, 0), b.writeUInt32BE(Object.keys(o).length, 4))), ...Object.entries(o).flatMap(([k, v]) => {
  const key = wide(k), kind = Buffer.isBuffer(v) ? 12 : Array.isArray(v) ? 11 : typeof v === 'string' ? 10 : typeof v === 'object' ? 6 : 2, body = kind === 12 ? v : kind === 10 ? wide(v) : undefined
  return [bytes(4, (b) => b.writeUInt32BE(key.length)), key, bytes(5, (b) => b.writeUInt32BE(kind)), body ? Buffer.concat([bytes(4, (b) => b.writeUInt32BE(body.length)), body]) : kind === 6 ? bytes(8, (b) => b.writeDoubleBE(v.real)) : bytes(4, (b) => b.writeInt32BE(kind === 11 ? 0 : v))]
})])
const twice = (a, b) => bytes(16, (x) => (x.writeDoubleLE(a, 0), x.writeDoubleLE(b, 8))), sized = (w, h) => bytes(16, (x) => (x.writeBigUInt64BE(BigInt(w), 0), x.writeBigUInt64BE(BigInt(h), 8)))
/** Bytes in one block of the packer that Resolve uses, without packing them. */
const zstd = (data) => Buffer.concat([Buffer.from([0x28, 0xb5, 0x2f, 0xfd, 0xa0]), bytes(4, (b) => b.writeUInt32LE(data.length)), bytes(3, (b) => b.writeUIntLE(data.length * 8 + 1, 0, 3)), data])
const block = (data, packed) => { const own = Buffer.concat([Buffer.from([packed ? 0x81 : 0x80]), packed ? zstd(data) : data]); return Buffer.concat([bytes(8, (b) => (b.writeUInt32BE(2, 0), b.writeUInt32BE(own.length, 4))), own]) }
const zlibbed = (data) => Buffer.concat([bytes(4, (b) => b.writeUInt32BE(data.length)), deflateSync(data)])
/** Settings of an item: { kind: { number: value } }. A value is a number, `{ choice }`, `{ on }`, `{ pair }`, `{ color }`, `{ text }` or `{ keys: [[frame, value]] }`. */
const settings2 = (o) => block(fields(...Object.entries(o).map(([kind, list]) => [1, [[1, { whole: Number(kind) }], ...Object.entries(list).map(([id, v]) => {
  if (v.keys) return [9, [[1, { whole: Number(id) }], [10, Buffer.concat([bytes(4, (b) => b.writeInt32BE(-16 * v.keys.length)), ...v.keys.map(([f, x]) => bytes(16, (b) => (b.writeUInt32LE(f, 0), b.writeDoubleLE(x, 8))))])]]]
  const c = v.color, plain = typeof v === 'number' ? [2, v] : v.choice !== undefined ? [4, { whole: v.choice }] : v.on !== undefined ? [5, { whole: Number(v.on) }] : v.pair ? [7, bytes(16, (b) => (b.writeDoubleBE(v.pair[0], 0), b.writeDoubleBE(v.pair[1], 8)))] : c ? [6, Buffer.from([1, 255, 255, ...[1, 3, 5].flatMap((i) => [parseInt(c.slice(i, i + 2), 16), parseInt(c.slice(i, i + 2), 16)]), 0, 0])] : [3, v.text]
  return [9, [[1, { whole: Number(id) }], [3, [[1, [plain]]]]]]
})]])), true)
/** A grade of one node: { id of a setting: value }, or a list of [frame, settings] when it moves. `plug` is a plug-in on that node: { id, p }. */
const grade = (own, w, h) => {
  const { plug, ...only } = Array.isArray(own) ? {} : own, states = Array.isArray(own) ? own : [[0, only]], value = (v) => (typeof v === 'string' ? [5, v] : [2, v])
  return Buffer.concat([Buffer.from([0x81]), zstd(fields([1, [
    [3, [[1, { whole: w }], [2, { whole: h }]]], [7, [[1, { whole: 1 }], [7, { whole: 1 }], [8, { whole: 44 }], [9, [[1, [[1, { whole: 1 }], ...states.map(([f, p]) => [6, [[1, { whole: f * 2 }], [2, Object.entries(p).map(([id, v]) => [3, [[1, { whole: parseInt(id, 16) }], [2, [typeof v === 'string' ? [5, v] : [2, { float: v }]]]]])]]])]]]], ...(plug ? [[10, [[1, [[2, [[21, [[2, plug.id], ...Object.entries(plug.p).map(([k, v]) => [5, [[1, k], [2, [value(v)]]]])]]]]]]]]] : [])]], [10, [[3, [[4, { whole: 1 }]]]]],
  ]]))])
}
/** A still of the gallery with its grade. */
export const gradeStill = (label, own, w = 1920, h = 1080) => `<?xml version="1.0"?><Gallery::GyStill DbId="s"><Label>${label}</Label><pClipFullVer><ListMgt::LmVersion DbId="v"><HasCorrection>true</HasCorrection><Body>${grade(own, w, h).toString('hex')}</Body></ListMgt::LmVersion></pClipFullVer></Gallery::GyStill>`
/**
 * The files of a small project the way DaVinci Resolve writes one. `media`: [{ id, file, w, h, fps, frames, sound }].
 * `lines`: [{ id, name, w, h, fps, hour, compound, video, audio, words, marks, grade, levels }], where a track is a list of items or
 * { off, items }. An item has start and frames, and media, line, kind, set, comp, grade, map, in, off or join (a transition).
 */
export function resolve({ name, media = [], lines }) {
  const el = (tag, ...inside) => `<${tag}>${inside.join('')}</${tag}>`, own = (tag, id, ...inside) => `<${tag} DbId="${id}">${inside.join('')}</${tag}>`, hex = (tag, b) => (b ? el(tag, b.toString('hex')) : `<${tag}/>`), safe = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
  const files = new Map(), graded = (g, id, w, h) => (g ? el('pLmVerTable', own('ListMgt::LmVersionTable', id + '-v', el('pActive', id + '-1'), el('Locals', el('Element', own('ListMgt::LmVersion', id + '-1', el('HasCorrection', 'true'), hex('Body', grade(g, w, h))))))) : '')
  let made = 0
  const item = (l, base) => (o) => {
    const id = 'item-' + ++made, m = media.find((x) => x.id === o.media), tag = o.join ? 'Sm2TiTransition' : o.audio ? 'Sm2TiAudioClip' : m || o.line || o.comp ? 'Sm2TiVideoClip' : 'Sm2TiGenerator'
    const comp = o.comp && el('CompositionTable', own('Sm2TiCompositionTable', id + '-c', hex('CompositionBA', zlibbed(named2({ count: 1, '0_name': 'Composition 1', '0_mediaIdList': [], '0_data': Buffer.concat([Buffer.from('Composition { CurrentTime = 0, Compressed = true, }'), deflateSync(Buffer.from(o.comp))]) }))), el('ActiveCompositionIdx', 0)))
    return el('Element', own(tag, id, el('PrettyType', o.kind ?? ''), el('Name', safe(o.name ?? m?.file ?? o.kind ?? '')), el('Start', base + o.start), el('Duration', o.frames), el('Flags', o.off ? 2 : 0), hex('EffectFiltersBA', o.set && settings2(o.set)), o.angle ? hex('FieldsBlob', block(fields([1, [[3, o.angle]]]))) : '', el('In', o.in ?? ''), el('MediaRef', o.media ?? o.line ?? ''), m ? el('MediaFilePath', '/Films/' + m.file) : '', hex('MediaTimemapBA', o.map && (Array.isArray(o.map[0]) ? named2({ XMax: { real: o.map[o.map.length - 1][0] }, KeyframesBA: Buffer.concat([Buffer.from([0x80]), fields([2, o.map[0][1]], ...o.map.slice(1).map(([x, y, ...ease]) => [1, [[1, x], [2, y], ...(ease.length ? [[3, Buffer.concat(ease.map((n) => bytes(8, (b) => b.writeDoubleLE(n))))]] : [])]]))]) }) : Buffer.concat([Buffer.from([2]), ...o.map.map((n) => bytes(8, (b) => b.writeDoubleBE(n)))]))), comp ?? '', graded(o.grade, id, l.w, l.h)))
  }
  const sequence = (l) => own('Sm2Sequence', 'seq-' + l.id, hex('FieldsBlob', named2({ Thumbnail: '', ...(l.levels && { FLStudioModelBA: zlibbed(mixed(l.levels)) }) })), hex('MediaExtents', twice(l.compound ? 0 : 3600, 10)), hex('FrameRate', twice(l.fps, 0)), hex('Resolution', sized(l.w, l.h)), graded(l.grade, 'seq-' + l.id, l.w, l.h))
  files.set('project.xml', '<?xml version="1.0" encoding="UTF-8"?>' + own('SM_Project', 'p', el('ProjectName', safe(name)), el('LockableBlobMap', own('Sm2LockableBlobMap', 'b', el('LocableBlobSet', ...lines.filter((l) => l.marks).map((l) => el('Element', own('Sm2SequenceLockableBlob', 'b' + l.id, hex('FieldsBlob', named2({ BlobData: Buffer.concat([bytes(4, (b) => b.writeUInt32BE(0x2711)), block(fields([2, l.marks.map(([f, text]) => [2, [[1, [[1, { whole: f * 2 }]]], [2, Buffer.concat([Buffer.alloc(8), fields([1, [[4, text]]])])]]])])).subarray(4)]) })), el('BlobOwner', 'seq-' + l.id)))))))))
  files.set('MediaPool/Master/MpFolder.xml', own('Sm2MpFolder', 'f', el('Name', 'Master'), el('MediaVec', ...media.map((m) => {
    const clip = hex('Clip', block(fields([1, '/Films'], [2, m.file]), true)), sound = m.sound && el('EmbeddedAudioVec', el('Element', own('BtAudioInfo', m.id + '-a', clip, hex('TracksBA', named2({ 0: named2({ Duration: m.sound * 48000, SampleRate: 48000 }) })))))
    return el('Element', own(m.w ? 'Sm2MpVideoClip' : 'Sm2MpAudioClip', m.id, el('Name', m.file), m.w ? el('Video', own('BtVideoInfo', m.id + '-v', clip, hex('Time', named2({ NumFrames: m.frames, FrameRate: twice(m.fps, 0) })), hex('Geometry', named2({ Resolution: sized(m.w, m.h) })))) : '', sound || ''))
  }), ...lines.map((l) => el('Element', l.compound ? own(l.compound === 'cameras' ? 'Sm2MpMulticamClip' : 'Sm2MpCompoundClip', l.id, el('Name', l.name), el('Sequence', sequence(l))) : own('Sm2MpTimelineClip', l.id, el('Name', l.name), el('TimelineSharedHandle', own('Sm2Timeline', 't' + l.id, el('Name', l.name), el('Sequence', sequence(l))))))))))
  for (const l of lines) {
    const base = l.compound ? 0 : Math.round(l.fps) * 3600, track = (type, audio) => (t) => { const { items = t, off, angle } = Array.isArray(t) ? {} : t; return el('Element', own('Sm2TiTrack', 'track-' + ++made, hex('FieldsBlob', named2({ NumLayers: 0, ...(angle && { AngleId: angle }) })), el('Type', type), el('Flags', off ? 2 : 0), el('Sequence', 'seq-' + l.id), el('Items', ...items.map((o) => ({ ...o, audio })).map(item(l, base))))) }
    files.set(`SeqContainer/${l.id}.xml`, own('Sm2SequenceContainer', 'c' + l.id, el('VideoTrackVec', ...(l.video ?? []).map(track(0))), el('AudioTrackVec', ...(l.audio ?? []).map(track(1, true))), l.words ? el('SubtitleTrackVec', track(2)(l.words.map((w) => ({ kind: 'Subtitle', name: w.text, start: w.start, frames: w.frames })))) : '<SubtitleTrackVec/>'))
  }
  return files
}
/** The table of the mixer with one row for each thing: levels in decibels, or null for a silent track. */
const mixed = (levels) => {
  const row = (item, list) => bytes(12 + list.length * 4, (b) => [1, item, list.length, ...list].forEach((n, i) => b.writeInt32LE(n, i * 4)))
  return Buffer.concat([Buffer.alloc(33, 7), row(1, levels.map((v) => Math.round((v ?? 0) * 10))), row(2, levels.map((v) => Number(v === null))), ...[3, 4, 5].map((n) => row(n, levels.map(() => 0))), bytes(12, (b) => [1, 0xbc, levels.length].forEach((n, i) => b.writeInt32LE(n, i * 4))), ...levels.map((_, i) => { const name = Buffer.from('Audio ' + (i + 1)); return Buffer.concat([bytes(4, (b) => b.writeUInt32LE(name.length)), name]) }), row(0xdf, levels.map(() => 1)), row(0x458, levels.map((_, i) => i)), Buffer.alloc(40)])
}
/** The same as one file. */
export function packed(dir, name, files) {
  const at = join(dir, name + '-files'), out = join(dir, name)
  for (const [path, text] of files) (mkdirSync(join(at, path, '..'), { recursive: true }), writeFileSync(join(at, path), text))
  execFileSync('zip', ['-q', '-r', '-X', out, ...[...files.keys()].map((p) => p.split('/')[0]).filter((p, i, all) => all.indexOf(p) === i)], { cwd: at })
  return out
}
/** Tools of Fusion. */
const input2 = (v) => `Input { Value = ${v}, }`, from2 = (tool, source = 'Output') => `Input { SourceOp = "${tool}", Source = "${source}", }`
const spline2 = (...list) => `BezierSpline { KeyFrames = { ${list.map(([f, v]) => `[${f}] = { ${v}, Flags = { Linear = true } },`).join(' ')} } }`
/** Green letters that come one after another, over a blue bar. */
export const TITLE = `{ Tools = ordered() { Bar_Title = GroupOperator {
  Inputs = ordered() { Input1 = InstanceInput { SourceOp = "Words", Source = "StyledText", Name = "Text", }, },
  Outputs = { MainOutput1 = InstanceOutput { SourceOp = "Over", Source = "Output", }, },
  Tools = ordered() {
    Bar = Background { Inputs = { TopLeftRed = ${input2(0.125)}, TopLeftGreen = ${input2(0.25)}, TopLeftBlue = ${input2(0.75)}, EffectMask = ${from2('Shape', 'Mask')} } },
    Shape = RectangleMask { Inputs = { Center = ${input2('{ 0.5, 0.25 }')}, Width = ${input2(1)}, Height = ${input2(0.2)} } },
    Late = StyledTextFollower { Inputs = { Text = ${input2('StyledText { Value = "HHHHHHHH" }')}, Delay = ${input2(6)}, Opacity1 = ${from2('Fade', 'Value')} } },
    Fade = ${spline2([0, 0], [6, 1])},
    Words = TextPlus { Inputs = { StyledText = ${from2('Late', 'StyledText')}, Size = ${input2(0.12)}, Font = ${input2('"Open Sans"')}, Style = ${input2('"Bold"')}, Red1 = ${input2(0)}, Green1 = ${input2(1)}, Blue1 = ${input2(0)} } },
    Over = Merge { Inputs = { Background = ${from2('Bar')}, Foreground = ${from2('Words')} } },
  },
} } }`
export const EFFECT = `{ Tools = ordered() { Small = Transform { Inputs = { MainInput1 = InstanceInput { SourceOp = "Small", Source = "Input", }, Size = ${input2(0.5)}, } } } }`
export const JOINS = `{ Tools = ordered() { Mix = GroupOperator { Inputs = { MainInput1 = InstanceInput { SourceOp = "M", Source = "Background", }, MainInput2 = InstanceInput { SourceOp = "M", Source = "Foreground", } },
  Outputs = { MainOutput1 = InstanceOutput { SourceOp = "M", Source = "Output", } }, Tools = { M = Merge { Inputs = { Blend = ${input2(0.5)} } } } } } }`
/** A doll of boxes in plain colors. Its left side is at the right of the picture. */
export function doll() {
  const J = { hips: [0, 0.9, 0], spine: [0, 0.1, 0], head: [0, 0.4, 0] }
  const parent = { spine: 'hips', head: 'spine' }
  for (const [side, s] of [['left', 1], ['right', -1]]) {
    Object.assign(J, { [side + 'UpperArm']: [s * 0.17, 0.33, 0], [side + 'LowerArm']: [s * 0.24, 0, 0], [side + 'Hand']: [s * 0.22, 0, 0], [side + 'UpperLeg']: [s * 0.09, 0, 0], [side + 'LowerLeg']: [0, -0.42, 0], [side + 'Foot']: [0, -0.42, 0] })
    Object.assign(parent, { [side + 'UpperArm']: 'spine', [side + 'LowerArm']: side + 'UpperArm', [side + 'Hand']: side + 'LowerArm', [side + 'UpperLeg']: 'hips', [side + 'LowerLeg']: side + 'UpperLeg', [side + 'Foot']: side + 'LowerLeg' })
  }
  const names = Object.keys(J), nodes = names.map((name) => ({ name, translation: J[name], children: [] }))
  for (const [c, p] of Object.entries(parent)) nodes[names.indexOf(p)].children.push(names.indexOf(c))
  const COLORS = { skin: [1, 0.8, 0], shirt: [0, 0, 1], left: [0, 1, 0], right: [1, 0, 0], mouth: [1, 0, 1], mark: [0, 1, 1] }, paint = Object.keys(COLORS)
  const meshes = []
  // `flat` boxes open with their first morph target.
  const box = (bone, color, at, size, flat = false) => {
    meshes.push({ primitives: [{ attributes: { POSITION: flat ? 1 : 0 }, indices: 3, material: paint.indexOf(color), ...(flat ? { targets: [{ POSITION: 2 }] } : {}) }], ...(flat ? { weights: [0] } : {}) })
    nodes.push({ name: 'box' + meshes.length, mesh: meshes.length - 1, translation: at, scale: size })
    nodes[names.indexOf(bone)].children.push(nodes.length - 1)
    return nodes.length - 1
  }
  box('head', 'skin', [0, 0.13, 0], [0.22, 0.26, 0.2])
  box('spine', 'shirt', [0, 0.15, 0], [0.3, 0.5, 0.16])
  for (const [side, s] of [['left', 1], ['right', -1]]) {
    box(side + 'UpperArm', side, [s * 0.12, 0, 0], [0.24, 0.07, 0.07])
    box(side + 'LowerArm', side, [s * 0.14, 0, 0], [0.28, 0.07, 0.07])
    box(side + 'UpperLeg', 'shirt', [0, -0.2, 0], [0.1, 0.42, 0.1])
    box(side + 'LowerLeg', 'shirt', [0, -0.22, 0], [0.1, 0.44, 0.1])
  }
  const mouth = box('head', 'mouth', [0, 0.07, 0.11], [0.12, 0.09, 0.02], true),
    mark = box('head', 'mark', [0, 0.2, 0.11], [0.1, 0.05, 0.02], true)
  const cube = [], flat = [], open = []
  for (const x of [-0.5, 0.5]) for (const y of [-0.5, 0.5]) for (const z of [-0.5, 0.5]) (cube.push(x, y, z), flat.push(x, y * 0.02, z), open.push(0, y * 0.98, 0))
  const index = [0, 1, 3, 0, 3, 2, 4, 6, 7, 4, 7, 5, 0, 4, 5, 0, 5, 1, 2, 3, 7, 2, 7, 6, 0, 2, 6, 0, 6, 4, 1, 5, 7, 1, 7, 3]
  const bin = Buffer.concat([...[cube, flat, open].map((a) => Buffer.from(Float32Array.from(a).buffer)), Buffer.from(Uint16Array.from(index).buffer)])
  const range = (y) => ({ min: [-0.5, -y, -0.5], max: [0.5, y, 0.5] })
  const face = (node) => ({ morphTargetBinds: [{ node, index: 0, weight: 1 }], isBinary: false })
  const json = {
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: nodes.map(({ children, ...n }) => (children?.length ? { ...n, children } : n)), meshes,
    materials: paint.map((name) => ({ name, pbrMetallicRoughness: { baseColorFactor: [...COLORS[name], 1] }, extensions: { KHR_materials_unlit: {} } })),
    accessors: [{ bufferView: 0, componentType: 5126, count: 8, type: 'VEC3', ...range(0.5) }, { bufferView: 1, componentType: 5126, count: 8, type: 'VEC3', ...range(0.01) }, { bufferView: 2, componentType: 5126, count: 8, type: 'VEC3', min: [0, -0.49, 0], max: [0, 0.49, 0] }, { bufferView: 3, componentType: 5123, count: 36, type: 'SCALAR' }],
    bufferViews: [[0, 96], [96, 96], [192, 96], [288, 72]].map(([byteOffset, byteLength]) => ({ buffer: 0, byteOffset, byteLength })),
    buffers: [{ byteLength: bin.length }],
    extensionsUsed: ['KHR_materials_unlit', 'VRMC_vrm'],
    extensions: { VRMC_vrm: { specVersion: '1.0', meta: { name: 'Doll', version: '1', authors: ['monoCut test'], licenseUrl: 'https://vrm.dev/licenses/1.0/' }, humanoid: { humanBones: Object.fromEntries(names.map((n, node) => [n, { node }])) }, expressions: { preset: { aa: face(mouth), happy: face(mark) }, custom: { Surprised: face(mark) } } } },
  }
  let text = Buffer.from(JSON.stringify(json))
  text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 32)])
  const head = (n, tag) => { const b = Buffer.alloc(8); b.writeUInt32LE(n, 0); b.write(tag, 4, 'latin1'); return b }
  const all = Buffer.alloc(12); all.write('glTF', 0); all.writeUInt32LE(2, 4); all.writeUInt32LE(12 + 8 + text.length + 8 + bin.length, 8)
  return Buffer.concat([all, head(text.length, 'JSON'), text, head(bin.length, 'BIN\0'), bin])
}
