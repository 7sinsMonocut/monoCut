// The Animations tab and the Animation section: ready moves for every item, letters one by one for text, and moves made of keyframes.
import { toast, emit } from './bus'
import { letterMovers, letterPanel, moverShape } from './animators'
import { button, el } from './controls'
import { figure, finder, liveCard } from './gallery'
import { pickOne, prop, section, style } from './inspector'
import { layers } from './layers'
import { LETTERS, ORDERS, SWINGS, swingNames } from './letters'
import { ANIMS, type Key, type Look } from './look'
import { ENTER, LOOP, moveAt, names } from './moves'
import { ownPresets } from './presets'
import { card, grid, heading } from './shelf'
import { ClipTarget, CueTarget, LayerTarget, target } from './target'
import { textArt } from './titles'
import { sourceAt, spanOf, warpOf } from './warp'

type Kind = 'enter' | 'leave' | 'loop'
const MOVES = { enter: ENTER, leave: ENTER, loop: LOOP }
/** Cameras and lights have no picture that could come in. */
export const canMove = (t = target()) => t instanceof ClipTarget || t instanceof CueTarget || (t instanceof LayerTarget && !['camera', 'light', 'adjust'].includes(t.layer.gen ?? ''))
function use(kind: Kind, id: string) {
  const t = target()
  if (!canMove(t)) return toast('Select a clip, a layer or text first')
  if (t.locked) return emit('error', 'This item is locked. Unlock it to edit.')
  t.setText(kind, id)
  toast(MOVES[kind][id][0] + (kind === 'enter' ? ' when it comes in' : kind === 'leave' ? ' when it leaves' : ' all the time'))
}
function useText(name: 'anim' | 'animLoop', id: string) {
  const t = target()
  if (!(t instanceof CueTarget)) return toast('Select text first. These move its letters one by one.')
  if (t.locked) return emit('error', 'This item is locked. Unlock it to edit.')
  t.change((look) => {
    ;(look.s ??= {})[name] = id
    // Letters one after another need more time than a whole block.
    if (name === 'anim' && LETTERS[id] && look.v?.animIn === undefined) (look.v ??= {}).animIn = 800
  })
  toast((name === 'anim' ? LETTERS : SWINGS)[id].name + ' applied')
}
function moveArt(kind: Kind, id: string) {
  const look: Look = { s: { [kind]: id } }
  return (ctx: CanvasRenderingContext2D, seconds: number) => {
    const { width: W, height: H } = ctx.canvas,
      // The still picture is taken in the middle of the move.
      ms = ((seconds - 4) * 1000 + (kind === 'leave' ? 1000 : 300)) % 1700,
      p = moveAt(look, kind === 'loop' ? (seconds - 4) * 1000 + 300 : ms, kind === 'leave' ? 1300 : 1700, (n) => (n === 'loopMs' ? 1700 : n === 'loopAmt' ? 220 : n === 'moveAmt' ? 100 : 700))!,
      w = W * 0.42, h = H * 0.56
    ctx.fillStyle = '#2b303c'
    ctx.fillRect(0, 0, W, H)
    ctx.strokeStyle = '#ffffff30'
    ctx.setLineDash([4, 4])
    ctx.strokeRect((W - w) / 2, (H - h) / 2, w, h)
    ctx.setLineDash([])
    if (kind === 'leave' && ms > 1300) return
    ctx.save()
    ctx.globalAlpha = Math.max(0, Math.min(1, p.alpha))
    ctx.translate(W / 2 + p.x * W * 0.72, H / 2 + p.y * H * 0.78)
    ctx.rotate((p.turn * Math.PI) / 180)
    ctx.scale(p.w, p.h)
    const g = ctx.createLinearGradient(0, -h / 2, 0, h / 2)
    g.addColorStop(0, '#8fb8ff')
    g.addColorStop(1, '#e6a3d0')
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.roundRect(-w / 2, -h / 2, w, h, 4)
    ctx.fill()
    ctx.drawImage(figure(2), 98, 6, 124, 174, -h * 0.46, -h * 0.48, h * 0.92, h * 0.98)
    ctx.restore()
  }
}
function letterArt(name: 'anim' | 'animLoop', id: string) {
  const lines = id.startsWith('lines'),
    draw = textArt({
      id: 'card-' + id, text: lines ? 'First line\nSecond' : id.startsWith('words') ? 'Word by word' : 'Letters', startMs: 0, endMs: 60000, kind: 'title', fontSize: lines ? 100 : id.startsWith('words') ? 104 : 150,
      fontFamily: 'sans-serif', positionX: 50, positionY: 50, maxWidth: 100, alignment: 'center', color: '#ffffff', outline: false, background: false,
      look: { v: { animIn: 1000, animOut: 0, animLoopAmt: 150 }, s: { weight: '700', [name]: id } },
    })
  return (ctx: CanvasRenderingContext2D, seconds: number) => {
    ctx.fillStyle = '#2b303c'
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height)
    const ms = (seconds - 4) * 1000 + 480
    draw(ctx, name === 'anim' ? ms % 1700 : ms)
  }
}

// --- Moves made of keyframes ------------------------------------------------
type Motion = (length: number, from: number, speed: number) => Look['k']
const ks = (...list: [number, number, Key['e']?][]) => list.map(([t, v, e]): Key => ({ t: Math.round(t), v, e: e ?? 'smooth' }))
const MOTIONS: [string, Motion][] = [
  ['Slow push in', (n, a, s) => ({ scale: ks([a, 100, 'linear'], [a + n * s, 118, 'linear']) })],
  ['Slow pull out', (n, a, s) => ({ scale: ks([a, 118, 'linear'], [a + n * s, 100, 'linear']) })],
  ['Drift left', (n, a, s) => ({ x: ks([a, 53, 'linear'], [a + n * s, 47, 'linear']), scale: ks([a, 112], [a + n * s, 112]) })],
  ['Drift right', (n, a, s) => ({ x: ks([a, 47, 'linear'], [a + n * s, 53, 'linear']), scale: ks([a, 112], [a + n * s, 112]) })],
  ['Pop in', (_n, a, s) => ({ scale: ks([a, 40, 'overshoot'], [a + 450 * s, 100]), opacity: ks([a, 0], [a + 180 * s, 100]) })],
  ['Spin in', (_n, a, s) => ({ rotation: ks([a, -180, 'out'], [a + 700 * s, 0]), scale: ks([a, 20, 'out'], [a + 700 * s, 100]) })],
  ['Slide in', (_n, a, s) => ({ x: ks([a, -60, 'out'], [a + 600 * s, 50]) })],
  ['Shake', (n, a, s) => {
    const x: [number, number, Key['e']][] = [],
      y: [number, number, Key['e']][] = []
    // Fixed pseudo-random steps, so preview and export always match.
    for (let i = 0; i * 60 < Math.min(n, 1500); i++) {
      const fade = 1 - (i * 60) / Math.min(n, 1500)
      x.push([a + i * 60 * s, 50 + Math.sin(i * 12.9) * 2.4 * fade, 'linear'])
      y.push([a + i * 60 * s, 50 + Math.sin(i * 7.3 + 1) * 2.4 * fade, 'linear'])
    }
    return { x: ks(...x), y: ks(...y) }
  }],
  ['Heartbeat', (n, a, s) => {
    const out: [number, number][] = []
    for (let t = 0; t < n; t += 900) out.push([a + t * s, 100], [a + (t + 110) * s, 108], [a + (t + 300) * s, 100])
    return { scale: ks(...out) }
  }],
]
function applyMotion(make: Motion, name: string) {
  const t = target()
  let length = 0,
    from = 0,
    speed = 1
  if (t instanceof ClipTarget) (length = t.clip.dur), (from = t.clip.from), (speed = t.clip.speed)
  else if (t instanceof LayerTarget) (speed = t.layer.speed ?? 1), (length = spanOf(t.layer)), (from = t.layer.from)
  else if (t instanceof CueTarget) length = t.cue.endMs - t.cue.startMs
  else return toast('Select a clip, layer or text first')
  const bx = t.base('x') ?? 50,
    by = t.base('y') ?? 50
  t.change((look) => {
    const k = make(length, from, speed)!,
      item = t instanceof ClipTarget ? t.clip : t instanceof LayerTarget ? t.layer : undefined
    // The motion is made for an even speed. A ramp puts its keys elsewhere in the source.
    if (item && warpOf(item)) for (const keys of Object.values(k)) for (const key of keys) key.t = Math.round(sourceAt(item, (key.t - from) / speed))
    for (const key of k.x ?? []) key.v += bx - 50
    for (const key of k.y ?? []) key.v += by - 50
    look.k = { ...look.k, ...k }
  })
  toast(name + ' added')
}

export function animations(root: HTMLElement) {
  const moves = (kind: Kind) => Object.entries(MOVES[kind]).map(([id, m]) => liveCard(m[0], m[1], moveArt(kind, id), () => use(kind, id)))
  const parts: [string, string, HTMLElement[]][] = [
    ['Come in', 'At the start of a clip, a layer or text. It stays at the start when you trim.', moves('enter')],
    ['Leave', 'At the end, also after trimming.', moves('leave')],
    ['Keep moving', 'All the time, on top of keyframes and the other two.', moves('loop')],
    ['Letters', 'For text: letters, words or lines one after another.', Object.entries(LETTERS).map(([id, l]) => liveCard(l.name, l.about, letterArt('anim', id), () => useText('anim', id)))],
    ['Letter animators', 'For text: a change that runs through the letters. Every part can be set under Letter animators on the right.', letterMovers()],
    ['Living letters', 'For text: all the time.', Object.entries(SWINGS).map(([id, s]) => liveCard(s.name, s.about, letterArt('animLoop', id), () => useText('animLoop', id)))],
    ['With keyframes', 'Adds keyframes you can change one by one.', MOTIONS.map(([name, make]) => card(name, (ctx, w, h) => {
      ctx.strokeStyle = '#ffffff40'
      ctx.strokeRect(34, 16, w - 68, h - 32)
      ctx.strokeStyle = '#fff'
      ctx.lineWidth = 2
      const inset = name.includes('out') ? -8 : name.includes('in') ? 10 : 0,
        dx = name.includes('left') ? -14 : name.includes('right') ? 14 : 0
      ctx.strokeRect(34 + inset + dx, 16 + inset / 2, w - 68 - inset * 2, h - 32 - inset)
    }, () => applyMotion(make, name)))],
  ]
  const jump = el('div', '', 'seg jump')
  root.append(finder(root, 'Search animations'), jump, ...ownPresets(['moves'], false))
  for (const [name, note, cards] of parts) {
    const h = heading(name, note)
    root.append(h, grid(...cards))
    const b = el('button', name)
    b.onclick = () => h.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    jump.append(b)
  }
  root.append(button('Remove all animations of the selected item', () => {
    const t = target()
    if (!canMove(t)) return toast('Select a clip, a layer or text first')
    if (t.locked) return emit('error', 'This item is locked. Unlock it to edit.')
    t.change((look) => {
      for (const n of ['enter', 'leave', 'loop', 'anim', 'animLeave', 'animLoop']) delete look.s?.[n]
      delete look.a
    })
    toast('Animations removed')
  }))
}
/** The settings of all this on the right side. Which rows exist depends on `shape`, so choosing one rebuilds the panel. */
export const animShape = (look: Look | null | undefined) => ['enter', 'leave', 'loop', 'anim', 'animLeave', 'animLoop'].map((n) => +!!look?.s?.[n]).join('') + +!!LETTERS[look?.s?.anim ?? ''] + +!!LETTERS[look?.s?.animLeave ?? ''] + moverShape(look)
export function animPanel() {
  const t = target()
  if (!canMove(t)) return
  const s = t.look?.s ?? {},
    words = t instanceof CueTarget || (t instanceof LayerTarget && t.layer.gen === 'text'),
    letters = !!(LETTERS[s.anim ?? ''] || LETTERS[s.animLeave ?? ''])
  if (words)
    section(
      'Letters and words', ['anim', 'animLeave', 'animOrder', 'animLoop', 'animIn', 'animOut', 'animStep', 'animAmt', 'animLoopMs', 'animLoopAmt', 'reveal'],
      style('Come in', 'anim', ANIMS), style('Leave', 'animLeave', [['', 'Same as coming in'], ['none', 'None'], ...ANIMS.slice(1)]),
      !!s.anim && prop('animIn', 'In time', [0, 3000]), !!(s.anim || s.animLeave) && s.animLeave !== 'none' && prop('animOut', 'Out time', [0, 3000]),
      letters && style('Order', 'animOrder', ORDERS), letters && prop('animStep'), letters && prop('animAmt'),
      style('Keep moving', 'animLoop', swingNames()), !!s.animLoop && prop('animLoopMs', 'One round', [200, 5000]), !!s.animLoop && prop('animLoopAmt', 'Loop power'),
      prop('reveal'),
    )
  if (words) letterPanel()
  section(
    words ? 'Move the whole text' : 'Animation', ['enter', 'leave', 'loop', 'enterMs', 'leaveMs', 'moveAmt', 'loopMs', 'loopAmt'],
    style('Come in', 'enter', names(ENTER)), !!s.enter && prop('enterMs', 'In time', [0, 3000]),
    style('Leave', 'leave', names(ENTER)), !!s.leave && prop('leaveMs', 'Out time', [0, 3000]),
    !!(s.enter || s.leave) && prop('moveAmt'),
    style('Keep moving', 'loop', names(LOOP)), !!s.loop && prop('loopMs', 'One round', [100, 10000]), !!s.loop && prop('loopAmt', 'Loop power'),
  )
}
