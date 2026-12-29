// The panel for drawings: every group, line, color and step in the order in which they are read, and the
// ready-made drawings of the library.
import { el } from './controls'
import { around, FIELDS, KINDS, now, type Drawing, type Step, type Tone, type Value } from './drawing'
import { line, pickOne, press, section, sync, tick } from './inspector'
import type { Layer } from './layers'
import { target } from './target'

type Loose = Record<string, unknown> & Step
const drawing = () => target().look?.d
/** The list that holds a step, found by the way through the groups. */
function listAt(d: Drawing | undefined, way: number[]): Step[] | undefined {
  let list = d?.list
  for (const i of way.slice(0, -1)) {
    const s = list?.[i]
    list = s?.is === 'group' ? s.list : undefined
  }
  return list
}
const stepAt = (d: Drawing | undefined, way: number[]) => listAt(d, way)?.[way[way.length - 1]] as Loose | undefined
const edit = (way: number[], fn: (s: Loose, list: Step[]) => void, tag = '') =>
  target().change((look) => {
    const s = stepAt(look.d, way)
    if (s) fn(s, listAt(look.d, way)!)
  }, tag && tag + way.join('.'))
/** Set a value now: moving ones get a key at this moment. */
function put(old: Value | undefined, v: number, t: number): Value {
  if (!Array.isArray(old)) return v
  const time = Math.max(0, Math.round(t)), same = old.find((k) => k.t === time)
  return same ? old.map((k) => (k === same ? { ...k, v } : k)) : [...old, { t: time, v, e: 'smooth' as const }].sort((a, b) => a.t - b.t)
}
type Field = [name: string, label: string, low: number, high: number, usual: number]
const number = (way: number[], field: Field, what: string) => valueRow(field, what, () => stepAt(drawing(), way) as Record<string, unknown> | undefined, (fn, tag) => edit(way, fn as (s: Loose) => void, tag))
/** A number with a button for keys. `at` finds what holds it, `edit` changes that. */
export function valueRow([name, label, lo, hi, def]: Field, what: string, at: () => Record<string, unknown> | undefined, edit: (fn: (s: Record<string, unknown>) => void, tag?: string) => void) {
  const row = el('label', '', 'mini'), input = el('input'), key = el('button', '◆', 'key'), head = el('span'), own = () => at()?.[name] as Value | undefined
  Object.assign(input, { type: 'number', step: 'any', min: lo, max: hi })
  input.setAttribute('aria-label', `${label} of ${what}`)
  input.onchange = () => {
    const v = input.valueAsNumber
    if (Number.isFinite(v)) edit((s) => (s[name] = put(own(), Math.max(lo, Math.min(hi, v)), target().time)), name)
  }
  key.title = 'Add or remove a key here. With keys it moves over time.'
  key.setAttribute('aria-label', `Key for ${label} of ${what}`)
  key.onclick = (e) => {
    e.preventDefault()
    edit((s) => {
      const t = Math.max(0, Math.round(target().time)), old = own(), v = now(old, t, def)
      if (!Array.isArray(old)) return void (s[name] = [{ t, v, e: 'smooth' }])
      const rest = old.filter((k) => Math.abs(k.t - t) > 20)
      s[name] = rest.length === old.length ? put(old, v, t) : rest.length ? rest : v
    })
  }
  head.append(label, key)
  row.append(head, input)
  sync(() => {
    const v = own(), keys = Array.isArray(v)
    if (document.activeElement !== input) input.value = String(Math.round(now(v, target().time, def) * 100) / 100)
    key.setAttribute('aria-pressed', String(keys && v.some((k) => Math.abs(k.t - target().time) <= 20)))
    key.classList.toggle('has', keys)
  })
  return row
}
function tint(way: number[], what: string) {
  const row = el('div', '', 'prop tint'), input = el('input'), own = () => stepAt(drawing(), way)?.color as Tone | undefined
  input.type = 'color'
  input.setAttribute('aria-label', `Color of ${what}`)
  const here = () => {
    const c = own(), t = target().time
    return typeof c === 'string' || !c ? c || '#ffffff' : (c.filter((k) => k.t <= t).pop() ?? c[0]).c
  }
  input.oninput = () =>
    edit(way, (s) => {
      const c = own(), now = here()
      // Of a color that moves, the key that rules this moment changes.
      s.color = Array.isArray(c) ? c.map((k) => (k.c === now ? { ...k, c: input.value } : k)) : input.value
    }, 'color')
  row.append(el('span', 'Color'), input)
  sync(() => void (document.activeElement !== input && (input.value = here())))
  return row
}
const NEW: Record<string, () => Step> = {
  group: () => ({ is: 'group', list: [] }), rect: () => ({ is: 'rect', w: 200, h: 120 }), ellipse: () => ({ is: 'ellipse', w: 160, h: 160 }), star: () => ({ is: 'star', points: 5, outer: 100, inner: 45 }),
  fill: () => ({ is: 'fill', color: '#ffffff' }), stroke: () => ({ is: 'stroke', color: '#ffffff', width: 8 }), trim: () => ({ is: 'trim', to: 60 }), repeat: () => ({ is: 'repeat', count: 3, x: 120, y: 0 }),
  corners: () => ({ is: 'corners', by: 20 }), grow: () => ({ is: 'grow', by: 10 }), pucker: () => ({ is: 'pucker', by: 30 }), zigzag: () => ({ is: 'zigzag', by: 10, many: 5 }), twist: () => ({ is: 'twist', by: 60 }), wiggle: () => ({ is: 'wiggle', by: 10, many: 2, speed: 3 }), join: () => ({ is: 'join', how: 'merge' }),
}
function adder(way: number[]) {
  const pick = el('select')
  pick.setAttribute('aria-label', way.length ? 'Add to this group' : 'Add to the drawing')
  pick.add(new Option(way.length ? 'Add to this group…' : 'Add…', ''))
  for (const id of Object.keys(NEW)) pick.add(new Option(KINDS[id as Step['is']], id))
  pick.onchange = () => {
    const made = NEW[pick.value]?.()
    pick.value = ''
    if (!made) return
    target().change((look) => {
      const list = way.length ? (stepAt(look.d, way) as { list?: Step[] } | undefined)?.list : look.d?.list
      // Colors and steps work on what stands above them, new lines need to stand above their color.
      const last = ['group', 'rect', 'ellipse', 'star'].includes(made.is)
      if (list) last ? list.unshift(made) : list.push(made)
    })
  }
  return pick
}
/** Of an illustration with thousands of parts, only the first ones get a row. */
const MOST = 150
function rows(list: Step[], way: number[], left: { n: number }): HTMLElement[] {
  return list.flatMap((s, i) => {
    if (left.n-- <= 0) return []
    const own = [...way, i], what = s.name || KINDS[s.is], card = el('div', '', 'effect-card step'), head = el('div', '', 'line'), title = el('strong', what)
    const move = (by: number) =>
      edit(own, (_, l) => {
        const [x] = l.splice(i, 1)
        l.splice(i + by, 0, x)
      })
    head.append(title, tick('Use', () => !stepAt(drawing(), own)?.off, (v) => edit(own, (x) => (v ? delete x.off : (x.off = true)))))
    if (i) head.append(press('↑', () => move(-1), `Move ${what} up`))
    if (i < list.length - 1) head.append(press('↓', () => move(1), `Move ${what} down`))
    head.append(press('Remove', () => edit(own, (_, l) => l.splice(i, 1)), `Remove ${what}`))
    card.append(head)
    if ((s.is === 'fill' || s.is === 'stroke') && !s.grad) card.append(tint(own, what))
    const fields = (FIELDS[s.is] ?? []).filter(([name]) => s.is !== 'group' || !['ax', 'ay', 'skew', 'axis'].includes(name) || (s as unknown as Loose)[name] !== undefined).filter(([name]) => s.is !== 'star' || !name.startsWith('inner') || s.inner !== undefined)
    if (fields.length) card.append(line(...fields.map((f) => number(own, f, what))))
    if (s.is === 'join') card.append(pickOne('How', [['merge', 'Together'], ['add', 'Add'], ['subtract', 'Take away'], ['intersect', 'Where they meet'], ['exclude', 'Leave out where they meet']], () => (stepAt(drawing(), own)?.how as string) ?? 'merge', (v) => edit(own, (x) => (x.how = v))))
    if (s.is === 'path' && s.lines.length > 1) card.append(el('small', `Its line moves: ${s.lines.length} steps.`))
    if (s.is === 'group') card.append(...rows(s.list, own, left), adder(own))
    return [card]
  })
}
export function drawingPanel() {
  const left = { n: MOST }, d = drawing(), all = d ? rows(d.list, [], left) : []
  section('Drawing', [], el('p', 'Read from the top: a color paints every line above it, and what stands higher lies in front.'), ...all, left.n < 0 && el('small', 'It has more parts than fit here.'), adder([]), press('Fit the frame around it', fit, 'Makes the blue frame as large as what is drawn'))
}
function fit() {
  const t = target(), l = (t as unknown as { layer: Layer }).layer, old = t.look?.d
  if (!old) return
  const box = around(old.list, l.from, l.to)
  if (!box) return
  const k = l.width / old.box[2], ax = t.get('anchorX'), ay = t.get('anchorY'), px = old.box[0] + (ax / 100) * old.box[2], py = old.box[1] + (ay / 100) * old.box[3], width = k * box[2]
  if (width < 1 || width > 400) throw Error('The drawing is too large or too small for a frame of its own.')
  // The turning point stays on the same spot of the drawing, so nothing on the picture moves.
  l.width = width
  t.change((look) => {
    look.d = { ...old, box }
    look.v = { ...look.v, ratio: Math.max(0.1, Math.min(1000, (box[3] / box[2]) * 100)), anchorX: Math.max(-2000, Math.min(2000, ((px - box[0]) / box[2]) * 100)), anchorY: Math.max(-2000, Math.min(2000, ((py - box[1]) / box[3]) * 100)) }
  })
}

const rise = (from: number, to: number, a: number, b: number): Value => [{ t: a, v: from, e: 'out' }, { t: b, v: to }]
const sheet = (name: string, about: string, w: number, h: number, list: Step[], width: number): [string, string, Drawing, number] => [name, about, { box: [-w / 2, -h / 2, w, h], list }, width]
export const DRAWINGS: [name: string, about: string, drawing: Drawing, width: number][] = [
  sheet('Burst', 'Lines that shoot out from the middle', 400, 400, [
    { is: 'group', name: 'Rays', list: [
      { is: 'path', open: true, lines: [{ t: 0, p: [0, -60, 0, 0, 0, 0, 0, -190, 0, 0, 0, 0] }] },
      { is: 'trim', from: [{ t: 150, v: 0, e: 'out' }, { t: 700, v: 100 }], to: rise(0, 100, 0, 500) },
      { is: 'stroke', color: '#ffffff', width: 12 },
      { is: 'repeat', count: 12, x: 0, y: 0, turn: 30 },
    ] },
  ], 25),
  sheet('Rings', 'Circles that grow one after another', 400, 400, [0, 1, 2].map((i): Step => ({ is: 'group', name: `Ring ${i + 1}`, alpha: [{ t: 300 + i * 160, v: 100, e: 'in' }, { t: 1100 + i * 160, v: 0 }], list: [
    { is: 'ellipse', w: rise(0, 380, i * 160, 1000 + i * 160), h: rise(0, 380, i * 160, 1000 + i * 160) }, { is: 'stroke', color: '#ffffff', width: [{ t: i * 160, v: 26, e: 'out' }, { t: 1000 + i * 160, v: 3 }] },
  ] })), 25),
  sheet('Box that draws itself', 'A frame with round corners', 640, 360, [
    { is: 'rect', w: 620, h: 340 }, { is: 'corners', by: 28 }, { is: 'trim', to: rise(0, 100, 0, 1200) }, { is: 'stroke', color: '#ffffff', width: 10 },
  ], 40),
  sheet('Dots', 'A pattern of dots that appears', 520, 280, [
    { is: 'group', name: 'Row', list: [{ is: 'ellipse', x: -220, y: -100, w: rise(0, 26, 0, 500), h: rise(0, 26, 0, 500) }, { is: 'fill', color: '#ffffff' }, { is: 'repeat', count: 12, x: 40 }, { is: 'repeat', count: 6, x: 0, y: 40 }] },
  ], 30),
  sheet('Waiting', 'A wheel that never stops turning', 200, 200, [
    { is: 'group', turn: Array.from({ length: 41 }, (_, i) => ({ t: i * 1000, v: i * 360 })), list: [{ is: 'ellipse', w: 160, h: 160 }, { is: 'trim', from: 0, to: 70 }, { is: 'stroke', width: 18, grad: { x1: 80, y1: 0, x2: -80, y2: 0, stops: [{ t: 0, p: [0, 1, 1, 1, 1, 1, 1, 1, 1, 0.1] }] } }] },
  ], 12),
  sheet('Dashed way', 'A dashed line that keeps running', 600, 200, [
    { is: 'path', open: true, lines: [{ t: 0, p: [-280, 60, 0, 0, 120, -200, 280, -60, -120, 200, 0, 0] }] }, { is: 'stroke', color: '#ffffff', width: 8, dash: [24, 20], shift: [{ t: 0, v: 0 }, { t: 60000, v: -6000 }] },
  ], 40),
  sheet('Hand-drawn blob', 'Its edge trembles like a pencil line', 400, 400, [
    { is: 'ellipse', w: 320, h: 320 }, { is: 'wiggle', by: 14, many: 3, speed: 4, smooth: true }, { is: 'fill', color: '#ffffff', alpha: 18 }, { is: 'stroke', color: '#ffffff', width: 8 },
  ], 25),
  sheet('Badge', 'A star with many teeth and a ring', 400, 400, [
    { is: 'group', name: 'Ring', list: [{ is: 'ellipse', w: 250, h: 250 }, { is: 'stroke', color: '#202026', width: 6 }] },
    { is: 'group', name: 'Teeth', list: [{ is: 'star', points: 24, outer: 190, inner: 164, outerRound: 40, innerRound: 40 }, { is: 'fill', color: '#ffffff' }] },
  ], 25),
]
