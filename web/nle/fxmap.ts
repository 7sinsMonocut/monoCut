// Which of monoCut's own effects stands for an effect of another program. The names are the ones the
// programs use inside of their files. Every entry says whether the result is the same or only close.
import { looksIn, missing } from './find'
import { at, Curve, isPair, join, map, type Effect, type Num, type Pair } from './model'
import { APPLE } from './applefx'
import { FUSION, RESOLVE } from './graderules'
import { still, type Paint } from './paint'

export type How = 'same' | 'close' | 'left'
export interface Said { how: How; note?: string }
const SAME: Said = { how: 'same' }
const close = (note?: string): Said => ({ how: 'close', note })
const left = (note?: string): Said => ({ how: 'left', note })
const once = (done: boolean, said: Said): Said => (done ? said : left('the same effect twice on one item'))

/** Reads the settings of one effect. */
export class Read {
  constructor(private e: Effect) {}
  num(id: number | string, def = 0): Num {
    const v = this.e.p[id]
    return typeof v === 'number' || v instanceof Curve ? v : def
  }
  now = (id: number | string, def = 0) => still(this.num(id, def))
  color(id: number | string, def = '#ffffff') {
    const v = this.e.p[id]
    return typeof v === 'string' && /^#[\da-f]{6}/i.test(v) ? v.slice(0, 7) : def
  }
  /** A place in percent of the item. */
  place(id: number | string, x = 50, y = 50): Pair {
    const v = this.e.p[id]
    return isPair(v) ? { x: map(v.x, (n) => n * 100), y: map(v.y, (n) => n * 100) } : { x, y }
  }
  moves = (...ids: (number | string)[]) => ids.some((id) => this.e.p[id] instanceof Curve)
  colors = () => Object.values(this.e.p).filter((v): v is string => typeof v === 'string' && /^#[\da-f]{6}$/i.test(v))
}
/** Levels are kept from 0 to 1 by one program and from 0 to 255 by the other. */
const share = (v: Num, big: boolean) => map(v, (n) => (big ? n / 255 : n) * 100)
const S = (x: number) => x * x * (3 - 2 * x)
const lum = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
const hex = (c: number[]) => '#' + c.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('')

/** Blur with the strength other programs give in pixels. */
function blur(p: Paint, amount: Num, dims = 1): Said {
  if (dims > 1) return once(p.effect('motion', { reach: p.tall(map(amount, (b) => b * 1.05)), way: dims === 3 ? 90 : 0 }), close('blurs one way only'))
  p.set('blur', join([p.get('blur'), map(amount, (b) => (375 * b) / p.h)], (a, b) => Math.hypot(a, b)))
  return SAME
}
/** Settings of a "Transform" effect in one form. */
function inside(p: Paint, r: Read, o: { anchor: Pair; place: Pair; wide: Num; tall: Num; lean?: Num; axis?: Num; turn: Num; alpha: Num; edge?: number }): Said {
  if (!p.adjust && p.has('fxFrameWide')) return left('the same effect twice on one item')
  return once(p.effect('frame', { x: o.place.x, y: o.place.y, mx: o.anchor.x, my: o.anchor.y, wide: o.wide, tall: o.tall, turn: o.turn, lean: map(o.lean ?? 0, (v) => -v), leanWay: o.axis ?? 0, clear: o.alpha, edge_: o.edge ?? 0 }), SAME)
}
type Maker = (r: Read, p: Paint, e: Effect) => Said
const RULES: [RegExp, Maker][] = [
  ...RESOLVE,
  [/^ASC CDL$/, (r, p) => {
    const f = (c: string) => (x: number) => Math.max(0, Math.min(1, x * r.now('s' + c, 1) + r.now('o' + c))) ** r.now('p' + c, 1), sat = r.now('sat', 1)
    if (!p.tones({ r: f('r'), g: f('g'), b: f('b') }, 'CDL')) return left('more color steps than monoCut has')
    if (Math.abs(sat - 1) > 1e-6) {
      const n = p.node('CDL: saturation')
      if (!n) return left('more color steps than monoCut has')
      p.set(n + '.saturation', sat * 100)
    }
    return SAME
  }],
  ...APPLE,
  ...FUSION,
  // --- Blur and sharpness
  [/^ADBE Gaussian Blur|^ADBE Fast Blur/, (r, p) => blur(p, r.num(1), r.now(2, 1))],
  [/^Impact_Blur_FX/, (r, p) => blur(p, r.num(3))],
  [/^ADBE Box Blur2|^ADBE Box Blur/, (r, p) => (blur(p, map(r.num(1), (v) => (v * Math.sqrt(Math.max(1, r.now(2, 1)) / 3)) / 0.3), r.now(3, 1)), close())],
  [/^ADBE Camera Lens Blur|^ADBE Lens Blur|^CC Lens Blur/, (r, p) => (blur(p, map(r.num(1), (v) => v * 1.6)), close('soft instead of lens-shaped'))],
  [/^ADBE Compound Blur/, (r, p) => (blur(p, map(r.num(2, 20), (v) => v * 0.5)), close('blurs everything alike'))],
  [/^ADBE Channel Blur/, (r, p) => (blur(p, join([r.num(1), r.num(2), r.num(3)], (a, b, c) => (a + b + c) / 3)), close('blurs all colors alike'))],
  [/^ADBE Smart Blur|^ADBE Bilateral/, (r, p) => (blur(p, map(r.num(1), (v) => v * 0.5)), close('blurs everything alike'))],
  [/^ADBE Motion Blur/, (r, p) => once(p.effect('motion', { reach: p.tall(map(r.num(2), (v) => v * 2)), way: map(r.num(1), (v) => v - 90) }), SAME)],
  [/^ADBE Radial Blur/, (r, p) => {
    const m = r.place(2)
    return r.now(3, 1) === 1 ? once(p.effect('whirl', { turn: map(r.num(1), (v) => Math.min(180, v)), ...m }), close()) : once(p.effect('rush', { power: map(r.num(1), (v) => Math.min(100, v)), ...m }), close())
  }],
  [/^CC Radial Fast Blur/, (r, p) => once(p.effect('rush', { power: r.num(2, 50), ...r.place(1) }), close())],
  [/^CC Radial Blur/, (r, p) => once(p.effect(r.now(1, 1) > 2 ? 'rush' : 'whirl', r.now(1, 1) > 2 ? { power: r.num(2) } : { turn: r.num(2) }), close())],
  [/^ADBE Sharpen/, (r, p) => (p.plus('sharpen', map(r.num(1), (v) => v * 0.6)), close())],
  [/^ADBE Unsharp Mask/, (r, p) => (p.plus('sharpen', map(r.num(1), (v) => v * 0.35)), close())],
  // --- Light and color
  [/^ADBE Brightness & Contrast/, (r, p, e) => {
    const old = r.now(3) > 0 || !/2/.test(e.match), b = r.num(1), c = r.num(2)
    if (!r.moves(1, 2)) {
      const bb = at(b), cc = at(c)
      const f = old
        ? (x: number) => (x - 0.5) * (cc >= 0 ? 1 / Math.max(0.01, 1 - cc / 100) : 1 + cc / 100) + 0.5 + bb / 255
        : (x: number) => {
            const y = x ** 2 ** (-bb / 100)
            return cc >= 0 ? y + (S(y) - y) * 1.5 * (cc / 100) : 0.5 + (y - 0.5) * (1 + cc / 200)
          }
      return once(p.tone(f, 'Brightness and contrast'), old ? SAME : close())
    }
    const n = p.node('Brightness and contrast')
    if (!n) return left('more color steps than monoCut has')
    p.set(n + '.exposure', map(b, (v) => v / 110))
    p.set(n + '.contrast', map(c, (v) => 100 + v))
    return close()
  }],
  [/^ADBE Pro Levels/, (r, p) => {
    const curve = (id: number) => {
      const [k, w, g, a, b] = [r.now(id), r.now(id + 1, 1), r.now(id + 2, 1), r.now(id + 3), r.now(id + 4, 1)]
      return (x: number) => a + (b - a) * Math.max(0, Math.min(1, (x - k) / (w - k || 0.01))) ** (1 / Math.max(0.05, g))
    }
    const moving = r.moves(4, 5, 6, 7, 8, 11, 12, 13, 14, 15, 18, 19, 20, 21, 22, 25, 26, 27, 28, 29)
    return once(p.tones({ m: curve(4), r: curve(11), g: curve(18), b: curve(25) }, 'Levels'), moving ? close('as it is at the beginning') : SAME)
  }],
  [/^ADBE (Easy )?Levels/, (r, p) => {
    const big = [3, 4, 6, 7].some((id) => Math.abs(r.now(id)) > 2)
    const part = r.now(1, 1), top = big ? 255 : 1
    const v = { black: share(r.num(3, 0), big), white: share(r.num(4, top), big), middle_: r.num(5, 1), low: share(r.num(6, 0), big), high: share(r.num(7, top), big) }
    if (part >= 5) return left('levels of the transparency')
    if (!r.moves(3, 4, 5, 6, 7)) {
      const [k, w, g, a, b] = [v.black, v.white, v.middle_, v.low, v.high].map((n) => at(n)), wide = (w - k || 0.01) / 100
      return once(p.tones({ [(['m', 'r', 'g', 'b'] as const)[part - 1] ?? 'm']: (x: number) => (a + (b - a) * Math.max(0, Math.min(1, (x - k / 100) / wide)) ** (1 / Math.max(0.05, g))) / 100 }, 'Levels'), SAME)
    }
    return once(p.effect('levels', { ...v, part: Math.max(0, part - 1) }), SAME)
  }],
  [/^ADBE CurvesCustom/, (_, p, e) => {
    const b = e.p[1]
    if (!(b instanceof Uint8Array) || b.length < 1284) return SAME
    // The program keeps the finished curves as tables, one after the other.
    const table = (k: number) => (x: number) => {
      const i = Math.max(0, Math.min(254.999, x * 255)), n = Math.floor(i), at0 = b[4 + k * 256 + n], at1 = b[5 + k * 256 + n]
      return (at0 + (at1 - at0) * (i - n)) / 255
    }
    const said = once(p.tones({ m: table(0), r: table(1), g: table(2), b: table(3) }, 'Curves'), SAME)
    return said.how === 'same' && [0.2, 0.5, 0.8].some((x) => Math.abs(table(4)(x) - x) > 0.01) ? close('without its curve for the transparency') : said
  }],
  [/^ADBE Gamma_Pedestal_Gain/, (r, p) => {
    const f = (id: number) => (x: number) => x ** (1 / Math.max(0.05, r.now(id, 1))) * r.now(id + 2, 1) + r.now(id + 1)
    return once(p.tones({ r: f(2), g: f(5), b: f(8) }, 'Gamma, pedestal, gain'), r.moves(2, 3, 4, 5, 6, 7, 8, 9, 10) ? close('as it is at the beginning') : SAME)
  }],
  [/^ADBE Exposure2?/, (r, p) => {
    const f = (id: number) => (x: number) => Math.max(0, x ** 2.2 * 2 ** r.now(id) + r.now(id + 1)) ** (1 / 2.2 / Math.max(0.05, r.now(id + 2, 1)))
    if (r.now(1, 1) === 2) return once(p.tones({ r: f(8), g: f(13), b: f(18) }, 'Exposure'), r.moves(8, 9, 10, 13, 14, 15, 18, 19, 20) ? close('as it is at the beginning') : SAME)
    if (!r.moves(3, 4, 5)) return once(p.tones({ m: f(3) }, 'Exposure'), SAME)
    const n = p.node('Exposure')
    if (!n) return left('more color steps than monoCut has')
    p.set(n + '.exposure', map(r.num(3), (v) => v / 2.2))
    const off = r.now(4), g = r.now(5, 1)
    if (off || g !== 1) p.tone((x) => Math.max(0, x ** 2.2 + off) ** (1 / 2.2 / Math.max(0.05, g)), 'Exposure: offset')
    return close()
  }],
  [/^ADBE HUE SATURATION|^ADBE Hue\/Saturation/i, (r, p) => {
    const n = p.node('Hue and saturation')
    if (!n) return left('more color steps than monoCut has')
    const bright = (id: number) => {
      const l = r.now(id) / 100
      if (l) p.tone((x) => (l > 0 ? x + (1 - x) * l : x * (1 + l)), 'Lightness')
    }
    if (r.now(7)) {
      const h = (((r.now(8) % 360) + 360) % 360) / 30, s = r.now(9, 25) / 100, tint = (l: number) => hex([0, 8, 4].map((k) => l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min((k + h) % 12 - 3, 9 - ((k + h) % 12), 1))))
      p.set(n + '.saturation', 0)
      bright(10)
      return once(p.effect('tones', { mix: 100 }, { dark: '#000000', mid: tint(0.5), light: '#ffffff' }), close())
    }
    p.set(n + '.hue', map(r.num(4), (v) => ((((v + 180) % 360) + 360) % 360) - 180))
    p.set(n + '.saturation', map(r.num(5), (v) => (v < 0 ? 100 + v : 100 + v * 2)))
    bright(6)
    return r.moves(4, 6) || r.now(2, 1) > 1 ? close('its settings for single colors are missing') : SAME
  }],
  [/^ADBE Color Balance \(HLS\)/, (r, p) => {
    const n = p.node('Hue, lightness, saturation')
    if (!n) return left('more color steps than monoCut has')
    p.set(n + '.hue', map(r.num(1), (v) => ((((v + 180) % 360) + 360) % 360) - 180))
    p.set(n + '.exposure', map(r.num(2), (v) => v / 60))
    p.set(n + '.saturation', map(r.num(3), (v) => 100 + v))
    return close()
  }],
  [/^ADBE Color Balance 2/, (r, p) => {
    const n = p.node('Color balance')
    if (!n) return left('more color steps than monoCut has')
    ;['low', 'middle', 'high'].forEach((part, i) => ['r', 'g', 'b'].forEach((c, k) => p.set(`${n}.${part}.${c}`, map(r.num(1 + i * 3 + k), (v) => v * 0.6))))
    return close()
  }],
  [/^ADBE Color Balance/, (r, p) => {
    const n = p.node('Color balance')
    if (!n) return left('more color steps than monoCut has')
    ;['r', 'g', 'b'].forEach((c, k) => p.set(`${n}.middle.${c}`, map(r.num(1 + k), (v) => v * 0.6)))
    return close()
  }],
  [/^ADBE Vibrance/, (r, p) => {
    const n = p.node('Vibrance')
    if (!n) return left('more color steps than monoCut has')
    p.set(n + '.boost', r.num(1))
    p.set(n + '.saturation', map(r.num(2), (v) => 100 + v))
    return close()
  }],
  [/^ADBE Photo ?Filter/, (r, p) => {
    const ready = ['#ec8a00', '#fa9600', '#ebb113', '#006dff', '#005dff', '#00b5ff', '#ea1a1a', '#f38417', '#f9e31c', '#19c919', '#1dcbea', '#1d35ea', '#9b1dea', '#e318e3', '#ac7a33', '#ff0000', '#0022cd', '#008c00', '#ffd500', '#00c2b1']
    const c = lum(ready[r.now(1, 1) - 1] ?? r.color(2, '#ec8a00')), d = r.now(3, 25) / 100, own = c.map((v) => 1 - d + d * v), light = r.now(4, 1) > 0 ? 0.2126 * own[0] + 0.7152 * own[1] + 0.0722 * own[2] : 1, mix = own.map((v) => Math.min(200, (100 * v) / light))
    return once(p.effect('mixer', { rr: mix[0], gg: mix[1], bb: mix[2] }), close())
  }],
  [/^ADBE Tint/, (r, p) => once(p.effect('duotone', { mix: r.num(3, 100), level: 50 }, { dark: r.color(1, '#000000'), light: r.color(2, '#ffffff') }), SAME)],
  [/^CC Toner/, (r, p) => {
    const c = r.colors()
    return once(p.effect('tones', { mix: map(r.num(7, 0), (v) => 100 - v) }, { light: c[0] ?? '#ffffff', mid: c[2] ?? '#7f6446', dark: c[4] ?? '#000000' }), close())
  }],
  [/^ADBE Tritone/, (r, p) => once(p.effect('tones', { mix: map(r.num(4, 0), (v) => 100 - v) }, { light: r.color(1, '#ffffff'), mid: r.color(2, '#7f6446'), dark: r.color(3, '#000000') }), SAME)],
  [/^ADBE Black ?& ?White/, (r, p) => {
    // Six weights become the three that come nearest to them, with white staying white.
    const six = [r.num(1, 40), r.num(2, 60), r.num(3, 40), r.num(4, 60), r.num(5, 20), r.num(6, 80)]
    const share = (k: number) => join(six, (R, Y, G, C, B, M) => {
      const all = [R + Y + M + 400, G + Y + C + 400, B + C + M + 400]
      return all[k] / 2 - (5 / 34) * (all[0] + all[1] + all[2])
    })
    const said = once(p.effect('mixer', Object.fromEntries(['r', 'g', 'b'].flatMap((to) => ['r', 'g', 'b'].map((from, k) => [to + from, share(k)])))), close())
    if (r.now(7)) p.effect('tones', { mix: 100 }, { dark: '#000000', mid: hex(lum(r.color(8, '#e1d3b3')).map((v) => v * 0.55)), light: '#ffffff' })
    return said
  }],
  [/^ADBE Fill/, (r, p) => {
    const c = r.color(2, '#ff0000')
    return once(p.effect('duotone', { mix: map(r.num(5, 1), (v) => v * 100) }, { dark: c, light: c }), r.now(6) ? close('it fills all of it') : SAME)
  }],
  [/^ADBE PSL Solid Fill/, (r, p) => once(p.effect('duotone', { mix: 100 }, { dark: r.color(1, '#0000ff'), light: r.color(1, '#0000ff') }), SAME)],
  [/^ADBE Shift Channels/, (r, p) => {
    const from = [r.now(2, 2), r.now(3, 3), r.now(4, 4)], rows: Record<number, number[]> = { 1: [0, 0, 0, 100], 2: [100, 0, 0, 0], 3: [0, 100, 0, 0], 4: [0, 0, 100, 0], 5: [21.3, 71.5, 7.2, 0], 7: [21.3, 71.5, 7.2, 0], 9: [0, 0, 0, 100], 10: [0, 0, 0, 0] }
    if (from.some((k) => !rows[k])) return left('takes a color from the hue or saturation')
    return once(p.effect('mixer', Object.fromEntries(from.flatMap((k, i) => ['r', 'g', 'b', 'k'].map((n, j) => ['rgb'[i] + n, rows[k][j]])))), r.now(1, 1) === 1 ? SAME : close('without its new transparency'))
  }],
  [/^ADBE Set Channels/, (r, p, e) => {
    const from = [r.now(2, 1), r.now(4, 2), r.now(6, 3)], other = [1, 3, 5].some((id) => e.p[id] !== undefined && e.p[id] !== 0 && e.p[id] !== e.p[0])
    if (other) return left('takes its colors from another layer')
    return once(p.effect('mixer', Object.fromEntries(from.flatMap((k, i) => ['r', 'g', 'b', 'k'].map((n, j) => ['rgb'[i] + n, k === j + 1 || (n === 'k' && k > 8 && k < 10) ? 100 : 0])))), from.every((k) => k <= 3) && r.now(8, 4) === 4 ? SAME : close())
  }],
  [/^ADBE Leave Color/, (r, p) => once(p.effect('stay', { power: r.num(1), near: r.num(3, 15), soft: r.num(4) }, { ink: r.color(2, '#ff0000') }), close())],
  [/^ADBE Invert/, (r, p) => (r.now(1, 1) > 1 ? left('turns only one channel around') : once(p.effect('negative', { mix: map(r.num(2, 0), (v) => 100 - v) }), SAME))],
  [/^ADBE Channel Mixer/i, (r, p) => {
    const parts = ['rr', 'rg', 'rb', 'rk', 'gr', 'gg', 'gb', 'gk', 'br', 'bg', 'bb', 'bk'], one = r.now(13) > 0
    return once(p.effect('mixer', Object.fromEntries(parts.map((n, i) => [n, r.num(1 + (one ? i % 4 : i), i % 5 === 0 ? 100 : 0)]))), SAME)
  }],
  [/^ADBE ShadowHighlight|^ADBE Shadow\/Highlight/, (r, p) => (p.plus('shadows', map(r.num(2, 50), (v) => v * 0.6)), p.plus('highlights', map(r.num(3, 0), (v) => -v * 0.6)), close())],
  [/^ADBE ProcAmp/, (r, p) => {
    const n = p.node('ProcAmp')
    if (!n) return left('more color steps than monoCut has')
    p.set(n + '.exposure', map(r.num(1), (v) => v / 60))
    p.set(n + '.contrast', map(r.num(2, 100), (v) => v))
    p.set(n + '.hue', map(r.num(3), (v) => ((((v + 180) % 360) + 360) % 360) - 180))
    p.set(n + '.saturation', r.num(4, 100))
    return close()
  }],
  [/^ADBE Lumetri/, lumetri],
  // --- Style
  [/^ADBE Posterize$/, (r, p) => once(p.effect('poster', { levels: r.num(1, 7) }), SAME)],
  [/^ADBE Threshold/, (r, p, e) => once(p.effect('ink', { level: map(r.num(1, /2/.test(e.match) ? 0.5 : 127.5), (v) => (/2/.test(e.match) ? v * 100 : v / 2.55)), soft: 0, lines: 0 }, { ink: '#000000', paper_: '#ffffff' }), SAME)],
  [/^ADBE Mosaic/, (r, p) => once(p.effect('mosaic', { across: r.num(1, 10), down: r.num(2, 10) }), SAME)],
  [/^ADBE Noise (Alpha|HLS)/, (r, p, e) => {
    const alpha = /Alpha/.test(e.match), one = !/2$/.test(e.match)
    if (alpha) return once(p.effect('burn', { gone: map(r.num(2), (v) => (one ? v * 100 : v) * 0.5), width: 0, grain: 2 }), close('its own pattern'))
    p.plus('grain', map(r.num(3), (v) => Math.min(100, (one ? v * 100 : v) * 1.4)))
    return close('only in the brightness')
  }],
  [/^ADBE Noise/, (r, p) => (p.plus('grain', map(r.num(1), (v) => Math.min(100, v * 1.4))), close())],
  [/^ADBE (PS )?Median|^ADBE Dust/, (r, p) => once(p.effect('paint', { grain: p.tall(map(r.num(1), (v) => v * 0.6)) }), close())],
  [/^ADBE Brush Strokes|^ADBE Cartoonify/, (r, p, e) => once(p.effect('paint', { grain: p.tall(/Brush/.test(e.match) ? r.num(2, 2) : map(r.num(2, 8), (v) => v * 0.4)) }), close())],
  [/^ADBE Scatter/, (r, p) => once(p.effect('scatter', { power: p.tall(map(r.num(1), (v) => v * 0.5)), way: r.now(2, 1) - 1, move: r.now(3) }), SAME)],
  [/^ADBE Add Grain|^VISINF Grain/, (_, p) => (p.plus('grain', 18), close())],
  [/^ADBE Find Edges/, (r, p) => {
    const keep = map(r.num(2), (v) => v * 100)
    return once(r.now(1) ? p.effect('neon', { power: 160, keep, own: 100 }) : p.effect('pencil', { hatch: 0, own: 60 }, { ink: '#101010', paper_: '#ffffff' }), close())
  }],
  [/^ADBE (Color )?Emboss/, (r, p, e) => once(p.effect('emboss', { way: r.num(1, 45), power: map(r.num(3, 100), (v) => Math.min(200, v)), keep: /Color/.test(e.match) ? 100 : 0 }), close())],
  [/^ADBE Glo2|^ADBE Glow/, (r, p) => {
    const reach = p.tall(map(r.num(3, 10), (v) => v * 0.9)), above = r.num(2, 153)
    // The brighter it has to be, the less of the picture glows.
    const power = join([r.num(4, 1), above], (v, t) => Math.min(200, v * 75 * Math.max(0.15, 1.6 - t / 255)))
    return once(p.effect('dream', { power, reach, haze: 0 }, { ink: r.now(7, 1) === 2 ? r.color(12) : '#ffffff' }), close())
  }],
  [/^ADBE PSL Outer Glow/, (r, p) => once(p.effect('aura', { reach: p.tall(r.num(2, 5)), power: map(r.num(3), (v) => 100 + v) }, { ink: r.color(1, '#fafabe') }), close())],
  [/^ADBE PSL Inner Glow/, (r, p) => once(p.effect('inner', { far: 0, soft: p.tall(r.num(2, 5)), power: map(r.num(3), (v) => 100 + v), light: 1, heart: r.now(4, 2) === 1 ? 1 : 0 }, { ink: r.color(1, '#fafabe') }), close())],
  [/^ADBE PSL (Drop|Inner) Shadow/, (r, p, e) => once(p.effect(/Drop/.test(e.match) ? 'shade' : 'inner', { power: map(r.num(5), (v) => Math.min(100, 75 + v * 0.05)), way: map(r.num(2, 120), (v) => 180 - v), far: p.tall(r.num(3, 5)), soft: p.tall(r.num(4, 5)) }, { ink: r.color(1, '#000000') }), close())],
  [/^ADBE PSL Bevel|^ADBE Bevel Alpha/, (r, p, e) => {
    const old = /Bevel Alpha/.test(e.match)
    return once(p.effect('bevel', old ? { width: p.tall(r.num(1, 2)), way: map(r.num(2, -60), (v) => v - 90), power: map(r.num(4, 0.4), (v) => v * 150), deep: map(r.num(4, 0.4), (v) => v * 150) } : { width: p.tall(r.num(4, 5)), way: map(r.num(2, 120), (v) => -v), power: map(r.num(3, 5), (v) => v * 12), deep: map(r.num(3, 5), (v) => v * 12) }, { ink: r.color(old ? 3 : 1, '#ffffff') }), close())
  }],
  [/^ADBE Alpha Glow|^ADBE Outer Glow/, (r, p) => once(p.effect('aura', { reach: p.tall(map(r.num(1, 25), (v) => v * 0.6)), power: 120 }, { ink: r.colors()[0] ?? '#ffffff' }), close())],
  [/^ADBE Drop Shadow/, (r, p) => once(p.effect('shade', { power: map(r.num(2, 127.5), (v) => v / 2.55), way: map(r.num(3, 135), (v) => v - 90), far: p.tall(r.num(4, 5)), soft: p.tall(map(r.num(5), (v) => v * 0.75)) }, { ink: r.color(1, '#000000') }), r.now(6) ? close('the picture itself is seen as well') : SAME)],
  [/^ADBE Radial Shadow/, (r, p) => {
    // The light stands somewhere, so the shadow falls away from there.
    const m = r.place(3, 25, 25), far = r.num(4, 10)
    return once(p.effect('shade', { power: map(r.num(2, 0.5), (v) => v * 100), way: join([m.x, m.y], (x, y) => (Math.atan2((50 - y) * p.h, (50 - x) * p.w) * 180) / Math.PI), far: p.tall(join([far, m.x, m.y], (v, x, y) => (v / 100) * Math.hypot(((50 - x) / 100) * p.w, ((50 - y) / 100) * p.h))), soft: p.tall(r.num(5)) }, { ink: r.color(1, '#000000') }), close())
  }],
  [/^ADBE Lens Flare/, (r, p) => once(p.effect('spark', { ...r.place(1, 40, 40), power: r.num(2, 100), flick: 0 }, { ink: '#ffb070' }), close())],
  [/^ADBE Ramp/, (r, p) => {
    const a = r.place(1, 50, 0), b = r.place(3, 50, 100)
    return once(p.effect('gradient', { x: a.x, y: a.y, x2: b.x, y2: b.y, ring: r.now(5, 1) > 1 ? 1 : 0, mix: map(r.num(7, 0), (v) => 100 - v * 100) }, { ink: r.color(2, '#000000'), other: r.color(4, '#ffffff') }), SAME)
  }],
  [/^ADBE 4ColorGradient/, (r, p) => {
    const a = r.place(1, 10, 10), b = r.place(7, 90, 90)
    return once(p.effect('gradient', { x: a.x, y: a.y, x2: b.x, y2: b.y, mix: r.num(13, 100) }, { ink: r.color(2, '#ffff00'), other: r.color(8, '#0000ff') }), close('two of its four colors'))
  }],
  [/^ADBE Fractal Noise/, (r, p) => {
    const same = r.now(9, 1) > 0, size = r.num(10, 100), kind = r.now(1, 1), blend = r.now(30, 2)
    const v = { mix: r.num(29, 100), grain: p.tall(same ? size : 100), wide: same ? 100 : r.num(11, 100), tall: same ? 100 : r.num(12, 100), turn: r.num(8), high: map(r.num(4, 100), (n) => n * (r.now(3) ? -1 : 1)), level: r.num(5), change: r.num(23), fine: map(r.num(15, 6), (n) => Math.min(10, n)), rest: r.num(17, 70), fold: kind === 2 || kind === 3 ? 1 : kind === 4 || kind === 5 ? 2 : 0, x: r.place(13).x, y: r.place(13).y, over: [3, 4, 5].includes(blend) ? 1 : 0 }
    const turned = r.now(3) > 0
    if (turned) v.high = map(v.high, Math.abs)
    return once(p.effect('clouds', v, turned ? { ink: '#ffffff', other: '#000000' } : {}), close('its own pattern of the same size, contrast and movement'))
  }],
  [/^ADBE Cell Pattern/, (r, p) => once(p.effect('clouds', { mix: 100, grain: p.tall(r.num(6, 60)), high: r.num(3, 100), change: r.num(13), fine: 1.5, fold: 1 }), close('its own pattern'))],
  [/^ADBE Grid/, (r, p) => {
    const own = r.now(2, 1), a = r.place(1), c = r.place(3, 60, 60), wide = own === 1 ? join([a.x, c.x], (x, y) => (Math.abs(y - x) / 100) * p.w) : r.num(4, 32), tall = own === 1 ? join([a.y, c.y], (x, y) => (Math.abs(y - x) / 100) * p.h) : own === 2 ? r.num(4, 32) : r.num(5, 24)
    return once(p.effect('grid', { mix: r.num(13, 100), wide: p.tall(wide), tall: p.tall(tall), line: p.tall(r.num(6, 5)), soft: p.tall(r.num(8)), keep: r.now(14, 1) === 1 ? 0 : 100, x: join([a.x, wide], (x, w) => x - (w / p.w) * 50), y: join([a.y, tall], (y, h) => y - (h / p.h) * 50) }, { ink: r.color(12, '#ffffff') }), close())
  }],
  [/^ADBE Checkerboard/, (r, p) => {
    const own = r.now(2, 2), a = r.place(1), c = r.place(3, 58, 58), wide = own === 1 ? join([a.x, c.x], (x, y) => (Math.abs(y - x) / 100) * p.w) : r.num(4, 16), tall = own === 1 ? join([a.y, c.y], (x, y) => (Math.abs(y - x) / 100) * p.h) : own === 2 ? r.num(4, 16) : r.num(5, 8)
    return once(p.effect('grid', { mix: r.num(11, 100), check: 1, wide: p.tall(wide), tall: p.tall(tall), soft: p.tall(r.num(7)), keep: r.now(12, 1) === 1 ? 0 : 100, x: a.x, y: a.y }, { ink: r.color(10, '#ffffff') }), close())
  }],
  [/^ADBE Solid Composite/, () => left('fills what is empty in the picture')],
  // --- Styles of layers. Their light comes from an angle, and shadows fall away from it.
  [/^style dropShadow/, (r, p) => once(p.effect('shade', { power: r.num('opacity', 75), way: map(r.num('localLightingAngle', 120), (v) => 180 - v), far: p.tall(r.num('distance', 5)), soft: p.tall(map(r.num('blur', 5), (v) => v * 0.8)) }, { ink: r.color('color', '#000000') }), r.now('chokeMatte') > 20 || r.now('noise') > 5 ? close('without its spread and noise') : SAME)],
  [/^style innerShadow/, (r, p) => once(p.effect('inner', { power: r.num('opacity', 75), way: map(r.num('localLightingAngle', 120), (v) => 180 - v), far: p.tall(r.num('distance', 5)), soft: p.tall(map(r.num('blur', 5), (v) => v * 0.8)) }, { ink: r.color('color', '#000000') }), SAME)],
  [/^style outerGlow/, (r, p) => once(p.effect('aura', { reach: p.tall(map(r.num('blur', 5), (v) => v * 0.9)), power: map(r.num('opacity', 75), (v) => v * 1.6) }, { ink: r.color('from', r.color('color', '#ffffbe')) }), close())],
  [/^style innerGlow/, (r, p) => once(p.effect('inner', { far: 0, soft: p.tall(map(r.num('blur', 5), (v) => v * 0.9)), power: map(r.num('opacity', 75), (v) => v * 1.4), light: 1, heart: r.now('innerGlowSource', 2) === 1 ? 1 : 0 }, { ink: r.color('from', r.color('color', '#ffffbe')) }), close())],
  [/^style bevelEmboss/, (r, p) => {
    const down = r.now('bevelDirection', 1) === 2, strong = map(r.num('strengthRatio', 100), (v) => Math.min(3, v / 100))
    return once(p.effect('bevel', { width: p.tall(r.num('blur', 5)), way: map(r.num('localLightingAngle', 120), (v) => (down ? 180 - v : -v)), power: join([r.num('highlightOpacity', 75), strong], (a, b) => a * b), deep: join([r.num('shadowOpacity', 75), strong], (a, b) => a * b) }, { ink: r.color('highlightColor', '#ffffff'), other: r.color('shadowColor', '#000000') }), close())
  }],
  [/^style solidFill/, (r, p) => once(p.effect('duotone', { mix: r.num('opacity', 100) }, { dark: r.color('color', '#ff0000'), light: r.color('color', '#ff0000') }), r.now('mode2', 2) <= 2 ? SAME : close('laid over it without its way of mixing'))],
  [/^style gradientFill/, (r, p) => {
    const round = r.now('type', 1) === 2, back = r.now('reverse') > 0, colors = [r.color('from', '#000000'), r.color('to', '#ffffff')], size = r.num('scale', 100), way = r.num('angle', 90)
    if (back) colors.reverse()
    const end = (side: number, k: 'x' | 'y') => join([way, size], (a, z) => {
      const w = (a * Math.PI) / 180, long = (Math.abs(Math.cos(w)) * p.w + Math.abs(Math.sin(w)) * p.h) / 2
      return 50 + (((side * long * z) / 100) * (k === 'x' ? Math.cos(w) : -Math.sin(w)) * 100) / (k === 'x' ? p.w : p.h)
    })
    return once(p.effect('gradient', { mix: r.num('opacity', 100), x: round ? 50 : end(-1, 'x'), y: round ? 50 : end(-1, 'y'), x2: end(1, 'x'), y2: end(1, 'y'), ring: round ? 1 : 0 }, { ink: colors[0], other: colors[1] }), r.now('many', 2) > 2 || r.now('type', 1) > 2 || r.now('mode2', 2) > 2 ? close('its first and last color') : SAME)
  }],
  [/^style frameFX/, (r, p) => {
    const kind = r.now('style', 1), size = r.num('size', 3)
    if (kind === 2) return once(p.effect('inner', { far: 0, soft: p.tall(map(size, (v) => v * 0.9)), power: map(r.num('opacity', 100), (v) => v * 4) }, { ink: r.color('color', '#ff0000') }), close('soft on its inner side'))
    return once(p.effect('outline', { width: p.tall(map(size, (v) => (kind === 3 ? v / 2 : v))), soft: 0 }, { ink: r.color('color', '#ff0000') }), kind === 1 && r.now('opacity', 100) > 98 ? SAME : close())
  }],
  [/^style /, () => left()],
  // --- Distort
  [/^ADBE Geometry/, (r, p) => {
    const same = r.now(11, 1) > 0, tall = r.num(3, 100)
    return inside(p, r, { anchor: r.place(1), place: r.place(2), tall, wide: same ? tall : r.num(4, 100), lean: r.num(5), axis: r.num(6), turn: r.num(7), alpha: r.num(8, 100) })
  }],
  [/^ADBE Tile/, (r, p) => {
    const m = r.place(1), wide = r.now(2, 100), tall = r.now(3, 100), more = r.now(4, 100) > 100 || r.now(5, 100) > 100
    const said = inside(p, r, { anchor: { x: 50, y: 50 }, place: m, wide: r.num(2, 100), tall: r.num(3, 100), turn: 0, alpha: 100, edge: r.now(6) ? 1 : 2 })
    return said.how === 'left' ? said : more ? close('repeats inside of the item, not around it') : wide < 100 || tall < 100 ? SAME : close()
  }],
  [/^ADBE Offset/, (r, p) => {
    const m = r.place(1)
    if (r.now(2) > 0.99) return SAME
    return inside(p, r, { anchor: { x: 50, y: 50 }, place: m, wide: 100, tall: 100, turn: 0, alpha: 100, edge: 2 })
  }],
  [/^ADBE Replicate|^CC RepeTile/, (r, p) => once(p.effect('tiles', { many: r.num(1, 2) }), close())],
  [/^ADBE (AE)?Crop/, (r, p) => {
    if (p.adjust) return left('cuts an adjustment layer')
    ;['cropL', 'cropT', 'cropR', 'cropB'].forEach((n, i) => p.plus(n, r.num(i + 1)))
    return r.now(6) ? close('its soft edge is missing') : SAME
  }],
  [/^ADBE Edge Feather/, (r, p) => once(p.effect('corners', { round: 0, soft: map(r.num(1), (v) => v * 0.4) }), close())],
  [/^ADBE Horizontal Flip/, (_, p) => ((p.s.flipX = p.s.flipX ? '' : '1'), p.adjust ? left('mirrors an adjustment layer') : SAME)],
  [/^ADBE Vertical Flip/, (_, p) => ((p.s.flipY = p.s.flipY ? '' : '1'), p.adjust ? left('mirrors an adjustment layer') : SAME)],
  [/^ADBE Mirror/, (r, p) => {
    const m = r.place(1)
    return once(p.effect('mirror', { way: r.num(2), shift: map(m.x, (v) => (v - 50) * 2) }), close())
  }],
  [/^ADBE Twirl/, (r, p) => once(p.effect('swirl', { turn: r.num(1), reach: map(r.num(2, 30), (v) => v * 1.4), ...r.place(3) }), close())],
  [/^ADBE Bulge/, (r, p) => once(p.effect('bulge', { power: map(r.num(4, 1), (v) => v * 45), reach: p.tall(r.num(1, 50)), ...r.place(3) }), close())],
  [/^ADBE Spherize|^CC Sphere/, (r, p) => once(p.effect('bulge', { power: 80, reach: p.tall(r.num(1, 100)), ...r.place(2) }), close())],
  [/^ADBE Lens Distortion/, (r, p) => once(p.effect('bulge', { power: map(r.num(1), (v) => Math.max(-100, Math.min(100, v))), reach: 130, x: map(r.num(3), (v) => 50 + v / 2), y: map(r.num(2), (v) => 50 + v / 2) }), close())],
  [/^ADBE Optics Compensation|^ADBE Rolling/, (r, p) => once(p.effect('bulge', { power: map(r.num(1), (v) => (r.now(2) ? 1 : -1) * Math.min(100, Math.abs(v) * 0.8)), reach: 130, ...r.place(4) }), close())],
  [/^ADBE Wave Warp/, (r, p) => once(p.effect('waves', { high: p.tall(r.num(2, 10)), wide: p.tall(r.num(3, 40)), way: map(r.num(4, 90), (v) => v - 90), flow: r.num(5, 1), phase: r.num(7), shape: [0, 0, 1, 2, 3][r.now(1, 1)] ?? 0 }), close())],
  [/^ADBE Ripple/, (r, p) => once(p.effect('ripple', { ...r.place(2), power: r.now(1) > 0 ? map(r.num(6, 20), (v) => Math.min(100, v)) : 0, width: p.tall(map(r.num(5, 20), (v) => v * 1.5)), speed: map(r.num(4, 1), (v) => Math.min(400, Math.abs(v) * 100)) }), close())],
  [/^ADBE Magnify/, (r, p) => once(p.effect('bulge', { power: map(r.num(3, 150), (v) => Math.min(100, (v - 100) * 0.8)), reach: p.tall(map(r.num(2, 100), (v) => v * 1.2)), ...r.place(1) }), close())],
  [/^ADBE Displacement Map/, (r, p) => once(p.effect('melt', { power: join([r.num(3, 5), r.num(5, 5)], (a, b) => Math.min(400, Math.max(Math.abs(a), Math.abs(b)) * 2)), grain: 20 }), close('its own turbulence instead of the other layer'))],
  [/^ADBE Roughen Edges/, (r, p) => once(p.effect('rough', { deep: p.tall(r.num(2, 8)), grain: p.tall(map(r.num(5, 100), (v) => v * 0.45)), sharp: map(r.num(3, 1), (v) => Math.min(100, v * 60)), change: r.num(9), fine: map(r.num(8, 2), (v) => Math.min(6, v + 1)), stain: [2, 5, 7].includes(r.now(1, 1)) ? 80 : 0 }, { ink: r.color(10, '#993300') }), close())],
  [/^ADBE Polar Coordinates/, (r, p) => once(p.effect('polar', { power: map(r.num(1), (v) => v * 100), back: r.now(2, 2) === 2 ? 1 : 0 }), SAME)],
  [/^ADBE Turbulent Displace|^CC Ripple Pulse/, (r, p) => once(p.effect('melt', { power: r.num(2, 50), grain: p.tall(r.num(3, 100)), fine: r.num(5, 1), change: r.num(6) }), close('its own turbulence'))],
  [/^ADBE Corner Pin/, (r, p) => {
    const [a, b, c, d] = [r.place(1, 0, 0), r.place(2, 100, 0), r.place(3, 0, 100), r.place(4, 100, 100)]
    return once(p.effect('pinned', { ax: a.x, ay: a.y, bx: b.x, by: b.y, cx: c.x, cy: c.y, dx: d.x, dy: d.y }), [a, b, c, d].some((q) => at(q.x) < 0 || at(q.x) > 100 || at(q.y) < 0 || at(q.y) > 100) ? close('corners outside of the item are cut off') : SAME)
  }],
  [/^ADBE Basic 3D/, (r, p) => {
    if (p.adjust) return left('turns an adjustment layer in space')
    p.s.space = '1'
    p.plus('turn', r.num(1))
    p.plus('tilt', map(r.num(2), (v) => -v))
    p.plus('z', map(r.num(3), (v) => v))
    return close()
  }],
  [/^ADBE Mesh Warp|^ADBE MESH|^ADBE BEZMESH|^ADBE Liquify|^ADBE Puppet|^ADBE FreePin/, () => left()],
  // --- Appearing
  [/^ADBE Linear Wipe/, (r, p) => once(p.effect('wipe', { shown: map(r.num(1), (v) => 100 - v), way: map(r.num(2, 90), (v) => v + 90), soft: map(r.num(3), (v) => Math.min(100, (v / p.w) * 100)) }), SAME)],
  [/^ADBE Radial Wipe/, (r, p) => once(p.effect('clock', { shown: map(r.num(1), (v) => 100 - v), way: r.num(2), ...r.place(3), back: r.now(4, 1) === 1 ? 1 : 0, soft: map(r.num(5), (v) => Math.min(100, v / 5)) }), SAME)],
  [/^ADBE Venetian Blinds/, (r, p) => once(p.effect('slats', { shown: map(r.num(1), (v) => 100 - v), way: map(r.num(2), (v) => v), many: Math.max(1, Math.min(80, p.w / Math.max(1, r.now(3, 20)))), after: 0 }), SAME)],
  [/^ADBE Block Dissolve/, (r, p) => once(p.effect('burn', { gone: r.num(1), width: 0, grain: 12 }), close())],
  [/^ADBE Gradient Wipe/, (r, p) => once(p.effect('burn', { gone: map(r.num(1), (v) => v * 100), width: 0, grain: 60 }), close('its own pattern instead of the other layer'))],
  [/^ADBE Strobe/, (r, p) => once(p.effect('flash', { power: map(r.num(2), (v) => 100 - v), rate: map(r.num(4, 1), (v) => 60 / Math.max(0.05, v)), fade: map(r.num(3, 0.5), (v) => Math.max(1, Math.min(100, (v / Math.max(0.05, r.now(4, 1))) * 100))) }, { ink: r.color(1) }), close())],
  // --- Seeing through
  [/^ADBE Ultra Key|^Keylight|^ADBE (Linear )?Color Key|^ADBE Chroma|^ADBE Blue Screen|^ADBE Color (Range|Difference)|^ADBE Difference Matte/, (r, p, e) => {
    if (p.adjust) return left('keys an adjustment layer')
    if (/Difference Matte/.test(e.match)) return left('compares it with another layer')
    if (/Color Key$/.test(e.match) && e.p[4] !== undefined) (p.set('keyTol', map(r.num(2), (v) => Math.min(100, v / 1.8))), p.set('keySoft', 4), p.set('keySpill', 0))
    else if (/Linear Color Key/.test(e.match)) (p.set('keyTol', map(r.num(5), (v) => Math.min(100, v * 1.2))), p.set('keySoft', r.num(6, 10)), p.set('keySpill', 0))
    p.s.keyColor = (/Linear Color Key2/.test(e.match) ? r.color(3, '#0000ff') : r.colors()[0]) ?? '#00b140'
    return close('check its tolerance')
  }],
  [/^ADBE Extract/, (r, p) => {
    const [low, high, a, b] = [r.num(3), r.num(4, 255), r.num(5), r.num(6)].map((v) => map(v, (n) => n / 2.55)), top = r.now(4, 255) >= 254.5, other = r.now(7) > 0
    if (!top && r.now(3) > 0.5) return once(p.effect('luma', { from: join([low, a], (x, y) => Math.max(0, x - y)), to: map(low, (v) => Math.max(1, v)), other: other ? 1 : 0 }), close('without its upper end'))
    return once(p.effect('luma', top ? { from: join([low, a], (x, y) => Math.max(0, x - y)), to: map(low, (v) => Math.max(0.5, v)), other: other ? 1 : 0 } : { from: high, to: join([high, b], (x, y) => Math.min(100, x + Math.max(0.5, y))), other: other ? 0 : 1 }), close())
  }],
  [/^ADBE Luma Key/, (r, p, e) => {
    if (e.p[5] === undefined && e.p[4] === undefined) return once(p.effect('luma', { from: r.num(2, 0), to: map(r.num(1, 60), (v) => Math.max(1, v)) }), close())
    const kind = r.now(1, 2), edge = map(r.num(2), (v) => v / 2.55)
    if (kind > 2) return left('keys one brightness in the middle')
    return once(p.effect('luma', { from: map(edge, (v) => Math.max(0, v - 2)), to: map(edge, (v) => Math.min(100, v + 2)), other: kind === 1 ? 1 : 0 }), close())
  }],
  [/^ADBE Unmult/, (_, p) => once(p.effect('luma', { from: 0, to: 60 }), close())],
  [/^ADBE Simple Choker/, (r, p) => once(p.effect('choke', { move: p.tall(map(r.num(2), (v) => -v)) }), SAME)],
  [/^ADBE Matte Choker/, (r, p) => once(p.effect('choke', { move: p.tall(join([r.num(1, 4), r.num(2, 75)], (a, b) => (-a * b) / 200)), soft: p.tall(map(r.num(1, 4), (v) => v * 0.4)) }), close())],
  [/^ADBE Spill|^ADBE KeyCleaner|^ADBE Remove Color/, () => left('part of the keying, which monoCut does with “Remove a color”')],
  [/^ADBE Set Matte/, () => left('takes its shape from another layer. A layer above can do that here: “Cut out the layer below”')],
  // --- Not needed here
  [/^Pseudo\/|^ADBE Slider Control|^ADBE (Checkbox|Color|Point|Point3D|Angle|Layer|Dropdown) Control/, () => SAME],
  [/^ADBE CM Wiggle/, (r, p, e) => {
    const all = /rama/.test(e.match), speed = map(r.num(1, 1), (v) => Math.min(400, v * 40)), turn = all ? r.num(4, 30) : /Rotation/.test(e.match) ? r.num(2, 30) : 0, power = all ? r.num(3, 25) : /Position/.test(e.match) ? r.num(2, 50) : 0
    return once(p.effect('shaking', { power: p.tall(map(power, (v) => Math.min(100, v * 6))), speed, turn: map(turn, (v) => Math.min(100, v * 2)) }), close('it shakes in its own way'))
  }],
  [/^ADBE Apply Color LUT/, (_, p, e) => {
    const [name] = looksIn(e), got = name ? p.extra?.(name) : undefined
    if (!got || !('lut' in got)) return left(name ? 'the color table ' + missing(name) : 'a color table, which you can add as a file under Color')
    const n = p.node('Color table')
    if (!n) return left('there are more color steps than fit')
    p.s[n + '.lut'] = got.lut
    return SAME
  }],
  [/^ADBE Paint/, () => left('strokes drawn by hand')],
  [/^ADBE Auto(Color|Contrast|Levels)|^ADBE Equalize/, () => left('measures the picture itself')],
  [/^ADBE (Echo|Posterize Time|Timewarp|OFMotionBlur|Time Displacement)|^CC (Force Motion|Wide Time)/, () => left('mixes other moments of the clip')],
  [/^ADBE SubspaceStabilizer|Warp Stabilizer|^ADBE Rolling Shutter/, () => left('it was calculated for the clip in the other program')],
]
/** What a plug-in or an effect nobody knows does, judged by its name. */
const GUESSES: [RegExp, Maker][] = [
  [/shak|wiggl|tremor|quake|twitch|jitter/i, (_, p) => once(p.effect('shaking', { power: 35 }), close())],
  [/chromatic|aberration|rgb|fringe|prism/i, (_, p) => once(p.effect('fringe', { power: 60 }), close())],
  [/glitch|data ?mosh|distortion.*signal|bad ?tv/i, (_, p) => once(p.effect('blocks', { power: 40 }), close())],
  [/vhs|vcr|tape|analog/i, (_, p) => once(p.effect('tape'), close())],
  [/old ?film|damage|8 ?mm|16 ?mm|scratch/i, (_, p) => once(p.effect('oldfilm'), close())],
  [/grain|noise/i, (_, p) => (p.plus('grain', 18), close())],
  [/leak/i, (_, p) => once(p.effect('leak'), close())],
  [/flare|optical/i, (_, p) => once(p.effect('spark', { power: 90 }), close())],
  [/shine|\brays?\b|volumetric|god ?ray|light burst/i, (_, p) => once(p.effect('rays'), close())],
  [/streak|anamorphic/i, (_, p) => once(p.effect('streaks'), close())],
  [/starglow|glint|sparkle/i, (_, p) => once(p.effect('glints'), close())],
  [/glow|bloom|diffus|halation/i, (_, p) => once(p.effect('dream', { power: 60, haze: 10 }, { ink: '#ffffff' }), close())],
  [/vignet/i, (_, p) => (p.plus('vignette', 40), close())],
  [/halftone|dots?\b/i, (_, p) => once(p.effect('halftone'), close())],
  [/kaleid/i, (_, p) => once(p.effect('kaleido'), close())],
  [/mirror|reflect/i, (_, p) => once(p.effect('mirror'), close())],
  [/pixel|mosaic/i, (_, p) => once(p.effect('mosaic'), close())],
  [/tile/i, (_, p) => once(p.effect('tiles'), close())],
  [/zoom ?blur|radial/i, (_, p) => once(p.effect('rush'), close())],
  [/directional|motion ?blur|rsmb/i, () => left('blur from movement')],
  [/blur|defocus/i, (_, p) => (p.set('blur', 6), close())],
  [/sharp|detail|clarity/i, (_, p) => once(p.effect('crisp', { mix: 60 }), close())],
  [/twirl|swirl/i, (_, p) => once(p.effect('swirl'), close())],
  [/turbul|warp|heat/i, (_, p) => once(p.effect('melt', { power: 20 }), close())],
  [/bleach|silver/i, (_, p) => once(p.effect('silver'), close())],
  [/cartoon|toon|paint/i, (_, p) => once(p.effect('paint'), close())],
  [/letterbox|cine ?bars/i, (_, p) => once(p.effect('bars'), close())],
  [/rounded? corner/i, (_, p) => once(p.effect('corners', { round: 10 }), close())],
]
function lumetri(r: Read, p: Paint, e: Effect): Said {
  const used = (ids: number[], defs: Record<number, number> = {}) => ids.some((id) => e.p[id] instanceof Curve || (typeof e.p[id] === 'number' && Math.abs(r.now(id) - (defs[id] ?? 0)) > 1e-4))
  const on = (id: number) => r.now(id, 1) > 0, lost: string[] = []
  let any = false
  const node = (name: string) => {
    const n = p.node(name)
    if (!n) lost.push('color steps')
    else any = true
    return n
  }
  // A table for the camera comes first, and one for the look before the creative settings.
  const look = (from: number, to: number, name: string) => {
    for (const path of looksIn(e, from, to)) {
      const got = p.extra?.(path), n = got && 'lut' in got ? node(name) : undefined
      if (n) p.s[n + '.lut'] = (got as { lut: string }).lut
      else if (!got) lost.push(missing(path))
    }
  }
  look(0, 23, 'Lumetri: input table')
  if (on(3) && used([7, 8, 11, 12, 13, 14, 15, 16, 20], { 20: 100 })) {
    const n = node('Lumetri: basic')
    if (n) {
      p.set(n + '.temperature', map(r.num(7), (v) => v * 0.5))
      p.set(n + '.tint', map(r.num(8), (v) => v * 0.5))
      p.set(n + '.exposure', map(r.num(11), (v) => v / 1.3))
      p.set(n + '.contrast', map(r.num(12), (v) => 100 + v * 0.45))
      p.set(n + '.highlights', map(r.num(13), (v) => v * 0.6))
      p.set(n + '.shadows', map(r.num(14), (v) => v * 0.6))
      p.set(n + '.gain.m', map(r.num(15), (v) => v * 0.2))
      p.set(n + '.lift.m', map(r.num(16), (v) => v * 0.2))
      p.set(n + '.saturation', r.num(20, 100))
    }
  }
  if (on(23)) look(23, 30, 'Lumetri: look')
  if (on(23) && used([28, 29, 30, 31], { 31: 100 })) {
    const n = node('Lumetri: creative')
    if (n) {
      if (used([28])) p.set(n + '.lift.m', map(r.num(28), (v) => v * 0.25))
      p.set(n + '.boost', r.num(30))
      p.set(n + '.saturation', r.num(31, 100))
      if (used([29])) p.set(n + '.sharpen', map(r.num(29), (v) => Math.max(0, v * 0.5)))
    }
  }
  if (used([51])) {
    if (r.now(51) < 0 || r.moves(51)) (p.plus('vignette', map(r.num(51), (v) => Math.max(0, Math.min(100, -v * 22)))), (any = true))
    else lost.push('a white vignette')
  }
  const table = (id: number) => (e.p[id] instanceof Uint8Array ? (e.p[id] as Uint8Array) : new Uint8Array())
  const lines = on(37) ? curvesOf(table(39)) : []
  if (lines.some((l) => l.some(([x, y]) => Math.abs(x - y) > 1e-4))) {
    const n = node('Lumetri: curves')
    if (n) for (const [i, part] of ['m', 'r', 'g', 'b'].entries()) if (lines[i]?.some(([x, y]) => Math.abs(x - y) > 1e-4)) p.c[`${n}.${part}`] = lines[i]
  }
  if (on(37) && [42, 106, 108, 110, 112].some((id) => curvesOf(table(id)).some((l) => l.length))) lost.push('curves over hue and saturation')
  if (on(46) && numbersOf(table(47)).some((v, i) => Math.abs(v - (i % 3 === 1 ? 0.5 : 0)) > 1e-4)) lost.push('color wheels')
  if (numbersOf(table(32)).some((v) => Math.abs(v) > 1e-4)) lost.push('tint wheels')
  if (at(r.num(68)) && [81, 82, 83, 84, 85, 86, 87, 88, 89, 90].some((id) => Math.abs(r.now(id)) > 1e-3 && r.now(id) !== 100)) lost.push('the second color selection')
  if (!any && !lost.length) return SAME
  return any ? close(lost.length ? 'without ' + lost.join(', ') : undefined) : left(lost.join(', '))
}
const numbersOf = (b: Uint8Array) => {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  return Array.from({ length: b.length >> 3 }, (_, i) => v.getFloat64(i * 8, true))
}
/** Curves lie behind each other: what kind, how many points, and room for 32 of them. */
export function curvesOf(b: Uint8Array): [number, number][][] {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), out: [number, number][][] = []
  for (let from = 0; from + 520 <= b.length; from += 520) {
    const n = Math.min(32, v.getUint32(from + 4, true)), points = Array.from({ length: n }, (_, i): [number, number] => [v.getFloat64(from + 8 + i * 16, true), v.getFloat64(from + 16 + i * 16, true)])
    if (!points.every((q) => q.every((x) => x >= -0.01 && x <= 1.01))) return []
    const sorted = points.sort((q, w) => q[0] - w[0]).filter((q, i, all) => !i || q[0] - all[i - 1][0] > 1e-3)
    out.push(sorted.slice(0, 15).concat(sorted.length > 15 ? [sorted[sorted.length - 1]] : []).map(([x, y]) => [Math.max(0, Math.min(1, x)), Math.max(0, Math.min(1, y))]))
  }
  return out
}

export function translate(e: Effect, p: Paint): Said {
  const r = new Read(e)
  try {
    for (const [name, make] of RULES) if (name.test(e.match)) return make(r, p, e)
    for (const [name, make] of GUESSES) if (name.test(e.name) || name.test(e.match)) {
      const said = make(r, p, e)
      return said.how === 'left' ? said : close('monoCut’s own effect of that kind, with its usual settings')
    }
  } catch (error) {
    return left(String((error as Error).message ?? error))
  }
  return left()
}

/** Transitions, by the names inside of the files and by what they are called. */
export function transition(match: string, name: string, way = 0, back = false): { id: string; how: How } {
  const all = `${match} ${name}`, side = (base: string) => base + '-' + (['right', 'left', 'down', 'up'][({ 0: 0, 1: 1, 2: 2, 3: 3 } as Record<number, number>)[way] ?? 0] ?? 'right')
  const table: [RegExp, string, How][] = [
    [/Impact_Dissolve|Cross Dissolve|Film Dissolve|Smooth ?Cut|Morph/i, 'dissolve', 'same'],
    [/Dip To Black|Fade (Through|To) Black|Dip to Color/i, 'black', 'same'],
    [/Dip To White/i, 'white', 'same'],
    [/Flash/i, 'flash', 'close'],
    [/Whip|Smooth Slide/i, 'whip-left', 'close'],
    [/Clock|Radial Wipe|Pinwheel|Wedge/i, 'clock', 'close'],
    [/Iris|Circle|Oval|Diamond|Star Wipe/i, 'iris', 'close'],
    [/Venetian|Blinds/i, 'blinds', 'close'],
    [/Band|Slash|Split|Strips/i, 'strips', 'close'],
    [/Push/i, side('push'), 'close'],
    [/Slide|Page|Peel|Turn Away|Cover|Center Merge/i, side('slide'), 'close'],
    [/Wipe|Barn|Insert|Checker/i, side('wipe'), 'close'],
    [/Cross Zoom|Zoom|Stretch|Swing/i, 'zoom', 'close'],
    [/Spin|Rotat|Swirl/i, 'spin', 'close'],
    [/Glitch|Block/i, 'glitch', 'close'],
    [/Blur/i, 'blur', 'close'],
    [/Burn|Light Leak/i, 'burn', 'close'],
    [/Dissolve|Fade|Blend/i, 'dissolve', 'close'],
  ]
  const found = table.find(([re]) => re.test(all))
  let id = found?.[1] ?? 'dissolve'
  if (back) id = id.replace(/(left|right|up|down)$/, (w) => ({ left: 'right', right: 'left', up: 'down', down: 'up' })[w]!)
  return { id, how: found?.[2] ?? 'close' }
}

/** Ways to mix two pictures that no browser has, and the nearest one that it has. */
export const BLEND: Record<string, [string, How]> = {
  normal: ['', 'same'], add: ['lighter', 'same'], dissolve: ['', 'close'], 'linear-burn': ['color-burn', 'close'], 'darker-color': ['darken', 'close'], 'lighter-color': ['lighten', 'close'],
  'vivid-light': ['hard-light', 'close'], 'linear-light': ['hard-light', 'close'], 'pin-light': ['hard-light', 'close'], 'hard-mix': ['hard-light', 'close'], subtract: ['difference', 'close'], divide: ['color-dodge', 'close'],
}
