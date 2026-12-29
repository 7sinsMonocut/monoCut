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
