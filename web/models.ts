// 3D files (GLB, OBJ, STL) as objects that fit a box one unit wide.
import { AnimationClip, Box3, Group, Mesh, MeshStandardMaterial, Object3D, Vector3 } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'

export interface Model {
  root: Object3D
  motions: AnimationClip[]
  /** Size compared to the width. */
  size: [number, number, number]
  /** The file has no colors of its own, so the material settings apply. */
  plain: boolean
}
export const MODEL_FILES = '.glb,.gltf,.obj,.stl'
export const isModelFile = (f: File) => /\.(glb|gltf|obj|stl)$/i.test(f.name)
export async function readModel(file: File): Promise<Model> {
  if (file.size > 256 * 1024 * 1024) throw Error('Choose a 3D file under 256 MB.')
  const kind = file.name.split('.').pop()!.toLowerCase()
  const inner = new Group()
  let motions: AnimationClip[] = [],
    plain = false
  try {
    if (kind === 'obj') {
      inner.add(new OBJLoader().parse(await file.text()))
      plain = true
    } else if (kind === 'stl') {
      inner.add(new Mesh(new STLLoader().parse(await file.arrayBuffer()), new MeshStandardMaterial()))
      // Files for 3D printing have Z pointing up.
      inner.rotation.x = -Math.PI / 2
      plain = true
    } else {
      const loader = new GLTFLoader()
      // Only what is inside the file: a project never fetches anything by itself.
      loader.manager.setURLModifier((url) => (/^(blob|data):/.test(url) ? url : 'data:,'))
      const made = await loader.parseAsync(kind === 'glb' ? await file.arrayBuffer() : await file.text(), '')
      inner.add(made.scene)
      motions = made.animations
    }
  } catch (e) {
    const why = String((e as Error)?.message ?? e)
    throw Error(/draco|ktx|meshopt/i.test(why) ? 'This 3D file is compressed in a way monoCut cannot read. Export it from Blender as GLB without compression.' : 'This 3D file could not be read. Export it as GLB with everything inside.')
  }
  const box = new Box3().setFromObject(inner),
    size = box.getSize(new Vector3()),
    most = Math.max(size.x, size.y, size.z)
  if (!(most > 0) || !Number.isFinite(most)) throw Error('There is no object in this 3D file.')
  const root = new Group(),
    k = 1 / most
  inner.scale.multiplyScalar(k)
  inner.position.sub(box.getCenter(new Vector3()).multiplyScalar(k))
  root.add(inner)
  return { root, motions, size: [size.x * k, size.y * k, size.z * k], plain }
}
