import type { SeqClip, Sequence } from './draw'
import type { TextCue } from './project'
import type { Look } from './look'
import { spanOf } from './warp'

export interface PlanClip {
  id: string
  source: number
  start: number
  end: number
  muted: boolean
  speed?: number
  look?: Look | null
}
export const clipSpan = (c: Pick<PlanClip, 'start' | 'end' | 'speed' | 'look'>) =>
  spanOf({ from: c.start, to: c.end, speed: c.speed, look: c.look })
export function toSequence(plan: {
  urls: string[]
  kinds?: string[]
  clips: PlanClip[]
  textCues: TextCue[]
  width: number
  height: number
  total?: number
}): Sequence {
  let at = 0
  const clips = plan.clips.map((c): SeqClip => {
    const dur = clipSpan(c)
    const item = {
      id: c.id, url: plan.urls[c.source], kind: plan.kinds?.[c.source] === 'image' ? ('image' as const) : ('video' as const),
      at, dur, from: c.start, to: c.end, speed: c.speed ?? 1, muted: c.muted, look: c.look,
    }
    at += dur
    return item
  })
  return { width: plan.width, height: plan.height, clips, cues: plan.textCues, total: plan.total ?? at }
}
