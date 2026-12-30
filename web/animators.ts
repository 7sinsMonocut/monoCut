// The panel for letter animators and the ready-made ones of the library.
import { BYS, CHANGES, HOWS, ORDERS, PICKS, program, SHAPES, type Animator, type Picker, type Tone } from './animator'
import { emit, toast } from './bus'
import { el } from './controls'
import { valueRow } from './drawings'
import { liveCard } from './gallery'
import { line, pickOne, press, section, sync, tick } from './inspector'
import type { Key, Look } from './look'
import { CueTarget, LayerTarget, target } from './target'
import { textArt } from './titles'

const all = () => target().look?.a ?? []
const edit = (i: number, fn: (a: Animator) => void, tag = '') =>
  target().change((look) => {
    const a = look.a?.[i]
    if (a) fn(a)
  }, tag && 'mover' + i + tag)
type Loose = Record<string, unknown>
const TONES: ['color' | 'line', string][] = [['color', 'Color'], ['line', 'Outline color']]
const shown = (a: Animator) => CHANGES.filter(([n]) => a[n as keyof Animator] !== undefined)
/** Which rows there are. When it changes, the panel is built again. */
export const moverShape = (look: Look | null | undefined) => JSON.stringify(look?.a?.map((a) => [a.name, Object.keys(a),  !!a.late, a.pick.map((p) => [p.is, p.is === 'range' && [p.shape, !!p.count]])]) ?? 0)

function adder(label: string, options: [string, string][], add: (id: string) => void) {
  const pick = el('select')
  pick.setAttribute('aria-label', label)
  pick.add(new Option(label + '…', ''))
  for (const [id, name] of options) pick.add(new Option(name, id))
  pick.onchange = () => {
    const id = pick.value
    pick.value = ''
    if (id) add(id)
  }
  return pick
}
function tint(i: number, name: 'color' | 'line', label: string) {
  const row = el('div', '', 'prop tint'), input = el('input'), own = () => all()[i]?.[name] as Tone | undefined
  input.type = 'color'
  input.setAttribute('aria-label', `${label} of animator ${i + 1}`)
  const here = () => {
    const c = own(), t = target().time
    return typeof c === 'string' || !c ? c || '#ffffff' : (c.filter((k) => k.t <= t).pop() ?? c[0]).c
  }
  input.oninput = () => edit(i, (a) => {
    const c = own(), now = here()
    a[name] = Array.isArray(c) ? c.map((k) => (k.c === now ? { ...k, c: input.value } : k)) : input.value
  }, name)
  row.append(el('span', label), input, press('×', () => edit(i, (a) => delete a[name]), 'Remove ' + label.toLowerCase()))
  sync(() => void (document.activeElement !== input && (input.value = here())))
  return row
}
function picker(i: number, n: number, p: Picker) {
  const card = el('div', '', 'effect-card step'), head = el('div', '', 'line'), kind = PICKS[p.is], what = `${kind.name} ${n + 1}`, at = () => all()[i]?.pick[n] as unknown as Loose | undefined
  const change = (fn: (s: Loose) => void, tag = '') => edit(i, (a) => a.pick[n] && fn(a.pick[n] as unknown as Loose), tag && n + tag)
  head.append(el('strong', kind.name), tick('Use', () => !at()?.off, (v) => change((s) => (v ? delete s.off : (s.off = true)))), press('Remove', () => edit(i, (a) => a.pick.splice(n, 1)), `Remove ${what}`))
  card.append(head, el('small', kind.about))
  const usual = p.is === 'chance' ? 'intersect' : 'add', choose = (label: string, name: string, list: [string, string][], def: string) => pickOne(label, list, () => (at()?.[name] as string) ?? def, (v) => change((s) => (v === def ? delete s[name] : (s[name] = v))))
  if (p.is === 'formula') {
    const code = el('textarea'), told = el('small')
    Object.assign(code, { rows: 4, spellcheck: false, maxLength: 20000 })
    code.setAttribute('aria-label', what)
    const check = () => {
      const made = program(code.value)
      told.textContent = typeof made === 'string' ? 'It cannot be read: ' + made : 'It knows time, textIndex, textTotal, selectorValue, Math, linear, ease, wiggle and random. The result is a strength in percent.'
    }
    code.oninput = check
    code.onchange = () => change((s) => (s.code = code.value))
    sync(() => {
      if (document.activeElement !== code) (code.value = String(at()?.code ?? '')), check()
    })
    card.append(code, told)
  }
  card.append(choose('Counts', 'by', BYS, 'mark'))
  if (p.is === 'range') card.append(choose('Shape', 'shape', SHAPES, 'square'), pickOne('Measured in', [['', 'Percent'], ['1', 'Pieces']], () => (at()?.count ? '1' : ''), (v) => change((s) => (v ? (s.count = true) : delete s.count))))
  if (p.is === 'chance') card.append(tick('All changes together', () => !!at()?.one, (v) => change((s) => (v ? (s.one = true) : delete s.one))))
  // A soft edge belongs to the even shape, ease to all others.
  const square = p.is === 'range' && (p.shape ?? 'square') === 'square', fields = kind.fields.filter(([f]) => p.is !== 'range' || (f === 'soft' ? square : f === 'high' || f === 'low' ? !square : true))
  card.append(line(...fields.map((f) => valueRow(f, what, at, change))))
  if (n && p.is !== 'formula') card.append(choose('With the ones before', 'how', HOWS, usual))
  return card
}
export function letterPanel() {
  const list = all()
  section(
    'Letter animators', [],
    el('p', list.length ? 'The change below is what a letter looks like where the picker is at 100 %.' : 'A change such as “lower and see-through”, and a picker that runs through the letters.'),
    ...list.map((a, i) => {
      const card = el('div', '', 'effect-card'), head = el('div', '', 'line'), at = () => all()[i] as unknown as Loose | undefined, what = a.name || `Animator ${i + 1}`
      head.append(el('strong', what), tick('Use', () => !at()?.off, (v) => edit(i, (x) => (v ? delete x.off : (x.off = true)))), press('Remove', () => target().change((look) => void look.a?.splice(i, 1)), 'Remove ' + what))
      card.append(head)
      const fields = shown(a)
      if (fields.length)
        card.append(line(...fields.map((f) => {
          const row = valueRow(f, what, at, (fn, tag) => edit(i, (x) => fn(x as unknown as Loose), tag))
          const drop = el('button', '×', 'key')
          drop.title = `Remove ${f[1]}`
          drop.setAttribute('aria-label', drop.title)
          drop.onclick = (e) => (e.preventDefault(), edit(i, (x) => delete (x as unknown as Loose)[f[0]]))
          row.firstElementChild!.append(drop)
          return row
        })))
      for (const [n, label] of TONES) if (a[n] !== undefined) card.append(tint(i, n, label))
      const free: [string, string][] = [...CHANGES.filter(([n]) => a[n as keyof Animator] === undefined).map((f): [string, string] => [f[0], f[1]]), ...TONES.filter(([n]) => a[n] === undefined)]
      card.append(adder('Add a change', free, (id) => edit(i, (x) => ((x as unknown as Loose)[id] = id === 'color' || id === 'line' ? '#ff4f87' : id === 'alpha' ? 0 : id === 'sx' || id === 'sy' ? 0 : id === 'turn' ? 45 : id === 'step' ? 5 : 50))))
      card.append(pickOne('Turns and grows', [['', 'Every letter'], ['word', 'Every word'], ['line', 'Every line'], ['all', 'All together']], () => (at()?.around as string) ?? '', (v) => edit(i, (x) => (v ? (x.around = v as 'word') : delete x.around))))
      const later = [valueRow(['late', 'Each one later by ms', -10000, 10000, 0], what, at, (fn, tag) => edit(i, (x) => { fn(x as unknown as Loose); if (!x.late) delete x.late }, tag))]
      // It is one number for the whole text, so it has no keys.
      later[0].querySelector('.key')?.remove()
      if (a.late) {
        const choose = (label: string, name: 'order' | 'lateBy', options: [string, string][], def: string) => pickOne(label, options, () => (at()?.[name] as string) ?? def, (v) => edit(i, (x) => (v === def ? delete x[name] : ((x as unknown as Loose)[name] = v))))
        later.push(choose('Who begins', 'order', ORDERS, ''), choose('One after another', 'lateBy', BYS, 'mark'))
      }
      card.append(...later)
      card.append(...a.pick.map((p, n) => picker(i, n, p)))
      card.append(adder('Add a picker', Object.entries(PICKS).map(([id, p]): [string, string] => [id, p.name]), (id) => edit(i, (x) => x.pick.push(id === 'formula' ? { is: 'formula', code: 'Math.sin(time * 4 - textIndex * 0.6) * 100' } : id === 'chance' ? { is: 'chance' } : { is: 'range' }))))
      return card
    }),
    press('Add an animator', () => target().change((look) => (look.a ??= []).push({ y: 60, alpha: 0, pick: [{ is: 'range', from: run(0, 100, start(), 1000) }] }))),
  )
}
/** Where keys begin: at the start of the item, on its own clock. */
const start = () => {
  const t = target()
  return t instanceof LayerTarget ? Math.round(t.layer.from) : 0
}
const run = (a: number, b: number, from: number, long: number, e: Key['e'] = 'linear'): Key[] => [{ t: from, v: a, e }, { t: from + long, v: b, e: 'linear' }]
/** Another amount for every letter, which stays the same all the time. */
const ANY = (seed: number): Picker => ({ is: 'chance', speed: 0, alike: 0, seed })
type Ready = [name: string, about: string, make: (t: number) => Animator[], sample?: string]
const READY: Ready[] = [
  ['Typewriter', 'Letters appear one after another', (t) => [{ alpha: 0, pick: [{ is: 'range', soft: 0, from: run(0, 100, t, 1200) }] }]],
  ['Soft rise', 'A soft edge runs through while letters come up', (t) => [{ y: 90, alpha: 0, pick: [{ is: 'range', shape: 'up', low: 60, high: 0, shift: run(-100, 100, t, 1500) }] }]],
  ['Out of the blur', 'Wide, blurred letters come together', (t) => [{ blur: 60, alpha: 0, spacing: 40, sx: 150, sy: 150, pick: [{ is: 'range', shape: 'up', shift: run(-100, 100, t, 1500, 'out') }] }]],
  ['Mixed up', 'Letters flash up in a mixed order', (t) => [{ alpha: 0, sx: 180, sy: 180, pick: [{ is: 'range', mixed: 4, from: run(0, 100, t, 1100) }] }]],
  ['Follow me', 'Each letter makes the same move a little later', (t) => [{ y: [{ t, v: 140, e: 'out' }, { t: t + 450, v: -18, e: 'smooth' }, { t: t + 650, v: 0, e: 'linear' }], alpha: run(0, 100, t, 300), pick: [], late: 60 }]],
  ['Spring', 'Letters swing into their size, one by one', () => [{ sx: 0, sy: 0, turn: 30, pick: [{ is: 'formula', code: 't = time - textIndex * 0.05;\nt < 0 ? 100 : 100 * Math.cos(t * 14) / Math.exp(t * 7)' }] }]],
  ['Spinning drop', 'Letters fall, turning around themselves', (t) => [{ y: -180, turn: -180, alpha: 0, pick: [{ is: 'range', shape: 'up', low: 40, shift: run(-100, 100, t, 1400) }] }]],
  ['Code', 'Other letters turn into the right ones', (t) => [{ step: 12, color: '#54f08a', pick: [{ is: 'range', from: run(0, 100, t, 1500) }] }, { alpha: 0, pick: [{ is: 'range', soft: 0, from: run(0, 100, t, 700) }] }], 'DECODE'],
  ['Color sweep', 'A color runs through the text', (t) => [{ color: '#ff4f87', y: -14, pick: [{ is: 'range', shape: 'smooth', from: 0, to: 45, shift: run(-45, 100, t, 1400) }] }]],
  ['Words one by one', 'Every word comes up out of nothing', (t) => [{ y: 80, alpha: 0, blur: 30, around: 'word', pick: [{ is: 'range', by: 'word', from: run(0, 100, t, 1300) }] }], 'Word by word'],
  ['Nervous', 'Every letter shakes on its own', () => [{ x: 9, y: 12, turn: 9, pick: [{ is: 'chance', speed: 8, alike: 0 }] }]],
  ['Water', 'Letters swim slowly, neighbors together', () => [{ y: 28, turn: 12, pick: [{ is: 'chance', speed: 0.8, alike: 70 }] }]],
  ['Running wave', 'A wave without an end', () => [{ y: -30, pick: [{ is: 'formula', code: 'Math.sin(time * 5 - textIndex * 0.6) * 100' }] }]],
  ['Tumbling together', 'Letters tumble in from far apart', (t) => [{ spacing: run(120, 0, t, 1100, 'out'), alpha: run(0, 100, t, 160), pick: [] }, { tilt: run(420, 0, t, 1200, 'out'), turn: run(150, 0, t, 1200, 'out'), pick: [ANY(3)] }, { spin: run(260, 0, t, 1200, 'out'), pick: [ANY(8)] }]],
  ['From above and below', 'Letters come from different heights and turn', (t) => [{ alpha: run(0, 100, t, 160), pick: [] }, { y: run(420, 0, t, 1100, 'out'), turn: run(70, 0, t, 1100, 'out'), pick: [ANY(5)] }, { tilt: run(300, 0, t, 1100, 'out'), pick: [ANY(9)] }]],
  ['Swing into line', 'Wide letters turn to the front and close up', (t) => [{ spacing: run(90, 0, t, 1000, 'out'), pick: [] }, { spin: run(-100, 0, t, 800, 'out'), alpha: run(0, 100, t, 200), pick: [], late: 50 }]],
  ['Out of space', 'Letters gather from everywhere, near and far', (t) => [{ alpha: run(0, 100, t, 250), pick: [] }, { x: run(420, 0, t, 1300, 'out'), spin: run(300, 0, t, 1300, 'out'), pick: [ANY(2)] }, { y: run(300, 0, t, 1300, 'out'), tilt: run(200, 0, t, 1300, 'out'), pick: [ANY(6)] }, { sx: run(190, 100, t, 1300, 'out'), sy: run(190, 100, t, 1300, 'out'), pick: [ANY(7)] }]],
  ['Uncovered by light', 'A bright edge runs over the text and leaves it there', (t) => [{ alpha: 0, blur: 25, pick: [{ is: 'range', from: run(0, 100, t, 900) }] }, { color: '#fff2b8', light: 60, sy: 118, pick: [{ is: 'range', shape: 'smooth', from: 0, to: 30, shift: run(-30, 100, t, 1100) }] }]],
  ['Lamps', 'Dim letters light up in a mixed order', (t) => [{ alpha: 22, pick: [{ is: 'range', mixed: 4, from: run(0, 100, t + 200, 1100) }] }]],
  ['Swing from above', 'Each letter swings down on an arc', (t) => [{ x: run(-70, 0, t, 520, 'out'), y: run(-230, 0, t, 520, 'out'), turn: run(-75, 0, t, 520, 'out'), alpha: run(0, 100, t, 180), pick: [], late: 70 }]],
  ['Growing', 'Letters grow in one after another, slightly tilted', (t) => [{ sx: run(0, 100, t, 420, 'out'), sy: run(0, 100, t, 420, 'out'), turn: run(-14, 0, t, 420, 'out'), pick: [], late: 90 }]],
  ['Blown apart', 'Stands for a second, then the letters fly away', (t) => [{ x: run(0, 900, t + 1000, 900, 'in'), spin: run(0, 300, t + 1000, 900, 'in'), pick: [ANY(2)] }, { y: run(0, 700, t + 1000, 900, 'in'), turn: run(0, 200, t + 1000, 900, 'in'), pick: [ANY(6)] }, { alpha: run(100, 0, t + 1400, 500), pick: [] }]],
  ['Breathing', 'Letters move apart and together', () => [{ spacing: 14, pick: [{ is: 'formula', code: '50 + 50 * Math.sin(time * 2.5)' }] }]],
]
export function letterMovers() {
  return READY.map(([name, about, make, sample]) => {
    const draw = textArt({
      id: 'mover-' + name, text: sample ?? 'Letters', startMs: 0, endMs: 60000, kind: 'title', fontSize: sample ? 110 : 150, fontFamily: 'sans-serif', positionX: 50, positionY: 50, maxWidth: 100, alignment: 'center', color: '#ffffff', outline: false, background: false,
      look: { s: { weight: '700' }, a: make(0) },
    })
    return liveCard(name, about, (ctx, seconds) => {
      ctx.fillStyle = '#2b303c'
      ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height)
      draw(ctx, ((seconds - 4) * 1000 + 620) % 2200)
    }, () => {
      const t = target()
      if (!(t instanceof CueTarget || (t instanceof LayerTarget && t.layer.gen === 'text'))) return toast('Select text first. These move its letters one by one.')
      if (t.locked) return emit('error', 'This item is locked. Unlock it to edit.')
      t.change((look) => (look.a = [...(look.a ?? []), ...make(start()).map((a, i) => ({ ...a, name: i ? `${name} ${i + 1}` : name }))]))
      toast(name + ' added')
    })
  })
}
