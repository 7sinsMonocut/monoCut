// What the readers of exchange files share. Such files say where every cut is, but often neither how large
// a picture is nor at which timecode a file begins. That is asked of the files once the person has chosen them.
import { stand, type Effect, type Foreign, type Media, type Piece, type Timeline } from './model'

/** What a chosen file told: its size, how long it is, and the second at which its own timecode begins. */
export interface Seen { width: number; height: number; length: number; code?: number }
export type Known = Map<string, Seen>
export const PICTURES = /\.(png|jpe?g|gif|webp|bmp|tiff?|tga|exr|dpx|psd|heic|avif|svg)$/i
export const SOUNDS = /\.(wav|mp3|m4a|aac|flac|ogg|opus|aiff?|wma)$/i

/** The path that a link to a file stands for. */
export function pathOf(url: string) {
  const plain = url.trim().replace(/^file:\/\/(localhost)?/i, '').replace(/^\/([a-z]:)/i, '$1')
  try {
    return decodeURIComponent(plain)
  } catch {
    return plain
  }
}
export const nameOf = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? ''

let made = 0
/** An item that lies in the frame just as it is. */
export const item = (own: Pick<Piece, 'name' | 'what' | 'track' | 'start' | 'end'> & Partial<Piece>, W: number, H: number): Piece => ({
  id: 'e' + ++made, from: 0, speed: 1, place: stand(W, H), blend: 'normal', effects: [], masks: [], gain: 1, pan: 0, loud: false, hidden: false, own: true, notes: [], ...own,
})
/** The moment of a file that a timecode means. `at` and `starts` are seconds. */
export function inFile(at: number, starts: number | undefined, seen: Seen | undefined) {
  const begin = seen?.code ?? starts
  if (begin !== undefined && at >= begin - 0.05) return Math.max(0, at - begin)
  // Nobody knows where the file begins. Cameras mostly count from a whole hour.
  const long = seen?.length ? seen.length / 1000 : Infinity
  return at < Math.min(3600, long) ? at : at % 3600 < long ? at % 3600 : 0
}
/** The size of the frame when a file does not tell: that of the source which is seen longest. */
export function frameOf(list: { id: string; length: number }[], media: Map<string, Media>, known: Known | undefined) {
  const sum = new Map<string, number>()
  for (const { id, length } of list) {
    const m = media.get(id), w = m?.width ?? known?.get(id)?.width, h = m?.height ?? known?.get(id)?.height
    if (w && h) sum.set(w + 'x' + h, (sum.get(w + 'x' + h) ?? 0) + length)
  }
  const [w, h] = ([...sum].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '1920x1080').split('x').map(Number), k = Math.min(1, 3840 / Math.max(w, h))
  return { W: Math.max(2, Math.round((w * k) / 2) * 2), H: Math.max(2, Math.round((h * k) / 2) * 2) }
}
/** Which way a transition goes, from its name. */
export function wayOf(name: string): { way?: number } {
  const way = /\b(right|left|down|up)\b/i.exec(name)?.[1].toLowerCase()
  return way ? { way: { right: 0, left: 1, down: 2, up: 3 }[way] } : {}
}
/** The color correction that nearly every program can pass on: slope, offset and power for each color, and saturation. */
export function cdl(sop: number[], sat = 1): Effect | undefined {
  if (sop.length !== 9 || ![...sop, sat].every(Number.isFinite)) return
  if (sop.every((v, i) => Math.abs(v - (i > 2 && i < 6 ? 0 : 1)) < 1e-6) && Math.abs(sat - 1) < 1e-6) return
  return { match: 'ASC CDL', name: 'Color correction (CDL)', on: true, p: { ...Object.fromEntries(sop.map((v, i) => ['sop'[Math.floor(i / 3)] + 'rgb'[i % 3], v])), sat } }
}
export const numbersIn = (s: string) => (s.match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? []).map(Number)

/** The same sound on several tracks, one for each of its channels, is one sound. */
export function together(sounds: Piece[]): Piece[] {
  const out: Piece[] = [], seen = new Map<string, Piece>()
  for (const s of sounds) {
    const key = s.what.kind === 'media' ? [s.what.id, Math.round(s.start), Math.round(s.end), Math.round(s.from), s.hidden].join('|') : ''
    const twin = key ? seen.get(key) : undefined
    if (twin && twin.track !== s.track) {
      // One of them on the left and one on the right is how it was.
      if (typeof twin.pan === 'number' && typeof s.pan === 'number' && Math.abs(twin.pan + s.pan) < 0.01) twin.pan = 0
      continue
    }
    if (key && !twin) seen.set(key, s)
    out.push(s)
  }
  return out
}
/** Closes a reader: lengths, and the timelines in the order to offer them. */
export function finish(app: string, name: string, media: Map<string, Media>, lines: Map<string, Timeline>, notes: string[], first: string[] = []): Foreign {
  for (const l of lines.values()) l.length = Math.max(1, l.length, ...l.pieces.map((p) => p.end), ...l.sounds.map((p) => p.end), ...l.captions.map((c) => c.to))
  const inner = new Set([...lines.values()].flatMap((l) => [...l.pieces, ...l.sounds].map((p) => (p.what.kind === 'line' ? p.what.id : '')))), many = (l: Timeline) => l.pieces.length + l.sounds.length
  const order = [...lines.values()].filter((l) => many(l) && !l.id.includes('#')).sort((a, b) => Number(first.includes(b.id)) - Number(first.includes(a.id)) || Number(inner.has(a.id)) - Number(inner.has(b.id)) || many(b) - many(a)).map((l) => l.id)
  return { app, name, media, lines, order, notes }
}
/** Text of a file, whichever way its letters were written. */
export function lettersOf(b: Uint8Array) {
  const kind = b[0] === 0xff && b[1] === 0xfe ? 'utf-16le' : b[0] === 0xfe && b[1] === 0xff ? 'utf-16be' : 'utf-8'
  try {
    return new TextDecoder(kind, { fatal: kind === 'utf-8' }).decode(b)
  } catch {
    return new TextDecoder('windows-1252').decode(b)
  }
}
