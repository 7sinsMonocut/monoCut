// Text animations that move letters, words or lines one after another. To add one, write one entry.
import type { Look, Prop } from './look'

/** How one piece differs from its place in the finished text. Distances are in letter heights. */
export interface Bit {
  x: number
  y: number
  w: number
  h: number
  /** Degrees. */
  turn: number
  alpha: number
  blur: number
  color?: string
  /** Another letter in its place. */
  sign?: string
}
export type Unit = 'letter' | 'word' | 'line'
export interface Letters {
  name: string
  about: string
  unit: Unit
  /** `u` runs from 0 (not there) to 1 (in place), `k` is the strength, 1 as usual. */
  at: (u: number, k: number, i: number, n: number, sign: string) => Partial<Bit>
}
/** The same number for the same input, so preview and export always match. */
export const chance = (i: number, n = 0) => {
  const v = Math.sin(i * 127.1 + n * 311.7 + 1.3) * 43758.5453
  return v - Math.floor(v)
}
const out3 = (u: number) => 1 - (1 - u) ** 3,
  over = (u: number) => 1 + 2.70158 * (u - 1) ** 3 + 1.70158 * (u - 1) ** 2,
  spring = (u: number) => (u >= 1 ? 1 : 1 - Math.exp(-6 * u) * Math.cos(u * 15)),
  bounce = (u: number) => (u < 0.5 ? 4 * u * u : 1 - Math.abs(Math.sin((u - 0.5) * Math.PI * 4)) * (1 - u) * 0.5),
  soon = (u: number) => Math.min(1, u * 2.5),
  size = (s: number): Partial<Bit> => ({ w: Math.max(0, s), h: Math.max(0, s) }),
  SIGNS = [...'ABCDEFGHKLMNPRSTUVXYZ0123456789#%&*+=?/<>']
const one = (name: string, about: string, unit: Unit, at: Letters['at']): Letters => ({ name, about, unit, at })
export const LETTERS: Record<string, Letters> = {
  'letters-fade': one('Letters fade', 'One letter after another becomes visible', 'letter', (u) => ({ alpha: u })),
  'letters-rise': one('Letters rise', 'Each letter comes up', 'letter', (u, k) => ({ y: (1 - out3(u)) * 0.8 * k, alpha: soon(u) })),
  'letters-fall': one('Letters fall', 'Each letter comes down', 'letter', (u, k) => ({ y: -(1 - out3(u)) * 0.9 * k, alpha: soon(u) })),
  'letters-pop': one('Letters pop', 'Each letter jumps up', 'letter', (u, k) => ({ ...size(1 - (1 - over(u)) * Math.min(1, k)), alpha: soon(u) })),
  'letters-bounce': one('Letters bounce', 'Each letter drops and bounces', 'letter', (u, k) => ({ y: -(1 - bounce(u)) * 1.6 * k, alpha: soon(u) })),
  'letters-spin': one('Letters spin', 'Each letter turns into place', 'letter', (u, k) => ({ ...size(out3(u)), turn: -(1 - out3(u)) * 220 * k, alpha: soon(u) })),
  'letters-swing': one('Letters swing', 'Each letter swings and settles', 'letter', (u, k) => ({ turn: (1 - spring(u)) * 60 * k, alpha: soon(u) })),
  'letters-flip': one('Letters flip', 'Each letter turns like a sign', 'letter', (u) => ({ w: Math.max(0.01, Math.sin((u * Math.PI) / 2)), alpha: soon(u) })),
  'letters-stretch': one('Letters stretch', 'Each letter is wide, then right', 'letter', (u, k) => ({ w: 1 + (1 - out3(u)) * 2.5 * k, h: 1 - (1 - out3(u)) * 0.5, alpha: u })),
  'letters-stamp': one('Letters stamp', 'Each letter hits the page', 'letter', (u, k) => ({ ...size(1 + (1 - out3(u)) * 2.4 * k), alpha: soon(u) })),
  'letters-focus': one('Letters focus', 'Each letter becomes sharp', 'letter', (u, k) => ({ blur: (1 - out3(u)) * 0.5 * k, alpha: out3(u) })),
  'letters-close': one('Closing in', 'Wide apart, then together', 'letter', (u, k, i, n) => ({ x: (i - (n - 1) / 2) * (1 - out3(u)) * 0.5 * k, alpha: u })),
  'letters-scatter': one('Fly together', 'From everywhere to their place', 'letter', (u, k, i) => ({ x: (chance(i) - 0.5) * (1 - out3(u)) * 9 * k, y: (chance(i, 1) - 0.5) * (1 - out3(u)) * 6 * k, turn: (chance(i, 2) - 0.5) * (1 - out3(u)) * 400 * k, alpha: soon(u) })),
  'letters-decode': one('Decode', 'Random signs become the text', 'letter', (u, _k, i) => (u >= 1 ? {} : { sign: SIGNS[Math.floor(chance(i, Math.floor(u * 9)) * SIGNS.length)], alpha: u > 0 ? 0.75 : 0 })),
  'letters-neon': one('Neon start', 'Flickers on like a lamp', 'letter', (u, _k, i) => ({ alpha: u >= 1 ? 1 : u <= 0 ? 0 : chance(i, Math.floor(u * 10)) < u ? 1 : 0.12 })),
  'letters-glitch': one('Glitch in', 'Jumps in wrong colors', 'letter', (u, k, i) => {
    if (u >= 1) return {}
    const f = Math.floor(u * 8), left = 1 - u
    return { x: (chance(i, f) - 0.5) * left * 1.6 * k, y: (chance(i, f + 20) - 0.5) * left * 0.7 * k, color: ['#ff2f6d', '#22e6ff', undefined][Math.floor(chance(i, f + 40) * 3)], alpha: u > 0 ? 1 : 0 }
  }),
  'letters-float': one('Float in', 'Letters drift up out of a blur, a little askew', 'letter', (u, k, i) => ({ x: (chance(i, 3) - 0.5) * (1 - out3(u)) * 0.5 * k, y: (0.35 + chance(i, 4) * 0.7) * (1 - out3(u)) * k, turn: (chance(i, 5) - 0.5) * (1 - out3(u)) * 24 * k, blur: (1 - out3(u)) * 0.4 * k, alpha: u ** 1.5 })),
  'words-rise': one('Words rise', 'Each word comes up', 'word', (u, k) => ({ y: (1 - out3(u)) * 0.8 * k, alpha: soon(u) })),
  'words-pop': one('Words pop', 'Each word jumps up', 'word', (u, k) => ({ ...size(1 - (1 - over(u)) * Math.min(1, 0.7 * k)), alpha: soon(u) })),
  'words-stamp': one('Words stamp', 'Each word hits the page', 'word', (u, k) => ({ ...size(1 + (1 - out3(u)) * 1.6 * k), alpha: soon(u) })),
  'words-slide': one('Words slide', 'Each word comes from the right', 'word', (u, k) => ({ x: (1 - out3(u)) * 2 * k, alpha: u })),
  'words-focus': one('Words focus', 'Each word becomes sharp', 'word', (u, k) => ({ blur: (1 - out3(u)) * 0.6 * k, alpha: out3(u) })),
  'words-flash': one('Words flash', 'Each word shoots in large and blurred', 'word', (u, k) => ({ ...size(1 + (1 - u) ** 4 * 2.2 * k), blur: (1 - u) ** 3 * 0.7 * k, alpha: soon(u) })),
  'words-far': one('Words from afar', 'Each word comes slowly out of the distance', 'word', (u, k) => ({ ...size(1 - (1 - out3(u)) * Math.min(0.95, 0.6 * k)), blur: (1 - out3(u)) * 0.35 * k, alpha: u })),
  'words-tilt': one('Words tilt', 'Each word tips into place', 'word', (u, k) => ({ turn: (1 - over(u)) * 25 * k, y: (1 - out3(u)) * 0.5 * k, alpha: soon(u) })),
  'lines-rise': one('Lines rise', 'Each line comes up', 'line', (u, k) => ({ y: (1 - out3(u)) * 0.9 * k, alpha: u })),
  'lines-cross': one('Lines cross', 'Lines come from both sides', 'line', (u, k, i) => ({ x: (i % 2 ? 1 : -1) * (1 - out3(u)) * 6 * k, alpha: u })),
  'lines-fold': one('Lines fold open', 'From a thin line to full height', 'line', (u) => ({ h: Math.max(0.01, out3(u)), alpha: soon(u) })),
}
const wave = (u: number) => Math.sin(u * Math.PI * 2)
/** What letters do all the time. `u` counts rounds, `i` is the letter. */
export const SWINGS: Record<string, { name: string; about: string; at: (u: number, k: number, i: number) => Partial<Bit> }> = {
  wave: { name: 'Wave', about: 'Letters go up and down in a wave', at: (u, k, i) => ({ y: wave(u - i * 0.07) * 0.14 * k }) },
  bounce: { name: 'Bounce', about: 'Letters hop one after another', at: (u, k, i) => ({ y: -(Math.max(0, wave(u - i * 0.06)) ** 2) * 0.35 * k }) },
  pulse: { name: 'Pulse', about: 'A larger spot runs through the text', at: (u, k, i) => size(1 + Math.max(0, wave(u - i * 0.05)) ** 6 * 0.3 * k) },
  beat: { name: 'Beat', about: 'The whole text jumps once each round', at: (u, k) => size(1 + Math.exp(-(u - Math.floor(u)) * 6) * 0.16 * k) },
  drift: { name: 'Drift', about: 'Letters float slowly, each on its own', at: (u, k, i) => ({ x: wave(u * 0.7 + chance(i, 8)) * 0.035 * k, y: wave(u + chance(i, 9)) * 0.06 * k, turn: wave(u * 0.6 + chance(i, 10)) * 2.5 * k }) },
  swing: { name: 'Swing', about: 'Letters tip from side to side', at: (u, k, i) => ({ turn: wave(u + i * 0.13) * 9 * k }) },
  tremble: { name: 'Tremble', about: 'Nervous, for fear and cold', at: (u, k, i) => ({ x: (chance(i, Math.floor(u * 30)) - 0.5) * 0.07 * k, y: (chance(i, Math.floor(u * 30) + 999) - 0.5) * 0.09 * k, turn: (chance(i, Math.floor(u * 30) + 1999) - 0.5) * 5 * k }) },
  hand: { name: 'Hand drawn', about: 'Redrawn a few times a second, like paper animation', at: (u, k, i) => ({ turn: (chance(i, Math.floor(u * 12)) - 0.5) * 7 * k, y: (chance(i, Math.floor(u * 12) + 500) - 0.5) * 0.06 * k }) },
  flicker: { name: 'Bad lamp', about: 'Single letters go out for a moment', at: (u, k, i) => ({ alpha: chance(i, Math.floor(u * 14)) < 0.06 * k ? 0.25 : 1 }) },
  rainbow: { name: 'Rainbow', about: 'Colors run through the text', at: (u, _k, i) => ({ color: `hsl(${Math.round((((u * 360 - i * 22) % 360) + 360) % 360)} 95% 65%)` }) },
  shine: { name: 'Shine', about: 'A bright spot runs through the text', at: (u, k, i) => ({ alpha: 1 - 0.45 * Math.min(1, k) * (1 - Math.max(0, wave(u - i * 0.04)) ** 3) }) },
}
const setting = (label: string, def: number, min: number, max: number, step: number, unit: string): Prop => ({ group: 'anim', label, def, min, max, step, unit })
export const letterProps = (): Record<string, Prop> => ({
  animStep: setting('Stagger', 30, 0, 100, 1, '%'),
  animAmt: setting('Power', 100, 0, 300, 1, '%'),
  animLoopMs: setting('One round', 1600, 100, 20000, 50, 'ms'),
  animLoopAmt: setting('Loop power', 100, 0, 400, 1, '%'),
})
export const ORDERS: [string, string][] = [['', 'From the start'], ['end', 'From the end'], ['middle', 'From the middle'], ['chance', 'Mixed up']]
export const letterStrings = (anims: () => [string, string][]) => ({
  animLeave: (v: string) => v === 'none' || anims().some((t) => t[0] === v),
  animOrder: (v: string) => ORDERS.some((o) => o[0] === v),
  animLoop: (v: string) => v === '' || Object.hasOwn(SWINGS, v),
})
export const swingNames = (): [string, string][] => [['', 'None'], ...Object.entries(SWINGS).map(([id, s]): [string, string] => [id, s.name])]
/** Which turn piece `i` of `n` has. */
export function turnOf(i: number, n: number, order: string) {
  if (order === 'end') return n - 1 - i
  if (order === 'middle') return Math.abs(i - (n - 1) / 2) * 2
  if (order === 'chance') return chance(i, 7) * (n - 1)
  return i
}
/** How far a piece is when the whole text is at `u`. The time of the whole never depends on its length. */
export const partOf = (u: number, turn: number, n: number, step: number) => Math.max(0, Math.min(1, u * (1 + (n - 1) * step) - turn * step))

/** One drawn piece, with the word and line it belongs to. Positions count from the start of the line. */
export interface Piece {
  sign: string
  x: number
  w: number
  word: number
  wordX: number
  wordW: number
  /** Its number in the line when spaces count too. */
  at: number
}
// Letters of these scripts join or change shape next to each other, so they stay together.
const JOINED = /[\p{Script=Arabic}\p{Script=Syriac}\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Gurmukhi}\p{Script=Gujarati}\p{Script=Oriya}\p{Script=Tamil}\p{Script=Telugu}\p{Script=Kannada}\p{Script=Malayalam}\p{Script=Sinhala}\p{Script=Khmer}\p{Script=Myanmar}\p{Script=Tibetan}\p{Script=Mongolian}]/u,
  LEFTWARD = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}]/u
const signs = 'Segmenter' in Intl ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : undefined
export const split = (s: string) => (signs ? [...signs.segment(s)].map((p) => p.segment) : [...s])
export function pieces(line: string, width: number, measure: (s: string) => number): Piece[] {
  const list: Piece[] = [],
    back = LEFTWARD.test(line)
  // Both directions in one line would need a real layout engine: keep such a line whole.
  if (back && /\p{Script=Latin}/u.test(line)) return [{ sign: line, x: 0, w: width, word: 0, wordX: 0, wordW: width, at: 0 }]
  let before = '',
    word = 0,
    gone = 0
  for (const part of line.split(/(\s+)/)) {
    if (part.trim()) {
      const from = measure(before),
        w = measure(before + part) - from,
        x = back ? width - from - w : from
      if (back || JOINED.test(part)) list.push({ sign: part, x, w, word, wordX: x, wordW: w, at: gone })
      else {
        // Measured with everything before it, so pairs like "AV" stay as close as in the whole word.
        let done = '',
          at = 0
        for (const [i, sign] of split(part).entries()) {
          done += sign
          const end = measure(done)
          list.push({ sign, x: x + at, w: end - at, word, wordX: x, wordW: w, at: gone + i })
          at = end
        }
      }
      word++
    }
    before += part
    gone += split(part).length
  }
  return list
}
export const hasLetters = (look: Look | null | undefined) => !!(look?.s?.anim || look?.s?.animLeave || look?.s?.animLoop || look?.a?.some((a) => !a.off))
