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
import { remember, forget, shareable, share } from './save'
import { browse, pageFiles } from './chapters'
import { agent, local } from './local'
import { studio } from './studio'
import { scenesFor } from './composition'
import { lengthOf, layers, restore, empty, install, type Layers } from './layers'
import { encode } from './export'
import sample from './stillwater.mp4?inline'
let chapterJob: AbortController | undefined

const files = new Map<string, File>()
const thumbnails = new Set<string>()
let controller: AbortController | undefined
let animation = 0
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
  thumbnails.delete(thumb)
  unregisterSource(url)
}

async function probe(file?: File, assetId?: string) {
  const isSample = !file
  if (!file) file = new File([await (await fetch(sample)).blob()], 'Stillwater.mp4', { type: 'video/mp4' })
  const url = URL.createObjectURL(file)
  const id = assetId || crypto.randomUUID()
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
    return JSON.stringify({
      id,
      name: file.name,
      url,
      duration,
      width: v.videoWidth,
      height: v.videoHeight,
      thumb: image,
      sample: isSample,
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

// One native player. Schedule boundary checks only while playback is running.
function preview(
  v: HTMLVideoElement,
  url: string,
  at: number,
  end: number,
  muted: boolean,
  play: boolean,
  eco: boolean,
) {
  cancelAnimationFrame(animation)
  v.pause()
  if (!url) {
    v.removeAttribute('src')
    v.load()
    return
  }
  if (v.src !== url) v.src = url
  v.muted = muted
  v.currentTime = Math.max(0, Math.min(at, end - 1)) / 1000
  if (!play) return
  let last = 0
  function tick(now: number) {
    if (v.paused) return
    if (!v.seeking && v.currentTime * 1000 >= end) {
      v.pause()
      v.dispatchEvent(new Event('ended'))
      return
    }
    if (!eco && now - last > 80) {
      v.dispatchEvent(new Event('timeupdate'))
      last = now
    }
    animation = requestAnimationFrame(tick)
  }
  void v.play().catch((err) => {
    if (err.name !== 'AbortError') v.dispatchEvent(new Event('error'))
  })
  animation = requestAnimationFrame(tick)
}

export const media = {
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
  finishOpen,
  hasLayers: () => layers.library.size > 0,
  probe,
  preview,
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
      const p = JSON.parse(json)
      p.projectMetadata.plugins = pluginData
      const { project, files: assets } = await createProject({ ...p, mangaPages: p.mangaData?.pages })
      return remember(await writeProject(project, assets))
    } catch (e) {
      throw String(e)
    }
  },
  async openProject(file: File) {
    try {
      const { project, assets } = await readProject(file)
      const stage: Staged = {
        layers: await restore(project, assets),
        plugins: project.plugins,
        sources: [],
        pages: new Map(),
        assets,
      }
      pending = stage
      for (const asset of project.assets) {
        const sourceFile = assets.get(asset.id)!
        if ((asset.kind ?? 'video') === 'video')
          stage.sources.push(JSON.parse(await probe(sourceFile, asset.id)))
        else if (asset.kind === 'image') await mangaView(sourceFile, asset.id, stage.pages)
      }
      const manga = project.plugins['manga-recap'] as { pages: { assetId: string }[] } | undefined
      const pages = manga?.pages.map((page) => ({ ...page, ...stage.pages.get(page.assetId) })) ?? []
      return JSON.stringify({ project, sources: stage.sources, pages, manga: manga ?? null })
    } catch (e) {
      finishOpen(false)
      throw String(e)
    }
  },
  apple: () => /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent),
  economical: () =>
    navigator.hardwareConcurrency <= 4 ||
    ((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8) <= 4,
  async render(json: string) {
    controller = new AbortController()
    try {
      const plan = JSON.parse(json)
      if (plan.pages) plan.mangaScenes = scenesFor(plan.pages, mangaViews)
      return remember(await encode(plan, files, controller.signal))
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
