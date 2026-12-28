// The 3D tab of the library: objects, text, cameras, lights and ready-made camera moves.
import { addLayer, extra } from './actions'
import { emit, toast } from './bus'
import { button, picker } from './controls'
import { Quaternion, Vector3 } from 'three'
import { drawOrder, findClip } from './draw'
import { addFile, layerEnd, layers, primaryVisible, type Layer } from './layers'
import { SOLIDS, type Key, type Look } from './look'
import { dress } from './characters'
import { isModelFile, MODEL_FILES } from './models'
import { monitorTime, sequence } from './monitor'
import { space, type Item } from './scene'
import type { card as Card, grid as Grid, heading as Heading } from './shelf'
import { active, inSpace, orbit, pose, tallness } from './space'
import { ClipTarget, CueTarget, LayerTarget, target } from './target'
import { addCamera } from './workshop'

const at = () => Math.round(monitorTime())
const COLORS: Record<string, string> = { cube: '#4d8dff', sphere: '#ff6b81', cylinder: '#ffb347', cone: '#7bd88f', torus: '#b38bff', pyramid: '#ffd166', gem: '#57d4d0', capsule: '#ff8fab', plane: '#c9ced6', star: '#ffd43b', heart: '#ff4d6d', text: '#f1f3f5', floor: '#8a929c' }
const START: Record<string, { width: number; look: Look; y?: number }> = {
  text: { width: 60, look: { s: { words: '3D text' }, v: { bevel: 25 } } },
  floor: { width: 200, y: 75, look: { v: { tilt: -90, ratio: 100 } } },
  plane: { width: 40, look: { v: { ratio: 60 } } },
  star: { width: 24, look: { v: { deep: 25, bevel: 30 } } },
  heart: { width: 24, look: { v: { deep: 30, bevel: 60 } } },
  cube: { width: 20, look: { v: { bevel: 12 } } },
}
export function addSolid(mesh: string) {
  const { look, width, y } = START[mesh] ?? { look: {}, width: 20, y: 50 }
  const turned: Record<string, number> = ['cube', 'pyramid', 'gem', 'torus'].includes(mesh) ? { turn: 30, tilt: 18 } : {}
  return addLayer({ gen: 'solid', name: SOLIDS.find((s) => s[0] === mesh)![1], width, y: y ?? 50, look: { ...look, v: { ...turned, ...look.v }, s: { mesh, fill: COLORS[mesh], ...look.s } } }, at())
}
/** A small picture of the real object. */
function portrait(ctx: CanvasRenderingContext2D, w: number, h: number, mesh: string) {
  const three = space()
  if (!three) return
  const { look } = START[mesh] ?? { look: {} as Look },
    v = { bevel: 0, deep: 100, ...look.v } as Record<string, number>,
    get = (n: string, d = 0) => ({ turn: mesh === 'text' ? -20 : 30, tilt: mesh === 'floor' ? -60 : 20 })[n] ?? d,
    tall = tallness(50, w / h),
    item: Item = {
      id: 'card-' + mesh, place: pose(get, w / h), wide: mesh === 'text' ? 230 : mesh === 'floor' ? 100 : 62, tall: 1, alpha: 1, add: false, time: 0, color: COLORS[mesh], metal: 0, rough: 0.35, shine: 0, finish: '', lit: true,
      solid: { mesh: mesh === 'floor' ? 'plane' : mesh, tall: 1, deep: v.deep / 100, bevel: v.bevel, words: '3D', font: 'sans-serif' }, copies: { count: 1, step: [0, 0, 0], turn: 0 },
    }
  const seen = three.draw([item], [], { matrix: orbit(new Vector3(), new Quaternion(), 100 / tall), tall, focus: 100, aperture: 0, haze: 0, hazeColor: '#000000' }, w * 2, h * 2, 1)
  ctx.drawImage(seen, 0, 0, w, h)
}

// --- Camera moves ----------------------------------------------------------------------------------
type Move = Record<string, [number, number]>
const MOVES: [string, Move, string, Record<string, number>?][] = [
  ['Push in', { dist: [115, 70] }, 'The camera comes closer'],
  ['Pull out', { dist: [70, 115] }, 'The camera moves away'],
  ['Swing around', { turn: [-32, 32] }, 'From one side to the other'],
  ['Full circle', { turn: [0, 360] }, 'Once around everything'],
  ['Crane up', { tilt: [-4, -38], dist: [90, 125] }, 'Rises and looks down'],
  ['From below', { tilt: [30, 0], dist: [75, 100] }, 'Starts low and rises'],
  ['Dolly zoom', { lens: [105, 20] }, 'The subject keeps its size while the background stretches away'],
  ['Fly through', { z: [-120, 260], dist: [70, 70] }, 'Forward, past the layers in front'],
  ['Slide past', { x: [32, 68] }, 'Sideways, so near things move faster'],
  ['Pull focus', { focus: [55, 100] }, 'From blurred to sharp', { aperture: 45 }],
  ['Hand-held', {}, 'The small movements of a held camera', { shake: 40 }],
  ['Dutch roll', { rotation: [-14, 10], dist: [90, 78] }, 'Leans while it comes closer'],
]
function moveCamera([name, move, , fixed]: (typeof MOVES)[number]) {
  const t = target()
  const camera = t instanceof LayerTarget && t.layer.gen === 'camera' ? t.layer : (active(layers, monitorTime(), 'camera')[0] ?? addCamera())
  // Over the clip under the playhead, or the whole length of the camera.
  const seq = sequence(),
    clip = seq.clips[findClip(seq.clips, monitorTime())],
    from = Math.max(camera.start, clip?.at ?? 0) - camera.start + camera.from,
    to = Math.min(layerEnd(camera), clip ? clip.at + clip.dur : Infinity) - camera.start + camera.from
  const held = new LayerTarget(camera)
  held.change((look) => {
    for (const [n, v] of Object.entries(fixed ?? {})) (delete look.k?.[n], ((look.v ??= {})[n] = v))
    for (const [n, [a, b]] of Object.entries(move)) {
      const e: Key['e'] = n === 'turn' && Math.abs(b - a) >= 360 ? 'linear' : 'smooth',
        kept = (look.k?.[n] ?? []).filter((k) => k.t < from - 8 || k.t > to + 8)
      ;(look.k ??= {})[n] = [...kept, { t: Math.round(from), v: a, e }, { t: Math.max(Math.round(from) + 1, Math.round(to) - 1), v: b, e }].sort((x, y) => x.t - y.t)
    }
  })
  emit('select', { kind: 'layer', id: camera.id })
  const any = layers.tracks.some((l) => inSpace(layers, l)) || seq.clips.some((c) => c.look?.s?.space) || seq.cues.some((c) => c.look?.s?.space)
  toast(any ? name + ' added to the camera' : name + ' added. Put a clip, layer or text in 3D to see it.')
}
function sketch(ctx: CanvasRenderingContext2D, w: number, h: number, move: Move, fixed?: Record<string, number>) {
  // Three cards in depth, seen where the move starts (faint) and where it ends.
  const boxes = [[-34, 30, 120], [22, 34, 40], [0, 26, -30]]
  for (const end of [0, 1]) {
    const v = (n: string, d: number) => move[n]?.[end] ?? d
    const turn = (Math.min(40, v('turn', 0) % 360 || (move.turn && end ? 40 : 0)) * Math.PI) / 180,
      tilt = (v('tilt', 0) * Math.PI) / 180,
      far = v('dist', 100) * 1.6 * (v('lens', 50) / 50),
      zoom = far
    ctx.save()
    ctx.translate(w / 2, h / 2)
    ctx.rotate((-v('rotation', 0) * Math.PI) / 180 + (fixed?.shake && end ? 0.09 : 0))
    ctx.strokeStyle = end ? '#e7e7e9' : '#8a8a9466'
    ctx.lineWidth = end ? 2 : 1.4
    if (fixed?.aperture && !end) ctx.filter = 'blur(2px)'
    for (const [x, s, z] of boxes) {
      ctx.beginPath()
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const px = x + a * s * 0.8 - (v('x', 50) - 50) * 2, py = b * s * 0.55, pz = z - v('z', 0) * 0.22,
          rx = px * Math.cos(turn) + pz * Math.sin(turn), rz = -px * Math.sin(turn) + pz * Math.cos(turn),
          ry = py * Math.cos(tilt) + rz * Math.sin(tilt), rz2 = -py * Math.sin(tilt) + rz * Math.cos(tilt),
          k = (zoom / Math.max(12, far * (move.dist ? 1 : 1) + rz2)) * (move.dist ? 100 / v('dist', 100) : 1) * 0.72
        ctx.lineTo(rx * k, ry * k)
      }
      ctx.closePath()
      ctx.stroke()
    }
    ctx.restore()
  }
}

// --- Commands --------------------------------------------------------------------------------------
extra['add-camera'] = () => void addCamera()
extra['add-light'] = () => void addLight('point')
function addLight(lamp: string) {
  const name = { sun: 'Sun', spot: 'Spotlight' }[lamp] ?? 'Lamp'
  const place: Partial<Layer> = lamp === 'sun' ? { x: 20, y: 0 } : { x: 28, y: 12 }
  return addLayer({ gen: 'light', name, width: 10, ...place, look: { s: { lamp }, v: { z: -70, ...(lamp === 'point' ? {} : { turn: -32, tilt: -32 }), ...(lamp === 'spot' ? { power: 160 } : {}) } } }, 0, Math.max(5000, sequence().total))
}
extra.stand = () => {
  const t = target()
  if (t instanceof LayerTarget && (t.layer.gen === 'solid' || layers.library.get(t.layer.assetId)?.kind === 'model')) return toast('This is always in 3D')
  if (!(t instanceof ClipTarget || t instanceof CueTarget || t instanceof LayerTarget) || (t instanceof LayerTarget && ['camera', 'light', 'adjust', 'null'].includes(t.layer.gen ?? ''))) return toast('Select a clip, picture, shape or text first')
  const on = t.text('space') === '1'
  t.setText('space', on ? '' : '1')
  toast(on ? 'Flat again' : 'Stands in 3D now')
}
/** Put flat layers one behind the other without changing how the frame looks from the front. */
extra.spread = () => {
  const ms = monitorTime(),
    seq = sequence(),
    clip = primaryVisible(layers) ? seq.clips[findClip(seq.clips, ms)] : undefined
  const flat = [
    ...(clip ? [new ClipTarget(clip)] : []),
    ...drawOrder(layers, ms).filter((l) => l.gen !== 'solid' && l.gen !== 'null' && l.gen !== 'camera' && l.gen !== 'light' && l.gen !== 'adjust' && layers.library.get(l.assetId)?.kind !== 'model').map((l) => new LayerTarget(l)),
  ].filter((t) => !t.locked && !t.keyed('scale') && !t.keyed('x') && !t.keyed('y'))
  if (flat.length < 2) throw Error('Place at least two pictures over each other at the playhead first, for example a character over a background.')
  const D = 100 / tallness(50, seq.width / seq.height)
  flat.forEach((t, i) => {
    // The top one stays, everything under it moves back.
    const z = Math.round(((flat.length - 1 - i) / (flat.length - 1)) * 120),
      k = (D + z) / (D + t.get('z')),
      round = (n: number) => Math.round(n * 1000) / 1000
    if (t instanceof LayerTarget) t.patch({ width: Math.min(400, round(t.layer.width * k)) }, 'spread')
    t.change((look) => {
      ;(look.s ??= {}).space = '1'
      const v = (look.v ??= {})
      v.z = z
      if (t instanceof ClipTarget) v.scale = round(t.get('scale') * k)
    }, 'spread')
    t.setAll({ x: round(50 + (t.get('x') - 50) * k), y: round(50 + (t.get('y') - 50) * k) }, 'spread')
  })
  toast(flat.length + ' layers spread in depth. A camera move now shows it.')
}
export async function addModels(files: File[]) {
  for (const f of files.filter(isModelFile)) {
    const layer = await addFile(layers, f, 'model', at())
    if (layer) dress(layer)
    emit('edit')
    if (layer) emit('select', { kind: 'layer', id: layer.id })
  }
}
export function shelf3d(root: HTMLElement, { card, grid, heading }: { card: typeof Card; grid: typeof Grid; heading: typeof Heading }) {
  root.append(
    heading('Objects', 'Real 3D. Turn, light, copy and animate them.'),
    grid(...SOLIDS.map(([mesh, name]) => card(name, (ctx, w, h) => portrait(ctx, w, h, mesh), () => addSolid(mesh), mesh === 'floor' ? 'Invisible, but it catches the shadows' : name))),
    picker('Add a 3D file (GLB, OBJ, STL)', MODEL_FILES, (files) => void addModels(files).catch((e) => emit('error', String(e?.message ?? e))), true),
    heading('Pictures and text in 3D'),
    button('Selected item in 3D on or off', () => emit('cmd', 'stand')),
    button('Spread the layers in depth', () => emit('cmd', 'spread')),
    heading('Camera moves', 'Keyframes over the clip at the playhead. Moves add up.'),
    grid(...MOVES.map((m) => card(m[0], (ctx, w, h) => sketch(ctx, w, h, m[1], m[3]), () => moveCamera(m), m[2]))),
    button('Add a camera', () => void addCamera()),
    heading('Lights', 'Without one, a soft studio light is used.'),
    grid(...(['point', 'spot', 'sun'] as const).map((lamp) => card({ point: 'Lamp', spot: 'Spotlight', sun: 'Sun' }[lamp], (ctx, w, h) => {
      const g = lamp === 'spot' ? ctx.createLinearGradient(0, 0, 0, h) : ctx.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, lamp === 'sun' ? 60 : 34)
      g.addColorStop(0, '#fff6dc')
      g.addColorStop(1, '#fff6dc00')
      ctx.fillStyle = g
      ctx.beginPath()
      if (lamp === 'spot') [[w / 2 - 6, 4], [w / 2 + 6, 4], [w / 2 + 40, h], [w / 2 - 40, h]].forEach(([x, y]) => ctx.lineTo(x, y))
      else ctx.rect(0, 0, w, h)
      ctx.fill()
    }, () => addLight(lamp)))),
  )
}
