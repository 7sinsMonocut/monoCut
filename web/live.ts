// Steer a character while the timeline runs. What drives it is a `Source`: the mouse, a webcam or
// anything else that names the same settings. The result is ordinary keyframes.
import { extra } from './actions'
import { emit, toast } from './bus'
import { character, setMood as moodNow } from './characters'
import { button, check, el, select } from './controls'
import { sheet } from './jobs'
import { addFile, layerEnd, layers } from './layers'
import { lay, sing } from './lips'
import { clampProp, value, type Look } from './look'
import { isPlaying, monitorTime } from './monitor'
import { GESTURES, gestureKeys, MOODS } from './puppet'
import { LayerTarget } from './target'
import { thin } from './react'
import { sourceAt } from './warp'
import { webcam } from './webcam'

export interface Source {
  name: string
  hint: string
  /** Something to see while it runs. */
  view?: HTMLElement
  /** It blinks and looks for the avatar, so the avatar must not do that by itself. */
  eyes?: boolean
  /** `false` when the user changed their mind. */
  start(): Promise<void | false>
  /** Take how it is now as straight ahead. */
  center?(): void
  /** The settings right now, or nothing while there is no face. */
  read(): Record<string, number> | undefined
  stop(): void
}
export const SOURCES: Record<string, () => Source> = { mouse, webcam }

/** The mouse is where the character looks. */
function mouse(): Source {
  let x = 0, y = 0, tilt = 0, open = 0
  const now = { headYaw: 0, headPitch: 0, headRoll: 0, lookX: 0, lookY: 0, bodyTurn: 0, bodyTilt: 0, mouthOpen: 0 },
    move = (e: PointerEvent) => {
      const box = document.querySelector('#stage')!.getBoundingClientRect(),
        far = (v: number) => Math.max(-1, Math.min(1, v))
      x = far((e.clientX - box.left - box.width / 2) / (box.width * 0.55))
      y = far((e.clientY - box.top - box.height / 2) / (box.height * 0.6))
    },
    wheel = (e: WheelEvent) => {
      if (!(e.target as Element).closest?.('#stage')) return
      e.preventDefault()
      tilt = Math.max(-1, Math.min(1, tilt + Math.sign(e.deltaY) * 0.2))
    },
    press = (e: PointerEvent) => {
      if (e.button || !(e.target as Element).closest?.('#stage')) return
      e.preventDefault()
      e.stopPropagation()
      open = 1
    },
    leave = () => void (open = 0)
  return {
    name: 'Mouse',
    hint: 'Move the mouse: head and eyes. Wheel: tilt the head. Hold the button on the picture: open the mouth.',
    async start() {
      addEventListener('pointermove', move, true)
      addEventListener('wheel', wheel, { passive: false, capture: true })
      addEventListener('pointerdown', press, true)
      addEventListener('pointerup', leave, true)
    },
    read() {
      // Eyes arrive first, then the head, then the body: that is what looks alive.
      const go = (n: keyof typeof now, to: number, k: number) => (now[n] += (to - now[n]) * k)
      go('lookX', x * 90, 0.4)
      go('lookY', -y * 80, 0.4)
      go('headYaw', x * 34, 0.14)
      go('headPitch', -y * 24, 0.14)
      go('headRoll', tilt * 24 + x * 5, 0.12)
      go('bodyTurn', x * 12, 0.06)
      go('bodyTilt', x * 4, 0.05)
      go('mouthOpen', open * 80, 0.5)
      return { ...now }
    },
    stop() {
      removeEventListener('pointermove', move, true)
      removeEventListener('wheel', wheel, true)
      removeEventListener('pointerdown', press, true)
      removeEventListener('pointerup', leave, true)
    },
  }
}
/** Which key does what. Digits are moods, letters are gestures. */
const LETTERS = 'QWERTYUIOPASDF'
export const keyOf = (id: string) => LETTERS[Object.keys(GESTURES).indexOf(id)]

const kept = { source: 'mouse', voice: false }
let running: (() => void) | undefined
async function perform() {
  const t = character()
  if (!t) return toast('Select an avatar first, or add one in the Avatar tab')
  if (t.locked) return emit('error', 'This item is locked. Unlock it to edit.')
  const start = Math.round(monitorTime())
  if (start < t.layer.start || start >= layerEnd(t.layer) - 200) throw Error('Put the playhead where the avatar is visible.')
  const id = t.id,
    source = SOURCES[kept.source]()
  let mic: MediaStream | undefined, recorder: MediaRecorder | undefined, ears: AudioContext | undefined, level = () => 0
  const parts: Blob[] = []
  if (kept.voice) {
    try {
      mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
    } catch {
      throw Error('Allow the microphone to record your voice, or switch the voice off.')
    }
    ears = new AudioContext()
    const meter = ears.createAnalyser(),
      wave = new Float32Array((meter.fftSize = 1024))
    ears.createMediaStreamSource(mic).connect(meter)
    level = () => {
      meter.getFloatTimeDomainData(wave)
      return Math.min(100, Math.max(0, (20 * Math.log10(Math.sqrt(wave.reduce((n, v) => n + v * v, 0) / wave.length) + 1e-6) + 48) * 3.2))
    }
    recorder = new MediaRecorder(mic)
    recorder.ondataavailable = (e) => parts.push(e.data)
  }
  const quit = () => {
    source.stop()
    for (const s of mic?.getTracks() ?? []) s.stop()
    void ears?.close()
  }
  try {
    if ((await source.start()) === false) return quit()
  } catch (e) {
    quit()
    throw e
  }
  const before = structuredClone(t.layer.look ?? {}) as Look,
    seen: Record<string, [number, number][]> = {},
    acts: { gesture?: string; mood?: string; at: number }[] = [],
    // What a gesture moves belongs to it until it ends.
    taken: Record<string, number> = {}
  let last = -1, frame = 0, still = 0, done = false
  const layer = () => layers.tracks.find((x) => x.id === id)
  const act = (a: { gesture?: string; mood?: string }) => {
    const now = monitorTime(), l = layer()
    if (!l) return
    acts.push({ ...a, at: now })
    const look = (l.look ??= {})
    if (a.gesture) {
      for (const [n, k] of Object.entries(GESTURES[a.gesture].keys)) taken[n] = now + k[k.length - 1][0]
      gestureKeys(look, a.gesture, (n) => value(look, n, sourceAt(l, now - l.start)), (ms) => sourceAt(l, now - l.start + ms), 1, clampProp)
    } else {
      // A chosen mood wins over the one on your face.
      for (const [n] of MOODS) taken[n] = Infinity
      moodNow(look, a.mood!, sourceAt(l, now - l.start), sourceAt(l, now - l.start + 200))
    }
  }
  const keys = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    const key = e.key.toUpperCase(),
      gesture = Object.keys(GESTURES)[LETTERS.indexOf(key)],
      mood = MOODS[Number(e.key) - 1]
    e.preventDefault()
    e.stopImmediatePropagation()
    if (e.repeat) return
    if (key === 'ESCAPE' || key === ' ') finish()
    else if (key.length === 1 && LETTERS.includes(key) && gesture) act({ gesture })
    else if (key === 'C') source.center?.()
    else if (mood) act({ mood: mood[0] })
  }
  const bar = el('div', '', 'recording live'),
    chips = el('div', '', 'live-keys')
  for (const [i, [mood, name]] of MOODS.entries()) chips.append(chip(String(i + 1), name, () => act({ mood })))
  for (const [gesture, g] of Object.entries(GESTURES)) chips.append(chip(keyOf(gesture), g.name, () => act({ gesture })))
  function chip(key: string, name: string, click: () => void) {
    const b = el('button')
    b.append(el('kbd', key), name)
    b.onclick = click
    return b
  }
  const top = el('div', '', 'line')
  if (source.view) ((source.view.className = 'mirror'), top.append(source.view))
  top.append(el('i'), el('span', source.hint), button('Stop', () => finish(), true))
  bar.append(top, chips)
  document.body.append(bar)
  addEventListener('keydown', keys, true)
  if (source.eyes) ((t.layer.look ??= {}).s ??= {}).lively = ''
  recorder?.start()
  emit('cmd', 'shuttle-on')
  const began = performance.now()
  const step = () => {
    if (done) return
    const now = monitorTime(), l = layer()
    if (!l || now >= layerEnd(l) - 20) return finish()
    // The end of the timeline or the space bar also ends the take.
    if (!isPlaying() && performance.now() - began > 1500 && ++still > 20) return finish()
    if (isPlaying()) still = 0
    const values = source.read()
    if (values && now > last) {
      if (kept.voice) values.mouthOpen = level()
      const look = (l.look ??= {}), at = Math.round(sourceAt(l, now - l.start))
      for (const [n, v] of Object.entries(values)) {
        if (taken[n] > now) continue
        const list = (seen[n] ??= []), fixed = clampProp(n, Math.round(v * 10) / 10)
        if (list.length && list[list.length - 1][0] >= at) continue
        list.push([at, fixed])
        // Only what is ahead has to give way, so the preview shows the take at once.
        const k = (look.k ??= {})
        const old = (k[n] ??= [])
        while (old.length && old[old.length - 1].t >= at) old.pop()
        old.push({ t: at, v: fixed, e: 'linear' })
      }
      last = now
    }
    frame = requestAnimationFrame(step)
  }
  frame = requestAnimationFrame(step)
  async function finish() {
    if (done) return
    done = true
    running = undefined
    cancelAnimationFrame(frame)
    removeEventListener('keydown', keys, true)
    bar.remove()
    const l = layer()
    // Back to how it was first: stopping is a command, and commands are written into the history.
    if (l) l.look = before
    emit('cmd', 'shuttle-stop')
    const
      sound = recorder && new Promise<Blob>((r) => {
        recorder!.onstop = () => r(new Blob(parts, { type: recorder!.mimeType }))
        recorder!.stop()
      }),
      blob = await sound
    quit()
    if (!l) return
    const all = Object.values(seen).flatMap((s) => (s.length ? [s[0][0], s[s.length - 1][0]] : []))
    if (!all.length) return emit('edit')
    const target = new LayerTarget(l), a = Math.min(...all), b = Math.max(...all)
    target.change((look) => {
      const k = (look.k ??= {})
      if (source.eyes) delete look.s?.lively
      for (const [n, points] of Object.entries(seen)) {
        // One number stands for a whole setting that never moved.
        const flat = points.every((p) => Math.abs(p[1] - points[0][1]) < 0.5)
        if (flat && !k[n]?.length && Math.abs(points[0][1] - value(look, n, a)) < 0.5) continue
        k[n] = lay(k[n], thin(points, n.startsWith('mouth') ? 5 : /^(head|body)/.test(n) ? 0.7 : 3), a, b)
      }
      for (const x of acts) {
        const at = (ms: number) => sourceAt(l, x.at - l.start + ms)
        if (x.gesture) gestureKeys(look, x.gesture, (n) => value(look, n, at(0)), at, 1, clampProp)
        else moodNow(look, x.mood!, at(0), at(200))
      }
    })
    if (blob?.size) {
      const type = blob.type, ext = type.includes('mp4') ? 'm4a' : 'webm',
        voice = await addFile(layers, new File([blob], `Voice of the avatar.${ext}`, { type }), 'audio', start)
      emit('edit')
      if (voice) await sing(() => id, [{ file: layers.library.get(voice.assetId)!.file, start: voice.start, from: voice.from, to: voice.to }], { hold: 0, strength: 1 }).catch(() => toast('No voice was heard, so the mouth keeps the movement of the take'))
    }
    emit('select', { kind: 'layer', id })
    toast('Your take is on the avatar. Undo takes it back.')
  }
  running = () => void finish()
}

extra.perform = async () => {
  if (running) return running()
  if (!character()) return toast('Select an avatar first, or add one in the Avatar tab')
  await sheet('Control the avatar live', (body, close) => {
    body.append(
      el('p', 'The timeline plays and the avatar follows you. Everything becomes keyframes, so you can do it again in parts: head first, gestures in a second take.'),
      select('Control with', kept.source, Object.keys(SOURCES).map((id): [string, string] => [id, SOURCES[id]().name]), (v) => (kept.source = v)),
      check('Record my voice as well', kept.voice, (v) => (kept.voice = v)),
      el('small', 'With your voice the mouth is matched to it exactly after the take. Use headphones when the timeline has sound.'),
      button('Start', () => {
        close()
        perform().catch((e) => emit('error', String(e?.message ?? e)))
      }, true),
    )
  })
}
