// What is heard at a point of the timeline. Export, stills and sound pictures all ask here.
import type { Input } from 'mediabunny'
import { mix, type Sound } from './audio'
import type { Sequence } from './draw'
import { isAudible, layerEnd, layerTrackId, openInput, primaryAudible, type Layers } from './layers'
import { text } from './look'
import { WINDOW } from './visualize'

type Open = (file: File | undefined) => Input
/** Every audible source, optionally only those that touch a time range. */
export async function soundsOf(seq: Sequence, data: Layers, files: Map<string, File>, open: Open, from = 0, to = Infinity) {
  const sounds: Sound[] = []
  for (const c of seq.clips) {
    if (c.kind === 'image' || !primaryAudible(data, c.muted) || c.at >= to || c.at + c.dur <= from) continue
    const audio = await open(files.get(c.url)).getPrimaryAudioTrack()
    if (audio) sounds.push({ audio, start: c.at, end: c.at + c.dur, from: c.from, to: c.to, speed: c.speed, keepPitch: text(c.look, 'pitch') !== 'shift', gain: 1, fade: 0, look: c.look, channel: 'V1' })
  }
  for (const t of data.tracks) {
    const item = data.library.get(t.assetId)
    if (t.gen || t.panel || !item || item.image || item.kind === 'font' || item.kind === 'model' || !isAudible(data, t) || t.start >= to || layerEnd(t) <= from) continue
    const audio = await open(item.file).getPrimaryAudioTrack()
    if (audio) sounds.push({ audio, start: t.start, end: layerEnd(t), from: t.from, to: t.to, speed: t.speed ?? 1, keepPitch: text(t.look, 'pitch') !== 'shift', gain: t.gain, fade: t.fade, look: t.look, channel: layerTrackId(data, t) })
  }
  for (const s of sounds)
    if (!(await s.audio.canDecode())) throw Error('Cannot decode audio. Mute that track or convert it to WAV.')
  return sounds
}
/** The WINDOW samples of the finished mix that end at `ms`. */
export async function heardAt(seq: Sequence, data: Layers, files: Map<string, File>, ms: number, signal: AbortSignal) {
  const inputs = new Map<File, Input>(),
    out = new Float32Array(WINDOW)
  try {
    const from = Math.max(0, ms - WINDOW / 48)
    const sounds = await soundsOf(seq, data, files, (file) => {
      if (!file) throw Error('Source media unavailable. Reopen the project.')
      if (!inputs.has(file)) inputs.set(file, openInput(file))
      return inputs.get(file)!
    }, from, ms)
    if (sounds.length && ms > from)
      for await (const block of mix(sounds, from, ms, signal, data.mixer)) {
        const d = block.getChannelData(0)
        out.set(d.subarray(0, WINDOW), Math.max(0, WINDOW - d.length))
        break
      }
    return out
  } finally {
    for (const input of inputs.values()) input.dispose()
  }
}
