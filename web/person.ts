// Realistic people. The body is Google's open GNM Body model (Apache-2.0), with eight faces from its own
// sampler; how the skin takes light follows Humanoit (MIT). Clothes, hair and movement are monoCut's own.
// They are moved by the same controls as every other avatar.
import { BufferAttribute, BufferGeometry, Color, Euler, Group, Matrix4, Mesh, Quaternion, Sphere, Vector3, Vector4 } from 'three'
import { Avatar, type Puppet } from './avatar'
import { touch } from './device'
import { text, type Look } from './look'
import { pack } from './packs'
import { PEOPLE, WEAR, type Who } from './people'
import type { Arm, Body } from './puppet'
import { Fringe, grow, HAIR, hairMaterial, hairShadow, hang, scalp } from './strands'
import { cloth, cornea, eye, mouth, skin, type Surface } from './surface'

/** A list of points that move, and by how much. */
interface Moved { at: Uint16Array; by: Int16Array; scale: number }
interface Meta {
  points: number
  all: number
  shapes: string[]
  moves: string[]
  joints: string[]
  at: number[][]
  jointShape: number[][][]
  parent: number[]
  bones: string[]
  follow: number[]
  twistBy: number[]
  twist: number[]
  frame: number[][][]
  groups: [name: string, first: number, count: number][]
  lids: { left: number[][]; right: number[][] }
}
export interface Data { meta: Meta; rest: Float32Array; shapes: Moved[]; moves: Moved[]; bone: Uint8Array; weight: Uint8Array; clothAt: Uint16Array; cloth: Float32Array; tri: Uint16Array; light: Uint8Array; thin: Uint8Array; mask: Uint8Array }
const TYPES = { int16: Int16Array, uint16: Uint16Array, uint8: Uint8Array }
/** The file of all people: a table of contents and packed numbers. */
export async function unpack(file: ArrayBuffer): Promise<Data> {
  const b = await new Response(new Blob([file]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(),
    n = new DataView(b).getUint32(0, true), h = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n))),
    part = <T>(k: string) => {
      const { at, n: size, type } = h[k] as { at: number; n: number; type: keyof typeof TYPES }, A = TYPES[type]
      return new A(b.slice(4 + n + at, 4 + n + at + size * A.BYTES_PER_ELEMENT)) as T
    },
    wide = (k: string) => Float32Array.from(part<Int16Array>(k), (v) => v * h[k].scale),
    lists = (k: string) => {
      const steps = part<Uint16Array>(k + 'At'), by = part<Int16Array>(k)
      let from = 0
      return (h[k].scale as number[]).map((scale, i): Moved => {
        const count = h[k + 'At'].count[i] as number, at = new Uint16Array(count)
        for (let j = 0, v = 0; j < count; j++) at[j] = v += steps[from + j]
        const out = { at, by: by.subarray(from * 3, (from + count) * 3), scale }
        from += count
        return out
      })
    }
  return { meta: h.meta, rest: wide('point'), shapes: lists('shape'), moves: lists('move'), bone: part('bone'), weight: part('weight'), clothAt: part('clothAt'), cloth: wide('cloth'), tri: part('tri'), light: part('light'), thin: part('thin'), mask: part('mask') }
}
const add = (P: Float32Array, { at, by, scale }: Moved, w: number) => {
  const k = scale * w
  for (let j = 0; j < at.length; j++) {
    const i = at[j] * 3
    P[i] += by[j * 3] * k
    P[i + 1] += by[j * 3 + 1] * k
    P[i + 2] += by[j * 3 + 2] * k
  }
}
const ONE = new Quaternion()
/** The body as numbers: who it is, what the face does, and how the joints stand. */
export class Shape {
  readonly geometry = new BufferGeometry()
  /** The usual body, which everything painted refers to. */
  readonly form: Float32Array
  formNormal: Float32Array
  /** This person at rest, with the movements of the face. */
  readonly now: Float32Array
  readonly place: Float32Array
  readonly normal: Float32Array
  readonly joint = new Map<string, Matrix4>()
  private body: Float32Array
  private from: Uint16Array
  private bones: Uint8Array
  private weights: Float32Array
  at: number[][]
  constructor(readonly data: Data, who: Record<string, number>) {
    const { meta: m, clothAt, cloth, mask, light, thin, weight, bone, rest } = data, n = m.points, N = m.all, g = this.geometry
    this.body = rest.slice()
    this.at = m.at.map((a) => [...a])
    for (const [k, w] of Object.entries(who)) {
      const i = m.shapes.indexOf(k)
      if (i < 0) continue
      add(this.body, data.shapes[i], w)
      m.jointShape[i].forEach((q, j) => q.forEach((v, c) => (this.at[j][c] += v * w)))
    }
    this.now = new Float32Array(N * 3)
    this.place = new Float32Array(N * 3)
    this.normal = new Float32Array(N * 3)
    this.form = new Float32Array(N * 3)
    this.from = new Uint16Array(N)
    this.bones = new Uint8Array(N * 4)
    this.weights = new Float32Array(N * 4)
    for (let i = 0; i < n; i++) this.from[i] = i
    this.from.set(clothAt, n)
    const m1 = new Uint8Array(N * 4), m2 = new Uint8Array(N * 4), lit = new Uint8Array(N * 2)
    for (let i = 0; i < N; i++) {
      const s = this.from[i], skinned = i < n
      let sum = 0
      for (let k = 0; k < 4; k++) sum += weight[s * 4 + k]
      for (let k = 0; k < 4; k++) {
        m1[i * 4 + k] = skinned ? mask[s * 8 + k] : 0
        m2[i * 4 + k] = skinned && k < 2 ? mask[s * 8 + 4 + k] : 0
        this.bones[i * 4 + k] = bone[s * 4 + k]
        this.weights[i * 4 + k] = weight[s * 4 + k] / sum
        if (k < 3) this.form[i * 3 + k] = rest[s * 3 + k] + (skinned ? 0 : cloth[(i - n) * 3 + k])
      }
      if (skinned) m2[i * 4 + 2] = scalp(this.form[i * 3] * 1e3, this.form[i * 3 + 1] * 1e3, this.form[i * 3 + 2] * 1e3) * 255
      lit[i * 2] = light[i]
      lit[i * 2 + 1] = skinned ? thin[i] : 255
    }
    g.setIndex(new BufferAttribute(data.tri, 1))
    g.setAttribute('position', new BufferAttribute(this.place, 3))
    g.setAttribute('normal', new BufferAttribute(this.normal, 3))
    g.setAttribute('form', new BufferAttribute(this.form, 3))
    g.setAttribute('mask', new BufferAttribute(m1, 4, true))
    g.setAttribute('mask2', new BufferAttribute(m2, 4, true))
    g.setAttribute('lit', new BufferAttribute(lit, 2, true))
    m.groups.forEach(([, a, c], i) => g.addGroup(a * 3, c * 3, i))
    g.boundingSphere = new Sphere(new Vector3(0, 0.9, 0), 2)
    // Hairs keep their direction against the usual body.
    this.normals(this.form)
    this.formNormal = this.normal.slice()
    this.pose({}, {})
  }
  private normals(P: Float32Array) {
    const R = this.normal, t = this.data.tri
    R.fill(0)
    for (let i = 0; i < t.length; i += 3) {
      const a = t[i] * 3, b = t[i + 1] * 3, c = t[i + 2] * 3,
        ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2],
        x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx
      R[a] += x; R[a + 1] += y; R[a + 2] += z
      R[b] += x; R[b + 1] += y; R[b + 2] += z
      R[c] += x; R[c + 1] += y; R[c + 2] += z
    }
    for (let i = 0; i < R.length; i += 3) {
      const l = Math.hypot(R[i], R[i + 1], R[i + 2]) || 1
      R[i] /= l
      R[i + 1] /= l
      R[i + 2] /= l
    }
  }
  /** Where every joint stands. Turns are seen from the front, each joint adding to the one before. */
  joints(turns: Record<string, Quaternion>) {
    const { joints, parent } = this.data.meta, out: Matrix4[] = []
    joints.forEach((name, j) => {
      const p = parent[j], a = this.at[j], b = p < 0 ? [0, 0, 0] : this.at[p], L = new Matrix4().makeRotationFromQuaternion(turns[name] ?? ONE).setPosition(a[0] - b[0], a[1] - b[1], a[2] - b[2])
      out.push(p < 0 ? L : L.premultiply(out[p]))
    })
    return out
  }
  /** Moves a resting place along with a joint. */
  carry(joints: Matrix4[], name: string, out: Matrix4) {
    const j = this.data.meta.joints.indexOf(name), a = this.at[j]
    return out.copy(joints[j]).multiply(new Matrix4().makeTranslation(-a[0], -a[1], -a[2]))
  }
  pose(moves: Record<string, number>, turns: Record<string, Quaternion>) {
    const { data, now: P, from, place: O, bones, weights: w } = this, m = data.meta, n = m.points, N = m.all
    P.set(this.body)
    for (const [k, v] of Object.entries(moves)) {
      const i = m.moves.indexOf(k)
      if (i >= 0 && v) add(P, data.moves[i], v)
    }
    for (let i = n; i < N; i++) for (let k = 0; k < 3; k++) P[i * 3 + k] = P[from[i] * 3 + k] + data.cloth[(i - n) * 3 + k]
    const M = this.joints(turns), B = new Float32Array(m.bones.length * 12), T = new Matrix4()
    m.bones.forEach((_, b) => {
      const j = m.follow[b], by = m.twistBy[b], X = M[j].clone(), a = this.at[j]
      if (by >= 0) {
        // Between two joints an arm turns bit by bit, like a wrung towel, and not all in one place.
        const f = m.frame[j].map((r) => r[1]), q = turns[m.joints[by]] ?? ONE, s = f[0] * q.x + f[1] * q.y + f[2] * q.z, whole = new Quaternion(f[0] * s, f[1] * s, f[2] * s, q.w)
        if (whole.lengthSq() < 1e-9) whole.identity()
        const some = new Quaternion().slerp(whole.normalize(), by === j ? 1 - m.twist[b] : m.twist[b])
        X.multiply(T.makeRotationFromQuaternion(by === j ? some.invert() : some))
      }
      const e = X.multiply(T.makeTranslation(-a[0], -a[1], -a[2])).elements
      for (let r = 0; r < 3; r++) for (let k = 0; k < 4; k++) B[b * 12 + r * 4 + k] = e[k * 4 + r]
    })
    for (let i = 0; i < N; i++) {
      const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2]
      let X = 0, Y = 0, Z = 0
      for (let k = i * 4; k < i * 4 + 4; k++) {
        const u = w[k], b = bones[k] * 12
        if (!u) continue
        X += u * (B[b] * x + B[b + 1] * y + B[b + 2] * z + B[b + 3])
        Y += u * (B[b + 4] * x + B[b + 5] * y + B[b + 6] * z + B[b + 7])
        Z += u * (B[b + 8] * x + B[b + 9] * y + B[b + 10] * z + B[b + 11])
      }
      O[i * 3] = X
      O[i * 3 + 1] = Y
      O[i * 3 + 2] = Z
    }
    this.normals(O)
    this.geometry.attributes.position.needsUpdate = this.geometry.attributes.normal.needsUpdate = true
    return M
  }
}

/** The resting shape looks a little upwards. */
const LEVEL = 7
const RAD = Math.PI / 180, STEP = 90
const turn = (x: number, y: number, z: number) => new Quaternion().setFromEuler(new Euler(x * RAD, y * RAD, z * RAD, 'YXZ'))
const up01 = (v: number) => Math.max(0, Math.min(1, v))
/** What the face does for the shared controls. Sides are as seen in the picture, `_l` is the person's own left. */
export function faceOf(b: Body): Record<string, number> {
  const open = up01(b.open), round = up01(-b.wide), spread = up01(b.wide), out: Record<string, number> = {},
    both = (name: string, v: number) => ((out[name + '_l'] = up01((out[name + '_l'] ?? 0) + v)), (out[name + '_r'] = up01((out[name + '_r'] ?? 0) + v)))
  out.jaw_drop = up01(open * (0.62 - 0.2 * round) + b.surprise * 0.3 + b.joy * 0.06)
  both('lower_lip_depressor', open * 0.35 * (1 - round) + b.joy * 0.15)
  both('upper_lip_raiser', open * 0.2 * (1 - round) + b.joy * 0.28)
  both('lip_pucker', round * (0.75 - 0.25 * open))
  for (const k of ['lb', 'lt', 'rb', 'rt']) out['lip_funneler_' + k] = round * (0.35 + 0.4 * open)
  both('lip_stretcher', spread * 0.55 + b.sorrow * 0.15)
  both('lip_corner_puller', b.smile * 0.55 + b.joy * 0.8 + spread * 0.2 + b.calm * 0.25)
  both('cheek_raiser', b.smile * 0.25 + b.joy * 0.75)
  both('lid_tightener', b.joy * 0.25 + b.anger * 0.6)
  both('brow_lowerer', Math.max(0, -b.brow) * 0.8 + b.anger * 0.95 + b.sorrow * 0.25)
  both('nose_wrinkler', b.anger * 0.35)
  both('lip_pressor', b.anger * 0.5 * (1 - open))
  both('inner_brow_raiser', Math.max(0, b.brow) * 0.8 + b.sorrow * 0.95 + b.surprise)
  both('outer_brow_raiser', Math.max(0, b.brow) * 0.8 + b.surprise)
  both('upper_lid_raiser', 0.3 + b.surprise * 0.5 + b.anger * 0.25)
  both('lip_corner_depressor', b.sorrow * 0.75 + b.anger * 0.3)
  out.chin_raiser_b = b.sorrow * 0.4
  const soft = b.calm * 0.35 + b.sorrow * 0.18
  out.eyes_closed_l = up01(b.shutR + soft * (1 - b.shutR))
  out.eyes_closed_r = up01(b.shutL + soft * (1 - b.shutL))
  const awake = 1 - Math.min(out.eyes_closed_l, out.eyes_closed_r)
  both('eyes_look_left', up01(b.lookX) * awake)
  both('eyes_look_right', up01(-b.lookX) * awake)
  both('eyes_look_up', up01(b.lookY) * awake)
  both('eyes_look_down', up01(-b.lookY) * awake)
  return out
}
/** One posed copy of a person. */
export class Person implements Puppet {
  readonly root = new Group()
  user = ''
  readonly size: [number, number, number] = [0.42, 1, 0.3]
  readonly shape: Shape
  private skins: Record<string, Surface> = {}
  private fringe: Fringe
  private fringeLook = hairMaterial(0.00013, hang(), true)
  private inner = new Group()
  private hung = hang()
  private hair?: Mesh
  private style = ''
  private seen = ''
  private floor: number
  private straight: Record<string, [Quaternion, Quaternion]>
  /** Half the width, the middle and half the depth of the trunk, every two centimetres from 85 cm on. */
  private trunk: [number, number, number][] = []
  constructor(data: Data, private who: Who, private share = 1) {
    const p = (this.shape = new Shape(data, who.shape)), { inner } = this, eyes = (side: string) => eye(data.meta.at[data.meta.joints.indexOf(side + '_eye')])
    const make: Record<string, () => Surface> = { skin, mouth, eyeL: () => eyes('left'), eyeR: () => eyes('right'), corneaL: cornea, corneaR: cornea, top: () => cloth('top'), legs: () => cloth('legs'), shoes: () => cloth('shoes') }
    const body = new Mesh(p.geometry, data.meta.groups.map(([k]) => (this.skins[k] = make[k]())))
    this.fringe = new Fringe(p)
    const fringe = new Mesh(this.fringe.geometry, this.fringeLook)
    let low = 9, high = -9
    for (let i = 1; i < p.now.length; i += 3) (low = Math.min(low, p.now[i])), (high = Math.max(high, p.now[i]))
    const tall = high - low
    // One unit is the height of the person, and the middle is in the middle.
    inner.scale.setScalar(1 / tall)
    inner.position.y = this.floor = -(low + tall / 2) / tall
    body.frustumCulled = fringe.frustumCulled = false
    inner.add(body, fringe)
    this.root.add(inner)
    // The arms of the model hang aside. The controls count from arms stretched to the side.
    const arm = (side: string): [Quaternion, Quaternion] => {
      const spot = (n: string) => new Vector3(...p.at[data.meta.joints.indexOf(`${side}_${n}`)]), a = spot('arm'), e = spot('elbow'), h = spot('hand'), x = new Vector3(side === 'left' ? 1 : -1, 0, 0)
      return [new Quaternion().setFromUnitVectors(e.clone().sub(a).normalize(), x), new Quaternion().setFromUnitVectors(h.sub(e).normalize(), x)]
    }
    this.straight = { left: arm('left'), right: arm('right') }
    for (let n = 0; n < 28; n++) {
      let wide = 0, front = -1, back = 1
      for (let i = 0; i < p.now.length; i += 3) {
        const x = Math.abs(p.now[i])
        if (Math.abs(p.now[i + 1] - 0.86 - n * 0.02) > 0.012 || x > 0.19) continue
        wide = Math.max(wide, x)
        front = Math.max(front, p.now[i + 2])
        back = Math.min(back, p.now[i + 2])
      }
      this.trunk.push([wide, (front + back) / 2, (front - back) / 2])
    }
  }
  private turns(b: Body) {
    const out: Record<string, Quaternion> = {
      hips: turn(0, b.turn * 0.25, 0),
      spine_1: turn(b.lean * 0.45, b.turn * 0.25, -b.tilt * 0.45),
      spine_2: turn(b.lean * 0.35 - b.breath * 0.35, b.turn * 0.25, -b.tilt * 0.35),
      spine_3: turn(b.lean * 0.2 - b.breath * 0.35, b.turn * 0.25, -b.tilt * 0.2),
      neck: turn(LEVEL * 0.4 - b.pitch * 0.4 + b.breath * 0.4, b.yaw * 0.4, -b.roll * 0.4),
      head: turn(LEVEL * 0.6 - b.pitch * 0.6 + b.breath * 0.3, b.yaw * 0.6, -b.roll * 0.6),
    }
    out.left_eye = out.right_eye = turn(-b.lookY * 17, b.lookX * 24, 0)
    const arm = (name: 'left' | 'right', side: 1 | -1, a: Arm) => {
      const [high, low] = this.straight[name], lift = Math.max(0, a.up - 70) * 0.2, back = low.clone().invert(), about = (x: number, y: number, z: number) => back.clone().multiply(turn(x, y, z)).multiply(low)
      out[name + '_shoulder'] = turn(0, 0, side * lift)
      out[name + '_arm'] = turn(-a.front, 0, 0).multiply(turn(0, 0, side * (a.up - lift - 90))).multiply(turn(-a.way, 0, 0)).multiply(high)
      out[name + '_elbow'] = high.clone().invert().multiply(turn(0, -side * a.bend, 0)).multiply(low)
      for (const finger of ['index', 'middle', 'ring', 'pinky'])
        [62, 80, 50].forEach((k, i) => (out[`${name}_hand_${finger}_${i + 1}`] = about(0, 0, -side * a.fist * (finger === 'index' ? 1 - a.point : 1) * k)))
      ;[18, 30, 40].forEach((k, i) => (out[`${name}_hand_thumb_${i + 1}`] = about(0, side * Math.max(0, a.fist) * k, 0)))
    }
    for (const [name, side, a] of [['left', 1, b.right], ['right', -1, b.left]] as const) {
      arm(name, side, a)
      // An arm that would go through the trunk moves forward until it lies on it.
      for (let more = 3; more <= 60 && this.inside(out, name); more += 3) arm(name, side, { ...a, front: a.front + more })
    }
    return out
  }
  private inside(turns: Record<string, Quaternion>, side: string) {
    const { shape, trunk } = this, names = shape.data.meta.joints, M = shape.joints(turns), back = shape.carry(M, 'spine_2', new Matrix4()).invert(),
      spot = (n: string) => new Vector3().setFromMatrixPosition(M[names.indexOf(`${side}_${n}`)]).applyMatrix4(back), elbow = spot('elbow'), hand = spot('hand'), knuckles = spot('hand_middle_1')
    return ([[hand.clone().lerp(elbow, 0.5), 0.05], [hand.clone().lerp(elbow, 0.2), 0.045], [hand, 0.04], [knuckles, 0.03]] as const).some(([p, r]) => {
      const t = trunk[Math.round((p.y - 0.86) / 0.02)]
      return !!t && (p.x / (t[0] + r)) ** 2 + ((p.z - t[1]) / (t[2] + r)) ** 2 < 1
    })
  }
  private dress(look?: Look | null) {
    const { skins, who } = this, get = (n: keyof typeof WEAR) => text(look, n) || who.s[n] || WEAR[n], v = (n: string) => (look?.v?.[n] ?? 0) / 100, hair = get('personHairC'),
      paint = (s: Surface, n: string, c: string) => void (s.u[n].value as Color).set(c)
    paint(skins.skin, 'tone', get('personSkin'))
    paint(skins.skin, 'lipTone', get('personLips'))
    paint(skins.skin, 'hairTone', hair)
    ;(skins.skin.u.say.value as Vector4).set(v('personFreckles'), v('personStubble'), 0.5, 0.6)
    for (const k of ['eyeL', 'eyeR']) paint(skins[k], 'iris', get('personEyes'))
    for (const [k, n] of [['top', 'personTop'], ['legs', 'personLegs'], ['shoes', 'personShoes']] as const) {
      skins[k].color.set(get(n))
      skins[k].sheenColor.set(get(n)).lerp(new Color('#fff'), 0.4)
    }
    this.fringeLook.color.set(hair).multiplyScalar(0.75)
    const style = get('personHair')
    if (style !== this.style) {
      this.style = style
      this.hair?.removeFromParent()
      this.hair?.geometry.dispose()
      this.hair = undefined
      if (HAIR[style]) {
        this.shape.pose({}, {})
        const { geometry, wide } = grow(this.shape, style, this.share)
        this.hair = new Mesh(geometry, hairMaterial(wide, this.hung))
        this.hair.customDepthMaterial = hairShadow(wide, this.hung)
        this.hair.frustumCulled = false
        this.hair.castShadow = this.hair.receiveShadow = true
        this.inner.add(this.hair)
      }
    }
    // Nothing is painted below hair when there is none.
    skins.skin.u.bald.value = HAIR[style] ? 0 : 1
    if (this.hair) (this.hair.material as ReturnType<typeof hairMaterial>).color.set(hair)
  }
  pose(body: (before: number) => Body, _ms: number, look?: Look | null) {
    const now = body(0), was = body(STEP), seen = JSON.stringify([now, was.yaw, was.pitch, was.roll, was.turn, was.lean, was.tilt, look?.s, look?.v?.personFreckles, look?.v?.personStubble])
    if (seen === this.seen) return
    this.seen = seen
    this.dress(look)
    const { shape, hung } = this, M = shape.pose(faceOf(now), this.turns(now))
    this.fringe.update()
    shape.carry(M, 'head', hung.headNow.value)
    shape.carry(M, 'spine_3', hung.chest.value)
    shape.carry(shape.joints(this.turns(was)), 'head', hung.headWas.value)
    this.inner.position.y = this.floor + now.rise * 0.95
  }
}
let held: Promise<Data | undefined> | undefined
/** The shared data, once downloaded. Nothing when the user says no. */
const data = () => (held ??= pack('people').then((p) => p && unpack(p.data)).then((d) => (d || (held = undefined), d), (e) => ((held = undefined), Promise.reject(e))))
/** Asks for the download when it is needed. False when the user says no. */
export const peopleReady = async () => !!(await data())
export async function readPerson(file: File) {
  const who = PEOPLE[JSON.parse(await file.text()).person as string]
  if (!who) throw Error('This person is not known to this version of monoCut.')
  const d = await data()
  if (!d) throw Error('Realistic people need an extra part. Add the person again to download it.')
  const make = async () => new Person(d, who, touch ? 0.4 : 1)
  const avatar = new Avatar(who.name, '', '', make, await make())
  avatar.wear = { s: { ...WEAR, ...who.s }, v: { ...who.v } }
  return avatar
}
