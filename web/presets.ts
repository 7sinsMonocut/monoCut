// Own presets: the effects, animations, text style, colors or sound of one item, kept in this browser for every project.
import { extra, save } from './actions'
import { emit, toast } from './bus'
import { button, check, el, picker } from './controls'
import { addDoll, portrait, ratioOf } from './characters'
import { DOLL } from './doll'
import { BUNDLED, bundled } from './fonts'
import { liveCard, sampleArt } from './gallery'
import { coarser, luts } from './fx'
import { sheet } from './jobs'
import { keepTables, readTables, tableIds, writeTable } from './tables'
import { layers } from './layers'
import { PROPS, validateLook, value, type Look } from './look'
import { hasMoves, moveAt } from './moves'
import { monitorCanvas } from './monitor'
import { openPresets } from './nle/open'
import { isPresetFile, PRESETS, type Recipe } from './nle/recipes'
import { nodeStrings } from './nodes'
import type { TextCue } from './project'
import { shade } from './shade'
import { grid, heading, shelf } from './shelf'
import { stackAt } from './stylize'
import { ClipTarget, CueTarget, LayerTarget, MasterTarget, target, type Target } from './target'
import { textArt } from './titles'

type Part = 'design' | 'masks' | 'effects' | 'color' | 'moves' | 'place' | 'text' | 'sound'
const PARTS: Record<Part, string> = { design: 'Design of the avatar', effects: 'Effects', color: 'Colors', moves: 'Animations and keyframes', masks: 'Masks', place: 'Position and size', text: 'Font and text style', sound: 'Sound settings' }
interface Preset {
  id: string
  name: string
  parts: Part[]
  look: Look
  cue?: Partial<TextCue>
  /** How long its movement was, when it is stretched to other items or ends with them. */
  span?: { ms: number; how: 'stretch' | 'end' }
  /** A small picture of the moment it was saved. It stays in this browser. */
  picture?: string
}
const KEY = 'monocut.presets'
const CUE = ['fontSize', 'fontFamily', 'color', 'alignment', 'maxWidth', 'outline', 'background'] as const
const NODE = nodeStrings()
const WORDS: Partial<Record<Part, string[]>> = {
  effects: ['fx', 'splitWay', 'lightColor'], color: ['lut'], moves: ['enter', 'leave', 'loop', 'anim', 'animLeave', 'animOrder', 'animLoop'],
  text: ['weight', 'italic', 'upper', 'outlineColor', 'boxColor', 'fill2'], sound: ['pitch'],
}
const GROUPS: Record<string, Part> = { color: 'color', wheels: 'color', grade: 'color', effects: 'effects', light: 'effects', moves: 'moves', anim: 'moves', transform: 'place', type: 'text', doll: 'design', host: 'design', audio: 'sound', bands: 'sound', eq: 'sound', dynamics: 'sound' }
/** Which part of a preset a setting belongs to. */
function partOf(name: string, kind: 'v' | 's' | 'c'): Part | undefined {
  if (kind === 'c') return 'color'
  if (kind === 's') return name.startsWith('doll') ? 'design' : /^fx[A-Z]/.test(name) ? 'effects' : name in NODE ? 'color' : (Object.keys(WORDS) as Part[]).find((p) => WORDS[p]!.includes(name))
  const group = PROPS[name]?.group ?? ''
  return group.startsWith('fx:') ? 'effects' : GROUPS[group]
}
const list = (): Preset[] => {
  try {
    const all = JSON.parse(localStorage.getItem(KEY) || '[]')
    return Array.isArray(all) ? all : []
  } catch {
    return []
  }
}
function keep(all: Preset[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(all))
    void keepTables(all.map((p) => p.look))
  } catch {
    throw Error('This browser has no room for more presets. Export some and remove them.')
  }
  shelf(document.querySelector('.shelf-tabs [aria-pressed=true]')?.textContent ?? '', true)
}
/** Length of an item on the clock of its keys. */
const lengthOf = (t: Target) => (t instanceof ClipTarget ? t.clip.to - t.clip.from : t instanceof LayerTarget ? t.layer.to - t.layer.from : t instanceof CueTarget ? t.cue.endMs - t.cue.startMs : 0)
/** Animators and masks with other times. */
function timed<T>(v: T, f: (t: number) => number): T {
  if (!v || typeof v !== 'object') return v
  if (!Array.isArray(v)) return Object.fromEntries(Object.entries(v).map(([n, x]) => [n, timed(x, f)])) as T
  if (!v.length || !v.every((k) => k && typeof k === 'object' && typeof k.t === 'number')) return v.map((x) => timed(x, f)) as T
  const out: { t: number }[] = []
  for (const k of v as { t: number }[]) {
    const t = Math.round(f(k.t)), last = out[out.length - 1]
    if (last && t <= last.t) continue
    // Of what lies before the start, the last one counts.
    if (t < 0) out.splice(0, out.length, { ...k, t: 0 })
    else out.push({ ...k, t })
  }
  return out as T
}
const startOf = (t: Target) => (t instanceof ClipTarget ? t.clip.from : t instanceof LayerTarget ? t.layer.from : 0)
/** What of an item can be kept. */
function partsIn(t: Target): Part[] {
  const look = t.look ?? {},
    found = new Set<Part>()
  for (const n of Object.keys(look.v ?? {})) found.add(partOf(n, 'v')!)
  for (const [n, k] of Object.entries(look.k ?? {})) if (k.length) found.add(PROPS[n]?.group === 'transform' ? 'moves' : partOf(n, 'v')!)
  for (const [n, v] of Object.entries(look.s ?? {})) if (v) found.add(partOf(n, 's')!)
  if (Object.values(look.c ?? {}).some(Boolean)) found.add('color')
  if (look.a?.length) found.add('moves')
  if (look.m?.length) found.add('masks')
  found.delete(undefined!)
  if (t instanceof CueTarget) found.add('text')
  else found.delete('text')
  return (Object.keys(PARTS) as Part[]).filter((p) => found.has(p))
}
function take(t: Target, name: string, parts: Part[]): Preset {
  const look = structuredClone(t.look ?? {}) as Look,
    from = startOf(t),
    has = (p: Part | undefined) => !!p && parts.includes(p),
    pick = <T>(all: Record<string, T> | undefined, ok: (n: string) => boolean) => Object.fromEntries(Object.entries(all ?? {}).filter(([n, v]) => v !== undefined && ok(n)))
  const out: Look = {
    v: pick(look.v, (n) => has(partOf(n, 'v'))), s: pick(look.s, (n) => has(partOf(n, 's'))), c: pick(look.c, () => has('color')),
    // Times count from the start of the item, so they fit any other one.
    k: Object.fromEntries(Object.entries(pick(look.k, (n) => has(PROPS[n]?.group === 'transform' ? 'moves' : partOf(n, 'v')))).map(([n, keys]) => [n, keys.map((k) => ({ ...k, t: k.t - from }))])),
    ...(look.a && has('moves') && { a: timed(look.a, (t) => t - from) }), ...(look.m && has('masks') && { m: timed(look.m, (t) => t - from) }),
  }
  const small = el('canvas'),
    seen = monitorCanvas()
  let picture: string | undefined
  if (seen && !(parts.length === 1 && parts[0] === 'sound')) {
    small.width = 160
    small.height = 90
    const k = Math.min(160 / seen.width, 90 / seen.height), c = small.getContext('2d')!
    c.drawImage(seen, (160 - seen.width * k) / 2, (90 - seen.height * k) / 2, seen.width * k, seen.height * k)
    picture = small.toDataURL('image/jpeg', 0.8)
  }
  return { id: crypto.randomUUID(), name, parts, look: out, picture, ...(t instanceof CueTarget && parts.includes('text') ? { cue: Object.fromEntries(CUE.map((n) => [n, t.cue[n]])) } : {}) }
}
async function use(p: Preset) {
  const t = target()
  // Your own avatar comes in as a new one when no other is selected.
  if (p.parts.includes('design') && !(t instanceof LayerTarget && t.layer.gen === 'doll')) return addDoll(p.name, p.look.s ?? {}, p.look.v)
  if (t.locked) return emit('error', 'This item is locked. Unlock it to edit.')
  const sound = t instanceof LayerTarget && layers.library.get(t.layer.assetId)?.kind === 'audio',
    fits = p.parts.filter((x) => (sound ? x === 'sound' : t instanceof MasterTarget ? x === 'effects' || x === 'color' : t instanceof CueTarget ? !['sound', 'color', 'design', 'masks'].includes(x) : x === 'design' ? t instanceof LayerTarget && t.layer.gen === 'doll' : x !== 'text'))
  if (!fits.length) return toast(sound ? 'This preset has no sound settings' : 'Select an item this preset fits first: ' + p.parts.map((x) => PARTS[x].toLowerCase()).join(', '))
  let font = p.cue?.fontFamily ?? ''
  if (font.startsWith('mc-open-') && font.slice(8) in BUNDLED) font = await bundled(font.slice(8))
  else if (font.startsWith('mc-') && !layers.library.has(font.slice(3))) font = ''
  const words = t instanceof CueTarget || (t instanceof LayerTarget && t.layer.gen === 'text')
  if (p.look.a?.length && !words && fits.length === 1) return toast('Select text first. This preset moves its letters.')
  const has = (x: Part | undefined) => !!x && fits.includes(x),
    from = startOf(t),
    long = lengthOf(t),
    when = (ms: number) => from + (p.span?.how === 'stretch' && long ? (ms / p.span.ms) * long : p.span?.how === 'end' && long ? ms + long - p.span.ms : ms)
  const mix = (look: Look) => {
    // The parts in the preset replace the same parts of the item. Everything else stays.
    for (const n of Object.keys(look.v ?? {})) if (has(partOf(n, 'v'))) delete look.v![n]
    for (const n of Object.keys(look.k ?? {})) if (has(PROPS[n]?.group === 'transform' ? 'moves' : partOf(n, 'v'))) delete look.k![n]
    for (const n of Object.keys(look.s ?? {})) if (has(partOf(n, 's'))) delete look.s![n]
    if (has('color')) delete look.c
    for (const [n, v] of Object.entries(p.look.v ?? {})) if (has(partOf(n, 'v'))) (look.v ??= {})[n] = v
    for (const [n, v] of Object.entries(p.look.s ?? {})) if (has(partOf(n, 's'))) (look.s ??= {})[n] = v
    // A figure and a drawn character have different proportions.
    if (has('design')) (look.v ??= {}).ratio = ratioOf(look)
    if (has('color') && p.look.c) look.c = structuredClone(p.look.c)
    for (const [n, keys] of Object.entries(p.look.k ?? {})) {
      if (!has(PROPS[n]?.group === 'transform' ? 'moves' : partOf(n, 'v'))) continue
      const moved = timed(keys, when)
      if (moved.length) (look.k ??= {})[n] = moved
    }
    if (p.look.a && words && has('moves')) look.a = timed(p.look.a, when)
    if (p.look.m && has('masks')) look.m = timed(p.look.m, when)
  }
  if (t instanceof CueTarget) {
    const look = structuredClone(t.cue.look ?? {}) as Look
    mix(look)
    emit('cue', { cue: { ...t.cue, ...(has('text') ? { ...p.cue, fontFamily: font || 'sans-serif' } : {}), look } })
  } else t.change(mix)
  toast(p.name + ' applied')
}
function ask() {
  const t = target(),
    found = partsIn(t)
  if (!found.length) return toast('This item still looks as it came. Add effects, colors or an animation first.')
  sheet('Save as preset', (body, close) => {
    const name = el('input'),
      chosen = new Set<Part>(found.filter((p) => p !== 'place'))
    if (!chosen.size) chosen.add('place')
    name.value = 'My preset ' + (list().length + 1)
    name.maxLength = 60
    name.setAttribute('aria-label', 'Preset name')
    const go = () => {
      if (!chosen.size) return toast('Choose at least one part')
      try {
        keep([take(target(), name.value.trim() || 'My preset', found.filter((p) => chosen.has(p))), ...list()])
      } catch (e) {
        return emit('error', String((e as Error).message))
      }
      close()
      toast('Saved. It is under "My presets" in Effects, Animations, Text, Audio or Avatar.')
    }
    name.onkeydown = (e) => e.key === 'Enter' && go()
    body.append(el('p', 'It can be used on other items and in other projects.'), name, ...found.map((p) => check(PARTS[p], chosen.has(p), (on) => void (on ? chosen.add(p) : chosen.delete(p)))), button('Save', go, true))
    setTimeout(() => name.select())
  })
}
extra['save-preset'] = async () => ask()

function art(p: Preset) {
  if (p.parts.includes('design')) return portrait({ s: { ...DOLL, ...p.look.s }, v: p.look.v })
  if (p.cue) {
    const draw = textArt({
      id: 'preset-' + p.id, text: 'Title', startMs: 0, endMs: 3000, kind: 'title', positionX: 50, positionY: 50, ...(p.cue as Pick<TextCue, (typeof CUE)[number]>),
      fontSize: Math.max(90, Math.min(180, (p.cue.fontSize ?? 50) * 1.7)), alignment: 'center', maxWidth: 100, look: { ...p.look, k: undefined, v: { ...p.look.v, x: 50, y: 50 } },
    })
    return (ctx: CanvasRenderingContext2D, s: number) => {
      ctx.fillStyle = '#3a4152'
      ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height)
      draw(ctx, s === 4 ? 1950 : ((s - 4) * 1000) % 3000)
    }
  }
  if (p.parts.every((x) => x === 'sound'))
    return (ctx: CanvasRenderingContext2D) => {
      const { width: W, height: H } = ctx.canvas
      ctx.fillStyle = '#1f3a30'
      ctx.fillRect(0, 0, W, H)
      ctx.fillStyle = '#4fb286'
      for (let i = 0; i < 26; i++) {
        const h = 8 + 46 * Math.abs(Math.sin(i * 0.55) * Math.cos(i * 0.21))
        ctx.fillRect(16 + i * 5, H / 2 - h / 2, 3, h)
      }
    }
  const still = p.picture ? Object.assign(new Image(), { src: p.picture }) : undefined
  return (ctx: CanvasRenderingContext2D, s: number) => {
    const { width: W, height: H } = ctx.canvas,
      read = (n: string) => value(p.look, n, 0),
      stack = stackAt(p.look, read)
    const from = still?.complete && still.naturalWidth && !stack ? still : sampleArt(),
      pose = hasMoves(p.look) && s !== 4 ? moveAt(p.look, ((s - 4) * 1000) % 2500, 2500, read) : undefined
    if (s === 4 && still?.complete && still.naturalWidth) return ctx.drawImage(still, 0, 0, W, H)
    ctx.save()
    if (pose) {
      ctx.globalAlpha = Math.max(0, Math.min(1, pose.alpha))
      ctx.translate(W / 2 + pose.x * W, H / 2 + pose.y * H)
      ctx.rotate((pose.turn * Math.PI) / 180)
      ctx.scale(pose.w * 0.6, pose.h * 0.6)
      ctx.translate(-W / 2, -H / 2)
    }
    const picture = stack && from instanceof HTMLCanvasElement ? (shade().effects(from, stack, H / 100, s) ?? from) : from
    ctx.drawImage(picture, 0, 0, W, H)
    ctx.restore()
  }
}
/** The own presets that belong on a tab. */
export function ownPresets(parts: Part[], text: boolean) {
  const mine = list().filter((p) => !!p.cue === text && p.parts.some((x) => parts.includes(x)))
  const out = mine.length ? [heading('My presets', 'Yours, in every project. Click to apply.'), grid(...mine.map((p) => {
    const wrap = el('div', '', 'own'),
      drop = el('button', '×', 'icon'),
      c = liveCard(p.name, p.parts.map((x) => PARTS[x]).join(', '), art(p), () => void use(p).catch((e) => emit('error', String(e?.message ?? e))))
    if (p.picture) setTimeout(() => (c as unknown as { show: () => void }).show(), 60)
    drop.title = 'Remove ' + p.name
    drop.setAttribute('aria-label', drop.title)
    drop.onclick = () => {
      const before = list()
      keep(before.filter((x) => x.id !== p.id))
      const back = document.querySelector('#shelf .own-back') as HTMLElement | null
      back?.replaceChildren(el('span', p.name + ' removed'), button('Put it back', () => keep(before)))
    }
    wrap.append(c, drop)
    return wrap
  }))] : []
  return [...out, el('div', '', 'own-back line')]
}
/** Put presets of other editors into the list. */
export const addForeign = async (files: File[]) => addRecipes(await openPresets(files))
export function addRecipes(found: Recipe[]) {
  const all = found.map((r): Preset => {
    const parts = new Set<Part>()
    for (const n of Object.keys(r.look.v ?? {})) parts.add(partOf(n, 'v')!)
    for (const n of Object.keys(r.look.k ?? {})) parts.add(PROPS[n]?.group === 'transform' ? 'moves' : partOf(n, 'v')!)
    for (const n of Object.keys(r.look.s ?? {})) parts.add(partOf(n, 's')!)
    if (Object.keys(r.look.c ?? {}).length) parts.add('color')
    if (r.look.a?.length) parts.add('moves')
    if (r.look.m?.length) parts.add('masks')
    parts.delete(undefined!)
    return { id: crypto.randomUUID(), name: r.name.slice(0, 60) || 'Preset', parts: [...parts], look: r.look, ...(r.span && { span: r.span }) }
  }).filter((p) => p.parts.length)
  if (!all.length) return toast('Nothing in there that monoCut has')
  keep([...all, ...list()])
  toast(all.length === 1 ? `“${all[0].name}” added to My presets` : `${all.length} presets added to My presets`)
}
export const presetTools = () => {
  const bar = el('div', '', 'line')
  bar.append(
    button('Save as preset…', () => ask()),
    button('Export presets', () => {
      const all = list()
      if (!all.length) return toast('There are no presets yet')
      // The small pictures show your videos, so they are left out.
      const tables = Object.fromEntries([...new Set(all.flatMap((p) => tableIds(p.look)))].flatMap((id) => (luts.has(id) ? [[id, writeTable(coarser(luts.get(id)!))]] : [])))
      save(new Blob([JSON.stringify({ monocutPresets: 1, ...(Object.keys(tables).length && { tables }), presets: all.map(({ picture: _, ...p }) => p) }, null, 1)], { type: 'application/json' }), 'my.monocut-presets.json')
    }),
    picker('Import presets', '.json,' + PRESETS.join(','), async (files) => {
      const other = files.filter((f) => isPresetFile(f.name)), f = files.find((x) => !isPresetFile(x.name))
      if (other.length) await addForeign(other)
      if (!f) return
      if (f.size > 60e6) throw Error('This file is too large for presets.')
      let raw: { monocutPresets?: number; presets?: unknown; tables?: unknown }
      try {
        raw = JSON.parse(await f.text())
      } catch {
        throw Error('This file holds no presets.')
      }
      if (raw?.monocutPresets !== 1 || !Array.isArray(raw.presets)) throw Error('This file holds no presets.')
      for (const [id, lut] of readTables(raw.tables)) if (!luts.has(id)) luts.set(id, lut)
      const good = raw.presets.flatMap((p) => checked(p) ?? [])
      const known = new Set(list().map((p) => p.id))
      const fresh = good.filter((p) => !known.has(p.id))
      keep([...fresh, ...list()])
      toast(`${fresh.length} ${fresh.length === 1 ? 'preset' : 'presets'} added` + (good.length < raw.presets.length ? `, ${raw.presets.length - good.length} could not be read` : ''))
    }, true),
  )
  return bar
}
/** A preset from a file, or nothing when it is not a sound one. */
function checked(raw: unknown): Preset | undefined {
  const p = raw as Preset
  try {
    if (!/^[-a-z0-9]{1,80}$/i.test(p.id) || typeof p.name !== 'string' || !Array.isArray(p.parts)) return
    const parts = p.parts.filter((x) => Object.hasOwn(PARTS, x))
    if (!parts.length) return
    // Times may lie before the start of the item.
    const later = { ...p.look, ...(p.look.a && { a: timed(p.look.a, (t) => t + 1e9) }), ...(p.look.m && { m: timed(p.look.m, (t) => t + 1e9) }), k: Object.fromEntries(Object.entries(p.look.k ?? {}).map(([n, k]) => [n, k.map((x) => ({ ...x, t: x.t + 1e9 }))])) }
    validateLook(later)
    const c = p.cue
    if (c && !(typeof c.fontFamily === 'string' && /^#[0-9a-f]{6}$/i.test(c.color ?? '') && ['left', 'center', 'right'].includes(c.alignment ?? '') && [c.fontSize, c.maxWidth].every((n) => Number.isFinite(n) && n! >= 1 && n! <= 512))) return
    return {
      id: p.id, name: p.name.slice(0, 60), parts, look: p.look,
      ...(p.span && Number.isFinite(p.span.ms) && p.span.ms >= 1 && ['stretch', 'end'].includes(p.span.how) && { span: { ms: p.span.ms, how: p.span.how } }),
      ...(c ? { cue: { fontSize: Math.round(c.fontSize!), fontFamily: c.fontFamily, color: c.color, alignment: c.alignment, maxWidth: Math.min(100, Math.round(c.maxWidth!)), outline: !!c.outline, background: !!c.background } } : {}),
    }
  } catch {
    return
  }
}
