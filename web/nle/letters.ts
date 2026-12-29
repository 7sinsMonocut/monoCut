// The animation of single letters in After Effects: animators with their selectors, put into the form of
// monoCut's own letter animators. Lengths stay pixels here, build.ts knows how large the letters are.
import type { Animator, Picker } from '../animator'
import { Curve, join, map, type Moment, type Num } from './model'
import { groupOf, nameOf, nums, type Group, type Values } from './rifx'
import { numbers, type Told } from './vectors'

export type RawAnimator = Animator<Num, string | Moment<string>[]>
/** These are pixels, or thousandths of the letter height for the distance of letters. */
export const LENGTHS = ['x', 'y', 'ax', 'ay', 'blur', 'leading', 'outline'] as const

/** Presets list every property there is. Those that nobody added are marked as hidden. */
const added = (v: Values | undefined): v is Values => !!v && (v.flags & 2) === 0
const hex = (v: number[]) => '#' + [1, 2, 3].map((i) => Math.max(0, Math.min(255, Math.round(v[i] ?? 0))).toString(16).padStart(2, '0')).join('')
const HOWS = ['add', 'subtract', 'intersect', 'min', 'max', 'differ'] as const, BYS = ['sign', 'mark', 'word', 'line'] as const, SHAPES = ['square', 'up', 'down', 'triangle', 'round', 'smooth'] as const
const still = (n: Num) => (typeof n === 'number' ? n : n.at(n.times[0]))

export function lettersOf(g: Group, told: Told): RawAnimator[] {
  const turns = Math.round(still(numbers(g.sub('ADBE Text More Options'), 'ADBE Text Anchor Point Option', [1], told)[0]))
  return g.sub('ADBE Text Animators').every('ADBE Text Animator').flatMap((part): RawAnimator[] => {
    const own = groupOf(part), p = own.sub('ADBE Text Animator Properties'), out: RawAnimator = { pick: [] }, list = part.body.find((c) => c.id === ':tdgp'), name = nameOf(list)
    if (!own.on) return []
    if (name) out.name = name.slice(0, 200)
    const has = (match: string) => added(p.value('ADBE Text ' + match)), get = (match: string, usual: number[]) => numbers(p, 'ADBE Text ' + match, usual, told)
    const put = (name: keyof RawAnimator, v: Num, usual: number) => {
      if (v instanceof Curve || Math.abs(v - usual) > 1e-9) (out as unknown as Record<string, Num>)[name] = v
    }
    const two = (match: string, usual: number, a: keyof RawAnimator, b: keyof RawAnimator) => {
      if (!has(match)) return
      const [x, y] = get(match, [usual, usual])
      put(a, x, usual)
      put(b, y, usual)
    }
    const one = (match: string, usual: number, name: keyof RawAnimator) => has(match) && put(name, get(match, [usual])[0], usual)
    two('Position 3D', 0, 'x', 'y')
    two('Position', 0, 'x', 'y')
    two('Anchor Point 3D', 0, 'ax', 'ay')
    two('Anchor Point', 0, 'ax', 'ay')
    two('Scale 3D', 100, 'sx', 'sy')
    two('Scale', 100, 'sx', 'sy')
    one('Skew', 0, 'skew')
    one('Skew Axis', 0, 'axis')
    one('Rotation X', 0, 'tilt')
    one('Rotation Y', 0, 'spin')
    one('Rotation', 0, 'turn')
    if (has('Opacity') || has('Fill Opacity')) put('alpha', join([has('Opacity') ? get('Opacity', [100])[0] : 100, has('Fill Opacity') ? get('Fill Opacity', [100])[0] : 100], (a, b) => (a * b) / 100), 100)
    if (has('Blur')) put('blur', join(get('Blur', [0, 0]), (a, b) => (a + b) / 2), 0)
    if (has('Tracking Amount')) put('spacing', map(get('Tracking Amount', [0])[0], (v) => v / 10), 0)
    if (has('Line Spacing')) put('leading', get('Line Spacing', [0, 0])[1], 0)
    one('Stroke Width', 0, 'outline')
    one('Fill Hue', 0, 'hue')
    one('Fill Saturation', 0, 'sat')
    one('Fill Brightness', 0, 'light')
    one('Character Offset', 0, 'step')
    for (const [match, to] of [['Fill Color', 'color'], ['Stroke Color', 'line']] as const) {
      const v = p.value('ADBE Text ' + match)
      if (!added(v)) continue
      if (v.script) told.close.add('the color of its letters stays as it begins')
      const row = v.keys.filter((k) => k.v.length >= 4)
      if (row.length > 1) out[to] = row.map((k) => ({ t: k.t, v: hex(k.v), ...(k.hold && { hold: true }) }))
      else if ((row[0]?.v ?? v.v).length >= 4) out[to] = hex(row[0]?.v ?? v.v)
    }
    if (has('Character Replace')) told.lost.add('that its letters are replaced by a fixed one')
    if (has('Position 3D') && still(get('Position 3D', [0, 0, 0])[2])) told.lost.add('the depth of its letters')
    if (turns >= 2 && turns <= 4) out.around = (['word', 'line', 'all'] as const)[turns - 2]
    for (const s of own.sub('ADBE Text Selectors').parts) {
      const q = groupOf(s)
      if (!q.on) continue
      const more = q.sub('ADBE Text Range Advanced'), read = (from: Group, match: string, usual: number) => numbers(from, 'ADBE Text ' + match, [usual], told)[0]
      const pick = <T extends Picker<Num>>(from: Group, made: T): T => {
        const usual = s.match === 'ADBE Text Wiggly Selector' ? 3 : 1, by = BYS[Math.round(still(read(from, 'Range Type2', 1))) - 1], how = HOWS[Math.round(still(read(from, 'Selector Mode', usual))) - 1]
        if (by && by !== 'mark') made.by = by
        if (how && how !== HOWS[usual - 1]) made.how = how
        return made
      }
      const set = (to: object, name: string, v: Num, usual: number) => {
        if (v instanceof Curve || Math.abs(v - usual) > 1e-9) (to as Record<string, Num>)[name] = v
      }
      if (s.match === 'ADBE Text Selector') {
        const made: Extract<Picker<Num>, { is: 'range' }> = pick(more, { is: 'range' }), count = Math.round(still(read(more, 'Range Units', 1))) === 2, unit = count ? 'Index ' : 'Percent '
        if (count) made.count = true
        set(made, 'from', read(q, unit + 'Start', 0), 0)
        // Presets keep the places in percent as 0 to 100, some files as 0 to 1.
        set(made, 'to', read(q, unit + 'End', count ? 0 : 100), 100)
        set(made, 'shift', read(q, unit + 'Offset', 0), 0)
        const shape = SHAPES[Math.round(still(read(more, 'Range Shape', 1))) - 1]
        if (shape && shape !== 'square') made.shape = shape
        else set(made, 'soft', read(more, 'Selector Smoothness', 100), 100)
        set(made, 'high', read(more, 'Levels Max Ease', 0), 0)
        set(made, 'low', read(more, 'Levels Min Ease', 0), 0)
        set(made, 'much', read(more, 'Selector Max Amount', 100), 100)
        if (still(read(more, 'Randomize Order', 0)) > 0) {
          made.mixed = map(read(more, 'Random Seed', 0), (v) => Math.floor(Math.abs(v)) + 1)
          told.close.add('its letters come in another mixed order')
        }
        out.pick.push(made)
      } else if (s.match === 'ADBE Text Wiggly Selector') {
        const made: Extract<Picker<Num>, { is: 'chance' }> = pick(q, { is: 'chance' })
        set(made, 'most', read(q, 'Wiggly Max Amount', 100), 100)
        set(made, 'least', read(q, 'Wiggly Min Amount', -100), -100)
        set(made, 'speed', read(q, 'Temporal Freq', 2), 2)
        set(made, 'alike', read(q, 'Character Correlation', 50), 50)
        const seed = Math.round(still(read(q, 'Wiggly Random Seed', 0)))
        if (seed) made.seed = seed
        if (still(read(q, 'Wiggly Lock Dim', 0)) > 0) made.one = true
        told.close.add('its letters shake as strongly and as fast, but in their own way')
        out.pick.push(made)
      } else if (s.match === 'ADBE Text Expressible Selector') {
        const v = q.value('ADBE Text Expressible Amount')
        if (!v) continue
        if (v.script) out.pick.push(pick(q, { is: 'formula', code: v.script.replace(/\r\n?/g, '\n').slice(0, 20000) }))
        else out.pick.push(pick(q, { is: 'range', how: 'intersect', much: nums(v)[0] ?? 100 }))
      }
    }
    return Object.keys(out).some((k) => !['pick', 'name', 'around'].includes(k)) ? [out] : []
  })
}
