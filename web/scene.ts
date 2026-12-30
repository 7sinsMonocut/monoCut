// Draws everything that stands in 3D space: solids, imported models and flat pictures, with one
// camera, lights and shadows. There is one of these for the whole page; the preview and the export
// take turns.
import {
  AdditiveBlending, AmbientLight, AnimationMixer, BufferGeometry, CanvasTexture, Color, DataTexture, DirectionalLight, DoubleSide, Fog, GridHelper, Group, HalfFloatType, Light, LineBasicMaterial,
  LineSegments, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, MeshToonMaterial, NearestFilter, NeutralToneMapping, Object3D, OrthographicCamera, PCFShadowMap, PerspectiveCamera, PlaneGeometry,
  PMREMGenerator, PointLight, Quaternion, Raycaster, RedFormat, Scene, ShaderMaterial, ShadowMaterial, SpotLight, SRGBColorSpace, Texture, Vector2, Vector3, WebGLRenderer, WebGLRenderTarget, Float32BufferAttribute,
  type Material,
} from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js'
import type { Model } from './models'
import { MOST, type Puppet } from './avatar'
import type { Look } from './look'
import type { Body } from './puppet'
import { solid, solidKey, solidScale, type Solid } from './solids'
import type { View } from './space'
import { screen } from './strands'

export interface Item {
  id: string
  place: Matrix4
  /** Its place while the shutter is open, from 0 to 1, with its size compared to now. */
  moved?: (u: number) => Matrix4
  /** Width in world units. */
  wide: number
  alpha: number
  add: boolean
  /** A flat picture. Its height follows from `tall`. */
  picture?: HTMLCanvasElement
  tall: number
  solid?: Solid
  model?: Model
  /** How a character stands, so many ms before now. */
  body?: (before: number) => Body
  /** Its own settings, for a character that can be dressed. */
  look?: Look | null
  /** Own time in ms, for animations inside a model. */
  time: number
  color: string
  metal: number
  rough: number
  shine: number
  finish: string
  image?: ImageBitmap
  lit: boolean
  copies: { count: number; step: [number, number, number]; turn: number }
}
export interface Lamp {
  id: string
  kind: string
  place: Matrix4
  power: number
  cone: number
  color: string
  shadow: boolean
  /** As bright far away as it is near. */
  even: boolean
  /** How soft the edge of a cone is, 0 to 1. */
  soft: number
}
interface Kept {
  key: string
  root: Group
  meshes: Mesh[]
  texture?: Texture
  image?: unknown
  mixer?: AnimationMixer
  rig?: Puppet
  used: number
  own: boolean
}
const LIMIT = 40
const helperColor = 0x6f7680

/** Colors of a flat picture as they are in its canvas, softened between the lens points of a blurred view. */
function flatPicture(this: Material, shader: { uniforms: Record<string, unknown>; fragmentShader: string }) {
  shader.uniforms.soft = this.userData.soft
  shader.fragmentShader = 'uniform float soft;\n' + shader.fragmentShader.replace(
    '#include <map_fragment>',
    'vec4 seen = texture2D(map, vMapUv, soft); seen.rgb /= max(seen.a, .0001); diffuseColor *= sRGBTransferEOTF(seen);',
  )
}
export class Space {
  readonly gl: WebGLRenderer
  private scene = new Scene()
  private camera = new PerspectiveCamera()
  private kept = new Map<string, Kept>()
  private lamps = new Map<string, { light: Light; kind: string }>()
  private usual: Object3D[] = []
  private soft = new AmbientLight(0xffffff, 0.35)
  /** From behind, only for people: it lets hair and shoulders stand out. */
  private edge = new DirectionalLight(0xcfe0ff, 1.7)
  private steps: DataTexture
  private helpers = new Group()
  private grid: GridHelper
  private tick = 0
  private ray = new Raycaster()
  private blur?: { shot: WebGLRenderTarget; sum: WebGLRenderTarget; quad: Mesh; flat: OrthographicCamera; scene: Scene }

  constructor() {
    const canvas = document.createElement('canvas')
    // Smooth edges come from a buffer of its own: with the built-in ones some drivers lose the first picture.
    this.gl = new WebGLRenderer({ canvas, alpha: true, antialias: false, premultipliedAlpha: true, powerPreference: 'high-performance' })
    this.gl.setPixelRatio(1)
    this.gl.setClearColor(0, 0)
    this.gl.shadowMap.enabled = true
    this.gl.shadowMap.type = PCFShadowMap
    this.gl.toneMapping = NeutralToneMapping
    const room = new PMREMGenerator(this.gl)
    this.scene.environment = room.fromScene(new RoomEnvironment(), 0.04).texture
    room.dispose()
    this.camera.matrixAutoUpdate = false
    this.gl.setTransparentSort((a, b) => a.groupOrder - b.groupOrder || a.renderOrder - b.renderOrder || (Math.abs(a.z - b.z) > 1e-7 ? b.z - a.z : (a.object.userData.order ?? 0) - (b.object.userData.order ?? 0)))
    // Without a light layer: one soft lamp from the upper left and light from the room.
    const key = new DirectionalLight(0xffffff, 2.4)
    key.position.set(-90, 140, 160)
    this.shade(key)
    this.edge.position.set(120, 130, -150)
    this.usual = [key, this.soft, this.edge]
    this.scene.add(...this.usual)
    this.steps = new DataTexture(new Uint8Array([90, 170, 255]), 3, 1, RedFormat)
    this.steps.minFilter = this.steps.magFilter = NearestFilter
    this.steps.needsUpdate = true
    this.grid = new GridHelper(400, 40, 0x8a929c, 0x4a4f57)
    // The bottom of the frame is the ground.
    this.grid.position.y = -50.05
    this.helpers.add(this.grid)
  }
  private shade(light: DirectionalLight | PointLight | SpotLight) {
    light.castShadow = true
    light.shadow.mapSize.set(2048, 2048)
    light.shadow.bias = -0.0006
    light.shadow.normalBias = 0.25
    light.shadow.radius = 3
    const c = light.shadow.camera as PerspectiveCamera & OrthographicCamera
    if (light instanceof DirectionalLight) Object.assign(c, { left: -180, right: 180, top: 180, bottom: -180 })
    Object.assign(c, { near: 1, far: 1200 })
    c.updateProjectionMatrix()
  }
  private free(k: Kept) {
    k.root.removeFromParent()
    k.texture?.dispose()
    for (const m of k.meshes) {
      if (k.own) m.geometry.dispose()
      for (const x of [m.material].flat()) if (k.own) x.dispose()
    }
  }
  private material(i: Item): Material {
    const color = new Color(i.color)
    if (i.solid?.mesh === 'floor') return new ShadowMaterial({ opacity: 0.45 })
    if (i.finish === 'toon') return new MeshToonMaterial({ color, gradientMap: this.steps })
    if (i.finish === 'flat') return new MeshBasicMaterial({ color, toneMapped: false })
    return new MeshStandardMaterial({ color, wireframe: i.finish === 'wire' })
  }
  private keep(i: Item): Kept {
    const own = !i.model
    const key = i.picture ? 'picture' + i.lit : JSON.stringify([i.solid ? solidKey(i.solid) : i.model!.size, i.finish, i.copies.count, i.model?.plain, !!i.model?.avatar])
    let k = this.kept.get(i.id)
    if (k && k.key !== key) {
      this.free(k)
      k = undefined
    }
    if (!k) {
      const root = new Group(),
        meshes: Mesh[] = []
      root.matrixAutoUpdate = false
      k = { key, root, meshes, used: 0, own }
      if (i.picture) {
        k.texture = new CanvasTexture(i.picture)
        // Handing a canvas over in the sRGB format takes twenty times as long, so the shader converts it.
        k.texture.premultiplyAlpha = true
        k.texture.anisotropy = 8
        k.texture.generateMipmaps = true
        const settings = { map: k.texture, transparent: true, side: DoubleSide, alphaTest: 0.01 }
        const paper = i.lit ? new MeshStandardMaterial({ ...settings, roughness: 0.8 }) : new MeshBasicMaterial({ ...settings, toneMapped: false })
        paper.userData.soft = { value: 0 }
        paper.onBeforeCompile = flatPicture
        const m = new Mesh(new PlaneGeometry(1, 1), paper)
        meshes.push(m)
        root.add(m)
      } else if (i.solid) {
        const material = this.material(i),
          geometry = solid(i.solid)
        for (let n = 0; n < i.copies.count; n++) {
          const m = new Mesh(geometry, material)
          meshes.push(m)
          root.add(m)
        }
        if (i.solid.mesh === 'plane') material.side = DoubleSide
      } else if (!i.model!.avatar) {
        for (let n = 0; n < i.copies.count; n++) {
          const copy = clone(i.model!.root)
          root.add(copy)
          if (!n && i.model!.motions.length) {
            k.mixer = new AnimationMixer(copy)
            k.mixer.clipAction(i.model!.motions[0]).play()
          }
          copy.traverse((o) => {
            if (!(o as Mesh).isMesh) return
            const m = o as Mesh
            if (i.model!.plain || i.finish) m.material = this.material(i)
            meshes.push(m)
          })
        }
      }
      this.kept.set(i.id, k)
    }
    k.used = ++this.tick
    return k
  }
  /** Called when a character that was still loading can be drawn. */
  static later = () => {}
  private act(i: Item, k: Kept, shown: Set<string>) {
    const avatar = i.model!.avatar!,
      rig = avatar.take(i.id, shown)
    if (!rig) {
      if (avatar.rigs.length < MOST) avatar.grow(avatar.rigs.length + 1).then(Space.later, () => {})
      return
    }
    if (k.rig !== rig) {
      k.rig = rig
      k.root.clear()
      k.meshes.length = 0
      rig.root.traverse((o) => void ((o as Mesh).isMesh && k.meshes.push(o as Mesh)))
    }
    k.root.add(rig.root)
    if (i.body) rig.pose(i.body, i.time, i.look)
  }
  private put(i: Item, order: number, shown: Set<string>) {
    const k = this.keep(i)
    if (i.model?.avatar) this.act(i, k, shown)
    k.root.matrix.copy(i.place)
    k.root.matrixWorldNeedsUpdate = true
    const scale = i.picture ? [i.wide, i.wide * i.tall, 1] : i.solid ? solidScale(i.solid).map((s) => s * i.wide) : [i.wide, i.wide, i.wide]
    k.root.children.forEach((o, n) => {
      o.scale.set(scale[0], scale[1], scale[2])
      const [x, y, z] = i.copies.step
      o.position.set(x * n, -y * n, -z * n)
      o.rotation.y = (i.copies.turn * n * Math.PI) / 180
    })
    if (k.texture && i.picture) {
      if (k.texture.image !== i.picture || k.texture.userData.w !== i.picture.width || k.texture.userData.h !== i.picture.height) {
        // A texture keeps its first size, so another size needs a fresh one on the card.
        k.texture.dispose()
        k.texture.image = i.picture
        k.texture.userData = { w: i.picture.width, h: i.picture.height }
      }
      k.texture.needsUpdate = true
    } else if (i.solid || i.model?.plain) {
      if (k.image !== i.image) {
        k.texture?.dispose()
        k.texture = undefined
        if (i.image) {
          const c = document.createElement('canvas')
          c.width = i.image.width
          c.height = i.image.height
          c.getContext('2d')!.drawImage(i.image, 0, 0)
          k.texture = new CanvasTexture(c)
          k.texture.colorSpace = SRGBColorSpace
          k.texture.anisotropy = 8
        }
        k.image = i.image
        for (const m of k.meshes) if ('map' in m.material) ((m.material as unknown as MeshBasicMaterial).map = k.texture ?? null), ((m.material as unknown as Material).needsUpdate = true)
      }
    }
    k.mixer?.setTime(i.time / 1000)
    const mine = !!i.solid || !!i.model?.plain || (!!i.finish && !i.model?.avatar)
    for (const mesh of k.meshes) {
      const casts = i.picture ? i.lit : i.solid?.mesh !== 'floor' && i.finish !== 'flat'
      mesh.castShadow = casts
      mesh.userData.order = order
      mesh.receiveShadow = i.picture ? i.lit : i.finish !== 'flat'
      for (const m of [mesh.material].flat() as MeshStandardMaterial[]) {
        // At the same depth the upper track is in front.
        m.polygonOffset = true
        m.polygonOffsetUnits = -2 * order
        if (!k.own && !mine && i.alpha >= 1 && !m.userData.faded) continue
        if (m instanceof ShadowMaterial) {
          m.opacity = 0.45 * i.alpha
          m.transparent = true
          continue
        }
        const see = i.alpha < 1 || i.add || !!i.picture
        if (m.transparent !== see && (k.own || mine || see)) (m.transparent = see), (m.needsUpdate = true)
        m.userData.faded = i.alpha < 1
        m.opacity = i.alpha
        if (i.add) m.blending = AdditiveBlending
        if (!mine) continue
        m.color.set(k.texture ? '#ffffff' : i.color)
        if (m instanceof MeshStandardMaterial) {
          m.metalness = i.metal
          m.roughness = i.rough
        }
        if (m.emissive) {
          m.emissive.set(i.color)
          m.emissiveIntensity = i.shine
        }
      }
    }
    this.scene.add(k.root)
  }
  private light(list: Lamp[], people: boolean) {
    for (const o of this.usual) o.visible = !list.length && (o !== this.edge || people)
    this.soft.intensity = people ? 0.12 : 0.35
    // Next to lamps that do not fade there is no light from the room either.
    this.scene.environmentIntensity = !list.length ? (people ? 0.42 : 0.6) : list.some((l) => l.even || l.kind === 'all') ? 0 : 0.35
    const ids = new Set(list.map((l) => l.id))
    for (const [id, l] of this.lamps)
      if (!ids.has(id) || list.find((x) => x.id === id)!.kind !== l.kind) {
        l.light.removeFromParent()
        l.light.dispose()
        this.lamps.delete(id)
      }
    for (const l of list) {
      let have = this.lamps.get(l.id)
      if (!have) {
        const light = l.kind === 'all' ? new AmbientLight() : l.kind === 'sun' ? new DirectionalLight() : l.kind === 'spot' ? new SpotLight() : new PointLight()
        if (!(light instanceof AmbientLight)) this.shade(light)
        this.lamps.set(l.id, (have = { light, kind: l.kind }))
      }
      const { light } = have
      light.color.set(l.color)
      light.castShadow = l.shadow && l.kind !== 'all'
      light.position.setFromMatrixPosition(l.place)
      const ahead = new Vector3(0, 0, -1).applyQuaternion(new Quaternion().setFromRotationMatrix(l.place))
      if (light instanceof DirectionalLight || light instanceof SpotLight) {
        light.target.position.copy(light.position).addScaledVector(ahead, 100)
        this.scene.add(light.target)
      }
      // At 100 % a lamp one frame height away lights a white wall fully.
      if (light instanceof DirectionalLight || light instanceof AmbientLight) light.intensity = l.power * Math.PI
      else {
        ;(light as PointLight).decay = l.even ? 0 : 2
        light.intensity = l.power * Math.PI * (l.even ? 1 : 1e4)
      }
      if (light instanceof SpotLight) {
        light.angle = Math.min(1.5, (l.cone * Math.PI) / 360)
        light.penumbra = l.soft
      }
      this.scene.add(light)
    }
  }
  private look(view: View, W: number, H: number, dx = 0, dy = 0) {
    const c = this.camera
    c.fov = (Math.atan(view.tall / 2) * 360) / Math.PI
    c.aspect = W / H
    c.near = 0.5
    c.far = 30000
    c.updateProjectionMatrix()
    c.matrix.copy(view.matrix)
    if (dx || dy) {
      // Seen from another point of the lens, with everything at the focus distance staying put.
      c.matrix.multiply(new Matrix4().makeTranslation(dx, dy, 0))
      const p = c.projectionMatrix.elements
      p[8] -= (p[0] * dx) / view.focus
      p[9] -= (p[5] * dy) / view.focus
      c.projectionMatrixInverse.copy(c.projectionMatrix).invert()
    }
    c.matrixWorldNeedsUpdate = true
    c.updateMatrixWorld(true)
  }
  /** Draw all items over nothing. `fine` is the number of lens points for the background blur, and of moments for a movement. `sweep` gives the view while the shutter is open, from 0 to 1. */
  draw(items: Item[], lamps: Lamp[], view: View, W: number, H: number, fine: number, guides?: { lines: Float32Array; grid: boolean }, sweep?: (u: number) => View): HTMLCanvasElement {
    const size = this.gl.getSize(new Vector2())
    if (size.x !== W || size.y !== H) this.gl.setSize(W, H, false)
    screen.value = H
    for (const k of this.kept.values()) k.root.removeFromParent()
    const shown = new Set(items.map((i) => i.id))
    items.forEach((i, n) => this.put(i, n, shown))
    this.light(lamps, items.some((i) => i.model?.avatar?.wear))
    this.scene.fog = view.haze > 0 ? new Fog(view.hazeColor, view.focus * 0.6, view.focus * (0.6 + 12 / (0.2 + view.haze / 12))) : null
    this.helpers.removeFromParent()
    if (guides) this.guide(guides)
    const going = guides || !sweep ? [] : this.going(items, sweep, H)
    this.shoot(view, W, H, (view.aperture > 0 && !guides) || going.length ? Math.max(1, fine) : 1, going.length ? sweep : undefined, going)
    if (this.kept.size > LIMIT + items.length) {
      for (const [id, k] of [...this.kept].sort((a, b) => a[1].used - b[1].used).slice(0, this.kept.size - LIMIT)) if (!shown.has(id)) (this.free(k), this.kept.delete(id))
    }
    return this.gl.domElement
  }
  private guide({ lines, grid }: { lines: Float32Array; grid: boolean }) {
    this.grid.visible = grid
    const old = this.helpers.children[1] as LineSegments | undefined
    if (old) (old.geometry.dispose(), old.removeFromParent())
    if (lines.length) {
      const g = new BufferGeometry()
      g.setAttribute('position', new Float32BufferAttribute(lines, 3))
      this.helpers.add(new LineSegments(g, new LineBasicMaterial({ color: helperColor, toneMapped: false })))
    }
    this.scene.add(this.helpers)
  }
  /** What moves across the picture while the shutter is open, and how many pixels far. */
  private going(items: Item[], sweep: (u: number) => View, H: number) {
    const [first, last] = [sweep(0), sweep(1)], eyes = [first, last].map((v) => new Matrix4().copy(v.matrix).invert())
    const list = items.flatMap((i) => {
      const k = this.kept.get(i.id)
      if (!k) return []
      const ends = i.moved ? [i.moved(0), i.moved(1)] : [i.place, i.place], at = (n: number, x: number, y: number) => {
        const p = new Vector3(x * i.wide, y * i.wide * (i.tall || 1), 0).applyMatrix4(ends[n]).applyMatrix4(eyes[n]), z = Math.max(1, -p.z) * [first, last][n].tall
        return [(p.x / z) * H, (p.y / z) * H]
      }
      const far = Math.max(...[[0, 0], [-0.5, -0.5], [0.5, 0.5], [-0.5, 0.5], [0.5, -0.5]].map(([x, y]) => ((a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]))(at(0, x, y), at(1, x, y))))
      return [{ i, k, far }]
    })
    return list.some((g) => g.far > 0.5) ? list : []
  }
  /** The average of many pictures from points across the lens is what a real lens sees. */
  private shoot(view: View, W: number, H: number, fine: number, sweep?: (u: number) => View, going: { i: Item; k: Kept; far: number }[] = []) {
    const gl = this.gl
    if (!this.blur) {
      const scene = new Scene(),
        make = (samples: number) => new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples, colorSpace: SRGBColorSpace, generateMipmaps: false })
      const shot = make(4),
        sum = make(0)
      const quad = new Mesh(
        new PlaneGeometry(2, 2),
        new ShaderMaterial({
          uniforms: { tex: { value: null }, part: { value: 1 } }, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, premultipliedAlpha: true, blending: AdditiveBlending,
          vertexShader: 'varying vec2 at; void main(){ at = uv; gl_Position = vec4(position.xy, 0., 1.); }',
          fragmentShader: 'varying vec2 at; uniform sampler2D tex; uniform float part; void main(){ gl_FragColor = texture2D(tex, at)*part; }',
        }),
      )
      scene.add(quad)
      this.blur = { shot, sum, quad, flat: new OrthographicCamera(-1, 1, 1, -1, 0, 1), scene }
      // Marked like this, a target gets the same finished colors as the screen.
      Object.assign(shot, { isXRRenderTarget: true })
    }
    const { shot, sum, quad, flat, scene } = this.blur
    shot.setSize(W, H)
    sum.setSize(W, H)
    const uniforms = (quad.material as ShaderMaterial).uniforms,
      wide = (view.aperture / 100) * view.focus * 0.12,
      auto = gl.autoClear
    if (fine === 1) {
      this.look(view, W, H)
      gl.setRenderTarget(shot)
      gl.render(this.scene, this.camera)
      uniforms.tex.value = shot.texture
      uniforms.part.value = 1
      gl.setRenderTarget(null)
      gl.render(scene, flat)
      return
    }
    // Between two lens points a blurred picture may lose its finest detail; without that the points show.
    const eye = new Matrix4().copy(view.matrix).invert(),
      soften = (on: boolean) => {
        for (const k of this.kept.values()) {
          const soft = k.root.parent && (k.meshes[0]?.material as Material | undefined)?.userData?.soft
          if (!soft) continue
          const far = Math.max(1, -new Vector3().setFromMatrixPosition(k.root.matrix).applyMatrix4(eye).z),
            gap = Math.max((wide * Math.abs(1 / far - 1 / view.focus) * H * 2) / view.tall / Math.sqrt(fine), (going.find((g) => g.k === k)?.far ?? 0) / fine)
          soft.value = on ? Math.max(0, Math.log2(Math.max(1, gap * 1.3))) : 0
        }
      }
    soften(true)
    // A step that meets every moment once.
    let jump = Math.max(1, Math.round(fine * 0.618))
    for (const shared = (a: number, b: number): number => (b ? shared(b, a % b) : a); shared(jump, fine) > 1; ) jump++
    gl.setRenderTarget(sum)
    gl.clear()
    for (let i = 0; i < fine; i++) {
      const r = wide * Math.sqrt((i + 0.5) / fine),
        a = i * 2.399963
      if (sweep) {
        // The moments are mixed, so that they do not go around the lens together.
        const u = (((i * jump) % fine) + 0.5) / fine
        for (const { i: item, k } of going) if (item.moved) (k.root.matrix.copy(item.moved(u)), (k.root.matrixWorldNeedsUpdate = true))
        this.look(sweep(u), W, H, Math.cos(a) * r, Math.sin(a) * r)
      } else this.look(view, W, H, Math.cos(a) * r, Math.sin(a) * r)
      gl.setRenderTarget(shot)
      gl.render(this.scene, this.camera)
      gl.shadowMap.autoUpdate = false
      uniforms.tex.value = shot.texture
      uniforms.part.value = 1 / fine
      gl.autoClear = false
      gl.setRenderTarget(sum)
      gl.render(scene, flat)
      gl.autoClear = auto
    }
    soften(false)
    if (sweep) {
      for (const { i, k } of going) (k.root.matrix.copy(i.place), (k.root.matrixWorldNeedsUpdate = true))
      this.look(view, W, H)
    }
    gl.shadowMap.autoUpdate = true
    uniforms.tex.value = sum.texture
    uniforms.part.value = 1
    gl.setRenderTarget(null)
    gl.render(scene, flat)
  }
  /** The nearest item under a point of the last picture, given from -1 to 1. */
  pick(x: number, y: number): { id: string; point: Vector3 } | undefined {
    this.ray.setFromCamera(new Vector2(x, y), this.camera)
    let best: { id: string; point: Vector3 } | undefined,
      near = Infinity
    for (const [id, k] of this.kept) {
      if (!k.root.parent) continue
      const hit = this.ray.intersectObject(k.root, true)[0]
      if (hit && hit.distance < near) (near = hit.distance), (best = { id, point: hit.point })
    }
    return best
  }
  /** Size of an item in world units, before its place is applied. */
  static size(i: Item): [number, number, number] {
    if (i.picture) return [i.wide, i.wide * i.tall, 0]
    if (i.model) return i.model.size.map((s) => s * i.wide) as [number, number, number]
    const s = i.solid!
    if (s.mesh === 'text') {
      const box = textBox(s)
      return [box[0] * 0.25 * i.wide, box[1] * 0.25 * s.tall * i.wide, 0.0625 * s.deep * i.wide]
    }
    return [i.wide, i.wide * s.tall, ['plane', 'floor'].includes(s.mesh) ? 0 : i.wide * s.deep]
  }
}
const boxes = new Map<string, [number, number]>()
function textBox(s: Solid): [number, number] {
  const key = solidKey(s)
  let b = boxes.get(key)
  if (!b) {
    const geometry = solid(s)
    geometry.computeBoundingBox()
    const { min, max } = geometry.boundingBox!
    b = [2 * Math.max(-min.x, max.x), 2 * Math.max(-min.y, max.y)]
    geometry.dispose()
    if (boxes.size > 200) boxes.clear()
    boxes.set(key, b)
  }
  return b
}
let only: Space | undefined | null
/** The one 3D renderer, or null on a device without WebGL2. */
export function space(): Space | null {
  if (only === undefined)
    try {
      only = new Space()
    } catch {
      only = null
    }
  return only
}
