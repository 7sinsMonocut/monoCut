import { createProject, writeProject, readProject, registerSource, unregisterSource, unregisterSources } from './project'
import { remember, forget, shareable, share } from './save'
import { encode } from './export'
import sample from './stillwater.mp4?inline'

const files = new Map<string, File>()
const thumbnails = new Set<string>()
let controller: AbortController | undefined
let animation = 0

function releaseSource(url:string,thumb:string) {
  URL.revokeObjectURL(url)
  URL.revokeObjectURL(thumb)
  files.delete(url)
  thumbnails.delete(thumb)
  unregisterSource(url)
}

async function probe(file?: File, assetId?:string) {
  const isSample = !file
  if (!file) file = new File([await (await fetch(sample)).blob()], 'Stillwater.mp4', {type:'video/mp4'})
  const url = URL.createObjectURL(file)
  const id = assetId || crypto.randomUUID()
  const v = document.createElement('video')
  v.muted = true
  v.playsInline = true
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Timed out opening ' + file.name)), 20000)
      v.onloadeddata = () => { clearTimeout(timer); resolve() }
      v.onerror = () => { clearTimeout(timer); reject(Error('Unsupported or damaged video: ' + file.name)) }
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
    const jpeg = await new Promise<Blob | null>(resolve => thumb.toBlob(resolve,'image/jpeg',0.8))
    if (!jpeg) throw Error('Cannot make a thumbnail for ' + file.name)
    const image = URL.createObjectURL(jpeg)
    thumbnails.add(image)
    files.set(url, file)
    registerSource(url,file)
    return JSON.stringify({ id, name: file.name, url, duration, width: v.videoWidth,
      height: v.videoHeight, thumb: image, sample: isSample })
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
function preview(v: HTMLVideoElement, url: string, at: number, end: number, muted: boolean, play: boolean, eco: boolean) {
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
  void v.play().catch(err => {
    if (err.name !== 'AbortError') v.dispatchEvent(new Event('error'))
  })
  animation = requestAnimationFrame(tick)
}

export const media = {
  probe, preview, forget, shareable, share,
  subtitleExport(text:string,format:string) {
    return URL.createObjectURL(new Blob([text], {type:format==='vtt'?'text/vtt;charset=utf-8':'application/x-subrip;charset=utf-8'}))
  },
  releaseSource,
  async saveProject(json:string) {
    try {
      const p=JSON.parse(json)
      const {project,files:assets}=await createProject(p)
      return remember(await writeProject(project,assets))
    } catch(e) { throw String(e) }
  },
  async openProject(file:File) {
    try {
    const {project,assets}=await readProject(file)
    const sources=[]
    try {
      for(const asset of project.assets) {
        const meta=JSON.parse(await probe(assets.get(asset.id),asset.id))
        sources.push(meta)
      }
    } catch(e) {
      for(const source of sources) releaseSource(source.url,source.thumb)
      throw e
    }
    return JSON.stringify({project,sources})
    } catch(e) { throw String(e) }
  },
  apple: () => /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent),
  economical: () => navigator.hardwareConcurrency <= 4 ||
    ((navigator as Navigator & {deviceMemory?:number}).deviceMemory ?? 8) <= 4,
  async render(json: string) {
    controller = new AbortController()
    try { return remember(await encode(JSON.parse(json), files, controller.signal)) }
    catch (e) { throw controller.signal.aborted ? '' : String(e) }
    finally { controller = undefined }
  },
  cancel() { controller?.abort() },
  clear() {
    for (const url of files.keys()) URL.revokeObjectURL(url)
    for (const image of thumbnails) URL.revokeObjectURL(image)
    thumbnails.clear()
    unregisterSources()
    files.clear()
  },
}
