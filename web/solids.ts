// Shapes of solid objects. Every one fits a box one unit wide around the origin; text has letters a quarter unit high.
import {
  BoxGeometry, BufferGeometry, CapsuleGeometry, ConeGeometry, CylinderGeometry, ExtrudeGeometry, IcosahedronGeometry, Path, PlaneGeometry, Shape, SphereGeometry, TorusGeometry, Vector2,
} from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { areas, outlines, simple, type Loop } from './trace'

export interface Solid {
  mesh: string
  /** Height and thickness compared to the width. */
  tall: number
  deep: number
  bevel: number
  words: string
  font: string
}
/** Letters of any font as filled areas, in units of the letter height. */
export function letters(words: string, font: string): { outer: Loop; holes: Loop[] }[] {
  const size = 150,
    canvas = document.createElement('canvas'),
    lines = words.split('\n').slice(0, 20)
  let ctx = canvas.getContext('2d')!
  const style = () => {
    ctx.font = `700 ${size}px ${font || 'sans-serif'}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = '#fff'
  }
  style()
  const wide = Math.max(...lines.map((l) => ctx.measureText(l).width), 1)
  // Very long lines are drawn smaller, which only costs detail.
  const k = Math.min(1, 6000 / wide)
  canvas.width = Math.ceil(wide * k + size * k)
  canvas.height = Math.ceil(lines.length * size * 1.25 * k + size * 0.5 * k)
  ctx = canvas.getContext('2d', { willReadFrequently: true })!
  style()
  ctx.setTransform(k, 0, 0, k, canvas.width / 2, canvas.height / 2)
  lines.forEach((l, i) => ctx.fillText(l, 0, (i - (lines.length - 1) / 2) * size * 1.25))
  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height)
  const alpha = new Uint8Array(width * height)
  for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3]
  const loops = outlines(alpha, width, height)
    .map((l) => simple(l, 0.3))
    .filter((l) => l.length > 2)
    .map((l) => l.map(([x, y]): [number, number] => [(x + 0.5 - width / 2) / k / size, -(y + 0.5 - height / 2) / k / size]))
  return areas(loops)
}
const shapeOf = ({ outer, holes }: { outer: Loop; holes: Loop[] }) => {
  const s = new Shape(outer.map(([x, y]) => new Vector2(x, y)))
  s.holes.push(...holes.map((h) => new Path(h.map(([x, y]) => new Vector2(x, y)))))
  return s
}
function extrude(shapes: Shape[], bevel: number, size: number) {
  const edge = (bevel / 100) * size * 0.12
  const g = new ExtrudeGeometry(shapes, { depth: 1, bevelEnabled: edge > 0, bevelSize: edge, bevelOffset: -edge * 0.5, bevelThickness: 0.12, bevelSegments: 4, curveSegments: 48 })
  // The thickness with its bevel is one unit, and the caller scales it.
  g.translate(0, 0, -0.5)
  g.scale(1, 1, edge > 0 ? 1 / 1.24 : 1)
  return toCreasedNormals(g, 0.7)
}
const star = (points: number, inner: number) => {
  const s = new Shape()
  for (let i = 0; i < points * 2; i++) {
    const a = (i * Math.PI) / points + Math.PI / 2,
      r = i % 2 ? 0.5 * inner : 0.5
    s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r)
  }
  return s
}
const heart = () => {
  const s = new Shape()
  s.moveTo(0, -0.45)
  s.bezierCurveTo(-0.9, 0.1, -0.42, 0.72, 0, 0.27)
  s.bezierCurveTo(0.42, 0.72, 0.9, 0.1, 0, -0.45)
  return s
}
/** `solidScale` stretches the result to the wished proportions. */
export function solid(o: Solid): BufferGeometry {
  const { tall, deep, bevel } = o
  switch (o.mesh) {
    case 'sphere': return new SphereGeometry(0.5, 64, 40)
    case 'cylinder': return new CylinderGeometry(0.5, 0.5, 1, 72)
    case 'cone': return new ConeGeometry(0.5, 1, 72)
    case 'pyramid': return new ConeGeometry(Math.SQRT1_2, 1, 4, 1).rotateY(Math.PI / 4).toNonIndexed()
    case 'torus': return new TorusGeometry(0.36, 0.14, 32, 96)
    case 'gem': return new IcosahedronGeometry(0.5, 0)
    case 'capsule': return new CapsuleGeometry(0.25, 0.5, 16, 48)
    case 'plane':
    case 'floor': return new PlaneGeometry(1, 1)
    case 'star': return extrude([star(5, 0.45)], bevel, 1)
    case 'heart': return extrude([heart()], bevel, 1)
    case 'text': return extrude(letters(o.words || ' ', o.font).map(shapeOf), bevel, 0.4)
    default:
      // A rounded box keeps even edges only when it is built in its real proportions.
      return bevel > 0 ? new RoundedBoxGeometry(1, tall, deep, 5, (Math.min(1, tall, deep) / 2) * (bevel / 100)) : new BoxGeometry(1, 1, 1)
  }
}
export function solidScale(s: Solid): [number, number, number] {
  if (s.mesh === 'text') return [0.25, 0.25 * s.tall, 0.0625 * s.deep]
  if (s.mesh === 'plane' || s.mesh === 'floor') return [1, s.tall, 1]
  if ((s.mesh === 'cube' || !s.mesh) && s.bevel > 0) return [1, 1, 1]
  return [1, s.tall, s.deep]
}
/** Two objects with the same key look the same. */
export const solidKey = (o: Solid) =>
  JSON.stringify([o.mesh, o.bevel, o.mesh === 'text' ? [o.words, o.font] : 0, (o.mesh === 'cube' || !o.mesh) && o.bevel > 0 ? [o.tall.toFixed(3), o.deep.toFixed(3)] : 0])
