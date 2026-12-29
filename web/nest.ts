// Timelines inside a layer. A nest is one picture made of its own stack of layers, so it can be moved,
// graded, masked and blended as a whole. Preview and export only see a list of plain layers for their
// media: every layer inside comes with its times moved to where the nest stands.
import type { Layer, Layers } from './layers'
import { sourceAt } from './warp'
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
const end = (t: Layer) => t.start + (t.to - t.from) / (t.speed ?? 1)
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
