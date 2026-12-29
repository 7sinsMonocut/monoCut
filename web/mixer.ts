// The mixer of the Audio workspace: one strip for each track with sound, for each bus and for the
// whole mix. Its settings are a look like everywhere else, with keyframes on timeline time.
import { extra } from './actions'
import { isBus, MASTER, outOf } from './audio'
import { emit } from './bus'
import { el } from './controls'
import { Loudness } from './dsp'
import { inspector, line, pickOne, press, prop, section, tick } from './inspector'
import { audioTrackCount, isVideoLane, layers, layerTrackId } from './layers'
import { isPlaying, levels, measure, onFrame } from './monitor'
import { ChannelTarget, channelSelected, onSelection, selectChannel } from './target'
import { cleanup } from './cleanup'
import { dynamics, equalizer, tonePicker } from './tone'

const BUSES = ['Voice', 'Music', 'Effects', 'Ambience']
const buses = () => Object.keys(layers.mixer ?? {}).filter(isBus).sort()
/** Tracks that can be heard, then buses, then the whole mix. */
function channels() {
  const video = new Set(['V1'])
  for (const t of layers.tracks) if (!t.panel && isVideoLane(layers, t) && layers.library.get(t.assetId)?.hasAudio) video.add(layerTrackId(layers, t))
  const number = (id: string) => Number(id.slice(1))
  return [...[...video].sort((a, b) => number(a) - number(b)), ...Array.from({ length: audioTrackCount(layers) }, (_, i) => 'A' + (i + 1)), ...buses(), MASTER]
}
const nameOf = (id: string) => layers.mixer?.[id]?.name || (id === MASTER ? 'Mix' : id)
function edit(id: string, fields: { name?: string; to?: string }, tag = '') {
  const c = ((layers.mixer ??= {})[id] ??= {})
  Object.assign(c, fields)
  if (!c.name) delete c.name
  if (!c.to) delete c.to
  if (!isBus(id) && !Object.keys(c).length) delete layers.mixer[id]
  emit('edit', tag && id + tag)
}
function addBus() {
  const free = Array.from({ length: 8 }, (_, i) => 'B' + (i + 1)).find((id) => !layers.mixer?.[id])
  if (!free) throw Error('There are eight buses already.')
  const taken = buses().map(nameOf)
  edit(free, { name: BUSES.find((n) => !taken.includes(n)) ?? 'Bus ' + free.slice(1) })
  choose(free)
}
function removeBus(id: string) {
  selectChannel('')
  delete layers.mixer?.[id]
  delete layers.trackFlags?.[id]
  for (const c of Object.values(layers.mixer ?? {})) if (c.to === id) delete c.to
  emit('edit')
}
function flip(id: string, flag: 'muted' | 'solo') {
  const f = ((layers.trackFlags ??= {})[id] ??= {})
  f[flag] = !f[flag]
  emit('edit')
}
function choose(id: string) {
  selectChannel(id)
  inspector()
}

// A fader has fine steps around 0 dB and reaches silence at the bottom.
const TOP = 12
const toDb = (u: number) => (u <= 0 ? -Infinity : TOP - 78 * (1 - u) ** 1.7),
  toU = (db: number) => (db <= TOP - 78 ? 0 : 1 - ((TOP - db) / 78) ** (1 / 1.7)),
  dbOf = (percent: number) => 20 * Math.log10(percent / 100),
  percentOf = (db: number) => Math.min(400, 100 * 10 ** (db / 20))
const words = (db: number) => (db < -65 ? '−∞' : (db > 0.05 ? '+' : '') + (Math.abs(db) < 0.05 ? '0.0' : db.toFixed(1)).replace('-', '−'))

let root: HTMLElement | null = null,
  shown = '',
  syncs: (() => void)[] = [],
  meters: { id: string; canvas: HTMLCanvasElement; hold: [number, number]; seen: number }[] = []
function strip(id: string) {
  const s = el('section', '', 'channel'),
    title = el('button', nameOf(id), 'channel-name'),
    own = () => new ChannelTarget(id)
  s.dataset.id = id
  s.setAttribute('aria-label', nameOf(id) + ' channel')
  s.classList.add(isBus(id) ? 'bus' : id === MASTER ? 'whole' : id[0] === 'V' ? 'video' : 'sound')
  title.title = 'Show the equalizer, dynamics and effects of this channel'
  title.onclick = () => choose(id)
  s.append(title)

  const out = el('select')
  out.setAttribute('aria-label', nameOf(id) + ' plays into')
  if (isBus(id) || id === MASTER) out.hidden = true
  else {
    out.add(new Option('Mix', ''))
    for (const b of buses()) out.add(new Option('→ ' + nameOf(b), b))
    out.add(new Option('New bus…', 'new'))
    out.onchange = () => {
      if (out.value !== 'new') return edit(id, { to: out.value })
      out.value = ''
      addBus()
      const made = buses().pop()!
      edit(id, { to: made })
    }
    syncs.push(() => (out.value = outOf(layers.mixer, id) === MASTER ? '' : outOf(layers.mixer, id)))
  }
  const pan = el('input')
  Object.assign(pan, { type: 'range', min: -100, max: 100, step: 1, className: 'channel-pan' })
  pan.setAttribute('aria-label', nameOf(id) + ' pan')
  pan.oninput = () => own().set('pan', pan.valueAsNumber)
  pan.ondblclick = () => own().reset(['pan'])
  syncs.push(() => {
    const v = own().get('pan')
    pan.value = String(v)
    pan.title = v ? `${Math.abs(v)} % ${v < 0 ? 'left' : 'right'}. Double-click for the middle.` : 'Middle'
  })
  s.append(out, pan)

  const well = el('div', '', 'channel-well'),
    fader = el('input'),
    canvas = el('canvas')
  Object.assign(fader, { type: 'range', min: 0, max: 1, step: 0.001, className: 'fader' })
  fader.setAttribute('aria-label', nameOf(id) + ' level')
  fader.title = 'Double-click for 0 dB'
  fader.oninput = () => {
    const db = toDb(fader.valueAsNumber)
    // It rests at 0 dB, the place faders go back to most.
    own().set('volume', db === -Infinity ? 0 : Math.abs(db) < 0.4 ? 100 : Math.round(percentOf(db) * 100) / 100)
  }
  fader.ondblclick = () => own().reset(['volume'])
  well.append(fader, canvas)
  meters.push({ id, canvas, hold: [0, 0], seen: 0 })
  const value = el('input'),
    foot = el('div', '', 'channel-foot')
  Object.assign(value, { type: 'text', className: 'channel-db' })
  value.setAttribute('aria-label', nameOf(id) + ' level in dB')
  value.onchange = () => {
    const db = parseFloat(value.value.replace('−', '-').replace(',', '.'))
    if (/^[−-]?(∞|inf)/i.test(value.value.trim())) own().set('volume', 0)
    else if (Number.isFinite(db)) own().set('volume', Math.round(percentOf(db) * 100) / 100)
    value.blur()
  }
  const key = el('button', '', 'key')
  key.title = 'Keyframe for the level. With one set, moving the fader while playing writes the ride down.'
  key.setAttribute('aria-label', nameOf(id) + ' level keyframe')
  key.onclick = () => own().toggleKey('volume')
  syncs.push(() => {
    const t = own(),
      db = dbOf(t.get('volume'))
    fader.value = String(toU(db))
    if (document.activeElement !== value) value.value = words(db)
    foot.classList.toggle('keyed', t.keyed('volume'))
    key.setAttribute('aria-pressed', String(t.hasKey('volume')))
  })
  const flag = (letter: string, name: 'muted' | 'solo', label: string) => {
    const b = el('button', letter, 'trk-btn')
    b.title = `${label} ${nameOf(id)}`
    b.setAttribute('aria-label', `${label} channel ${nameOf(id)}`)
    b.onclick = () => flip(id, name)
    syncs.push(() => b.setAttribute('aria-pressed', String(!!layers.trackFlags?.[id]?.[name])))
    return b
  }
  foot.append(value, key)
  const buttons = el('div', '', 'channel-flags')
  buttons.append(flag('M', 'muted', 'Mute'), ...(id === MASTER ? [] : [flag('S', 'solo', 'Solo')]))
  s.append(well, foot, buttons)
  syncs.push(() => {
    s.classList.toggle('chosen', channelSelected() === id)
    const look = layers.mixer?.[id]?.look
    title.classList.toggle('used', Object.keys({ ...look?.v, ...look?.k }).some((n) => n !== 'volume' && n !== 'pan'))
  })
  return s
}

// --- Loudness ---------------------------------------------------------------------------------------
let loud = new Loudness(),
  readout: HTMLElement | undefined
function hear(L: Float32Array, R: Float32Array) {
  loud.push(L, R)
}
function tell() {
  if (!readout?.isConnected) return
  const now = loud.shortTerm().pop(),
    all = loud.integrated()
  const show = (v: number | undefined) => (v === undefined || !Number.isFinite(v) || v < -70 ? '–' : v.toFixed(1).replace('-', '−'))
  readout.replaceChildren(
    ...[['Now', show(now), 'Loudness of the last three seconds'], ['Whole', show(all), 'Loudness since you reset it. Online video aims for −14 LUFS'], ['Peak', show(loud.peakDb()), 'Highest peak in dB. Stay below −1']].map(([name, v, title]) => {
      const n = el('span', name + ' ')
      n.title = title
      n.append(el('b', v))
      return n
    }),
  )
}

function build() {
  if (!root) return
  syncs = []
  meters = []
  const bar = el('header', '', 'panel-title'),
    row = el('div', '', 'channels')
  readout = el('div', '', 'loudness')
  readout.setAttribute('aria-label', 'Loudness in LUFS')
  bar.append(el('h2', 'Mixer'), readout, press('Reset', () => ((loud = new Loudness()), tell()), 'Measure the loudness from here'), press('+ Bus', addBus, 'A bus carries several tracks at once, such as all voices'))
  row.append(...channels().map(strip))
  root.replaceChildren(bar, row)
  tell()
}
function paint() {
  const now = performance.now()
  for (const m of meters) {
    const k = devicePixelRatio,
      w = m.canvas.clientWidth,
      h = m.canvas.clientHeight
    if (!w || !h) continue
    if (m.canvas.width !== Math.round(w * k) || m.canvas.height !== Math.round(h * k)) {
      m.canvas.width = Math.round(w * k)
      m.canvas.height = Math.round(h * k)
    }
    const ctx = m.canvas.getContext('2d')!,
      got = levels.get(m.id),
      fresh = isPlaying() && got && now - got.at < 300 ? got : undefined,
      css = getComputedStyle(m.canvas),
      fall = Math.min(1, (now - m.seen) / 1000) * 26
    m.seen = now
    ctx.setTransform(k, 0, 0, k, 0, 0)
    ctx.clearRect(0, 0, w, h)
    const y = (db: number) => (1 - toU(db)) * (h - 16) + 8
    for (const ch of [0, 1]) {
      const db = 20 * Math.log10((fresh?.peaks[ch] ?? 0) + 1e-6)
      m.hold[ch] = isPlaying() ? Math.max(db, m.hold[ch] - fall) : -120
      const x = ch * 7
      ctx.fillStyle = '#ffffff16'
      ctx.fillRect(x, 8, 6, h - 16)
      const top = y(Math.min(TOP, m.hold[ch]))
      ctx.fillStyle = css.getPropertyValue('--good')
      ctx.fillRect(x, top, 6, h - 8 - top)
      if (m.hold[ch] > -1) {
        ctx.fillStyle = css.getPropertyValue('--bad')
        ctx.fillRect(x, top, 6, y(-1) - top)
      }
    }
    ctx.fillStyle = css.getPropertyValue('--muted')
    ctx.font = '10px "Source Sans", sans-serif'
    for (const db of [12, 6, 0, -6, -12, -24, -48]) ctx.fillText(String(Math.abs(db)), 16, y(db) + 3)
    if (fresh?.cut) {
      ctx.fillStyle = css.getPropertyValue('--hot')
      ctx.fillRect(w - 3, 8, 3, Math.min(h - 16, (fresh.cut / 24) * (h - 16)))
    }
  }
}
let told = 0
onFrame(() => {
  if (!root?.isConnected) return
  paint()
  const moving = Object.values(layers.mixer ?? {}).some((c) => c.look?.k)
  if (moving) sync()
  if (performance.now() - told < 250) return
  told = performance.now()
  tell()
})
const sync = () => {
  for (const fn of syncs) fn()
}
/** Called after every editor render. */
export function mixerPanel() {
  const now = document.querySelector<HTMLElement>('#mixer')
  if (now !== root) {
    root = now
    shown = ''
    measure(now ? hear : undefined)
    if (!now) selectChannel('')
  }
  if (!root) return
  const key = JSON.stringify([channels(), channels().map(nameOf)])
  if (key !== shown) {
    shown = key
    build()
  }
  sync()
  paint()
}
addEventListener('resize', () => root?.isConnected && paint())
onSelection.add(() => root?.isConnected && sync())
// A click on the timeline or a clip leaves the channel.
addEventListener('pointerdown', (e) => {
  if (channelSelected() && (e.target as Element).closest?.('.timeline, .monitor, .shelf')) {
    selectChannel('')
    inspector()
  }
}, true)

/** Settings of one channel in the panel on the right. */
export function channelPanel(t: ChannelTarget) {
  const id = t.id
  const name = el('input')
  name.maxLength = 60
  name.setAttribute('aria-label', 'Channel name')
  name.value = layers.mixer?.[id]?.name ?? ''
  name.placeholder = nameOf(id)
  name.onchange = () => edit(id, { name: name.value.trim() })
  const label = el('label', '', 'prop choice')
  label.append(el('span', 'Name'), name)
  section(
    'Channel', ['volume', 'pan', 'stereo'],
    label,
    !isBus(id) && id !== MASTER && pickOne('Plays into', [['', 'Mix'], ...buses().map((b): [string, string] => [b, nameOf(b)])], () => layers.mixer?.[id]?.to ?? '', (to) => edit(id, { to })),
    prop('volume', 'Volume', [0, 200]), prop('pan'), prop('stereo'),
    tonePicker(),
    line(tick('Mute', () => !!layers.trackFlags?.[id]?.muted, () => flip(id, 'muted')), press('Plain sound', () => t.reset(Object.keys({ ...t.look?.v, ...t.look?.k, ...t.look?.s })), 'Take every setting of this channel away')),
    isBus(id) && press('Remove this bus', () => removeBus(id)),
  )
  cleanup()
  equalizer()
  dynamics()
  section('Room and tape', ['reverb', 'echo', 'warm', 'wobble', 'crackle'], prop('reverb'), prop('echo'), prop('warm'), prop('wobble'), prop('crackle'))
}
extra['add-bus'] = () => (root?.isConnected ? addBus() : emit('cmd', 'space-audio'))
