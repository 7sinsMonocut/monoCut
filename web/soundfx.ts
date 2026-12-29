// The sound effects in the Audio tab, and the settings of one that was added.
import { addLayer } from './actions'
import { emit, toast } from './bus'
import { el } from './controls'
import { whenSeen } from './gallery'
import { line, pickOne, press, section, sync } from './inspector'
import { layers, type Layer } from './layers'
import type { Look } from './look'
import { monitorTime } from './monitor'
import { grid, heading } from './shelf'
import { recipeOf, SFX, SFX_KEYS, sfxId, sfxItem, sfxProps, sfxSound } from './sfx'
import { LayerTarget, target } from './target'

let playing: { sound: HTMLAudioElement; done: () => void } | undefined
export function quiet() {
  if (!playing) return
  playing.sound.pause()
  URL.revokeObjectURL(playing.sound.src)
  playing.done()
  playing = undefined
}
/** Play a file, or stop when `button` is the one that plays. */
export function hear(file: () => File, button: HTMLElement) {
  const was = button.getAttribute('aria-pressed') === 'true'
  quiet()
  if (was) return
  const sound = new Audio(URL.createObjectURL(file()))
  playing = { sound, done: () => button.setAttribute('aria-pressed', 'false') }
  button.setAttribute('aria-pressed', 'true')
  sound.onended = quiet
  void sound.play().catch(() => quiet())
}
/** Put the file of a sound into the project, if it is not there yet. */
function file(look: Look) {
  const id = sfxId(recipeOf(look)!)
  if (!layers.library.has(id)) layers.library.set(id, sfxItem(look)!)
  return { id, item: layers.library.get(id)! }
}
export function addSound(id: string) {
  const look: Look = { s: { sfx: id } },
    { id: assetId, item } = file(look)
  addLayer({ assetId, gain: 1, width: 50, name: SFX[id].name, look }, Math.round(monitorTime()), item.duration)
}
/** Another setting is another file: put it in the place of the old one. */
function change(fn: (look: Look) => void, tag: string) {
  const t = target()
  if (!(t instanceof LayerTarget)) return
  if (t.locked) return emit('error', 'This item is locked. Unlock it to edit.')
  const look = structuredClone(t.layer.look ?? {}) as Look,
    old = layers.library.get(t.layer.assetId),
    before = t.layer.assetId
  fn(look)
  const { id, item } = file(look),
    { from, to } = t.layer,
    // A sound that was cut by hand keeps its cut.
    cut = from > 0 || (old && to < old.duration - 5)
  t.patch({ look, assetId: id, ...(cut ? { from: Math.min(from, item.duration - 50), to: Math.min(to, item.duration) } : { from: 0, to: item.duration }) } as Partial<Layer>, tag)
  // Undo makes the old file again when it needs it.
  if (id !== before && !layers.tracks.some((x) => x.assetId === before)) layers.library.delete(before)
}
const LIST = sfxProps()
function row(name: string, low: number, high: number) {
  const p = LIST[name],
    l = el('div', '', 'prop'),
    slide = el('input'),
    show = el('output'),
    now = () => {
      const r = recipeOf(target().look)
      return r ? ({ sfxMs: r.ms, sfxPitch: r.pitch, sfxPower: r.power, sfxTone: r.tone, sfxRoom: r.room, sfxSeed: r.seed } as Record<string, number>)[name] : p.def
    },
    say = (v: number) => (show.value = name === 'sfxMs' ? (v / 1000).toFixed(2) + ' s' : v + (p.unit ?? ''))
  // Lengths go from a click to a minute, so the slider is finer for short ones.
  const log = name === 'sfxMs'
  Object.assign(slide, log ? { type: 'range', min: 0, max: 1000, step: 1 } : { type: 'range', min: low, max: high, step: p.step })
  slide.setAttribute('aria-label', p.label)
  const read = () => (log ? Math.round((low * (high / low) ** (slide.valueAsNumber / 1000)) / 10) * 10 : slide.valueAsNumber)
  let wait = 0, next: number | undefined
  slide.oninput = () => {
    const v = (next = read())
    say(v)
    // Making the sound takes a moment, so it follows when the hand rests.
    clearTimeout(wait)
    const id = target().id
    wait = window.setTimeout(() => {
      next = undefined
      if (target().id === id) change((look) => ((look.v ??= {})[name] = v), 'sfx' + name)
    }, 180)
  }
  l.append(el('span', p.label.replace(' of the sound', '')), slide, show)
  sync(() => {
    // What was just chosen is not in the project yet and must not jump back.
    if (document.activeElement === slide || next !== undefined) return
    const v = now()
    slide.value = String(log ? (Math.log(v / low) / Math.log(high / low)) * 1000 : v)
    say(v)
  })
  return l
}
export function sfxPanel(t: LayerTarget) {
  // Pasted settings do not turn a recording into a sound effect.
  const recipe = recipeOf(t.layer.look)
  if (!recipe || sfxId(recipe) !== t.layer.assetId) return
  const listen = press('Listen', () => hear(() => layers.library.get((target() as LayerTarget).layer.assetId)!.file, listen), 'Play only this sound')
  section(
    'Sound effect', [],
    pickOne('Kind', Object.entries(SFX).map(([id, e]): [string, string] => [id, e.name]), () => target().text('sfx'), (v) => {
      change((look) => {
        ;(look.s ??= {}).sfx = v
        // Length and room belong to the kind.
        for (const n of ['sfxMs', 'sfxRoom']) delete look.v?.[n]
      }, '')
      if (target() instanceof LayerTarget) (target() as LayerTarget).patch({ name: SFX[v].name }, '')
    }),
    row('sfxMs', 50, 60000), row('sfxPitch', -24, 24), row('sfxPower', 10, 200), row('sfxTone', -100, 100), row('sfxRoom', 0, 100),
    line(
      listen,
      press('Another variation', () => change((look) => ((look.v ??= {}).sfxSeed = ((look.v.sfxSeed ?? 0) + 1) % 100), ''), 'The same sound with other chances, for example for the next step or hit'),
      press('Reset', () => change((look) => {
        for (const n of SFX_KEYS) delete look.v?.[n]
      }, '')),
    ),
  )
}
export function soundCards() {
  const parts: HTMLElement[] = []
  for (const g of [...new Set(Object.values(SFX).map((e) => e.group))]) {
    const cards = Object.entries(SFX).filter(([, e]) => e.group === g).map(([id, e]) => {
      const wrap = el('div', '', 'card sound-card'),
        play = el('button', '', 'hear'),
        add = el('button', '', 'add'),
        c = el('canvas'),
        look: Look = { s: { sfx: id } }
      wrap.dataset.find = `${e.name} ${e.about} ${e.group}`.toLowerCase()
      c.width = 160
      c.height = 56
      play.title = 'Listen to ' + e.name
      play.setAttribute('aria-label', play.title)
      play.setAttribute('aria-pressed', 'false')
      play.onclick = () => hear(() => sfxItem(look)!.file, play)
      add.append(c, el('span', e.name))
      add.title = `${e.name}: ${e.about}. Click to add it at the playhead.`
      add.onclick = () => {
        addSound(id)
        toast(e.name + ' added')
      }
      wrap.append(add, play)
      whenSeen(wrap, () => {
        // A coarse copy is enough for the picture.
        const r = recipeOf(look)!,
          [L] = sfxSound({ ...r, ms: Math.min(r.ms, 4000) }, 8000),
          ctx = c.getContext('2d')!
        let top = 0.001
        const bars = Array.from({ length: 53 }, (_, i) => {
          let v = 0
          for (let j = Math.floor((i / 53) * L.length); j < ((i + 1) / 53) * L.length; j++) v = Math.max(v, Math.abs(L[j]))
          top = Math.max(top, v)
          return v
        })
        ctx.fillStyle = '#4fb286'
        bars.forEach((v, i) => {
          const h = Math.max(2, (v / top) * 46)
          ctx.fillRect(i * 3 + 1, 28 - h / 2, 2, h)
        })
      })
      return wrap
    })
    parts.push(heading(g), grid(...cards))
  }
  return parts
}
