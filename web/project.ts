// Portable project archives store each original asset once and the timeline as JSON.
import { BlobReader, BlobWriter, TextReader, TextWriter, ZipReader, ZipWriter, type FileEntry } from '@zip.js/zip.js'

export interface ProjectAsset {
  id: string
  name: string
  path: string
  size: number
  sha256: string
  duration_ms: number
}
export interface ProjectClip {
  id: string
  asset_id: string
  in_ms: number
  out_ms: number
  muted: boolean
}
export interface Project {
  schema_version: number
  project_id: string
  revision: number
  title: string
  assets: ProjectAsset[]
  clips: ProjectClip[]
  plugins: Record<string, unknown>
}

const MAX_FILES = 10_000
const MAX_PROJECT_BYTES = 2 * 1024 * 1024 * 1024
const pathSafe = (path: string) => path.length > 0 && path.length <= 1024 &&
  !path.startsWith('/') && !path.includes('\\') && !path.includes(':') &&
  path.split('/').every(part => part.length > 0 && part !== '.' && part !== '..')

export function validateProject(value: unknown): asserts value is Project {
  const p = value as Project
  if (!p || p.schema_version !== 1 || typeof p.project_id !== 'string' ||
      typeof p.title !== 'string' || !p.title.trim() || p.title.length > 256 ||
      !Array.isArray(p.assets) || !Array.isArray(p.clips) ||
      p.assets.length > MAX_FILES || p.clips.length > MAX_FILES * 10 ||
      !p.plugins || typeof p.plugins !== 'object' || Array.isArray(p.plugins)) {
    throw Error('Unsupported or invalid monoCut project.')
  }
  const ids = new Set<string>(), paths = new Set<string>()
  for (const a of p.assets) {
    if (!a || typeof a.id !== 'string' || !a.id || ids.has(a.id) ||
      typeof a.name !== 'string' || !Number.isSafeInteger(a.size) || a.size <= 0 ||
      !/^[a-f0-9]{64}$/i.test(a.sha256) || !pathSafe(a.path) || paths.has(a.path) ||
      !Number.isSafeInteger(a.duration_ms) || a.duration_ms < 0) {
      throw Error('Invalid or duplicate project asset.')
    }
    ids.add(a.id); paths.add(a.path)
  }
  const clipIds = new Set<string>()
  for (const c of p.clips) {
    const a = p.assets.find(asset => asset.id === c.asset_id)
    if (!c || typeof c.id !== 'string' || !c.id || clipIds.has(c.id) || !a ||
      !Number.isSafeInteger(c.in_ms) || !Number.isSafeInteger(c.out_ms) ||
      c.in_ms < 0 || c.out_ms <= c.in_ms || c.out_ms > a.duration_ms ||
      typeof c.muted !== 'boolean') throw Error('Invalid clip or missing asset reference.')
    clipIds.add(c.id)
  }
}

export async function writeProject(project: Project, files: Map<string, File>): Promise<Blob> {
  validateProject(project)
  const writer = new ZipWriter(new BlobWriter('application/vnd.monocut.project+zip'), {
    bufferedWrite: false,
    useWebWorkers: false,
  })
  await writer.add('project.json', new TextReader(JSON.stringify(project)))
  let total = 0
  for (const asset of project.assets) {
    const file = files.get(asset.id)
    if (!file || file.size !== asset.size) throw Error('Missing or changed asset ' + asset.name)
    total += file.size
    if (total > MAX_PROJECT_BYTES) throw Error('Project is too large to package in this browser.')
    await writer.add(asset.path, new BlobReader(file), { level: 0 })
  }
  return writer.close()
}

export async function readProject(file: Blob): Promise<{ project: Project; assets: Map<string, File> }> {
  const reader = new ZipReader(new BlobReader(file), { useWebWorkers: false })
  try {
    const entries = await reader.getEntries()
    if (entries.length < 1 || entries.length > MAX_FILES + 1) throw Error('Project contains too many files.')
    const byName = new Map<string, typeof entries[number]>()
    let total = 0
    for (const entry of entries) {
      if (entry.directory || !pathSafe(entry.filename) || byName.has(entry.filename)) {
        throw Error('Project archive contains an unsafe or duplicate path.')
      }
      total += entry.uncompressedSize
      if (total > MAX_PROJECT_BYTES) throw Error('Project is too large to open.')
      byName.set(entry.filename, entry)
    }
    const manifest = byName.get('project.json')
    if (!manifest || manifest.directory) throw Error('Project is missing project.json.')
    const project = JSON.parse(await manifest.getData(new TextWriter())) as unknown
    validateProject(project)
    if (byName.size !== project.assets.length + 1) throw Error('Project has unreferenced archive files.')
    const assets = new Map<string, File>()
    for (const asset of project.assets) {
      const maybeEntry = byName.get(asset.path)
      if (!maybeEntry || maybeEntry.directory) throw Error('Missing or incomplete asset ' + asset.name)
      const entry = maybeEntry as FileEntry
      if ( entry.uncompressedSize !== asset.size) throw Error('Missing or incomplete asset ' + asset.name)
      const blob = await entry.getData(new BlobWriter())
      const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))]
        .map(x => x.toString(16).padStart(2,'0')).join('')
      if (digest !== asset.sha256.toLowerCase()) throw Error('Checksum failed for ' + asset.name)
      assets.set(asset.id, new File([blob], asset.name))
    }
    return {project,assets}
  } finally {
    await reader.close()
  }
}
