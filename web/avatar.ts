// VRM characters, the open format of VTuber avatars: reads them and poses them from the shared controls.
import { Box3, Euler, Group, Mesh, Quaternion, Vector3, type Material, type Object3D } from 'three'
import type { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { VRMLoaderPlugin, VRMUtils, type VRM, type VRMHumanBoneName } from '@pixiv/three-vrm'
import { layerEnd, type Layer } from './layers'
import type { Look } from './look'
import type { Arm, Body } from './puppet'

const RAD = Math.PI / 180,
  STEP = 1 / 60
/** Copies of one character at the same time. Each needs its own skeleton. */
export const MOST = 8
/** What the scene needs from a character of any kind. */
export interface Puppet {
  readonly root: Group
  readonly size: [number, number, number]
  /** The item that uses it now. */
  user: string
  pose(body: (before: number) => Body, ms: number, look?: Look | null): void
}
/** One posed copy of a character. */
export class Rig implements Puppet {
  readonly root = new Group()
  private flip: number
  private inner = new Group()
  private hips?: Object3D
  private low = new Vector3()
  private last = NaN
  private seen = ''
  private startled: string
  /** The item that uses it now. */
  user = ''
  constructor(readonly vrm: VRM) {
    // Older files look the other way, which turns two of the three axes.
    this.flip = vrm.meta?.metaVersion === '0' ? -1 : 1
    VRMUtils.rotateVRM0(vrm)
    const scene = vrm.scene
    scene.updateMatrixWorld(true)
    const box = new Box3().setFromObject(scene),
      tall = box.max.y - box.min.y || 1
    // One unit is the height of the character, and its middle is in the middle.
    const { inner } = this
    inner.scale.setScalar(1 / tall)
    inner.position.set(0, -(box.min.y + tall / 2) / tall, 0)
    inner.add(scene)
    this.root.add(inner)
    this.hips = vrm.humanoid.getNormalizedBoneNode('hips') ?? undefined
    if (this.hips) this.low.copy(this.hips.position)
    if (vrm.lookAt) vrm.lookAt.autoUpdate = false
    // Older files have no standard name for a surprised face, so most bring their own.
    const faces = vrm.expressionManager
    this.startled = faces?.getExpression('surprised') ? 'surprised' : (faces?.expressions.map((e) => e.expressionName).find((n) => /^(surprised?|びっくり|驚き?|おどろき)$/i.test(n)) ?? 'surprised')
    scene.traverse((o) => {
      if (!(o as Mesh).isMesh) return
      o.frustumCulled = false
      // Drawn characters keep the colors they were painted in.
      for (const m of [(o as Mesh).material].flat() as Material[]) if ((m as unknown as { isMToonMaterial?: boolean }).isMToonMaterial) m.toneMapped = false
    })
  }
  get size(): [number, number, number] {
    return [0.42, 1, 0.3]
  }
  private bone(name: VRMHumanBoneName, x: number, y: number, z: number) {
    const b = this.vrm.humanoid.getNormalizedBoneNode(name)
    b?.quaternion.setFromEuler(new Euler(x * RAD * this.flip, y * RAD, z * RAD * this.flip, 'YXZ'))
  }
  /** `side` is 1 for the arm on the right of the picture. */
  private arm(side: 1 | -1, a: Arm) {
    const f = this.flip,
      name = side > 0 ? 'left' : 'right',
      h = this.vrm.humanoid,
      turn = (x: number, y: number, z: number) => new Quaternion().setFromEuler(new Euler(x * RAD * f, y * RAD, z * RAD * f))
    // Part of a high arm comes from the shoulder.
    const lift = Math.max(0, a.up - 70) * 0.2
    this.bone(`${name}Shoulder`, 0, 0, side * lift)
    h.getNormalizedBoneNode(`${name}UpperArm`)?.quaternion.copy(turn(-a.front, 0, 0).multiply(turn(0, 0, side * (a.up - lift - 90))).multiply(turn(-a.way, 0, 0)))
    h.getNormalizedBoneNode(`${name}LowerArm`)?.quaternion.copy(turn(0, -side * a.bend, 0))
    for (const finger of ['Index', 'Middle', 'Ring', 'Little'] as const)
      for (const [part, k] of [['Proximal', 75], ['Intermediate', 95], ['Distal', 60]] as const) this.bone(`${name}${finger}${part}`, 0, 0, -side * a.fist * (finger === 'Index' ? 1 - a.point : 1) * k)
    this.bone(`${name}ThumbProximal`, 0, side * a.fist * 35, 0)
    this.bone(`${name}ThumbDistal`, 0, side * a.fist * 45, 0)
  }
  private set(b: Body) {
    const { vrm } = this
    this.bone('hips', 0, b.turn * 0.25, 0)
    if (this.hips) this.hips.position.set(this.low.x, this.low.y * (1 + b.rise * 1.9 + b.breath * 0.0025), this.low.z)
    // The body bends over three bones. Legs stay where they are.
    this.bone('spine', b.lean * 0.45, b.turn * 0.25, -b.tilt * 0.45)
    this.bone('chest', b.lean * 0.35 - b.breath * 0.8, b.turn * 0.25, -b.tilt * 0.35)
    this.bone('upperChest', b.lean * 0.2 - b.breath * 0.7, b.turn * 0.25, -b.tilt * 0.2)
    this.bone('neck', -b.pitch * 0.4, b.yaw * 0.4, -b.roll * 0.4)
    this.bone('head', -b.pitch * 0.6, b.yaw * 0.6, -b.roll * 0.6)
    this.arm(1, b.right)
    this.arm(-1, b.left)
    const e = vrm.expressionManager
    if (e) {
      const o = Math.max(0, Math.min(1, b.open)),
        round = Math.max(0, -b.wide),
        spread = Math.max(0, b.wide),
        // Strong feelings change the mouth as well, so both together stay below the limit.
        room = 1 - 0.45 * Math.max(b.joy, b.anger, b.sorrow, b.surprise)
      const shown: Record<string, number> = {
        aa: o * (1 - round) * (1 - spread) * room, oh: o * round * o * room, ou: Math.min(1, round * (0.35 + o)) * (1 - o * 0.6) * (o > 0.03 ? 1 : 0) * room, ih: o * spread * (1 - o * 0.5) * room, ee: o * spread * o * room,
        happy: b.joy, angry: b.anger, sad: b.sorrow, [this.startled]: b.surprise, relaxed: Math.max(b.calm, Math.max(0, b.smile - 0.25) * 0.8),
      }
      // Happy eyes are closed in most characters. Closing them twice pushes the lids through the face.
      const shut = 1 - 0.85 * Math.max(b.joy, b.calm)
      const both = Math.min(b.shutL, b.shutR)
      if (e.getExpression('blinkLeft') && e.getExpression('blinkRight') && b.shutL !== b.shutR) Object.assign(shown, { blink: 0, blinkLeft: b.shutR * shut, blinkRight: b.shutL * shut })
      else Object.assign(shown, { blink: both * shut, blinkLeft: 0, blinkRight: 0 })
      for (const [name, v] of Object.entries(shown)) e.setValue(name, Math.max(0, Math.min(1, v)))
    }
    if (vrm.lookAt) {
      vrm.lookAt.yaw = b.lookX * 80
      vrm.lookAt.pitch = -b.lookY * 60
    }
  }
  /** Pose it for a moment. Hair and clothes swing from what happened just before, so a jump in time first plays a short run-up. */
  pose(body: (before: number) => Body, ms: number) {
    const now = ms / 1000,
      gap = now - this.last
    // The same moment again: only a changed setting moves something.
    const seen = JSON.stringify(body(0))
    if (gap === 0 && seen === this.seen) return
    this.seen = seen
    // Hair and clothes are tuned for a person in meters, so they swing there and not at the size in the picture.
    const { inner } = this,
      home = this.root.parent,
      { scale, position } = inner,
      kept = [scale.clone(), position.clone()]
    inner.removeFromParent()
    scale.setScalar(1)
    position.setScalar(0)
    inner.updateMatrixWorld(true)
    if (gap === 0) {
      this.set(body(0))
      for (let i = 0; i < 4; i++) this.vrm.update(STEP)
    } else if (gap > 0 && gap < 0.25) {
      const n = Math.max(1, Math.round(gap / STEP))
      for (let i = 1; i <= n; i++) {
        this.set(body(((n - i) / n) * gap * 1000))
        this.vrm.update(gap / n)
      }
    } else {
      this.set(body(700))
      this.vrm.update(0)
      this.vrm.springBoneManager?.reset()
      for (let i = 41; i >= 0; i--) {
        this.set(body(i * STEP * 1000))
        this.vrm.update(STEP)
      }
    }
    this.last = now
    scale.copy(kept[0])
    position.copy(kept[1])
    this.root.add(inner)
    if (home) home.updateMatrixWorld(true)
  }
}
/** A character file with as many copies as are seen at the same time. */
export class Avatar {
  rigs: Puppet[] = []
  /** Clothes and colors a realistic person starts with. A VRM character has its own. */
  wear?: Look
  private busy?: Promise<void>
  constructor(readonly name: string, readonly by: string, readonly license: string, private make: () => Promise<Puppet>, first: Puppet) {
    this.rigs.push(first)
  }
  /** A copy for an item. `shown` are the items of this picture, whose copies are taken. */
  take(id: string, shown: Set<string>) {
    const own = this.rigs.find((r) => r.user === id) ?? this.rigs.find((r) => !shown.has(r.user))
    if (own) own.user = id
    return own
  }
  async grow(count: number) {
    while (this.rigs.length < Math.min(MOST, count)) await (this.busy ??= this.make().then((r) => void this.rigs.push(r)).finally(() => (this.busy = undefined)))
  }
}
/** Load the copies a whole video needs, so no picture waits for one. */
export async function crowd(tracks: Layer[], model: (id: string) => Avatar | undefined) {
  const most = new Map<Avatar, number>()
  for (const t of tracks) {
    const a = model(t.assetId)
    if (a) most.set(a, Math.max(most.get(a) ?? 1, tracks.filter((o) => o.assetId === t.assetId && o.start <= t.start && layerEnd(o) > t.start).length))
  }
  for (const [a, n] of most) await a.grow(n)
}
export const avatarPlugin = (loader: GLTFLoader) => loader.register((parser) => new VRMLoaderPlugin(parser))
export async function readAvatar(name: string, load: () => Promise<VRM | undefined>) {
  const make = async () => {
    const vrm = await load()
    if (!vrm?.humanoid) throw Error('There is no character in this VRM file.')
    return new Rig(vrm)
  }
  const first = await make(),
    meta = first.vrm.meta as unknown as { name?: string; title?: string; authors?: string[]; author?: string; licenseUrl?: string; licenseName?: string }
  return new Avatar(meta.name || meta.title || name.replace(/\.[^.]+$/, ''), meta.authors?.join(', ') || meta.author || '', meta.licenseUrl || meta.licenseName || '', make, first)
}
