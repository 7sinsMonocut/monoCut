// The binary blocks inside projects of DaVinci Resolve: numbered fields, tables with names, and what
// packs them. Everything here takes damaged data without harm: it gives nothing or an error, and never
// more memory than the limit.
import { Decompress } from 'fzstd'

/** The most that one block may unpack to. */
const MOST = 128 * 1024 * 1024

export function fromHex(s: string): Uint8Array {
  const text = /\s/.test(s) ? s.replace(/\s+/g, '') : s, out = new Uint8Array(text.length >> 1)
  const digit = (c: number) => (c >= 48 && c <= 57 ? c - 48 : c >= 97 && c <= 102 ? c - 87 : c >= 65 && c <= 70 ? c - 55 : -1)
  for (let i = 0; i < out.length; i++) {
    const a = digit(text.charCodeAt(i * 2)), b = digit(text.charCodeAt(i * 2 + 1))
    if (a < 0 || b < 0) return new Uint8Array()
    out[i] = a * 16 + b
  }
  return out
}
const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength)
function joined(parts: Uint8Array[], size: number) {
  if (parts.length === 1) return parts[0]
  const out = new Uint8Array(size)
  let at = 0
  for (const p of parts) (out.set(p, at), (at += p.length))
  return out
}
function zstd(b: Uint8Array): Uint8Array {
  const parts: Uint8Array[] = []
  let size = 0
  const d = new Decompress((part) => {
    size += part.length
    if (size > MOST) throw Error('A part of this project is too large.')
    if (part.length) parts.push(part)
  })
  // In steps, so that the limit is noticed early.
  for (let at = 0; at < b.length; at += 65536) d.push(b.subarray(at, at + 65536), at + 65536 >= b.length)
  return joined(parts, size)
}
export async function inflate(b: Uint8Array): Promise<Uint8Array> {
  const reader = new Blob([b as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate')).getReader(), parts: Uint8Array[] = []
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.length
      if (size > MOST) throw Error('A part of this project is too large.')
      parts.push(value)
    }
  } catch (e) {
    // Bytes after the end are an error of their own, but what came before is whole.
    if (!parts.length || size > MOST) throw e
  }
  return joined(parts, size)
}
/** A block without what packs it. Nothing for a kind that is not known. */
export function unpack(b: Uint8Array): Uint8Array | undefined {
  if (b.length < 2) return
  if (b[0] === 0x80) return b.subarray(1)
  if (b[0] === 0x81) return zstd(b.subarray(1))
  if (b.length > 8) {
    const v = view(b), n = v.getUint32(4)
    if ((v.getUint32(0) === 2 || v.getUint32(0) === 0x2711) && n > 0 && n <= b.length - 8 && (b[8] === 0x80 || b[8] === 0x81)) return unpack(b.subarray(8, 8 + n))
  }
}

/** A message of numbered fields. It is read as far as its outer fields go, what is inside only when asked for. */
export class Fields {
  private list: [n: number, wire: number, from: number, to: number][] = []
  private v: DataView
  constructor(readonly bytes: Uint8Array) {
    this.v = view(bytes)
    let at = 0
    const end = bytes.length
    while (at < end) {
      const [tag, next] = this.varint(at), n = Math.floor(tag / 8), wire = tag % 8
      if (n < 1) throw Error('damaged fields')
      at = next
      let to = at
      if (wire === 0) to = this.varint(at)[1]
      else if (wire === 1) to = at + 8
      else if (wire === 5) to = at + 4
      else if (wire === 2) {
        const [size, start] = this.varint(at)
        at = start
        to = start + size
      } else throw Error('damaged fields')
      if (to > end) throw Error('damaged fields')
      this.list.push([n, wire, at, to])
      at = to
    }
  }
  static of(b: Uint8Array | undefined): Fields | undefined {
    if (b)
      try {
        return new Fields(b)
      } catch {
        return
      }
  }
  /** Numbers of more than 53 bits lose their last ones. */
  private varint(at: number): [number, number] {
    let v = 0, by = 1
    for (let i = 0; i < 10; i++) {
      if (at >= this.bytes.length) throw Error('damaged fields')
      const c = this.bytes[at++]
      v += (c & 127) * by
      if (!(c & 128)) return [v, at]
      by *= 128
    }
    throw Error('damaged fields')
  }
  private find = (n: number) => this.list.filter((f) => f[0] === n).pop()
  has = (n: number) => !!this.find(n)
  /** Which numbers are there. */
  names = () => [...new Set(this.list.map((f) => f[0]))]
  /** Any kind of number. */
  num(n: number, def = 0): number {
    const f = this.find(n)
    if (!f) return def
    const v = f[1] === 0 ? this.varint(f[2])[0] : f[1] === 5 ? this.v.getFloat32(f[2], true) : f[1] === 1 ? this.v.getFloat64(f[2], true) : def
    return Number.isFinite(v) ? v : def
  }
  /** A whole number as it is stored, for ones that are written as four bytes. */
  whole(n: number, def = 0): number {
    const f = this.find(n)
    return !f ? def : f[1] === 5 ? this.v.getUint32(f[2], true) : f[1] === 0 ? this.varint(f[2])[0] : def
  }
  raw(n: number): Uint8Array | undefined {
    const f = this.find(n)
    return f && f[1] === 2 ? this.bytes.subarray(f[2], f[3]) : undefined
  }
  raws = (n: number) => this.list.filter((f) => f[0] === n && f[1] === 2).map((f) => this.bytes.subarray(f[2], f[3]))
  sub = (n: number) => Fields.of(this.raw(n))
  all = (n: number) => this.raws(n).map(Fields.of).filter((x): x is Fields => !!x)
  text(n: number, def = ''): string {
    const b = this.raw(n)
    if (!b) return def
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(b)
    } catch {
      return def
    }
  }
}

export type Value = number | string | Uint8Array | null
/** A table with names, as the Qt library writes it. */
export function table(b: Uint8Array | undefined): Record<string, Value> {
  const out: Record<string, Value> = {}
  if (!b || b.length < 8) return out
  const v = view(b), wide = new TextDecoder('utf-16be')
  if (v.getUint32(0) !== 1) return out
  try {
    let at = 8
    for (let i = v.getUint32(4); i > 0; i--) {
      const long = v.getUint32(at), key = wide.decode(b.subarray(at + 4, at + 4 + long)), kind = v.getUint32(at + 4 + long)
      at += 9 + long
      if (kind === 10 || kind === 12) {
        const n = v.getUint32(at)
        at += 4
        if (n === 0xffffffff) {
          out[key] = null
          continue
        }
        if (at + n > b.length) break
        out[key] = kind === 10 ? wide.decode(b.subarray(at, at + n)) : b.subarray(at, at + n)
        at += n
      } else if (kind === 11) {
        // A list of texts, which nothing here needs.
        let n = v.getUint32(at)
        for (at += 4; n > 0 && at < b.length; n--) at += 4 + (v.getUint32(at) === 0xffffffff ? 0 : v.getUint32(at))
        out[key] = null
      } else if (kind === 1) out[key] = v.getUint8(at++)
      else if (kind === 2 || kind === 3) (out[key] = kind === 2 ? v.getInt32(at) : v.getUint32(at)), (at += 4)
      else if (kind === 4 || kind === 5) (out[key] = Number(kind === 4 ? v.getBigInt64(at) : v.getBigUint64(at))), (at += 8)
      else if (kind === 6) (out[key] = v.getFloat64(at)), (at += 8)
      else if (kind === 16) at += 9
      else break
    }
  } catch {
    // What was read until here is still right.
  }
  return out
}
export const bytesIn = (t: Record<string, Value>, key: string) => (t[key] instanceof Uint8Array ? (t[key] as Uint8Array) : undefined)
export const numberIn = (t: Record<string, Value>, key: string, def = 0) => (typeof t[key] === 'number' ? (t[key] as number) : def)
/** Numbers of eight bytes, one after the other. */
export function doubles(b: Uint8Array | undefined, little = true): number[] {
  if (!b) return []
  const v = view(b)
  return Array.from({ length: b.length >> 3 }, (_, i) => v.getFloat64(i * 8, little))
}
