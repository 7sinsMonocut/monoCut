import { VISUALS, type Visual } from './visualize'
import { ALL_FORMATS, BlobSource, Input } from 'mediabunny'
import type { Project, ProjectAsset, TextCue } from './project'
import { isBus, MASTER, type Mixer } from './audio'
import { luts, type Lut } from './fx'
import { validateLook, value, type Look } from './look'
import { readModel, type Model } from './models'
import { recipeOf, sfxId, sfxItem } from './sfx'
import { usedRecipes } from './recipe'
import { circular, stored, type Nest } from './nest'
import { spanOf } from './warp'
import { readKept, type Kept } from './tale'

export type Kind = 'audio' | 'overlay' | 'font' | 'model'
export interface TrackFlags {
  muted?: boolean
  solo?: boolean
  hidden?: boolean
}
export interface Layer {
  id: string
  assetId: string
  start: number
  from: number
  to: number
  gain: number
  panel: string
  locked: boolean
  muted?: boolean
  solo?: boolean
  hidden?: boolean
  lane?: number
  x: number
  y: number
  width: number
  opacity: number
  fade: number
  /** Generated picture instead of a media file: a shape, adjustment or null. */
  gen?: string
  name?: string
  speed?: number
  look?: Look
  /** Primary clip this layer follows. `sync` also copies its trims. */
  link?: string
  sync?: boolean
}
export const GENERATED = ['rect', 'ellipse', 'polygon', 'star', 'heart', 'line', 'arrow', 'path', 'sound', 'adjust', 'null', 'solid', 'camera', 'light', 'mouth', 'scene', 'doll', 'text', 'nest', 'drawing', 'sketch']
/** Stills have no natural end. An hour is ample and keeps range checks simple. */
export const STILL_MS = 3600000
export const layerSpan = (t: Pick<Layer, 'from' | 'to' | 'speed' | 'look'>) => spanOf(t)
export const layerEnd = (t: Layer) => t.start + layerSpan(t)
export interface ColorGrade {
  brightness: number
  contrast: number
  saturation: number
}
export interface LibraryItem {
  file: File
  kind: Kind
  duration: number
  face?: FontFace
  image?: ImageBitmap
  hasAudio?: boolean
  model?: Model
}
export type Style = Pick<
  TextCue,
  | 'fontFamily'
  | 'fontSize'
  | 'alignment'
  | 'color'
  | 'positionX'
  | 'positionY'
  | 'maxWidth'
  | 'background'
  | 'outline'
>
export interface Layers {
  version: 1
  tracks: Layer[]
  /** Timelines that layers of the kind 'nest' show, by ID. */
  nests?: Record<string, Nest>
  /** The script of a documentary and the pictures of its parts. */
  tale?: Kept
  visual: Visual
  blur: number
  color?: ColorGrade
  /** Look applied to the finished picture, below captions. */
  master?: Look
  trackFlags?: Record<string, TrackFlags>
  /** Volume, tone and routing of tracks, buses and the whole mix. */
  mixer?: Mixer
  videoTracks?: number
  audioTracks?: number
  captions: boolean
  karaoke: boolean
  styles: { name: string; style: Style }[]
  locked: string[]
  hidden: string[]
  library: Map<string, LibraryItem>
}
export const neutralColor = (): ColorGrade => ({ brightness: 1, contrast: 1, saturation: 1 })
/** Kinds of files that are seen rather than heard. */
export const seen = (kind: Kind | undefined) => kind === 'overlay' || kind === 'model'
export const isVideoLane = (data: Layers, t: Layer) => !!t.gen || seen(data.library.get(t.assetId)?.kind)
export function layerTrackId(data: Layers, t: Layer) {
  const lane = t.lane ?? 0
  return isVideoLane(data, t) ? 'V' + (lane + 2) : 'A' + (lane + 1)
}
function hasAnySolo(data: Layers) {
  return (
    data.tracks.some((row) => !row.panel && row.solo) ||
    Object.values(data.trackFlags ?? {}).some((flag) => flag.solo)
  )
}
/** Muting a bus mutes what plays into it, and so does solo. */
export function channelAudible(data: Layers, id: string, solo = false) {
  const flags = data.trackFlags ?? {},
    way = [flags[id], flags[data.mixer?.[id]?.to ?? ''], flags[MASTER]]
  if (way.some((f) => f?.muted)) return false
  return !hasAnySolo(data) || solo || way.some((f) => f?.solo)
}
export function isAudible(data: Layers, t: Layer) {
  if (t.gen || t.muted || (t.gain <= 0 && !t.look?.k?.volume)) return false
  return channelAudible(data, layerTrackId(data, t), t.solo)
}
export function primaryAudible(data: Layers, clipMuted: boolean) {
  if (clipMuted) return false
  return channelAudible(data, 'V1')
}
export function isVisible(data: Layers, t: Layer) {
  if (t.hidden) return false
  return !data.trackFlags?.[layerTrackId(data, t)]?.hidden
}
export function primaryVisible(data: Layers) {
  return !data.trackFlags?.V1?.hidden
}
export function captionsVisible(data: Layers) {
  return !data.trackFlags?.T1?.hidden
}
export function trackFlag(data: Layers, trackId: string): TrackFlags {
  return data.trackFlags?.[trackId] ?? {}
}
export function videoTrackCount(data: Layers) {
  let max = Math.max(2, data.videoTracks ?? 2)
  for (const t of data.tracks)
    if (isVideoLane(data, t)) max = Math.max(max, (t.lane ?? 0) + 2)
  return Math.min(64, max)
}
export function audioTrackCount(data: Layers) {
  let max = Math.max(2, data.audioTracks ?? 2)
  for (const t of data.tracks)
    if (data.library.get(t.assetId)?.kind === 'audio') max = Math.max(max, (t.lane ?? 0) + 1)
  return Math.min(64, max)
}
export function empty(): Layers {
  return {
    version: 1,
    tracks: [],
    visual: 'off',
    blur: 0,
    color: neutralColor(),
    trackFlags: {},
    videoTracks: 2,
    audioTracks: 2,
    captions: true,
    karaoke: false,
    styles: [],
    locked: [],
    hidden: [],
    library: new Map(),
  }
}
export let layers = empty()
export function install(next: Layers) {
  for (const item of layers.library.values()) if (item.face) document.fonts.delete(item.face)
  layers = next
  for (const item of layers.library.values()) if (item.face) document.fonts.add(item.face)
}
export const isImage = (file: File) =>
  file.type ? file.type.startsWith('image/') : /\.(png|jpe?g|webp|gif|avif|bmp|svg)$/i.test(file.name)
export function openInput(file: File) {
  return new Input({ formats: ALL_FORMATS, source: new BlobSource(file) })
}
/** First lane with room, so new items never land on top of others. */
export function freeLane(data: Layers, audio: boolean, from: number, to: number) {
  for (let lane = 0; lane < 62; lane++)
    if (!data.tracks.some((t) => !t.panel && (t.lane ?? 0) === lane && isVideoLane(data, t) !== audio && t.start < to && layerEnd(t) > from))
      return lane
  return 0
}
/** The lane of an item, or the first free one when something else is there at that time. */
export function ownLane(data: Layers, item: Layer) {
  const audio = !isVideoLane(data, item), lane = item.lane ?? 0
  const busy = data.tracks.some((t) => t.id !== item.id && !t.panel && (t.lane ?? 0) === lane && isVideoLane(data, t) !== audio && t.start < layerEnd(item) && layerEnd(t) > item.start)
  if (!busy) return lane
  // Not where it is itself, only where the others are not.
  return freeLane({ ...data, tracks: data.tracks.filter((t) => t.id !== item.id) }, audio, item.start, layerEnd(item))
}
export async function addFile(
  data: Layers,
  file: File,
  kind: Kind,
  start = 0,
  own?: string,
  restore = false,
) {
  // The same file twice is kept once.
  const old = own ? undefined : [...data.library].find(([, l]) => l.file === file && l.kind === kind),
    id = old?.[0] ?? own ?? crypto.randomUUID()
  if (kind === 'font') {
    if (file.size > 16 * 1024 * 1024 || !/^[-a-z0-9]{1,80}$/i.test(id))
      throw Error('Choose a font under 16 MiB.')
    const face = await new FontFace('mc-' + id, await file.arrayBuffer()).load()
    data.library.set(id, { file, face, kind, duration: 0 })
    return
  }
  const place = (duration: number, gain: number) => {
    const layer: Layer = {
      id: crypto.randomUUID(), assetId: id, start, from: 0, to: duration, gain, panel: '', locked: false,
      muted: false, solo: false, hidden: false, lane: 0, x: 50, y: 50, width: 50, opacity: 1, fade: 0,
    }
    layer.lane = freeLane(data, kind === 'audio', start, start + duration)
    data.tracks.push(layer)
    return layer
  }
  if (old && kind !== 'model') return place(old[1].image ? 5000 : old[1].duration, kind === 'audio' ? 1 : 0)
  if (kind === 'overlay' && isImage(file)) {
    const image = await createImageBitmap(file)
    data.library.set(id, { file, kind, duration: STILL_MS, image })
    return restore ? undefined : place(5000, 0)
  }
  if (kind === 'model') {
    const model = old?.[1].model ?? (await readModel(file))
    data.library.set(id, { file, kind, duration: STILL_MS, model })
    if (restore) return
    const layer = place(5000, 0)
    layer.width = 30
    return layer
  }
  const source = openInput(file)
  try {
    const track =
      kind === 'audio' ? await source.getPrimaryAudioTrack() : await source.getPrimaryVideoTrack()
    if (!track || !(await track.canDecode())) throw Error('Cannot decode ' + file.name)
    const duration = Math.round(
      ((await track.computeDuration()) - (await track.getFirstTimestamp())) * 1000,
    )
    if (!Number.isSafeInteger(duration) || duration < 1) throw Error('Unknown duration for ' + file.name)
    const hasAudio = kind === 'audio' || !!(await source.getPrimaryAudioTrack())
    data.library.set(id, { file, kind, duration, hasAudio })
    if (!restore) return place(duration, kind === 'audio' ? 1 : 0)
  } finally {
    source.dispose()
  }
}
export function validateLayers(data: Layers) {
  const valid = (x: number, l: number, h: number) => Number.isFinite(x) && x >= l && x <= h
  const ids = new Set<string>()
  if (
    data.version !== 1 ||
    !Array.isArray(data.tracks) ||
    data.tracks.length > 10000 ||
    !valid(data.blur, 0, 64) ||
    (data.color !== undefined &&
      (!data.color ||
        !valid(data.color.brightness, 0.1, 3) ||
        !valid(data.color.contrast, 0.1, 3) ||
        !valid(data.color.saturation, 0, 3))) ||
    (data.trackFlags !== undefined &&
      (!data.trackFlags || typeof data.trackFlags !== 'object' || Array.isArray(data.trackFlags))) ||
    (data.videoTracks !== undefined && (!Number.isSafeInteger(data.videoTracks) || !valid(data.videoTracks, 1, 64))) ||
    (data.audioTracks !== undefined && (!Number.isSafeInteger(data.audioTracks) || !valid(data.audioTracks, 1, 64))) ||
    !VISUALS.includes(data.visual) ||
    typeof data.captions !== 'boolean' ||
    typeof data.karaoke !== 'boolean' ||
    ![data.locked, data.hidden].every((a) => Array.isArray(a) && a.every((x) => typeof x === 'string')) ||
    !Array.isArray(data.styles) ||
    data.styles.length > 200
  )
    throw Error('Invalid mix settings.')
  for (const preset of data.styles) {
    const s = preset?.style
    if (
      !s ||
      typeof preset.name !== 'string' ||
      preset.name.length > 60 ||
      !(
        ['', 'sans-serif', 'system-ui', 'serif', 'monospace'].includes(s.fontFamily) ||
        (/^mc-[-a-z0-9]+$/i.test(s.fontFamily) && data.library.get(s.fontFamily.slice(3))?.face)
      ) ||
      !['left', 'center', 'right'].includes(s.alignment) ||
      !/^#[a-f0-9]{6}$/i.test(s.color) ||
      ![s.positionX, s.positionY, s.fontSize, s.maxWidth].every(Number.isInteger) ||
      !valid(s.positionX, 0, 100) ||
      !valid(s.positionY, 0, 100) ||
      !valid(s.fontSize, 1, 512) ||
      !valid(s.maxWidth, 10, 100) ||
      typeof s.background !== 'boolean' ||
      typeof s.outline !== 'boolean'
    )
      throw Error('Invalid saved caption style.')
  }
  validateLook(data.master)
  if (data.mixer !== undefined) {
    if (!data.mixer || typeof data.mixer !== 'object' || Array.isArray(data.mixer)) throw Error('Invalid mixer settings.')
    for (const [id, c] of Object.entries(data.mixer)) {
      if (!/^([VA][1-9]\d?|B[1-8]|M)$/.test(id) || !c || typeof c !== 'object' || (c.name !== undefined && (typeof c.name !== 'string' || c.name.length > 60)) || (c.to !== undefined && !isBus(String(c.to)))) throw Error('Invalid mixer settings.')
      validateLook(c.look)
    }
  }
  if (data.nests !== undefined) {
    if (!data.nests || typeof data.nests !== 'object' || Array.isArray(data.nests) || Object.keys(data.nests).length > 2000) throw Error('Invalid nests.')
    for (const [id, n] of Object.entries(data.nests))
      if (!/^[-a-z0-9]{1,80}$/i.test(id) || typeof n?.name !== 'string' || n.name.length > 256 || ![n.width, n.height, n.length].every(Number.isSafeInteger) || !valid(n.width, 1, 32768) || !valid(n.height, 1, 32768) || !valid(n.length, 1, 86400000) || !Array.isArray(n.tracks) || n.tracks.length > 10000)
        throw Error('Invalid nests.')
    if (circular(data.nests)) throw Error('A nest contains itself.')
  }
  for (const t of stored(data)) {
    const item = data.library.get(t.assetId)
    validateLook(t.look)
    if (
      (t.gen ? !GENERATED.includes(t.gen) : !item || item.kind === 'font') ||
      (t.name !== undefined && (typeof t.name !== 'string' || t.name.length > 256)) ||
      (t.speed !== undefined && !valid(t.speed, 0.1, 16)) ||
      (t.link !== undefined && typeof t.link !== 'string') ||
      (t.sync !== undefined && typeof t.sync !== 'boolean') ||
      typeof t.id !== 'string' ||
      !t.id ||
      t.id.includes('/') ||
      ids.has(t.id) ||
      typeof t.panel !== 'string' ||
      typeof t.locked !== 'boolean' ||
      (t.muted !== undefined && typeof t.muted !== 'boolean') ||
      (t.solo !== undefined && typeof t.solo !== 'boolean') ||
      (t.hidden !== undefined && typeof t.hidden !== 'boolean') ||
      (t.lane !== undefined && (!Number.isSafeInteger(t.lane) || !valid(t.lane, 0, 63))) ||
      ![t.from, t.to, t.start, t.fade].every(Number.isSafeInteger) ||
      !valid(t.start, 0, 86400000) ||
      !valid(t.from, 0, t.to - 1) ||
      t.to > (item?.duration ?? STILL_MS) ||
      !valid(t.gain, 0, 4) ||
      !valid(t.x, -5000, 5000) ||
      !valid(t.y, -5000, 5000) ||
      !valid(t.width, 1, 400) ||
      !valid(t.opacity, 0, 1) ||
      !valid(t.fade, 0, 60000)
    )
      throw Error('Invalid or missing layer media.')
    ids.add(t.id)
  }
}
export async function restore(project: Project, assets: Map<string, File>) {
  const raw = project.plugins['studio']
  const data: Layers = {
    ...empty(),
    ...((raw as Partial<Layers>) ?? {}),
    color: { ...neutralColor(), ...((raw as Partial<Layers>)?.color ?? {}) },
    trackFlags: { ...((raw as Partial<Layers>)?.trackFlags ?? {}) },
    library: new Map(),
  }
  for (const a of project.assets)
    if (a.kind === 'audio' || a.kind === 'overlay' || a.kind === 'font' || a.kind === 'model') {
      await addFile(data, assets.get(a.id)!, a.kind, 0, a.id, true)
    }
  const saved = (raw as { luts?: Record<string, { name: string; size: number; data: string }> })?.luts ?? {}
  delete (data as { luts?: unknown }).luts
  delete (data as { effects?: unknown }).effects
  if (Object.keys(saved).length > 32) throw Error('Too many LUTs in this project.')
  for (const [id, l] of Object.entries(saved)) {
    if (!/^[-a-z0-9]{1,80}$/i.test(id) || !Number.isInteger(l?.size) || l.size < 2 || l.size > 65 || typeof l.data !== 'string')
      throw Error('Invalid LUT in this project.')
    const bytes = Uint8Array.from(atob(l.data), (c) => c.charCodeAt(0))
    if (bytes.length !== l.size ** 3 * 3) throw Error('Invalid LUT in this project.')
    luts.set(id, { name: String(l.name).slice(0, 80), size: l.size, data: bytes })
  }
  // A sound effect is made from its settings, so a project may come without its file.
  if (Array.isArray(data.tracks))
    for (const t of stored(data))
      if (t && !t.gen && t.look?.s?.sfx && !data.library.has(t.assetId)) {
        validateLook(t.look)
        restoreSound(t, data.library)
      }
  data.tale = readKept(data.tale)
  validateLayers(data)
  return data
}
function usedLuts(looks: (Look | null | undefined)[]) {
  const out: Record<string, Omit<Lut, 'data'> & { data: string }> = {}
  for (const look of looks) {
    const id = look?.s?.lut,
      lut = id && luts.get(id)
    if (!lut || out[id]) continue
    let text = ''
    for (let i = 0; i < lut.data.length; i += 8192) text += String.fromCharCode(...lut.data.subarray(i, i + 8192))
    out[id] = { name: lut.name, size: lut.size, data: btoa(text) }
  }
  return out
}
/** Nests that nothing shows any more are left out when a project is saved. */
function usedNests(data: Layers) {
  const out: Record<string, Nest> = {}
  const take = (tracks: Layer[]) => {
    for (const t of tracks) {
      const id = t.gen === 'nest' ? (t.look?.s?.nest ?? '') : '', nest = data.nests?.[id]
      if (!nest || out[id]) continue
      out[id] = nest
      take(nest.tracks)
    }
  }
  take(data.tracks)
  return Object.keys(out).length ? out : undefined
}
/** The file of a sound effect can always be made again from its settings. */
export function restoreSound(t: Layer, library = layers.library) {
  if (t.gen || library.has(t.assetId) || !t.look?.s?.sfx) return
  const r = recipeOf(t.look)
  if (r && sfxId(r) === t.assetId) library.set(t.assetId, sfxItem(t.look)!)
}
export const NAMES: Record<string, string> = {
  rect: 'Rectangle', ellipse: 'Ellipse', polygon: 'Polygon', star: 'Star', heart: 'Heart', line: 'Line', arrow: 'Arrow',
  path: 'Drawn shape', sound: 'Sound picture', adjust: 'Adjustment', null: 'Motion parent', solid: '3D object', camera: 'Camera', light: 'Light', mouth: 'Mouth', scene: 'Background', doll: 'Character', text: 'Text', nest: 'Nest', drawing: 'Drawing', sketch: 'Hand drawing',
}
/** What a layer is called: its own name, its words, its nest or its file. */
export const layerName = (t: Layer) =>
  t.name || (t.gen === 'text' && t.look?.s?.words?.trim().split('\n')[0].slice(0, 80)) || (t.gen === 'nest' && layers.nests?.[t.look?.s?.nest ?? '']?.name) || layers.library.get(t.assetId)?.file.name || NAMES[t.gen ?? ''] || 'Layer'
/** Everything undo needs. Media files stay in memory and are referenced by ID. */
export function snapshot() {
  const { library, ...settings } = layers
  return JSON.stringify(settings)
}
export function rollback(json: string) {
  const settings = JSON.parse(json) as Omit<Layers, 'library'>
  for (const t of stored(settings as Layers)) restoreSound(t)
  const there = (t: Layer) => t.gen || layers.library.has(t.assetId)
  settings.tracks = settings.tracks.filter(there)
  for (const n of Object.values(settings.nests ?? {})) n.tracks = n.tracks.filter(there)
  Object.assign(layers, { master: undefined, mixer: undefined, nests: undefined, tale: undefined }, settings)
}
export function pack(
  assets: ProjectAsset[],
  files: Map<string, File>,
  plugins: Record<string, unknown>,
  looks: (Look | null | undefined)[] = [],
) {
  validateLayers(layers)
  const { library, ...settings } = layers
  settings.nests = usedNests(layers)
  if (!settings.nests) delete settings.nests
  const all = [...looks, layers.master, ...stored(layers).map((t) => t.look)], lut = usedLuts(all), effects = usedRecipes(all)
  plugins.studio = { ...settings, ...(Object.keys(lut).length ? { luts: lut } : {}), ...(effects.length ? { effects } : {}) }
  for (const [id, item] of library) {
    const file = item.file
    assets.push({
      id,
      name: file.name,
      kind: item.kind,
      durationMs: item.duration,
      path: 'layers/' + id,
      size: file.size,
      sha256: '',
    })
    files.set(id, file)
  }
}
export function tracksFor(data: Layers, scenes: { id: string; durationMs: number }[] = []) {
  const offset = new Map<string, number>()
  let elapsed = 0
  const durations = new Map<string, number>()
  for (const t of data.tracks)
    if (t.panel) durations.set(t.panel, Math.max(100, durations.get(t.panel) ?? 0, layerSpan(t)))
  for (const scene of scenes) {
    offset.set(scene.id, elapsed)
    scene.durationMs = durations.get(scene.id) ?? scene.durationMs
    elapsed += scene.durationMs
  }
  return data.tracks
    .filter((t) => !t.panel || offset.has(t.panel))
    .map((t) => ({ ...t, start: offset.get(t.panel) ?? t.start }))
}
export const volumeOf = (t: Layer, ms: number) => (t.look?.k?.volume ? value(t.look, 'volume', ms) / 100 : t.gain)
export function lengthOf(tracks: Layer[]) {
  return tracks.reduce((end, t) => Math.max(end, layerEnd(t)), 0)
}
