// The writing side of a documentary: reading a script, noticing which parts are still the same after a change,
// the prompt for an AI, and how pictures share the time of a part. Nothing here touches the page.
export interface Person { name: string; role: string }
export interface Card { kind: 'card'; /** The title of the film, instead of a chapter. */ film: boolean; title: string; sub: string }
export interface Part {
  kind: 'part'
  /** Made from the words, so a part keeps its voice and pictures when others change. */
  key: string
  text: string
  /** What the writer would like to see. */
  wishes: string[]
  names: Person[]
  places: string[]
  sources: string[]
  /** The words are a quotation by this person or text, and are shown large. */
  quote?: string
}
export interface Tale { items: (Card | Part)[]; problems: string[] }
export const isPart = (i: Card | Part): i is Part => i.kind === 'part'

/** Read aloud in one go. Longer paragraphs are divided between sentences. */
const LONGEST = 420
function hash(text: string) {
  let a = 0x811c9dc5, b = 0x1000193
  for (const c of text) {
    const n = c.codePointAt(0)!
    a = Math.imul(a ^ n, 0x01000193) >>> 0
    b = Math.imul(b ^ n, 0x85ebca6b) >>> 0
  }
  return (a.toString(36) + b.toString(36)).slice(0, 12)
}
/** Markdown and other signs that nobody says. */
const plain = (text: string) =>
  text.replace(/\[\d{1,3}\]/g, '').replace(/\*\*|__|`/g, '').replace(/(^|\s)[*_](\S[^*_]*)[*_](?=[\s.,!?;:]|$)/g, '$1$2').replace(/^\s*(?:narrator|voice[- ]?over|vo)\s*:\s*/i, '').replace(/\s+/g, ' ').replace(/\s([.,!?;:])/g, '$1').trim()
function divide(text: string) {
  if (text.length <= LONGEST) return [text]
  const out: string[] = [], pieces = Math.ceil(text.length / LONGEST), even = text.length / pieces
  let now = ''
  for (const s of text.match(/[^.!?。！？]+[.!?。！？]*["”’)]*\s*/g) ?? [text]) {
    if (now && now.length + s.length / 2 > even) (out.push(now.trim()), (now = ''))
    now += s
  }
  if (now.trim()) out.push(now.trim())
  return out
}
const halves = (text: string): [string, string] => {
  const i = text.indexOf('|')
  return i < 0 ? [text.trim(), ''] : [text.slice(0, i).trim(), text.slice(i + 1).trim()]
}
const KINDS: Record<string, string> = {
  picture: 'picture', pictures: 'picture', image: 'picture', photo: 'picture', video: 'picture', clip: 'picture', footage: 'picture', visual: 'picture',
  name: 'name', person: 'name', place: 'place', location: 'place', date: 'place', source: 'source', sources: 'source', quote: 'quote', title: 'title', check: 'check',
}
/** Paragraphs are parts, "# Title" is a chapter and lines in brackets say what is seen. */
export function readTale(script: string): Tale {
  const items: Tale['items'] = [], problems: string[] = [], seen = new Map<string, number>()
  type Notes = Pick<Part, 'wishes' | 'names' | 'places' | 'sources'>
  const none = (): Notes => ({ wishes: [], names: [], places: [], sources: [] })
  let waiting = none()
  const put = (text: string, notes: Notes, quote?: string) => {
    const pieces = divide(text)
    pieces.forEach((piece, i) => {
      const id = hash((quote === undefined ? '' : '"' + quote + '" ') + piece), n = (seen.get(id) ?? 0) + 1
      seen.set(id, n)
      const share = notes.wishes.filter((_, w) => Math.floor((w * pieces.length) / notes.wishes.length) === i)
      items.push({ kind: 'part', key: n > 1 ? `${id}-${n}` : id, text: piece, ...(i ? none() : notes), wishes: share, ...(quote === undefined ? {} : { quote }) })
    })
  }
  const lines = script.replace(/\r\n?/g, '\n').replace(/^\s*```\w*\s*$/gm, '').split('\n')
  let words: string[] = [], quotes: [string, string][] = []
  const finish = () => {
    const text = plain(words.join(' '))
    words = []
    if (!text && !quotes.length) return
    // What was noted belongs to the words. Without words it belongs to the quotation.
    if (text) (put(text, waiting), (waiting = none()))
    for (const [said, by] of quotes) (put(plain(said), waiting, by), (waiting = none()))
    quotes = []
  }
  lines.forEach((raw, n) => {
    const head = /^\s*#{1,6}\s+(.+?)\s*#*\s*$/.exec(raw)
    if (head) {
      finish()
      const [title, sub] = halves(plain(head[1]))
      if (title) items.push({ kind: 'card', film: false, title: title.slice(0, 120), sub: sub.slice(0, 160) })
      return
    }
    if (!raw.trim() || /^\s*([-*_])\1{2,}\s*$/.test(raw)) return finish()
    const rest = raw.replace(/[[【]\s*([\p{L} ]{1,24}?)\s*[:：]\s*([^\]】]*)[\]】]/gu, (_, word: string, value: string) => {
      const kind = KINDS[word.toLowerCase()], said = value.trim()
      if (!kind) problems.push(`Line ${n + 1}: "${word}" is not a note that monoCut knows, so it is left out.`)
      else if (!said) problems.push(`Line ${n + 1}: "${word}" is empty.`)
      else if (kind === 'picture') waiting.wishes.push(said.slice(0, 300))
      else if (kind === 'name') {
        const [name, role] = halves(said)
        waiting.names.push({ name: name.slice(0, 80), role: role.slice(0, 120) })
      } else if (kind === 'place') waiting.places.push(said.slice(0, 80))
      else if (kind === 'source') waiting.sources.push(said.slice(0, 200))
      else if (kind === 'check') problems.push(`Line ${n + 1}: the writer was not sure. ${said}`)
      else if (kind === 'quote') quotes.push(halves(said))
      else {
        finish()
        const [title, sub] = halves(said)
        items.push({ kind: 'card', film: true, title: title.slice(0, 120), sub: sub.slice(0, 160) })
      }
      return ' '
    })
    if (/[[【][^\]】]*$/.test(rest) && !/[\]】]/.test(rest)) problems.push(`Line ${n + 1}: a bracket is not closed, so its words would be read aloud.`)
    if (rest.trim()) words.push(rest.trim())
  })
  finish()
  // Notes after the last words still count.
  const last = items.filter(isPart).pop()
  if (last) for (const k of ['wishes', 'names', 'places', 'sources'] as const) (last[k] as unknown[]).push(...waiting[k])
  return { items, problems }
}

/** Words that say something. Little ones are in every sentence. */
function wordsOf(text: string) {
  const all = text.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [], long = all.filter((w) => w.length > 3)
  return new Set(long.length > 2 ? long : all)
}
/** Which earlier part each changed part came from, so that its pictures stay. */
export function carry(before: Part[], now: Part[]) {
  const kept = new Set(now.map((p) => p.key)), known = new Set(before.map((p) => p.key)), out = new Map<string, string>()
  const free = before.filter((p) => !kept.has(p.key)).map((p) => ({ key: p.key, words: wordsOf(p.text) }))
  for (const p of now) {
    if (known.has(p.key)) continue
    const mine = wordsOf(p.text)
    let best = -1, most = 0.45
    free.forEach((f, i) => {
      const both = [...mine].filter((w) => f.words.has(w)).length, share = both / Math.max(1, Math.min(mine.size, f.words.size))
      if (share > most) (most = share), (best = i)
    })
    if (best >= 0) out.set(p.key, free.splice(best, 1)[0].key)
  }
  return out
}

export type Move = '' | 'in' | 'out' | 'left' | 'right' | 'still'
export const MOVES: [Move, string][] = [['', 'Automatic move'], ['in', 'Move closer'], ['out', 'Move back'], ['left', 'Move left'], ['right', 'Move right'], ['still', 'No move']]
export interface Camera { fit: 'cover' | 'blur'; scale: [number, number]; x: [number, number]; y: number }
/**
 * A slow move over a still picture. `wide` is its shape against the frame: 1 is the same, 2 twice as wide.
 * The frame is never empty at an edge.
 */
export function camera(wide: number, ms: number, turn: number, move: Move = ''): Camera {
  const seconds = ms / 1000
  // Much of a tall picture would be cut away, so all of it is shown.
  if (wide < 0.6) {
    const by = move === 'still' ? 0 : Math.min(7, seconds * 0.8), out = move === 'out' || (!move && turn % 2 === 1)
    return { fit: 'blur', scale: out ? [92 + by, 92] : [92, 92 + by], x: [50, 50], y: 50 }
  }
  // Faces are mostly in the upper half of a picture.
  const y = wide < 1 ? 50 + (1 / wide - 1) * 100 * 0.18 : 50
  const kind = move || (wide > 1.3 ? (turn % 2 ? 'left' : 'right') : turn % 2 ? 'out' : 'in')
  if (kind === 'still') return { fit: 'cover', scale: [100, 100], x: [50, 50], y }
  if (kind === 'in' || kind === 'out') {
    const by = Math.min(14, 3 + seconds * 1.1)
    return { fit: 'cover', scale: kind === 'in' ? [100, 100 + by] : [100 + by, 100], x: [50, 50], y }
  }
  // Sideways: a picture that just fits is enlarged a little to have room for it.
  const scale = wide > 1.2 ? 100 : 112, room = ((Math.max(1, wide) * scale) / 100 - 1) * 50, by = Math.min(room, Math.max(2, seconds * 1.6))
  // The camera moves to the right when the picture moves to the left.
  return { fit: 'cover', scale: [scale, scale], x: kind === 'right' ? [50 + by, 50 - by] : [50 - by, 50 + by], y }
}
/** Longer than this, one picture gets a second view. */
const LOOK_MS = 9000
/** How long each picture of a part stays, and which part of a long look it is. */
export function shares(ms: number, pictures: number) {
  const each = ms / Math.max(1, pictures), views = Math.max(1, Math.round(each / LOOK_MS)), out: { picture: number; view: number; from: number; to: number }[] = []
  const all = Math.max(1, pictures) * views
  for (let i = 0; i < all; i++) out.push({ picture: Math.floor(i / views), view: i % views, from: Math.round((ms * i) / all), to: Math.round((ms * (i + 1)) / all) })
  return out
}
/** Pieces of a film clip that fill `need`: as it is, a little slower, or once more from the start. */
export function fill(length: number, need: number) {
  if (length >= need) return [{ from: 0, to: Math.round(need), speed: 1 }]
  const times = Math.max(1, Math.ceil((need * 0.6) / length)), each = need / times, speed = Math.min(1, length / each)
  return Array.from({ length: times }, () => ({ from: 0, to: Math.round(each * speed), speed: Math.round(speed * 1000) / 1000 }))
}

/** What an AI needs to write a script in this form, without making anything up. */
export function talePrompt({ about, minutes, language, notes }: { about: string; minutes: number; language: string; notes: string }) {
  return `# Write the script of a short documentary

Subject: ${about || '(I will tell you in my next message)'}
Language: ${language}
Length: about ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}, which is about ${Math.round((minutes * 135) / 10) * 10} spoken words

## Facts
- Use only facts from my notes below or from sources that you can name. Never invent names, dates, numbers or quotations.
- Name the source of every important fact in a [source: …] line. Do not make up sources.
- Where you are not sure, add [check: what I should look up]. Better one fact less than a wrong one.
- Only quote words that somebody really said or wrote, with the person or text they come from.

## Story
- Begin with a question, a surprising moment or a concrete scene, not with a definition.
- Every part leads to the next one. Explain what a viewer without any knowledge needs, when it is needed.
- Write for the ear: short sentences, plain words, one thought at a time. End with what it means today.

## Form
Answer with the script only, exactly in this form:

[title: Title of the film | a short second line]

# Title of the first chapter

[picture: what is seen, concrete enough to search for or to draw]
[place: Place, year]
Two to four sentences that are read aloud. One paragraph is one part of the film.

[picture: another picture]
[picture: a second one for a longer paragraph]
[name: Name of the person | who this is]
[source: Author, title, year]
The next paragraph.

[quote: The exact words | who said them]

- Leave an empty line between paragraphs. Keep each paragraph under 60 words.
- Every paragraph has at least one [picture: …]. Everything in brackets is seen, not read aloud.
- No other headings, lists, comments or directions for sound and music.

## My notes
${notes.trim() || '(none: use well-known facts only and mark everything that I should check)'}
`
}

/** What a project stores. */
export interface Shot { id: string; move?: Move; credit?: string }
export interface Kept { script: string; shots: Record<string, Shot[]>; notes?: string; about?: string; times?: string }
/** What a project file says is put right rather than believed. */
export function readKept(raw: unknown): Kept | undefined {
  const r = raw as Kept | undefined
  if (!r || typeof r !== 'object' || Array.isArray(r)) return
  const text = (v: unknown, most: number) => (typeof v === 'string' ? v.slice(0, most) : '')
  const shots: Kept['shots'] = {}
  if (r.shots && typeof r.shots === 'object')
    for (const [key, list] of Object.entries(r.shots).slice(0, 5000))
      if (/^[a-z0-9]{1,16}(-\d{1,4})?$/.test(key) && Array.isArray(list))
        shots[key] = list.slice(0, 100).filter((s) => s && typeof s.id === 'string' && s.id.length <= 200).map((s) => ({
          id: s.id, ...(MOVES.some(([m]) => m && m === s.move) ? { move: s.move } : {}), ...(typeof s.credit === 'string' && s.credit ? { credit: s.credit.slice(0, 200) } : {}),
        }))
  return { script: text(r.script, 500000), shots, ...(r.notes ? { notes: text(r.notes, 500000) } : {}), ...(r.about ? { about: text(r.about, 500) } : {}), ...(r.times ? { times: text(r.times, 20000) } : {}) }
}
