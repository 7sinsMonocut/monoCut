// Where things are in 3D: positions, parents and the camera, as plain maths shared by the picture,
// the handles and the tests. World units are percent of the frame height, with the middle of the
// frame at zero, X to the right, Y up and Z towards the viewer. At depth zero, seen without a
// camera layer, everything has exactly the size and place it has in 2D.
import { Euler, Matrix4, Quaternion, Vector3 } from 'three'
import { isVisible, layerEnd, type Layer, type Layers } from './layers'
import { text, value, type Look } from './look'
import { moveAt, type Pose } from './moves'
import { sourceAt } from './warp'

const RAD = Math.PI / 180
export const layerTime = (t: Layer, ms: number) => sourceAt(t, ms - t.start)
/** What the animations of a layer do at a moment. */
export const layerPose = (t: Layer, ms: number) => moveAt(t.look, ms - t.start, layerEnd(t) - t.start, (n) => value(t.look, n, layerTime(t, ms)))
/** Settings of one item at one moment. */
export type Read = (name: string, base?: number) => number
export const reader = (look: Look | null | undefined, t: number): Read => (name, base) => value(look, name, t, base)
export const isModel = (data: Layers, t: Layer) => data.library.get(t.assetId)?.kind === 'model'
export const isSolid = (data: Layers, t: Layer) => t.gen === 'solid' || isModel(data, t)
/** Whether an item is drawn by the 3D renderer. */
export const inSpace = (data: Layers, t: Layer) => isSolid(data, t) || (text(t.look, 'space') === '1' && !['adjust', 'null', 'camera', 'light'].includes(t.gen ?? ''))

/** The reader of an item whose animations move it as well. */
export const posed = (get: Read, move: Pose | undefined): Read => (move ? (name, base) => get(name, base) + (name === 'x' ? move.x * 100 : name === 'y' ? move.y * 100 : name === 'rotation' ? move.turn : 0) : get)
/** Position and turn, without size. */
export function pose(get: Read, ratio: number, x = 50, y = 50, scale = 1) {
  return new Matrix4().compose(
    new Vector3((get('x', x) - 50) * ratio, 50 - get('y', y), -get('z')),
    new Quaternion().setFromEuler(new Euler(get('tilt') * RAD, get('turn') * RAD, -get('rotation') * RAD, 'YXZ')),
    new Vector3(scale, scale, scale),
  )
}
/** Everything the parents of a layer do to it. */
export function parents(data: Layers, t: Layer, ms: number, ratio: number) {
  const out = new Matrix4(),
    seen = new Set([t.id])
  let up = text(t.look, 'parent')
  while (up && !seen.has(up)) {
    seen.add(up)
    const p = data.tracks.find((x) => x.id === up)
    if (!p) break
    const move = layerPose(p, ms),
      get = posed(reader(p.look, layerTime(p, ms)), move)
    out.premultiply(pose(get, ratio, p.x, p.y, (get('scale') / 100) * Math.max(0.001, Math.abs(move?.h ?? 1))))
    up = text(p.look, 'parent')
  }
  return out
}
/** The place of a layer in the world, without its size. */
export function placeOf(data: Layers, t: Layer, ms: number, ratio: number) {
  return parents(data, t, ms, ratio).multiply(pose(posed(reader(t.look, layerTime(t, ms)), layerPose(t, ms)), ratio, t.x, t.y))
}

export interface View {
  /** World to camera is the inverse of this. */
  matrix: Matrix4
  /** Height of the view at distance one. */
  tall: number
  /** Distance to what is sharp. */
  focus: number
  aperture: number
  haze: number
  hazeColor: string
}
/** Height of the picture at distance one for a lens on 36 mm film, which lies along the longer side. */
export const tallness = (lens: number, ratio: number) => 36 / lens / Math.max(1, ratio)
export const active = (data: Layers, ms: number, gen: string) =>
  data.tracks.filter((t) => t.gen === gen && !t.panel && ms >= t.start && ms < layerEnd(t) && isVisible(data, t)).sort((a, b) => (b.lane ?? 0) - (a.lane ?? 0))
/** An orbiting camera: a point it looks at, two angles and a distance. */
export function orbit(target: Vector3, turn: Quaternion, distance: number) {
  return new Matrix4().compose(target.clone().add(new Vector3(0, 0, distance).applyQuaternion(turn)), turn, new Vector3(1, 1, 1))
}
/** The camera of this moment: the topmost camera layer, or one that sees the frame as it is in 2D. */
export function cameraOf(data: Layers, ms: number, ratio: number): View {
  const t = active(data, ms, 'camera')[0]
  if (!t) {
    const tall = tallness(50, ratio)
    return { matrix: orbit(new Vector3(), new Quaternion(), 100 / tall), tall, focus: 100 / tall, aperture: 0, haze: 0, hazeColor: '#000000' }
  }
  return cameraView(data, t, ms, ratio)
}
export function cameraView(data: Layers, t: Layer, ms: number, ratio: number): View {
  const get = reader(t.look, layerTime(t, ms)),
    tall = tallness(get('lens'), ratio),
    // 100 % is where depth zero fills the frame with this lens.
    distance = ((100 / tall) * get('dist')) / 100,
    place = placeOf(data, t, ms, ratio),
    target = new Vector3(),
    turn = new Quaternion()
  place.decompose(target, turn, new Vector3())
  const aim = text(t.look, 'aim'),
    at = aim && aim !== t.id ? data.tracks.find((x) => x.id === aim) : undefined
  if (at) target.setFromMatrixPosition(placeOf(data, at, ms, ratio))
  const matrix = orbit(target, turn, distance)
  const shake = get('shake')
  if (shake > 0) {
    const s = (ms - t.start) / 1000,
      wave = (a: number, b: number, c: number) => Math.sin(s * a + c) * 0.6 + Math.sin(s * b + c * 2.3) * 0.4,
      size = shake / 100
    matrix.multiply(new Matrix4().compose(
      new Vector3(wave(2.1, 5.3, 0) * size * 4, wave(2.7, 6.1, 1.7) * size * 4, 0),
      new Quaternion().setFromEuler(new Euler(wave(1.9, 4.7, 3.1) * size * 0.035, wave(2.3, 5.9, 4.4) * size * 0.035, wave(1.3, 3.7, 5.2) * size * 0.03)),
      new Vector3(1, 1, 1),
    ))
  }
  return { matrix, tall, focus: (distance * get('focus')) / 100, aperture: get('aperture'), haze: get('haze'), hazeColor: text(t.look, 'fill', '#000000') || '#000000' }
}
/** A world point in frame pixels, with its distance. Undefined behind the camera. */
export function project(view: View, p: Vector3, W: number, H: number): [number, number, number] | undefined {
  const v = p.clone().applyMatrix4(view.matrix.clone().invert())
  if (v.z > -0.1) return
  const k = H / view.tall / -v.z
  return [W / 2 + v.x * k, H / 2 - v.y * k, -v.z]
}
/** Corners of a box around the origin of a place. */
export function corners(place: Matrix4, size: [number, number, number]) {
  const out: Vector3[] = []
  for (const x of [-0.5, 0.5]) for (const y of [-0.5, 0.5]) for (const z of size[2] ? [-0.5, 0.5] : [0]) out.push(new Vector3(x * size[0], y * size[1], z * size[2]).applyMatrix4(place))
  return out
}
