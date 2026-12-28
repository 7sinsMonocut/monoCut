// The webcam as something that drives an avatar. Pictures stay in this page and are never kept.
import { button, el, select } from './controls'
import { sheet } from './jobs'
import type { Source } from './live'
import { follower, headOf, mimic, type Rest } from './mimic'
import { pack } from './packs'

interface Seen {
  faceBlendshapes: { categories: { categoryName: string; score: number }[] }[]
  facialTransformationMatrixes: { data: number[] }[]
}
interface Tracker {
  detectForVideo(video: HTMLVideoElement, ms: number): Seen
}
let loading: Promise<Tracker | undefined> | undefined
async function load(): Promise<Tracker | undefined> {
  const files = await pack('face')
  if (!files) return
  const link = (part: string, type: string) => URL.createObjectURL(new Blob([files[part]], { type })),
    code = link('code', 'text/javascript'),
    paths = { wasmLoaderPath: link('loader', 'text/javascript'), wasmBinaryPath: link('binary', 'application/wasm') }
  const { FaceLandmarker } = await import(/* @vite-ignore */ code),
    make = (delegate: string): Promise<Tracker> =>
      FaceLandmarker.createFromOptions(paths, { baseOptions: { modelAssetBuffer: new Uint8Array(files.model.slice(0)), delegate }, runningMode: 'VIDEO', numFaces: 1, outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true })
  try {
    return await make('GPU')
  } catch {
    return make('CPU')
  }
}
const kept = { camera: '' }
export function webcam(): Source {
  const video = el('video')
  video.muted = video.playsInline = true
  let stream: MediaStream | undefined, tracker: Tracker | undefined, rest: Rest | undefined, last: Seen | undefined, shown = -1, before = 0
  const smooth = follower()
  const look = () => {
    if (!tracker || video.readyState < 2 || video.currentTime === shown) return
    shown = video.currentTime
    last = tracker.detectForVideo(video, performance.now())
  }
  const head = () => {
    const m = last?.facialTransformationMatrixes[0]?.data
    return m && headOf(m)
  }
  const face = () => Object.fromEntries((last?.faceBlendshapes[0]?.categories ?? []).map((c) => [c.categoryName, c.score]))
  const straight = () => {
    const h = head()
    if (h) rest = { ...h, face: face() }
    return !!h
  }
  const use = async (id: string) => {
    for (const t of stream?.getTracks() ?? []) t.stop()
    stream = await navigator.mediaDevices.getUserMedia({ video: { ...(id ? { deviceId: { exact: id } } : { facingMode: 'user' }), width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } } }).catch((e) => {
      throw Error(e?.name === 'NotFoundError' ? 'No webcam was found.' : 'Allow the webcam to control the avatar with your face.')
    })
    video.srcObject = stream
    await video.play()
    kept.camera = stream.getVideoTracks()[0]?.getSettings().deviceId ?? id
  }
  return {
    name: 'Webcam: head, eyes and mouth',
    hint: 'Your face leads. C: this is straight ahead.',
    view: video,
    eyes: true,
    async start() {
      tracker = await (loading ??= load().catch((e) => {
        loading = undefined
        throw e
      }))
      if (!tracker) {
        loading = undefined
        return false
      }
      await use(kept.camera)
      const cameras = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput')
      let go = false, frame = 0
      await sheet('Look straight at the camera', (body, close) => {
        const note = el('p', 'Looking for your face…'),
          begin = button('Start', () => {
            if (straight()) ((go = true), close())
          }, true)
        video.className = 'mirror'
        begin.disabled = true
        body.append(video, note, ...(cameras.length > 1 ? [select('Camera', kept.camera, cameras.map((c, i): [string, string] => [c.deviceId, c.label || 'Camera ' + (i + 1)]), (v) => void use(v).catch((e) => (note.textContent = e.message)))] : []), begin)
        const tick = () => {
          look()
          const found = !!head()
          if (begin.disabled === found) {
            begin.disabled = !found
            note.textContent = found ? 'Found you. Sit as you like to sit, look straight ahead and press Start.' : 'No face is seen. More light from the front helps.'
          }
          if (video.isConnected) frame = requestAnimationFrame(tick)
        }
        frame = requestAnimationFrame(tick)
      })
      cancelAnimationFrame(frame)
      return go
    },
    center() {
      straight()
    },
    read() {
      look()
      const h = head(), now = performance.now(), gone = Math.min(0.2, (now - before) / 1000)
      before = now
      if (!h || !rest) return
      return smooth(mimic(h, rest, face()), gone)
    },
    stop() {
      for (const t of stream?.getTracks() ?? []) t.stop()
      video.srcObject = null
    },
  }
}
