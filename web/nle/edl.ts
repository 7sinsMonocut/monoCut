// Edit lists (.edl) in the CMX 3600 form: one line for each cut, with four timecodes, and what the program
// that wrote it noted below. They know nothing of the size of a picture or of its place.
import { joined } from './davinci'
import { cdl, finish, frameOf, inFile, item, nameOf, numbersIn, pathOf, PICTURES, wayOf, type Known } from './exchange'
import { stand, type Effect, type Foreign, type Media, type Piece, type Timeline } from './model'

interface Event { number: string; reel: string; tracks: string; how: string; long: number; code: [string, string, string, string]; speed?: number; from?: string; to?: string; path?: string; sop?: number[]; sat?: number; marks: { code: string; label: string }[] }
const CODE = '\\d{1,2}[:;.]\\d{2}[:;.]\\d{2}[:;.,]\\d{2}'
const LINE = new RegExp(`^\\s*(\\d+)\\s+(.*?)\\s+(NONE|[AVB][\\w/]*)\\s+(C|D|K|KB|KO|W\\d+)\\s+(?:(\\d+)\\s+)?(${CODE})\\s+(${CODE})\\s+(${CODE})\\s+(${CODE})`, 'i')
const WIPES = (n: number) => (n >= 200 ? 'Clock Wipe' : n > 100 ? 'Oval Iris' : 'Edge Wipe')

export function readEdl(text: string, name: string, known?: Known): Foreign {
  const events: Event[] = []
  let title = '', drop = false
  for (const row of text.split(/\r\n?|\n/)) {
    const m = LINE.exec(row), last = events[events.length - 1], note = /^\s*\*\s*(.*)$/.exec(row)?.[1].trim() ?? ''
    if (m) {
      const [, number, reel, tracks, how, long, a, b, c, d] = m
      events.push({ number, reel, tracks: tracks.toUpperCase(), how: how.toUpperCase(), long: Number(long) || 0, code: [a, b, c, d], marks: [] })
    } else if (/^\s*TITLE:/i.test(row)) title ||= row.replace(/^\s*TITLE:/i, '').trim()
    else if (/^\s*FCM:/i.test(row)) drop ||= !/NON/i.test(row)
    else if (/^\s*M2\s/i.test(row) && last) {
      const speed = Number(/^\s*M2\s+.*?\s(-?\d+(?:\.\d+)?)\s+\d{1,2}[:;.]/i.exec(row)?.[1] ?? NaN)
      if (Number.isFinite(speed)) last.speed = speed
    } else if (note && last) {
      const said = (re: RegExp) => re.exec(note)?.[1].trim(), from = said(/^FROM CLIP NAME:\s*(.+)$/i), to = said(/^TO CLIP NAME:\s*(.+)$/i), path = said(/^(?:SOURCE FILE|FROM FILE|FROM CLIP|SOURCE FILE PATH|TO FILE|MEDIA FILE):\s*(.+)$/i), loc = /^LOC:\s*(\S+)\s+\S+\s*(.*)$/i.exec(note)
      if (from) last.from = from
      if (to) last.to = to
      if (path) last.path = path
      if (loc) last.marks.push({ code: loc[1], label: loc[2].trim().slice(0, 80) })
      if (/^ASC_SOP/i.test(note)) last.sop = numbersIn(note.replace(/^ASC_SOP:?/i, ''))
      if (/^ASC_SAT/i.test(note)) last.sat = numbersIn(note.replace(/^ASC_SAT:?/i, ''))[0]
    }
  }
  if (!events.length) throw Error('This is not an edit list.')
  // The rate is not in the file. The highest number of a frame tells what it can be.
  const codes = events.flatMap((e) => e.code), top = Math.max(...codes.map((c) => Number(c.slice(-2)))), semi = drop || codes.some((c) => c.includes(';'))
  const round = top >= 30 ? (top >= 50 ? 60 : 50) : semi || top >= 25 ? 30 : top === 24 ? 25 : 24, fps = semi ? (round * 1000) / 1001 : round, frame = 1000 / fps
  /** Seconds that have really gone by, also where the numbers jump over frames. */
  const second = (code: string) => {
    const [h, m, s, f] = code.split(/[:;.,]/).map(Number), all = h * 60 + m, skip = semi ? (all - Math.floor(all / 10)) * (round / 15) : 0
    return ((all * 60 + s) * round + f - skip) / fps
  }
  const media = new Map<string, Media>(), zero = Math.min(...events.map((e) => second(e.code[2]))), notes: string[] = [`An edit list does not say how many pictures a second has. ${Math.round(fps * 1000) / 1000} fits its numbers.`]
  const silent = !events.some((e) => /A|B|NONE/.test(e.tracks))
  const parts = events.map((e, i) => {
    // Of two lines with one number, the first is the shot that goes and the second the one that comes.
    const twin = events[i + 1]?.number === e.number && events[i + 1].how !== 'C' && e.how === 'C' ? events[i + 1] : undefined
    const called = (e.how !== 'C' ? e.to : undefined) ?? (twin ? (twin.from ?? e.from) : e.from) ?? '', path = pathOf(twin ? '' : (e.path ?? '')), file = called || nameOf(path) || e.reel
    return { e, file, path: path || file }
  }).filter(({ e }) => !/^(BL|BLACK)$/i.test(e.reel) || e.how !== 'C')
  for (const { file, path, e } of parts) if (!/^(BL|BLACK)$/i.test(e.reel) && !media.has(path)) media.set(path, { id: path, name: file, path, picture: true, sound: !silent || !PICTURES.test(file), still: PICTURES.test(file) && !/\.(exr|dpx)$/i.test(file) })
  const { W, H } = frameOf(parts.map(({ e, path }) => ({ id: path, length: second(e.code[3]) - second(e.code[2]) })), media, known)
  const line: Timeline = { id: 'list', name: title || name.replace(/\.edl$/i, ''), width: W, height: H, fps, length: 0, pieces: [], sounds: [], marks: [], captions: [] }, joins: Parameters<typeof joined>[1] = []
  for (const { e, path } of parts) {
    const start = (second(e.code[2]) - zero) * 1000, end = (second(e.code[3]) - zero) * 1000, inn = second(e.code[0]), out = second(e.code[1])
    for (const m of e.marks) line.marks.push({ at: (second(m.code) - zero) * 1000, label: m.label })
    if (e.how !== 'C' && e.long) {
      const called = e.how === 'D' ? 'Cross Dissolve' : e.how[0] === 'W' ? WIPES(Number(e.how.slice(1))) : 'Dissolve'
      joins.push({ start, end: start + e.long * frame, name: called, ...wayOf(called) })
    }
    const m = media.get(path)
    if (!(end > start) || !m || /^(BL|BLACK)$/i.test(e.reel)) continue
    const seen = known?.get(m.id), length = end - start, played = (out - inn) * 1000, speed = e.speed !== undefined ? e.speed / Math.round(fps) : Math.abs(played - length) > frame * 1.5 && played > 0 ? played / length : 1
    const base: Omit<Piece, 'id'> = { ...item({ name: m.name, what: { kind: 'media', id: m.id }, track: 0, start, end, from: m.still ? 0 : inFile(speed < 0 ? out - (length / 1000) * -speed : inn, undefined, seen) * 1000, speed: Math.abs(speed) < 1e-3 ? 0 : Math.abs(speed), ...(speed < 0 && { back: true }) }, W, H) }
    if (/V|B/.test(e.tracks)) {
      const size = { w: seen?.width || W, h: seen?.height || H }, color: Effect | undefined = cdl(e.sop ?? [1, 1, 1, 0, 0, 0, 1, 1, 1], e.sat)
      line.pieces.push({ ...item({ ...base, track: Math.max(0, Number(/V(\d+)/.exec(e.tracks)?.[1] ?? 1) - 1), loud: silent }, W, H), fit: 'contain', place: { ...stand(size.w, size.h), x: W / 2, y: H / 2 }, effects: color ? [color] : [] })
    }
    if (/A|B|NONE/.test(e.tracks)) line.sounds.push(item({ ...base, track: Math.max(0, Number(/A(\d+)/.exec(e.tracks)?.[1] ?? 1) - 1), loud: true }, W, H))
  }
  joined(line.pieces, joins, frame)
  return finish('an edit list', line.name, media, new Map([[line.id, line]]), notes)
}
