// Effects of Final Cut Pro, old and new. Both name them in words, and their settings too.
import type { Read, Said } from './fxmap'
import { isNum } from './drx'
import { map, type Effect, type Num } from './model'
import type { Paint } from './paint'

type Maker = (r: Read, p: Paint, e: Effect) => Said
const SAME: Said = { how: 'same' }
const close = (note?: string): Said => ({ how: 'close', note })
const left = (note?: string): Said => ({ how: 'left', note })
const once = (done: boolean, said: Said): Said => (done ? said : left('the same effect twice on one item'))
const FULL = 'more color steps than monoCut has'
/** Settings are looked up by words, without spaces and signs. */
export const plainName = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
const now = (v: Num) => (typeof v === 'number' ? v : v.at(v.times[0]))
function num(e: Effect, name: RegExp, def = 0): Num {
  for (const [k, v] of Object.entries(e.p)) if (name.test(k) && isNum(v)) return v
  return def
}
function color(e: Effect, name: RegExp, def: string) {
  for (const [k, v] of Object.entries(e.p)) if (name.test(k) && typeof v === 'string' && /^#[\da-f]{6}/i.test(v)) return v.slice(0, 7)
  return def
}
const cap = (v: Num, k: number, most: number) => map(v, (x) => Math.max(0, Math.min(most, x * k)))
const rule = (name: string, make: Maker): [RegExp, Maker] => [new RegExp(`^Apple (?:${name})$`), make]
const node = (p: Paint, name: string, set: (id: string) => void, said = close()): Said => {
  const id = p.node(name)
  if (!id) return left(FULL)
  set(id)
  return said
}

export const APPLE: [RegExp, Maker][] = [
  rule('gaussian(blur)?|gaussianblur|blur|softfocus|defocus|channelblur', (_, p, e) => (p.plus('blur', cap(num(e, /radius|amount/, 10), 0.5, 100)), close())),
  rule('directional(blur)?|directionalblur|motionblur|prism', (_, p, e) => once(p.effect('motion', { reach: cap(num(e, /radius|amount|distance/, 20), 0.5, 100), way: num(e, /angle|direction/) }), close())),
  rule('zoom(blur)?|zoomblur', (_, p, e) => once(p.effect('rush', { power: cap(num(e, /radius|amount/, 40), 1, 100) }), close())),
  rule('radialblur|spin(blur)?|radial', (_, p, e) => once(p.effect('whirl', { turn: cap(num(e, /angle|amount/, 20), 1, 180) }), close())),
  rule('sharpen|unsharpmask|sharpness', (_, p, e) => (p.plus('sharpen', cap(num(e, /amount|intensity/, 30), 0.6, 100)), close())),
  rule('brightnessandcontrast(bezier)?|brightnesscontrast|brightness|contrast', (_, p, e) => node(p, e.name, (n) => (p.set(n + '.exposure', map(num(e, /brightness/), (v) => v / 70)), p.set(n + '.contrast', map(num(e, /contrast/), (v) => 100 + v))))),
  rule('gammacorrection|gamma', (_, p, e) => once(p.tone((x) => x ** (1 / Math.max(0.05, now(num(e, /gamma/, 1)))), 'Gamma'), SAME)),
  rule('desaturate|desaturatehighlights|desaturatelows', (_, p, e) => node(p, 'Less color', (n) => p.set(n + '.saturation', map(num(e, /amount/, 100), (v) => Math.max(0, 100 - v))))),
  rule('blackwhite|blackandwhite|monochrome', (_, p) => node(p, 'Black and white', (n) => p.set(n + '.saturation', 0))),
  rule('sepia', (_, p, e) => once(p.effect('tones', { mix: cap(num(e, /amount/, 100), 1, 100) }, { dark: '#000000', mid: '#8a6a43', light: '#fff3dc' }), close())),
  rule('tint', (_, p, e) => { const c = color(e, /color/, '#c8955a'); return once(p.effect('tones', { mix: cap(num(e, /amount|intensity/, 100), 1, 100) }, { dark: '#000000', mid: c, light: '#ffffff' }), close()) }),
  rule('colorize', (_, p, e) => once(p.effect('duotone', { mix: cap(num(e, /intensity|amount/, 100), 1, 100) }, { dark: color(e, /black|dark/, '#000000'), light: color(e, /white|light/, '#ffffff') }), close())),
  rule('colorbalance', (_, p, e) => node(p, 'Color balance', (n) => { for (const [part, at] of [['low', 'shadow|low|black'], ['middle', 'mid'], ['high', 'high|white']]) for (const [c, w] of [['r', 'red'], ['g', 'green'], ['b', 'blue']]) p.set(`${n}.${part}.${c}`, map(num(e, new RegExp(`(${at}).*${w}|${w}.*(${at})`), now(num(e, new RegExp(`^${w}$`)))), (v) => v * 0.6)) })),
  rule('huesaturation|hsvadjust|hue', (_, p, e) => node(p, 'Hue and saturation', (n) => (p.set(n + '.hue', map(num(e, /hue/), (v) => ((((v + 180) % 360) + 360) % 360) - 180)), p.set(n + '.saturation', map(num(e, /saturation/), (v) => 100 + v))))),
  rule('procamp', (_, p, e) => node(p, 'Proc amp', (n) => (p.set(n + '.exposure', map(num(e, /setup|brightness/), (v) => v / 70)), p.set(n + '.contrast', map(num(e, /video|contrast/, 100), (v) => v)), p.set(n + '.saturation', num(e, /chroma|saturation/, 100)), p.set(n + '.hue', num(e, /phase|hue/))))),
  rule('invert|negative', (_, p, e) => once(p.effect('negative', { mix: cap(num(e, /amount/, 100), 1, 100) }), SAME)),
  rule('posterize', (_, p, e) => once(p.effect('poster', { levels: num(e, /level|red/, 6) }), close())),
  rule('threshold', (_, p, e) => once(p.effect('ink', { level: cap(num(e, /threshold|level/, 50), 1, 100), soft: 0, lines: 0 }, { ink: '#000000', paper_: '#ffffff' }), close())),
  rule('flop|flipped|flip', (_, p, e) => {
    if (p.adjust) return left('mirrors an adjustment layer')
    const way = now(num(e, /flop|direction/))
    if (way !== 1) p.s.flipX = p.s.flipX ? '' : '1'
    if (way > 0) p.s.flipY = p.s.flipY ? '' : '1'
    return SAME
  }),
  rule('dropshadow', (_, p, e) => once(p.effect('shade', { power: num(e, /opacity/, 60), way: num(e, /angle/, 45), far: p.tall(num(e, /offset|distance/, 10)), soft: p.tall(map(num(e, /soft|blur/, 10), (v) => v * 0.6)) }, { ink: color(e, /color/, '#000000') }), close())),
  rule('vignette(mask)?', (_, p, e) => (p.plus('vignette', cap(num(e, /amount|darken|intensity|opacity/, 45), 1, 100)), close())),
  rule('letterbox|widescreen', (_, p) => once(p.effect('bars'), close())),
  rule('cropandfeather|cropfeather', (_, p, e) => {
    if (p.adjust) return left('cuts an adjustment layer')
    for (const [n, w] of [['cropL', /left/], ['cropT', /top/], ['cropR', /right/], ['cropB', /bottom/]] as const) p.plus(n, num(e, w))
    return now(num(e, /feather|radius/)) ? close('without its soft edge') : SAME
  }),
  rule('basicborder|simpleborder|border', (_, p, e) => once(p.effect('outline', { width: p.tall(map(num(e, /border|width/, 10), (v) => v)), soft: 0 }, { ink: color(e, /color/, '#ffffff') }), close('around the item instead of inside of it'))),
  rule('pixellate|mosaic|censor', (_, p, e) => { const many = map(num(e, /amount|size|pixel|radius/, 40), (v) => Math.max(4, 1200 / Math.max(1, v))); return once(p.effect('mosaic', { across: many, down: map(many, (v) => (v * p.h) / p.w) }), close()) }),
  rule('agedfilm|filmprojector|supermm|super8mm', (_, p) => once(p.effect('oldfilm'), close('its usual settings'))),
  rule('badtv|camcorder', (_, p) => once(p.effect('tape'), close('its usual settings'))),
  rule('chromakey(er)?|keyer|greenscreenkeyer|colorkey|bluegreenscreen|colorsmoothing', (_, p, e) => {
    if (p.adjust) return left('keys an adjustment layer')
    p.s.keyColor = color(e, /color|key/, '#00b140')
    return close('check its color and tolerance')
  }),
  rule('lumakey(er)?', (_, p) => once(p.effect('luma', { from: 0, to: 40 }), close('check its limits'))),
  rule('exposure', (_, p, e) => node(p, 'Exposure', (n) => p.set(n + '.exposure', num(e, /exposure/)))),
  rule('vibrance', (_, p, e) => node(p, 'Vibrance', (n) => p.set(n + '.boost', cap(num(e, /amount|vibrance/, 25), 1, 100)))),
  rule('shadowhighlight', (_, p, e) => (p.plus('shadows', map(num(e, /shadow/), (v) => v * 0.6)), p.plus('highlights', map(num(e, /highlight/), (v) => -v * 0.6)), close())),
  rule('customlut', () => left('a color table, which you can add as a file under Color')),
  rule('colorboard|colorwheels|colorcurves|colorcorrection|huesaturationcurves|coloradjustments|colorcorrector(3way)?|enhancelightandcolor', () => left('its values are kept in a form that only Final Cut Pro reads')),
  rule('colormask|shapemask|drawmask|imagemask|gradientmask|magneticmask|maskshape|maskfeather', () => left('a mask that is kept in a form of its own')),
  rule('distort', (_, p, e) => {
    const at = (k: string, d: number): Num => (isNum(e.p[k]) ? (e.p[k] as Num) : d)
    return once(p.effect('pinned', { ax: at('ax', 0), ay: at('ay', 0), bx: at('bx', 100), by: at('by', 0), cx: at('cx', 0), cy: at('cy', 100), dx: at('dx', 100), dy: at('dy', 100) }), SAME)
  }),
  rule('stabilization|rollingshutter|smoothcam', () => left('it was calculated for the clip in the other program')),
]
