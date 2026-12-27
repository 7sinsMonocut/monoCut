import { checksum } from './digest'
import { ALL_FORMATS, BlobSource, Input } from 'mediabunny'
import type { Project, ProjectAsset, TextCue } from './project'

export type Kind = 'audio' | 'overlay' | 'font'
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
}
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
  visual: 'off' | 'wave' | 'spectrum' | 'pulse'
  blur: number
  color?: ColorGrade
  trackFlags?: Record<string, TrackFlags>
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
export function layerTrackId(data: Layers, t: Layer) {
  const kind = data.library.get(t.assetId)?.kind
  const lane = t.lane ?? 0
  return kind === 'overlay' ? 'V' + (lane + 2) : 'A' + (lane + 1)
}
function hasAnySolo(data: Layers) {
  return (
    data.tracks.some((row) => !row.panel && row.solo) ||
    Object.values(data.trackFlags ?? {}).some((flag) => flag.solo)
  )
}
export function isAudible(data: Layers, t: Layer) {
  if (t.muted || t.gain <= 0) return false
  const flag = data.trackFlags?.[layerTrackId(data, t)]
  if (flag?.muted) return false
  if (hasAnySolo(data)) return !!t.solo || !!flag?.solo
  return true
}
export function primaryAudible(data: Layers, clipMuted: boolean) {
  if (clipMuted) return false
  const flag = data.trackFlags?.V1
  if (flag?.muted) return false
  if (hasAnySolo(data)) return !!flag?.solo
  return true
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
export function filterCss(data: Layers, heightPx: number, includeBlur: boolean) {
  const parts: string[] = []
  if (includeBlur && data.blur) parts.push('blur(' + (data.blur * heightPx) / 540 + 'px)')
  const c = data.color
  if (c) {
    if (c.brightness !== 1) parts.push('brightness(' + c.brightness + ')')
    if (c.contrast !== 1) parts.push('contrast(' + c.contrast + ')')
    if (c.saturation !== 1) parts.push('saturate(' + c.saturation + ')')
  }
  return parts.join(' ')
}
export function videoTrackCount(data: Layers) {
  let max = Math.max(2, data.videoTracks ?? 2)
  for (const t of data.tracks)
    if (data.library.get(t.assetId)?.kind === 'overlay') max = Math.max(max, (t.lane ?? 0) + 2)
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
export function openInput(file: File) {
  return new Input({ formats: ALL_FORMATS, source: new BlobSource(file) })
}
export async function addFile(
  data: Layers,
  file: File,
  kind: Kind,
  start = 0,
  id: string = crypto.randomUUID(),
  restore = false,
) {
  if (kind === 'font') {
    if (file.size > 16 * 1024 * 1024 || !/^[-a-z0-9]{1,80}$/i.test(id))
      throw Error('Choose a font under 16 MiB.')
    const face = await new FontFace('mc-' + id, await file.arrayBuffer()).load()
    data.library.set(id, { file, face, kind, duration: 0 })
    return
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
    data.library.set(id, { file, kind, duration })
    if (!restore) {
      const layer: Layer = {
        id: crypto.randomUUID(),
        assetId: id,
        start,
        from: 0,
        to: duration,
        gain: kind === 'audio' ? 1 : 0,
        panel: '',
        locked: false,
        muted: false,
        solo: false,
        hidden: false,
        lane: 0,
        x: 50,
        y: 50,
        width: 50,
        opacity: 1,
        fade: 0,
      }
      data.tracks.push(layer)
      return layer
    }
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
    !['off', 'wave', 'spectrum', 'pulse'].includes(data.visual) ||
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
  for (const t of data.tracks) {
    const item = data.library.get(t.assetId)
    if (
      !item ||
      item.kind === 'font' ||
      typeof t.id !== 'string' ||
      !t.id ||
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
      t.to > item.duration ||
      !valid(t.gain, 0, 2) ||
      !valid(t.x, 0, 100) ||
      !valid(t.y, 0, 100) ||
      !valid(t.width, 1, 200) ||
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
    if (a.kind === 'audio' || a.kind === 'overlay' || a.kind === 'font') {
      await addFile(data, assets.get(a.id)!, a.kind, 0, a.id, true)
    }
  validateLayers(data)
  return data
}
export async function pack(
  assets: ProjectAsset[],
  files: Map<string, File>,
  plugins: Record<string, unknown>,
) {
  validateLayers(layers)
  const { library, ...settings } = layers
  plugins.studio = settings
  for (const [id, item] of library) {
    const file = item.file
    const hash = await checksum(file)
    assets.push({
      id,
      name: file.name,
      kind: item.kind,
      durationMs: item.duration,
      path: 'layers/' + id,
      size: file.size,
      sha256: hash,
    })
    files.set(id, file)
  }
}
export function tracksFor(data: Layers, scenes: { id: string; durationMs: number }[] = []) {
  const offset = new Map<string, number>()
  let elapsed = 0
  const durations = new Map<string, number>()
  for (const t of data.tracks)
    if (t.panel) durations.set(t.panel, Math.max(100, durations.get(t.panel) ?? 0, t.to - t.from))
  for (const scene of scenes) {
    offset.set(scene.id, elapsed)
    scene.durationMs = durations.get(scene.id) ?? scene.durationMs
    elapsed += scene.durationMs
  }
  return data.tracks
    .filter((t) => !t.panel || offset.has(t.panel))
    .map((t) => ({ ...t, start: offset.get(t.panel) ?? t.start }))
}
export function lengthOf(tracks: Layer[]) {
  return tracks.reduce((end, t) => Math.max(end, t.start + t.to - t.from), 0)
}
