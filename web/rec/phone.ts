// The screen of a phone. Browsers there cannot record it, so the Android app does it with the encoder of the phone,
// also while other apps are in front. Finished recordings move into the list of the recorder.
import { button, check, el, num, row, select } from '../controls'
import { sheet } from '../jobs'
import { fileName } from './model'
import { shelf, type Take } from './shelf'

interface Native {
  can(): string
  start(wish: string): void
  stop(): void
  pause(): void
  mark(): void
  waiting(): string
  taken(file: string): void
}
interface News { t: 'started' | 'paused' | 'going' | 'marked' | 'stopped' | 'failed' | 'note'; ms: number; text: string }
interface Made { file: string; at: number; ms: number; width: number; height: number; size: number; sound: boolean; marks: number[] }
const page = window as unknown as { MonoCutScreen?: Native; monocutScreen?: (n: News) => void }
export const native = page.MonoCutScreen
const STORE = 'monocut-recorder-phone'
const BITS: Record<string, [string, number]> = { small: ['Small file', 5], good: ['Good', 9], high: ['High', 15], best: ['Very high', 28] }
const CHOICE = { short: 1080, fps: 60, quality: 'high', codec: 'h264', mic: true, inner: true, micGain: 0, innerGain: -6, clean: true }

/** Takes over what the app has recorded, also what it finished while the editor was closed. */
export async function collect(): Promise<Take | undefined> {
  let last: Take | undefined
  for (const m of JSON.parse(native?.waiting() ?? '[]') as Made[]) {
    const answer = await fetch('/recordings/' + m.file), blob = await answer.blob()
    if (blob.size !== m.size) throw Error('The recording could not be read from the phone.')
    const take: Take = { id: crypto.randomUUID(), name: fileName('Screen {date} {time}', new Date(m.at)), at: m.at, ext: 'mp4', mime: 'video/mp4', width: m.width, height: m.height, ms: m.ms, size: m.size, marks: m.marks, sounds: m.sound ? ['Mix'] : [], done: true, thumb: '' }
    await shelf.finish(take, blob.slice(0, blob.size, 'video/mp4'))
    native!.taken(m.file)
    last = take
  }
  return last
}
/** Settings of the phone recorder, and its buttons while it runs. */
export function phoneScreen(done: (t: Take) => void, say: (text: string) => void) {
  if (!native) return
  const app = native, can = JSON.parse(app.can()) as { width: number; height: number; fps: number; inner: boolean; busy: boolean }, s = { ...CHOICE }
  try {
    const old = JSON.parse(localStorage.getItem(STORE) ?? '{}')
    for (const k of Object.keys(CHOICE) as (keyof typeof CHOICE)[]) if (typeof old[k] === typeof CHOICE[k]) Object.assign(s, { [k]: old[k] })
  } catch {
    // The usual choice then.
  }
  return sheet('Record the screen of this phone', (body, close) => {
    const edge = Math.min(can.width, can.height)
    const ready = () => {
      const sizes = [2160, 1440, 1080, 720, 480].filter((n) => n < edge), kept = { ...s }
      body.replaceChildren(
        select('Size', String(s.short >= edge ? 0 : s.short), [['0', `Whole screen (${can.width} × ${can.height})`], ...sizes.map((n): [string, string] => [String(n), n + 'p'])], (v) => (s.short = Number(v))),
        select('Pictures a second', String(s.fps), [30, 60, ...(can.fps > 80 ? [90, 120].filter((n) => n <= can.fps + 1) : [])].map((n): [string, string] => [String(n), n + ' fps']), (v) => (s.fps = Number(v))),
        select('Quality', s.quality, Object.entries(BITS).map(([k, [n]]): [string, string] => [k, n]), (v) => (s.quality = v)),
        select('Format', s.codec, [['h264', 'H.264, plays everywhere'], ['hevc', 'HEVC, smaller files']], (v) => (s.codec = v)),
        check('Microphone', s.mic, (v) => (s.mic = v)),
        ...(can.inner ? [check('Sound of games and videos', s.inner, (v) => (s.inner = v))] : []),
        num('Volume of the microphone in dB', kept.micGain, -40, 20, (v) => (s.micGain = v)),
        ...(can.inner ? [num('Volume of the phone in dB', kept.innerGain, -40, 20, (v) => (s.innerGain = v))] : []),
        el('small', 'It goes on while you use other apps. Stop, pause and set markers in the notification. Some apps do not let their sound or picture be recorded.'),
        row(button('Start recording', () => {
          localStorage.setItem(STORE, JSON.stringify(s))
          // Megabits for Full HD with 60 pictures a second. The app fits it to the real size.
          app.start(JSON.stringify({ ...s, bits: BITS[s.quality][1] / 2.0736 / (s.codec === 'hevc' ? 1.4 : 1) }))
        }, true)),
      )
    }
    const live = (paused: boolean) =>
      body.replaceChildren(
        el('p', paused ? 'The recording waits.' : 'The screen is being recorded. Use any app you like.'),
        row(button('Stop', () => app.stop(), true), button(paused ? 'Go on' : 'Pause', () => app.pause()), button('Marker', () => app.mark())),
      )
    page.monocutScreen = (n) => {
      if (n.t === 'started' || n.t === 'going') live(false)
      else if (n.t === 'paused') live(true)
      else if (n.t === 'note') say(n.text)
      else if (n.t === 'failed') (say(n.text), ready())
      else if (n.t === 'stopped') {
        body.replaceChildren(el('p', 'Bringing the recording over…'))
        void collect().then((t) => (close(), t && done(t)), (e) => (say((e as Error).message), ready()))
      }
    }
    if (can.busy) live(false)
    else ready()
  })
}
