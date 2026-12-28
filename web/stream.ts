// A second window with nothing but the character on one color, for streaming programs such as OBS.
// It runs on its own clock, without end, and leaves the project as it is.
import { extra } from './actions'
import { emit, toast } from './bus'
import { character, setMood } from './characters'
import { button, check, el, select } from './controls'
import { Renderer } from './draw'
import { sheet } from './jobs'
import { empty, layers, type Layer } from './layers'
import { actOf, chips, hear, SOURCES, type Do, type Ears, type Source } from './live'
import { clampProp, value, type Look } from './look'
import { monitorTime, sequence } from './monitor'
import { GESTURES, gestureKeys, MOODS } from './puppet'
import { sourceAt } from './warp'

export const COLORS: [string, string][] = [['#00ff00', 'Green'], ['#0000ff', 'Blue'], ['#ff00ff', 'Pink'], ['#000000', 'Black']]
const kept = { source: 'mouse', voice: true, color: '#00ff00' }
/** Hair and clothes look back one second, so this much of the movement has to stay. */
const PAST = 1500

/** The character as it is at the playhead, standing still from now on. */
export function copyOf(t: Layer, ms: number): Layer {
  const at = sourceAt(t, Math.max(0, ms - t.start)),
    copy = structuredClone(t),
    look: Look = (copy.look ??= {}),
    v = (look.v ??= {})
  for (const n of Object.keys(look.k ?? {})) v[n] = value(t.look, n, at)
  look.k = {}
  // Other items of the timeline are not in this window.
  delete look.s?.parent
  delete look.s?.matte
  return { ...copy, id: 'stream', start: 0, from: 0, to: 1e9, speed: 1, fade: 0, panel: '', hidden: false, link: undefined, sync: undefined }
}

/** Moves a look forever. Only a short past is kept, so hours cost no more than seconds. */
export class Player {
  private rest: Record<string, number> = {}
  private taken: Record<string, number> = {}
  private led = new Set<string>()
  constructor(private look: Look) {
    for (const g of Object.values(GESTURES)) for (const n of Object.keys(g.keys)) this.rest[n] = value(look, n, 0)
  }
  /** What the mouse, the face or the voice says right now. */
  lead(values: Record<string, number>, now: number) {
    const k = (this.look.k ??= {})
    for (const [n, v] of Object.entries(values)) {
      this.led.add(n)
      if (this.taken[n] > now) continue
      const list = (k[n] = (k[n] ?? []).filter((q) => q.t < now))
      list.push({ t: now, v: clampProp(n, v), e: 'linear' })
    }
    // One key older than the past stays, because it says where the movement came from.
    for (const list of Object.values(k)) while (list.length > 1 && list[1].t < now - PAST) list.shift()
  }
  act(a: Do, now: number) {
    if (a.gesture) {
      for (const [n, steps] of Object.entries(GESTURES[a.gesture].keys)) {
        this.taken[n] = Math.max(this.taken[n] ?? 0, now + steps[steps.length - 1][0])
      }
      const here = Object.fromEntries(Object.keys(GESTURES[a.gesture].keys).map((n) => [n, value(this.look, n, now)]))
      gestureKeys(this.look, a.gesture, (n) => (this.led.has(n) ? here[n] : (this.rest[n] ?? here[n])), (ms) => now + ms, 1, clampProp)
      // One gesture may break off another: go on from where the arm is.
      for (const [n, v] of Object.entries(here)) for (const q of this.look.k![n]) if (q.t === Math.round(now)) q.v = v
    } else if (a.mood !== undefined) {
      // A chosen mood wins over the one on your face. Neutral gives it back.
      for (const [n] of MOODS) if (n) ((this.taken[n] = a.mood ? Infinity : now + 200), (this.rest[n] = n === a.mood ? 100 : 0))
      setMood(this.look, a.mood, now, now + 200)
    }
  }
}

let stop: (() => void) | undefined
/** A window may only open right after a click, and a question about the camera can come in between. */
async function openWindow(w: number, h: number): Promise<Window | null> {
  const make = () => open('', 'monocut-avatar', `popup,width=${Math.round(w)},height=${Math.round(h)}`)
  let win = make()
  if (!win)
    await sheet('Ready', (body, close) => {
      body.append(el('p', 'The browser wants one more click before it opens a window.'), button('Open the window', () => ((win = make()), close()), true))
    })
  return win
}
async function go() {
  const t = character()
  if (!t) return toast('Select an avatar first, or add one in the Avatar tab')
  const layer = copyOf(t.layer, monitorTime()),
    look = layer.look!,
    color = kept.color,
    { width, height } = sequence(),
    size = Math.min(1, 960 / Math.max(width, height))
  let ears: Ears | undefined, source: Source | undefined, win: Window | null = null
  const quit = () => {
    source?.stop()
    ears?.close()
  }
  const canvas = el('canvas')
  try {
    if (kept.voice) ears = await hear()
    // The mouse belongs to the new window, so its place is told once the window is there.
    source = SOURCES[kept.source](() => ({ win: win!, area: canvas }))
    if (kept.source !== 'mouse' && (await source.start()) === false) return quit()
    win = await openWindow(width * size, height * size)
    if (!win) throw Error('The window did not open. Allow pop-up windows for monoCut and try again.')
    if (kept.source === 'mouse') await source.start()
  } catch (e) {
    quit()
    throw e
  }
  const lead = source, view = win, page = view.document
  page.title = 'monoCut avatar'
  page.body.replaceChildren(canvas)
  Object.assign(page.body.style, { margin: '0', background: color, overflow: 'hidden' })
  Object.assign(canvas.style, { display: 'block', width: '100vw', height: '100vh', objectFit: 'contain', cursor: 'none' })
  canvas.width = width
  canvas.height = height
  if (lead.eyes) ((look.s ??= {}).lively = '')
  const ctx = canvas.getContext('2d', { alpha: false })!,
    renderer = new Renderer(),
    seq = { width, height, total: 1e9, clips: [], cues: [] },
    // The files stay shared, so a 3D character is not loaded twice.
    data = { ...empty(), tracks: [layer], library: layers.library },
    player = new Player(look),
    began = performance.now(),
    clock = () => performance.now() - began,
    act = (a: Do) => player.act(a, clock())
  let frame = 0
  const step = () => {
    const now = clock(), values = { ...lead.read() }
    if (ears) values.mouthOpen = ears.level()
    player.lead(values, now)
    renderer.render(ctx, seq, data, now, () => undefined, {
      before: () => {
        ctx.fillStyle = color
        ctx.fillRect(0, 0, width, height)
      },
    })
    frame = view.requestAnimationFrame(step)
  }
  const bar = el('div', '', 'recording live stream'),
    top = el('div', '', 'line')
  if (lead.view) ((lead.view.className = 'mirror'), top.append(lead.view))
  top.append(el('i'), el('span', `The avatar is in its own window. ${lead.hint} The keys work there.`), button('Stop', () => stop?.(), true))
  bar.append(top, chips(act))
  document.body.append(bar)
  view.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return
    const a = actOf(e.key)
    if (e.key.toUpperCase() === 'C') lead.center?.()
    else if (a) act(a)
    else return
    e.preventDefault()
  })
  stop = () => {
    stop = undefined
    view.cancelAnimationFrame(frame)
    removeEventListener('pagehide', end)
    quit()
    renderer.close()
    bar.remove()
    view.close()
  }
  const end = () => stop?.()
  addEventListener('pagehide', end)
  view.addEventListener('pagehide', end)
  view.focus()
  frame = view.requestAnimationFrame(step)
}

extra.stream = async () => {
  if (stop) return stop()
  if (!character()) return toast('Select an avatar first, or add one in the Avatar tab')
  await sheet('Avatar window for streaming', (body, close) => {
    body.append(
      el('p', 'Opens a window with nothing but the avatar on one color. In OBS add it as a window capture and remove the color with a color key filter.'),
      select('Control with', kept.source, Object.keys(SOURCES).map((id): [string, string] => [id, SOURCES[id]().name]), (v) => (kept.source = v)),
      check('Move the mouth with my voice', kept.voice, (v) => (kept.voice = v)),
      select('Background', kept.color, COLORS, (v) => (kept.color = v)),
      el('small', 'Choose a color the avatar does not wear. Nothing is recorded and your project stays as it is. Keep the window open and not minimized, or the browser stops drawing it.'),
      button('Open', () => {
        close()
        go().catch((e) => emit('error', String(e?.message ?? e)))
      }, true),
    )
  })
}
