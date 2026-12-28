// Equalizer curve, dynamics and ready-made sounds. They edit whatever is selected: a clip, a
// recording, a mixer channel or the whole mix.
import { channelAt, rate, Strip } from './audio'
import { toast } from './bus'
import { el } from './controls'
import { group, pickOne, press, prop, section, style, sync } from './inspector'
import { PROPS } from './look'
import { isPlaying, levels, onFrame, spectrumOf } from './monitor'
import { target } from './target'

export const TONES: Record<string, { name: string; v: Record<string, number> }> = {
  voice: { name: 'Clear voice', v: { lowCut: 80, e2f: 350, e2g: -3, e3f: 3500, e3g: 3, e3q: 0.9, e4f: 9000, e4g: 2, cT: -24, cR: 3, cA: 8, cS: 120, cG: 4, deess: 35 } },
  narrator: { name: 'Deep narrator', v: { lowCut: 55, e1f: 130, e1g: 3.5, e2f: 420, e2g: -3, e3f: 4200, e3g: 2, cT: -26, cR: 4, cA: 6, cS: 150, cG: 5, deess: 30 } },
  under: { name: 'Music that leaves room for a voice', v: { e1f: 150, e1g: -1, e2f: 1000, e2g: -2.5, e2q: 0.7, e3f: 2600, e3g: -5, e3q: 0.7, stereo: 125 } },
  phone: { name: 'Telephone', v: { lowCut: 400, highCut: 3200, e3f: 1500, e3g: 5, cT: -28, cR: 6, cG: 8 } },
  wall: { name: 'Behind a wall', v: { highCut: 480, e1f: 90, e1g: 4, reverb: 12 } },
  punch: { name: 'Punchy drums', v: { e1f: 70, e1g: 3, e2f: 380, e2g: -3, e3f: 4500, e3g: 2.5, cT: -20, cR: 4, cA: 28, cS: 80, cG: 4 } },
  big: { name: 'Big empty room', v: { lowCut: 120, reverb: 60 } },
  glue: { name: 'Hold a mix together', v: { cT: -18, cR: 2, cA: 30, cS: 220, cG: 2, cK: 12 } },
  loud: { name: 'Loud and dense', v: { lowCut: 25, cT: -24, cR: 3, cA: 4, cS: 70, cG: 8, cK: 10 } },
}
const OWNED = () => [...group('bands'), ...group('dynamics'), ...group('eq'), 'stereo']
function useTone(id: string) {
  target().change((look) => {
    for (const n of OWNED()) (delete look.v?.[n], delete look.k?.[n])
    delete look.s?.e1t
    delete look.s?.e4t
    Object.assign((look.v ??= {}), TONES[id]?.v)
  }, 'tone')
  toast(id ? TONES[id].name + ' applied' : 'Plain sound again')
}
export const tonePicker = () =>
  pickOne('Ready-made', [['', 'Choose…'], ...Object.entries(TONES).map(([id, t]): [string, string] => [id, t.name])], () => '', (id) => id && useTone(id))

type Grip = 'low' | '1' | '2' | '3' | '4' | 'high'
const GRIPS: [Grip, string][] = [['low', 'Low'], ['1', '1'], ['2', '2'], ['3', '3'], ['4', '4'], ['high', 'High']]
let chosen: Grip = '2'
const REACH = 24
const W = 300,
  H = 150
const toX = (hz: number) => (Math.log(Math.max(20, hz) / 20) / Math.log(1000)) * W,
  toHz = (x: number) => 20 * 1000 ** Math.max(0, Math.min(1, x / W)),
  toY = (db: number) => H / 2 - (db / REACH) * (H / 2 - 8)
/** Drawn again with every frame while playing. */
const live: Record<string, { canvas: HTMLCanvasElement; paint: () => void }> = {}
onFrame(() => {
  if (isPlaying()) for (const g of Object.values(live)) if (g.canvas.isConnected) g.paint()
})
let showBand = () => {}
const bins = new Float32Array(2048)

/** Drag a dot for frequency and gain, turn the wheel over it for the width. */
function graph() {
  const canvas = el('canvas', '', 'eq-graph'),
    ctx = canvas.getContext('2d')!,
    probe = new Strip(rate)
  canvas.width = W * 2
  canvas.height = H * 2
  canvas.title = 'Drag a dot. The wheel changes its width, a double click resets it.'
  canvas.setAttribute('aria-label', 'Equalizer graph')
  const spot = (g: Grip): [number, number] => {
    const t = target()
    if (g === 'low') return [t.get('lowCut'), 0]
    if (g === 'high') return [t.get('highCut'), 0]
    return [t.get(`e${g}f`), t.get(`e${g}g`)]
  }
  const paint = () => {
    const css = getComputedStyle(canvas),
      hot = css.getPropertyValue('--hot'),
      soft = css.getPropertyValue('--muted'),
      t = target()
    ctx.setTransform(2, 0, 0, 2, 0, 0)
    ctx.clearRect(0, 0, W, H)
    ctx.font = '9px "Source Sans", sans-serif'
    ctx.lineWidth = 1
    ctx.strokeStyle = '#ffffff14'
    ctx.fillStyle = soft
    for (const [hz, name] of [[50, '50'], [100, '100'], [200, '200'], [500, '500'], [1000, '1k'], [2000, '2k'], [5000, '5k'], [10000, '10k']] as const) {
      const x = Math.round(toX(hz)) + 0.5
      ctx.beginPath()
      ctx.moveTo(x, 0)
      ctx.lineTo(x, H)
      ctx.stroke()
      ctx.fillText(name, x + 2, H - 3)
    }
    for (const db of [-12, 0, 12]) {
      const y = Math.round(toY(db)) + 0.5
      ctx.strokeStyle = db ? '#ffffff14' : '#ffffff30'
      ctx.beginPath()
      ctx.moveTo(0, y)
      ctx.lineTo(W, y)
      ctx.stroke()
      if (db) ctx.fillText((db > 0 ? '+' : '') + db, 2, y - 2)
    }
    if (spectrumOf(t.id, bins)) {
      ctx.fillStyle = '#ffffff1f'
      ctx.beginPath()
      ctx.moveTo(0, H)
      for (let x = 0; x <= W; x += 2) {
        const a = Math.floor((toHz(x) / rate) * 4096),
          b = Math.max(a + 1, Math.ceil((toHz(x + 2) / rate) * 4096))
        let top = -120
        for (let i = a; i < b && i < bins.length; i++) top = Math.max(top, bins[i])
        // Music falls towards the highs. Tilted by 3 dB per octave it fills the graph evenly.
        ctx.lineTo(x, H - Math.max(0, Math.min(1, (top + 90 + 3 * Math.log2(toHz(x) / 1000)) / 80)) * H)
      }
      ctx.lineTo(W, H)
      ctx.fill()
    }
    // The curve comes from the same filters that change the sound.
    probe.configure(channelAt({ look: t.look ?? undefined }, t.time))
    ctx.beginPath()
    for (let x = 0; x <= W; x++) {
      const w = (2 * Math.PI * toHz(x)) / rate,
        [c1, s1, c2, s2] = [Math.cos(w), Math.sin(w), Math.cos(2 * w), Math.sin(2 * w)]
      let power = 1
      for (const f of probe.bands) power *= ((f.b0 + f.b1 * c1 + f.b2 * c2) ** 2 + (f.b1 * s1 + f.b2 * s2) ** 2) / ((1 + f.a1 * c1 + f.a2 * c2) ** 2 + (f.a1 * s1 + f.a2 * s2) ** 2)
      ctx.lineTo(x, Math.min(H + 5, toY(10 * Math.log10(power + 1e-12))))
    }
    ctx.strokeStyle = hot
    ctx.lineWidth = 2
    ctx.stroke()
    ctx.textAlign = 'center'
    for (const [g] of GRIPS) {
      const [hz, db] = spot(g),
        x = Math.max(7, Math.min(W - 7, toX(hz))),
        on = g === chosen
      ctx.beginPath()
      ctx.arc(x, toY(db), 7, 0, 7)
      ctx.fillStyle = on ? hot : '#2b2b2b'
      ctx.fill()
      ctx.lineWidth = 1.2
      ctx.strokeStyle = on ? '#fff' : soft
      ctx.stroke()
      ctx.fillStyle = on ? '#111' : '#ddd'
      ctx.fillText(g === 'low' ? '⟋' : g === 'high' ? '⟍' : g, x, toY(db) + 3)
    }
    ctx.textAlign = 'left'
  }
  const at = (e: MouseEvent): [number, number] => {
    const r = canvas.getBoundingClientRect()
    return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H]
  }
  const near = (e: MouseEvent) => {
    const [x, y] = at(e)
    return GRIPS.map(([g]) => {
      const [hz, db] = spot(g)
      return { g, d: Math.hypot(Math.max(7, Math.min(W - 7, toX(hz))) - x, toY(db) - y) }
    }).sort((a, b) => a.d - b.d || Number(b.g === chosen) - Number(a.g === chosen))[0]
  }
  canvas.onpointerdown = (e) => {
    const { g, d } = near(e)
    if (d > 16) return
    chosen = g
    canvas.setPointerCapture(e.pointerId)
    showBand()
    canvas.onpointermove = (m) => {
      const [x, y] = at(m),
        hz = Math.round(toHz(x)),
        db = Math.round(((H / 2 - y) / (H / 2 - 8)) * REACH * 10) / 10
      if (g === 'low') target().set('lowCut', hz <= 22 ? 0 : hz)
      else if (g === 'high') target().set('highCut', hz >= 19000 ? 20000 : hz)
      else target().setAll({ [`e${g}f`]: hz, [`e${g}g`]: db }, 'eq' + g)
      paint()
    }
    canvas.onpointerup = canvas.onpointercancel = () => (canvas.onpointermove = null)
  }
  canvas.ondblclick = (e) => {
    const { g, d } = near(e)
    if (d <= 16) target().reset(g === 'low' ? ['lowCut'] : g === 'high' ? ['highCut'] : ['f', 'g', 'q', 't'].map((n) => `e${g}${n}`))
  }
  canvas.addEventListener('wheel', (e) => {
    const { g, d } = near(e)
    if (d > 16 || g === 'low' || g === 'high') return
    e.preventDefault()
    target().set(`e${g}q`, Math.round(target().get(`e${g}q`) * (e.deltaY > 0 ? 0.88 : 1.14) * 100) / 100)
  }, { passive: false })
  live.eq = { canvas, paint }
  sync(paint)
  return canvas
}
export function equalizer() {
  const bar = el('div', '', 'seg eq-bands'),
    rows = el('div')
  const show = () => {
    for (const row of rows.children as Iterable<HTMLElement>) row.hidden = row.dataset.band !== chosen
    for (const b of bar.children) b.setAttribute('aria-pressed', String((b as HTMLElement).dataset.band === chosen))
    live.eq?.paint()
  }
  for (const [g, name] of GRIPS) {
    const b = press(name, () => ((chosen = g), show()))
    b.dataset.band = g
    b.setAttribute('aria-label', name.length === 1 ? 'Band ' + name : name + ' cut')
    bar.append(b)
    const box = el('div')
    box.dataset.band = g
    if (g === 'low') box.append(prop('lowCut', 'Low cut', [0, 1000]))
    else if (g === 'high') box.append(prop('highCut', 'High cut'))
    else {
      box.append(...[['f', 'Frequency'], ['g', 'Gain'], ['q', 'Width (Q)']].map(([n, label]) => {
        const row = prop(`e${g}${n}`, label)
        // Every band has the same three rows, so their full names say which one it is.
        for (const input of row.querySelectorAll('input')) input.setAttribute('aria-label', PROPS[`e${g}${n}`].label + (input.type === 'number' ? ' value' : ''))
        return row
      }))
      if (g === '1' || g === '4') box.append(style('Reaches', `e${g}t`, [['', g === '1' ? 'Everything below' : 'Everything above'], ['bell', 'Around the frequency']]))
    }
    rows.append(box)
  }
  showBand = show
  section('Equalizer', [...group('bands'), 'e1t', 'e4t', 'lowCut', 'highCut'], graph(), bar, rows)
  show()
}
/** What goes in against what comes out, and how much is taken away right now. */
function bend() {
  const canvas = el('canvas', '', 'comp-graph'),
    ctx = canvas.getContext('2d')!,
    n = 110
  canvas.width = canvas.height = n * 2
  canvas.title = 'Quiet on the left, loud on the right. Above the threshold the line gets flatter.'
  const pos = (db: number) => ((db + 60) / 60) * n
  const paint = () => {
    const hot = getComputedStyle(canvas).getPropertyValue('--hot'),
      t = target(),
      [limit, ratio, makeup, knee] = ['cT', 'cR', 'cG', 'cK'].map((k) => t.get(k))
    ctx.setTransform(2, 0, 0, 2, 0, 0)
    ctx.clearRect(0, 0, n, n)
    ctx.strokeStyle = '#ffffff2a'
    ctx.beginPath()
    ctx.moveTo(0, n)
    ctx.lineTo(n, 0)
    ctx.moveTo(pos(limit), 0)
    ctx.lineTo(pos(limit), n)
    ctx.stroke()
    ctx.strokeStyle = hot
    ctx.lineWidth = 2
    ctx.beginPath()
    for (let x = 0; x <= n; x++) {
      const db = (x / n) * 60 - 60,
        over = db - limit
      const less = limit === 0 || over <= -knee / 2 ? 0 : over >= knee / 2 ? over * (1 - 1 / ratio) : ((1 - 1 / ratio) * (over + knee / 2) ** 2) / (2 * knee)
      ctx.lineTo(x, n - pos(db - less + (limit ? makeup : 0)))
    }
    ctx.stroke()
    ctx.lineWidth = 1
    const now = isPlaying() ? levels.get(t.id) : undefined
    if (now?.cut) {
      ctx.fillStyle = hot
      ctx.fillRect(n - 5, 0, 5, Math.min(n, (now.cut / 24) * n))
    }
  }
  sync(paint)
  live.comp = { canvas, paint }
  return canvas
}
export function dynamics() {
  const wrap = el('div', '', 'comp'),
    rows = el('div')
  rows.append(prop('cT'), prop('cR'), prop('cG', 'Makeup'))
  wrap.append(bend(), rows)
  section('Dynamics', group('dynamics'), wrap, prop('cA', 'Attack', [0.1, 100]), prop('cS', 'Release', [5, 1000]), prop('cK', 'Soft knee'), prop('gate'), prop('deess'))
}
