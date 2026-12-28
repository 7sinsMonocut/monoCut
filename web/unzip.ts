import { BlobReader, BlobWriter, ZipReader } from '@zip.js/zip.js'
/** The files of a finished job by name. */
export async function unzip(blob: Blob) {
  const reader = new ZipReader(new BlobReader(blob), { useWebWorkers: false }),
    out = new Map<string, Blob>()
  for (const e of await reader.getEntries()) if (!e.directory) out.set(e.filename, await e.getData(new BlobWriter()))
  await reader.close()
  return out
}
