// The Clean up panel: noise, clicks, hum and echo out of a recording, and a steady volume.
import { eachBlock } from './analyze'
import { extra, type Context } from './actions'
import { emit, toast } from './bus'
import { Cleaner, humOf, noiseOf } from './clean'
import { sequence } from './monitor'
import { el } from './controls'
import { group, line, pickOne, press, prop, section, sync } from './inspector'
import { job } from './jobs'
import { isVideoLane, layers } from './layers'
import { ClipTarget, LayerTarget, target } from './target'

/** The file behind the selection, and the part of it that is used. */
function source(c: Context, files: Map<string, File>) {
  const t = target()
  if (t instanceof LayerTarget) {
    const file = layers.library.get(t.layer.assetId)?.file
    if (file) return { file, from: t.layer.from, to: t.layer.to }
  } else if (t instanceof ClipTarget && c.clip && c.url && files.get(c.url)) return { file: files.get(c.url)!, from: c.clip.start, to: c.clip.end }
  throw Error('Select a clip or a recording first.')
}
const REST = { noise: 0, room: 0, clicks: 0.5, print: '' }
interface Heard {
  notes: Float32Array[]
  hum: 0 | 50 | 60
  /** Clicks a minute. */
  ticks: number
}
/** Listen to a stretch of a file the way Cleaner will. */
async function hear(file: File, from: number, to: number): Promise<Heard | undefined> {
  return job('Listening to the recording…', async (j) => {
    const c = new Cleaner(48000),
      notes: Float32Array[] = (c.notes = [])
    let quiet = Infinity,
      still: Float32Array[] = [],
      last: { mono: Float32Array; power: number }[] = [],
      length = 0
    await eachBlock(file, from, to, j.signal, (L, R, ms) => {
      const mono = L.map((x, i) => (x + R[i]) / 2),
        power = mono.reduce((s, x) => s + x * x, 0) / mono.length
      if (power > 1e-9) length += mono.length / 48000
      // Hum is easiest to hear in the quietest third of a second.
      last = mono.length === 4800 ? [...last.slice(-2), { mono, power }] : []
      const sum = last.reduce((s, x) => s + x.power, 0)
      if (last.length === 3 && last.every((x) => x.power > 1e-9) && sum < quiet) (quiet = sum), (still = last.map((x) => x.mono))
      c.process(L, R, 0, L.length, REST)
      j.report((ms - from) / (to - from))
    }, 4800)
    return { notes, hum: still.length ? humOf(Float32Array.from(still.flatMap((x) => [...x]))) : 0, ticks: length ? (c.ticks * 60) / Math.max(10, length) : 0 }
  })
}
/** A short item rarely has a pause of its own, so its surroundings in the file count too. */
const around = (s: { from: number; to: number }): [number, number] => [Math.max(0, s.from - 60000), Math.min(s.to + 60000, Math.max(0, s.from - 60000) + 300000)]
const keep = (print: string, v: Record<string, number>, tag = '') =>
  target().change((look) => {
    ;(look.s ??= {}).noise = print
    if (!print) delete look.s.noise
    for (const n in v) {
      delete look.k?.[n]
      ;(look.v ??= {})[n] = v[n]
    }
  }, tag)

extra['learn-noise'] = async (c, files) => {
  const s = source(c, files),
    heard = await hear(s.file, ...around(s))
  if (!heard) return
  const print = noiseOf(heard.notes)
  if (!print) throw Error('There is no quiet moment in this recording. Put the playhead where only the noise is heard and press “Noise is here”.')
  keep(print, { denoise: target().get('denoise') || 50 })
  toast('The noise of the quiet moments is known now')
}
extra['noise-here'] = async (c, files) => {
  const s = source(c, files),
    at = target().time,
    heard = await hear(s.file, Math.max(0, at - 50), at + 700)
  if (!heard) return
  const print = noiseOf(heard.notes, true)
  if (!print) throw Error('It is completely silent here. Put the playhead where the noise can be heard.')
  keep(print, { denoise: target().get('denoise') || 50 })
  toast('Everything that sounds like this place is taken away')
}
extra['clean-sound'] = async (c, files) => {
  const s = source(c, files),
    heard = await hear(s.file, ...around(s))
  if (!heard) return
  const print = noiseOf(heard.notes) ?? ''
  const v = { denoise: 45, steady: 60, declick: heard.ticks > 4 ? 50 : 0, hum: heard.hum, lowCut: 75, deess: 25 }
  keep(print, v)
  toast(['Noise removed, volume steady', heard.hum && `${heard.hum} Hz hum taken out`, v.declick && 'clicks mended'].filter(Boolean).join(', '))
}
/** The settings of this item on everything that lies on the same track. */
function spread() {
  const t = target(),
    names = group('clean'),
    from = structuredClone(t.look ?? {})
  const give = (look = {} as NonNullable<typeof t.look>) => {
    const out = structuredClone(look)
    for (const n of names) {
      delete out.v?.[n]
      delete out.k?.[n]
      if (from.v?.[n] !== undefined) (out.v ??= {})[n] = from.v[n]
    }
    delete out.s?.noise
    if (from.s?.noise) (out.s ??= {}).noise = from.s.noise
    return out
  }
  let many = 0
  if (t instanceof LayerTarget) {
    const video = isVideoLane(layers, t.layer)
    for (const x of layers.tracks)
      if (x.id !== t.id && !x.locked && (x.lane ?? 0) === (t.layer.lane ?? 0) && isVideoLane(layers, x) === video && layers.library.get(x.assetId)) (x.look = give(x.look ?? undefined)), many++
    if (many) emit('edit')
  } else if (t instanceof ClipTarget)
    for (const x of sequence().clips) if (x.id !== t.id) emit('clip', { id: x.id, look: give(x.look ?? undefined), tag: 'clean-all' }), many++
  toast(many ? `Also on ${many} other ${many === 1 ? 'item' : 'items'} of this track` : 'Nothing else lies on this track')
}
export function cleanup() {
  const t = target(),
    own = t instanceof ClipTarget || t instanceof LayerTarget,
    state = el('p')
  sync(() => {
    const on = target().get('denoise') > 0 || target().keyed('denoise')
    state.hidden = !on
    state.textContent = target().text('noise') ? 'Works with the noise of this recording.' : own ? 'The noise is guessed. It gets cleaner with “Learn the noise”.' : 'The noise is guessed while it plays.'
  })
  section(
    'Clean up', [...group('clean'), 'noise'],
    own && line(press('Clean up a voice', () => emit('cmd', 'clean-sound'), 'Listens to the recording, then takes away its noise and hum and keeps the voice at one level')),
    prop('denoise'),
    state,
    own && line(press('Learn the noise', () => emit('cmd', 'learn-noise'), 'Finds the quietest moments of the recording by itself'), press('Noise is here', () => emit('cmd', 'noise-here'), 'Takes the half second at the playhead as the noise')),
    prop('steady'), prop('declick'), prop('dereverb'),
    pickOne('Hum removal', [['0', 'Off'], ['50', '50 Hz: Europe, Asia, Africa'], ['60', '60 Hz: America']], () => String(target().get('hum')), (v) => target().set('hum', Number(v))),
    own && line(press('Same for the whole track', spread, 'Gives these settings to everything else on this track')),
  )
}
