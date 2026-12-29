// Scenes of a story and the music under them: where they start, what they feel like, and how the pieces lie under the
// voice. No window needed, so these functions are tested directly.
import type { Look } from './look'

export type Join = 'blend' | 'cut' | 'soft'
export interface Scene {
  at: number
  name: string
  mood: string
  /** Own words for the music. The mood's when empty. */
  style: string
  tempo: number
  join: Join
  /** dB against the other scenes. */
  level: number
  /** A sound file of the project instead of new music. */
  song?: string
}
/** Moods with what they ask the music model for. `words` are what a story says when it feels like this. */
export const MOODS: Record<string, { name: string; style: string; tempo: number; level: number; words?: RegExp }> = {
  battle: { name: 'Battle', style: 'epic battle score, driving strings, heavy low drums, bold horns, danger and courage', tempo: 134, level: 2, words: /\b(fights?|attack|battle|sword|slash|strikes?|dragon|beast|cuts|defeat|enem(y|ies)|punch|kicks?)\b/gi },
  chase: { name: 'Chase', style: 'urgent chase score, fast short strings, pounding low drums, race against time', tempo: 146, level: 2, words: /\b(runs?|running|chas(e|es|ing)|escap\w+|hurry|late|faster?|catch)\b/gi },
  tense: { name: 'Tense', style: 'suspense score, low string tremolo, slow pulse, dread that slowly grows', tempo: 80, level: 0, words: /\b(danger\w*|afraid|fear|scared|threat\w*|suspicious|wait|silent|stares?|warns?|trap|careful)\b/gi },
  dark: { name: 'Villain', style: 'sinister score, low brass and dark organ, slow and cruel, cold air', tempo: 74, level: 0, words: /\b(evil|villain|cruel|slaves?|crimes?|hates?|laugh(s|ing) at|threatens?|revenge|criminal)\b/gi },
  sad: { name: 'Sad', style: 'sad score, lonely cello and soft felt piano, slow and intimate', tempo: 62, level: -1, words: /\b(sad|cry|cries|tears?|alone|lonely|dies?|died|dead|lost|sorry|goodbye|grief|hurt)\b/gi },
  hope: { name: 'Hope', style: 'hopeful score, warm strings slowly opening, gentle piano, relief', tempo: 76, level: -1, words: /\b(hope\w*|promis\w+|heal\w*|saved?|alive|together|trusts?|thanks?|relie\w+)\b/gi },
  hero: { name: 'Heroic', style: 'heroic score, full orchestra, soaring horns, marching drums, rising pride', tempo: 122, level: 2, words: /\b(hero\w*|wins?|won|victory|strong\w*|power\w*|champion|protects?|challenge\w*)\b/gi },
  love: { name: 'Romantic', style: 'sweet romantic score, light piano waltz, warm strings, small bells, shy smile', tempo: 90, level: -1, words: /\b(loves?|kiss\w*|blush\w*|heart|embarrass\w*|holds? (her|his|their) hand|smiles?)\b/gi },
  funny: { name: 'Funny', style: 'light comedy score, sneaky bassoon and clarinet, brushed drums, playful steps', tempo: 106, level: -1, words: /\b(funny|jokes?|laughs?|giggl\w+|silly|ridiculous|oops|cookies?|jealous)\b/gi },
  happy: { name: 'Happy', style: 'bright cheerful score, ukulele and acoustic guitar, flute, light claps, sunshine', tempo: 104, level: -1, words: /\b(happy|joy|glad|celebrat\w+|cheer\w*|party|excited|sunny)\b/gi },
  calm: { name: 'Calm', style: 'peaceful score, solo flute and harp, warm soft strings, morning light', tempo: 70, level: -2, words: /\b(quiet\w*|calm\w*|peace\w*|sleeps?|rests?|morning|home|garden|sea)\b/gi },
  wonder: { name: 'Wonder', style: 'magical score, shimmering strings, celesta and harp, vast glowing space', tempo: 66, level: 0, words: /\b(magic\w*|beautiful|amazing|wonders?|giant tree|stars?|discover\w*|secret|strange|ancient)\b/gi },
  travel: { name: 'On the road', style: 'folk travel score, mandolin and tin whistle, light hand drum, open road', tempo: 104, level: -1, words: /\b(journey|travels?|road|walks?|forest|mountain|village|town|set out)\b/gi },
  work: { name: 'Getting it done', style: 'determined montage score, steady strings, light percussion, building momentum', tempo: 112, level: 0, words: /\b(trains?|training|practi[cs]e|builds?|works?|learns?|prepar\w+|plans?|tries)\b/gi },
}
/** The mood whose words come up most. */
export function moodOf(text: string, fallback = 'calm') {
  let best = fallback, most = 0
  for (const [id, m] of Object.entries(MOODS)) {
    const n = (text.match(m.words!) ?? []).length
    if (n > most) (most = n), (best = id)
  }
  return best
}
export interface Said { start: number; end: number; text: string }
/** Scenes start at the markers. Without markers a new one starts about every 40 seconds, at the start of a sentence. */
export function findScenes(said: Said[], markers: number[], total: number): Scene[] {
  let cuts = [...new Set(markers.filter((m) => m >= 0 && m < total - 4000).map(Math.round))].sort((a, b) => a - b)
  if (!cuts.length) {
    let last = 0
    for (let i = 1; i < said.length; i++) {
      const long = said[i].start - last, pause = said[i].start - said[i - 1].end, whole = /[.!?…。！？]["”’)]*$/.test(said[i - 1].text.trim())
      if (total - said[i].start > 12000 && ((pause > 1200 && long > 12000) || (whole && long > 36000))) cuts.push((last = said[i].start))
    }
  }
  if (cuts[0] !== 0) cuts = [0, ...cuts.filter((c) => c > 3000)]
  let before = 'calm'
  return cuts.map((at, i) => {
    const words = said.filter((s) => s.start >= at - 50 && s.start < (cuts[i + 1] ?? total) - 50).map((s) => s.text).join(' ')
    const mood = (before = moodOf(words, before))
    return { at, name: words.split(/\s+/).slice(0, 7).join(' ') || `Scene ${i + 1}`, mood, style: '', tempo: MOODS[mood].tempo, join: 'blend', level: MOODS[mood].level }
  })
}
export const scorePrompt = (said: Said[]) => `You choose the music for a narrated video. Below is everything that is said, with the time in seconds.

Divide it into scenes of 15 to 90 seconds wherever the feeling changes, and describe the music each scene needs, so that it carries the story: quiet where the words are sad, silence before a shock, more drive in a fight.

Answer with one JSON object and nothing else:
{"scenes": [{"at": 0, "name": "short name", "mood": "${Object.keys(MOODS).join('|')}", "style": "film score, instruments, feeling, pace", "tempo": 90, "join": "blend|cut|soft", "level": 0}]}

at: the time of the sentence the scene starts with, exactly as written below. The first is ${said[0] ? (said[0].start / 1000).toFixed(1) : 0}.
join: blend flows out of the scene before, cut is a moment of silence and then a hard start, soft starts very quietly.
level: -3 for intimate scenes up to 3 for big ones.
style: plain English, only instruments, no singing, no names of artists or pieces.

${said.map((s) => `${(s.start / 1000).toFixed(1)} ${s.text}`).join('\n')}
`
/** Scenes out of an AI's answer. Times jump to the sentence that is nearest. */
export function readScenes(text: string, said: Said[], total: number): Scene[] {
  let list: unknown
  try {
    list = (JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)) as { scenes?: unknown }).scenes
  } catch {
    list = undefined
  }
  if (!Array.isArray(list) || !list.length) throw Error('No scenes were found in this answer. Paste everything the AI wrote, including the braces.')
  const out = new Map<number, Scene>()
  for (const raw of list.slice(0, 200) as Record<string, unknown>[]) {
    let at = Number(raw?.at) * 1000
    if (!(at >= 0) || at > total) continue
    if (said.length) at = said.reduce((b, s) => (Math.abs(s.start - at) < Math.abs(b - at) ? s.start : b), said[0].start)
    const mood = Object.hasOwn(MOODS, String(raw.mood)) ? String(raw.mood) : 'calm', tempo = Number(raw.tempo)
    out.set(at, {
      at, mood, name: String(raw.name ?? '').slice(0, 80) || MOODS[mood].name, style: String(raw.style ?? '').slice(0, 1500), tempo: tempo >= 30 && tempo <= 300 ? Math.round(tempo) : MOODS[mood].tempo,
      join: raw.join === 'cut' || raw.join === 'soft' ? raw.join : 'blend', level: Math.max(-6, Math.min(6, Number(raw.level) || 0)),
    })
  }
  const sorted = [...out.values()].sort((a, b) => a.at - b.at)
  if (!sorted.length) throw Error('None of these scenes lie inside the video.')
  sorted[0].at = Math.min(sorted[0].at, sorted[0].at < 5000 ? 0 : sorted[0].at)
  return sorted
}
export interface Piece { duration: number; /** LUFS with the settings below. */ loud: number; /** Silence at its start in ms. */ lead: number }
/** Evens out a piece of music, so that a loud passage does not cover the voice. */
export const EVEN = { cT: -24, cR: 2.2, cA: 30, cS: 500, cK: 9 }
/** How long the piece for each scene has to be, with room for the fades. */
export const lengths = (scenes: Scene[], total: number) => scenes.map((s, i) => Math.ceil(((scenes[i + 1]?.at ?? total) - s.at) / 1000) + 4)
/** Where every piece lies and how loud it is. Speech is a list of spans; between them the music comes up by `lift` dB. */
export function arrange(scenes: Scene[], speech: [number, number][], total: number, pieces: (Piece | undefined)[], level: number, lift: number) {
  const spans: [number, number][] = []
  for (const [a, b] of [...speech].sort((x, y) => x[0] - y[0])) {
    const last = spans[spans.length - 1]
    if (last && a - last[1] < 700) last[1] = Math.max(last[1], b)
    else spans.push([a, b])
  }
  // The pause a scene starts after. Its silence belongs to the change of music.
  const pause = (at: number) => {
    const before = spans.filter((s) => s[1] <= at + 100).pop()
    return before && !spans.some((s) => s[0] < at - 100 && s[1] > at + 100) ? Math.min(2500, Math.max(0, at - before[1])) : 0
  }
  return scenes.flatMap((s, i) => {
    const piece = pieces[i]
    if (!piece) return []
    const next = scenes[i + 1], d0 = pause(s.at), end = next?.at ?? total, d1 = next ? pause(end) : 0
    let start = s.at, fadeIn = 60
    if (s.join === 'blend' && i) d0 > 400 ? ((start = s.at - d0 - 300), (fadeIn = d0 + 900)) : ((start = s.at - 1100), (fadeIn = 2200))
    else if (s.join === 'soft') (start = s.at - Math.max(0, d0 - 250)), (fadeIn = 2500)
    else if (s.join === 'blend') fadeIn = 800
    let stop = total, fadeOut = Math.min(3500, (total - s.at) / 3)
    if (next?.join === 'blend') d1 > 400 ? ((stop = end + 600), (fadeOut = d1 + 900)) : ((stop = end + 1100), (fadeOut = 2200))
    else if (next) d1 > 400 ? ((stop = end - d1 / 2), (fadeOut = Math.min(900, d1 / 2 + 300))) : ((stop = end - 350), (fadeOut = 500))
    start = Math.max(0, start)
    let from = Math.min(piece.lead, Math.max(0, piece.duration - (stop - start)))
    if (stop - start > piece.duration - from) (stop = start + piece.duration - from), (fadeOut = Math.max(fadeOut, 2000))
    const low = Math.min(400, 100 * 10 ** ((level + s.level - piece.loud) / 20)), high = Math.min(400, low * 10 ** (lift / 20)),
      keys: { t: number; v: number; e: 'smooth' }[] = []
    if (lift) {
      const talks = spans.filter(([a, b]) => b > start && a < stop), at = (ms: number) => Math.round(Math.max(start, Math.min(stop, ms)) - start + from)
      const key = (ms: number, v: number) => {
        const t = at(ms), last = keys[keys.length - 1]
        if (last && last.t >= t) keys.pop()
        keys.push({ t: last && last.t > t ? last.t : t, v: Math.round(v * 100) / 100, e: 'smooth' })
      }
      if (talks.length) {
        if (talks[0][0] > start + 700) key(start, high)
        for (const [a, b] of talks) key(a - 260, high), key(a + 140, low), key(b - 60, low), key(b + 400, high)
        if (talks[0][0] <= start + 700) while (keys.length > 1 && keys[0].v !== keys[1].v && keys[0].v > low + 0.01) keys.shift()
      }
    }
    const look: Look = { v: { fadeIn: Math.round(fadeIn), fadeOut: Math.round(fadeOut), ...EVEN } }
    if (keys.length > 1) look.k = { volume: keys }
    return [{ scene: i, start: Math.round(start), from: Math.round(from), to: Math.round(from + stop - start), gain: low / 100, look }]
  })
}
