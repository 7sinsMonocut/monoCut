// Which of monoCut's own effects stands for an effect of another program. The names are the ones the
// programs use inside of their files. Every entry says whether the result is the same or only close.
import { at, Curve, isPair, join, map, type Effect, type Num, type Pair } from './model'
import { still, type Paint } from './paint'

export type How = 'same' | 'close' | 'left'
export interface Said { how: How; note?: string }
const SAME: Said = { how: 'same' }
const close = (note?: string): Said => ({ how: 'close', note })
const left = (note?: string): Said => ({ how: 'left', note })
const once = (done: boolean, said: Said): Said => (done ? said : left('the same effect twice on one item'))

/** Reads the settings of one effect. */
class Read {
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
  // --- Blur and sharpness
  [/^ADBE Gaussian Blur|^ADBE Fast Blur/, (r, p) => blur(p, r.num(1), r.now(2, 1))],
  [/^Impact_Blur_FX/, (r, p) => blur(p, r.num(3))],
  [/^ADBE Box Blur2|^ADBE Box Blur/, (r, p) => (blur(p, map(r.num(1), (v) => (v * Math.sqrt(Math.max(1, r.now(2, 1)) / 3)) / 0.3), r.now(3, 1)), close())],
  [/^ADBE Camera Lens Blur|^ADBE Lens Blur|^CC Lens Blur/, (r, p) => (blur(p, map(r.num(1), (v) => v * 1.6)), close('soft instead of lens-shaped'))],
  [/^ADBE Smart Blur|^ADBE Bilateral|^ADBE Compound Blur|^ADBE Channel Blur/, (r, p) => (blur(p, map(r.num(1), (v) => v * 0.5)), close('blurs everything alike'))],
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
  [/^ADBE (Easy Levels|Levels|Pro Levels)/, (r, p) => {
    const big = [3, 4, 6, 7].some((id) => Math.abs(r.now(id)) > 2)
    const part = r.now(1, 1), top = big ? 255 : 1
    const v = { black: share(r.num(3, 0), big), white: share(r.num(4, top), big), middle_: r.num(5, 1), low: share(r.num(6, 0), big), high: share(r.num(7, top), big) }
    if (part >= 5) return left('levels of the transparency')
    if (!r.moves(3, 4, 5, 6, 7) && part <= 1) {
      const [k, w, g, a, b] = [v.black, v.white, v.middle_, v.low, v.high].map((n) => at(n)), wide = (w - k || 0.01) / 100
      return once(p.tone((x) => (a + (b - a) * Math.max(0, Math.min(1, (x - k / 100) / wide)) ** (1 / Math.max(0.05, g))) / 100, 'Levels'), SAME)
    }
    return once(p.effect('levels', { ...v, part: Math.max(0, part - 1) }), SAME)
  }],
  [/^ADBE Exposure2?/, (r, p) => {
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
    if (r.now(6)) {
      const h = r.now(7), s = r.now(8, 25) / 100, tint = (l: number) => hex([0, 8, 4].map((k) => l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min((k + h / 30) % 12 - 3, 9 - ((k + h / 30) % 12), 1))))
      p.set(n + '.saturation', 0)
      return once(p.effect('tones', { mix: 100 }, { dark: '#000000', mid: tint(0.5), light: '#ffffff' }), close())
    }
    p.set(n + '.hue', map(r.num(3), (v) => ((((v + 180) % 360) + 360) % 360) - 180))
    p.set(n + '.saturation', map(r.num(4), (v) => (v < 0 ? 100 + v : 100 + v * 2)))
    const l = r.now(5) / 100
    if (l) p.tone((x) => (l > 0 ? x + (1 - x) * l : x * (1 + l)), 'Lightness')
    return r.moves(3) ? close() : SAME
  }],
  [/^ADBE Color Balance \(HLS\)/, (r, p) => {
    const n = p.node('Hue, lightness, saturation')
    if (!n) return left('more color steps than monoCut has')
    p.set(n + '.hue', map(r.num(1), (v) => ((((v + 180) % 360) + 360) % 360) - 180))
    p.set(n + '.exposure', map(r.num(2), (v) => v / 60))
    p.set(n + '.saturation', map(r.num(3), (v) => 100 + v))
    return close()
  }],
  [/^ADBE Color Balance/, (r, p) => {
    const n = p.node('Color balance')
    if (!n) return left('more color steps than monoCut has')
    ;['low', 'middle', 'high'].forEach((part, i) => ['r', 'g', 'b'].forEach((c, k) => p.set(`${n}.${part}.${c}`, map(r.num(1 + i * 3 + k), (v) => v * 0.6))))
    return close()
  }],
  [/^ADBE Vibrance/, (r, p) => {
    const n = p.node('Vibrance')
    if (!n) return left('more color steps than monoCut has')
    p.set(n + '.boost', r.num(1))
    p.set(n + '.saturation', map(r.num(2), (v) => 100 + v))
    return close()
  }],
  [/^ADBE Photo Filter/, (r, p) => {
    const c = lum(r.color(2, '#ec8a00')), d = r.now(3, 25) / 100, most = Math.max(...c, 0.01), mix = c.map((v) => 100 * (1 - d + (d * v) / most))
    return once(p.effect('mixer', { rr: mix[0], gg: mix[1], bb: mix[2] }), close())
  }],
  [/^ADBE Tint/, (r, p) => once(p.effect('duotone', { mix: r.num(3, 100), level: 50 }, { dark: r.color(1, '#000000'), light: r.color(2, '#ffffff') }), SAME)],
  [/^ADBE Tritone|^CC Toner/, (r, p) => once(p.effect('tones', { mix: map(r.num(4, 0), (v) => 100 - v) }, { light: r.color(1, '#ffffff'), mid: r.color(2, '#7f643f'), dark: r.color(3, '#000000') }), SAME)],
  [/^ADBE Black ?& ?White/, (_, p) => {
    const n = p.node('Black and white')
    if (n) p.set(n + '.saturation', 0)
    return n ? close() : left('more color steps than monoCut has')
  }],
  [/^ADBE Fill/, (r, p) => {
    const c = r.color(3, '#ff0000')
    return once(p.effect('duotone', { mix: map(r.num(7, 1), (v) => (v <= 1 ? v * 100 : v)) }, { dark: c, light: c }), SAME)
  }],
  [/^ADBE Invert/, (r, p) => (r.now(1, 1) > 1 ? left('turns only one channel around') : once(p.effect('negative', { mix: map(r.num(2, 0), (v) => 100 - v) }), SAME))],
  [/^ADBE Channel Mixer/, (r, p) => {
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
  [/^ADBE Threshold/, (r, p) => once(p.effect('ink', { level: map(r.num(1, 128), (v) => v / 2.55), soft: 0, lines: 0 }, { ink: '#000000', paper_: '#ffffff' }), SAME)],
  [/^ADBE Mosaic/, (r, p) => once(p.effect('mosaic', { across: r.num(1, 10), down: r.num(2, 10) }), SAME)],
  [/^ADBE Noise/, (r, p) => (p.plus('grain', map(r.num(1), (v) => Math.min(100, v * 1.4))), close())],
  [/^ADBE Add Grain|^VISINF Grain/, (_, p) => (p.plus('grain', 18), close())],
  [/^ADBE Find Edges/, (r, p) => once(r.now(1) ? p.effect('neon', { power: 160, keep: 0, own: 100 }) : p.effect('pencil', { hatch: 0, own: 60 }, { ink: '#101010', paper_: '#ffffff' }), close())],
  [/^ADBE (Color )?Emboss/, (r, p, e) => once(p.effect('emboss', { way: r.num(1, 45), power: map(r.num(3, 100), (v) => Math.min(200, v)), keep: /Color/.test(e.match) ? 100 : 0 }), close())],
  [/^ADBE Glo2|^ADBE Glow/, (r, p) => {
    const reach = p.tall(map(r.num(3, 10), (v) => v * 0.9)), power = map(r.num(4, 1), (v) => Math.min(200, v * 75))
    return once(p.effect('dream', { power, reach, haze: 0 }, { ink: r.now(7, 1) === 2 ? r.color(12) : '#ffffff' }), close())
  }],
  [/^ADBE Alpha Glow|^ADBE Outer Glow/, (r, p) => once(p.effect('aura', { reach: p.tall(map(r.num(1, 25), (v) => v * 0.6)), power: 120 }, { ink: r.colors()[0] ?? '#ffffff' }), close())],
  [/^ADBE Drop Shadow/, (r, p) => once(p.effect('shade', { power: map(r.num(2, 50), (v) => (v > 100 ? v / 2.55 : v)), way: map(r.num(3, 135), (v) => v - 90), far: p.tall(r.num(4, 5)), soft: p.tall(map(r.num(5), (v) => v * 0.75)) }, { ink: r.color(1, '#000000') }), SAME)],
  [/^ADBE Radial Shadow/, (r, p) => once(p.effect('shade', { power: map(r.num(2, 50), (v) => (v > 100 ? v / 2.55 : v)), far: p.tall(r.num(4, 5)), soft: p.tall(r.num(5)) }, { ink: r.color(1, '#000000') }), close())],
  [/^ADBE Lens Flare/, (r, p) => once(p.effect('spark', { ...r.place(1, 25, 25), power: r.num(2, 100), flick: 0 }, { ink: '#ffb070' }), close())],
  [/^ADBE Ramp/, (r, p) => {
    const a = r.place(1, 50, 0), b = r.place(3, 50, 100)
    return once(p.effect('gradient', { x: a.x, y: a.y, x2: b.x, y2: b.y, ring: r.now(5, 1) > 1 ? 1 : 0, mix: map(r.num(7, 0), (v) => 100 - v) }, { ink: r.color(2, '#000000'), other: r.color(4, '#ffffff') }), SAME)
  }],
  [/^ADBE 4ColorGradient/, (r, p) => once(p.effect('gradient', { x: 0, y: 0, x2: 100, y2: 100, mix: map(r.num(11, 100), (v) => v) }, { ink: r.color(2, '#ffff00'), other: r.color(8, '#0000ff') }), close('two of its four colors'))],
  [/^ADBE Fractal Noise|^ADBE Cell Pattern/, (r, p) => once(p.effect('mist', { power: 100, grain: map(r.num(12, 100), (v) => Math.max(5, Math.min(300, v * 0.6))) }, { ink: '#ffffff' }), close('its own pattern'))],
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
  [/^ADBE Optics Compensation|^ADBE Lens Distortion|^ADBE Rolling/, (r, p) => once(p.effect('bulge', { power: map(r.num(1), (v) => (r.now(2) ? 1 : -1) * Math.min(100, Math.abs(v) * 0.8)), reach: 130 }), close())],
  [/^ADBE Wave Warp/, (r, p) => once(p.effect('waves', { high: p.tall(r.num(2, 10)), wide: p.tall(r.num(3, 40)), way: map(r.num(4, 90), (v) => v - 90), flow: r.num(5, 1), phase: r.num(7), shape: [0, 0, 1, 2, 3][r.now(1, 1)] ?? 0 }), close())],
  [/^ADBE Ripple/, (r, p) => once(p.effect('ripple', { ...r.place(2), power: 40 }), close())],
  [/^ADBE Turbulent Displace|^ADBE Displacement|^CC Ripple Pulse/, (r, p) => once(p.effect('melt', { power: r.num(2, 50), grain: p.tall(r.num(3, 100)), fine: r.num(5, 1), change: r.num(6) }), close('its own turbulence'))],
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
  [/^ADBE Polar Coordinates|^ADBE Mesh Warp|^ADBE BEZMESH|^ADBE Liquify|^ADBE Puppet|^ADBE FreePin/, () => left()],
  // --- Appearing
  [/^ADBE Linear Wipe/, (r, p) => once(p.effect('wipe', { shown: map(r.num(1), (v) => 100 - v), way: map(r.num(2, 90), (v) => v + 90), soft: map(r.num(3), (v) => Math.min(100, (v / p.w) * 100)) }), SAME)],
  [/^ADBE Radial Wipe/, (r, p) => once(p.effect('clock', { shown: map(r.num(1), (v) => 100 - v), way: r.num(2), ...r.place(3), back: r.now(4, 1) === 1 ? 1 : 0, soft: map(r.num(5), (v) => Math.min(100, v / 5)) }), SAME)],
  [/^ADBE Venetian Blinds/, (r, p) => once(p.effect('slats', { shown: map(r.num(1), (v) => 100 - v), way: map(r.num(2), (v) => v), many: Math.max(1, Math.min(80, p.w / Math.max(1, r.now(3, 20)))), after: 0 }), SAME)],
  [/^ADBE Block Dissolve|^ADBE Gradient Wipe/, (r, p) => once(p.effect('burn', { gone: r.num(1), width: 0, grain: 12 }), close())],
  // --- Seeing through
  [/^ADBE Ultra Key|^Keylight|^ADBE (Linear )?Color Key|^ADBE Chroma|^ADBE Blue Screen|^ADBE Color Range|^ADBE Difference Matte/, (r, p) => {
    if (p.adjust) return left('keys an adjustment layer')
    p.s.keyColor = r.colors()[0] ?? '#00b140'
    return close('check its tolerance')
  }],
  [/^ADBE Luma Key|^ADBE Extract/, (r, p, e) => {
    const extract = /Extract/.test(e.match)
    return once(p.effect('luma', extract ? { from: map(r.num(1), (v) => v / 2.55), to: map(r.num(3, 32), (v) => Math.min(100, v / 2.55 + 5)) } : { from: map(r.num(2, 0), (v) => v), to: map(r.num(1, 60), (v) => Math.max(1, v)) }), close())
  }],
  [/^ADBE Simple Choker|^ADBE Matte Choker|^ADBE Remove Color/, () => left('monoCut tightens edges only on its own cut-outs')],
  // --- Not needed here
  [/^ADBE Slider Control|^ADBE (Checkbox|Color|Point|Point3D|Angle|Layer|Dropdown) Control/, () => SAME],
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
  for (const [id, v] of Object.entries(e.p)) if (v instanceof Uint8Array && v.length > 8 && v.length < 4096 && Number(id) < 30) {
    const name = /[^\\/\0]+\.(cube|look|3dl|itx)/i.exec(new TextDecoder('utf-16le').decode(v)) ?? /[^\\/\0]+\.(cube|look|3dl|itx)/i.exec(new TextDecoder().decode(v))
    if (name) lost.push(`the look “${name[0]}”, which you can add as a file under Color`)
  }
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
