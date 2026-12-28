import { checksum } from './digest'
// Portable project archives store each original asset once and the timeline as JSON.
import { pack, STILL_MS } from './layers'
import { validateLook, type Look } from './look'
import { addRecipe } from './recipe'
import { BlobReader, BlobWriter, TextReader, TextWriter, ZipReader, ZipWriter } from '@zip.js/zip.js'

export interface ProjectAsset {
  id: string
  name: string
  kind: 'video' | 'image' | 'audio' | 'overlay' | 'font' | 'model'
  path: string
  size: number
  sha256: string
  durationMs: number
}
export interface ProjectClip {
  id: string
  assetId: string
  inMs: number
  outMs: number
  muted: boolean
  speed?: number
  look?: Look | null
}
export interface TextCue {
  id: string
  text: string
  startMs: number
  endMs: number
  kind: 'title' | 'subtitle'
  fontSize: number
  fontFamily: string
  positionX: number
  positionY: number
  maxWidth: number
  alignment: 'left' | 'center' | 'right'
  color: string
  outline: boolean
  background: boolean
  look?: Look | null
}
export interface Project {
  schemaVersion: number
  projectId: string
  revision: number
  title: string
  assets: ProjectAsset[]
  clips: ProjectClip[]
  textCues: TextCue[]
  exportSettings: Record<string, unknown>
  plugins: Record<string, unknown>
}

const sourceFiles = new Map<string, File>()
const mangaFiles = new Map<string, File>()
const MAX_FILES = 10_000
const MAX_PROJECT_BYTES = 2 * 1024 * 1024 * 1024
const pathSafe = (path: string) =>
  path.length > 0 &&
  path.length <= 1024 &&
  !path.startsWith('/') &&
  !path.includes('\\') &&
  !path.includes(':') &&
  path.split('/').every((part) => part.length > 0 && part !== '.' && part !== '..')

export function validateProject(value: unknown): asserts value is Project {
  const p = value as Project
  if (
    !p ||
    !Number.isSafeInteger(p.revision ?? 0) ||
    (p.revision ?? 0) < 0 ||
    p.schemaVersion !== 1 ||
    typeof p.projectId !== 'string' ||
    typeof p.title !== 'string' ||
    !p.title.trim() ||
    p.title.length > 256 ||
    !Array.isArray(p.assets) ||
    !Array.isArray(p.clips) ||
    p.assets.length > MAX_FILES ||
    p.clips.length > MAX_FILES * 10 ||
    !p.plugins ||
    typeof p.plugins !== 'object' ||
    Array.isArray(p.plugins)
  ) {
    throw Error('Unsupported or invalid monoCut project.')
  }
  // Effects that somebody made come with the project and have to be known before anything uses them.
  const made = (p.plugins['studio'] as { effects?: unknown } | undefined)?.effects
  if (made !== undefined) {
    if (!Array.isArray(made) || made.length > 200) throw Error('Invalid effects in this project.')
    made.forEach(addRecipe)
  }
  p.textCues ??= []
  if (!Array.isArray(p.textCues) || p.textCues.length > 100_000) throw Error('Invalid text cues.')
  for (const cue of p.textCues) {
    cue.positionX ??= 50
    cue.positionY ??= cue.kind === 'title' ? 35 : 84
    cue.maxWidth ??= 90
    cue.alignment ??= 'center'
    cue.color ??= '#ffffff'
    cue.outline ??= true
    cue.background ??= false
  }
  const ids = new Set<string>(),
    paths = new Set<string>()
  for (const a of p.assets) {
    if (
      !a ||
      typeof a.id !== 'string' ||
      !a.id ||
      ids.has(a.id) ||
      typeof a.name !== 'string' ||
      !Number.isSafeInteger(a.size) ||
      a.size <= 0 ||
      !['video', 'image', 'audio', 'overlay', 'font', 'model'].includes(a.kind ?? 'video') ||
      !/^[a-f0-9]{64}$/i.test(a.sha256) ||
      a.path === 'project.json' ||
      !pathSafe(a.path) ||
      paths.has(a.path) ||
      !Number.isSafeInteger(a.durationMs) ||
      a.durationMs < 0
    ) {
      throw Error('Invalid or duplicate project asset.')
    }
    ids.add(a.id)
    paths.add(a.path)
  }
  const byId = new Map(p.assets.map((asset) => [asset.id, asset]))
  const clipIds = new Set<string>()
  for (const c of p.clips) {
    const a = byId.get(c?.assetId)
    if (
      !c ||
      typeof c.id !== 'string' ||
      !c.id ||
      clipIds.has(c.id) ||
      !a ||
      !Number.isSafeInteger(c.inMs) ||
      !Number.isSafeInteger(c.outMs) ||
      c.inMs < 0 ||
      c.outMs - c.inMs < 100 ||
      c.outMs > (a.kind === 'image' ? Math.max(a.durationMs, STILL_MS) : a.durationMs) ||
      (c.speed !== undefined && !(c.speed >= 0.1 && c.speed <= 16)) ||
      !['video', 'image'].includes(a.kind ?? 'video') ||
      typeof c.muted !== 'boolean'
    )
      throw Error('Invalid clip or missing video asset reference.')
    validateLook(c.look)
    clipIds.add(c.id)
  }
  if (!Array.isArray(p.textCues) || p.textCues.length > 100_000) throw Error('Invalid text cues.')
  const cueIds = new Set<string>()
  for (const c of p.textCues) {
    if (
      !c ||
      typeof c.id !== 'string' ||
      !c.id ||
      cueIds.has(c.id) ||
      typeof c.text !== 'string' ||
      !c.text.trim() ||
      [...c.text].length > 10_000 ||
      !Number.isSafeInteger(c.startMs) ||
      !Number.isSafeInteger(c.endMs) ||
      c.startMs < 0 ||
      c.endMs <= c.startMs ||
      !['title', 'subtitle'].includes(c.kind) ||
      !Number.isInteger(c.fontSize) ||
      c.fontSize < 1 ||
      c.fontSize > 512 ||
      (!['', 'sans-serif', 'serif', 'monospace', 'system-ui'].includes(c.fontFamily) &&
        !(
          /^mc-[-a-z0-9]{1,80}$/i.test(c.fontFamily) && byId.get(c.fontFamily.slice(3))?.kind === 'font'
        )) ||
      !Number.isInteger(c.positionX) ||
      c.positionX < 0 ||
      c.positionX > 100 ||
      !Number.isInteger(c.positionY) ||
      c.positionY < 0 ||
      c.positionY > 100 ||
      !Number.isInteger(c.maxWidth) ||
      c.maxWidth < 10 ||
      c.maxWidth > 100 ||
      !['left', 'center', 'right'].includes(c.alignment) ||
      !/^#[a-f\d]{6}$/i.test(c.color) ||
      typeof c.outline !== 'boolean' ||
      typeof c.background !== 'boolean'
    )
      throw Error('Invalid text cue.')
    validateLook(c.look)
    cueIds.add(c.id)
  }
  if (p.plugins['markers'] !== undefined) {
    const markers = p.plugins['markers']
    if (
      !Array.isArray(markers) ||
      markers.length > 500 ||
      markers.some(
        (m: { id?: unknown; atMs?: unknown; label?: unknown }) =>
          !m ||
          typeof m.id !== 'string' ||
          !m.id ||
          !Number.isSafeInteger(m.atMs) ||
          (m.atMs as number) < 0 ||
          typeof m.label !== 'string' ||
          m.label.length > 80,
      )
    ) {
      throw Error('Invalid timeline markers.')
    }
  }
  const manga = p.plugins['manga-recap'] as
    | {
        schemaVersion?: number
        chapters?: { id: string; pageIds: string[]; readingOrder: string }[]
        pages?: {
          id: string
          assetId: string
          chapterId: string
          width: number
          height: number
          order: number
        }[]
        panels?: {
          id: string
          pageId: string
          polygon: { x: number; y: number }[]
          cropShape: string
          state: string
          confidence?: number | null
        }[]
        narration?: {
          id: string
          panelIds: string[]
          text: string
          startMs?: number | null
          endMs?: number | null
        }[]
        keyframes?: {
          id: string
          panelId: string
          centerX: number
          centerY: number
          scale: number
          atMs: number
        }[]
        sourceView?: string
        composition?: { layout: string; blurRadius: number; panelDurationMs: number; aspectRatio?: string }
      }
    | undefined
  if (manga !== undefined) {
    if (
      !manga ||
      manga.schemaVersion !== 1 ||
      !Array.isArray(manga.chapters) ||
      !Array.isArray(manga.pages) ||
      !Array.isArray(manga.panels) ||
      !Array.isArray(manga.narration) ||
      !Array.isArray(manga.keyframes) ||
      !['strip', 'pages', 'cards'].includes(manga.sourceView ?? '') ||
      !manga.composition ||
      !['scroll', 'focus-card', 'free'].includes(manga.composition.layout) ||
      !Number.isFinite(manga.composition.blurRadius) ||
      manga.composition.blurRadius < 0 ||
      manga.composition.blurRadius > 128 ||
      !Number.isSafeInteger(manga.composition.panelDurationMs) ||
      manga.composition.panelDurationMs < 100 ||
      !['landscape', 'portrait', 'square'].includes(manga.composition.aspectRatio ?? 'landscape')
    )
      throw Error('Invalid Manga Recap project data.')
    const mangaIds = new Set<string>()
    for (const chapter of manga.chapters) {
      if (
        !chapter.id ||
        mangaIds.has(chapter.id) ||
        !Array.isArray(chapter.pageIds) ||
        !['top-to-bottom', 'right-to-left', 'left-to-right'].includes(chapter.readingOrder)
      )
        throw Error('Invalid manga chapter data.')
      mangaIds.add(chapter.id)
    }
    const pageIds = new Set<string>()
    for (const page of manga.pages) {
      const asset = byId.get(page.assetId)
      if (
        !page.id ||
        mangaIds.has(page.id) ||
        !asset ||
        (asset.kind ?? 'video') !== 'image' ||
        !Number.isSafeInteger(page.width) ||
        page.width < 1 ||
        !Number.isSafeInteger(page.height) ||
        page.height < 1 ||
        !manga.chapters.some((c) => c.id === page.chapterId)
      )
        throw Error('Invalid manga page data.')
      mangaIds.add(page.id)
      pageIds.add(page.id)
    }
    const panelIds = new Set<string>()
    for (const panel of manga.panels) {
      if (
        !panel.id ||
        mangaIds.has(panel.id) ||
        !pageIds.has(panel.pageId) ||
        !Array.isArray(panel.polygon) ||
        panel.polygon.length < 3 ||
        panel.polygon.length > 64 ||
        !['rectangle', 'square', 'circle', 'polygon'].includes(panel.cropShape) ||
        !['suggested', 'approved', 'skipped'].includes(panel.state) ||
        panel.polygon.some(
          (point) =>
            !Number.isFinite(point.x) ||
            point.x < 0 ||
            point.x > 1 ||
            !Number.isFinite(point.y) ||
            point.y < 0 ||
            point.y > 1,
        )
      )
        throw Error('Invalid manga panel data.')
      mangaIds.add(panel.id)
      panelIds.add(panel.id)
    }
    for (const cue of manga.narration) {
      if (
        !cue.id ||
        mangaIds.has(cue.id) ||
        !cue.text.trim() ||
        !cue.panelIds.length ||
        cue.panelIds.some((id) => !panelIds.has(id)) ||
        (cue.startMs != null && cue.endMs != null && cue.endMs <= cue.startMs)
      )
        throw Error('Invalid manga narration data.')
      mangaIds.add(cue.id)
    }
    for (const keyframe of manga.keyframes) {
      if (
        !keyframe.id ||
        mangaIds.has(keyframe.id) ||
        !panelIds.has(keyframe.panelId) ||
        !Number.isFinite(keyframe.centerX) ||
        keyframe.centerX < 0 ||
        keyframe.centerX > 1 ||
        !Number.isFinite(keyframe.centerY) ||
        keyframe.centerY < 0 ||
        keyframe.centerY > 1 ||
        !Number.isFinite(keyframe.scale) ||
        keyframe.scale < 0.25 ||
        keyframe.scale > 8 ||
        !Number.isSafeInteger(keyframe.atMs)
      )
        throw Error('Invalid manga focus keyframe.')
      mangaIds.add(keyframe.id)
    }
  }
}

export async function writeProject(project: Project, files: Map<string, File>): Promise<Blob> {
  validateProject(project)
  const writer = new ZipWriter(new BlobWriter('application/vnd.monocut.project+zip'), {
    bufferedWrite: false,
    useWebWorkers: false,
  })
  await writer.add('project.json', new TextReader(JSON.stringify(project)))
  let total = new TextEncoder().encode(JSON.stringify(project)).length
  if (total > 32 * 1024 * 1024) throw Error('Project metadata exceeds 32 MiB.')
  for (const asset of project.assets) {
    const file = files.get(asset.id)
    if (!file || file.size !== asset.size) throw Error('Missing or changed asset ' + asset.name)
    total += file.size
    if (total > MAX_PROJECT_BYTES) throw Error('Project is too large to package in this browser.')
    await writer.add(asset.path, new BlobReader(file), { level: 0 })
  }
  return writer.close()
}

function relink(asset: ProjectAsset): Promise<File> {
  return new Promise((resolve, reject) => {
    const dialog = document.createElement('dialog'),
      input = document.createElement('input'),
      cancel = document.createElement('button')
    dialog.className = 'studio'
    dialog.textContent = 'Missing or changed media. Choose the original ' + asset.name + ' to relink it.'
    input.type = 'file'
    cancel.textContent = 'Cancel opening'
    dialog.onkeydown = (e) => e.stopPropagation()
    dialog.onclose = () => {
      dialog.remove()
      const file = input.files?.[0]
      if (file) resolve(file)
      else reject(Error('Opening cancelled.'))
    }
    input.onchange = () => dialog.close()
    cancel.onclick = () => dialog.close()
    dialog.append(input, cancel)
    document.body.append(dialog)
    dialog.showModal()
  })
}

const TYPES: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif', svg: 'image/svg+xml', bmp: 'image/bmp',
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska',
  mp3: 'audio/mpeg', wav: 'audio/wav', flac: 'audio/flac', m4a: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', opus: 'audio/ogg',
}
export const typeOf = (name: string) => TYPES[name.split('.').pop()!.toLowerCase()] ?? ''
export async function readProject(file: Blob): Promise<{ project: Project; assets: Map<string, File> }> {
  const reader = new ZipReader(new BlobReader(file), { useWebWorkers: false })
  try {
    const entries = await reader.getEntries()
    if (entries.length < 1 || entries.length > MAX_FILES + 1)
      throw Error('Project contains too many files.')
    const byName = new Map<string, (typeof entries)[number]>()
    let total = 0
    for (const entry of entries) {
      if (entry.directory || !pathSafe(entry.filename) || byName.has(entry.filename)) {
        throw Error('Project archive contains an unsafe or duplicate path.')
      }
      total += entry.uncompressedSize
      if (total > MAX_PROJECT_BYTES) throw Error('Project is too large to open.')
      byName.set(entry.filename, entry)
    }
    const manifest = byName.get('project.json')
    if (!manifest || manifest.directory || manifest.uncompressedSize > 32 * 1024 * 1024)
      throw Error('Project is missing project.json.')
    const project = JSON.parse(await manifest.getData(new TextWriter())) as unknown
    validateProject(project)
    const assets = new Map<string, File>(),
      once = new Map<string, File>()
    byName.delete('project.json')
    for (const asset of project.assets) {
      const entry = byName.get(asset.path)
      byName.delete(asset.path)
      let source: File | undefined
      if (entry && !entry.directory && entry.uncompressedSize === asset.size) {
        const blob = await entry.getData(new BlobWriter())
        source = new File([blob], asset.name, { type: typeOf(asset.name) })
      }
      if (!source || (await checksum(source)) !== asset.sha256.toLowerCase()) {
        source = await relink(asset)
        if (source.size !== asset.size || (await checksum(source)) !== asset.sha256.toLowerCase())
          throw Error('This is not the original ' + asset.name)
      }
      // The same media used in two ways is one file again.
      const key = asset.sha256.toLowerCase() + asset.name
      assets.set(asset.id, once.get(key) ?? source)
      if (!once.has(key)) once.set(key, source)
    }
    if (byName.size) throw Error('Project has unreferenced archive files.')
    return { project, assets }
  } finally {
    await reader.close()
  }
}

export async function createProject(payload: {
  title: string
  assets: { id: string; name: string; url: string; duration: number; kind?: 'video' | 'image' }[]
  clips: { id: string; source: number; start: number; end: number; muted: boolean; speed?: number; look?: Look | null }[]
  textCues?: TextCue[]
  exportSettings: Record<string, unknown>
  projectMetadata?: Pick<Project, 'projectId' | 'revision' | 'plugins'>
  mangaData?: unknown
  mangaPages?: { assetId: string }[]
}): Promise<{ project: Project; files: Map<string, File> }> {
  // Collect everything before the first await: the editor may switch projects
  // while large media is still being checksummed.
  const files = new Map<string, File>()
  const assets: ProjectAsset[] = []
  for (const item of payload.assets) {
    const file = sourceFiles.get(item.url)
    if (!file) throw Error('Source file is no longer available: ' + item.name)
    const ext = item.name.includes('.') ? item.name.split('.').pop()! : 'bin'
    const path = 'media/' + item.id + '.' + ext.replace(/[^a-z0-9]/gi, '')
    assets.push({
      id: item.id,
      name: item.name,
      kind: item.kind ?? 'video',
      path,
      size: file.size,
      sha256: '',
      durationMs: item.duration,
    })
    files.set(item.id, file)
  }
  for (const page of payload.mangaPages ?? []) {
    const file = mangaFiles.get(page.assetId)
    if (!file) throw Error('Manga page media is no longer available: ' + page.assetId)
    const ext = file.name.includes('.') ? file.name.split('.').pop()! : 'png'
    const path = 'media/' + page.assetId + '.' + ext.replace(/[^a-z0-9]/gi, '')
    assets.push({
      id: page.assetId,
      name: file.name,
      kind: 'image',
      path,
      size: file.size,
      sha256: '',
      durationMs: 0,
    })
    files.set(page.assetId, file)
  }
  const metadata = payload.projectMetadata
  const plugins = { ...(metadata?.plugins || {}) }
  if (payload.mangaData !== undefined) plugins['manga-recap'] = payload.mangaData
  pack(assets, files, plugins, [...payload.clips.map((c) => c.look), ...(payload.textCues ?? []).map((c) => c.look)])
  const kept = structuredClone(plugins)
  for (const asset of assets) asset.sha256 = await checksum(files.get(asset.id)!)
  const project: Project = {
    schemaVersion: 1,
    projectId: metadata?.projectId || crypto.randomUUID(),
    revision: metadata?.revision || 0,
    title: payload.title,
    assets,
    clips: payload.clips.map((c) => ({
      id: c.id,
      assetId: payload.assets[c.source].id,
      inMs: c.start,
      outMs: c.end,
      muted: c.muted,
      ...(c.speed && c.speed !== 1 ? { speed: c.speed } : {}),
      ...(c.look ? { look: c.look } : {}),
    })),
    textCues: (payload.textCues || []).map((cue) => ({
      ...cue,
      positionX: cue.positionX ?? 50,
      positionY: cue.positionY ?? (cue.kind === 'title' ? 35 : 84),
      maxWidth: cue.maxWidth ?? 90,
      alignment: cue.alignment ?? 'center',
      color: cue.color ?? '#ffffff',
      outline: cue.outline ?? true,
      background: cue.background ?? false,
    })),
    exportSettings: payload.exportSettings,
    plugins: kept,
  }
  validateProject(project)
  return { project, files }
}

export function registerSource(url: string, file: File) {
  sourceFiles.set(url, file)
}
export function unregisterSource(url: string) {
  sourceFiles.delete(url)
}
export function unregisterSources() {
  sourceFiles.clear()
}
export function registerMangaFile(id: string, file: File) {
  mangaFiles.set(id, file)
}
export function unregisterMangaFile(id: string) {
  mangaFiles.delete(id)
}
export function unregisterMangaFiles() {
  mangaFiles.clear()
}
