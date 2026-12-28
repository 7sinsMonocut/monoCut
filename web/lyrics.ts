// Lyrics as text and as time. No imports.
export interface Line { text: string; start: number; end: number }
export interface Word { text: string; start: number; end: number }

/** Drop section headings, stage directions and credits; keep every sung line. */
export function tidyLyrics(raw: string) {
  const heading = /^[\s([{*_~-]*(?:(?:pre|post)[\s-]?)?(?:verse|chorus|bridge|hook|refrain|intro|outro|interlude|instrumental|solo|drop|break(?:down)?)\b[\s\d:.)\]}*_~x×-]*(?:\([^)]*\))?$/i
  return raw
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => !heading.test(l) && !/^\[[^\]]*\]$/.test(l) && !/^\d*\s*(embed|you might also like)$/i.test(l))
    .map((l) => l.replace(/\s*[([](?:x\s*\d+|\d+\s*x|repeat[^)\]]*|instrumental[^)\]]*)[)\]]\s*$/i, '').replace(/[*_]{1,2}(\S[^*_]*)[*_]{1,2}/g, '$1').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
}
const clock = (m: string, s: string, f = '0', h = '0') => Math.round((Number(h) * 3600 + Number(m) * 60 + Number(s)) * 1000 + Number(('0.' + f)) * 1000)
/** Timed lines from LRC, SRT or WebVTT text, or nothing when the text has no times. */
export function timedLyrics(raw: string, total: number): Line[] {
  const text = raw.replace(/\r\n?/g, '\n')
  const out: Line[] = []
  const range = /(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})\s*-->\s*(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})[^\n]*\n([\s\S]*?)(?=\n\s*\n|$(?![\s\S]))/g
  for (const m of text.matchAll(range)) {
    const line = m[9].replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim()
    if (line) out.push({ text: line, start: clock(m[2], m[3], m[4], m[1]), end: clock(m[6], m[7], m[8], m[5]) })
  }
  if (!out.length) {
    const offset = Number(/\[offset:\s*([+-]?\d+)\]/i.exec(text)?.[1] ?? 0)
    const marks: { text: string; start: number }[] = []
    for (const l of text.split('\n')) {
      const stamps = [...l.matchAll(/\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g)]
      if (!stamps.length) continue
      const words = l.replace(/\[[^\]]*\]|<[^>]*>/g, '').replace(/\s+/g, ' ').trim()
      for (const s of stamps) marks.push({ text: words, start: Math.max(0, clock(s[1], s[2], s[3]) - offset) })
    }
    marks.sort((a, b) => a.start - b.start)
    // An empty stamp marks where the line before it ends.
    marks.forEach((m, i) => m.text && out.push({ ...m, end: Math.min(marks[i + 1]?.start ?? total, m.start + 9000) }))
  }
  return out.filter((l) => l.end > l.start && l.start < total).sort((a, b) => a.start - b.start)
}
const key = (w: string) => w.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]/gu, '')
function alike(a: string, b: string) {
  if (a === b) return 1
  if (a.length < 3 || b.length < 3) return 0
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let k = 1; k <= b.length; k++) next[k] = Math.min(row[k] + 1, next[k - 1] + 1, row[k - 1] + (a[i - 1] === b[k - 1] ? 0 : 1))
    row = next
  }
  const s = 1 - row[b.length] / Math.max(a.length, b.length)
  return s >= 0.6 ? s : 0
}
/** Share of the words that were heard in their place, from 0 to 1. */
export function wordsHeard(lines: string[], heard: Word[]) {
  const want = lines.join(' ').split(/\s+/).map(key).filter(Boolean),
    got = heard.map((w) => key(w.text)).filter(Boolean)
  let row = new Uint16Array(got.length + 1)
  for (const w of want) {
    const next = new Uint16Array(got.length + 1)
    for (let k = 1; k <= got.length; k++) next[k] = Math.max(row[k], next[k - 1], row[k - 1] + (alike(w, got[k - 1]) ? 1 : 0))
    row = next
  }
  return want.length ? row[got.length] / want.length : 0
}
/** Put known lyrics on the times of heard words. Lines nobody heard share the gap between their neighbours. */
export function alignLyrics(lines: string[], heard: Word[], total: number): Line[] {
  const want = lines.flatMap((l, line) => l.split(/\s+/).map((w) => ({ line, k: key(w) })).filter((w) => w.k))
  const got = heard.flatMap((w) => (key(w.text) ? [{ ...w, k: key(w.text) }] : []))
  const n = want.length, m = got.length, W = m + 1
  if (n * m > 40e6) throw Error('This text is too long to line up at once.')
  const score = new Float32Array((n + 1) * W)
  const step = new Uint8Array((n + 1) * W)
  for (let i = 1; i <= n; i++)
    for (let j = 1; j <= m; j++) {
      const s = alike(want[i - 1].k, got[j - 1].k)
      const pair = s ? score[(i - 1) * W + j - 1] + s * 2 - 0.4 : -1,
        up = score[(i - 1) * W + j], left = score[i * W + j - 1]
      const best = Math.max(pair, up, left)
      score[i * W + j] = best
      step[i * W + j] = best === pair ? 1 : best === up ? 2 : 3
    }
  const parts = lines.map((): Word[] => [])
  for (let i = n, j = m; i > 0 && j > 0; ) {
    const s = step[i * W + j]
    if (s === 1) {
      parts[want[--i].line].unshift(got[--j])
    } else if (s === 2) i--
    else j--
  }
  // Words of one line follow each other closely. A first word is often heard far too early, during the intro.
  const found = parts.map((words) => {
    let best: Word[] = [], run: Word[] = []
    for (const w of words) {
      if (run.length && w.start - run[run.length - 1].start > 5000) run = []
      run.push(w)
      if (run.length >= best.length) best = run
    }
    return { start: best[0]?.start ?? -1, end: best[best.length - 1]?.end ?? -1, n: words.length }
  })
  // One stray word is not proof of a whole line.
  const sizes = lines.map((l) => l.split(/\s+/).length)
  const sure = found.map((f, i) => f.n >= Math.max(1, sizes[i] * 0.34))
  const out: Line[] = lines.map((text, i) => ({ text, start: sure[i] ? found[i].start : -1, end: sure[i] ? found[i].end : -1 }))
  for (let i = 0; i < out.length; i++) {
    if (out[i].start >= 0) continue
    let j = i
    while (j < out.length && out[j].start < 0) j++
    const a = i ? out[i - 1].end : Math.min(heard[0]?.start ?? 0, total),
      b = Math.max(a + (j - i) * 400, j < out.length ? out[j].start : Math.min(total, Math.max(a + (j - i) * 3500, heard[heard.length - 1]?.end ?? 0)))
    const size = lines.slice(i, j).reduce((s, l) => s + l.length + 4, 0)
    let at = a
    for (let k = i; k < j; k++) {
      const next = at + ((lines[k].length + 4) / size) * (b - a)
      out[k].start = Math.round(at)
      out[k].end = Math.round(next)
      at = next
    }
  }
  return settle(out, total)
}
/** Spread lines over a stretch by their length. A starting point when nothing is known. */
export function spread(lines: string[], from: number, to: number): Line[] {
  const size = lines.reduce((s, l) => s + l.length + 8, 0)
  let at = from
  return lines.map((text) => {
    const start = at
    at += ((text.length + 8) / size) * (to - from)
    return { text, start: Math.round(start), end: Math.round(at) }
  })
}
/** Lines in order, never overlapping, and shown a moment longer when there is room. */
export function settle(lines: Line[], total: number): Line[] {
  let floor = 0
  return lines.map((l, i) => {
    const start = Math.min(Math.max(l.start, floor), Math.max(0, total - 200))
    const next = lines[i + 1]?.start ?? total
    const end = Math.max(start + 200, Math.min(l.end + 500, Math.max(next, l.end > next ? next : 0), total))
    floor = end
    return { text: l.text, start: Math.round(start), end: Math.round(end) }
  })
}
/** Lines from heard words alone: new line at pauses, sentence ends or when it gets long. */
export function wordsToLines(words: Word[], limit = 42): Line[] {
  const out: Line[] = []
  let now: Word[] = []
  const flush = () => {
    if (now.length) out.push({ text: now.map((w) => w.text.trim()).join(' ').replace(/[,;،、]$/, ''), start: now[0].start, end: now[now.length - 1].end })
    now = []
  }
  for (const w of words) {
    const last = now[now.length - 1]
    // Sung lines mostly end at a comma or start with a capital letter ("I" says nothing).
    const long = now.length > 2,
      begins = /^\p{Lu}/u.test(w.text.trim()) && !/^I\b/.test(w.text.trim())
    if (last && (w.start - last.end > 600 || (long && (begins || /[,;،、]$/.test(last.text))) || /[.!?。]$/.test(last.text) || now.map((x) => x.text).join(' ').length + w.text.length > limit)) flush()
    now.push(w)
  }
  flush()
  return out
}
