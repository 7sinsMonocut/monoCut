// Another world: the character of a shot leaves its picture and stands somewhere else, in the same light as that place.
// And things that fly through a cut. What both make are normal layers.
import { addSource, extra } from './actions'
import { backdropLayer, BACKDROPS, drawBackdrop } from './backdrop'
import { fitting } from './bin'
import { emit, toast } from './bus'
import { button, check, el, picker, select } from './controls'
import { cutAlone } from './cutout'
import { throughLens, trail } from './enter'
import { liveCard } from './gallery'
import { WORLDS, worldLook } from './hits'
import { sheet } from './jobs'
import { freeLane, isImage, layerEnd, layers, STILL_MS, type Layer } from './layers'
import { layer } from './layouts'
import { value, type Look } from './look'
import { sequence } from './monitor'
import { ClipTarget, LayerTarget, target } from './target'

const AIR: [string, string][] = [['', 'Nothing'], ['snow', 'Snow'], ['embers', 'Sparks'], ['petals', 'Cherry petals'], ['leaves', 'Autumn leaves'], ['rain', 'Rain'], ['dust', 'Floating dust']]
const MOVES: [string, string][] = [['in', 'Slowly closer'], ['out', 'Slowly away'], ['left', 'To the left'], ['right', 'To the right'], ['', 'Still']]
const wish = { place: 'stars' as string | File, colors: 2, air: 'snow', mist: true, move: 'in' }
/** Zoom and shift at the start and the end, for something near and for something far away. */
export function pace(move: string, near: boolean): { scale: [number, number]; x: [number, number] } {
  const zoom = near ? 14 : 6, side = near ? 5 : 2, room = near ? 104 : 112
  if (move === 'in') return { scale: [room, room + zoom], x: [50, 50] }
  if (move === 'out') return { scale: [room + zoom, room], x: [50, 50] }
  if (move === 'left' || move === 'right') return { scale: [room + zoom * 0.6, room + zoom * 0.6], x: move === 'left' ? [50 + side / 2, 50 - side / 2] : [50 - side / 2, 50 + side / 2] }
  return { scale: [room, room], x: [50, 50] }
}
function moving(look: Look, move: string, near: boolean, from: number, to: number) {
  const { scale, x } = pace(move, near), put = (name: string, [a, b]: [number, number], by = 1) => ((look.k ??= {})[name] = [{ t: Math.round(from), v: a * by, e: 'linear' }, { t: Math.round(to), v: b * by, e: 'linear' }])
  put('scale', scale, near ? value(look, 'scale', from) / 100 : 1)
  if (x[0] !== x[1]) put('x', x)
}
/** The character that lies over a clip, when it was cut out before. */
const over = (at: number) => layers.tracks.find((x) => !x.panel && !x.gen && Math.abs(x.start - at) < 60 && (x.look?.s?.cut || x.name === 'Subject'))

extra.world = async (c, files) => {
  const t = target()
  if (!(t instanceof ClipTarget)) return emit('error', 'Select the clip whose character goes to another place.')
  if (t.locked) return emit('error', 'This item is locked. Unlock it to edit.')
  const clip = structuredClone(t.clip)
  let go = false
  // Pictures of this project first, small, so that the list is there at once.
  const small = new Map<File, ImageBitmap>(), held = fitting('image/*').map((h) => h.file).slice(0, 24)
  await Promise.all(held.map(async (f) => { const art = await createImageBitmap(f, { resizeWidth: 320, resizeQuality: 'medium' }).catch(() => undefined); if (art) small.set(f, art) }))
  if (wish.place instanceof File && !small.has(wish.place)) wish.place = held[0] ?? 'stars'
  await sheet('Another world', (body, close) => {
    const places = el('div', '', 'cards'), mark = () => { for (const b of places.children) b.setAttribute('aria-pressed', String((b as HTMLElement & { is: unknown }).is === wish.place)) }
    const put = (is: string | File, name: string, paint: (ctx: CanvasRenderingContext2D) => void) => {
      const b = liveCard(name, 'The new place', paint, () => ((wish.place = is), mark()))
      places.append(Object.assign(b, { is }))
    }
    const show = () => {
      places.replaceChildren()
      for (const file of small.keys()) put(file, file.name.replace(/\.[^.]+$/, ''), (ctx) => {
        const art = small.get(file), w = ctx.canvas.width, h = ctx.canvas.height
        if (!art) return
        const k = Math.max(w / art.width, h / art.height)
        ctx.drawImage(art, (w - art.width * k) / 2, (h - art.height * k) / 2, art.width * k, art.height * k)
      })
      for (const [id, b] of Object.entries(BACKDROPS)) if (!b.over) put(id, b.name, (ctx) => {
        const { width: w, height: h } = ctx.canvas, art = drawBackdrop(backdropLayer(id, (h / w) * 100).look, 4000, w, h)
        if (art) ctx.drawImage(art, 0, 0, w, h)
      })
      mark()
    }
    show()
    body.append(
      el('p', 'The character is cut out of the clip and stands in a new place. Both get the same light, so they belong together.'),
      places,
      picker('Use a picture…', 'image/*', async ([file]) => {
        if (!small.has(file)) small.set(file, await createImageBitmap(file, { resizeWidth: 320, resizeQuality: 'medium' }))
        wish.place = file
        show()
      }),
      button('Paint a new place…', () => (close(), emit('cmd', 'images'))),
      select('Colors', String(wish.colors), [['', 'As they are'], ...WORLDS.map(([name], i): [string, string] => [String(i), name])], (v) => (wish.colors = v === '' ? -1 : +v)),
      select('In the air', wish.air, AIR, (v) => (wish.air = v)),
      select('Camera', wish.move, MOVES, (v) => (wish.move = v)),
      check('Mist over the ground', wish.mist, (v) => (wish.mist = v)),
      button('Take it there', () => ((go = true), close()), true),
    )
  }, true)
  if (!go) return
  let sub = over(clip.at)
  if (!sub) {
    await cutAlone(c, files)
    sub = over(clip.at)
  }
  if (!sub) return
  const seq = sequence(), now = seq.clips.find((x) => Math.abs(x.at - clip.at) < 60)
  if (!now) return
  const at = Math.round(now.at), dur = Math.round(now.dur), ratio = (seq.height / seq.width) * 100, isVideo = (x: Layer) => !x.panel && (!!x.gen || layers.library.get(x.assetId)?.kind === 'overlay'),
    kept = Object.fromEntries(Object.entries({ trans: clip.look?.s?.trans, transInk: clip.look?.s?.transInk }).filter(([, v]) => v)) as Record<string, string>,
    numbers = Object.fromEntries(['transMs', 'transPower', 'transGlow', 'focusX', 'focusY'].flatMap((n) => (clip.look?.v?.[n] !== undefined ? [[n, clip.look.v[n]]] : [])))
  // A second visit replaces the first one.
  const parts = [...Object.values(BACKDROPS).map((b) => b.name), 'In the air, behind', 'In the air, in front', 'Mist'], before = layers.tracks.filter((x) => x.gen && Math.abs(x.start - at) < 60 && (parts.includes(x.name ?? '') || x.name?.startsWith('Color world: ')) && Math.abs(layerEnd(x) - at - dur) < 60)
  const again = !!sub.look?.v?.wrap && !!sub.look.s?.fx?.split(',').includes('rim')
  if (before.length) layers.tracks.splice(0, layers.tracks.length, ...layers.tracks.filter((x) => !before.includes(x)))
  // The character: light on its edges from the lamp behind it and from the place itself.
  const own = (sub.look ??= {}), ink = wish.colors < 0 ? '#cfe2ff' : WORLDS[wish.colors][3]
  Object.assign((own.v ??= {}), { wrap: 95, wrapSize: 30, fxRimWay: -90, fxRimPower: 150, fxRimWidth: 2, fxRimDeep: 14 })
  Object.assign((own.s ??= {}), { shot: '1', fxRimInk: ink, fx: [...new Set([...(own.s?.fx ?? '').split(',').filter(Boolean), 'rim'])].join(',') })
  if (!again) moving(own, wish.move, true, sub.from, sub.to)
  // The clip had the sound, and its place is taken by a picture.
  if (!clip.muted) sub.gain ||= 1
  // One floor lower is free for what is behind the character.
  for (const x of layers.tracks) if (x !== sub && isVideo(x) && x.start < at + dur && layerEnd(x) > at) x.lane = Math.min(62, (x.lane ?? 0) + 2)
  sub.lane = Math.max(2, sub.lane ?? 0)
  const add = (o: Partial<Layer>, lane?: number) => {
    const made = layer({ start: at, to: dur, ...o })
    made.lane = lane ?? layers.tracks.reduce((n, x) => (isVideo(x) && x.start < at + dur && layerEnd(x) > at ? Math.max(n, (x.lane ?? 0) + 1) : n), 0)
    layers.tracks.push(made)
  }
  const back: Look = { v: { ...numbers, blur: 2 }, s: { ...kept, fit: 'cover' }, k: {} }
  if (wish.place instanceof File) {
    // Same part and same speed as before, so nothing after it moves.
    const span = Math.max(1, Math.round(now.to - now.from))
    moving(back, wish.move, false, 0, span)
    if (now.look?.k?.speed) back.k!.speed = now.look.k.speed.map((k) => ({ ...k, t: Math.round(k.t - now.from) }))
    await addSource(wish.place, { replace: now.id, length: Math.max(span, isImage(wish.place) ? 100 : 0), swap: { speed: now.speed, look: back } })
  } else {
    const look = structuredClone(backdropLayer(wish.place, ratio).look!)
    moving(look, wish.move, false, 0, dur)
    look.s!.shot = '1'
    add({ gen: 'scene', name: BACKDROPS[wish.place].name, look }, 0)
    emit('clip', { id: now.id, look: { ...now.look, v: { ...now.look?.v, opacity: 0 } } })
  }
  const air = (name: string, many: number, size: number, speed: number, opacity: number, lane?: number) => {
    const { look } = structuredClone(backdropLayer(wish.air, ratio))
    Object.assign(look!.v!, { sceneMany: many, sceneSize: size, sceneSpeed: speed, sceneSoft: 40 })
    Object.assign(look!.s!, { shot: '1', clear: '1', ...(wish.air === 'embers' ? { blend: 'lighter', fill2: ink, strokeColor: ink } : {}) })
    add({ gen: 'scene', name, opacity, look }, lane)
  }
  if (wish.air) air('In the air, behind', 16, 80, 130, 0.6, 1)
  if (wish.mist) {
    const { look } = structuredClone(backdropLayer('fog', ratio / 2))
    add({ gen: 'scene', name: 'Mist', y: 88, opacity: 0.6, look: { v: { ...look!.v, sceneMany: 60, sceneSoft: 70, maskX: 50, maskY: 62, maskW: 130, maskH: 60, maskFeather: 60 }, s: { ...look!.s, clear: '1', shot: '1', mask: 'ellipse', fill2: ink, strokeColor: ink } } })
  }
  if (wish.air) air('In the air, in front', 7, 300, 260, 0.5)
  if (wish.colors >= 0) {
    const look = worldLook(wish.colors, 90)
    Object.assign(look.v!, { fxWorldLift: 24, fxWorldOwn: look.v!.fxWorldOwn + 12, fxWorldDeep: look.v!.fxWorldDeep - 15, fxDreamPower: 46, fxDreamReach: 6, fxDreamHaze: 8 })
    Object.assign(look.s!, { fx: 'world,dream', fxDreamInk: WORLDS[wish.colors][4] })
    add({ gen: 'adjust', name: 'Color world: ' + WORLDS[wish.colors][0], look })
  }
  layers.videoTracks = Math.max(layers.videoTracks ?? 2, ...layers.tracks.filter(isVideo).map((x) => (x.lane ?? 0) + 2))
  emit('edit')
  emit('select', { kind: 'layer', id: sub.id })
  toast('The character stands in its new world. Every part is a layer you can move and change.')
}

/** The layer to send through a cut, or a message. */
function flying(): Layer | undefined {
  const t = target()
  if (t instanceof LayerTarget && (t.layer.gen !== 'adjust')) return layers.tracks.find((x) => x.id === t.id)
  emit('error', 'Select a layer first, such as a cut-out object.')
}
extra.through = () => {
  const own = flying()
  if (!own) return
  const cuts = sequence().clips.map((c) => c.at).filter((at) => at > 0), next = cuts.find((at) => at > own.start + 150)
  if (next === undefined) return emit('error', 'There is no cut after the start of this layer.')
  // A picture can simply stay longer. A video ends where it ends.
  const still = !!own.gen || !!layers.library.get(own.assetId)?.image
  if (layerEnd(own) < next + 300 && still) own.to = Math.min(own.from + STILL_MS, Math.round(own.from + (next + 700 - own.start) * (own.speed ?? 1)))
  const inside = cuts.filter((at) => at > own.start + 150 && at < layerEnd(own) - 150)
  if (!inside.length) return emit('error', 'This layer ends before the next cut. Make it longer first.')
  own.look = throughLens(own, inside)
  delete own.look.s?.shot
  own.lane = freeLane({ ...layers, tracks: layers.tracks.filter((x) => x !== own) }, false, own.start, layerEnd(own))
  own.lane = layers.tracks.reduce((n, x) => (x !== own && x.gen !== 'adjust' && !x.panel && (x.gen || layers.library.get(x.assetId)?.kind === 'overlay') && x.start < layerEnd(own) && layerEnd(x) > own.start ? Math.max(n, (x.lane ?? 0) + 1) : n), own.lane)
  for (const x of layers.tracks) if (x !== own && x.gen === 'adjust' && !x.panel && (x.lane ?? 0) <= own.lane && x.start < layerEnd(own) && layerEnd(x) > own.start) x.lane = own.lane + 1
  emit('edit')
  emit('select', { kind: 'layer', id: own.id })
  toast(inside.length > 1 ? `It flies through ${inside.length} cuts` : 'It flies into the lens and comes out of it in the next shot')
}
extra.trail = () => {
  const own = flying()
  if (!own) return
  const late = trail(own)
  layers.tracks.splice(layers.tracks.indexOf(own), 0, ...late)
  emit('edit')
  emit('select', { kind: 'layer', id: own.id })
  toast('Three faint copies follow it')
}
