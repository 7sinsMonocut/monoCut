import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'

// The promise is kept, so an automatic save and one by hand never read the same file twice.
const cache = new WeakMap<Blob, Promise<string>>()
export function checksum(file: Blob) {
  let made = cache.get(file)
  if (!made) {
    cache.set(file, (made = digest(file)))
    made.catch(() => cache.delete(file))
  }
  return made
}
async function digest(file: Blob) {
  // The browser's own code is many times faster, but wants the whole file at once.
  if (file.size <= 64 * 1024 * 1024 && globalThis.crypto?.subtle)
    return bytesToHex(new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer())))
  const hash = sha256.create()
  const stream = file.stream().getReader()
  try {
    let last = performance.now()
    for (;;) {
      const { value, done } = await stream.read()
      if (done) break
      hash.update(value)
      if (performance.now() - last > 30) {
        await new Promise((resolve) => setTimeout(resolve, 0))
        last = performance.now()
      }
    }
    return bytesToHex(hash.digest())
  } finally {
    stream.releaseLock()
  }
}
