// Which files a timeline needs, and which of the chosen files they are.
import type { Foreign, Media, Timeline } from './model'

const plain = (name: string) => name.toLowerCase().normalize('NFC'), stem = (name: string) => plain(name).replace(/\.[^.]*$/, '')
const parts = (path: string) => plain(path).split(/[\\/]+/).filter(Boolean)
/** The file for a source: the same name, or else the same name with another ending. Of several the one in the most alike folder. */
export function match(media: Pick<Media, 'name' | 'path'>, files: File[]): File | undefined {
  const own = parts(media.path || media.name), name = own[own.length - 1] ?? plain(media.name)
  const near = (f: File) => {
    const other = parts((f as { webkitRelativePath?: string }).webkitRelativePath || f.name)
    let n = 0
    while (n < own.length && n < other.length && own[own.length - 1 - n] === other[other.length - 1 - n]) n++
    return n
  }
  const same = files.filter((f) => plain(f.name) === name), list = same.length ? same : files.filter((f) => stem(f.name) === stem(name))
  return list.sort((a, b) => near(b) - near(a))[0]
}
/** Every source that a timeline and those inside of it need. */
export function needed(f: Foreign, id: string): Media[] {
  const out = new Map<string, Media>(), seen = new Set<string>()
  const add = (line: Timeline | undefined) => {
    if (!line || seen.has(line.id)) return
    seen.add(line.id)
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
