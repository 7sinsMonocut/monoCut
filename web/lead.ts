// Command for the cuts of enter.ts. What it makes are normal layers, so they can be moved and changed like all others.
import { extra } from './actions'
import { maskAt } from './apart'
import { emit, toast } from './bus'
import { sizeOf } from './cutout'
import { cropped, LEAD, leadLayer, wayFor, windowLayer } from './enter'
import { isLead, isThrough } from './flow'
import { addFile, freeLane, layerEnd, layers, type Layer } from './layers'
import { layer } from './layouts'
import { text, value } from './look'
import { fileOf, sequence } from './monitor'
import { ClipTarget, target } from './target'

const place = (made: Layer) => {
  made.lane = freeLane(layers, false, made.start, layerEnd(made))
  layers.tracks.push(made)
  emit('edit')
  emit('select', { kind: 'layer', id: made.id })
}
extra.lead = async (c, files, pages) => {
  const t = target()
  if (!(t instanceof ClipTarget)) return emit('error', 'Select the clip that the cut leads to.')
  const id = t.id, before = sequence().clips.findIndex((x) => x.id === id) - 1
  if (before < 0) return emit('error', 'There is no shot before this one.')
  let kind = text(t.clip.look, 'trans')
  const old = sequence().clips[before], ms = Math.min(LEAD, Math.round(old.dur * 0.6)), over = () => layers.tracks.find((x) => text(x.look, 'cut') && text(x.look, 'shot') && Math.abs(x.start - t.clip.at) < 60)
  if (isThrough(kind)) {
    const file = fileOf(t.clip.url)
    if (!file) return emit('error', 'The file of this clip is not here.')
    const own = over(), size = await sizeOf(file), k = text(t.clip.look, 'fit') === 'cover' ? Math.max : Math.min, seq = sequence()
    let whole = own
    if (!whole) {
      const asset = crypto.randomUUID()
      await addFile(layers, file, 'overlay', 0, asset, true)
      whole = layer({ assetId: asset, name: 'Shot', start: Math.round(t.clip.at), from: t.clip.from, to: t.clip.to, width: (k(seq.width / size.w, seq.height / size.h) * size.w * 100) / seq.width, look: structuredClone(t.clip.look ?? {}) })
    }
    place(windowLayer(whole, [value(old.look, 'focusX', old.to), value(old.look, 'focusY', old.to)], ms))
    return toast('The next shot opens in the point of interest')
  }
  if (!isLead(kind)) {
    kind = 'flow-lead-up'
    t.change((look) => ((look.s ??= {}).trans = kind, (look.v ??= {}).transMs = 400), 'trans')
  }
  if (!over()) {
    toast('First the character has to be cut out')
    await extra.cutout(c, files, pages)
  }
  const sub = over()
  if (!sub) return
  const wish = kind.slice('flow-lead-'.length), way = wayFor(await edgesOf(sub), wish)
  if (way !== wish) {
    kind = 'flow-lead-' + way
    const now = target()
    if (now instanceof ClipTarget && now.id === id) now.change((look) => ((look.s ??= {}).trans = kind), 'trans')
    else emit('clip', { id, look: { ...t.clip.look, s: { ...t.clip.look?.s, trans: kind }, v: { ...t.clip.look?.v, transMs: 400 } } })
  }
  place(leadLayer(sub, kind, ms))
  toast(way === wish ? 'The next character enters before the cut' : 'It comes in another way, because the picture cuts it off on that side')
}
/** Where the picture cuts the character off when its shot begins. */
async function edgesOf(sub: Layer) {
  const item = layers.library.get(text(sub.look, 'cut')), mask = item && !item.image ? await maskAt(item.file, sub.from - value(sub.look, 'cutFrom', sub.from)) : undefined
  return cropped(mask ?? [], 64, 36)
}
