// Take a song apart: each part becomes a sound layer exactly under the original.
import { extra, soundLayer, type Context } from './actions'
import { emit, toast } from './bus'
import type { SeqClip } from './draw'
import { button, check, el, select } from './controls'
import { openExtensions, ready } from './extensions'
import { job, sheet, type Job } from './jobs'
import { addFile, freeLane, layers, layerSpan, type Layer } from './layers'
import { connected, local } from './local'
import { ClipTarget, target } from './target'
import { unzip } from './unzip'

const NAMES: Record<string, string> = { voice: 'Voice', backing: 'Instruments', drums: 'Drums', bass: 'Bass', other: 'Everything else' }
/** The parts of a sound file by their plain names: voice, backing and, with some models, drums, bass and other. */
export async function takeApart(file: File, model: string, j: Job) {
  const got = await unzip(await local('stems', { model }, j.signal, file, (d, t) => j.report(d, t))),
    out = new Map<string, File>()
  for (const [name, blob] of got) {
    const part = name.replace(/\.flac$/, '')
    out.set(part, new File([blob], `${file.name.replace(/\.[^.]+$/, '')} ${(NAMES[part] ?? part).toLowerCase()}.flac`, { type: 'audio/flac' }))
  }
  if (!out.size) throw Error('The model returned nothing.')
  return out
}
/** Sounds made from a sound layer or a clip take its place, trim and speed. The original is muted. */
export async function beside(made: [name: string, file: File][], song: Layer | undefined, clip: SeqClip | undefined) {
  for (const [name, part] of made) {
    const id = crypto.randomUUID()
    await addFile(layers, part, 'audio', 0, id, true)
    const from = song?.from ?? clip!.from,
      to = Math.min(song?.to ?? clip!.to, layers.library.get(id)!.duration),
      speed = song?.speed ?? clip?.speed ?? 1
    if (to - from < 50) continue
    const layer: Layer = {
      ...(song ? structuredClone(song) : { gain: 1, panel: '', locked: false, x: 50, y: 50, width: 50, opacity: 1, fade: 0, link: clip!.id, sync: true }),
      id: crypto.randomUUID(), assetId: id, name, start: Math.round(song?.start ?? clip!.at), from, to, muted: false, ...(speed !== 1 ? { speed } : {}),
      ...(!song && clip!.look?.k?.speed ? { look: { k: { speed: structuredClone(clip!.look.k.speed) } } } : {}),
    }
    layer.lane = freeLane(layers, true, layer.start, layer.start + layerSpan(layer))
    layers.tracks.push(layer)
  }
  if (song) song.muted = true
  else emit('clip', { id: clip!.id, muted: true })
  emit('edit')
}
let model = '',
  fine = false
const wanted: Record<string, boolean> = { voice: true, backing: true }
async function dialog(_: Context, files: Map<string, File>) {
  if (!connected) throw Error('Taking a song apart needs the AI tools. Choose Set up AI tools under Extensions.')
  const t = target(),
    clip = t instanceof ClipTarget && t.clip.kind === 'video' ? t.clip : undefined,
    song = clip ? undefined : soundLayer(),
    file = clip ? files.get(clip.url) : song && layers.library.get(song.assetId)?.file
  if (!file) throw Error('Select a clip with sound, or add a song first.')
  if (song?.locked) throw Error('This sound is locked. Unlock it to edit.')
  const list = await ready('stems')
  if (!list.length) {
    toast('Install a model for separating voices first')
    return openExtensions('stems')
  }
  if (!list.some((e) => e.id === model)) model = list[0].id
  let go = false
  await sheet('Separate voice and instruments', (body, close) => {
    const parts = el('div')
    const draw = () => {
      const now = list.find((e) => e.id === model)!,
        more = !!now.parts?.includes('drums')
      note.textContent = now.about ?? ''
      parts.replaceChildren(
        check('Voice', wanted.voice, (v) => (wanted.voice = v)),
        ...(more ? [check('Drums, bass and the rest as separate layers', fine, (v) => ((fine = v), draw()))] : []),
        ...(more && fine ? [] : [check('Instruments', wanted.backing, (v) => (wanted.backing = v))]),
        ...now.busy.map((b) => el('p', b, 'warning')),
      )
    }
    const note = el('small')
    body.append(
      el('p', `The parts of “${file.name}” become layers in the same place, and the original is muted.`),
      select('Model', model, list.map((e) => [e.id, e.name]), (v) => ((model = v), draw())),
      note, parts,
      button('Separate', () => ((go = true), close()), true),
    )
    draw()
  })
  if (!go) return
  const split = fine && !!list.find((e) => e.id === model)!.parts?.includes('drums')
  const made = await job('Separating voice and instruments…', (j) => takeApart(file, model, j))
  if (!made) return
  const keep = [...made].filter(([name]) => (name === 'voice' ? wanted.voice : name === 'backing' ? !split && wanted.backing : split))
  if (!keep.length) return
  await beside(keep.map(([name, part]) => [NAMES[name] ?? name, part]), song, clip)
  toast('The parts are on their own tracks')
}
extra.stems = (c, files) => dialog(c, files)
