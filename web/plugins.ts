// Plug-in files: reads what is text, tries it on this graphics card, and puts it into the library.
// Compiled plug-ins are programs for one editor on one system. For those it says what to use instead.
import { addLayer } from './actions'
import { backdropLayer } from './backdrop'
import { emit, toast } from './bus'
import { Odd } from './clike'
import { button, el } from './controls'
import { useEffect } from './craft'
import { sheet } from './jobs'
import { TRANSITIONS } from './look'
import { monitorTime, sequence } from './monitor'
import { kindOf, plugged, PLUGS, type Plug } from './plug'
import { addRecipe, keepRecipe, mark, recipes, type Recipe } from './recipe'
import { shade } from './shade'
import { shelf } from './shelf'
import { EFFECTS } from './stylize'

const PARTS = ['.vs', '.h'], COMPILED = ['.aex', '.prm', '.ofx', '.plugin']
export const FILES = [...PLUGS, ...PARTS, ...COMPILED]
const ends = (name: string, list: string[]) => list.some((e) => name.toLowerCase().endsWith(e))
export const isPlugin = (name: string) => ends(name, FILES)
const bare = (name: string) => name.replace(/^.*[\\/]/, '').replace(/\.\w+$/, '')

/** What comes closest to a well-known kind of plug-in, by a word in its name. */
const CLOSE: [RegExp, string][] = [
  [/glow|bloom/i, 'bloom'], [/shake|quake|jitter/i, 'shaking'], [/glitch|datamosh|signal/i, 'blocks'], [/bad.?tv|vhs|tape/i, 'tape'], [/god.?ray|shine|volum|rays/i, 'rays'], [/flare/i, 'spark'], [/grain|film/i, 'oldfilm'], [/halftone|dots/i, 'halftone'], [/crt|scan.?line/i, 'crt'],
  [/rsmb|motion.?blur|directional/i, 'motion'], [/zoom.?blur|radial.?blur/i, 'rush'], [/blur|focus|bokeh|lens.?care|depth/i, 'tiltshift'], [/chroma|aberration|rgb.?split|separat/i, 'shift'], [/kaleido/i, 'kaleido'], [/toon|poster/i, 'poster'], [/saber|neon/i, 'neon'], [/leak/i, 'leak'], [/wave|ripple/i, 'ripple'],
]
/** The name that a compiled effect carries inside. */
async function innerName(file: File): Promise<string> {
  const plain = new TextDecoder('latin1').decode(await file.slice(0, 64e6).arrayBuffer())
  for (const key of ['MIB8eman', '8BIMname']) {
    const at = plain.indexOf(key)
    if (at < 0) continue
    // Four bytes for the number of this name, four for its length, then the name with its length in front.
    const from = at + 16, size = plain.charCodeAt(from), name = plain.slice(from + 1, from + 1 + size)
    if (size && size < 64 && /^[\x20-\x7e]+$/.test(name)) return name
  }
  return bare(file.name)
}
interface Result { name: string; id?: string; why?: string; close?: string }
/** Ids come from the code, so the same plug-in is never there twice, also when a project brings it. */
const idOf = (p: Plug) => { const text = JSON.stringify([p.from, p.code, p.vert ?? '', p.more ?? {}]); return 'my' + (mark(text) + mark(text.length + text.split('').reverse().join('')) + '00000000').slice(0, 12) }
/** A script of Resolve that a project names, with the helper files it needs. Its place in the library, or why it does not work here. */
export async function scriptOf(file: File, others: File[]): Promise<{ plug: string; stored: Record<string, string> } | string> {
  if (file.size > 400_000) return 'is too long'
  const code = await file.text(), more: Record<string, string> = {}
  for (const f of others) if (/\.h$/i.test(f.name) && f.size < 400_000) more[f.name.toLowerCase()] = await f.text()
  if (kindOf(code) !== 'dctl') return 'has no main part'
  const plug: Plug = { from: 'dctl', code, ...(Object.keys(more).length && { more }) }, got = read(bare(file.name), plug)
  return got.id ? { plug: got.id, stored: plugged(plug).stored ?? {} } : 'does not work here. ' + (got.why ?? '').replace(/\.$/, '')
}
/** A script of Resolve that is in the library already, by the name of its file. */
export function scriptNamed(file: string) {
  const r = [...recipes.values()].find((r) => r.plug?.from === 'dctl' && r.name.toLowerCase() === bare(file).slice(0, 60).trim().toLowerCase())
  return r && { plug: r.id, stored: plugged(r.plug!).stored ?? {} }
}
function read(name: string, plug: Plug): Result {
  try {
    const got = plugged(plug), { needs = [] } = got
    // Only the helper files that it really names travel with it.
    const more = Object.fromEntries(Object.entries(plug.more ?? {}).filter(([n]) => needs.includes(n.toLowerCase())))
    const { more: _, ...rest } = plug, own: Plug = Object.keys(more).length ? { ...rest, more } : rest, r: Recipe = { id: idOf(own), name: name.slice(0, 60).trim() || 'Plug-in', about: '', parts: [], plug: own }
    const had = recipes.get(r.id)
    if (had) {
      EFFECTS[r.id].inner = undefined
      keepRecipe(had)
      return { name: had.name, id: r.id }
    }
    addRecipe(r)
    const e = EFFECTS[r.id], problem = e.runs!.map((_, i) => shade().problem(`${r.id}~${i}~${e.mark}`)).find(Boolean)
    if (problem) {
      console.warn(problem)
      recipes.delete(r.id)
      delete EFFECTS[r.id]
      const at = TRANSITIONS.findIndex((t) => t[0] === r.id)
      if (at >= 0) TRANSITIONS.splice(at, 1)
      return { name, why: 'The graphics card does not accept its code: ' + (/ERROR: \d+:\d+: (.*)/.exec(problem)?.[1] ?? problem).slice(0, 160) }
    }
    keepRecipe(r)
    return { name: r.name, id: r.id }
  } catch (e) {
    const said = (e as Error).message
    return { name, why: e instanceof DOMException ? 'There is no more room for plug-ins in this browser. Remove some first.' : e instanceof Odd && !/^It /.test(said) ? 'Its code cannot be read: ' + said : said }
  }
}
export async function addPlugins(files: File[]) {
  const all: Result[] = [], texts = new Map<string, string>()
  for (const f of files) if (!ends(f.name, COMPILED)) {
    if (f.size > 400_000) all.push({ name: f.name, why: 'It is too long.' })
    else texts.set(f.name, await f.text())
  }
  const heads = Object.fromEntries([...texts].filter(([n]) => ends(n, ['.h'])).map(([n, t]) => [n.toLowerCase(), t]))
  if (texts.size > 3) toast(`Reading ${texts.size} files…`)
  for (const [n, code] of texts) {
    // Some take the graphics card a while, so the page may breathe in between.
    await new Promise((ok) => setTimeout(ok))
    if (ends(n, PARTS)) continue
    const from = kindOf(code), vert = [...texts].find(([o]) => o.toLowerCase() === bare(n).toLowerCase() + '.vs')?.[1]
    if (from) all.push(read(bare(n), { from, code, ...(from === 'isf' && vert && { vert }), ...(from === 'dctl' && Object.keys(heads).length && { more: heads }) }))
    else all.push({ name: n, why: ends(n, ['.dctl']) ? 'It has no main part. It may only be a helper for other files.' : 'This is no ISF effect, GL Transition, DCTL or Shadertoy code.' })
  }
  if (!all.length && texts.size) all.push({ name: [...texts.keys()][0], why: 'This is only a helper. Choose it together with the plug-in that needs it.' })
  for (const f of files) if (ends(f.name, COMPILED)) {
    const name = await innerName(f)
    all.push({ name, close: CLOSE.find(([words, id]) => words.test(name) && EFFECTS[id])?.[1], why: `This is a program that only runs inside ${ends(f.name, ['.ofx']) ? 'Resolve and other OpenFX editors' : 'After Effects and Premiere Pro'}. No other editor can use it without them.` })
  }
  const good = all.filter((r) => r.id), bad = all.filter((r) => !r.id)
  if (good.length) shelf(good.some((r) => !EFFECTS[r.id!].two) ? 'Effects' : 'Transitions', true)
  if (good.length) toast(good.length === 1 ? `“${good[0].name}” is in the library now` : `${good.length} plug-ins are in the library now`)
  if (!bad.length) return
  void sheet(good.length ? `${good.length} of ${all.length} plug-ins work here` : bad.length === 1 ? 'This plug-in does not work here' : 'These plug-ins do not work here', (body, close) => {
    const list = el('ul', '', 'reasons')
    for (const r of bad.slice(0, 200)) {
      const row = el('li')
      row.append(el('b', r.name), el('p', r.why))
      if (r.close) row.append(el('p', `Closest here: “${EFFECTS[r.close].name}”.`), button('Add ' + EFFECTS[r.close].name, () => { close(); useEffect(r.close!) }))
      list.append(row)
    }
    body.append(list)
  })
}
/** Files that are dropped come one by one, although some belong together. */
let waiting: File[] = [], timer = 0
export function dropPlugin(file: File) {
  waiting.push(file)
  clearTimeout(timer)
  timer = window.setTimeout(() => {
    const files = waiting
    waiting = []
    addPlugins(files).catch((e: Error) => emit('error', e.message))
  }, 300)
}
/** One that draws by itself becomes a layer of its own. All others change the picture they are put on. */
export function usePlugin(id: string) {
  if (!EFFECTS[id].own) return useEffect(id)
  const { width, height } = sequence(), base = backdropLayer('flow', (height / width) * 100)
  addLayer({ ...base, name: EFFECTS[id].name, look: { ...base.look, s: { ...base.look!.s, fx: id } } }, monitorTime())
}
