import { BlobReader, BlobWriter, ZipReader } from '@zip.js/zip.js'
/** The files in a zip by name. With `most`, one that unpacks to more bytes is refused, for files that come from strangers. */
export async function unzip(blob: Blob, most = Infinity) {
  const reader = new ZipReader(new BlobReader(blob), { useWebWorkers: false }),
    out = new Map<string, Blob>()
  let size = 0
  try {
    for (const e of await reader.getEntries()) {
      if (e.directory) continue
      size += e.uncompressedSize
      if (size > most || out.size > 5000) throw Error('This file is too large to unpack here.')
      const file = await e.getData(new BlobWriter())
      // The size a zip gives for itself may be a lie.
      if ((size += Math.max(0, file.size - e.uncompressedSize)) > most) throw Error('This file is too large to unpack here.')
      out.set(e.filename, file)
    }
  } finally {
    await reader.close()
  }
  return out
}
