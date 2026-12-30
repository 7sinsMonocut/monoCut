import { forget as forgetPlace, reading, settled, showSaved } from './desktop'
import { dress } from './characters'
import { isModelFile } from './models'
import { hides, light, maxEdge } from './device'
import { sources, type Source } from './sources'
import { draw, monitorTime, pause, play, resetMonitor, seek, setSequence, useFiles } from './monitor'
import { action } from './actions'
import { autosave, flush, localProject, localProjects, localRevision, removeLocal, useBuilder } from './autosave'
import { emit, toast } from './bus'
import { keepLut, parseCube } from './fx'
import { panels } from './panels'
import { stopPeaks, undisturbed, waveform } from './peaks'
import {
  createProject,
  writeProject,
  readProject,
  registerMangaFile,
  registerSource,
  unregisterMangaFile,
  unregisterMangaFiles,
  unregisterSource,
  unregisterSources,
} from './project'
import { canMake, Film, lacksEngine, native } from './native'
import { draft, remember, sound, forget, shareable, share } from './save'
import { browse, pageFiles } from './chapters'
import { agent, local } from './local'
import { studio } from './studio'
import { scenesFor } from './composition'
import {
  layerName,
  lengthOf,
  layers, restoreSound,
  restore,
  empty,
  install,
  layerTrackId,
  layerEnd,
  layerSpan,
  addFile,
  ownLane,
  snapshot,
  rollback,
  STILL_MS,
  videoTrackCount,
  audioTrackCount,
  isVideoLane,
  type Layer,
  type Layers, opener,
} from './layers'
import { encode, exportNote } from './export'
import { isForeign, openForeign } from './nle/open'
import { isPresetFile } from './nle/recipes'
import { isTemplateFile } from './nle/templates'
import { addForeign } from './presets'
import { dropPlugin, isPlugin } from './plugins'
import { addTemplates } from './templates'
import type { Key, Look } from './look'
import { sourceAt, timeOf } from './warp'
import type { Project } from './project'
let chapterJob: AbortController | undefined

const files = new Map<string, File>()
useFiles(files)
const thumbnails = new Set<string>()
let controller: AbortController | undefined
type PageView = { url: string; thumb: string; name: string; width: number; height: number }
const mangaViews = new Map<string, PageView>()
let pluginData: Record<string, unknown> = {}
type Staged = {
  layers: Layers
  plugins: Record<string, unknown>
  pages: Map<string, PageView>
  sources: { url: string; thumb: string }[]
  assets: Map<string, File>
}
let pending: Staged | undefined
function dropPages(views: Map<string, PageView>) {
  for (const view of views.values()) {
    URL.revokeObjectURL(view.url)
    URL.revokeObjectURL(view.thumb)
    files.delete(view.url)
  }
  views.clear()
}
function finishOpen(accept: boolean) {
  if (!pending) return
  const stage = pending
  pending = undefined
  settled(accept)
  // Finish storing the previous project before its files are released.
  if (accept) void flush()
  if (!accept) {
    dropPages(stage.pages)
    for (const source of stage.sources) releaseSource(source.url, source.thumb)
    return
  }
  install(stage.layers)
  pluginData = stage.plugins
  dropPages(mangaViews)
  unregisterMangaFiles()
  for (const [id, view] of stage.pages) {
    mangaViews.set(id, view)
    registerMangaFile(id, stage.assets.get(id)!)
  }
}

async function mangaView(file: File, id: string, views = mangaViews) {
  const bitmap = await createImageBitmap(file)
  const imageWidth = bitmap.width,
    imageHeight = bitmap.height
  const canvas = document.createElement('canvas')
  const scale = Math.min(1, 240 / imageWidth, 360 / imageHeight)
  canvas.width = Math.max(1, Math.round(imageWidth * scale))
  canvas.height = Math.max(1, Math.round(imageHeight * scale))
  canvas.getContext('2d', { alpha: false })!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  const thumb = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.78))
  if (!thumb) throw Error('Cannot create a manga page thumbnail.')
  const url = URL.createObjectURL(file),
    thumbnail = URL.createObjectURL(thumb)
  files.set(url, file)
  views.set(id, { url, thumb: thumbnail, name: file.name, width: imageWidth, height: imageHeight })
  if (views === mangaViews) registerMangaFile(id, file)
  return { assetId: id, name: file.name, url, thumb: thumbnail, width: imageWidth, height: imageHeight }
}

function releaseSource(url: string, thumb: string) {
  URL.revokeObjectURL(url)
  URL.revokeObjectURL(thumb)
  files.delete(url)
  sources.delete(url)
  thumbnails.delete(thumb)
  unregisterSource(url)
}

function listed(source: Source) {
  sources.set(source.url, source)
  return JSON.stringify(source)
}
export async function probe(file: File, assetId?: string, knownKind?: string) {
  const url = URL.createObjectURL(file)
  const id = assetId || crypto.randomUUID()
  if (knownKind === 'image' || file.type.startsWith('image/')) {
    try {
      const bitmap = await createImageBitmap(file)
      const width = bitmap.width, height = bitmap.height
      const canvas = document.createElement('canvas')
      const scale = Math.min(1, 240 / bitmap.width, 135 / bitmap.height)
      canvas.width = Math.max(1, Math.round(bitmap.width * scale))
      canvas.height = Math.max(1, Math.round(bitmap.height * scale))
      canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      bitmap.close()
      const thumb = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82))
      if (!thumb) throw Error('Cannot make a thumbnail for ' + file.name)
      const thumbnail = URL.createObjectURL(thumb)
      thumbnails.add(thumbnail)
      files.set(url, file)
      registerSource(url, file)
      return listed({ id, name: file.name, url, duration: 5000, width, height, thumb: thumbnail, kind: 'image' })
    } catch (err) {
      URL.revokeObjectURL(url)
      throw String(err)
    }
  }
  const v = document.createElement('video')
  v.muted = true
  v.playsInline = true
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Timed out opening ' + file.name)), 20000)
      v.onloadeddata = () => {
        clearTimeout(timer)
        resolve()
      }
      v.onerror = () => {
        clearTimeout(timer)
        reject(Error('Unsupported or damaged video: ' + file.name))
      }
      v.preload = 'auto'
      v.src = url
    })
    const duration = Math.round(v.duration * 1000)
    if (!v.videoWidth || !Number.isFinite(duration) || duration < 100) {
      throw Error('Choose a video with a known duration of at least 0.1 seconds.')
    }
    const thumb = document.createElement('canvas')
    thumb.width = 240
    thumb.height = 135
    const scale = Math.max(240 / v.videoWidth, 135 / v.videoHeight)
    const w = v.videoWidth * scale
    const h = v.videoHeight * scale
    thumb.getContext('2d')!.drawImage(v, (240 - w) / 2, (135 - h) / 2, w, h)
    const jpeg = await new Promise<Blob | null>((resolve) => thumb.toBlob(resolve, 'image/jpeg', 0.8))
    if (!jpeg) throw Error('Cannot make a thumbnail for ' + file.name)
    const image = URL.createObjectURL(jpeg)
    thumbnails.add(image)
    files.set(url, file)
    registerSource(url, file)
    return listed({
      id,
      name: file.name,
      url,
      duration,
      width: v.videoWidth,
      height: v.videoHeight,
      thumb: image,
      kind: 'video',
    })
  } catch (err) {
    URL.revokeObjectURL(url)
    throw String(err)
  } finally {
    v.onerror = v.onloadeddata = null
    v.removeAttribute('src')
    v.load()
  }
}

async function buildProject(json: string) {
  const p = JSON.parse(json)
  const nextPlugins: Record<string, unknown> = { ...pluginData }
  if (Array.isArray(p.markers) && p.markers.length) nextPlugins.markers = p.markers
  else delete nextPlugins.markers
  p.projectMetadata.plugins = nextPlugins
  return createProject({ ...p, mangaPages: p.mangaData?.pages })
}
useBuilder(buildProject)

async function stageProject(project: Project, assets: Map<string, File>) {
  const stage: Staged = {
    layers: await restore(project, assets),
    plugins: project.plugins,
    sources: [],
    pages: new Map(),
    assets,
  }
  pending = stage
  const manga = project.plugins['manga-recap'] as { pages?: { assetId: string }[] } | undefined
  const mangaAssetIds = new Set((manga?.pages ?? []).map((page) => page.assetId))
  for (const asset of project.assets) {
    const sourceFile = assets.get(asset.id)!
    if ((asset.kind ?? 'video') === 'video' || (asset.kind === 'image' && !mangaAssetIds.has(asset.id)))
      stage.sources.push(JSON.parse(await probe(sourceFile, asset.id, asset.kind ?? 'video').catch(async (e) => {
        const copy = await opener.readable(sourceFile, true)
        if (copy === sourceFile) throw e
        assets.set(asset.id, copy)
        return probe(copy, asset.id, asset.kind ?? 'video')
      })))
    if (asset.kind === 'image' && mangaAssetIds.has(asset.id)) await mangaView(sourceFile, asset.id, stage.pages)
  }
  const pages = manga?.pages?.map((page) => ({ ...page, ...stage.pages.get(page.assetId) })) ?? []
  const markers = Array.isArray(project.plugins['markers']) ? project.plugins['markers'] : []
  return JSON.stringify({ project, sources: stage.sources, pages, manga: manga ?? null, markers })
}

const SOUND = /\.(mp3|wav|m4a|aac|flac|ogg|oga|opus|weba|aif|aiff)$/i
async function importFile(file: File, place: boolean, at: number): Promise<string> {
  // The first music track belongs under the whole video, not wherever the playhead is.
  const soundAt = layers.tracks.some((t) => layers.library.get(t.assetId)?.kind === 'audio') ? Math.round(at) : 0
  try {
    if (/\.(srt|vtt|ass|ssa|lrc)$/i.test(file.name)) {
      if (file.size > 16 * 1024 * 1024) throw Error('Subtitle files are limited to 16 MB.')
      emit('subtitles', { name: file.name, text: await file.text() })
      return 'null'
    }
    if (/\.cube$/i.test(file.name)) {
      if (file.size > 32 * 1024 * 1024) throw Error('LUT files are limited to 32 MB.')
      keepLut(parseCube(await file.text(), file.name))
      toast('LUT added. Choose it under Color on the right, or on a node of the Color page.')
      emit('edit')
      return 'null'
    }
    if (isModelFile(file)) {
      const layer = await addFile(layers, file, 'model', Math.round(at), crypto.randomUUID(), !place)
      if (layer) dress(layer)
      emit('edit')
      if (layer) emit('select', { kind: 'layer', id: layer.id })
      return 'null'
    }
    if (/\.(ttf|otf|woff2?)$/i.test(file.name)) {
      const id = crypto.randomUUID()
      await addFile(layers, file, 'font', 0, id)
      document.fonts.add(layers.library.get(id)!.face!)
      toast('Font added. Choose it for any text.')
      emit('edit')
      return 'null'
    }
    if (isTemplateFile(file.name)) {
      await addTemplates([file])
      return 'null'
    }
    if (isPlugin(file.name)) {
      await dropPlugin(file)
      return 'null'
    }
    if (isPresetFile(file.name)) {
      await addForeign([file])
      return 'null'
    }
    if (/\.monocut$/i.test(file.name) || isForeign(file.name)) throw Error('Use Open to load a project.')
    if (!/\.(png|jpe?g|webp|gif|avif|bmp|svg)$/i.test(file.name)) file = await opener.readable(file)
    const sound = file.type.startsWith('audio/') || (!file.type.startsWith('video/') && SOUND.test(file.name))
    if (!sound) {
      try {
        return await probe(file)
      } catch (error) {
        // Some recordings use a video container but only hold sound.
        if (file.type.startsWith('image/')) throw error
        const copy = await opener.readable(file, true)
        if (copy !== file) return await probe(copy)
        try {
          await addFile(layers, file, 'audio', soundAt, crypto.randomUUID(), !place)
        } catch {
          throw error
        }
        emit('edit')
        return 'null'
      }
    }
    await addFile(layers, file, 'audio', soundAt, crypto.randomUUID(), !place)
    emit('edit')
    return 'null'
  } catch (error) {
    throw String(error)
  }
}

/** Small synchronous edits on one layer, requested by the timeline. */
function layerOp(op: string, id: string, json: string): string {
  const find = (key: string) => layers.tracks.find((t) => t.id === key)
  if (op === 'attached')
    return JSON.stringify(
      layers.tracks
        .filter((t) => !t.panel && !t.locked)
        .map((t) => ({ id: t.id, start: t.start, from: t.from, to: t.to, speed: t.speed ?? 1, ramp: t.look?.k?.speed ?? null, link: t.link ?? null, sync: !!t.sync })),
    )
  // Items that moved with a cut may have landed on others of their track.
  if (op === 'apart') {
    for (const key of JSON.parse(json) as string[]) {
      const t = find(key)
      if (t) t.lane = ownLane(layers, t)
    }
    return ''
  }
  if (op === 'paste') {
    if (!json) return ''
    const copy = { ...(JSON.parse(json) as Layer), id: crypto.randomUUID(), start: Number(id), link: undefined, sync: undefined, locked: false }
    restoreSound(copy)
    if (!copy.gen && !layers.library.has(copy.assetId)) return ''
    copy.lane = ownLane(layers, copy)
    layers.tracks.push(copy)
    return copy.id
  }
  const t = find(id)
  if (!t) return ''
  if (op === 'copy') return JSON.stringify(t)
  if (op === 'look') return JSON.stringify(t.look ?? null)
  if (op === 'delete') {
    layers.tracks.splice(layers.tracks.indexOf(t), 1)
    for (const other of layers.tracks) if (other.look?.s?.parent === id) delete other.look.s.parent
  }
  if (op === 'patch') {
    const { ramp, ...patch } = JSON.parse(json) as Partial<Layer> & { look?: Look | null; ramp?: Key[] | null }
    // Dragging a linked layer by hand gives it its own place.
    if (t.sync && ('from' in patch || 'to' in patch)) t.sync = false
    Object.assign(t, patch)
    if (patch.look === null) delete t.look
    // Detached sound follows the speed ramp of its picture.
    if (ramp) ((t.look ??= {}).k ??= {}).speed = ramp
    else if (ramp === null) delete t.look?.k?.speed
    // Rust writes a missing link as null, which a saved project must not hold.
    if (!t.link) delete t.link
  }
  if (op === 'split') {
    const at = Number(json)
    if (t.locked || at < t.start + 50 || at > layerEnd(t) - 50) return ''
    const cut = Math.round(sourceAt(t, at - t.start))
    const right: Layer = { ...structuredClone(t), id: crypto.randomUUID(), start: at, from: cut }
    t.to = cut
    for (const [side, name] of [[t, 'fadeOut'], [right, 'fadeIn']] as const) if (side.look?.v) delete side.look.v[name]
    layers.tracks.splice(layers.tracks.indexOf(t) + 1, 0, right)
    return right.id
  }
  return ''
}

export const media = {
  monitorTime,
  agent,
  studio(json: string) {
    return studio(JSON.parse(json), mangaViews, files)
  },
  detachPanel: (id: string) => {
    for (const t of layers.tracks)
      if (t.panel === id) {
        t.panel = ''
        t.gain = 0
      }
  },
  cueLocked: (id: string) => layers.locked.includes(id),
  cueHidden: (id: string) => layers.hidden.includes(id),
  layerDuration: () => lengthOf(layers.tracks.filter((t) => !t.panel)),
  layerSummary() {
    const items = layers.tracks
      .filter((t) => !t.panel)
      .map((t) => {
        const meta = layers.library.get(t.assetId)
        const keys = new Set(Object.values(t.look?.k ?? {}).flatMap((list) => list.map((k) => Math.round(timeOf(t, k.t)))))
        return {
          id: t.id,
          name: layerName(t),
          kind: t.gen || meta?.kind === 'model' ? 'overlay' : (meta?.kind ?? 'audio'),
          trackId: layerTrackId(layers, t),
          asset: t.assetId,
          shape: t.gen ?? '',
          start: t.start,
          end: layerEnd(t),
          from: t.from,
          to: t.to,
          limit: meta?.duration ?? STILL_MS,
          speed: t.speed ?? 1,
          ramp: t.look?.k?.speed ?? null,
          lane: t.lane ?? 0,
          still: !!t.gen || !!meta?.image || !!meta?.model,
          muted: !!t.muted,
          solo: !!t.solo,
          hidden: !!t.hidden,
          locked: t.locked,
          label: t.look?.s?.label ?? '',
          keys: [...keys].filter((k) => k >= 0 && k <= layerSpan(t)),
        }
      })
    return JSON.stringify({
      items,
      flags: layers.trackFlags ?? {},
      videoTracks: videoTrackCount(layers),
      audioTracks: audioTrackCount(layers),
    })
  },
  layerOp,
  snapshot,
  rollback,
  setSequence,
  play: (at: number, rate: number, repeat: boolean) => void play(at, rate, repeat),
  pause,
  seek,
  redraw: draw,
  panels,
  waveform: (id: string) => waveform(id, files.get(id) ?? layers.library.get(id)?.file),
  action: (name: string, json: string) => void action(name, JSON.parse(json), files, mangaViews),
  exportNote: () => exportNote,
  autosave,
  localProjects,
  removeLocal,
  async openLocal(id: string) {
    try {
      await flush()
      const found = await localProject(id)
      if (!found) throw Error('That project is no longer stored on this device.')
      return await stageProject(found.project, found.assets)
    } catch (e) {
      finishOpen(false)
      throw String(e)
    }
  },
  importFile,
  addTrack(kind: string) {
    if (kind === 'video') layers.videoTracks = Math.min(64, videoTrackCount(layers) + 1)
    if (kind === 'audio') layers.audioTracks = Math.min(64, audioTrackCount(layers) + 1)
  },
  removeTrack(kind: string) {
    if (kind === 'video') {
      const count = videoTrackCount(layers)
      const highestUsed = Math.max(
        2,
        ...layers.tracks
          .filter((t) => isVideoLane(layers, t))
          .map((t) => (t.lane ?? 0) + 2),
      )
      if (count > highestUsed) {
        delete layers.trackFlags?.['V' + count]
        delete layers.mixer?.['V' + count]
        layers.videoTracks = count - 1
      }
    } else if (kind === 'audio') {
      const count = audioTrackCount(layers)
      const highestUsed = Math.max(
        2,
        ...layers.tracks
          .filter((t) => layers.library.get(t.assetId)?.kind === 'audio')
          .map((t) => (t.lane ?? 0) + 1),
      )
      if (count > highestUsed) {
        delete layers.trackFlags?.['A' + count]
        delete layers.mixer?.['A' + count]
        layers.audioTracks = count - 1
      }
    }
  },
  toggleTrackFlag(trackId: string, flag: string) {
    if (!['muted', 'solo', 'hidden'].includes(flag) || !/^([VTAB][1-9]\d?|M)$/.test(trackId)) return
    const flags = (layers.trackFlags ??= {})
    const entry = (flags[trackId] ??= {})
    const key = flag as 'muted' | 'solo' | 'hidden'
    entry[key] = !entry[key]
  },
  captionsHidden: () => !!layers.trackFlags?.T1?.hidden,
  finishOpen,
  hasLayers: () => layers.library.size > 0 || layers.tracks.length > 0,
  forget,
  shareable,
  share,
  async importManga(filesIn: File[]): Promise<string> {
    const pages = []
    try {
      for await (const file of pageFiles(filesIn)) {
        if (!/^image\/(png|jpeg|webp)$/i.test(file.type) && !/\.(png|jpe?g|webp)$/i.test(file.name))
          continue
        pages.push(await mangaView(file, crypto.randomUUID()))
      }
      return JSON.stringify(pages)
    } catch (error) {
      for (const page of pages) media.releaseMangaPage(page.assetId)
      throw String(error)
    }
  },
  cancelChapter() {
    chapterJob?.abort()
  },
  async downloadChapter(provider: string, url: string): Promise<string> {
    chapterJob = new AbortController()
    try {
      const blob = await local('pages', { provider, url }, chapterJob.signal)
      return await media.importManga([new File([blob], 'pages.cbz')])
    } catch (error) {
      throw String(error)
    } finally {
      chapterJob = undefined
    }
  },
  async searchMangaProvider(query: string) {
    try {
      return JSON.stringify(await browse(query))
    } catch (error) {
      throw String(error)
    }
  },
  releaseMangaPage(assetId: string) {
    const view = mangaViews.get(assetId)
    if (view) {
      URL.revokeObjectURL(view.url)
      URL.revokeObjectURL(view.thumb)
      files.delete(view.url)
      mangaViews.delete(assetId)
    }
    unregisterMangaFile(assetId)
  },
  async detectPanels(pageId: string, url: string, minGutter: number, brightness: number) {
    const image = new Image()
    image.src = url
    await image.decode()
    const width = Math.min(160, image.naturalWidth)
    const height = Math.max(
      1,
      Math.min(2400, Math.round((image.naturalHeight * width) / image.naturalWidth)),
    )
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d', { willReadFrequently: true })!
    context.drawImage(image, 0, 0, width, height)
    const rgba = context.getImageData(0, 0, width, height).data
    const gap = Math.max(2, Math.round((minGutter * height) / image.naturalHeight))
    const rowGutters = [],
      columnGutters = []
    for (let y = 0; y < height; y++) {
      let light = 0
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4
        const l = rgba[i] * 0.2126 + rgba[i + 1] * 0.7152 + rgba[i + 2] * 0.0722
        if (l >= brightness * 255) light++
      }
      rowGutters.push(light / width >= 0.94)
    }
    for (let x = 0; x < width; x++) {
      let light = 0
      for (let y = 0; y < height; y++) {
        const i = (y * width + x) * 4
        const l = rgba[i] * 0.2126 + rgba[i + 1] * 0.7152 + rgba[i + 2] * 0.0722
        if (l >= brightness * 255) light++
      }
      columnGutters.push(light / height >= 0.94)
    }
    const segments = (gutters: boolean[], minimum: number, size: number) => {
      const out: [number, number][] = []
      let start = 0,
        blank = 0
      for (let i = 0; i < size; i++) {
        if (gutters[i]) blank++
        else {
          if (blank >= minimum && i - blank > start) out.push([start, i - blank])
          if (blank >= minimum) start = i
          blank = 0
        }
      }
      if (size - blank > start) out.push([start, size - blank])
      return out
    }
    const ys = segments(rowGutters, gap, height)
    const xGap = Math.max(2, Math.round((minGutter * width) / image.naturalWidth))
    const xs = segments(columnGutters, xGap, width)
    const cells: [number, number, number, number][] = []
    for (const [top, bottom] of ys) {
      const local = segments(
        Array.from({ length: width }, (_, x) => {
          let light = 0
          for (let y = top; y < bottom; y++) {
            const i = (y * width + x) * 4
            if (rgba[i] * 0.2126 + rgba[i + 1] * 0.7152 + rgba[i + 2] * 0.0722 >= brightness * 255) light++
          }
          return light >= (bottom - top) * 0.94
        }),
        xGap,
        width,
      ).filter(([left, right]) => right - left >= width * 0.08)
      if (local.length > 1) {
        for (const [left, right] of local) cells.push([left, top, right, bottom])
      } else cells.push([xs.length ? xs[0][0] : 0, top, xs.length ? xs[xs.length - 1][1] : width, bottom])
    }
    const usable = cells.length ? cells : [[0, 0, width, height]]
    return JSON.stringify(
      usable.slice(0, 200).map(([left, top, right, bottom], index) => ({
        id: crypto.randomUUID(),
        pageId,
        order: index,
        confidence: cells.length ? 0.6 : 0.25,
        state: 'suggested',
        cropShape: 'rectangle',
        polygon: [
          { x: left / width, y: top / height },
          { x: right / width, y: top / height },
          { x: right / width, y: bottom / height },
          { x: left / width, y: bottom / height },
        ],
      })),
    )
  },
  subtitleExport(text: string, format: string) {
    return remember(
      new Blob([text], {
        type: format === 'vtt' ? 'text/vtt;charset=utf-8' : 'application/x-subrip;charset=utf-8',
      }),
    )
  },
  releaseSource,
  async saveProject(json: string) {
    try {
      return await undisturbed(async () => {
        const { project, files: assets } = await buildProject(json)
        return remember(await writeProject(project, assets))
      })
    } catch (e) {
      throw String(e)
    }
  },
  async openProject(file: File) {
    try {
      reading(file)
      const other = isForeign(file.name) ? await openForeign(file) : undefined
      if (!other && isForeign(file.name)) throw ''
      const { project, assets } = other ?? (await readProject(file))
      // Never let an older exported copy overwrite newer work kept here.
      await flush()
      const revision = await localRevision(project.projectId)
      if (revision !== undefined && revision !== project.revision) project.projectId = crypto.randomUUID()
      return await stageProject(project, assets)
    } catch (e) {
      finishOpen(false)
      throw String(e)
    }
  },
  /** Devices that show and share MP4 best. */
  apple: () => /iPhone|iPad|iPod|Macintosh|Android/.test(navigator.userAgent),
  economical: () => light,
  hides,
  maxEdge,
  canMake,
  lacksEngine,
  showSaved,
  async render(json: string) {
    controller = new AbortController()
    try {
      const plan = JSON.parse(json)
      if (plan.pages) plan.mangaScenes = scenesFor(plan.pages, mangaViews)
      const { format, mbps } = plan.settings, seconds = Math.max(lengthOf(layers.tracks), plan.clips.reduce((n: number, c: { start: number; end: number; speed?: number }) => n + (c.end - c.start) / (c.speed || 1), 0)) / 1000
      const large = (seconds * mbps) / 8 > 200, kind = await native(plan.settings, large)
      if (kind) {
        const film = await Film.choose(kind, plan.title)
        if (!film) throw ''
        try {
          await undisturbed(() => encode(plan, files, controller!.signal, undefined, undefined, undefined, film))
          return `saved:${film.folder}: ${film.name}`
        } catch (e) {
          await film.stop()
          throw e
        }
      }
      // From about 200 MB on, the video is written to the disk while it is made.
      const disk = ['mp4', 'webm'].includes(format) && large ? await draft(format, (seconds * (mbps + 0.2) * 1e6) / 8) : undefined
      try {
        const made = await undisturbed(() => encode(plan, files, controller!.signal, undefined, undefined, disk?.stream))
        return remember(await sound(disk ? await disk.done() : made))
      } catch (e) {
        await disk?.drop()
        throw e
      }
    } catch (e) {
      throw controller.signal.aborted ? '' : String(e)
    } finally {
      controller = undefined
    }
  },
  cancel() {
    controller?.abort()
  },
  clear() {
    forgetPlace()
    void flush()
    stopPeaks()
    resetMonitor()
    install(empty())
    pluginData = {}
    for (const url of files.keys()) URL.revokeObjectURL(url)
    for (const image of thumbnails) URL.revokeObjectURL(image)
    thumbnails.clear()
    for (const view of mangaViews.values()) {
      URL.revokeObjectURL(view.url)
      URL.revokeObjectURL(view.thumb)
    }
    mangaViews.clear()
    unregisterMangaFiles()
    unregisterSources()
    files.clear()
  },
}
