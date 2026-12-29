// The panel for masks made of curved lines: several on one item, each with its own way to join the others.
import { boxOf, drawPoints } from './gizmo'
import { el } from './controls'
import { line, pickOne, press, section, tick } from './inspector'
import { interpolate, type Key } from './look'
import { MODES, type Outline } from './outlines'
import { target } from './target'

const list = () => target().look?.m ?? []
const edit = (i: number, fn: (o: Outline) => void, tag = '') =>
  target().change((look) => {
    const o = look.m?.[i]
    if (o) fn(o)
  }, tag && tag + i)
/** Points on the preview as a line of the item, whichever way it is turned and stretched. */
function onItem(points: [number, number][]): number[] | undefined {
  const box = boxOf(target())
  if (!box || !box.w || !box.h) return
  const r = (-box.rotation * Math.PI) / 180
  return points.flatMap(([x, y]) => {
    const dx = x - box.cx, dy = y - box.cy
    return [((dx * Math.cos(r) - dy * Math.sin(r)) / box.w + 0.5) * 100, ((dx * Math.sin(r) + dy * Math.cos(r)) / box.h + 0.5) * 100, 0, 0, 0, 0]
  })
}
/** Handles that make corners round, as a rope laid through the points would lie. */
function rounded(p: number[]) {
  const n = p.length / 6, out = [...p]
  for (let i = 0; i < n; i++) {
    const a = ((i + n - 1) % n) * 6, b = ((i + 1) % n) * 6, x = (p[b] - p[a]) / 6, y = (p[b + 1] - p[a + 1]) / 6
    out.splice(i * 6 + 2, 4, -x, -y, x, y)
  }
  return out
}
function amountOf(i: number, name: 'feather' | 'grow' | 'alpha', label: string, def: number, lo: number, hi: number) {
  const row = el('label', '', 'mini'), input = el('input'), now = list()[i]?.[name], keyed = Array.isArray(now)
  Object.assign(input, { type: 'number', step: 0.5, min: lo, max: hi, value: String(keyed ? Math.round(interpolate(now as Key[], target().time) * 10) / 10 : (now ?? def)) })
  input.setAttribute('aria-label', `${label} of mask ${i + 1}`)
  if (keyed) input.title = 'It moves over time. A value typed here stays the same all the way.'
  input.onchange = () => {
    const v = input.valueAsNumber
    if (Number.isFinite(v)) edit(i, (o) => (o[name] = Math.max(lo, Math.min(hi, v))), name)
  }
  row.append(el('span', keyed ? label + ' ◆' : label), input)
  return row
}
export function masksPanel() {
  const add = press('Add a mask', async () => {
    const made = await drawPoints('Click around the area. Press Enter to finish, Esc to cancel.'), p = made.length < 3 ? undefined : onItem(made)
    if (p) target().change((look) => (look.m = [...(look.m ?? []), { lines: [{ t: 0, p }] }]))
  }, 'Draw one or more areas. They can be added, taken away or kept only where they meet.')
  const rows = list().map((o, i) => {
    const row = el('div', '', 'effect-card'), head = el('div', '', 'line')
    head.append(el('strong', o.name || `Mask ${i + 1}`), press('Remove', () => target().change((look) => (look.m = look.m!.filter((_, n) => n !== i))), 'Remove this mask'))
    row.append(
      head,
      pickOne(`How mask ${i + 1} joins`, MODES, () => list()[i]?.mode ?? '', (v) => edit(i, (o) => (v ? (o.mode = v as Outline['mode']) : delete o.mode))),
      line(
        tick('Use', () => !list()[i]?.off, (v) => edit(i, (o) => (v ? delete o.off : (o.off = true)))),
        tick('Invert', () => !!list()[i]?.invert, (v) => edit(i, (o) => (v ? (o.invert = true) : delete o.invert))),
        press('Round', () => edit(i, (o) => o.lines.forEach((l) => (l.p = rounded(l.p)))), 'Turn its corners into curves'),
      ),
      line(amountOf(i, 'feather', 'Soft', 0, 0, 1000), amountOf(i, 'grow', 'Grow', 0, -1000, 1000), amountOf(i, 'alpha', 'Strength', 100, 0, 100)),
    )
    if (o.lines.length > 1) row.append(el('small', `Its line moves: ${o.lines.length} steps.`))
    return row
  })
  section('Masks', [], ...(rows.length ? rows : [el('p', 'Several areas with curved lines, together with the simple mask above.')]), add)
}
