// Timelines inside a layer. A nest is one picture made of its own stack of layers, so it can be moved,
// graded, masked and blended as a whole. Preview and export only see a list of plain layers for their
// media: every layer inside comes with its times moved to where the nest stands.
import type { Layer, Layers } from './layers'
import { sourceAt, spanOf } from './warp'
import type { Look } from './look'

export interface Nest {
  name: string
  width: number
  height: number
  length: number
  /** Pictures only. Sounds of a nest lie on the audio tracks. */
  tracks: Layer[]
}
/** How deep nests may lie in each other. */
export const DEEP = 8
const nestOf = (data: Layers, t: Layer): Nest | undefined => (t.gen === 'nest' ? data.nests?.[t.look?.s?.nest ?? ''] : undefined)

/** Links between layers of a nest point at the copies of the same nest. */
function renamed(look: Look | undefined, by: string): Look | undefined {
  const { parent, aim } = look?.s ?? {}
  return parent || aim ? { ...look, s: { ...look!.s, ...(parent ? { parent: by + parent } : {}), ...(aim ? { aim: by + aim } : {}) } } : look
}
const made = new WeakMap<Layer[], Map<string, Layer[]>>()
/** The layers inside a nest layer with their times on the timeline around it. */
export function kidsOf(data: Layers, t: Layer): Layer[] {
  const nest = nestOf(data, t)
  if (!nest) return []
  const rate = t.speed ?? 1, key = [t.id, t.start, t.from, rate].join()
  let known = made.get(nest.tracks)
  if (!known) made.set(nest.tracks, (known = new Map()))
  let out = known.get(key)
  if (!out) {
    const by = t.id + '/'
    out = nest.tracks.map((c) => ({ ...c, id: by + c.id, start: t.start + (c.start - t.from) / rate, speed: (c.speed ?? 1) * rate, look: renamed(c.look, by) }))
    if (known.size > 40) known.clear()
    known.set(key, out)
  }
  return out
}
/** What a nest is drawn from: its own layers, without the tracks around it. */
export const within = (data: Layers, t: Layer): Layers => ({ ...data, tracks: kidsOf(data, t), trackFlags: {}, master: undefined, visual: 'off', blur: 0 })

export interface Part {
  t: Layer
  /** The time in which the nests around it can be seen. */
  lo: number
  hi: number
  /** The layer on the timeline that it belongs to. */
  top: Layer
}
const end = (t: Layer) => t.start + spanOf(t)
/** Every layer with those inside nests, and when each can be seen. */
export function parts(data: Layers, tracks = data.tracks): Part[] {
  const out: Part[] = []
  const add = (t: Layer, lo: number, hi: number, top: Layer, deep: number) => {
    out.push({ t, lo, hi, top })
    if (t.gen !== 'nest' || deep >= DEEP) return
    for (const c of kidsOf(data, t)) {
      const a = Math.max(lo, t.start), b = Math.min(hi, end(t))
      if (c.start < b && end(c) > a) add(c, a, b, top, deep + 1)
    }
  }
  for (const t of tracks) add(t, -Infinity, Infinity, t, 0)
  return out
}
/** A layer by its ID, also when it lies inside nests. */
export function findPart(data: Layers, id: string): Layer | undefined {
  let list = data.tracks, own: Layer | undefined, name = ''
  for (const step of id.split('/')) {
    name = name ? name + '/' + step : step
    own = list.find((t) => t.id === name)
    if (!own) return
    list = own.gen === 'nest' ? kidsOf(data, own) : []
  }
  return own
}
/** Every layer that is stored, once, whether it is used in a nest or on the timeline. */
export const stored = (data: Layers): Layer[] => [...data.tracks, ...Object.values(data.nests ?? {}).flatMap((n) => n.tracks)]
/** Whether nest `id` can be found inside itself, which would never end. */
export function circular(nests: Record<string, Nest>): boolean {
  const state = new Map<string, 'open' | 'done'>()
  const visit = (id: string): boolean => {
    if (state.get(id) === 'open') return true
    if (state.get(id) === 'done' || !nests[id]) return false
    state.set(id, 'open')
    const bad = nests[id].tracks.some((t) => t.gen === 'nest' && visit(t.look?.s?.nest ?? ''))
    state.set(id, 'done')
    return bad
  }
  return Object.keys(nests).some(visit)
}

/** The layers of a nest as layers of the timeline, cut to what the nest shows. A nest that was moved or grew becomes an empty layer they follow. */
export function apart(data: Layers, t: Layer): Layer[] {
  const { x, y, scale, rotation, scaleX, scaleY } = t.look?.v ?? {}, k = t.look?.k ?? {}, names = ['x', 'y', 'scale', 'rotation', 'scaleX', 'scaleY']
  const still = [x ?? t.x, y ?? t.y].every((v) => v === 50) && [scale, scaleX, scaleY].every((v) => (v ?? 100) === 100) && !rotation && !names.some((n) => k[n]) && t.width === 100
  const base = Math.max(0, t.lane ?? 0), ids = new Map<string, string>(), out: Layer[] = [], lead = still ? 0 : 1
  for (const c of kidsOf(data, t)) ids.set(c.id, crypto.randomUUID())
  const holder = crypto.randomUUID(), last = end(t)
  if (!still) {
    const pick = <T,>(all: Record<string, T> | undefined) => Object.fromEntries(Object.entries(all ?? {}).filter(([n]) => names.includes(n)))
    const look: Look = { v: { ...pick(t.look?.v), scale: ((scale ?? 100) * t.width) / 100 }, k: pick(t.look?.k) }
    if (look.k!.scale) look.k!.scale = look.k!.scale.map((q) => ({ ...q, v: (q.v * t.width) / 100 }))
    out.push({ ...t, id: holder, gen: 'null', name: t.name || 'Nest', lane: base, width: 10, look })
  }
  for (const c of kidsOf(data, t)) {
    const start = Math.round(Math.max(c.start, t.start)), stop = Math.round(Math.min(end(c), last))
    if (stop - start < 10) continue
    const s = { ...c.look?.s }
    if (s.parent) s.parent = ids.get(s.parent) ?? ''
    else if (!still) s.parent = holder
    if (s.aim) s.aim = ids.get(s.aim) ?? ''
    const from = Math.max(0, Math.round(sourceAt(c, start - c.start))), to = Math.max(from + 1, Math.min(c.to, Math.round(sourceAt(c, stop - c.start))))
    out.push({ ...structuredClone(c), id: ids.get(c.id)!, start, from, to, lane: base + lead + (c.lane ?? 0), look: { ...c.look, s } })
  }
  return out
}

/** Moves the video tracks above `lane` up, with what is set for the whole track. */
export function raise(data: Layers, lane: number, by: number, moves: (t: Layer) => boolean) {
  if (by < 1) return
  for (const t of data.tracks) if (moves(t) && (t.lane ?? 0) > lane) t.lane = Math.min(63, (t.lane ?? 0) + by)
  const shifted = <T,>(all: Record<string, T> | undefined) =>
    all && Object.fromEntries(Object.entries(all).map(([id, v]) => {
      const n = id[0] === 'V' ? Number(id.slice(1)) : 0
      return [n > lane + 2 ? 'V' + Math.min(64, n + by) : id, v]
    }))
  data.trackFlags = shifted(data.trackFlags)
  if (data.mixer) data.mixer = shifted(data.mixer)
}
/** The layers in `ids` with all that follow or aim at each other, which only works on the same timeline. */
export function linked(tracks: Layer[], ids: Iterable<string>): Set<string> {
  const out = new Set(ids), ties = tracks.flatMap((t) => [t.look?.s?.parent, t.look?.s?.aim].filter((to) => to && tracks.some((x) => x.id === to)).map((to) => [t.id, to!]))
  for (let size = -1; size !== out.size; ) {
    size = out.size
    for (const [a, b] of ties) if (out.has(a) || out.has(b)) out.add(a).add(b)
  }
  return out
}
/**
 * Puts layers of the timeline into a new nest that stands where they stood. It covers the whole frame,
 * so the picture stays the same. `picture` tells which layers share the video tracks.
 */
export function gather(data: Layers, ids: Set<string>, size: { width: number; height: number }, name: string, picture: (t: Layer) => boolean): Layer | undefined {
  const inside = data.tracks.filter((t) => ids.has(t.id)), rest = data.tracks.filter((t) => !ids.has(t.id))
  if (!inside.length) return
  const lane = (t: Layer) => t.lane ?? 0, start = Math.min(...inside.map((t) => t.start)), stop = Math.max(...inside.map(end)), length = Math.max(1, Math.ceil(stop - start)),
    lanes = [...new Set(inside.map(lane))].sort((a, b) => a - b), top = lanes.at(-1)!,
    free = (n: number) => !rest.some((t) => picture(t) && lane(t) === n && t.start < start + length && end(t) > start)
  // As low as it can lie without passing something that is not part of it.
  let at = top
  if (free(top)) while (at > lanes[0] && free(at - 1)) at--
  else if (top >= 62) return
  else {
    at = top + 1
    if (!free(at)) {
      if (rest.some((t) => picture(t) && lane(t) >= 62)) return
      raise(data, top, 1, (t) => !ids.has(t.id) && picture(t))
    }
  }
  const id = crypto.randomUUID(), links = new Set(inside.map((t) => t.link))
  const layer: Layer = {
    id: crypto.randomUUID(), assetId: '', gen: 'nest', name, start, from: 0, to: length, gain: 0, panel: '', locked: false, x: 50, y: 50, width: 100, opacity: 1, fade: 0, lane: at,
    // It goes on following a clip when everything in it did.
    ...(links.size === 1 && inside[0].link ? { link: inside[0].link } : {}), look: { s: { nest: id } },
  }
  const tracks = inside.map(({ link, sync, solo, ...t }) => ({ ...t, start: t.start - start, lane: lanes.indexOf(lane(t)), ...(data.trackFlags?.['V' + (lane(t) + 2)]?.hidden && { hidden: true }) }))
  data.nests = { ...data.nests, [id]: { name, width: Math.round(size.width), height: Math.round(size.height), length, tracks } }
  const first = data.tracks.findIndex((t) => ids.has(t.id)), before = data.tracks.slice(0, first)
  data.tracks = [...before, layer, ...rest.filter((t) => !before.includes(t))]
  return layer
}
