// The writing side of a recap: panel numbers, the hand-off prompt, checking the reply,
// the story so far, and text cleaned up for a voice. No imports.

export interface PanelRef {
  /** chapter_page_panel, such as 001_004_02. */
  code: string
  id: string
}
export type Memory = {
  summary?: string
  events?: string[]
  characters?: Record<string, unknown>
  places?: Record<string, unknown>
  terms?: Record<string, unknown>
  threads?: unknown
  faces?: Record<string, string>
}
export type Upload = { titles?: string[]; labels?: string[]; panels?: string[]; description?: string }
export interface Reply {
  lines: Map<string, string>
  skips: Map<string, string>
  memory?: Memory
  upload?: Upload
}
export interface Issue {
  code: string
  text: string
  /** Notes are worth a look; problems stop the build. */
  note?: boolean
}
export const SKIPS: Record<string, string> = {
  credits: 'Credits', ad: 'Advert', blank: 'Blank', duplicate: 'Repeats another panel', title: 'Title page',
  merged: 'Shown with the next narrated panel', merged_prev: 'Shown with the previous narrated panel',
}
const pad = (n: number, size: number) => String(n).padStart(size, '0')
export const codeOf = (chapter: number, page: number, panel: number) => `${pad(chapter, 3)}_${pad(page, 3)}_${pad(panel, 2)}`

// --- Story so far ------------------------------------------------------------
const plain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
/** Combine chapters in order. A later null removes an earlier entry. */
export function foldMemory(list: (Memory | undefined | null)[]) {
  const all: Required<Pick<Memory, 'characters' | 'places' | 'terms'>> & { threads: unknown; faces: Record<string, string> } = {
    characters: {}, places: {}, terms: {}, threads: undefined, faces: {},
  }
  for (const m of list) {
    if (!m) continue
    for (const key of ['characters', 'places', 'terms'] as const)
      for (const [name, v] of Object.entries(plain(m[key]) ? m[key]! : {})) {
        const old = all[key][name]
        if (v === null) delete all[key][name]
        else all[key][name] = plain(old) && plain(v) ? { ...old, ...v } : v
      }
    if (m.threads !== undefined) all.threads = m.threads
    for (const [name, code] of Object.entries(m.faces ?? {})) all.faces[name] = code
  }
  return all
}
function storySoFar(earlier: { title: string; memory?: Memory }[]) {
  const known = earlier.filter((c) => c.memory)
  if (!known.length) return 'This is the first chapter you are given, so introduce people as they appear.'
  const all = foldMemory(known.map((c) => c.memory))
  const out: string[] = []
  for (const [i, c] of known.entries()) {
    // Recent chapters in detail, older ones in one line.
    const recent = i >= known.length - 4 && c.memory!.events?.length
    out.push(`${c.title}: ` + (recent ? '\n' + c.memory!.events!.map((e) => '  - ' + e).join('\n') : (c.memory!.summary ?? '')))
  }
  for (const key of ['characters', 'places', 'terms'] as const)
    if (Object.keys(all[key]).length) out.push(`${key[0].toUpperCase()}${key.slice(1)}:\n` + Object.entries(all[key]).map(([n, v]) => `  - ${n}: ${typeof v === 'string' ? v : JSON.stringify(v)}`).join('\n'))
  if (all.threads) out.push('Open questions: ' + (typeof all.threads === 'string' ? all.threads : JSON.stringify(all.threads)))
  return out.join('\n')
}

// --- Hand-off ------------------------------------------------------------------
export interface Handoff {
  series: string
  chapter: string
  codes: string[]
  language: string
  earlier: { title: string; memory?: Memory }[]
  upload: boolean
}
export function prompt({ series, chapter, codes, language, earlier, upload }: Handoff) {
  const [a, b] = [codes[0], codes[1] ?? codes[0]]
  return `# Write the narration for a recap video

You get a PDF of one comic chapter. Every panel is outlined and labelled with a code such as ${a}. The video shows each panel while its narration is read aloud, so the text must follow the pictures.

Series: ${series}
Chapter: ${chapter}
Language: ${language}
Panels, in reading order (${codes.length}): ${codes.join(', ')}

## How to write
- Read the whole chapter first. Then tell it as one flowing story, in the present tense, to someone who has never read a comic and does not know this one.
- Every panel is its own shot, so every panel gets its own words: one or two short, simple sentences, about 6 to 25 words. Quick action needs only a few, and a reveal can take more.
- The words belong to what that panel shows. Do not tell something before its panel comes or after it is gone. Who speaks, who reacts and what changes is enough for a small panel.
- Let each sentence lead into the next panel, so the lines read together as one story.
- Explain words of this world, such as skills, ranks, places and titles, in passing when they first come up.
- Say what happens and why it matters. Turn dialogue into told story and do not use quotation marks.
- Use names as soon as they are known, and spell them the same way every time.
- Never mention the panel, the page, the reader, the artist or the narrator. No links, no emoji, no headings.
- Write numbers and signs the way they are spoken.
- Only tell what the pictures show or the story so far says. Put anything you could not read or understand in "problems".

## Skipping
Every code needs an entry. Tell nearly all of them, because a picture without words makes people feel that they missed something. Only when a panel holds nothing at all to tell, write "skip " and one reason:
${Object.entries(SKIPS).map(([k, v]) => `- skip ${k}: ${v.toLowerCase()}`).join('\n')}

## The story so far
${storySoFar(earlier)}

## Your answer
Reply with this JSON and nothing else:
\`\`\`json
{
  "narration": {
    "chapter": ${JSON.stringify(chapter)},
    "problems": [],
    "panels": { "${a}": "…", "${b}": "…" }
  },
  "memory": {
    "summary": "the chapter in two sentences",
    "events": ["what happened, in order"],
    "characters": { "Name": "who they are and how things stand now" },
    "places": {}, "terms": {}, "threads": ["questions still open"],
    "faces": { "Name": "code of a panel that shows them clearly" }
  }${upload ? `,
  "upload": {
    "titles": ["three different titles, 20 to 92 characters, each ending with | Manga Recap"],
    "labels": ["three matching thumbnail texts, at most 28 characters"],
    "panels": ["three codes of striking panels, one for each thumbnail"],
    "description": "two short paragraphs without spoilers for the ending"
  }` : ''}
}
\`\`\`
If the answer is too long for one message, stop after a complete panel. You will be asked for the rest.`
}

// --- Reading the reply -----------------------------------------------------------
/** Parse the JSON in a reply, keeping what arrived when it was cut off part-way. */
export function parseLoose(raw: string): { data: unknown; cut: boolean } {
  const start = raw.indexOf('{')
  if (start < 0) throw Error('There is no JSON in this reply. Copy the whole answer, starting at the first {.')
  const text = raw.slice(start).replace(/[\u201c\u201d](?=\s*[:,}\]])|(?<=[{,[:]\s*)[\u201c\u201d]/g, '"')
  const stack: string[] = []
  let quoted = false, safe = 0, tail: string[] = []
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '\\') i++
      else if (c === '"') quoted = false
      continue
    }
    if (c === '"') quoted = true
    else if (c === '{' || c === '[') {
      stack.push(c === '{' ? '}' : ']')
      ;(safe = i + 1), (tail = stack.slice())
    } else if (c === '}' || c === ']') {
      stack.pop()
      if (!stack.length) return { data: JSON.parse(clean(text.slice(0, i + 1))), cut: false }
      ;(safe = i + 1), (tail = stack.slice())
    } else if (c === ',') (safe = i), (tail = stack.slice())
  }
  return { data: JSON.parse(clean(text.slice(0, safe) + tail.reverse().join(''))), cut: true }
}
// Raw line breaks inside strings and commas before a closing bracket are the usual slips.
const clean = (t: string) => {
  let out = '', quoted = false
  for (let i = 0; i < t.length; i++) {
    const c = t[i]
    if (quoted && c === '\\') out += c + t[++i]
    else if (quoted && c === '\n') out += '\\n'
    else if (quoted && c < ' ') out += ' '
    else {
      if (c === '"') quoted = !quoted
      out += c
    }
  }
  return out.replace(/"(?:[^"\\]|\\.)*"|,(\s*[}\]])/g, (m, end) => end ?? m)
}
export function readReply(raw: string): Reply & { cut: boolean; patch: boolean; problems: string[] } {
  const { data, cut } = parseLoose(raw)
  if (!plain(data)) throw Error('The reply is not a JSON object.')
  const patch = plain(data.patch)
  const part = (patch ? data.patch : (data.narration ?? data)) as Record<string, unknown>
  if (!plain(part.panels)) throw Error('The reply has no "panels" list.')
  const lines = new Map<string, string>(), skips = new Map<string, string>()
  for (const [code, v] of Object.entries(part.panels)) {
    const text = String(v ?? '').trim(), skip = /^skip\b[\s:_-]*(\w*)/i.exec(text)
    if (skip && text.length < 40) (skips.set(code, skip[1].toLowerCase()), lines.delete(code))
    else (lines.set(code, text), skips.delete(code))
  }
  const memory = plain(data.memory) ? data.memory : plain(part.memory) ? part.memory : undefined
  return {
    lines, skips, cut, patch, memory: memory as Memory | undefined,
    upload: plain(data.upload) ? (data.upload as Upload) : undefined,
    problems: Array.isArray(part.problems) ? part.problems.map(String).filter(Boolean) : [],
  }
}
/** Repair what has only one sensible repair. Returns how many lines changed. */
export function autofix(r: Reply, names: string[]) {
  let changed = 0
  const known = new Map(names.filter((n) => n.length > 2).map((n) => [n.toLowerCase(), n]))
  for (const [code, was] of r.lines) {
    let t = was
      .replace(/\s*(\[\d+\]|【[^】]*】|\(?https?:\/\/\S+\)?)/g, '')
      .replace(/[\u201c\u201d"\u00ab\u00bb]([^\s"\u201c\u201d]+(?:\s[^\s"\u201c\u201d]+){0,3})[\u201c\u201d"\u00ab\u00bb]/g, '$1')
      .replace(/[*_`#]+/g, '')
      .replace(/\s+/g, ' ')
      .replace(/\s+([.,!?;:])/g, '$1')
      .trim()
    t = t.replace(/[\p{Lu}][\p{L}'’-]+/gu, (w) => known.get(w.toLowerCase()) ?? w)
    if (t !== was) (r.lines.set(code, t), changed++)
  }
  return changed
}
const META = /\b(this|the|next|previous|final|last|first) (panel|page|chapter|scene|image|frame)\b|\bwe (?:can )?(see|are shown|cut to|get a look)\b|\bthe (narrator|reader|viewer|artist|author)\b|\b(on|in) (?:the )?screen\b/i
export function check(r: Reply, codes: string[], cut = false): Issue[] {
  const out: Issue[] = [], wanted = new Set(codes)
  const missing = codes.filter((c) => !r.lines.has(c) && !r.skips.has(c))
  if (missing.length > 6 && cut) out.push({ code: missing[0], text: `The reply stopped early. ${missing.length} panels are still to come.` })
  else for (const c of missing) out.push({ code: c, text: 'Missing from the reply.' })
  for (const c of [...r.lines.keys(), ...r.skips.keys()]) if (!wanted.has(c)) out.push({ code: c, text: 'There is no panel with this code.', note: true })
  const told = (i: number) => !!r.lines.get(codes[i])
  codes.forEach((c, i) => {
    const skip = r.skips.get(c)
    if (skip !== undefined) {
      if (!(skip in SKIPS)) out.push({ code: c, text: `“skip ${skip}” is not one of the reasons.` })
      else if (skip === 'merged' && !codes.some((_, k) => k > i && told(k))) out.push({ code: c, text: 'Merged with the next panel, but nothing after it has narration.' })
      else if (skip === 'merged_prev' && !codes.some((_, k) => k < i && told(k))) out.push({ code: c, text: 'Merged with the previous panel, but nothing before it has narration.' })
      return
    }
    const t = r.lines.get(c)
    if (t === undefined) return
    if (!t) return out.push({ code: c, text: 'Empty narration.' })
    if (/["\u201c\u201d\u00ab\u00bb]/.test(t)) out.push({ code: c, text: 'Contains quotation marks. Tell the dialogue instead.' })
    if (/https?:|www\.|\b\w+\.(com|net|org)\b/i.test(t)) out.push({ code: c, text: 'Contains a web address.' })
    const meta = META.exec(t)
    if (meta) out.push({ code: c, text: `Talks about the page itself (“${meta[0]}”).` })
    const words = t.split(/\s+/).length
    if (words > 90) out.push({ code: c, text: `${words} words is long for one picture.`, note: true })
  })
  const silent = codes.filter((c) => /^merged/.test(r.skips.get(c) ?? '') && wanted.has(c))
  if (silent.length > 3 && silent.length > codes.length * 0.1) out.push({ code: silent[0], text: `${silent.length} panels are shown without a sentence of their own. Viewers follow more easily when every panel is told.`, note: true })
  if (codes.length && !codes.some((_, i) => told(i)) && !missing.length) out.push({ code: codes[0], text: 'Every panel is skipped, so there is nothing to narrate.' })
  if (r.memory) {
    const bad = (['characters', 'places', 'terms', 'faces'] as const).filter((k) => r.memory![k] !== undefined && !plain(r.memory![k]))
    if (bad.length || (r.memory.events !== undefined && !Array.isArray(r.memory.events))) out.push({ code: '', text: 'The story notes have the wrong shape: ' + [...bad, ...(Array.isArray(r.memory.events ?? []) ? [] : ['events'])].join(', ') + '.', note: true })
  }
  return out
}
export function fixRequest(issues: Issue[], codes: string[], chapter: string) {
  const list = issues.filter((i) => !i.note)
  const affected = codes.filter((c) => list.some((i) => i.code === c))
  const early = list.find((i) => i.text.startsWith('The reply stopped early'))
  const wanted = early ? codes.slice(codes.indexOf(early.code)) : affected
  return `Some of the narration needs another pass. Answer with this JSON only, holding just these panels:
\`\`\`json
{ "patch": { "chapter": ${JSON.stringify(chapter)}, "panels": { ${wanted.slice(0, 2).map((c) => `"${c}": "…"`).join(', ')} } } }
\`\`\`
${list.map((i) => `- ${i.code ? i.code + ': ' : ''}${i.text}`).join('\n')}
Panels to send: ${wanted.join(', ')}
The rules from the first message still apply: no quotation marks, nothing about panels or pages, and "skip <reason>" for panels without narration.`
}
export function merge(old: Reply, next: Reply): Reply {
  const lines = new Map(old.lines), skips = new Map(old.skips)
  for (const [c, t] of next.lines) (lines.set(c, t), skips.delete(c))
  for (const [c, t] of next.skips) (skips.set(c, t), lines.delete(c))
  return { lines, skips, memory: next.memory ?? old.memory, upload: next.upload ?? old.upload }
}
/** Which narrated panel each picture is shown with. Left-out panels are absent. */
export function groups(codes: string[], r: Reply) {
  const out: { code: string; pictures: string[] }[] = []
  let waiting: string[] = []
  for (const c of codes) {
    const skip = r.skips.get(c)
    if (r.lines.get(c)) {
      out.push({ code: c, pictures: [...waiting, c] })
      waiting = []
    } else if (skip === 'merged') waiting.push(c)
    else if (skip === 'merged_prev' && out.length) out[out.length - 1].pictures.push(c)
  }
  return out
}
// --- For the voice -----------------------------------------------------------------
export function speakable(text: string) {
  return text
    .replace(/\$\s?(\d[\d,.]*\d|\d)/g, '$1 dollars')
    .replace(/€\s?(\d[\d,.]*\d|\d)/g, '$1 euros')
    .replace(/(\d)\s?%/g, '$1 percent')
    .replace(/(^|\s)#(\d+)/g, '$1number $2')
    .replace(/(^|[^\d/])(\d+)\/(\d+)(?![\d/])/g, '$1$2 out of $3')
    .replace(/\s&\s/g, ' and ')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\s*[\u2013\u2014]\s*/g, ', ')
    .replace(/\u2026|\.{2,}/g, '.')
    .normalize('NFKD')
    // Latin accents only: marks carry the vowels in Bengali, Hindi and Arabic.
    .replace(/(\p{Script=Latin})[\u0300-\u036f]+/gu, '$1')
    .normalize('NFC')
    .replace(/[^\p{L}\p{M}\p{N}\s.,!?;:'()।。、-]/gu, ' ')
    // Sound effects left in Japanese or Korean trip up an English voice.
    .replace(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u30fc]+/gu, (m) => (/\p{Script=Latin}{3}/u.test(text) ? ' ' : m))
    .replace(/([!?.,])\1+/g, '$1')
    .replace(/[!?]{2,}/g, '?')
    .replace(/,\s*([.!?])/g, '$1')
    .replace(/\s+/g, ' ')
    .replace(/\s([.,!?;:])/g, '$1')
    .trim()
}
/** A comfortable reading time when there is no recording. */
export const readingMs = (text: string) => Math.max(1800, Math.round((text.split(/\s+/).filter(Boolean).length / 2.6) * 1000 + 350))
/** Break narration into captions of about two short lines, timed by length. */
export function captions(text: string, start: number, length: number, limit = 64) {
  const parts: string[] = []
  for (const sentence of text.match(/[^.!?。]+[.!?。]*\s*/g) ?? [text]) {
    let line = ''
    const words = sentence.trim().split(/\s+/)
    const rows = Math.ceil(sentence.trim().length / limit),
      even = Math.ceil(sentence.trim().length / rows) + 6
    for (const w of words) {
      if (line && (line + ' ' + w).length > Math.min(limit, even)) {
        parts.push(line)
        line = w
      } else line = line ? line + ' ' + w : w
    }
    if (line) parts.push(line)
  }
  const total = parts.reduce((n, p) => n + p.length + 6, 0)
  let at = start
  return parts.map((p) => {
    const next = at + ((p.length + 6) / total) * length
    const cue = { text: p, start: Math.round(at), end: Math.round(next) }
    at = next
    return cue
  })
}
/** Split one long reading into takes: pauses near where each text should end, longer pauses preferred. */
export function splitTakes(pauses: [number, number][], total: number, sizes: number[]) {
  const n = sizes.length - 1
  if (n < 1) return [[0, total]] as [number, number][]
  if (pauses.length < n) throw Error(`This recording has ${pauses.length} pauses, but ${sizes.length} panels need ${n}. Leave a short pause between panels.`)
  const sum = sizes.reduce((a, b) => a + b, 0)
  const goals: number[] = []
  let run = 0
  for (const s of sizes.slice(0, -1)) goals.push(((run += s) / sum) * total)
  const unit = total / sizes.length
  const cost = (p: number, k: number) => {
    const [a, b] = pauses[p]
    return (((a + b) / 2 - goals[k]) / unit) ** 2 - Math.min(1.5, (b - a) / 700)
  }
  // Best increasing choice of n pauses.
  let best = pauses.map((_, p) => cost(p, 0))
  const from: Int32Array[] = []
  for (let k = 1; k < n; k++) {
    const next = Array<number>(pauses.length).fill(Infinity), back = new Int32Array(pauses.length).fill(-1)
    let low = Infinity, at = -1
    for (let p = 0; p < pauses.length; p++) {
      if (at >= 0) (next[p] = low + cost(p, k)), (back[p] = at)
      if (best[p] < low) (low = best[p]), (at = p)
    }
    from.push(back)
    best = next
  }
  let p = best.indexOf(Math.min(...best))
  const picked = [p]
  for (let k = n - 2; k >= 0; k--) picked.unshift((p = from[k][p]))
  const out: [number, number][] = []
  let start = 0
  for (const i of picked) {
    out.push([start, pauses[i][0]])
    start = pauses[i][1]
  }
  out.push([start, total])
  return out
}
