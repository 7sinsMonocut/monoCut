// Everything that was imported into this project, in one place: for the Media tab, for every button that
// asks for a file, and for tools that need something to work on.
import { addLayer, addSource, soundLayer, useSettle, type Context } from './actions'
import { emit } from './bus'
import { addCharacter, character, isPuppet } from './characters'
import { browse, button, el, useOffer } from './controls'
import { findClip } from './draw'
import { sheet } from './jobs'
import { addFile, isImage, layerEnd, layers, type Layer } from './layers'
import { connected } from './local'
import { fileOf, monitorTime, sequence } from './monitor'
import { sources } from './sources'
import { target, type Kind } from './target'
import { stored } from './nest'

export type What = 'image' | 'video' | 'audio' | 'model'
interface Held {
  name: string
  file: File
  what: What
  length: number
  thumb?: string
  image?: ImageBitmap
  asset?: string
}
const whatOf = (id: string): What | undefined => {
  const item = layers.library.get(id)
  return !item || item.kind === 'font' || id.startsWith('sfx-') ? undefined : item.kind === 'overlay' ? (item.image ? 'image' : 'video') : item.kind
}
const same = (a: File, b: File) => a === b || (a.name === b.name && a.size === b.size && a.lastModified === b.lastModified)
function all(): Held[] {
  const out: Held[] = []
  for (const s of sources.values()) {
    const file = fileOf(s.url)
    if (file) out.push({ name: s.name, file, what: s.kind === 'image' ? 'image' : 'video', length: s.duration, thumb: s.thumb })
  }
  for (const [asset, item] of layers.library) {
    const what = whatOf(asset)
    if (what) out.push({ name: item.file.name, file: item.file, what, length: item.duration, image: item.image, asset })
  }
  return out
}
/** What fits a file field, each file once. */
export function fitting(accept: string) {
  const wants = accept.toLowerCase().split(',').map((a) => a.trim()),
    out: Held[] = []
  for (const h of all())
    if (wants.some((a) => a === h.what + '/*' || a === h.file.type || (a[0] === '.' && h.file.name.toLowerCase().endsWith(a))) && !out.some((o) => same(o.file, h.file))) out.push(h)
  return out
}

// --- Cards -----------------------------------------------------------------
const SIGNS: Record<What, string> = {
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4',
  video: 'M4 5h16v14H4zM10 9l5 3-5 3z',
  audio: 'M5 10v4M9 7v10M13 4v16M17 8v8M21 11v2',
  model: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9',
}
const clock = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`
function face(h: Held) {
  const b = el('button', '', 'source'),
    pic = el('span', '', 'source-pic')
  if (h.thumb) {
    const img = el('img')
    img.src = h.thumb
    img.alt = ''
    pic.append(img)
  } else if (h.image) {
    const c = el('canvas'),
      k = Math.min(1, 240 / h.image.width, 135 / h.image.height)
    c.width = Math.max(1, h.image.width * k)
    c.height = Math.max(1, h.image.height * k)
    c.getContext('2d')!.drawImage(h.image, 0, 0, c.width, c.height)
    pic.append(c)
  } else pic.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${SIGNS[h.what]}"/></svg>`
  pic.append(el('small', h.what === 'image' ? 'Still' : h.what === 'model' ? '3D' : clock(h.length)))
  b.append(pic, el('b', h.name))
  b.title = h.name
  return b
}
/** Cards with a search field once there are many. */
function shelfOf(list: Held[], click: (h: Held, b: HTMLButtonElement) => void) {
  const wrap = el('div', '', 'library'),
    cards = list.map((h) => {
      const b = face(h)
      b.onclick = () => click(h, b)
      return b
    })
  wrap.append(...cards)
  if (list.length <= 12) return [wrap]
  const find = el('input', '', 'finder')
  Object.assign(find, { type: 'search', placeholder: 'Search this project' })
  find.setAttribute('aria-label', 'Search this project')
  find.oninput = () => cards.forEach((b, i) => (b.hidden = !list[i].name.toLowerCase().includes(find.value.trim().toLowerCase())))
  return [find, wrap]
}

// --- Choosing a file -------------------------------------------------------
/** Files of this project, or some from the computer. Nothing when the window is closed. */
async function choose(title: string, accept: string, many: boolean, ask: () => Promise<File[]>, note = '') {
  let out: File[] | Promise<File[]> = []
  const list = fitting(accept)
  await sheet(title, (body, close) => {
    const picked = new Set<Held>()
    if (note) body.append(el('p', note))
    if (list.length)
      body.append(
        el('h3', 'From this project'),
        ...shelfOf(list, (h, b) => {
          if (!many) return (out = [h.file]), close()
          if (!picked.delete(h)) picked.add(h)
          b.setAttribute('aria-pressed', String(picked.has(h)))
          use.disabled = !picked.size
          use.textContent = picked.size > 1 ? `Use these ${picked.size}` : 'Use it'
        }),
      )
    const use = button('Use it', () => ((out = [...picked].map((h) => h.file)), close()), true),
      line = el('div', '', 'line')
    use.disabled = true
    line.append(...(many && list.length ? [use] : []), button('From your computer…', () => ((out = ask()), close()), !list.length))
    body.append(line)
  })
  return out
}
// Buttons go straight to the computer when the project has nothing that fits.
useOffer((title, accept, many, browse) => (fitting(accept).length ? choose(title, accept, many, browse) : undefined))

// --- Something for a tool to work on ---------------------------------------
interface Need {
  what: What[]
  title: string
  /** Works on the main track only. */
  main?: boolean
  /** Runs through Local Tools, which has to be there first. */
  local?: boolean
  /** What is selected stays selected, for example the face that should speak. */
  keep?: boolean
  /** Whether the tool can start as things are. */
  ready?: (c: Context) => boolean
}
const heard = () => layers.tracks.some((t) => !t.gen && !t.panel && layers.library.get(t.assetId)?.hasAudio) || sequence().clips.some((c) => c.kind === 'video')
const onMain = (c: Context) => !!c.url && sources.get(c.url)?.kind !== 'image' && !!fileOf(c.url)
const NEEDS: Record<string, Need> = {
  cutout: { what: ['image', 'video'], title: 'Remove the background of…', local: true },
  stems: { what: ['audio', 'video'], title: 'Take apart the sound of…', local: true, ready: () => !!soundLayer() },
  revoice: { what: ['audio', 'video'], title: 'Change the voice in…', local: true, ready: () => !!soundLayer() },
  fill: { what: ['image', 'video'], title: 'Fill an area in…', local: true, ready: () => findClip(sequence().clips, monitorTime()) >= 0 || here().some((i) => i.what === 'image' || i.what === 'video') },
  silence: { what: ['video'], title: 'Remove silent parts from…', main: true, ready: onMain },
  scenes: { what: ['video'], title: 'Find scene changes in…', main: true, ready: onMain },
  loudness: { what: ['audio', 'video'], title: 'Match the loudness of…' },
  beats: { what: ['audio', 'video'], title: 'Mark the beats of…', ready: (c) => !!soundLayer() || onMain(c) },
  duck: { what: ['audio'], title: 'Lower which music?', ready: () => !!soundLayer() },
  react: { what: ['audio'], title: 'Move with which song?', keep: true, ready: () => !!soundLayer() },
  lips: { what: ['audio', 'video'], title: 'Speak with which voice?', keep: true, ready: heard },
  world: { what: ['video', 'image'], title: 'Whose character goes to another place?', main: true },
  thumbnail: { what: ['image', 'video'], title: 'A thumbnail from…', main: true, ready: (c) => !!c.total },
  'slow-motion': { what: ['video', 'audio'], title: 'Slow down…' },
  'speed-dialog': { what: ['video', 'audio'], title: 'Change the speed of…' },
  reverse: { what: ['video', 'audio'], title: 'Play backwards…' },
}
const AVATAR = ['perform', 'act', 'stream']
interface Item {
  kind: Kind
  id: string
  what: What
  from: number
  to: number
  file?: File
}
function timeline(): Item[] {
  const own = (t: Layer): Item[] => {
    const what = t.gen || t.panel ? undefined : whatOf(t.assetId)
    return what ? [{ kind: 'layer', id: t.id, what, from: t.start, to: layerEnd(t), file: layers.library.get(t.assetId)!.file }] : []
  }
  return [
    // The upper layers first: what is seen is what is meant.
    ...[...layers.tracks].sort((a, b) => (b.lane ?? 0) - (a.lane ?? 0)).flatMap(own),
    ...sequence().clips.map((c, i, l): Item => ({ kind: 'clip', id: c.id, what: c.kind === 'image' ? 'image' : 'video', from: c.at, to: l[i + 1]?.at ?? sequence().total, file: fileOf(c.url) })),
  ]
}
const here = (list = timeline()) => list.filter((i) => i.from <= monitorTime() && monitorTime() < i.to)
/** Wait until the editor took over a change. */
async function until(done: () => boolean) {
  for (let i = 0; i < 120 && !done(); i++) await new Promise((r) => setTimeout(r, 16))
}
async function pick(i: { kind: Kind; id: string; from: number; to: number }) {
  if (monitorTime() < i.from || monitorTime() >= i.to) emit('seek', i.from)
  emit('select', { kind: i.kind, id: i.id })
  await until(() => target().id === i.id)
}
/** Put a file on the timeline: sound on a sound track, the rest on the main track while that is free. */
async function place(file: File, n: Need): Promise<Item | undefined> {
  const known = all().find((h) => same(h.file, file)),
    what = known?.what ?? (isImage(file) ? 'image' : file.type.startsWith('audio/') ? 'audio' : 'video'),
    sound = what === 'audio' || (n.keep && n.what[0] === 'audio' && !n.what.includes('image'))
  if (!sound && (n.main || !sequence().clips.length)) {
    const before = new Set(sequence().clips.map((c) => c.id))
    const old = [...sources.values()].find((s) => fileOf(s.url) === file)
    if (old) emit('source', { source: old, append: true })
    else await addSource(file, { append: true })
    await until(() => sequence().clips.some((c) => !before.has(c.id)))
    return timeline().find((i) => i.kind === 'clip' && !before.has(i.id))
  }
  const layer = await addFile(layers, file, sound ? 'audio' : 'overlay', Math.round(monitorTime()))
  emit('edit')
  return layer && { kind: 'layer', id: layer.id, what, from: layer.start, to: layerEnd(layer) }
}
let settled = ''
/** Finds something to work on when a tool has nothing yet. True when the tool starts later, or not at all. */
async function settle(name: string, c: Context): Promise<boolean> {
  if (settled === name) return (settled = ''), false
  const go = () => ((settled = name), emit('cmd', name), true)
  if (AVATAR.includes(name)) {
    if (character()) return false
    const list = layers.tracks.filter(isPuppet)
    if (list.length !== 1) return false
    await pick({ kind: 'layer', id: list[0].id, from: list[0].start, to: layerEnd(list[0]) })
    return go()
  }
  const n = NEEDS[name]
  if (!n || (n.local && !connected)) return false
  const now = target(),
    list = timeline().filter((i) => n.what.includes(i.what) && (!n.main || i.kind === 'clip'))
  if (list.some((i) => i.id === now.id) || n.ready?.(c)) return false
  const near = here(list)
  if (near.length || list.length === 1) {
    await pick(near[0] ?? list[0])
    return go()
  }
  const accept = n.what.map((w) => w + '/*').join(',')
  const [file] = await choose(n.title, accept, false, () => browse(accept), all().length ? '' : 'Nothing is imported yet.')
  if (!file) return true
  const old = list.find((i) => i.file && same(i.file, file)),
    item = old ?? (await place(file, n))
  if (!item) return true
  if (!n.keep) await pick(item)
  return go()
}
useSettle(settle)

// --- The Media tab ---------------------------------------------------------
const GROUPS: [What[], string][] = [[['audio'], 'Sound'], [['image', 'video'], 'On layers'], [['model'], '3D and avatars']]
let shown = '',
  root: HTMLElement | null = null
/** What is in the project besides the main track. The editor draws the rest itself. */
export function bin() {
  const now = document.querySelector<HTMLElement>('#bin')
  if (!now) return void (root = null)
  const key = JSON.stringify([[...layers.library.keys()], [...sources.keys()], stored(layers).map((t) => t.assetId)])
  if (now === root && key === shown) return
  root = now
  shown = key
  const main = [...sources.values()].map((s) => fileOf(s.url)),
    list = all().filter((h) => h.asset && !(h.what !== 'audio' && main.some((f) => f && same(f, h.file))))
  root.replaceChildren(
    ...GROUPS.flatMap(([what, title]) => {
      const some = list.filter((h) => what.includes(h.what))
      if (!some.length) return []
      const cards = shelfOf(some, (h) => void add(h).catch((e) => emit('error', String(e?.message ?? e))))
      cards.at(-1)!.querySelectorAll('button').forEach((b, i) => {
        const h = some[i]
        b.title = `Add ${h.name} at the playhead`
        if (stored(layers).some((t) => t.assetId === h.asset || Object.values(t.look?.s ?? {}).includes(h.asset!))) return
        const hold = el('div', '', 'held'),
          x = el('button', '×', 'icon')
        x.title = 'Not used. Remove it from the project'
        x.setAttribute('aria-label', 'Remove ' + h.name)
        x.onclick = () => (layers.library.delete(h.asset!), emit('edit'))
        b.replaceWith(hold)
        hold.append(b, x)
      })
      return [el('h3', title), ...cards]
    }),
  )
}
async function add(h: Held) {
  if (h.what === 'model') return addCharacter(h.file)
  addLayer({ assetId: h.asset!, to: h.what === 'image' ? 5000 : h.length, gain: h.what === 'audio' ? 1 : 0, width: 50 }, monitorTime(), h.what === 'image' ? 5000 : h.length)
}
