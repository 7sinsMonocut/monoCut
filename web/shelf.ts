// The left-hand library: ready-made things to add or apply with one click.
import { addLayer, extra } from './actions'
import { emit, toast } from './bus'
import { button, el, picker } from './controls'
import { shelfTab } from './extensions'
import { shelf3d } from './shelf3d'
import { luts, parseCube } from './fx'
import { BACKDROPS, backdropLayer } from './backdrop'
import { backdropArt, effectArt, finder, liveCard } from './gallery'
import { bounds } from './inspector'
import { addEffect } from './stack'
import { EFFECTS } from './stylize'
import { drawPoints } from './gizmo'
import { isPicture } from './draw'
import { addFile, layerEnd, layers, type Layer } from './layers'
import { MOUTH, mouthArt } from './lips'
import { visualize, visualNames, WINDOW } from './visualize'
import { TRANSITIONS, type Key, type Look } from './look'
import { sourceAt, spanOf, warpOf } from './warp'
import { monitorTime, sequence } from './monitor'
import { ClipTarget, CueTarget, LayerTarget, MasterTarget, target } from './target'
import type { TextCue } from './project'

let root: HTMLElement | null = null
let shown = ''
const at = () => Math.round(monitorTime())
export function heading(text: string, note = '') {
  const h = el('div', '', 'shelf-title')
  h.append(el('h3', text))
  if (note) h.append(el('small', note))
  return h
}
export function grid(...nodes: HTMLElement[]) {
  const g = el('div', '', 'cards')
  g.append(...nodes)
  return g
}
export function card(label: string, art: (ctx: CanvasRenderingContext2D, w: number, h: number) => void, click: () => unknown, title = '') {
  const b = el('button', '', 'card'),
    c = el('canvas')
  c.width = 144
  c.height = 80
  art(c.getContext('2d')!, 144, 80)
  b.append(c, el('span', label))
  b.title = title || label
  b.onclick = () => void Promise.resolve(click()).catch((e) => emit('error', String(e?.message ?? e)))
  return b
}

// --- Text ------------------------------------------------------------------
type TextStyle = [string, 'title' | 'subtitle', Partial<TextCue>, Look]
const TEXTS: TextStyle[] = [
  ['Clean title', 'title', { fontSize: 64, outline: false }, { s: { weight: '700', anim: 'fade' } }],
  ['Big and bold', 'title', { fontSize: 92, outline: false }, { v: { spacing: -2 }, s: { weight: '900', upper: '1', anim: 'pop' } }],
  ['Wide caps', 'title', { fontSize: 38, outline: false }, { v: { spacing: 34 }, s: { weight: '500', upper: '1', anim: 'fade' } }],
  ['Typewriter', 'title', { fontSize: 44, outline: false, fontFamily: 'monospace' }, { v: { animIn: 1500 }, s: { weight: '500', anim: 'type' } }],
  ['Name strip', 'title', { fontSize: 34, positionX: 8, positionY: 78, alignment: 'left', background: true, outline: false }, { v: { boxPad: 34, boxRadius: 12, boxOpacity: 88 }, s: { weight: '600', anim: 'slide-right' } }],
  ['Serif quote', 'title', { fontSize: 50, outline: false, fontFamily: 'serif', maxWidth: 70 }, { v: { leading: 140 }, s: { weight: '400', italic: '1', anim: 'words', } }],
  ['Glow', 'title', { fontSize: 72, outline: false }, { v: { textGlow: 60 }, s: { weight: '700', anim: 'zoom' } }],
  ['Caption', 'subtitle', { fontSize: 32 }, { s: { weight: '600' } }],
  ['Boxed caption', 'subtitle', { fontSize: 30, background: true, outline: false }, { v: { boxPad: 26, boxRadius: 20 }, s: { weight: '600' } }],
  ['Short-video caption', 'subtitle', { fontSize: 54, positionY: 70, maxWidth: 80 }, { v: { outlineW: 22 }, s: { weight: '900', upper: '1', anim: 'pop' } }],
]
function addText([name, kind, fields, look]: TextStyle) {
  const start = at()
  const cue: TextCue = {
    id: 'cue-' + crypto.randomUUID(), text: kind === 'title' ? 'Your title' : 'Your caption', startMs: start, endMs: start + 4000, kind,
    fontSize: 32, fontFamily: 'sans-serif', positionX: 50, positionY: kind === 'title' ? 45 : 84, maxWidth: 90, alignment: 'center', color: '#ffffff',
    outline: true, background: false, ...fields, look: structuredClone(look),
  }
  const t = target()
  // With text selected, a style card restyles it instead.
  if (t instanceof CueTarget) {
    const { id, text, startMs, endMs, positionX, positionY, color } = t.cue
    emit('cue', { cue: { ...cue, id, text, startMs, endMs, positionX, positionY, color } })
    return toast(name + ' applied')
  }
  emit('cue', { cue })
}
function texts() {
  root!.append(
    heading('Add text', 'With text selected, a style restyles it.'),
    grid(...TEXTS.map((s) => card(s[0], (ctx, w, h) => {
      ctx.fillStyle = '#fff'
      ctx.textAlign = 'center'
      const big = Math.min(26, (s[2].fontSize ?? 32) * 0.34)
      ctx.font = `${s[3].s?.italic ? 'italic ' : ''}${s[3].s?.weight ?? 600} ${big}px ${s[2].fontFamily ?? 'sans-serif'}`
      if ('letterSpacing' in ctx) ctx.letterSpacing = ((s[3].v?.spacing ?? 0) * big) / 130 + 'px'
      const word = s[3].s?.upper ? 'TITLE' : 'Title'
      if (s[2].background) {
        const m = ctx.measureText(word).width
        ctx.fillStyle = '#000'
        ctx.beginPath()
        ctx.roundRect(w / 2 - m / 2 - 8, h / 2 - big * 0.8, m + 16, big * 1.6, 4)
        ctx.fill()
        ctx.fillStyle = '#fff'
      }
      ctx.fillText(word, w / 2, h / 2 + big * 0.35)
    }, () => addText(s)))),
    heading('Captions'),
    button('Edit all captions', () => emit('cmd', 'captions')),
    picker('Import SRT, VTT, ASS or LRC', '.srt,.vtt,.ass,.ssa,.lrc', async (files) => {
      for (const f of files) emit('subtitles', { name: f.name, text: await f.text() })
    }),
    picker('Add a font', '.ttf,.otf,.woff,.woff2', async (files) => {
      for (const f of files) {
        const id = crypto.randomUUID()
        await addFile(layers, f, 'font', 0, id)
        document.fonts.add(layers.library.get(id)!.face!)
      }
      emit('edit')
    }),
  )
}

// --- Shapes ----------------------------------------------------------------
const SHAPES: [string, Partial<Layer>][] = [
  ['Rectangle', { gen: 'rect', width: 40, look: { v: { ratio: 56 } } }],
  ['Rounded', { gen: 'rect', width: 40, look: { v: { ratio: 40, radius: 50 } } }],
  ['Circle', { gen: 'ellipse', width: 25 }],
  ['Triangle', { gen: 'polygon', width: 25, look: { v: { sides: 3 } } }],
  ['Hexagon', { gen: 'polygon', width: 25, look: { v: { sides: 6 } } }],
  ['Star', { gen: 'star', width: 28 }],
  ['Heart', { gen: 'heart', width: 25 }],
  ['Line', { gen: 'line', width: 50, look: { v: { strokeW: 4, ratio: 2 } } }],
  ['Arrow', { gen: 'arrow', width: 30, look: { v: { ratio: 45 } } }],
  ['Ring', { gen: 'ellipse', width: 25, look: { s: { fill: '' }, v: { strokeW: 8 } } }],
  ['Frame', { gen: 'rect', width: 92, look: { s: { fill: '' }, v: { strokeW: 5, ratio: 52 } } }],
  ['Gradient', { gen: 'rect', width: 100, look: { s: { fill: '#2b2b33', fill2: '#000000' }, v: { ratio: 56.25 } } }],
]
async function drawShape() {
  const start = at()
  const made = await drawPoints('Click points on the preview. Click the first point or press Enter to finish.')
  if (made.length < 2) return
  const { x, y, w, h, list } = bounds(made),
    seq = sequence()
  addLayer(
    {
      gen: 'path', x: ((x + w / 2) / seq.width) * 100, y: ((y + h / 2) / seq.height) * 100, width: Math.max(1, Math.min(400, (w / seq.width) * 100)),
      look: { p: list, v: { strokeW: 5, ratio: Math.min(1000, Math.max(0.1, (h / w) * 100)) } },
    },
    start,
  )
}
function sample(ctx: CanvasRenderingContext2D, w: number, h: number, gen: string, look?: Look) {
  ctx.translate(w / 2, h / 2)
  ctx.fillStyle = look?.s?.fill === '' ? 'transparent' : look?.s?.fill2 !== undefined ? '#55555f' : '#e7e7e9'
  ctx.strokeStyle = '#e7e7e9'
  ctx.lineWidth = 4
  ctx.beginPath()
  const r = 26
  if (gen === 'rect') ctx.roundRect(-38, -20, 76, 40, look?.v?.radius ? 14 : 0)
  else if (gen === 'ellipse') ctx.arc(0, 0, r, 0, 7)
  else if (gen === 'line') ctx.rect(-40, -1, 80, 2)
  else if (gen === 'arrow') [[-36, -7], [6, -7], [6, -20], [36, 0], [6, 20], [6, 7], [-36, 7]].forEach(([x, y]) => ctx.lineTo(x, y))
  else if (gen === 'heart') {
    ctx.moveTo(0, 24)
    ctx.bezierCurveTo(-44, -4, -20, -34, 0, -12)
    ctx.bezierCurveTo(20, -34, 44, -4, 0, 24)
  } else {
    const n = gen === 'star' ? 10 : (look?.v?.sides ?? 5)
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 - Math.PI / 2,
        q = gen === 'star' && i % 2 ? r * 0.45 : r
      ctx.lineTo(Math.cos(a) * q, Math.sin(a) * q)
    }
  }
  ctx.closePath()
  ctx.fill()
  if (look?.s?.fill === '') ctx.stroke()
}
function shapes() {
  root!.append(
    heading('Shapes', 'Added at the playhead on a free overlay track.'),
    grid(...SHAPES.map(([name, f]) => card(name, (ctx, w, h) => sample(ctx, w, h, f.gen!, f.look), () => addLayer({ ...structuredClone(f), name }, at())))),
    button('Draw a shape', drawShape),
    heading('Sound pictures', 'Drawn from the sound of the whole video. Place, color and stack them like any other layer.'),
    grid(...visualNames().map(([id, name]) => card(name, (ctx, w, h) => {
      // A steady test tone mix, so every style shows its own shape.
      const d = Float32Array.from({ length: WINDOW }, (_, i) => [70, 160, 340, 900, 2400].reduce((n, hz, k) => n + Math.sin((i * hz * Math.PI) / 24000) * (0.5 - k * 0.07), 0) * 0.5)
      const c = el('canvas')
      c.width = w
      c.height = h
      visualize(c.getContext('2d')!, d, 0, id)
      ctx.drawImage(c, 0, 0)
    }, () => addLayer({ gen: 'sound', name, width: 100, look: { s: { sound: id }, v: { ratio: (sequence().height / sequence().width) * 100 } } }, 0, Math.max(5000, sequence().total))))),
    heading('Faces', 'A mouth that speaks with a voice. A picture can speak as well: select it and choose Lip sync.'),
    grid(card('Mouth', mouthArt, () => addLayer({ ...structuredClone(MOUTH), name: 'Mouth' }, at()), 'Follows a voice with Lip sync')),
    button('Lip sync…', () => emit('cmd', 'lips')),
    heading('Special layers'),
    grid(
      card('Adjustment', (ctx, w, h) => {
        for (let i = 0; i < 6; i++) {
          ctx.fillStyle = `rgb(${40 + i * 34},${40 + i * 34},${42 + i * 34})`
          ctx.fillRect(20 + ((w - 40) / 6) * i, 20, (w - 40) / 6 + 1, h - 40)
        }
      }, () => addLayer({ gen: 'adjust', width: 100, name: 'Adjustment' }, at()), 'Color and effects for everything below it'),
      card('Motion parent', (ctx, w, h) => {
        ctx.strokeStyle = '#e7e7e9'
        ctx.setLineDash([5, 5])
        ctx.strokeRect(42, 16, w - 84, h - 32)
      }, () => addLayer({ gen: 'null', width: 20, name: 'Motion parent' }, at()), 'Invisible. Other layers can follow its movement.'),
    ),
    picker('Add a picture or video on top', 'image/*,video/*', async (files) => {
      for (const f of files) {
        const layer = await addFile(layers, f, 'overlay', at())
        emit('edit')
        if (layer) emit('select', { kind: 'layer', id: layer.id })
      }
    }),
  )
}

// --- Effects ---------------------------------------------------------------
const LOOKS: [string, Look, string][] = [
  ['Mono', { v: { saturation: 0, contrast: 112 } }, 'grayscale(1) contrast(1.12)'],
  ['Noir', { v: { saturation: 0, contrast: 150, vignette: 55, grain: 22, shadows: -20 } }, 'grayscale(1) contrast(1.6) brightness(.85)'],
  ['Warm film', { v: { temperature: 24, saturation: 92, contrast: 106, grain: 14, vignette: 22, shadows: 12 } }, 'sepia(.35) contrast(1.05)'],
  ['Cold night', { v: { temperature: -38, exposure: -0.35, saturation: 78, contrast: 112 } }, 'hue-rotate(20deg) saturate(.7) brightness(.75)'],
  ['Faded', { v: { contrast: 84, saturation: 72, liftR: 8, liftG: 8, liftB: 10 } }, 'contrast(.75) saturate(.7) brightness(1.1)'],
  ['Punch', { v: { contrast: 122, saturation: 126, sharpen: 25 } }, 'contrast(1.3) saturate(1.5)'],
  ['Teal and orange', { v: { liftB: 14, liftR: -10, gainR: 12, gainB: -12, contrast: 108 } }, 'sepia(.25) saturate(1.5) hue-rotate(-8deg)'],
  ['Dream', { v: { glow: 55, contrast: 92, exposure: 0.15 } }, 'blur(1px) brightness(1.2)'],
  ['Old tape', { v: { glitch: 26, grain: 40, saturation: 74, vignette: 30 } }, 'saturate(.7) contrast(1.1)'],
  ['Glitch', { v: { glitch: 65 } }, 'hue-rotate(60deg)'],
  ['3D glasses', { v: { split: 60, splitX: 25 } }, 'hue-rotate(-20deg)'],
  ['Pixels', { v: { pixelate: 28 } }, 'none'],
  ['Soft focus', { v: { blur: 6 } }, 'blur(2px)'],
]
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
function applyLook(look: Look, name: string) {
  target().change((now) => {
    // A preset replaces earlier color and effect values but keeps layout and motion.
    for (const k of ['exposure', 'brightness', 'contrast', 'saturation', 'temperature', 'tint', 'hue', 'highlights', 'shadows', 'liftR', 'liftG', 'liftB', 'gammaR', 'gammaG', 'gammaB', 'gainR', 'gainG', 'gainB', 'blur', 'sharpen', 'glow', 'vignette', 'grain', 'pixelate', 'glitch', 'wave', 'split', 'splitX', 'splitY']) delete now.v?.[k]
    Object.assign((now.v ??= {}), look.v)
  })
  toast(name + (target() instanceof MasterTarget ? ' applied to the whole video' : ' applied'))
}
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
/** Entries of a registry under one heading for each group. */
function grouped<T extends { group: string }>(all: Record<string, T>, make: (id: string, e: T) => HTMLElement) {
  return [...new Set(Object.values(all).map((e) => e.group))].flatMap((name) => [heading(name), grid(...Object.entries(all).filter(([, e]) => e.group === name).map(([id, e]) => make(id, e)))])
}
function addBackdrop(id: string) {
  const b = BACKDROPS[id],
    seq = sequence(),
    start = at(),
    length = Math.max(5000, seq.total - start),
    row = layers.tracks.filter((t) => !t.panel && isPicture(layers, t))
  // A background belongs under the other layers.
  if (!b.over && row.some((t) => !(t.lane ?? 0) && t.start < start + length && layerEnd(t) > start)) for (const t of row) t.lane = Math.min(62, (t.lane ?? 0) + 1)
  addLayer(backdropLayer(id, (seq.height / seq.width) * 100), start, length)
  if (b.over) return
  if (seq.total > start) toast('It covers the main track. Tick "See-through" or lower its opacity to mix them.')
}
function backgrounds() {
  root!.append(
    finder(root!, 'Search backgrounds'),
    el('small', 'Drawn by monoCut, so they fit any size and never repeat. Colors, amount, size and speed are on the right.', 'shelf-note'),
    ...grouped(BACKDROPS, (id, b) => liveCard(b.name, '', backdropArt(backdropLayer(id, 56.25).look!), () => addBackdrop(id))),
  )
}
function effects() {
  root!.append(
    finder(root!, 'Search effects'),
    el('small', 'Added to the selected clip, layer or text, or to the whole video when nothing is selected. Change, reorder and animate them on the right.', 'shelf-note'),
    ...grouped(EFFECTS, (id, e) => liveCard(e.name, e.about, effectArt(id), () => addEffect(id))),
    heading('Looks', 'Color and finish in one click.'),
    grid(...LOOKS.map(([name, look, css]) => {
      const c = card(name, (ctx, w, h) => {
        const g = ctx.createLinearGradient(0, 0, w, h)
        g.addColorStop(0, '#5a6a84')
        g.addColorStop(0.5, '#c9a184')
        g.addColorStop(1, '#2f3a34')
        ctx.fillStyle = g
        ctx.fillRect(0, 0, w, h)
        ctx.fillStyle = '#f3e3cf'
        ctx.beginPath()
        ctx.arc(w * 0.68, h * 0.38, 13, 0, 7)
        ctx.fill()
      }, () => applyLook(look, name))
      c.querySelector('canvas')!.style.filter = css
      return c
    })),
    button('Clear color and effects', () => applyLook({ v: {} }, 'Neutral look')),
    heading('Motion', 'Adds keyframes you can adjust later.'),
    grid(...MOTIONS.map(([name, make]) => card(name, (ctx, w, h) => {
      ctx.strokeStyle = '#ffffff40'
      ctx.strokeRect(34, 16, w - 68, h - 32)
      ctx.strokeStyle = '#fff'
      ctx.lineWidth = 2
      const inset = name.includes('out') ? -8 : name.includes('in') ? 10 : 0,
        dx = name.includes('left') ? -14 : name.includes('right') ? 14 : 0
      ctx.strokeRect(34 + inset + dx, 16 + inset / 2, w - 68 - inset * 2, h - 32 - inset)
    }, () => applyMotion(make, name)))),
    heading('Color tables'),
    picker('Add a .cube LUT', '.cube', async (files) => {
      for (const f of files) luts.set(crypto.randomUUID(), parseCube(await f.text(), f.name))
      emit('edit')
      shelf('Effects', true)
    }),
    ...[...luts].map(([id, l]) => button(l.name, () => target().setText('lut', id))),
  )
}

// --- Transitions -----------------------------------------------------------
function transitions() {
  const clipOnly = () => {
    const t = target()
    if (t instanceof ClipTarget) return t
    toast('Select a clip on the main track first')
  }
  root!.append(
    heading('Transitions', 'Applied where the selected clip starts.'),
    grid(...TRANSITIONS.map(([id, name]) => card(name, (ctx, w, h) => {
      ctx.fillStyle = '#4a4a54'
      ctx.fillRect(0, 0, w, h)
      ctx.fillStyle = '#e7e7e9'
      const kind = id.split('-')
      if (id === 'iris') ctx.arc(w / 2, h / 2, 24, 0, 7)
      else if (id === 'clock') {
        ctx.moveTo(w / 2, h / 2)
        ctx.arc(w / 2, h / 2, 90, -Math.PI / 2, 0.6)
      } else if (id === 'blinds') for (let i = 0; i < 6; i++) ctx.rect(i * 24, 0, 11, h)
      else if (kind[1] === 'left') ctx.rect(w / 2, 0, w / 2, h)
      else if (kind[1] === 'right') ctx.rect(0, 0, w / 2, h)
      else if (kind[1] === 'up') ctx.rect(0, h / 2, w, h / 2)
      else if (kind[1] === 'down') ctx.rect(0, 0, w, h / 2)
      else if (id) {
        const g = ctx.createLinearGradient(0, 0, w, 0)
        g.addColorStop(0, id === 'white' ? '#fff' : id === 'black' ? '#000' : '#4a4a54')
        g.addColorStop(1, '#e7e7e9')
        ctx.fillStyle = g
        ctx.rect(0, 0, w, h)
      } else ctx.rect(w / 2, 0, w / 2, h)
      ctx.fill()
    }, () => clipOnly()?.setText('trans', id)))),
    button('Use the selected clip’s transition on every cut', () => {
      const t = clipOnly()
      if (!t) return
      const trans = t.text('trans'),
        ms = t.get('transMs')
      for (const [i, c] of sequence().clips.entries())
        if (i) new ClipTarget(c).change((look) => ((look.s ??= {}).trans = trans, (look.v ??= {}).transMs = ms), 'trans-all')
      toast(trans ? 'Transition added to every cut' : 'Transitions removed')
    }),
  )
}

// --- Audio -----------------------------------------------------------------
let playing: HTMLAudioElement | undefined
function hush() {
  if (playing) {
    playing.pause()
    URL.revokeObjectURL(playing.src)
  }
  playing = undefined
}
function audio() {
  const list = [...layers.library].filter(([, item]) => item.kind === 'audio')
  root!.append(
    heading('Sound', 'Added at the playhead on a free audio track.'),
    picker('Import music or sound', 'audio/*,video/*', async (files) => {
      for (const f of files) await addFile(layers, f, 'audio', at())
      emit('edit')
    }),
    button('Record a voice-over', () => emit('cmd', 'record')),
  )
  for (const [id, item] of list) {
    const line = el('div', '', 'sound-row'),
      hear = el('button', '▶', 'icon'),
      add = el('button', item.file.name),
      drop = el('button', '×', 'icon')
    hear.title = 'Listen'
    hear.setAttribute('aria-label', 'Listen to ' + item.file.name)
    hear.onclick = () => {
      const was = playing && hear.textContent === '■'
      hush()
      for (const b of root!.querySelectorAll('.sound-row .icon:first-child')) b.textContent = '▶'
      if (was) return
      playing = new Audio(URL.createObjectURL(item.file))
      playing.onended = () => (hear.textContent = '▶')
      hear.textContent = '■'
      void playing.play()
    }
    add.title = 'Add at the playhead'
    add.onclick = () => {
      const start = at()
      addLayer({ assetId: id, to: item.duration, gain: 1, width: 50 }, start, item.duration)
    }
    drop.title = 'Remove from the project'
    drop.setAttribute('aria-label', 'Remove ' + item.file.name)
    drop.disabled = layers.tracks.some((t) => t.assetId === id)
    drop.onclick = () => {
      layers.library.delete(id)
      emit('edit')
      shelf('Audio', true)
    }
    line.append(hear, add, drop)
    root!.append(line)
  }
  root!.append(
    heading('Make it sit right'),
    button('Separate voice and instruments', () => emit('cmd', 'stems')),
    button('Lower music under speech', () => emit('cmd', 'duck')),
    button('Mark the beats', () => emit('cmd', 'beats')),
    button('Match loudness', () => emit('cmd', 'loudness')),
    button('Remove silent parts', () => emit('cmd', 'silence')),
  )
}
function tools() {
  const list: [string, string, string][] = [
    ['song', 'Music video', 'Song, lyrics and cover art become a finished lyric video.'],
    ['lips', 'Lip sync', 'Let a picture or a drawn mouth speak with a voice.'],
    ['compose', 'Song maker', 'Write a song, or remake one as lofi, piano, jazz and more.'],
    ['images', 'Make a picture', 'From your words, or change a picture or frame you have.'],
    ['fill', 'Fill an area', 'Draw around something to remove it, put something there, or fill empty edges.'],
    ['react', 'Move with the music', 'The bass of the song moves the selected picture, text or layer.'],
    ['cutout', 'Remove the background', 'The character gets a layer of its own. Works on pictures and videos.'],
    ['stems', 'Separate voice and instruments', 'Voice, drums, bass and the rest on their own tracks.'],
    ['recap', 'Manga recap', 'Pages to panels to narration to an editable video.'],
    ['thumbnail', 'Thumbnail', 'A 1280 × 720 picture from this frame with your title.'],
    ['silence', 'Remove silent parts', 'Cut pauses out of the selected clip.'],
    ['scenes', 'Find scene changes', 'Split a long clip where the picture changes.'],
    ['slow-motion', 'Smooth slow motion', 'Slower without stutter: the missing frames are made for you.'],
    ['speed-dialog', 'Speed and length', 'Exact speed or length, forwards or backwards.'],
    ['reverse', 'Play backwards', 'The selected clip, layer or sound.'],
    ['freeze', 'Freeze frame', 'Hold the current picture for two seconds.'],
    ['record', 'Voice-over', 'Record your microphone while the video plays.'],
    ['scopes', 'Color scopes', 'Waveform, RGB parade and vectorscope.'],
    ['check-file', 'Check a finished file', 'Loudness, silence, black and frozen pictures.'],
    ['studio', 'Studio', 'Local speech tools, recipes and caption styles.'],
  ]
  root!.append(
    ...list.map(([name, label, note]) => {
      const b = el('button', '', 'tool-row')
      b.append(el('b', label), el('small', note))
      b.onclick = () => emit('cmd', name)
      return b
    }),
  )
}
const TABS: Record<string, () => void> = { Text: texts, Shapes: shapes, '3D': () => shelf3d(root!, { card, grid, heading }), Backgrounds: backgrounds, Effects: effects, Transitions: transitions, Audio: audio, Tools: tools, Extensions: () => shelfTab(root!) }
export function shelf(tab: string, force = false) {
  const now = document.querySelector<HTMLElement>('#shelf')
  if (!now || !TABS[tab]) {
    if (shown) hush()
    root = null
    shown = ''
    return
  }
  // Only the sound list depends on project content.
  const key = tab + (tab === 'Audio' ? JSON.stringify([...layers.library.keys(), layers.tracks.map((t) => t.assetId)]) : '') + luts.size
  if (!force && now === root && key === shown) return
  if (!shown.startsWith(tab)) hush()
  root = now
  shown = key
  root.replaceChildren()
  TABS[tab]()
}

/** Record the microphone while the timeline plays, then place it where it started. */
let recorder: MediaRecorder | undefined
extra.record = async () => {
  if (recorder) return recorder.stop()
  if (!navigator.mediaDevices?.getUserMedia || !('MediaRecorder' in window)) throw Error('Recording is not available in this browser.')
  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
  } catch {
    throw Error('Allow the microphone to record a voice-over.')
  }
  const start = at(),
    parts: Blob[] = []
  recorder = new MediaRecorder(stream)
  recorder.ondataavailable = (e) => parts.push(e.data)
  recorder.onstop = async () => {
    for (const t of stream.getTracks()) t.stop()
    const type = recorder!.mimeType
    recorder = undefined
    bar.remove()
    emit('cmd', 'shuttle-stop')
    try {
      const ext = type.includes('mp4') ? 'm4a' : 'webm'
      const layer = await addFile(layers, new File([new Blob(parts, { type })], `Voice-over.${ext}`, { type }), 'audio', start)
      emit('edit')
      if (layer) emit('select', { kind: 'layer', id: layer.id })
    } catch (e) {
      emit('error', 'The recording could not be read. ' + String(e))
    }
  }
  const bar = el('div', '', 'recording')
  bar.append(el('i'), el('span', 'Recording. Use headphones so the video is not recorded too.'), button('Stop', () => recorder?.stop(), true))
  document.body.append(bar)
  recorder.start()
  emit('cmd', 'shuttle-on')
}
