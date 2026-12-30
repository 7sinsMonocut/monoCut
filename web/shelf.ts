// The left-hand library: ready-made things to add or apply with one click.
import { addLayer, extra } from './actions'
import { bin, fitting } from './bin'
import { emit, toast } from './bus'
import { askFiles, browse, button, el, picker } from './controls'
import { hides, why } from './device'
import { shelfTab } from './extensions'
import { shelf3d } from './shelf3d'
import { keepLut, luts, parseCube } from './fx'
import { BACKDROPS, backdropLayer } from './backdrop'
import { backdropArt, effectArt, finder, liveCard, transitionArt } from './gallery'
import { bounds } from './inspector'
import { addEffect, useStack } from './stack'
import { FINISHES, SHAKES } from './edits'
import { animations } from './animate'
import { avatarTab } from './characters'
import { craft, removeEffect, useEffect } from './craft'
import { recipes, type Recipe } from './recipe'
import { addPlugins, FILES as PLUGINS, usePlugin } from './plugins'
import { STYLES, styleCard } from './titles'
import { ownPresets, presetTools } from './presets'
import { hear as listen, quiet, soundCards } from './soundfx'
import { EFFECTS, stackOf } from './stylize'
import { HITS, hitLayers, WORLDS, worldLook } from './hits'
import { drawPoints } from './gizmo'
import { draw, moves } from './drawing'
import { DRAWINGS } from './drawings'
import { isPicture } from './draw'
import { addFile, freeLane, layerEnd, layers, type Layer } from './layers'
import { MOUTH, mouthArt } from './lips'
import { visualize, visualNames, WINDOW } from './visualize'
import { TRANSITIONS, type Key, type Look } from './look'
import { isFlow } from './flow'
import { change, onSettings } from './settings'
import { stored } from './nest'
import { sources } from './sources'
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
function texts() {
  root!.append(
    finder(root!, 'Search text styles'),
    ...ownPresets(['text', 'effects', 'moves', 'place'], true),
    el('small', 'With text selected, a style restyles it. Letter animations are under Animations.', 'shelf-note'),
    ...[...new Set(STYLES.map((s) => s.group))].flatMap((g) => [heading(g), grid(...STYLES.filter((s) => s.group === g).map(styleCard))]),
    heading('More'),
    Object.assign(button('Text as a layer', () => addLayer({ gen: 'text', name: 'Text', look: { v: { size: 80 }, s: { words: 'Your text', weight: '700' } } }, at())), { title: 'Can lie between pictures, follow a layer, and take masks, effects and blend modes' }),
    button('Edit all captions', () => emit('cmd', 'captions')),
    picker('Import SRT, VTT, ASS or LRC', '.srt,.vtt,.ass,.ssa,.lrc', async (files) => {
      for (const f of files) emit('subtitles', { name: f.name, text: await f.text() })
    }, true),
    picker('Add a font', '.ttf,.otf,.woff,.woff2', async (files) => {
      for (const f of files) {
        const id = crypto.randomUUID()
        await addFile(layers, f, 'font', 0, id)
        document.fonts.add(layers.library.get(id)!.face!)
      }
      emit('edit')
    }, true),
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
let sampled: HTMLCanvasElement | undefined
function sampleSheet(w: number, h: number) {
  sampled ??= el('canvas')
  sampled.width = Math.max(1, Math.round(w))
  sampled.height = Math.max(1, Math.round(h))
  return sampled.getContext('2d')!
}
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
    button('Draw by hand, frame by frame', () => emit('cmd', 'sketch')),
    heading('Drawings', 'Lines and colors that move. Every part can be changed under Drawing.'),
    grid(...DRAWINGS.map(([name, about, d, width]) => liveCard(name, about, (ctx, s) => {
      const own = draw(sampleSheet, d, moves(d.list) ? ((s * 1000) % 1900) : 0, (150 * d.box[2]) / Math.max(d.box[2], d.box[3] * 1.6), (150 * d.box[3]) / Math.max(d.box[2], d.box[3] * 1.6)), { width: w, height: h } = ctx.canvas, k = Math.min((w - 16) / own.w, (h - 12) / own.h)
      ctx.drawImage(own.image, (w - own.w * k) / 2, (h - own.h * k) / 2, own.w * k, own.h * k)
    }, () => addLayer({ gen: 'drawing', name, width, look: { d: structuredClone(d), v: { ratio: (d.box[3] / d.box[2]) * 100 } } }, at())))),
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
    }, true),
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
function applyLook(look: Look, name: string) {
  target().change((now) => {
    // A preset replaces earlier color and effect values but keeps layout and motion.
    for (const k of ['exposure', 'brightness', 'contrast', 'saturation', 'temperature', 'tint', 'hue', 'highlights', 'shadows', 'liftR', 'liftG', 'liftB', 'gammaR', 'gammaG', 'gammaB', 'gainR', 'gainG', 'gainB', 'blur', 'sharpen', 'glow', 'vignette', 'grain', 'pixelate', 'glitch', 'wave', 'split', 'splitX', 'splitY']) delete now.v?.[k]
    Object.assign((now.v ??= {}), look.v)
  })
  toast(name + (target() instanceof MasterTarget ? ' applied to the whole video' : ' applied'))
}
/** Entries of a registry under one heading for each group. */
function grouped<T extends { group: string }>(all: Record<string, T>, make: (id: string, e: T) => HTMLElement) {
  return [...new Set(Object.values(all).map((e) => e.group))].flatMap((name) => [heading(name), grid(...Object.entries(all).filter(([, e]) => e.group === name).map(([id, e]) => make(id, e)))])
}
export function addBackdrop(id: string) {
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
/** Something of your own in the library, with what can be done to it. */
function ownCard(r: Recipe, art: Parameters<typeof liveCard>[2], click: () => unknown) {
  const wrap = el('div', '', 'own-card'), tool = (sign: string, label: string, click: () => unknown) => {
    const b = el('button', sign, 'icon')
    Object.assign(b, { title: label, onclick: click })
    b.setAttribute('aria-label', label)
    return b
  }
  wrap.append(liveCard(r.name, r.about, art, click), ...(r.plug ? [] : [tool('✎', 'Change ' + r.name, () => craft(r))]), tool('×', 'Remove ' + r.name + ' from the library', () => removeEffect(r.id)))
  return wrap
}
const pluginPicker = () => picker('Import plug-ins…', PLUGINS.join(','), (files) => addPlugins(files), true)
function effects() {
  root!.append(
    finder(root!, 'Search effects'),
    ...ownPresets(['effects', 'color', 'place'], false),
    presetTools(),
    el('small', 'Added to the selected clip, layer or text, or to the whole video when nothing is selected. Change, reorder and animate them on the right.', 'shelf-note'),
    heading('Made by you', 'Put blocks together, let them move on the beat, and choose the sliders.'),
    button('Make an effect…', () => emit('cmd', 'craft'), true),
    pluginPicker(),
    el('small', 'Plug-ins that are shaders work here: ISF (.fs), DCTL of Resolve (.dctl), GL Transitions (.glsl) and Shadertoy code. Choose files that belong together at once.', 'shelf-note'),
    grid(...[...recipes.values()].filter((r) => EFFECTS[r.id] && !EFFECTS[r.id].inner && !EFFECTS[r.id].two).map((r) => ownCard(r, effectArt(r.id), () => (r.plug ? usePlugin(r.id) : useEffect(r.id))))),
    ...grouped(Object.fromEntries(Object.entries(EFFECTS).filter(([id, e]) => !e.inner && !recipes.has(id))), (id, e) => liveCard(e.name, e.about, effectArt(id), () => addEffect(id))),
    heading('Shakes', 'The clip is thrown in on the cut. Put one on every clip, or set “Again every” to the length of a beat.'),
    grid(...SHAKES.map(([name, about, look]) => liveCard(name, about, effectArt('hit', look), () => useStack(look, name)))),
    heading('Finishes', 'Several effects at once, ready for edits.'),
    grid(...FINISHES.map(([name, about, look]) => liveCard(name, about, effectArt('', look), () => useStack(look, name)))),
    heading('Color worlds', 'One light and one set of colors for all clips. Select nothing to color the whole video.'),
    grid(...WORLDS.map(([name, ...colors], i) => liveCard(name, 'Every brightness gets its own color', effectArt('world', worldLook(i)), () => {
      if (!stackOf(target().look).some((e) => e.id === 'world')) addEffect('world')
      const { fx: _, ...s } = worldLook(i).s!
      target().change((look) => (Object.assign((look.v ??= {}), worldLook(i).v), Object.assign((look.s ??= {}), s)))
    }))),
    heading('Hit frames', 'Single frames on the beat. Added at the playhead as adjustment layers.'),
    grid(...Object.entries(HITS).map(([id, [name, about, frames]]) => liveCard(name, about, (ctx, seconds) => {
      const looks = frames('#6fc4ff'), i = Math.floor(((seconds * 1.4) % 1) * 12)
      effectArt('', looks[seconds === 4 ? 0 : i] ?? { s: {} })(ctx, seconds)
    }, () => {
      const start = at(), made = hitLayers(id, start, undefined, 1000 / 24, freeLane(layers, false, start, start + 200))
      layers.tracks.push(...made)
      emit('edit')
      emit('select', { kind: 'layer', id: made[0].id })
      toast('The first frame of the hit lies on the playhead')
    }))),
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
    heading('Color tables'),
    picker('Add a .cube LUT', '.cube', async (files) => {
      for (const f of files) keepLut(parseCube(await f.text(), f.name))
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
  const use = (id: string) => clipOnly()?.change((look) => {
    ;(look.s ??= {}).trans = id
    // A camera move is quick by nature.
    if (isFlow(id)) (look.v ??= {}).transMs ??= 400
  }, 'trans'), own = [...recipes.values()].filter((r) => EFFECTS[r.id]?.two && !EFFECTS[r.id].inner)
  root!.append(
    heading('Transitions', 'Applied where the selected clip starts.'),
    finder(root!, 'Search transitions'),
    pluginPicker(),
    ...(own.length ? [heading('Your plug-ins'), grid(...own.map((r) => ownCard(r, transitionArt(r.id), () => use(r.id)))), heading('Built in')] : []),
    grid(...TRANSITIONS.filter(([id]) => !recipes.has(id) && !EFFECTS[id]?.two).map(([id, name]) => liveCard(name, '', transitionArt(id), () => use(id)))),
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
async function sounds(files: File[]) {
  try {
    for (const f of files) await addFile(layers, f, 'audio', at())
  } catch (e) {
    emit('error', String((e as Error)?.message ?? e))
  }
  if (files.length) emit('edit')
}
function audio() {
  const list = [...layers.library].filter(([id, item]) => item.kind === 'audio' && !id.startsWith('sfx-'))
  root!.append(
    heading('Sound', 'Added at the playhead on a free audio track.'),
    button('Import music or sound', async () => sounds(await browse('audio/*,video/*', true))),
    ...(fitting('video/*').length ? [button('Use the sound of a project video…', async () => sounds(await askFiles('Use the sound of…', 'video/*')))] : []),
    ...(hides('record') ? [] : [button('Record a voice-over', () => emit('cmd', 'record'))]),
  )
  for (const [id, item] of list) {
    const line = el('div', '', 'sound-row'),
      hear = el('button', '', 'hear'),
      add = el('button', item.file.name),
      drop = el('button', '×', 'icon')
    hear.title = 'Listen'
    hear.setAttribute('aria-label', 'Listen to ' + item.file.name)
    hear.onclick = () => listen(() => item.file, hear)
    add.title = 'Add at the playhead'
    add.onclick = () => {
      const start = at()
      addLayer({ assetId: id, to: item.duration, gain: 1, width: 50 }, start, item.duration)
    }
    drop.title = 'Remove from the project'
    drop.setAttribute('aria-label', 'Remove ' + item.file.name)
    drop.disabled = stored(layers).some((t) => t.assetId === id)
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
    ...(hides('stems') ? [] : [button('Separate voice and instruments', () => emit('cmd', 'stems'))]),
    button('Clean up a voice recording', () => emit('cmd', 'clean-sound')),
    ...(hides('revoice') ? [] : [button('Change the voice…', () => emit('cmd', 'revoice'))]),
    button('Lower music under speech', () => emit('cmd', 'duck')),
    button('Music for every scene…', () => emit('cmd', 'score')),
    button('Mark the beats', () => emit('cmd', 'beats')),
    button('Match loudness', () => emit('cmd', 'loudness')),
    button('Remove silent parts', () => emit('cmd', 'silence')),
    heading('Sound effects', 'Made by monoCut. Free to use, and each one can be changed after adding.'),
    finder(root!, 'Search sound effects'),
    ...ownPresets(['sound'], false),
    ...soundCards(),
  )
}
function tools() {
  const list: [string, string, string][] = [
    ['song', 'Music video', 'Song, lyrics and cover art become a finished lyric video.'],
    ['beatcut', 'Beat edit', 'A song and clips become a fast edit: every cut on the beat, every shot leads into the next.'],
    ['lips', 'Lip sync', 'Let a picture or a drawn mouth speak with a voice.'],
    ['compose', 'Song maker', 'Write a song, or remake one as lofi, piano, jazz and more.'],
    ['score', 'Music for every scene', 'Finds the scenes of your story and gives each one music that fits its mood.'],
    ['images', 'Make a picture', 'From your words, or change a picture or frame you have.'],
    ['portrait', 'A 3D character from a picture', 'One drawing becomes an avatar that speaks, blinks and moves.'],
    ['fill', 'Fill an area', 'Draw around something to remove it, put something there, or fill empty edges.'],
    ['react', 'Move with the music', 'The bass of the song moves the selected picture, text or layer.'],
    ['cutout', 'Remove the background', 'The character gets a layer of its own. Works on pictures and videos.'],
    ['world', 'Another world', 'The character of a clip stands in a new place, in one light with it, with snow or sparks around it.'],
    ['speech-captions', 'Captions from speech', 'Writes down what is said, in the right place on the timeline.'],
    ['clean-sound', 'Clean up a voice', 'Noise and hum go, every sentence is equally loud.'],
    ['revoice', 'Change the voice', 'The same words or song in another voice, also one of your own.'],
    ['stems', 'Separate voice and instruments', 'Voice, drums, bass and the rest on their own tracks.'],
    ['documentary', 'Documentary', 'A script, pictures and a voice become a film with names, places and chapters.'],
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
  const gone = list.filter(([name]) => hides(name))
  root!.append(
    ...list.filter((l) => !gone.includes(l)).map(([name, label, note]) => {
      const b = el('button', '', 'tool-row')
      b.append(el('b', label), el('small', note))
      b.onclick = () => emit('cmd', name)
      return b
    }),
  )
  if (!gone.length) return
  const more = el('details', '', 'elsewhere')
  more.append(el('summary', `${gone.length} more ${gone.length === 1 ? 'tool' : 'tools'} on other devices`))
  for (const reason of new Set(gone.map(([name]) => why(name)))) more.append(el('p', reason + ': ' + gone.filter(([name]) => why(name) === reason).map(([, label]) => label).join(', ') + '.'))
  more.append(button('Show everything', () => void change('interface.tools', 'all')))
  root!.append(more)
}
onSettings(() => {
  if (shown.startsWith('Tools') || shown.startsWith('Avatar')) shelf(shown.startsWith('Tools') ? 'Tools' : 'Avatar', true)
})
const TABS: Record<string, () => void> = { Text: texts, Shapes: shapes, '3D': () => shelf3d(root!, { card, grid, heading }), Avatar: () => avatarTab(root!), Backgrounds: backgrounds, Effects: effects, Animations: () => animations(root!), Transitions: transitions, Audio: audio, Tools: tools, Extensions: () => shelfTab(root!) }
export function shelf(tab: string, force = false) {
  bin()
  const now = document.querySelector<HTMLElement>('#shelf')
  if (!now || !TABS[tab]) {
    if (shown) quiet()
    root = null
    shown = ''
    return
  }
  // Only the sound list depends on project content. Sound effects have their own place.
  const key = tab + (tab === 'Audio' ? JSON.stringify([[...layers.library.keys()], layers.tracks.map((t) => t.assetId), [...sources.keys()]].map((l) => l.filter((id) => !id.startsWith('sfx-')))) : '') + luts.size
  if (!force && now === root && key === shown) return
  if (!shown.startsWith(tab)) quiet()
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
