// Portable project archives store each original asset once and the timeline as JSON.
import { BlobReader, BlobWriter, TextReader, TextWriter, ZipReader, ZipWriter, type FileEntry } from '@zip.js/zip.js'

export interface ProjectAsset {
  id: string
  name: string
  path: string
  size: number
  sha256: string
  durationMs: number
}
export interface ProjectClip {
  id: string
  assetId: string
  inMs: number
  outMs: number
  muted: boolean
}
export interface TextCue {
  id: string
  text: string
  startMs: number
  endMs: number
  kind: 'title' | 'subtitle'
  fontSize: number
  fontFamily: string
}
export interface Project {
  schemaVersion: number
  projectId: string
  revision: number
  title: string
  assets: ProjectAsset[]
  clips: ProjectClip[]
  textCues: TextCue[]
  exportSettings: Record<string, unknown>
  plugins: Record<string, unknown>
}

const sourceFiles = new Map<string,File>()
const MAX_FILES = 10_000
const MAX_PROJECT_BYTES = 2 * 1024 * 1024 * 1024
const pathSafe = (path: string) => path.length > 0 && path.length <= 1024 &&
  !path.startsWith('/') && !path.includes('\\') && !path.includes(':') &&
  path.split('/').every(part => part.length > 0 && part !== '.' && part !== '..')

export function validateProject(value: unknown): asserts value is Project {
  const p = value as Project
  if (!p || p.schemaVersion !== 1 || typeof p.projectId !== 'string' ||
      typeof p.title !== 'string' || !p.title.trim() || p.title.length > 256 ||
      !Array.isArray(p.assets) || !Array.isArray(p.clips) ||
      p.assets.length > MAX_FILES || p.clips.length > MAX_FILES * 10 ||
      !p.plugins || typeof p.plugins !== 'object' || Array.isArray(p.plugins)) {
    throw Error('Unsupported or invalid monoCut project.')
  }
  p.textCues ??= []
  const ids = new Set<string>(), paths = new Set<string>()
  for (const a of p.assets) {
    if (!a || typeof a.id !== 'string' || !a.id || ids.has(a.id) ||
      typeof a.name !== 'string' || !Number.isSafeInteger(a.size) || a.size <= 0 ||
      !/^[a-f0-9]{64}$/i.test(a.sha256) || !pathSafe(a.path) || paths.has(a.path) ||
      !Number.isSafeInteger(a.durationMs) || a.durationMs < 0) {
      throw Error('Invalid or duplicate project asset.')
    }
    ids.add(a.id); paths.add(a.path)
  }
  const clipIds = new Set<string>()
  for (const c of p.clips) {
    const a = p.assets.find(asset => asset.id === c.assetId)
    if (!c || typeof c.id !== 'string' || !c.id || clipIds.has(c.id) || !a ||
      !Number.isSafeInteger(c.inMs) || !Number.isSafeInteger(c.outMs) ||
      c.inMs < 0 || c.outMs <= c.inMs || c.outMs > a.durationMs ||
      typeof c.muted !== 'boolean') throw Error('Invalid clip or missing asset reference.')
    clipIds.add(c.id)
  }
  if (!Array.isArray(p.textCues) || p.textCues.length > 100_000) throw Error('Invalid text cues.')
  const cueIds = new Set<string>()
  for (const c of p.textCues) {
    if (!c || typeof c.id !== 'string' || !c.id || cueIds.has(c.id) ||
        typeof c.text !== 'string' || !c.text.trim() || c.text.length > 40_000 ||
        !Number.isSafeInteger(c.startMs) || !Number.isSafeInteger(c.endMs) || c.startMs < 0 || c.endMs <= c.startMs ||
        !['title','subtitle'].includes(c.kind) || !Number.isInteger(c.fontSize) || c.fontSize < 1 || c.fontSize > 512 ||
        !['','sans-serif','serif','monospace','system-ui'].includes(c.fontFamily)) throw Error('Invalid text cue.')
    cueIds.add(c.id)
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

export async function createProject(payload: {
  title:string
  assets:{id:string;name:string;url:string;duration:number}[]
  clips:{id:string;source:number;start:number;end:number;muted:boolean}[]
  textCues?:TextCue[]
  exportSettings:Record<string,unknown>
  projectMetadata?:Pick<Project,'projectId'|'revision'|'plugins'>
}): Promise<{project:Project; files:Map<string,File>}> {
  const files=new Map<string,File>()
  const assets:ProjectAsset[]=[]
  for(const item of payload.assets) {
    const file=sourceFiles.get(item.url)
    if(!file) throw Error('Source file is no longer available: '+item.name)
    const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer()))]
      .map(x=>x.toString(16).padStart(2,'0')).join('')
    const ext=item.name.includes('.')?item.name.split('.').pop()!:'bin'
    const path='media/'+item.id+'.'+ext.replace(/[^a-z0-9]/gi,'')
    assets.push({id:item.id,name:item.name,path,size:file.size,sha256:hash,durationMs:item.duration})
    files.set(item.id,file)
  }
  const metadata=payload.projectMetadata
  const project:Project={
    schemaVersion:1,projectId:metadata?.projectId || crypto.randomUUID(),revision:metadata?.revision || 0,title:payload.title,
    assets,clips:payload.clips.map(c=>({id:c.id,assetId:payload.assets[c.source].id,inMs:c.start,outMs:c.end,muted:c.muted})),
    textCues:payload.textCues || [],
    exportSettings:payload.exportSettings,plugins:metadata?.plugins || {}
  }
  validateProject(project)
  return {project,files}
}

export function registerSource(url:string,file:File){ sourceFiles.set(url,file) }
export function unregisterSource(url:string){ sourceFiles.delete(url) }
export function unregisterSources(){ sourceFiles.clear() }
