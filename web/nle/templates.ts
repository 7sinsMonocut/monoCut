// Templates of other editors: titles, graphics, effects and grades that were saved as files of their own. Each becomes
// a description like that of a project. A graphic is put into the open project as one layer, an effect becomes a preset.
import { unzip } from '../unzip'
import { readAfterEffects } from './aep'
import { readStill } from './drx'
import { compose } from './fusion'
import { at, Curve, stand, type Effect, type Foreign, type Piece } from './model'
import { readPremiere } from './prproj'

export const TEMPLATES = ['.mogrt', '.setting', '.drfx', '.drx']
export const isTemplateFile = (name: string) => TEMPLATES.some((end) => name.toLowerCase().endsWith(end))
export interface Template {
  name: string
  /** What the pack calls its kind, such as "Titles". */
  group: string
  f: Foreign
  id: string
  /** Media that came with it. */
  files: File[]
  as: 'preset' | 'scene'
}
const MOST = 512 * 1024 * 1024, W = 1920, H = 1080, LONG = 5000
const plain = (name: string) => name.split(/[\\/]/).pop()!.replace(/\.[^.]+$/, '')
const solid = (name: string, long: number, effects: Effect[] = []): Piece => ({ id: 'sample', name, what: { kind: 'solid', color: '#808080', w: W, h: H }, track: 0, start: 0, end: long, from: 0, speed: 1, place: stand(W, H), blend: 'normal', effects, masks: [], gain: 1, pan: 0, loud: false, hidden: false })
const alone = (app: string, name: string, pieces: Piece[], fps: number, long: number, notes: string[]): Foreign => ({
  app, name, media: new Map(), order: ['own'], notes,
  lines: new Map([['own', { id: 'own', name, width: W, height: H, fps, length: long, pieces, sounds: [], marks: [], captions: [] }]]),
})
/** The last moment at which anything in it still moves. */
function lastMove(v: unknown, deep = 0): number {
  if (v instanceof Curve) return v.times[v.times.length - 1] ?? 0
  if (!v || typeof v !== 'object' || v instanceof Uint8Array || deep > 12) return 0
  return Object.values(v).reduce<number>((n, x) => Math.max(n, lastMove(x, deep + 1)), 0)
}
const still = (p: Piece) => at(p.place.x) === W / 2 && at(p.place.y) === H / 2 && p.place.sx === 100 && p.place.sy === 100 && p.place.turn === 0 && p.place.alpha === 100 && !p.effects.length && !p.masks.length && ![p.place.x, p.place.y].some((n) => n instanceof Curve)

/** A macro of Fusion: what it does to a clip is a preset, what it draws itself is a graphic. */
export function readSetting(text: string, name: string, group = '', fps = 30): Template[] {
  const base = solid(name, LONG), { pieces, notes, clips } = compose(text, base, W, H, fps, true), app = 'Fusion', out: Template[] = [], own = pieces.filter((p) => p.what === base.what)
  if (clips > 1) notes.push('It joins two clips. Transitions of Fusion cannot be brought over, monoCut has its own under Transitions')
  else if (own.length) {
    // A clip that is laid over itself: the upper one is what the template is about.
    const top = own[own.length - 1]
    if (own.length > 1) notes.push('It lays the clip over itself, here the upper one changes the clip')
    if (!still(top)) out.push({ name, group, as: 'preset', files: [], id: 'own', f: alone(app, name, [{ ...top, id: 'sample', start: 0, end: LONG, track: 0, loud: false }], fps, LONG, notes) })
  }
  // What lies under the clip cannot be seen, and a sheet without any color never was.
  const from = clips ? pieces.map((p) => p.what === base.what).lastIndexOf(true) + 1 : 0, rest = pieces.slice(from).filter((p) => p.what !== base.what && !(p.what.kind === 'solid' && p.place.alpha === 0))
  if (rest.length && clips < 2) {
    const long = Math.max(LONG, Math.min(600000, Math.ceil(lastMove(rest)) + 500)), list = rest.map((p, i) => ({ ...p, track: i, start: 0, end: long }))
    out.push({ name, group, as: 'scene', files: [], id: 'own', f: alone(app, name, list, fps, long, out.length ? [] : notes) })
  }
  // Nothing of it can be used, but the list says why.
  if (!out.length) out.push({ name, group, as: 'preset', files: [], id: 'own', f: { ...alone(app, name, [], fps, LONG, notes.length ? notes : ['It changes nothing that monoCut can show']), order: [] } })
  return out
}

/** A motion graphics template holds a whole project, packed once more. */
async function graphics(file: File): Promise<Template[]> {
  const files: File[] = []
  let inside: { name: string; bytes: Uint8Array } | undefined, label = plain(file.name)
  const open = async (blob: Blob, deep: number): Promise<void> => {
    for (const [name, b] of await unzip(blob, MOST)) {
      const head = new Uint8Array(await b.slice(0, 4).arrayBuffer()), short = name.split('/').pop()!
      if (name === 'definition.json' && !deep) {
        try {
          const said = JSON.parse(await b.text()).capsuleName
          if (typeof said === 'string' && said.trim()) label = said.trim().slice(0, 100)
        } catch {
          // The name of the file will do.
        }
      } else if (head[0] === 0x50 && head[1] === 0x4b && deep < 2) await open(b, deep + 1)
      else if (/\.(aep|aepx|prproj)$/i.test(short) || String.fromCharCode(...head) === 'RIFX' || (head[0] === 0x1f && head[1] === 0x8b)) inside ??= { name: short, bytes: new Uint8Array(await b.arrayBuffer()) }
      else if (deep && !/\.(txt|json|xml)$/i.test(short)) files.push(new File([b], short, { type: b.type }))
    }
  }
  await open(file, 0)
  if (!inside) throw Error('There is no graphic in this template that monoCut can read.')
  const { name, bytes } = inside
  let f: Foreign
  if (String.fromCharCode(...bytes.subarray(0, 4)) === 'RIFX') f = readAfterEffects(bytes, name)
  else if (bytes[0] === 0x1f) f = readPremiere(await new Response(limited(new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip')))).text(), name)
  else f = readPremiere(new TextDecoder().decode(bytes), name)
  if (!f.order.length) throw Error('This template is empty.')
  // The composition that was made into the template often has its name.
  const id = f.order.find((x) => f.lines.get(x)!.name.trim().toLowerCase() === label.toLowerCase()) ?? f.order[0]
  f.lines.get(id)!.name = label
  return [{ name: label, group: 'Graphics', as: 'scene', files, id, f: { ...f, name: label } }]
}
function limited(from: ReadableStream<Uint8Array>) {
  let size = 0
  return from.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(part, to) {
      if ((size += part.length) > MOST) to.error(Error('This file is too large to unpack here.'))
      else to.enqueue(part)
    },
  }))
}
const GROUPS: [RegExp, string][] = [[/titles/i, 'Titles'], [/generators/i, 'Generators'], [/transitions/i, 'Transitions'], [/effects/i, 'Effects']]
export async function readTemplates(file: File, fps = 30): Promise<Template[]> {
  if (file.size > MOST) throw Error('This file is too large for a template.')
  const name = plain(file.name)
  if (/\.mogrt$/i.test(file.name)) return graphics(file)
  if (/\.drx$/i.test(file.name)) {
    const { name: said, effects } = readStill(await file.text()), title = /^(Grade|[\d.]+)$/.test(said) ? name : said
    return [{ name: title, group: 'Colors', as: 'preset', files: [], id: 'own', f: alone('DaVinci Resolve', title, [solid(title, LONG, effects)], fps, LONG, []) }]
  }
  if (/\.setting$/i.test(file.name)) return readSetting(await file.text(), name, '', fps)
  const head = new Uint8Array(await file.slice(0, 2).arrayBuffer()), out: Template[] = []
  if (head[0] !== 0x50 || head[1] !== 0x4b) throw Error('This is not a pack of templates.')
  for (const [path, b] of await unzip(file, MOST)) {
    if (!/\.setting$/i.test(path) || /(^|\/)(__MACOSX|\.)/.test(path)) continue
    const folders = path.split('/').slice(0, -1).reverse(), group = folders.map((x) => GROUPS.find(([is]) => is.test(x))?.[1]).find(Boolean) ?? ''
    try {
      out.push(...readSetting(await b.text(), plain(path), group, fps))
    } catch (e) {
      out.push({ name: plain(path), group, as: 'preset', files: [], id: 'own', f: { ...alone('Fusion', plain(path), [], fps, LONG, [String((e as Error).message)]), order: [] } })
    }
  }
  if (!out.length) throw Error('There are no templates in this pack.')
  return out
}
