// Making a nest: several layers become one item that is moved, colored and masked as a whole.
import { extra } from './actions'
import { emit, toast } from './bus'
import { button, check, el, field, row } from './controls'
import { sheet } from './jobs'
import { addFile, freeLane, isVideoLane, layerEnd, layerName, layers, layerTrackId, trackFlag, type Layer } from './layers'
import { PROPS, text, type Look } from './look'
import { sequence } from './monitor'
import { gather, linked } from './nest'
import { LayerTarget, target } from './target'

const picture = (t: Layer) => !t.panel && isVideoLane(layers, t)
const clock = (ms: number) => `${Math.floor(ms / 60000)}:${((ms % 60000) / 1000).toFixed(1).padStart(4, '0')}`
const heard = (t: Layer) => !!layers.library.get(t.assetId)?.hasAudio && !t.muted && (t.gain > 0 || !!t.look?.k?.volume)

/** A nest is only seen, so the sound of a video goes to an audio track. */
async function split(t: Layer) {
  const own = (n: string) => n === 'speed' || PROPS[n]?.group === 'audio', part = <T,>(all: Record<string, T> | undefined) => Object.fromEntries(Object.entries(all ?? {}).filter(([n]) => own(n)))
  const made = await addFile(layers, layers.library.get(t.assetId)!.file, 'audio', t.start)
  if (!made) return
  const { start, from, to, gain, fade, speed, link, sync } = t, look: Look = { v: part(t.look?.v), k: part(t.look?.k) }
  if (!Object.keys(look.v!).length) delete look.v
  if (!Object.keys(look.k!).length) delete look.k
  // Off its own lane first, or it would be in its own way.
  layers.tracks.splice(layers.tracks.indexOf(made), 1)
  Object.assign(made, { start, from, to, gain, fade, muted: !!trackFlag(layers, layerTrackId(layers, t)).muted, solo: !!t.solo, name: layerName(t).slice(0, 200), ...(speed !== undefined && { speed }), ...(link && { link, sync }), ...(Object.keys(look).length && { look }) })
  made.lane = freeLane(layers, true, made.start, layerEnd(made))
  layers.tracks.push(made)
}

extra.nest = async (c) => {
  const t = target(), all = layers.tracks.filter(picture).sort((a, b) => (b.lane ?? 0) - (a.lane ?? 0) || a.start - b.start),
    now = t instanceof LayerTarget && picture(t.layer) ? t.layer : undefined, [lo, hi] = c.range ?? [0, 0]
  if (!all.length) return emit('error', 'A nest is made of items above the main track. Move a clip up with Clip, Move the clip to an overlay track, or add a text or a shape.')
  const open = all.filter((x) => !x.locked), touches = (a: number, b: number) => open.filter((x) => x.start < b && layerEnd(x) > a).map((x) => x.id)
  let chosen = linked(layers.tracks, c.range ? open.filter((x) => x.start >= lo && layerEnd(x) <= hi).map((x) => x.id) : now && !now.locked ? [now.id] : []), name = ''
  await sheet('Put into a nest', (body, close) => {
    const list = el('div', '', 'nest-list'), note = el('p', '', 'warning'), title = el('input')
    Object.assign(title, { type: 'text', maxLength: 200, placeholder: 'Nest', oninput: () => (name = title.value.trim()) })
    const ticks = all.map((x) => {
      const line = check('', false, (on) => {
        if (on) chosen.add(x.id)
        else for (const id of linked(layers.tracks, [x.id])) chosen.delete(id)
        show()
      })
      line.append(el('b', 'V' + ((x.lane ?? 0) + 2)), el('span', layerName(x)), el('small', x.locked ? 'locked' : `${clock(x.start)} – ${clock(layerEnd(x))}`))
      const input = line.querySelector('input')!
      input.disabled = x.locked
      list.append(line)
      return { id: x.id, input }
    })
    const make = button('Make the nest', async () => {
      make.disabled = true
      try {
        await together(chosen, name || 'Nest')
        close()
      } catch (e) {
        emit('error', e instanceof Error ? e.message : String(e))
        show()
      }
    }, true)
    const pick = (ids: string[]) => () => ((chosen = new Set(ids)), show())
    const show = () => {
      chosen = linked(layers.tracks, chosen)
      for (const x of ticks) x.input.checked = chosen.has(x.id)
      const inside = all.filter((x) => chosen.has(x.id)), out = all.filter((x) => !chosen.has(x.id)), deep = (x: Layer) => !!text(x.look, 'space') || x.gen === 'solid', stage = (x: Layer) => x.gen === 'camera' || x.gen === 'light'
      const says = [
        inside.some((x) => x.locked) && 'Something that belongs to these items is locked. Unlock it first.',
        inside.some((x) => x.gen === 'adjust') && 'An adjustment inside the nest only changes what is inside with it.',
        inside.some(deep) && out.some(stage) && 'Tick the camera and the lights as well, or the 3D items are seen without them.',
        inside.some(heard) && 'The sound of the videos goes to an audio track.',
      ].filter(Boolean)
      note.textContent = says.join(' ')
      make.disabled = !inside.length || inside.some((x) => x.locked)
      make.textContent = inside.length ? `Make a nest of ${inside.length} ${inside.length === 1 ? 'item' : 'items'}` : 'Make the nest'
    }
    const quick = [button('All', pick(open.map((x) => x.id))), button('None', pick([]))]
    if (now) quick.splice(1, 0, button('At the same time', pick(touches(now.start, layerEnd(now)))))
    body.append(el('p', 'Tick what should become one item. It can then be moved, colored and masked as one picture, and taken apart again. The main track and the captions stay where they are.'), row(...quick), list, note, field('Name', title), row(make))
    show()
  })
}
async function together(ids: Set<string>, name: string) {
  const { width, height } = sequence()
  for (const t of layers.tracks.filter((x) => ids.has(x.id) && heard(x))) await split(t)
  const count = ids.size, made = gather(layers, ids, { width, height }, name, picture)
  if (!made) throw Error('There is no free video track for the nest.')
  emit('edit')
  emit('select', { kind: 'layer', id: made.id })
  toast(count === 1 ? '1 item is in the nest' : `${count} items are in the nest`)
}
