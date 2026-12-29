// The text of a text layer in After Effects: a notation like the one inside of PDF files, with numbers
// as the names of everything. See `documents` for what the numbers mean.
import type { Words } from './model'

export type Cos = number | boolean | string | Cos[] | { [key: string]: Cos }
export function readCos(b: Uint8Array): { [key: string]: Cos } {
  let at = 0
  const space = (c: number) => c === 32 || c === 9 || c === 10 || c === 13 || c === 0
  const skip = () => {
    while (at < b.length && space(b[at])) at++
  }
  const word = () => {
    const from = at
    while (at < b.length && !space(b[at]) && !(at > from && '/<>[]('.includes(String.fromCharCode(b[at])))) at++
    return String.fromCharCode(...b.subarray(from, at))
  }
  const string = () => {
    const out: number[] = []
    let deep = 1
    for (at++; at < b.length; at++) {
      let c = b[at]
      if (c === 92) c = b[++at]
      else if (c === 40) deep++
      else if (c === 41 && !--deep) break
      out.push(c)
    }
    at++
    if (out[0] === 0xfe && out[1] === 0xff) {
      let s = ''
      for (let i = 2; i + 1 < out.length; i += 2) s += String.fromCharCode((out[i] << 8) | out[i + 1])
      return s
    }
    return String.fromCharCode(...out)
  }
  const value = (deep: number): Cos => {
    skip()
    if (deep > 60) throw Error('This text is nested too deeply.')
    const c = b[at]
    if (c === 60 && b[at + 1] === 60) return (at += 2), pairs(deep)
    if (c === 40) return string()
    if (c === 91) {
      const out: Cos[] = []
      for (at++; ; ) {
        skip()
        if (at >= b.length || b[at] === 93) break
        out.push(value(deep + 1))
      }
      at++
      return out
    }
    const w = word()
    if (!w) at++
    if (w === 'true' || w === 'false') return w === 'true'
    const n = Number(w)
    return w && Number.isFinite(n) ? n : w
  }
  const pairs = (deep: number) => {
    const out: { [key: string]: Cos } = {}
    for (;;) {
      skip()
      if (at >= b.length) break
      if (b[at] === 62) {
        at += 2
        break
      }
      const key = word()
      if (!key.startsWith('/')) {
        if (!key) at++
        continue
      }
      out[key.slice(1)] = value(deep + 1)
    }
    return out
  }
  return pairs(0)
}
/** What lies at a path such as "0/1/0". */
export function inside(v: Cos | undefined, path: string): Cos | undefined {
  for (const step of path.split('/')) {
    if (!v || typeof v !== 'object') return
    v = Array.isArray(v) ? v[Number(step)] : v[step]
  }
  return v
}
const num = (v: Cos | undefined, def = 0) => (typeof v === 'number' ? v : def)
const list = (v: Cos | undefined): Cos[] => (Array.isArray(v) ? v : [])
const paint = (v: Cos | undefined, def: string) => {
  const c = list(inside(v, '0/1'))
  return c.length < 4 ? def : '#' + c.slice(1, 4).map((n) => Math.max(0, Math.min(255, Math.round(num(n) * 255))).toString(16).padStart(2, '0')).join('')
}

export interface Written {
  words: Words
  /** Upper left corner of the text box in pixels of the layer. */
  corner?: [number, number]
  /** Something in it that one style for the whole text cannot show. */
  lost: string[]
}
/** Every state of a text, one for each of its keys. */
export function documents(b: Uint8Array): Written[] {
  const all = readCos(b), fonts = list(inside(all, '0/1/0')).map((f) => String(inside(f, '0/0/0') ?? ''))
  const box = list(inside(all, '0/8/0/0/1/0')).map((n) => num(n)), xs = box.filter((_, i) => i % 2 === 0), ys = box.filter((_, i) => i % 2 === 1)
  return list(inside(all, '1/1')).map((doc): Written => {
    const text = String(inside(doc, '0/0') ?? '').replace(/\r$/, '').replace(/\r|\x03/g, '\n'), lost: string[] = []
    const runs = list(inside(doc, '0/6/0')).map((r) => inside(r, '0/0/6')).filter((s): s is { [key: string]: Cos } => !!s && typeof s === 'object'), s = runs[0] ?? {}, line = inside(doc, '0/5/0/0/0/0/5')
    for (const [name, keys] of [['fonts', ['0']], ['sizes', ['1']], ['colors', ['53', '56']]] as const) if (runs.some((r) => keys.some((k) => JSON.stringify(r[k]) !== JSON.stringify(s[k])))) lost.push('several ' + name)
    const size = num(s['1'], 36), wide = num(s['6'], 1), tall = num(s['7'], 1), fill = s['56'] !== false, stroke = s['57'] === true && num(s['63']) > 0
    if (Math.abs(wide - tall) > 0.01) lost.push('narrowed or widened letters')
    if (Math.abs(num(s['9'])) > 0.5) lost.push('a shifted base line')
    const align = num(inside(line, '0')), words: Words = {
      text, font: fonts[num(s['0'])] ?? '', size: size * tall, color: fill ? paint(s['53'], '#ffffff') : stroke ? paint(s['54'], '#ffffff') : '#ffffff',
      align: align === 1 || align === 4 ? 'right' : align === 2 || align === 5 ? 'center' : 'left',
      ...(s['2'] === true && { bold: true }), ...(s['3'] === true && { italic: true }), ...(num(s['12']) === 2 && { upper: true }),
      ...(num(s['8']) && { tracking: num(s['8']) }),
      // Lines of the font itself are 120 percent apart.
      leading: s['4'] === false && num(s['5']) > 0.1 ? (num(s['5']) / size) * 100 : 120,
      ...(fill && stroke && { outline: { color: paint(s['54'], '#000000'), width: num(s['63']) / 2 } }),
      ...(box.length >= 32 && { room: [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)] as [number, number] }),
    }
    if (!fill && stroke) lost.push('letters that are only an outline')
    return { words, lost, ...(box.length >= 32 && { corner: [Math.min(...xs), Math.min(...ys)] as [number, number] }) }
  })
}
