// Reading a script as an actor: which mood a line has, which gesture fits and when. Plain text work.
import { parseLoose } from './story.ts'

export interface Line {
  from: number
  to: number
  text: string
}
/** What to do from a moment on. The mood stays until another one is set. */
export interface Act {
  at: number
  mood?: string
  gesture?: string
  /** Where the eyes go: -1 left, 1 right, 0 ahead. */
  look?: number
}
export const MOOD_NAMES: Record<string, string> = { neutral: '', happy: 'joy', angry: 'anger', sad: 'sorrow', surprised: 'surprise', relaxed: 'calm' }
const any = (words: string) => new RegExp(`(?<![\\p{L}])(?:${words})(?![\\p{L}])`, 'iu')
/** The first rule that fits decides. */
const FEELINGS: [string, RegExp][] = [
  ['sorrow', /😢|😭|💔|🥺/u], ['anger', /😡|🤬|💢/u], ['joy', /😂|🤣|😄|😊|🎉|❤/u], ['surprise', /😱|😲|🤯/u],
  ['surprise', any('wow|whoa|what the|no way|oh my|omg|unbelievable|suddenly|shocking|shocked|can(?:no|\')t believe|impossible|incredible|out of nowhere|plot twist')],
  ['anger', any('angry|furious|rage|hate[sd]?|enemy|enemies|betray(?:s|ed|al)?|revenge|damn|how dare|shut up|annoying|ridiculous|attacks?|threat(?:en|ens|ened)?|liar|stop it|unfair')],
  ['sorrow', any('sad|sadly|unfortunately|sorry|die[sd]?|death|dead|lost|lose[s]?|alone|lonely|cry|cries|cried|crying|tears|goodbye|farewell|miss(?:ed)? (?:you|him|her|them)|hopeless|tragic|tragedy|pain|heartbroken|regret|failed|suffer(?:s|ed|ing)?')],
  ['joy', any('happy|glad|great|awesome|amazing|love[sd]?|wonderful|fun|funny|haha+|hehe+|lol|yay|excited|perfect|beautiful|best|congratulations|congrats|welcome|thanks?|thank you|finally|win|won|wins|victory|smile[sd]?|celebrate|let\'s go|enjoy')],
  ['calm', any('relax|calm|peaceful|peace|quiet|gently|slowly|breathe|sleep|rest|comfortable|cozy|no worries|take it easy')],
]
const MOVES: [string, RegExp][] = [
  ['wave', any('hi|hello|hey (?:guys|everyone|there|friends)|welcome(?: back)?|good (?:morning|evening|afternoon)|bye|goodbye|see you|see ya|farewell')],
  ['laugh', /😂|🤣/u], ['laugh', any('haha+|hehe+|lol|hilarious|laugh(?:s|ed|ing)?')],
  ['cheer', any('yay|hooray|we did it|victory|congratulations|congrats|let\'s go|finally|won|celebrate|awesome|amazing')],
  ['jump', any('wow|whoa|what the|no way|oh my|omg|suddenly|out of nowhere|plot twist|shocking|watch out|boom|bang')],
  ['bow', any('thanks?|thank you|thank y\'all|grateful|appreciate|i apologi[sz]e|sorry|please forgive')],
  ['shrug', any('i don\'t know|don\'t know|no idea|who knows|maybe|perhaps|whatever|not sure|anyway|nobody knows|i guess')],
  ['think', any('think(?:s|ing)?|thought|wonder(?:s|ed|ing)?|hmm+|let me see|remember(?:s|ed)?|imagine|curious|mystery|secret|why|how come|figure out|plan(?:s|ned|ning)?')],
  ['no', any('no|never|not|nothing|nobody|can\'t|cannot|don\'t|doesn\'t|didn\'t|won\'t|isn\'t|wrong|refuse[sd]?|impossible|stop')],
  ['sigh', any('unfortunately|sadly|tired|exhausted|hopeless|failed|alone|lonely|boring|again\\.{3}|disappointed')],
  ['point', any('look at|look here|over there|this one|right here|here is|here\'s|check (?:out|this)|see this|below|link|subscribe|that is why|remember this|on the screen')],
  ['hips', any('proud|strongest|powerful|boss|king|queen|ready|confident|trust me|of course i|listen up|rules?')],
  ['around', any('where|search(?:es|ed|ing)?|looking for|everywhere|lost|surrounded|somewhere|someone is|hiding')],
  ['nod', any('yes|yeah|yep|right|exactly|of course|sure|okay|ok|true|correct|definitely|absolutely|agree[sd]?|indeed|i see')],
]
/** Rough lengths, so gestures do not run into each other. */
const LONG: Record<string, number> = { nod: 700, no: 880, tilt: 1650, wave: 2300, cheer: 1850, shrug: 1350, think: 2750, point: 1850, hips: 2550, bow: 1650, jump: 1300, around: 2500, sigh: 2600, laugh: 2050 }
export const HOW_MUCH: [string, string][] = [['calm', 'Calm: only what matters'], ['usual', 'Usual'], ['lively', 'Lively: something in almost every line']]
const GAP: Record<string, number> = { calm: 6500, usual: 2600, lively: 700 }

/** Big moments may come soon after another gesture, small ones wait. */
const BIG = ['wave', 'cheer', 'jump', 'laugh']

export function rehearse(lines: Line[], much = 'usual', seed = 3): Act[] {
  const out: Act[] = [],
    used = new Map<string, number>()
  let state = seed, free = -1e9, mood = '', since = -1e9
  const chance = () => ((state = (state * 48271) % 2147483647) / 2147483647)
  for (const l of lines) {
    const { text } = l,
      feels = FEELINGS.find(([, r]) => r.test(text))?.[0] ?? (/!{2,}|[!?]\?|\?!/.test(text) ? 'surprise' : /!\s*$/.test(text) && mood !== 'sorrow' && mood !== 'anger' ? 'joy' : ''),
      // Surprise passes quickly, other moods stay a while.
      stays = !feels && l.from - since < (mood === 'surprise' ? 900 : 4500) ? mood : feels
    if (stays !== mood) out.push({ at: Math.max(0, l.from - 120), mood: stays })
    if (feels) since = l.to
    mood = stays
    let found: [string, number] | undefined
    for (const [g, r] of MOVES) {
      const hit = r.exec(text)
      // The same gesture again soon looks like a machine.
      if (hit && l.from - (used.get(g) ?? -1e9) > (much === 'lively' ? 7000 : 14000)) {
        found = [g, hit.index / Math.max(1, text.length)]
        break
      }
    }
    if (!found && /\?/.test(text)) found = [chance() < 0.6 ? 'tilt' : 'think', 0.3]
    if (!found && much === 'lively') found = [['nod', 'tilt', 'point', 'shrug', 'nod'][Math.floor(chance() * 5)], 0.25]
    if (found) {
      // The hand is up when the word is said.
      const at = Math.round(Math.max(0, l.from + (l.to - l.from) * found[1] - 260))
      if (at >= free + (BIG.includes(found[0]) ? 200 : GAP[much])) {
        out.push({ at, gesture: found[0] })
        used.set(found[0], at)
        free = at + LONG[found[0]]
        continue
      }
    }
    if (chance() < 0.4) out.push({ at: Math.round(mix(l.from, l.to, 0.45)), look: chance() < 0.5 ? -1 : 1 }, { at: Math.round(mix(l.from, l.to, 0.45)) + 650 + Math.round(chance() * 500), look: 0 })
  }
  if (mood && lines.length) out.push({ at: lines[lines.length - 1].to + 900, mood: '' })
  return out.sort((a, b) => a.at - b.at)
}
const mix = (a: number, b: number, k: number) => a + (b - a) * k

/** The same work for a language model: everything it needs, and how to answer. */
export function direct(lines: Line[], gestures: Record<string, { name: string; about: string }>, about = '') {
  const clock = (ms: number) => (ms / 1000).toFixed(1)
  return `# Direct an animated character

A character on screen speaks the script below. Decide what it feels and does, like a good stage actor: movement follows meaning, and stillness is allowed.
${about.trim() ? `\nAbout the character: ${about.trim()}\n` : ''}
## Moods
${Object.keys(MOOD_NAMES).join(', ')}. A mood stays until you set another one.

## Gestures
${Object.entries(gestures).map(([id, g]) => `- ${id}: ${g.name.toLowerCase()} (${g.about.toLowerCase()}), ${(LONG[id] / 1000).toFixed(1)} s`).join('\n')}

## Rules
- A gesture in about every second or third line. Never two at once, and not the same one twice in a row.
- "at" says where in the line it happens: 0 is the start, 1 the end. Put it on the word that carries the meaning.
- "look" turns the eyes: left, right or ahead.
- Leave out lines where nothing changes.

## Script (line, start and length in seconds, text)
${lines.map((l, i) => `${i + 1}. [${clock(l.from)} +${clock(l.to - l.from)}] ${l.text.replace(/\s+/g, ' ').trim()}`).join('\n')}

## Your answer
Reply with this JSON and nothing else:
\`\`\`json
{ "acting": [ { "line": 1, "mood": "happy", "gesture": "wave", "at": 0.1 }, { "line": 2, "look": "left", "at": 0.5 } ] }
\`\`\``
}
/** The answer as acts. Steps that make no sense are left out and counted. */
export function readActing(raw: string, lines: Line[], gestures: Record<string, unknown>): { acts: Act[]; dropped: number } {
  const { data } = parseLoose(raw),
    list = (data as { acting?: unknown })?.acting
  if (!Array.isArray(list)) throw Error('The reply has no "acting" list. Copy the whole answer.')
  const acts: Act[] = []
  let dropped = 0
  for (const x of list as Record<string, unknown>[]) {
    const l = lines[Number(x?.line) - 1],
      share = Math.max(0, Math.min(1, Number(x?.at ?? 0) || 0))
    if (!l) {
      dropped++
      continue
    }
    const at = Math.round(l.from + (l.to - l.from) * share),
      a: Act = { at }
    if (typeof x.mood === 'string' && Object.hasOwn(MOOD_NAMES, x.mood.toLowerCase())) a.mood = MOOD_NAMES[x.mood.toLowerCase()]
    if (typeof x.gesture === 'string' && Object.hasOwn(gestures, x.gesture)) a.gesture = x.gesture
    if (typeof x.look === 'string') a.look = ({ left: -1, right: 1, ahead: 0 } as Record<string, number>)[x.look.toLowerCase()]
    if (a.mood === undefined && !a.gesture && a.look === undefined) dropped++
    else acts.push(a)
  }
  acts.sort((a, b) => a.at - b.at)
  // A gesture that starts inside another one would tear it apart.
  let free = -1e9
  for (const a of acts) {
    if (!a.gesture) continue
    if (a.at < free) (delete a.gesture, dropped++)
    else free = a.at + LONG[a.gesture]
  }
  return { acts: acts.filter((a) => a.mood !== undefined || a.gesture || a.look !== undefined), dropped }
}
