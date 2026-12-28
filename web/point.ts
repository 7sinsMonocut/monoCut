// Lets a point of an effect, or the point of interest, follow something in the picture. Click it once in the preview.
import { emit, toast } from './bus'
import { button } from './controls'
import { Renderer } from './draw'
import { pickPoint } from './gizmo'
import { job } from './jobs'
import { layers } from './layers'
import type { Key } from './look'
import { frameOf, monitorTime, sequence } from './monitor'
import { ClipTarget, LayerTarget, target } from './target'
import { follow, lostNote, putTrack, videoFile } from './track'

const maths = new Renderer()
export const canFollow = () => {
  const t = target()
  return (t instanceof ClipTarget || t instanceof LayerTarget) && !!videoFile(t)
}
/** Keys for two settings in percent of the picture of the selected item. */
export async function followPoint(xName: string, yName: string, hint: string) {
  const t = target()
  if (!(t instanceof ClipTarget || t instanceof LayerTarget)) return
  if (t.locked) return emit('error', 'This item is locked. Unlock it to edit.')
  const file = videoFile(t), frame = frameOf(t.id), ms = monitorTime()
  if (!file || !frame) return emit('error', 'Move the playhead onto the item first.')
  const p = await pickPoint(hint)
  if (!p) return
  const seq = sequence(),
    b = t instanceof ClipTarget ? maths.clipBox(t.clip, ms, frame, seq.width, seq.height) : maths.layerBox(layers, t.layer, ms, frame, seq.width, seq.height),
    a = (-b.rotation * Math.PI) / 180, dx = p[0] - b.cx, dy = p[1] - b.cy,
    x = (dx * Math.cos(a) - dy * Math.sin(a)) / b.w + 0.5, y = (dx * Math.sin(a) + dy * Math.cos(a)) / b.h + 0.5
  if (x < 0 || y < 0 || x > 1 || y > 1) return emit('error', 'Click inside the picture of the selected item.')
  const [from, to] = t instanceof ClipTarget ? [t.clip.from, t.clip.to] : [t.layer.from, t.layer.to], high = 0.09
  const got = await job('Following…', (j) => follow(file, from, to, t.time, { x, y, w: (high * frame.h) / frame.w, h: high }, j))
  if (!got || got.spots.length < 2) return
  const now = target()
  if (now.id !== t.id) return
  const spots = got.spots, keys = (pick: (s: (typeof spots)[number]) => number): Key[] => spots.map((s) => ({ t: s.t, v: pick(s) * 100 }))
  now.change((look) => (putTrack(look, xName, keys((s) => s.x), 0.04), putTrack(look, yName, keys((s) => s.y), 0.04)))
  toast('The point follows the picture now.' + lostNote(got.lost))
}
export const followButton = (label: string, x: string, y: string, hint: string) => {
  const b = button(label, () => void followPoint(x, y, hint))
  b.classList.add('follow')
  return b
}
