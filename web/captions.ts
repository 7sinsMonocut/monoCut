// Captions from speech: listens to the film, or to one sound of it, and writes captions where the words are said.
import type { Input } from 'mediabunny'
import { extra, type Context } from './actions'
import { mix, rate } from './audio'
import { emit, toast } from './bus'
import { button, check, el, select } from './controls'
import type { Sequence } from './draw'
import { ready } from './extensions'
import { job, sheet, type Job } from './jobs'
import { layerEnd, layers, openInput, type Layer } from './layers'
import { soundsOf } from './listen'
import { connected, local } from './local'
import { sequence } from './monitor'
import type { TextCue } from './project'
import { openSetup } from './setup'
import { wave } from './sfx'
import { LayerTarget, target } from './target'
import { styled } from './titles'

export interface Spoken { text: string; start: number; end: number }
/** One job may be an hour long. Shorter parts show how far it is. */
const PART = 10 * 60000,
  STEP = 3,
  RATE = rate / STEP
// A low pass before every third sample is kept, or hissing sounds would fold into the speech.
const TAPS = 32,
  FILTER = Array.from({ length: TAPS }, (_, i) => {
    const x = i - (TAPS - 1) / 2
    return (Math.sin((Math.PI * x) / STEP) / (Math.PI * x)) * (0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (TAPS - 1)))
  })
/** What is said, in timeline time. `only` is one sound layer, otherwise the clips of the main track or everything that is heard. */
export async function said(what: 'main' | 'all' | Layer, files: Map<string, File>, language: string, j: Job): Promise<Spoken[]> {
  const now = sequence(),
    seq: Sequence = typeof what === 'object' ? { ...now, clips: [] } : now,
    data = Object.assign(Object.create(Object.getPrototypeOf(layers)), layers) as typeof layers
  if (what !== 'all') data.tracks = what === 'main' ? [] : [{ ...what, muted: false }]
  const inputs = new Map<File, Input>(),
    out: Spoken[] = []
  try {
    const sounds = await soundsOf(seq, data, files, (file) => {
      if (!file) throw Error('Source media unavailable. Reopen the project.')
      if (!inputs.has(file)) inputs.set(file, openInput(file))
      return inputs.get(file)!
    })
    if (!sounds.length) throw Error('There is no sound to listen to.')
    const begin = Math.min(...sounds.map((s) => s.start)), end = Math.max(...sounds.map((s) => s.end))
    for (let from = begin; from < end; from += PART) {
      const to = Math.min(end, from + PART), length = Math.ceil(((to - from) / 1000) * rate), whole = new Float32Array(length + TAPS)
      let at = 0
      const share = (done: number) => (from - begin + done * (to - from)) / (end - begin)
      for await (const block of mix(sounds, from, to, j.signal)) {
        const L = block.getChannelData(0), R = block.getChannelData(1)
        for (let i = 0; i < L.length && at < length; i++) whole[at++] = (L[i] + R[i]) / 2
        j.report(share((at / length) * 0.15), 'Reading the sound')
      }
      const small = new Float32Array(Math.floor(length / STEP))
      for (let i = 0; i < small.length; i++) {
        let v = 0
        for (let k = 0; k < TAPS; k++) v += (whole[i * STEP + k - TAPS / 2] ?? 0) * FILTER[k]
        small[i] = v
      }
      const words = JSON.parse(await (await local('transcribe', { language, from: 0, to: Math.max(1, Math.round(to - from)), script: '', speech: true }, j.signal, new Blob([wave([small, small], RATE)]), (d, t) => j.report(share(0.15 + 0.85 * (Number.isNaN(d) ? 0 : d)), t?.trim() || 'Listening'))).text()) as Spoken[]
      for (const w of words) if (w.text.trim()) out.push({ text: w.text.trim(), start: from + w.start, end: Math.min(end, from + w.end) })
    }
    return out
  } finally {
    for (const input of inputs.values()) input.dispose()
  }
}

/** Words become lines: at the end of a sentence, at a pause, or when the line is full. */
export function lines(words: Spoken[], most: number, single = false): Spoken[] {
  const out: Spoken[] = []
  let line: Spoken | undefined
  // Languages without spaces are written without them.
  const join = (a: string, b: string) => (/[\u3040-\u30ff\u3400-\u9fff]$/.test(a) && /^[\u3040-\u30ff\u3400-\u9fff]/.test(b) ? a + b : a + ' ' + b)
  for (const w of words) {
    const more = line && join(line.text, w.text)
    if (line && more && !single && more.length <= most && w.start - line.end < 600 && w.end - line.start < 6000 && !/[.!?。！？]["”’」]?$/.test(line.text)) {
      line.text = more
      line.end = w.end
    } else out.push((line = { ...w }))
  }
  // Long enough to be read, but never over the next line.
  return out.map((l, i) => ({ ...l, end: Math.max(l.start + 40, Math.min(out[i + 1]?.start ?? Infinity, Math.max(l.end + 150, l.start + (single ? 120 : 700)))) }))
}

const LANGUAGES: [string, string][] = [['', 'Found by itself'], ...Object.entries({ en: 'English', ja: 'Japanese', ko: 'Korean', zh: 'Chinese', bn: 'Bengali', hi: 'Hindi', ur: 'Urdu', ar: 'Arabic', id: 'Indonesian', es: 'Spanish', pt: 'Portuguese', fr: 'French', de: 'German', it: 'Italian', ru: 'Russian', uk: 'Ukrainian', tr: 'Turkish', pl: 'Polish', nl: 'Dutch', vi: 'Vietnamese', th: 'Thai' })]
const LENGTHS: [string, string, string][] = [['normal', 'Sentences, up to 42 letters', 'Caption'], ['short', 'Short, for vertical videos', 'Short-video caption'], ['word', 'One word at a time', 'Short-video caption']]
let language = '',
  length = 'normal',
  replace = true
async function dialog(_: Context, files: Map<string, File>) {
  if (!connected || !(await ready('listen')).length) return openSetup()
  const sounds = layers.tracks.filter((t) => !t.gen && !t.panel && !t.look?.s?.sfx && layers.library.get(t.assetId)?.hasAudio && layerEnd(t) - t.start > 300),
    film = sequence().clips.some((c) => c.kind === 'video' && !c.muted),
    now = target()
  if (!film && !sounds.length) throw Error('Import a video or a recording with speech first.')
  let from = now instanceof LayerTarget && sounds.includes(now.layer) ? now.layer.id : film ? 'main' : sounds.sort((a, b) => layerEnd(b) - b.start - layerEnd(a) + a.start)[0].id,
    go = false
  const old = sequence().cues.filter((c) => c.kind === 'subtitle').length
  await sheet('Captions from speech', (body, close) => {
    body.append(
      el('p', 'monoCut listens on this computer and writes captions where the words are said. Listening makes mistakes with names and loud music, so read them once.'),
      select('Listen to', from, [...(film ? [['main', 'The clips on the main track'] as [string, string]] : []), ...sounds.map((t): [string, string] => [t.id, t.name || layers.library.get(t.assetId)!.file.name]), ['all', 'Everything that is heard']], (v) => (from = v)),
      select('Language', language, LANGUAGES, (v) => (language = v)),
      select('Captions', length, LENGTHS.map(([id, name]) => [id, name]), (v) => (length = v)),
      ...(old ? [check(`Replace the ${old} captions that are there`, replace, (v) => (replace = v))] : []),
      button('Write captions', () => ((go = true), close()), true),
    )
  })
  if (!go) return
  const layer = layers.tracks.find((t) => t.id === from),
    words = await job('Listening to the speech…', (j) => said(layer ?? (from === 'all' ? 'all' : 'main'), files, language, j))
  if (!words) return
  if (!words.length) return toast('No words were heard')
  const style = LENGTHS.find(([id]) => id === length)![2],
    // The last caption must not make the film longer.
    whole = sequence().total,
    cues: TextCue[] = []
  for (const l of lines(words, length === 'short' ? 18 : 42, length === 'word')) cues.push(await styled(style, l.text, l.start, Math.min(l.end, Math.max(whole, l.start + 40))))
  emit('cues', { cues, replace: !!old && replace })
  toast(`${cues.length} captions. Read them once under Captions.`)
}
extra['speech-captions'] = (c, files) => dialog(c, files)
