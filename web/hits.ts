// Color worlds and hit frames: what gives many clips one light, and a beat a single frame of its own.
import type { Layer } from './layers'
import type { Look } from './look'

/** [name, dark, middle, light, white, the color that may stay, how much of it, own colors, contrast] */
export const WORLDS: [name: string, dark: string, mid: string, light: string, white: string, stay: string, keep: number, own: number, deep: number][] = [
  ['Winter night', '#01060f', '#173a68', '#5089bb', '#eaf6ff', '#ff3a3a', 0, 14, 40],
  ['Steel and ember', '#05090c', '#24353f', '#73858f', '#fbfdff', '#ff8a30', 90, 6, 45],
  ['Moon realm', '#02030f', '#1c2466', '#5f7fe0', '#eef4ff', '#9a4dff', 60, 16, 45],
  ['Blood moon', '#080103', '#57101c', '#d1433f', '#fff0e6', '#ffb14a', 30, 12, 48],
  ['Violet storm', '#05020e', '#3c1670', '#a24df0', '#fbeaff', '#ff3b5c', 70, 12, 45],
  ['Gold dusk', '#0b0503', '#5a3214', '#d9954a', '#fff6df', '#ff5a3a', 40, 22, 35],
  ['Ghost green', '#010a08', '#0c4a44', '#42b59a', '#eafff6', '#ffd24a', 50, 12, 42],
]
export function worldLook(i: number, power = 92): Look {
  const [, dark, mid, light, white, stay, keep, own, deep] = WORLDS[i]
  return { v: { fxWorldPower: power, fxWorldKeep: keep, fxWorldOwn: own, fxWorldDeep: deep }, s: { fx: 'world', fxWorldDark: dark, fxWorldMid: mid, fxWorldLight: light, fxWorldWhite: white, fxWorldStay: stay } }
}
const HOT = (ink: string): Look => ({ v: { fxHotPower: 100, fxHotLevel: 42 }, s: { fx: 'hot', fxHotInk: ink } }),
  LINES = (ink: string): Look => ({ v: { fxNeonPower: 230, fxNeonWidth: 0.16, fxNeonKeep: 3, fxNeonOwn: 12, fxDreamPower: 130, fxDreamReach: 4, fxDreamHaze: 0 }, s: { fx: 'neon,dream', fxNeonInk: ink, fxDreamInk: ink } }),
  PULLED = (ink: string): Look => ({ v: { fxPullPower: 120, fxPullReach: 38, fxPullKeep: 25 }, s: { fx: 'pull', fxPullInk: ink } }),
  TURNED = (): Look => ({ v: { fxNegativeMix: 100, saturation: 0, contrast: 135 }, s: { fx: 'negative' } }),
  APART = (): Look => ({ v: { splitX: 55, brightness: 112 }, s: { splitWay: 'glasses' } })
/** Every hit: name and one look for each frame, the first on the beat. */
export const HITS: Record<string, [name: string, about: string, frames: (ink: string) => Look[]]> = {
  spark: ['Glowing lines', 'White-hot, then only glowing lines, then light that is pulled down.', (ink) => [HOT(ink), LINES(ink), PULLED(ink)]],
  shock: ['Turned colors', 'One frame of black and white turned around, one of glowing lines.', (ink) => [TURNED(), LINES(ink)]],
  split: ['Split colors', 'Red and cyan jump apart and come together.', () => [APART(), { v: { splitX: 28 }, s: { splitWay: 'glasses' } }, { v: { splitX: 10 }, s: { splitWay: 'glasses' } }]],
  burn: ['White-hot', 'The picture burns out for two frames.', (ink) => [HOT(ink), { ...HOT(ink), v: { fxHotPower: 55, fxHotLevel: 50 } }]],
}
/** Adjustment layers of one frame each. `frame` is the length of a frame in ms. */
export function hitLayers(kind: string, start: number, ink = '#6fc4ff', frame = 1000 / 24, lane = 0): Layer[] {
  const looks = HITS[kind][2](ink)
  return looks.map((look, i) => {
    const a = Math.round(start + i * frame), b = Math.round(start + (i + 1) * frame)
    return { id: crypto.randomUUID(), assetId: '', gen: 'adjust', name: 'Hit: ' + HITS[kind][0].toLowerCase(), start: a, from: 0, to: b - a, gain: 0, panel: '', locked: false, muted: false, solo: false, hidden: false, lane, x: 50, y: 50, width: 100, opacity: 1, fade: 0, look: structuredClone(look) }
  })
}
