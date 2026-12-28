// Ready-made sounds: a speed and a set of sound controls. The song builder and the
// inspector read the same list, and every value stays adjustable afterwards.
import { emit, toast } from './bus'
import type { Look } from './look'
import { ClipTarget, LayerTarget, target } from './target'

export interface SoundStyle {
  name: string
  speed: number
  v: Record<string, number>
}
export const SOUNDS: Record<string, SoundStyle> = {
  normal: { name: 'As recorded', speed: 1, v: {} },
  nightcore: { name: 'Nightcore: faster and higher', speed: 1.12, v: { lowCut: 40, bass: 1.5, treble: 2, compress: 14, reverb: 9 } },
  fast: { name: 'Hard nightcore', speed: 1.25, v: { lowCut: 35, bass: 4, treble: 3, compress: 25 } },
  slowed: { name: 'Slowed with reverb', speed: 0.86, v: { bass: 2, reverb: 45, highCut: 14000 } },
  lofi: { name: 'Lofi tape', speed: 0.92, v: { bass: 2, treble: -4, highCut: 5200, lowCut: 45, compress: 30, warm: 28, wobble: 32, crackle: 34, reverb: 22 } },
  tape: { name: 'Soft tape', speed: 1, v: { lowCut: 30, bass: 1.5, treble: -2, highCut: 6500, compress: 35, warm: 20, wobble: 12, crackle: 16, reverb: 8 } },
  radio: { name: 'Old radio', speed: 1, v: { lowCut: 420, highCut: 3000, mid: 5, warm: 45, compress: 45, crackle: 22 } },
  hall: { name: 'Concert hall', speed: 1, v: { reverb: 70, treble: -1 } },
}
export const soundNames = () => Object.entries(SOUNDS).map(([id, s]): [string, string] => [id, s.name])
const OWNED = ['lowCut', 'highCut', 'bass', 'mid', 'treble', 'compress', 'gate', 'echo', 'reverb', 'warm', 'wobble', 'crackle']
export const soundLook = (id: string): Look => ({ ...(SOUNDS[id].speed === 1 ? {} : { s: { pitch: 'shift' } }), v: { ...SOUNDS[id].v } })
/** Give the selected clip or recording one of the sounds above. */
export function useSound(id: string) {
  const t = target(),
    { name, speed, v } = SOUNDS[id]
  if (!(t instanceof ClipTarget || t instanceof LayerTarget)) return toast('Select a clip or a recording first')
  t.change((look) => {
    for (const n of OWNED) (delete look.v?.[n], delete look.k?.[n])
    Object.assign((look.v ??= {}), v)
    if (speed === 1) delete look.s?.pitch
    else (look.s ??= {}).pitch = 'shift'
  }, 'sound')
  if (t instanceof ClipTarget) emit('clip', { id: t.id, speed, tag: t.id + 'sound' })
  else (target() as LayerTarget).patch({ speed }, 'sound')
  toast(name + ' applied')
}
