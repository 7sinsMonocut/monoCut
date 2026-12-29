// Writes a project file by hand, for what no button makes yet.
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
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
  const inner = Buffer.concat([Buffer.from('Egg!'), box('Fold', ...items.map(item))])
  return Buffer.concat([Buffer.from('RIFX'), bytes(4, (b) => b.writeUInt32BE(inner.length)), inner])
}
