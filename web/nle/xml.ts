// A small XML reader for project files of other editors. It runs everywhere, reads files of a hundred
// megabytes without building a document, and never follows entities or outside links.
export interface El {
  tag: string
  a: Record<string, string>
  kids: El[]
  text: string
}
const NAMED: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }
const plain = (s: string) =>
  s.includes('&')
    ? s.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (all, n: string) => {
        if (n[0] !== '#') return NAMED[n] ?? all
        const code = n[1] === 'x' || n[1] === 'X' ? parseInt(n.slice(2), 16) : parseInt(n.slice(1), 10)
        return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : ''
      })
    : s
export function readXml(s: string): El {
  const top: El = { tag: '', a: {}, kids: [], text: '' }, open = [top]
  let at = 0
  const past = (mark: string, from: number) => {
    const i = s.indexOf(mark, from)
    if (i < 0) throw Error('This file ends in the middle.')
    return i + mark.length
  }
  while (at < s.length) {
    const next = s.indexOf('<', at), here = open[open.length - 1]
    if (next < 0) break
    if (next > at && !here.kids.length) here.text += plain(s.slice(at, next))
    const c = s.charCodeAt(next + 1)
    if (c === 47) {
      at = past('>', next)
      const tag = s.slice(next + 2, at - 1).trim()
      if (open.length < 2 || here.tag !== tag) throw Error('This file is damaged: ' + tag.slice(0, 40))
      open.pop()
    } else if (c === 33) {
      if (s.startsWith('<!--', next)) at = past('-->', next + 4)
      else if (s.startsWith('<![CDATA[', next)) {
        at = past(']]>', next + 9)
        here.text += s.slice(next + 9, at - 3)
      } else {
        // A document type may hold a list in brackets. Nothing in it is used.
        const end = s.indexOf('>', next), list = s.indexOf('[', next)
        at = list >= 0 && list < end ? past('>', past(']', list)) : past('>', next)
      }
    } else if (c === 63) at = past('?>', next)
    else {
      let end = next + 1, quote = 0
      for (; end < s.length; end++) {
        const q = s.charCodeAt(end)
        if (quote) quote = q === quote ? 0 : quote
        else if (q === 34 || q === 39) quote = q
        else if (q === 62) break
      }
      if (end >= s.length) throw Error('This file ends in the middle.')
      const alone = s.charCodeAt(end - 1) === 47, inside = s.slice(next + 1, alone ? end - 1 : end), gap = inside.search(/\s/)
      const el: El = { tag: gap < 0 ? inside : inside.slice(0, gap), a: {}, kids: [], text: '' }
      if (gap >= 0) for (const m of inside.slice(gap).matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) el.a[m[1]] = plain(m[2] ?? m[3])
      here.kids.push(el)
      if (!alone) open.push(el)
      if (open.length > 400) throw Error('This file is nested too deeply.')
      at = end + 1
    }
  }
  if (open.length > 1) throw Error('This file ends in the middle.')
  if (!top.kids.length) throw Error('This is not a project file.')
  return top.kids[0]
}
/** The first element below, by its way: "Clip/Source". */
export function kid(el: El | undefined, way: string): El | undefined {
  for (const tag of way.split('/')) {
    if (!el) return
    el = el.kids.find((k) => k.tag === tag)
  }
  return el
}
export const kids = (el: El | undefined, way: string): El[] => {
  const steps = way.split('/'), last = steps.pop()!, at = steps.length ? kid(el, steps.join('/')) : el
  return at?.kids.filter((k) => k.tag === last) ?? []
}
export const said = (el: El | undefined, way: string, def = '') => kid(el, way)?.text.trim() || def
export const count = (el: El | undefined, way: string, def = 0) => {
  const n = Number(said(el, way) || NaN)
  return Number.isFinite(n) ? n : def
}
