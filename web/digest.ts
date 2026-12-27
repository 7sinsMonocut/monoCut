import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'

const cache = new WeakMap<Blob, string>()
export async function checksum(file: Blob) {
  const known = cache.get(file)
  if (known) return known
  const digest = sha256.create()
  const stream = file.stream().getReader()
  try {
    let last = performance.now()
    for (;;) {
      const { value, done } = await stream.read()
      if (done) break
      digest.update(value)
      if (performance.now() - last > 30) {
        await new Promise((resolve) => setTimeout(resolve, 0))
        last = performance.now()
      }
    }
    const hex = bytesToHex(digest.digest())
    cache.set(file, hex)
    return hex
  } finally {
    stream.releaseLock()
  }
}
