// Real hair: tens of thousands of ribbons, each as thin as a hair and always facing the camera.
// The way light runs along hair is after Marschner and others, "Light Scattering from Human Hair Fibers".
import { BufferAttribute, BufferGeometry, Color, CustomBlending, DoubleSide, Matrix3, Matrix4, MeshDepthMaterial, MeshPhysicalMaterial, OneFactor, RGBADepthPacking, Vector3, ZeroFactor, type IUniform } from 'three'
import type { Shape } from './person'
import { chances } from './relief'

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
/** Where hair grows, on the resting body, in millimetres. 0 to 1. */
export function scalp(x: number, y: number, z: number) {
  if (y < 1490) return 0
  const a = Math.abs(x),
    // From the front the edge is an arch. Behind the temples everything above the ear has hair.
    arch = 1612 + 56 * Math.max(0, 1 - (a / 67) ** 2.5) ** 0.42,
    face = smooth(38, 54, z)
  let m = 1 - face + face * smooth(-3, 5, y - arch)
  // The ear stays free.
  if (y < 1618 && z > -4 && z < 54) m *= y > 1614 ? 1 : z > 47 && y > 1575 ? 0.8 : smooth(6, -4, z)
  if (z >= 54 && y < 1600) m = 0
  return m * smooth(1492, 1512, y + (z < 0 ? 0 : -14))
}
/** What hair may not enter: how far the head reaches in every direction, and the neck and shoulders below. */
class Solid {
  private head = new Float32Array(72 * 48)
  private neck = new Float32Array(72 * 64)
  private mid = 0.022
  constructor(p: Shape) {
    const { head, neck, mid } = this, { all, groups } = p.data.meta, tri = p.data.tri, A = p.now, used = new Uint8Array(all)
    for (const [k, a, l] of groups) if (k === 'skin' || k === 'top') for (let i = a * 3; i < (a + l) * 3; i++) used[tri[i]] = 1
    for (let i = 0; i < all; i++) {
      if (!used[i]) continue
      const x = A[i * 3], y = A[i * 3 + 1], z = A[i * 3 + 2] - mid, u = Math.floor((Math.atan2(x, z) / 6.2831853 + 0.5) * 72) % 72
      if (y > 1.5) {
        const r = Math.hypot(x, y - 1.6, z), v = Math.min(47, Math.floor((Math.acos((y - 1.6) / r) / 3.14159) * 48))
        if (r < 0.16) head[v * 72 + u] = Math.max(head[v * 72 + u], r)
      }
      const w = Math.floor(((y - 1.12) / 0.6) * 64)
      if (w >= 0 && w < 64 && Math.abs(x) < 0.21) neck[w * 72 + u] = Math.max(neck[w * 72 + u], Math.hypot(x, z))
    }
    for (const [m, H] of [[head, 48], [neck, 64]] as const)
      for (let q = 0; q < 4; q++) {
        const s = m.slice()
        for (let v = 0; v < H; v++)
          for (let u = 0; u < 72; u++) {
            let a = 0, k = 0
            for (let dv = -1; dv < 2; dv++)
              for (let du = -1; du < 2; du++) {
                const p = s[Math.min(H - 1, Math.max(0, v + dv)) * 72 + ((u + du + 72) % 72)]
                if (p) (a += p), k++
              }
            if (k) m[v * 72 + u] = Math.max(q < 2 ? s[v * 72 + u] : 0, a / k)
          }
      }
  }
  private at(m: Float32Array, H: number, u: number, v: number) {
    u = (u * 72 - 0.5 + 72) % 72
    v = Math.min(H - 1.001, Math.max(0, v * H - 0.5))
    const a = Math.floor(u), b = Math.floor(v), f = u - a, g = v - b, e = (a + 1) % 72
    return (m[b * 72 + a] * (1 - f) + m[b * 72 + e] * f) * (1 - g) + (m[(b + 1) * 72 + a] * (1 - f) + m[(b + 1) * 72 + e] * f) * g
  }
  push(p: Vector3, off: number) {
    const { mid } = this, x = p.x, z = p.z - mid, u = Math.atan2(x, z) / 6.2831853 + 0.5
    if (p.y > 1.555) {
      const y = p.y - 1.6, r = Math.hypot(x, y, z) || 1e-6, R = this.at(this.head, 48, u, Math.acos(y / r) / 3.14159) + off
      if (r < R) p.set((x * R) / r, 1.6 + (y * R) / r, mid + (z * R) / r)
      return
    }
    const r = Math.hypot(x, z) || 1e-6, R = this.at(this.neck, 64, u, (p.y - 1.12) / 0.6) + off
    if (r < R) (p.x = (x * R) / r), (p.z = mid + (z * R) / r)
  }
}
/** Nothing lies across the mouth and the throat. */
const across = (p: Vector3) => p.y < 1.575 && p.z > 0.03 && Math.abs(p.x) < 0.058
interface Style {
  name: string
  count: number
  parts: number
  long(x: number, y: number, z: number, r: () => number): number
  way(x: number, y: number, z: number, d: Vector3): unknown
  /** How much a hair stands up where it grows. */
  lift: number
  /** How soon it falls. 0 stays in its direction. */
  fall: number
  wide: number
  clump?: number
  wave?: number
  back?: number
}
export const HAIR: Record<string, Style> = {
  short: {
    name: 'Short', count: 26000, parts: 6, lift: 0.62, fall: 0.012, wide: 0.00026, clump: 0.45,
    long: (_x, y, z, r) => (0.012 + 0.043 * smooth(1632, 1672, y)) * (0.8 + 0.35 * r()) * (y < 1622 && z > -12 && z < 60 ? 0.45 : 1),
    way: (x, y, _z, d) => d.set((x > -22 ? 1 : -1) * (0.75 * smooth(1632, 1672, y) + 0.1), -0.55 + 0.5 * smooth(1632, 1672, y), -0.35),
  },
  buzz: { name: 'Buzz cut', count: 30000, parts: 2, long: () => 0.0045, way: (_x, _y, _z, d) => d.set(0, -0.2, 0.5), lift: 0.5, fall: 0, wide: 0.00022 },
  bob: {
    name: 'To the shoulders', count: 30000, parts: 12, lift: 0.18, fall: 0.04, wide: 0.0003, clump: 0.5, wave: 0.0016,
    long: (_x, y, _z, r) => (0.115 + 0.085 * smooth(1540, 1690, y)) * (0.94 + 0.1 * r()),
    way: (x, _y, z, d) => d.set(x > 10 ? 1 : -1, -0.35, z > 40 ? -0.2 : -0.45),
  },
  long: {
    name: 'Long', count: 28000, parts: 18, lift: 0.15, fall: 0.036, wide: 0.00032, clump: 0.62, wave: 0.0042, back: 0.35,
    long: (_x, y, _z, r) => (0.27 + 0.13 * smooth(1520, 1690, y)) * (0.9 + 0.16 * r()),
    way: (x, _y, z, d) => d.set(x > 8 ? 1 : -1, -0.3, z > 40 ? -0.35 : -0.5),
  },
}
const byte = (v: number) => Math.round(Math.max(-1, Math.min(1, v)) * 127)
/** Four corners per piece: place, direction, and side, way along, own tone and how far outside. */
class Ribbons {
  readonly place: Float32Array
  readonly along: Int8Array
  readonly info: Int8Array
  readonly geometry = new BufferGeometry()
  constructor(private count: number, private parts: number) {
    const points = count * (parts + 1) * 2, index = new Uint32Array(count * parts * 6)
    this.place = new Float32Array(points * 3)
    this.along = new Int8Array(points * 4)
    this.info = new Int8Array(points * 4)
    for (let i = 0; i < count; i++)
      for (let j = 0; j < parts; j++) {
        const m = (i * (parts + 1) + j) * 2
        index.set([m, m + 1, m + 2, m + 1, m + 3, m + 2], (i * parts + j) * 6)
      }
    this.geometry.setIndex(new BufferAttribute(index, 1))
    this.geometry.setAttribute('position', new BufferAttribute(this.place, 3))
    this.geometry.setAttribute('along', new BufferAttribute(this.along, 4, true))
    this.geometry.setAttribute('strand', new BufferAttribute(this.info, 4, true))
  }
  put(hair: number, part: number, p: Vector3, d: Vector3, tone?: number, out = 1) {
    for (let k = 0; k < 2; k++) {
      const m = (hair * (this.parts + 1) + part) * 2 + k
      this.place[m * 3] = p.x
      this.place[m * 3 + 1] = p.y
      this.place[m * 3 + 2] = p.z
      this.along[m * 4] = byte(d.x)
      this.along[m * 4 + 1] = byte(d.y)
      this.along[m * 4 + 2] = byte(d.z)
      if (tone === undefined) continue
      this.info[m * 4] = k ? 127 : -127
      this.info[m * 4 + 1] = byte(part / this.parts)
      this.info[m * 4 + 2] = byte(tone)
      this.info[m * 4 + 3] = byte(out)
    }
  }
}
/** The hair of a resting head. `share` leaves hairs out for weak graphics chips and makes the others wider. */
export function grow(p: Shape, style: string, share = 1) {
  const st = HAIR[style], R = chances(7), F = p.form, P = p.now, tri = p.data.tri, [, first, count] = p.data.meta.groups[0], sums: number[] = [], ids: number[] = [], v = new Vector3(), e1 = new Vector3()
  let sum = 0
  for (let i = first * 3; i < (first + count) * 3; i += 3) {
    const [a, b, c] = [tri[i] * 3, tri[i + 1] * 3, tri[i + 2] * 3], y = (F[a + 1] + F[b + 1] + F[c + 1]) / 3e-3
    // Nothing grows on the ear itself.
    if (y < 1488 || [0, 1, 2].some((k) => p.data.mask[tri[i + k] * 8 + 1] > 90)) continue
    const m = scalp((F[a] + F[b] + F[c]) / 3e-3, y, (F[a + 2] + F[b + 2] + F[c + 2]) / 3e-3)
    if (m < 0.02) continue
    e1.set(P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]).cross(v.set(P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]))
    sums.push((sum += e1.length() * m))
    ids.push(i)
  }
  const solid = new Solid(p), total = Math.round(st.count * share), S = st.parts + 1, dir = new Vector3(), nn = new Vector3(), D = new Vector3()
  const one = () => {
    const t = R() * sum
    let lo = 0, hi = sums.length - 1
    while (lo < hi) {
      const m = (lo + hi) >> 1
      if (sums[m] < t) lo = m + 1
      else hi = m
    }
    const i = ids[lo]
    let r1 = R(), r2 = R()
    if (r1 + r2 > 1) (r1 = 1 - r1), (r2 = 1 - r2)
    const r0 = 1 - r1 - r2, [a, b, c] = [tri[i] * 3, tri[i + 1] * 3, tri[i + 2] * 3], g = (A: Float32Array, k: number) => A[a + k] * r0 + A[b + k] * r1 + A[c + k] * r2,
      q = new Vector3(g(P, 0), g(P, 1), g(P, 2)), X = g(F, 0) * 1e3, Y = g(F, 1) * 1e3, Z = g(F, 2) * 1e3
    nn.set(P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]).cross(v.set(P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2])).normalize()
    const step = (st.long(X, Y, Z, R) * (Z > 0 ? 0.45 + 0.55 * smooth(0.1, 0.9, scalp(X, Y, Z)) : 1)) / st.parts, atFront = q.z > 0
    st.way(X, Y, Z, dir)
    dir.normalize()
    dir.addScaledVector(nn, -dir.dot(nn)).normalize()
    D.copy(dir).multiplyScalar(1 - st.lift).addScaledVector(nn, st.lift).normalize()
    D.set(D.x + (R() - 0.5) * 0.16, D.y + (R() - 0.5) * 0.16, D.z + (R() - 0.5) * 0.16).normalize()
    const points = [q.clone()], depth = R(), phase = R() * 6.28
    for (let s = 1; s <= st.parts; s++) {
      const k = s / st.parts
      v.copy(dir).multiplyScalar(st.fall ? 1 - smooth(0, 0.4, k) : 1)
      if (st.fall) v.y -= smooth(0, 0.5, k) * 1.4
      if (st.back && atFront) v.z -= st.back * smooth(0.35, 0.7, k)
      D.lerp(v.normalize(), st.fall ? Math.min(1, 0.18 + step / (st.fall * 2)) : 0.25).normalize()
      q.addScaledVector(D, step)
      solid.push(q, 0.0012 + (st.fall ? 0.01 : 0.008) * depth * smooth(0, 0.35, k) + 0.001 * k)
      points.push(q.clone())
    }
    return { points, depth, phase }
  }
  // Hairs lean towards a few leading ones, which makes locks.
  const cells = new Map<string, ReturnType<typeof one>[]>(), key = (x: number, y: number, z: number) => `${x},${y},${z}`, cell = (n: number) => Math.floor(n * 80)
  for (let i = 0; i < Math.round(total / 42); i++) {
    const g = one(), q = g.points[0], k = key(cell(q.x), cell(q.y), cell(q.z))
    if (!cells.has(k)) cells.set(k, [])
    cells.get(k)!.push(g)
  }
  const { clump = 0, wave = 0 } = st, ribbons = new Ribbons(total, st.parts)
  for (let i = 0, tries = 0; i < total; i++) {
    const s = one(), r = s.points[0], tone = R()
    let lead: ReturnType<typeof one> | undefined, near = 1
    for (let a = -1; a < 2; a++)
      for (let b = -1; b < 2; b++)
        for (let c = -1; c < 2; c++)
          for (const g of cells.get(key(cell(r.x) + a, cell(r.y) + b, cell(r.z) + c)) ?? []) {
            const d = g.points[0].distanceToSquared(r)
            if (d < near) (near = d), (lead = g)
          }
    for (let j = 1; j < S; j++) {
      const k = j / st.parts, o = s.points[j]
      if (lead) o.lerp(lead.points[j], clump * smooth(0, 0.8, k) * (0.75 + 0.25 * tone))
      if (!wave) continue
      const ph = (lead ?? s).phase, am = wave * smooth(0.15, 0.6, k)
      o.set(o.x + Math.sin(k * 13 + ph) * am, o.y + Math.sin(k * 9 + ph) * am * 0.3, o.z + Math.cos(k * 11 + ph * 1.7) * am)
    }
    if (tries < 6 && s.points.some(across)) {
      // Another one instead.
      tries++
      i--
      continue
    }
    tries = 0
    for (let j = 0; j < S; j++) ribbons.put(i, j, s.points[j], v.copy(s.points[Math.min(st.parts, j + 1)]).sub(s.points[Math.max(0, j - 1)]).normalize(), tone, s.depth)
  }
  return { geometry: ribbons.geometry, wide: st.wide / Math.sqrt(share) }
}

interface Small { at?: [number, number, number]; v?: [number, number, number]; long: number; way: Vector3; bend: Vector3; tone: number }
/** Brows and lashes. They hang on places of the face and follow every movement. */
export class Fringe {
  private list: Small[] = []
  private ribbons: Ribbons
  constructor(private p: Shape) {
    const R = chances(11), F = p.form, tri = p.data.tri, [, first, count] = p.data.meta.groups[0], { list } = this, near: number[] = []
    for (let i = first * 3; i < (first + count) * 3; i += 3) {
      const a = tri[i] * 3
      if (F[a + 2] > 0.095 && F[a + 1] > 1.598 && F[a + 1] < 1.645) near.push(i)
    }
    // The place on the face that lies behind a point of the front view.
    const behind = (x: number, y: number) => {
      let best = -1, found: [number, number, number] | undefined
      for (const i of near) {
        const [a, c, e] = [tri[i] * 3, tri[i + 1] * 3, tri[i + 2] * 3], D = (F[c + 1] - F[e + 1]) * (F[a] - F[e]) + (F[e] - F[c]) * (F[a + 1] - F[e + 1])
        if (D <= 0) continue
        const u = ((F[c + 1] - F[e + 1]) * (x - F[e]) + (F[e] - F[c]) * (y - F[e + 1])) / D, v = ((F[e + 1] - F[a + 1]) * (x - F[e]) + (F[a] - F[e]) * (y - F[e + 1])) / D
        if (u < 0 || v < 0 || u + v > 1) continue
        const z = u * F[a + 2] + v * F[c + 2] + (1 - u - v) * F[e + 2]
        if (z > best) (best = z), (found = [i, u, v])
      }
      return found
    }
    for (const s of [1, -1])
      for (let i = 0; i < 420; i++) {
        const k = R(), mid = 1621.5 + 5.2 * Math.sin(Math.min(1, k / 0.68) * 1.5708) - (k > 0.68 ? (k - 0.68) * 24 : 0), w = k < 0.12 ? 1.7 + k * 11 : 3.1 * (1 - smooth(0.3, 1, k) * 0.8), y = mid + (R() + R() - 1) * w, at = behind(s * (13 + k * 44) * 1e-3, y * 1e-3)
        if (at) list.push({ at, long: (0.0052 + 0.0035 * R()) * (1 - 0.35 * k), way: new Vector3(s * (k < 0.18 ? 0.35 + k * 3 : 1), k < 0.18 ? 1.2 - k * 3 : 0.42 - ((y - mid) / w) * 0.45, 0.16 + 0.2 * R()), bend: new Vector3(s * 0.5, -0.35, -0.25), tone: R() })
      }
    for (const side of ['left', 'right'] as const)
      p.data.meta.lids[side].forEach((ids, low) => {
        const n = low ? 70 : 135, middle = p.data.meta.at[p.data.meta.joints.indexOf(side + '_eye')][0]
        for (let i = 0; i < n; i++) {
          const f = ((i + R() * 0.8) / n) * (ids.length - 1), a = Math.floor(f), b = Math.min(ids.length - 1, a + 1), t = f - a, out = (F[ids[a] * 3] * (1 - t) + F[ids[b] * 3] * t - middle) / 0.015
          list.push({ v: [ids[a], ids[b], t], long: (low ? 0.0045 : 0.0084) * (0.75 + 0.4 * R()) * (1 - 0.25 * Math.abs(out)), way: new Vector3(out * 0.55 + (R() - 0.5) * 0.2, low ? -0.55 : -0.05 + 0.1 * R(), 1), bend: new Vector3(out * 0.25, low ? 0.25 : 1.25, -0.1), tone: R() * 0.3 })
        }
      })
    // The direction of each hair is kept against the surface it grows on.
    for (const q of list) {
      const back = this.frame(q, F, p.formNormal).transpose()
      q.way.normalize().applyMatrix3(back)
      q.bend.applyMatrix3(back)
    }
    this.ribbons = new Ribbons(list.length, 4)
  }
  get geometry() {
    return this.ribbons.geometry
  }
  private frame(q: Small, A: Float32Array, N: Float32Array) {
    const x = new Vector3(), y = new Vector3(), z = new Vector3(), tri = this.p.data.tri
    if (q.at) {
      const [a, b, c] = [0, 1, 2].map((k) => tri[q.at![0] + k] * 3)
      x.set(A[b] - A[a], A[b + 1] - A[a + 1], A[b + 2] - A[a + 2]).normalize()
      z.crossVectors(x, y.set(A[c] - A[a], A[c + 1] - A[a + 1], A[c + 2] - A[a + 2])).normalize()
      y.crossVectors(z, x)
    } else {
      const [a, b] = [q.v![0] * 3, q.v![1] * 3]
      if (a === b) x.set(1, 0, 0)
      else x.set(A[b] - A[a], A[b + 1] - A[a + 1], A[b + 2] - A[a + 2]).normalize()
      y.crossVectors(z.set(N[a], N[a + 1], N[a + 2]), x).normalize()
      z.crossVectors(x, y)
    }
    return new Matrix3().set(x.x, y.x, z.x, x.y, y.y, z.y, x.z, y.z, z.z)
  }
  private ready = false
  update() {
    const { p, ribbons } = this, A = p.place, tri = p.data.tri, at = new Vector3(), d = new Vector3(), way = new Vector3(), bend = new Vector3()
    this.list.forEach((q, i) => {
      const X = this.frame(q, A, p.normal), blend = (n: number[], w: number[]) => at.set(...([0, 1, 2].map((k) => n.reduce((s, m, j) => s + A[m * 3 + k] * w[j], 0)) as [number, number, number]))
      if (q.at) blend([tri[q.at[0]], tri[q.at[0] + 1], tri[q.at[0] + 2]], [q.at[1], q.at[2], 1 - q.at[1] - q.at[2]])
      else blend([q.v![0], q.v![1]], [1 - q.v![2], q.v![2]])
      way.copy(q.way).applyMatrix3(X)
      bend.copy(q.bend).applyMatrix3(X)
      for (let j = 0; j < 5; j++) {
        d.copy(way).addScaledVector(bend, j / 4).normalize()
        ribbons.put(i, j, at, d, this.ready ? undefined : q.tone)
        at.addScaledVector(d, q.long / 4)
      }
    })
    this.geometry.attributes.position.needsUpdate = this.geometry.attributes.along.needsUpdate = true
    if (!this.ready) this.geometry.attributes.strand.needsUpdate = true
    this.ready = true
  }
}

/** Height of the picture that is being drawn: a hair is never thinner than a point of it. */
export const screen = { value: 1080 }
const IDENTITY = () => ({ value: new Matrix4() })
/** The head now, the head a moment ago and the chest: hair hangs between them. */
export interface Hang { headNow: IUniform<Matrix4>; headWas: IUniform<Matrix4>; chest: IUniform<Matrix4> }
export const hang = (): Hang => ({ headNow: IDENTITY(), headWas: IDENTITY(), chest: IDENTITY() })
const HEAD = (vary: boolean) => `attribute vec4 strand,along;uniform float wide,screenH,soft;uniform mat4 headNow,headWas,chest;${(vary ? 'varying ' : '') + 'vec4 vS;' + (vary ? 'varying ' : '') + 'vec3 vT;' + (vary ? 'varying ' : '') + 'float vA;'}\n`
const BEGIN = `float late=strand.y*strand.y,high=smoothstep(1.34,1.52,position.y);
mat4 hung=headNow*(high*(1.-late))+headWas*(high*late)+chest*(1.-high);vec3 transformed=(hung*vec4(position,1.)).xyz,runs=mat3(hung)*along.xyz;`
// Too thin for the picture: fewer hairs, but whole ones. Half seen ones would let the head shine through.
const RIBBON = `#include <project_vertex>
vS=strand;vec3 tv=normalize(mat3(modelViewMatrix)*runs);vT=tv;bool flat0=projectionMatrix[3][3]==1.;vec3 sd=normalize(cross(tv,flat0?vec3(0.,0.,1.):normalize(-mvPosition.xyz)));
float px=wide*(1.-.55*strand.y*strand.y),grow0=length(modelViewMatrix[0].xyz),one=2.*(flat0?1.:-mvPosition.z)/(projectionMatrix[1][1]*screenH*grow0);
float thin=clamp(px/one,0.,1.),stay=soft>.5?1.:clamp(thin,.1,1.);vA=min(1.,thin/stay);
if(fract(strand.z*91.7+strand.w*13.1)>stay)px=0.;else px=max(px,one);
mvPosition.xyz+=sd*strand.x*px*.5*grow0;gl_Position=projectionMatrix*mvPosition;`
export type HairMaterial = MeshPhysicalMaterial & { u: Record<string, IUniform> }
export function hairMaterial(wide: number, at: Hang, soft = false): HairMaterial {
  const u = { ...at, wide: { value: wide }, soft: { value: +soft }, screenH: screen }, m = new MeshPhysicalMaterial({ roughness: 0.4, side: DoubleSide, alphaToCoverage: true, color: new Color('#3a261a'),
    // Alpha says how many points a hair covers. What lies below stays solid, so the background never shines through a face.
    blending: CustomBlending, blendSrc: OneFactor, blendDst: ZeroFactor, blendSrcAlpha: OneFactor, blendDstAlpha: OneFactor })
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u)
    s.vertexShader = HEAD(true) + s.vertexShader.replace('#include <beginnormal_vertex>', 'vec3 objectNormal=vec3(0.,0.,1.);').replace('#include <begin_vertex>', BEGIN).replace('#include <project_vertex>', RIBBON)
    s.fragmentShader = 'varying vec4 vS;varying vec3 vT;varying float vA;uniform float soft;\n' + s.fragmentShader
      .replace('#include <map_fragment>', 'diffuseColor.a*=vA;diffuseColor.rgb*=(.62+.75*vS.z)*mix(.75,1.1,vS.y)*mix(1.,.45,soft);float lightHere=mix(.28,1.,vS.w*.8+.2*vS.y);')
      .replace('#include <normal_fragment_begin>', 'vec3 T0=normalize(vT),V0=isOrthographic?vec3(0.,0.,1.):normalize(vViewPosition),side0=normalize(cross(T0,V0));vec3 normal=normalize(cross(side0,T0)+side0*vS.x*.8),nonPerturbedNormal=normal;')
      .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>
void RE_Direct_Hair(const in IncidentLight l,const in vec3 pos,const in vec3 N,const in vec3 V,const in vec3 cN,const in PhysicalMaterial mat,inout ReflectedLight sum){
 vec3 T=normalize(vT),L=l.direction;float tl=dot(T,L),tv=dot(T,V),sl=sqrt(max(0.,1.-tl*tl)),shift=.07+.05*(vS.z-.5);
 float h1=(tl+tv)+2.*shift,h2=(tl+tv)-shift,h3=(tl+tv)-3.*shift,phi=dot(normalize(L-tl*T+1e-5),normalize(V-tv*T+1e-5));
 float open=mix(.22,1.,vS.w)*mix(.6,1.,vS.y);vec3 c=mat.diffuseColor;
 // Reflected at the surface, sent through, and reflected inside.
 float R=exp(-h1*h1/.011)*.18*(.55+.45*phi),TT=exp(-h2*h2/.012)*smoothstep(.1,-1.,phi)*1.5,TRT=exp(-h3*h3/.035)*(.5+.5*phi)*.9;
 sum.directSpecular+=l.color*open*sl*(1.-.9*soft)*(vec3(R*.5)+pow(c,vec3(.55))*TT*.45+sqrt(c)*TRT*.55*(.6+.8*vS.z));
 sum.directDiffuse+=l.color*open*BRDF_Lambert(c)*sl*(.42+.58*saturate(.5+.5*phi));}
#undef RE_Direct
#define RE_Direct RE_Direct_Hair
`)
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse*=lightHere;reflectedLight.indirectSpecular*=lightHere*.25;')
  }
  m.customProgramCacheKey = () => 'person-hair'
  return Object.assign(m, { u })
}
/** The shadow of hair. */
export function hairShadow(wide: number, at: Hang) {
  const m = new MeshDepthMaterial({ side: DoubleSide, depthPacking: RGBADepthPacking })
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, at, { wide: { value: wide * 1.4 }, soft: { value: 1 }, screenH: { value: 2048 } })
    s.vertexShader = HEAD(false) + s.vertexShader.replace('#include <begin_vertex>', BEGIN).replace('#include <project_vertex>', RIBBON)
  }
  m.customProgramCacheKey = () => 'person-hair-shadow'
  return m
}
