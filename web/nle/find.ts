// Which files a timeline needs, and which of the chosen files they are.
import type { Effect, Foreign, Media, Timeline } from './model'

const plain = (name: string) => name.toLowerCase().normalize('NFC'), stem = (name: string) => plain(name).replace(/\.[^.]*$/, '')
const parts = (path: string) => plain(path).split(/[\\/]+/).filter(Boolean)
/** The file for a source: the same name, or else the same name with another ending. Of several the one in the most alike folder. */
export function match(media: Pick<Media, 'name' | 'path' | 'table'>, files: File[]): File | undefined {
  const own = parts(media.path || media.name), name = own[own.length - 1] ?? plain(media.name)
  const near = (f: File) => {
    const other = parts((f as { webkitRelativePath?: string }).webkitRelativePath || f.name)
    let n = 0
    while (n < own.length && n < other.length && own[own.length - 1 - n] === other[other.length - 1 - n]) n++
    return n
  }
  const same = files.filter((f) => plain(f.name) === name), list = same.length || media.table ? same : files.filter((f) => stem(f.name) === stem(name))
  return list.sort((a, b) => near(b) - near(a))[0]
}
/** Color tables and scripts lie beside the project of Resolve, and a grade only knows their names. */
export function tablesOf(e: Effect): string[] {
  return [...[e.p[NODE_TABLE], e.p.DCTLs].flatMap((v) => (typeof v === 'string' ? [v.replace(/^[*'"]+/, '')] : [])), ...looksIn(e)].filter((v) => /\.(cube|dctl)$/i.test(v))
}
/** Lumetri and “Apply Color LUT” of Adobe keep the name somewhere in a block of data. */
export function looksIn(e: Effect, from = 0, to = 30): string[] {
  if (!/^ADBE (Lumetri|Apply Color LUT)/.test(e.match)) return []
  return Object.entries(e.p).flatMap(([id, v]) => {
    if (!(v instanceof Uint8Array) || v.length <= 8 || v.length >= 4096 || Number(id) < from || Number(id) >= to) return []
    const name = /[^\\/\0]+\.(cube|look|3dl|itx)/i
    const got = name.exec(new TextDecoder('utf-16le').decode(v)) ?? name.exec(new TextDecoder().decode(v))
    return got ? [got[0]] : []
  })
}
/** What is said about a table or a script that is not there. */
export const missing = (name: string) => (/\.(cube|dctl)$/i.test(name) ? `“${name}”. Add that file to monoCut and open this again` : `“${name}”, a kind of file that monoCut cannot read`)
/** The setting of a node of Resolve that names its table. */
export const NODE_TABLE = '860000a1'
export const lastOf = (path: string) => path.split(/[\\/]+/).pop() ?? path
export const tableId = (path: string) => 'table:' + plain(lastOf(path))
/** Every source that a timeline and those inside of it need. */
export function needed(f: Foreign, id: string): Media[] {
  const out = new Map<string, Media>(), seen = new Set<string>()
  const add = (line: Timeline | undefined) => {
    if (!line || seen.has(line.id)) return
    seen.add(line.id)
    for (const p of line.pieces) for (const e of p.effects) if (e.on) for (const path of tablesOf(e)) out.set(tableId(path), { id: tableId(path), name: lastOf(path), path, picture: false, sound: false, table: true })
    for (const p of [...line.pieces, ...line.sounds])
      if (p.what.kind === 'line') add(f.lines.get(p.what.id))
      else if (p.what.kind === 'media') {
        const m = f.media.get(p.what.id)
        if (m) out.set(m.id, m)
      }
  }
  add(f.lines.get(id))
  return [...out.values()]
}
