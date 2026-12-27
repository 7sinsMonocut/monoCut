import { BlobReader, BlobWriter, ZipReader } from '@zip.js/zip.js'
import { connected, local } from './local'
import { searchMangaProvider } from './providers'

export async function* pageFiles(files: File[]) {
  for (const f of files) {
    if (!/\.(zip|cbz)$/i.test(f.name)) {
      yield f
      continue
    }
    const reader = new ZipReader(new BlobReader(f), { useWebWorkers: false })
    try {
      const entries = (await reader.getEntries()).filter(
        (e) =>
          !e.directory && !e.filename.startsWith('__MACOSX/') && /\.(png|jpe?g|webp)$/i.test(e.filename),
      )
      if (
        !entries.length ||
        entries.length > 2000 ||
        entries.reduce((n, e) => n + e.uncompressedSize, 0) > 512 * 1024 ** 2
      )
        throw Error('Choose a CBZ with 1–2000 pages under 512 MiB.')
      entries.sort((a, b) => a.filename.localeCompare(b.filename, 'en', { numeric: true }))
      for (const entry of entries)
        if (!entry.directory) {
          if (entry.uncompressedSize > 32 * 1024 ** 2) throw Error('Page exceeds 32 MiB.')
          yield new File([await entry.getData(new BlobWriter())], entry.filename.split('/').pop()!)
        }
    } finally {
      await reader.close()
    }
  }
}
export async function browse(query: string) {
  const fallback = searchMangaProvider(query)
  if (!connected) return fallback
  const { provider, series } = fallback,
    url = series[0].url
  const search = series[0].id === 'mangadex-search'
  const chapter = /\/chapters?[-/]/i.test(new URL(url).pathname)
  if (chapter) return { provider, series: [{ ...series[0], id: 'download' }] }
  const response = await local(
    search ? 'search' : 'chapters',
    { provider, url, query },
    new AbortController().signal,
  )
  const rows = JSON.parse(await response.text()) as { title: string; url: string }[]
  if (!rows.length) return fallback
  return { provider, series: rows.map((r) => ({ ...r, id: search ? 'browse' : 'download', provider })) }
}
