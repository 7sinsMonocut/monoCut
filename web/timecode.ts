// The timecode a recording begins with. Cameras put it into MP4 and MOV files as a track of one number,
// and exchange files of other editors count from it.
const text = (v: DataView, at: number) => String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3))
/** The boxes inside a part of a file, as name, start and end of their content. */
function* boxes(v: DataView, from: number, to: number): Generator<[string, number, number]> {
  for (let at = from; at + 8 <= to; ) {
    let size = v.getUint32(at), head = 8
    if (size === 1 && at + 16 <= to) (size = Number(v.getBigUint64(at + 8))), (head = 16)
    else if (!size) size = to - at
    if (size < head || at + size > to) return
    yield [text(v, at + 4), at + head, at + size]
    at += size
  }
}
const inside = (v: DataView, from: number, to: number, ...path: string[]): [number, number] | undefined => {
  let part: [number, number] | undefined = [from, to]
  for (const name of path) {
    const found: [string, number, number] | undefined = part && [...boxes(v, part[0], part[1])].find((b) => b[0] === name)
    part = found && [found[1], found[2]]
  }
  return part
}
/** Seconds at which the timecode of a file begins, when it has one. */
export async function timecodeOf(file: Blob): Promise<number | undefined> {
  let at = 0
  for (let n = 0; n < 64 && at + 16 <= file.size; n++) {
    const h = new DataView(await file.slice(at, at + 16).arrayBuffer()), name = text(h, 4)
    let size = h.getUint32(0)
    if (size === 1) size = Number(h.getBigUint64(8))
    if (!n && !['ftyp', 'moov', 'mdat', 'wide', 'free', 'skip'].includes(name)) return
    if (name !== 'moov') {
      if (size < 8) return
      at += size
      continue
    }
    if (size > 256e6) return
    const v = new DataView(await file.slice(at, size ? at + size : file.size).arrayBuffer())
    for (const [kind, a, b] of boxes(v, 8, v.byteLength)) {
      if (kind !== 'trak') continue
      const who = inside(v, a, b, 'mdia', 'hdlr')
      if (!who || who[1] - who[0] < 12 || text(v, who[0] + 8) !== 'tmcd') continue
      const table = inside(v, a, b, 'mdia', 'minf', 'stbl'), about = table && inside(v, ...table, 'stsd'), short = table && inside(v, ...table, 'stco'), long = table && inside(v, ...table, 'co64')
      // Entry: size, name, 6 empty bytes, reference, 4 empty bytes, flags, time scale, length of a frame, frames a second.
      if (!about || about[1] - about[0] < 8 + 33) return
      const entry = about[0] + 8, scale = v.getUint32(entry + 24), frame = v.getUint32(entry + 28)
      const spot = short && short[1] - short[0] >= 12 ? v.getUint32(short[0] + 8) : long && long[1] - long[0] >= 16 ? Number(v.getBigUint64(long[0] + 8)) : 0
      if (!spot || !scale || !frame || spot + 4 > file.size) return
      const frames = new DataView(await file.slice(spot, spot + 4).arrayBuffer()).getInt32(0)
      // The number counts real frames, also where the shown timecode skips some.
      return frames < 0 ? undefined : (frames * frame) / scale
    }
    return
  }
}
