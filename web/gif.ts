// Small GIF89a writer: per-frame median-cut palette, ordered dithering and LZW.
export class Gif {
  private out: Uint8Array[] = []
  constructor(private w: number, private h: number) {
    const head = new Uint8Array(13 + 19)
    head.set([71, 73, 70, 56, 57, 97, w & 255, w >> 8, h & 255, h >> 8, 0x70, 0, 0])
    head.set([0x21, 0xff, 11, ...[...'NETSCAPE2.0'].map((c) => c.charCodeAt(0)), 3, 1, 0, 0, 0], 13)
    this.out.push(head)
  }
  add(rgba: Uint8ClampedArray, delayCs: number) {
    const { w, h } = this
    // Median cut over a 15-bit histogram.
    const counts = new Uint32Array(32768)
    for (let i = 0; i < rgba.length; i += 4) counts[((rgba[i] >> 3) << 10) | ((rgba[i + 1] >> 3) << 5) | (rgba[i + 2] >> 3)]++
    const colors: number[] = []
    for (let i = 0; i < 32768; i++) if (counts[i]) colors.push(i)
    const part = (c: number, ch: number) => (c >> (10 - ch * 5)) & 31
    type Box = { list: number[]; ch: number; span: number; n: number }
    const box = (list: number[]): Box => {
      let ch = 0, span = -1, n = 0
      for (const c of list) n += counts[c]
      for (let k = 0; k < 3; k++) {
        let lo = 31, hi = 0
        for (const c of list) {
          const v = part(c, k)
          if (v < lo) lo = v
          if (v > hi) hi = v
        }
        if (hi - lo > span) { span = hi - lo; ch = k }
      }
      return { list, ch, span, n }
    }
    const boxes = [box(colors)]
    while (boxes.length < 256) {
      let pick = -1, best = 0
      boxes.forEach((b, i) => {
        const s = b.span * Math.sqrt(b.n)
        if (b.list.length > 1 && s > best) { best = s; pick = i }
      })
      if (pick < 0) break
      const b = boxes[pick]
      b.list.sort((x, y) => part(x, b.ch) - part(y, b.ch))
      let half = b.n / 2, cut = 0
      while (cut < b.list.length - 1 && half > 0) half -= counts[b.list[cut++]]
      cut = Math.max(1, cut)
      boxes.splice(pick, 1, box(b.list.slice(0, cut)), box(b.list.slice(cut)))
    }
    const palette = new Uint8Array(768)
    const map = new Int16Array(32768).fill(-1)
    boxes.forEach((b, i) => {
      const sum = [0, 0, 0]
      for (const c of b.list) {
        map[c] = i
        for (let k = 0; k < 3; k++) sum[k] += part(c, k) * counts[c]
      }
      for (let k = 0; k < 3; k++) palette[i * 3 + k] = Math.round(((sum[k] / Math.max(1, b.n)) * 255) / 31)
    })
    const near = (c: number) => {
      if (map[c] >= 0) return map[c]
      const r = (part(c, 0) * 255) / 31, g = (part(c, 1) * 255) / 31, b = (part(c, 2) * 255) / 31
      let at = 0, d = Infinity
      for (let i = 0; i < boxes.length; i++) {
        const e = (palette[i * 3] - r) ** 2 + (palette[i * 3 + 1] - g) ** 2 + (palette[i * 3 + 2] - b) ** 2
        if (e < d) { d = e; at = i }
      }
      return (map[c] = at)
    }
    const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]
    const pixels = new Uint8Array(w * h)
    for (let y = 0, i = 0, p = 0; y < h; y++)
      for (let x = 0; x < w; x++, i += 4, p++) {
        const d = bayer[(y & 3) * 4 + (x & 3)] / 2 - 3.75
        const q = (v: number) => Math.max(0, Math.min(255, v + d)) >> 3
        pixels[p] = near((q(rgba[i]) << 10) | (q(rgba[i + 1]) << 5) | q(rgba[i + 2]))
      }
    this.out.push(
      Uint8Array.from([0x21, 0xf9, 4, 4, delayCs & 255, delayCs >> 8, 0, 0, 0x2c, 0, 0, 0, 0, w & 255, w >> 8, h & 255, h >> 8, 0x87]),
      palette,
      lzw(pixels),
    )
  }
  finish() {
    return new Blob([...this.out, Uint8Array.of(0x3b)] as BlobPart[], { type: 'image/gif' })
  }
}
function lzw(pixels: Uint8Array) {
  const bytes: number[] = [8]
  let block: number[] = [], bits = 0, held = 0, size = 9, next = 258
  let table = new Map<number, number>()
  const flush = () => {
    if (block.length) bytes.push(block.length, ...block)
    block = []
  }
  const put = (code: number) => {
    held |= code << bits
    bits += size
    while (bits >= 8) {
      block.push(held & 255)
      if (block.length === 255) flush()
      held >>>= 8
      bits -= 8
    }
  }
  put(256)
  let prefix = pixels[0]
  for (let i = 1; i < pixels.length; i++) {
    const key = (prefix << 8) | pixels[i], known = table.get(key)
    if (known !== undefined) { prefix = known; continue }
    put(prefix)
    if (next < 4096) {
      table.set(key, next)
      if (next === 1 << size && size < 12) size++
      next++
    } else {
      put(256)
      table = new Map()
      size = 9
      next = 258
    }
    prefix = pixels[i]
  }
  put(prefix)
  put(257)
  if (bits) block.push(held & 255)
  flush()
  bytes.push(0)
  return Uint8Array.from(bytes)
}
