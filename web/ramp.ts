// Ready-made speed ramps. A ramp changes the speed inside an item but not its length, so nothing else on the timeline moves.
import { extra, type Context } from './actions'
import { emit, toast } from './bus'
import type { Key } from './look'
import { ClipTarget, LayerTarget, target } from './target'
import { pulses, RAMPS, shaped } from './shapes'
import { sourceAt, timeOf, type Timed } from './warp'

/** The selected thing that has a speed. */
export function timed(): { item: Timed; at: number } | undefined {
  const t = target()
  if (t instanceof ClipTarget && t.clip.kind === 'video') return { item: t.clip, at: t.clip.at }
  if (t instanceof LayerTarget && !t.layer.gen) return { item: t.layer, at: t.layer.start }
}
function put(keys: Key[], message: string) {
  target().change((look) => {
    for (const k of keys) k.v = Math.round(k.v * 100) / 100
    ;(look.k ??= {}).speed = keys
    delete look.v?.speed
  })
  toast(message)
}
export function useRamp(name: string) {
  const t = timed(),
    shape = RAMPS.find((r) => r[0] === name)?.[2]
  if (!t || !shape) return emit('error', 'Select a video clip or a sound first.')
  if (t.item.to - t.item.from < 400) return emit('error', 'This clip is too short for a speed ramp.')
  put(shaped(shape, t.item.from, t.item.to), name + ' added. The clip keeps its length.')
}
export const noRamp = () => target().reset(['speed'])
let burst = 260
export const strength = { get: () => burst, set: (v: number) => (burst = v) }
extra['ramp-beat'] = (c: Context) => {
  const t = timed()
  if (!t) return emit('error', 'Select a video clip or a sound first.')
  // Marks sit on the timeline. Without the ramp each of them shows this frame, and with it as well.
  const even = { ...t.item, look: undefined },
    end = t.at + timeOf(even, t.item.to),
    marks = (c.markers ?? []).filter((m) => m > t.at && m < end).map((m) => sourceAt(even, m - t.at))
  if (!marks.length) return emit('error', 'There are no markers over this clip. Press M on the beats, or use Beat markers in Tools.')
  if (marks.length > 4000) return emit('error', 'There are too many markers here.')
  put(pulses(marks.sort((a, b) => a - b), t.item.from, t.item.to, burst), `The speed follows ${marks.length} ${marks.length === 1 ? 'marker' : 'markers'}`)
}
