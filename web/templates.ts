// Templates in the open project: a graphic from another editor as one layer, and the words and colors inside of
// such a layer in the inspector, so nobody has to take it apart to change a name.
import { emit, toast } from './bus'
import { el } from './controls'
import { press, section, sync } from './inspector'
import { addFile, layerEnd, layers, type Layer } from './layers'
import { monitorTime, sequence } from './monitor'
import type { Nest } from './nest'
import { openTemplates } from './nle/open'
import { addRecipes } from './presets'
import { LayerTarget, target } from './target'

export async function addTemplates(files: File[]) {
  // The same shape as the project, with the usual height, so that sizes in the list stay plain.
  const { width, height } = sequence(), shape = width / height || 16 / 9, W = Math.round(shape >= 1 ? 1080 * shape : 1080), H = Math.round(shape >= 1 ? 1080 : 1080 / shape)
  const got = await openTemplates(files, W, H)
  if (!got) return
  if (got.presets.length) addRecipes(got.presets)
  let at = Math.round(monitorTime()), first = ''
  for (const s of got.scenes) {
    for (const a of s.assets) if (a.kind !== 'image' && a.kind !== 'video') await addFile(layers, s.files.get(a.id)!, a.kind, 0, a.id, true)
    layers.nests = { ...layers.nests, ...s.nests }
    // A timer may be made for hours. A minute is enough to begin with, and its end can be pulled.
    for (const t of s.layers) if (t.gen === 'nest' && t.to - t.from > 300000) t.to = t.from + 60000
    const over = (t: Layer) => s.layers.some((o) => t.start < layerEnd(o) + at && layerEnd(t) > o.start + at), lanes = layers.tracks.filter((t) => !t.panel && !isSound(t) && over(t)).map((t) => t.lane ?? 0), top = Math.min(63, lanes.length ? Math.max(...lanes) + 1 : 0), low = Math.max(-1, ...layers.tracks.filter((t) => isSound(t) && over(t)).map((t) => t.lane ?? 0)) + 1
    const own = s.layers.map((t) => ({ ...t, start: t.start + at, lane: Math.min(63, (t.lane ?? 0) + (isSound(t) ? low : top)) }))
    layers.tracks.push(...own)
    first ||= own[0]?.id ?? ''
    // Several of them come one after another.
    at = Math.round(Math.max(at, ...own.map(layerEnd)))
  }
  if (!got.scenes.length) return
  emit('edit')
  if (first) emit('select', { kind: 'layer', id: first })
  toast(got.scenes.length === 1 ? `“${got.scenes[0].name}” added. Its words and colors are on the right.` : `${got.scenes.length} graphics added`)
}
const isSound = (t: Layer) => layers.library.get(t.assetId)?.kind === 'audio'

// --- Words and colors inside ------------------------------------------------------------------------
/** A layer inside of a nest, however deep. */
interface Inner { nest: string; t: Layer }
function insides(id: string, seen = new Set<string>()): Inner[] {
  const nest = layers.nests?.[id]
  if (!nest || seen.has(id)) return []
  seen.add(id)
  // The upper ones are what people see first.
  return [...nest.tracks].sort((a, b) => (b.lane ?? 0) - (a.lane ?? 0)).filter((t) => !t.hidden).flatMap((t) => (t.gen === 'nest' ? insides(t.look?.s?.nest ?? '', seen) : [{ nest: id, t }]))
}
const HEX = /^#[0-9a-f]{6}$/i
/** Settings that are only seen when another one is on. */
const ONLY: Record<string, string> = { boxColor: 'boxed', outlineColor: 'outlined' }
/** Which colors of our own a layer without a file shows from its settings. */
const PLAIN: Record<string, string[]> = { text: ['fill', 'fill2', 'boxColor', 'outlineColor'], solid: ['fill'] }
function colorsOf(t: Layer): string[] {
  const out: string[] = [], look = t.look ?? {}, usual = PLAIN[t.gen ?? ''] ?? ['fill', 'fill2', 'strokeColor']
  const dig = (v: unknown, deep = 0) => {
    if (typeof v === 'string') HEX.test(v) && out.push(v.toLowerCase())
    else if (v && typeof v === 'object' && deep < 12) for (const x of Object.values(v)) dig(x, deep + 1)
  }
  for (const [n, v] of Object.entries(look.s ?? {})) if (HEX.test(v) && (usual.includes(n) ? t.gen && (!ONLY[n] || look.s?.[ONLY[n]]) : /^fx/.test(n))) out.push(v.toLowerCase())
  dig(look.d)
  dig(look.a)
  return out
}
function recolored<T>(v: T, from: string, to: string): T {
  if (typeof v === 'string') return (v.toLowerCase() === from ? to : v) as T
  if (!v || typeof v !== 'object') return v
  if (Array.isArray(v)) return v.map((x) => recolored(x, from, to)) as T
  return Object.fromEntries(Object.entries(v).map(([n, x]) => [n, recolored(x, from, to)])) as T
}
const here = () => {
  const t = target()
  return t instanceof LayerTarget && t.layer.gen === 'nest' ? t.layer : undefined
}
const idOf = (t: Layer | undefined) => t?.look?.s?.nest ?? ''
/** Everything drawn from a nest is remembered by its list of layers, so a change always makes a new list. */
function change(ids: Set<string>, fn: (t: Layer) => Layer, tag: string) {
  const now = target()
  if (now.locked) return emit('error', 'This item is locked. Unlock it to edit.')
  const nests: Record<string, Nest> = { ...layers.nests }
  for (const id of ids) if (nests[id]) nests[id] = { ...nests[id], tracks: nests[id].tracks.map(fn) }
  layers.nests = nests
  emit('edit', tag)
}
const uses = (id: string) => layers.tracks.filter((t) => idOf(t) === id).length
/** What the panel shows. When it changes, the inspector is built again. */
export function insideShape(t: Layer): string {
  const all = insides(idOf(t))
  return [idOf(t), uses(idOf(t)) > 1, all.filter((x) => x.t.gen === 'text').map((x) => x.t.id), new Set(all.flatMap((x) => colorsOf(x.t))).size].join()
}
function own() {
  const t = here(), from = idOf(t)
  if (!t || !layers.nests?.[from]) return
  // Those inside of it get copies as well, or a change there would still reach the other one.
  const nests = { ...layers.nests }, copies = new Map<string, string>()
  const copy = (id: string): string => {
    const known = copies.get(id)
    if (known || !nests[id]) return known ?? id
    const name = crypto.randomUUID()
    copies.set(id, name)
    nests[name] = { ...nests[id], tracks: nests[id].tracks.map((x) => (x.gen === 'nest' ? { ...x, look: { ...x.look, s: { ...x.look?.s, nest: copy(idOf(x)) } } } : x)) }
    return name
  }
  const name = copy(from)
  layers.nests = nests
  target().change((look) => void ((look.s ??= {}).nest = name))
}
export function insidePanel() {
  const t = here(), all = insides(idOf(t)), words = all.filter((x) => x.t.gen === 'text').slice(0, 24)
  if (!t || !all.length) return
  const colors = [...new Set(all.flatMap((x) => colorsOf(x.t)))].slice(0, 16), rows: HTMLElement[] = []
  if (uses(idOf(t)) > 1) rows.push(el('p', 'Other layers show the same nest, so a change here is seen there too.'), press('Make this one independent', own))
  words.forEach(({ nest, t: { id } }, i) => {
    const area = el('textarea'), now = () => layers.nests?.[nest]?.tracks.find((x) => x.id === id)?.look?.s?.words ?? ''
    area.rows = Math.min(4, now().split('\n').length)
    area.maxLength = 10000
    area.setAttribute('aria-label', `Words ${i + 1}`)
    area.oninput = () => area.value.trim() && change(new Set([nest]), (x) => (x.id === id ? { ...x, look: { ...x.look, s: { ...x.look?.s, words: area.value } } } : x), 'inside-words' + i)
    sync(() => void (document.activeElement !== area && (area.value = now())))
    rows.push(area)
  })
  if (colors.length) {
    const box = el('div', '', 'line swatches'), nests = new Set(all.map((x) => x.nest))
    colors.forEach((first, i) => {
      const input = el('input')
      let now = first
      Object.assign(input, { type: 'color', value: first, title: 'Changes this color everywhere inside' })
      input.setAttribute('aria-label', `Color ${i + 1}`)
      input.oninput = () => {
        const to = input.value.toLowerCase(), from = now
        // Two colors that become one could never be told apart again.
        if (to === from || colorsNow().includes(to)) return
        change(nests, (x) => (colorsOf(x).includes(from) ? { ...x, look: { ...x.look, s: recolored(x.look?.s, from, to), ...(x.look?.d && { d: recolored(x.look.d, from, to) }), ...(x.look?.a && { a: recolored(x.look.a, from, to) }) } } : x), 'inside-color' + i)
        now = to
      }
      sync(() => {
        const list = colorsNow()
        // After undo the colors are the ones from before, in the same places.
        if (!list.includes(now) && list[i]) now = list[i]
        if (document.activeElement !== input) input.value = now
      })
      box.append(input)
    })
    rows.push(box)
  }
  if (rows.length) section('Words and colors', [], ...rows)
}
const colorsNow = () => [...new Set(insides(idOf(here())).flatMap((x) => colorsOf(x.t)))]
