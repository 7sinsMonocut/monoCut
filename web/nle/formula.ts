// Reads the small programs that other editors keep inside of a value, such as `wiggle(2, 50)`. They come from
// files of strangers, so they are never run as real JavaScript: this reads the usual part of the language on
// its own, knows only the names it is given, and stops after a fixed number of steps.

export type Fn = (...args: unknown[]) => unknown
/** Something of the program around it, such as a layer. It answers for its own names only. */
export interface Host {
  /** The part with that name. `undefined` when there is none. */
  get(name: string): unknown
  /** Called like a function: `effect("Blur")(1)`. */
  call?(args: unknown[]): unknown
  /** What it is worth in a calculation. */
  worth?(): unknown
}
export const isHost = (v: unknown): v is Host => v instanceof Thing
export class Thing implements Host {
  constructor(readonly get: (name: string) => unknown, readonly call?: (args: unknown[]) => unknown, readonly worth?: () => unknown) {}
}
/** Something here cannot be read. The message says what. */
export class Unread extends Error {}

type Token = { k: 'num' | 'str' | 'name' | 'op' | 'tpl' | 'end'; v: string; n?: number; line: boolean; parts?: { text: string[]; code: string[] } }
const OPS = ['>>>=', '===', '!==', '**=', '<<=', '>>=', '>>>', '...', '=>', '==', '!=', '<=', '>=', '&&', '||', '??', '?.', '++', '--', '+=', '-=', '*=', '/=', '%=', '**', '<<', '>>', '+', '-', '*', '/', '%', '=', '<', '>', '!', '?', ':', ';', ',', '.', '(', ')', '[', ']', '{', '}', '&', '|', '^', '~']
const ESCAPES: Record<string, string> = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v', 0: '\0' }

function tokens(s: string): Token[] {
  const out: Token[] = []
  let i = 0, line = false
  const push = (t: Omit<Token, 'line'>) => (out.push({ ...t, line }), (line = false))
  const escaped = () => {
    const c = s[++i]
    if (c === 'u' || c === 'x') {
      const n = c === 'x' ? 2 : 4, code = parseInt(s.slice(i + 1, i + 1 + n), 16)
      i += n + 1
      return String.fromCharCode(code || 0)
    }
    i += c === '\r' && s[i + 1] === '\n' ? 2 : 1
    return c === '\n' || c === '\r' ? '' : (ESCAPES[c] ?? c ?? '')
  }
  while (i < s.length) {
    const c = s[i]
    if (c === '\n' || c === '\r') (line = true), i++
    else if (/\s|\ufeff/.test(c)) i++
    else if (c === '/' && s[i + 1] === '/') while (i < s.length && s[i] !== '\n' && s[i] !== '\r') i++
    else if (c === '/' && s[i + 1] === '*') {
      const to = s.indexOf('*/', i + 2), end = to < 0 ? s.length : to + 2
      if (/[\r\n]/.test(s.slice(i, end))) line = true
      i = end
    } else if (/\d/.test(c) || (c === '.' && /\d/.test(s[i + 1] ?? ''))) {
      const m = /^(0[xX][\da-fA-F]+|\d*\.?\d*(?:[eE][+-]?\d+)?)/.exec(s.slice(i, i + 80))!
      i += m[0].length
      push({ k: 'num', v: m[0], n: Number(m[0]) })
    } else if (/[A-Za-z_$\u00c0-\uffff]/.test(c)) {
      const m = /^[\w$\u00c0-\uffff]+/.exec(s.slice(i, i + 200))!
      i += m[0].length
      push({ k: 'name', v: m[0] })
    } else if (c === '"' || c === "'" || c === '\u201c' || c === '\u201d') {
      const end = c === '\u201c' ? '\u201d' : c
      let v = ''
      i++
      while (i < s.length && s[i] !== end) v += s[i] === '\\' ? escaped() : s[i++]
      if (i++ >= s.length) throw new Unread('a text without an end')
      push({ k: 'str', v })
    } else if (c === '`') {
      const text = [''], code: string[] = []
      i++
      while (i < s.length && s[i] !== '`') {
        if (s[i] === '$' && s[i + 1] === '{') {
          let deep = 1, j = i + 2
          while (j < s.length && deep) (deep += s[j] === '{' ? 1 : s[j] === '}' ? -1 : 0), j++
          code.push(s.slice(i + 2, j - 1))
          text.push('')
          i = j
        } else text[text.length - 1] += s[i] === '\\' ? escaped() : s[i++]
      }
      if (i++ >= s.length) throw new Unread('a text without an end')
      push({ k: 'tpl', v: '', parts: { text, code } })
    } else {
      const op = OPS.find((o) => s.startsWith(o, i))
      if (!op) throw new Unread('the sign ' + c)
      i += op.length
      push({ k: 'op', v: op })
    }
  }
  out.push({ k: 'end', v: '', line: true })
  return out
}

/** The names of one block, and those around it. */
class Scope {
  private own = new Map<string, unknown>()
  constructor(readonly up?: Scope, readonly root?: (name: string) => unknown) {}
  find(name: string): Scope | undefined {
    for (let s: Scope | undefined = this; s; s = s.up) if (s.own.has(name)) return s
  }
  read(name: string): unknown {
    const s = this.find(name)
    if (s) return s.own.get(name)
    let top: Scope = this
    while (top.up) top = top.up
    const v = top.root?.(name)
    if (v === undefined) throw new Unread(name)
    return v
  }
  has = (name: string) => this.own.has(name)
  put = (name: string, v: unknown) => void this.own.set(name, v)
  write(name: string, v: unknown) {
    ;(this.find(name) ?? this.top()).put(name, v)
  }
  private top(): Scope {
    let s: Scope = this
    while (s.up) s = s.up
    return s
  }
}
class Stop { constructor(readonly kind: 'break' | 'continue' | 'return', readonly value?: unknown) {} }
/** Steps that are left for everything that belongs together. */
export interface Fuel { left: number }
type Run = (s: Scope, f: Fuel) => unknown
const use = (f: Fuel) => {
  if (--f.left < 0) throw new Unread('it takes too long')
}

export const worth = (v: unknown): unknown => (v instanceof Thing ? (v.worth ? v.worth() : undefined) : v)
const isList = Array.isArray
export const num = (v: unknown): number => {
  const x = worth(v)
  return typeof x === 'number' ? x : isList(x) ? (x.length === 1 ? num(x[0]) : NaN) : typeof x === 'string' ? (x.trim() ? Number(x) : 0) : typeof x === 'boolean' ? Number(x) : x === null ? 0 : NaN
}
export const text = (v: unknown): string => {
  const x = worth(v)
  if (isList(x)) return x.map((n) => (n == null ? '' : text(n))).join(',')
  if (x instanceof Map) return '[object Object]'
  return typeof x === 'function' ? 'function' : String(x)
}
const truth = (v: unknown) => {
  const x = worth(v)
  return isList(x) || x instanceof Map || typeof x === 'function' ? true : !!x || (v instanceof Thing && !v.worth)
}
/** Lists of numbers are places and colors, which are calculated part by part. */
export function calc(op: string, a: unknown, b: unknown): unknown {
  a = worth(a)
  b = worth(b)
  const la = isList(a), lb = isList(b)
  if (la || lb) {
    if (op === '+' || op === '-') {
      if (typeof a === 'string' || typeof b === 'string') return op === '+' ? text(a) + text(b) : NaN
      const x = la ? (a as unknown[]) : [a], y = lb ? (b as unknown[]) : [b]
      return Array.from({ length: Math.max(x.length, y.length) }, (_, i) => calc(op, x[i] ?? 0, y[i] ?? 0))
    }
    if (op === '*' && la !== lb) return ((la ? a : b) as unknown[]).map((x) => calc('*', x, la ? b : a))
    if (op === '/' && la && !lb) return (a as unknown[]).map((x) => calc('/', x, b))
  }
  if (op === '+') return typeof a === 'string' || typeof b === 'string' ? text(a) + text(b) : num(a) + num(b)
  const x = num(a), y = num(b)
  switch (op) {
    case '-': return x - y
    case '*': return x * y
    case '/': return x / y
    case '%': return x % y
    case '**': return x ** y
    case '&': return x & y
    case '|': return x | y
    case '^': return x ^ y
    case '<<': return x << y
    case '>>': return x >> y
    case '>>>': return x >>> y
  }
  throw new Unread('the sign ' + op)
}
function same(a: unknown, b: unknown, strict: boolean): boolean {
  if (a === b) return true
  const x = worth(a), y = worth(b)
  if (x === y) return true
  if (x == null || y == null) return !strict && x == null && y == null
  if (isList(x) || isList(y) || x instanceof Map || y instanceof Map) return !strict && typeof x !== typeof y && text(x) === text(y)
  return typeof x === typeof y || strict ? false : num(x) === num(y)
}
const order = (op: string, a: unknown, b: unknown) => {
  const x = worth(a), y = worth(b), [p, q] = typeof x === 'string' && typeof y === 'string' ? [x, y] : [num(x), num(y)]
  return op === '<' ? p < q : op === '>' ? p > q : op === '<=' ? p <= q : p >= q
}
const whole = (v: unknown, usual = 0) => (v === undefined ? usual : Math.trunc(num(v)) || 0)
const most = (s: string) => {
  if (s.length > 100000) throw new Unread('a text that grows too long')
  return s
}
const TEXT: Record<string, (s: string, a: unknown[]) => unknown> = {
  charAt: (s, [i]) => s.charAt(whole(i)), charCodeAt: (s, [i]) => s.charCodeAt(whole(i)), toUpperCase: (s) => s.toUpperCase(), toLowerCase: (s) => s.toLowerCase(), trim: (s) => s.trim(),
  indexOf: (s, [x, i]) => s.indexOf(text(x), whole(i)), lastIndexOf: (s, [x]) => s.lastIndexOf(text(x)), includes: (s, [x]) => s.includes(text(x)), startsWith: (s, [x]) => s.startsWith(text(x)), endsWith: (s, [x]) => s.endsWith(text(x)),
  slice: (s, [a, b]) => s.slice(whole(a), whole(b, s.length)), substring: (s, [a, b]) => s.substring(whole(a), whole(b, s.length)), substr: (s, [a, n]) => { const from = whole(a) < 0 ? Math.max(0, s.length + whole(a)) : whole(a); return s.slice(from, from + Math.max(0, whole(n, s.length))) },
  split: (s, [x]) => (x === undefined ? [s] : s.split(text(x)).slice(0, 20000)), concat: (s, a) => most(s + a.map(text).join('')), replace: (s, [a, b]) => (typeof a === 'string' && typeof b === 'string' ? most(s.split(a).length > 1 ? s.slice(0, s.indexOf(a)) + b + s.slice(s.indexOf(a) + a.length) : s) : unread('replace')),
  padStart: (s, [n, x]) => most(s.padStart(Math.min(1000, whole(n)), x === undefined ? ' ' : text(x))), padEnd: (s, [n, x]) => most(s.padEnd(Math.min(1000, whole(n)), x === undefined ? ' ' : text(x))), repeat: (s, [n]) => { const k = Math.max(0, whole(n)); return s.length * k > 100000 ? unread('repeat') : s.repeat(k) }, toString: (s: string) => s, valueOf: (s: string) => s,
}
const NUMBER: Record<string, (n: number, a: unknown[]) => unknown> = {
  toFixed: (n, [d]) => n.toFixed(Math.max(0, Math.min(20, whole(d)))), toString: (n: number, [r]: unknown[]) => n.toString(Math.max(2, Math.min(36, whole(r, 10)))), valueOf: (n: number) => n,
  toLocaleString: (n: number) => n.toLocaleString('en-US'),
}
const LIST: Record<string, (l: unknown[], a: unknown[]) => unknown> = {
  push: (l, a) => (l.length > 20000 ? unread('a list that grows too long') : l.push(...a)), pop: (l) => l.pop(), shift: (l) => l.shift(), unshift: (l, a) => l.unshift(...a), reverse: (l) => l.reverse(), concat: (l, a) => l.concat(...a.map(worth)), join: (l, [x]) => most(l.map((v) => (v == null ? '' : text(v))).join(x === undefined ? ',' : text(x))),
  slice: (l, [a, b]) => l.slice(whole(a), whole(b, l.length)), indexOf: (l, [x]) => l.findIndex((v) => same(v, x, true)), includes: (l, [x]) => l.some((v) => same(v, x, true)), toString: (l: unknown[]) => text(l),
  splice: (l, [a, n, ...more]) => l.splice(whole(a), whole(n, l.length), ...more), map: (l, [f]) => l.map((v, i) => run(f, [v, i, l])), filter: (l, [f]) => l.filter((v, i) => truth(run(f, [v, i, l]))), forEach: (l, [f]) => l.forEach((v, i) => run(f, [v, i, l])),
  reduce: (l, a) => (a.length > 1 ? l.reduce((x, v, i) => run(a[0], [x, v, i, l]), a[1]) : l.reduce((x, v, i) => run(a[0], [x, v, i, l]))), some: (l, [f]) => l.some((v, i) => truth(run(f, [v, i, l]))), every: (l, [f]) => l.every((v, i) => truth(run(f, [v, i, l]))), find: (l, [f]) => l.find((v, i) => truth(run(f, [v, i, l]))),
  sort: (l, [f]) => l.sort(f === undefined ? (a, b) => (text(a) < text(b) ? -1 : 1) : (a, b) => num(run(f, [a, b])) || 0), fill: (l, [v]) => l.fill(v),
}
const unread = (what: string): never => {
  throw new Unread(what)
}
export function run(f: unknown, args: unknown[]): unknown {
  if (typeof f === 'function') return (f as Fn)(...args)
  if (f instanceof Thing && f.call) return f.call(args)
  return unread('something that is not a function')
}
const own = (table: object, name: string) => Object.hasOwn(table, name)
/** One part of a value. Only what is listed here can be reached. */
function part(of: unknown, name: unknown): unknown {
  if (of instanceof Thing) {
    const key = typeof name === 'number' ? String(name) : text(name), v = of.get(key)
    if (v !== undefined) return v
    const w = of.worth?.()
    return w === undefined ? unread(key) : part(w, name)
  }
  if (of == null) return unread(text(name) + ' of nothing')
  if (typeof of === 'string') {
    if (name === 'length') return of.length
    if (typeof name === 'number' || /^\d+$/.test(text(name))) return of[Number(name)]
    const f = own(TEXT, text(name)) && TEXT[text(name)]
    return f ? (...a: unknown[]) => f(of, a) : unread(text(name))
  }
  if (isList(of)) {
    if (name === 'length') return of.length
    const i = typeof name === 'number' ? name : /^\d+$/.test(text(name)) ? Number(text(name)) : NaN
    if (i === i) return of[i]
    const f = own(LIST, text(name)) && LIST[text(name)]
    return f ? (...a: unknown[]) => f(of, a) : unread(text(name))
  }
  if (typeof of === 'number') {
    const f = own(NUMBER, text(name)) && NUMBER[text(name)]
    return f ? (...a: unknown[]) => f(of, a) : unread(text(name))
  }
  if (of instanceof Map) return of.get(text(name))
  return unread(text(name))
}

class Parser {
  private at = 0
  private deep = 0
  constructor(private t: Token[]) {}
  private get now() { return this.t[this.at] }
  private is = (v: string) => this.now.k === 'op' && this.now.v === v
  private over = () => this.now.k === 'end'
  private word = (v: string) => this.now.k === 'name' && this.now.v === v
  private take(v: string) {
    if (!this.is(v)) return false
    this.at++
    return true
  }
  private need(v: string) {
    if (!this.take(v)) throw new Unread(`“${v}” is missing before “${this.now.v || 'the end'}”`)
  }
  private name(): string {
    if (this.now.k !== 'name') throw new Unread('a name is missing')
    return this.t[this.at++].v
  }
  private end() {
    if (this.take(';') || this.is('}') || this.now.k === 'end' || this.now.line) return
    throw new Unread(`“${this.now.v}” in an unexpected place`)
  }
  private down<T>(f: () => T): T {
    if (++this.deep > 200) throw new Unread('too many brackets')
    const v = f()
    this.deep--
    return v
  }
  /** The value of a program is that of its last line. */
  program(): Run {
    const list: Run[] = []
    while (this.now.k !== 'end') list.push(this.line())
    return this.all(list)
  }
  private all(list: Run[]): Run {
    return (s, f) => {
      let v: unknown
      for (const x of list) {
        const w = x(s, f)
        if (w instanceof Stop) return w
        if (w !== undefined) v = w
      }
      return v
    }
  }
  private block(): Run {
    this.need('{')
    const list: Run[] = []
    while (!this.is('}')) {
      if (this.now.k === 'end') throw new Unread('a “}” is missing')
      list.push(this.line())
    }
    this.at++
    const all = this.all(list)
    return (s, f) => all(new Scope(s), f)
  }
  private line(): Run {
    return this.down(() => this.statement())
  }
  private statement(): Run {
    if (this.take(';')) return () => undefined
    if (this.is('{')) return this.block()
    if (this.now.k === 'name') {
      const next = this.t[this.at + 1]
      switch (this.now.v) {
        case 'var': case 'const': return this.names()
        case 'let': if (next.k === 'name' || next.v === '[' || next.v === '{') return this.names(); break
        case 'if': return this.choice()
        case 'for': return this.loop()
        case 'while': return this.during()
        case 'do': return this.once()
        case 'switch': return this.cases()
        case 'try': return this.attempt()
        case 'function': {
          if (next.k !== 'name') break
          this.at++
          const name = this.name(), make = this.routine(name)
          return (s, f) => void s.put(name, make(s, f))
        }
        case 'return': {
          this.at++
          const v = this.is(';') || this.is('}') || this.over() || this.now.line ? undefined : this.expression()
          this.end()
          return (s, f) => new Stop('return', v?.(s, f))
        }
        case 'break': case 'continue': {
          const kind = this.name() as 'break' | 'continue'
          this.end()
          return () => new Stop(kind)
        }
        case 'throw': {
          this.at++
          const v = this.expression()
          this.end()
          return (s, f) => { throw new Unread(text(v(s, f))) }
        }
      }
    }
    const e = this.expression()
    this.end()
    return (s, f) => (use(f), e(s, f))
  }
  private names(end = true): Run {
    const kind = this.name(), list: ((s: Scope, f: Fuel) => void)[] = []
    do {
      const put = this.target(kind === 'var'), v = this.take('=') ? this.single() : undefined
      list.push((s, f) => put(s, v?.(s, f), !!v))
    } while (this.take(','))
    if (end) this.end()
    return (s, f) => { use(f); for (const x of list) x(s, f) }
  }
  /** A name, or several that share a list out: `[x, y]`. */
  private target(wide = false): (s: Scope, v: unknown, given: boolean) => void {
    if (this.take('[')) {
      const names: string[] = []
      while (!this.take(']')) {
        names.push(this.is(',') ? '' : this.name())
        if (!this.is(']')) this.need(',')
      }
      return (s, v) => names.forEach((n, i) => n && s.put(n, part(v, i)))
    }
    const name = this.name()
    return (s, v, given) => {
      // `var` belongs to the whole routine, so a second one in a loop goes on with the first.
      const up = wide ? s.find(name) : undefined
      if (up) given && up.put(name, v)
      else (wide ? this.wide(s) : s).put(name, v)
    }
  }
  private wide(s: Scope): Scope {
    while (s.up && !s.has('return ')) s = s.up
    return s
  }
  private choice(): Run {
    this.at++
    this.need('(')
    const is = this.expression()
    this.need(')')
    const yes = this.line()
    let no: Run | undefined
    if (this.word('else')) (this.at++, (no = this.line()))
    return (s, f) => (use(f), truth(is(s, f)) ? yes(s, f) : no?.(s, f))
  }
  private turn(body: Run, s: Scope, f: Fuel): { end?: Stop | true; v: unknown } {
    use(f)
    const v = body(s, f)
    if (v instanceof Stop && v.kind !== 'continue') return { end: v.kind === 'break' ? true : v, v: undefined }
    return { v: v instanceof Stop ? undefined : v }
  }
  private loop(): Run {
    this.at++
    this.need('(')
    let first: Run | undefined
    if (this.word('var') || this.word('let') || this.word('const')) {
      const next = this.t[this.at + 1], kind = this.t[this.at + 2]
      if (next.k === 'name' && kind.k === 'name' && (kind.v === 'of' || kind.v === 'in')) {
        this.at += 3
        const list = this.expression()
        this.need(')')
        const body = this.line()
        return (s, f) => {
          const all = worth(list(s, f)), items = kind.v === 'in' ? (isList(all) ? all.map((_, i) => String(i)) : all instanceof Map ? [...all.keys()] : []) : typeof all === 'string' ? [...all] : isList(all) ? all : unread('for … of')
          let last: unknown
          for (const x of items) {
            const own = new Scope(s)
            own.put(next.v, x)
            const { end, v } = this.turn(body, own, f)
            if (v !== undefined) last = v
            if (end) return end === true ? last : end
          }
          return last
        }
      }
      first = this.names(false)
    } else if (!this.is(';')) first = this.expression()
    this.need(';')
    const is = this.is(';') ? undefined : this.expression()
    this.need(';')
    const step = this.is(')') ? undefined : this.expression()
    this.need(')')
    const body = this.line()
    return (s, f) => {
      const own = new Scope(s)
      let last: unknown
      for (first?.(own, f); !is || truth(is(own, f)); step?.(own, f)) {
        const { end, v } = this.turn(body, own, f)
        if (v !== undefined) last = v
        if (end) return end === true ? last : end
      }
      return last
    }
  }
  private during(): Run {
    this.at++
    this.need('(')
    const is = this.expression()
    this.need(')')
    const body = this.line()
    return (s, f) => {
      let last: unknown
      while (truth(is(s, f))) {
        const { end, v } = this.turn(body, s, f)
        if (v !== undefined) last = v
        if (end) return end === true ? last : end
      }
      return last
    }
  }
  private once(): Run {
    this.at++
    const body = this.line()
    if (!this.word('while')) throw new Unread('“while” is missing')
    this.at++
    this.need('(')
    const is = this.expression()
    this.need(')')
    this.take(';')
    return (s, f) => {
      let last: unknown
      do {
        const { end, v } = this.turn(body, s, f)
        if (v !== undefined) last = v
        if (end) return end === true ? last : end
      } while (truth(is(s, f)))
      return last
    }
  }
  private cases(): Run {
    this.at++
    this.need('(')
    const of = this.expression()
    this.need(')')
    this.need('{')
    const list: { is?: Run; body: Run[] }[] = []
    while (!this.take('}')) {
      const kind = this.name()
      if (kind !== 'case' && kind !== 'default') throw new Unread('“case” is missing')
      const is = kind === 'case' ? this.expression() : undefined, body: Run[] = []
      this.need(':')
      while (!this.is('}') && !this.word('case') && !this.word('default')) body.push(this.line())
      list.push({ is, body })
    }
    return (s, f) => {
      use(f)
      const v = of(s, f), own = new Scope(s)
      let from = list.findIndex((c) => c.is && same(v, c.is(own, f), true)), last: unknown
      if (from < 0) from = list.findIndex((c) => !c.is)
      if (from >= 0) for (const c of list.slice(from)) {
        const w = this.all(c.body)(own, f)
        if (w instanceof Stop) return w.kind === 'break' ? last : w
        if (w !== undefined) last = w
      }
      return last
    }
  }
  private attempt(): Run {
    this.at++
    const body = this.block()
    let name = '', other: Run | undefined, after: Run | undefined
    if (this.word('catch')) {
      this.at++
      if (this.take('(')) ((name = this.name()), this.need(')'))
      other = this.block()
    }
    if (this.word('finally')) (this.at++, (after = this.block()))
    return (s, f) => {
      let v: unknown
      try {
        v = body(s, f)
      } catch (e) {
        if (f.left < 0 || !other) throw e
        const own = new Scope(s)
        if (name) own.put(name, new Map<string, unknown>([['message', String((e as Error).message)]]))
        v = other(own, f)
      }
      const w = after?.(s, f)
      return w instanceof Stop ? w : v
    }
  }
  private inputs(): { names: ((s: Scope, v: unknown, given: boolean) => void)[]; usual: (Run | undefined)[]; rest: string } {
    const names: ((s: Scope, v: unknown, given: boolean) => void)[] = [], usual: (Run | undefined)[] = []
    let rest = ''
    while (!this.take(')')) {
      if (this.take('...')) rest = this.name()
      else (names.push(this.target()), usual.push(this.take('=') ? this.single() : undefined))
      if (!this.is(')')) this.need(',')
    }
    return { names, usual, rest }
  }
  private made({ names, usual, rest }: ReturnType<Parser['inputs']>, body: Run, short: boolean): Run {
    return (s, f) => (...args: unknown[]) => {
      use(f)
      const own = new Scope(s)
      own.put('return ', true)
      if (!short) own.put('arguments', args)
      names.forEach((put, i) => put(own, args[i] === undefined ? usual[i]?.(own, f) : args[i], true))
      if (rest) own.put(rest, args.slice(names.length))
      const v = body(own, f)
      return v instanceof Stop ? v.value : short ? v : undefined
    }
  }
  /** After the word `function` and its name. */
  private routine(_name = ''): Run {
    this.need('(')
    const inputs = this.inputs(), body = this.block()
    return this.made(inputs, body, false)
  }
  private arrow(): Run | undefined {
    const from = this.at
    if (this.now.k === 'name' && this.t[this.at + 1].v === '=>' && this.t[this.at + 1].k === 'op') {
      const put = this.target()
      this.at++
      return this.short({ names: [put], usual: [undefined], rest: '' })
    }
    if (!this.is('(')) return
    let deep = 0, i = this.at
    for (; i < this.t.length; i++) {
      const { k, v } = this.t[i]
      if (k !== 'op') continue
      if (v === '(' || v === '[' || v === '{') deep++
      else if ((v === ')' || v === ']' || v === '}') && !--deep) break
    }
    if (this.t[i + 1]?.k !== 'op' || this.t[i + 1].v !== '=>') return
    this.at = from + 1
    const inputs = this.inputs()
    this.need('=>')
    return this.short(inputs)
  }
  private short(inputs: ReturnType<Parser['inputs']>): Run {
    if (this.is('{')) return this.made(inputs, this.block(), false)
    return this.made(inputs, this.single(), true)
  }

  expression(): Run {
    let e = this.single()
    while (this.take(',')) {
      const a = e, b = this.single()
      e = (s, f) => (a(s, f), b(s, f))
    }
    return e
  }
  private single(): Run {
    return this.down(() => this.assign())
  }
  private assign(): Run {
    const arrow = this.arrow()
    if (arrow) return arrow
    const from = this.at, left = this.either(), { k, v: op } = this.now
    if (k !== 'op' || !/^(=|[-+*/%]=|\*\*=|<<=|>>=|>>>=)$/.test(op)) return left
    const to = this.at
    this.at = from
    const put = this.place(to)
    if (this.at !== to) throw new Unread('a value is given to something that cannot keep it')
    this.at++
    const right = this.single(), way = op.slice(0, -1)
    return (s, f) => {
      use(f)
      const v = way ? calc(way, left(s, f), right(s, f)) : right(s, f)
      put(s, f, v)
      return v
    }
  }
  /** Something that keeps a value: a name, or a part of a list. */
  private place(to: number): (s: Scope, f: Fuel, v: unknown) => void {
    if (this.now.k === 'name' && this.at + 1 === to) {
      const name = this.name()
      return (s, _, v) => s.write(name, v)
    }
    // The last [...] or .name before the sign is the part that changes.
    let deep = 0, i = to - 1
    if (this.t[i].v === ']' && this.t[i].k === 'op') {
      for (; i > this.at; i--) {
        const { k, v } = this.t[i]
        if (k === 'op' && v === ']') deep++
        else if (k === 'op' && v === '[' && !--deep) break
      }
    } else if (this.t[i].k === 'name' && this.t[i - 1]?.v === '.') i--
    else throw new Unread('a value is given to something that cannot keep it')
    const of = new Parser([...this.t.slice(this.at, i), { k: 'end', v: '', line: true }]).expression()
    const key = this.t[i].v === '.' ? ((name) => () => name)(this.t[i + 1].v) : new Parser([...this.t.slice(i + 1, to - 1), { k: 'end', v: '', line: true }]).expression()
    this.at = to
    return (s, f, v) => {
      const box = of(s, f), k = worth((key as Run)(s, f))
      if (isList(box)) {
        const n = Number(k)
        if (!(n >= 0 && n < 20000) || n % 1) unread('a list that grows too long')
        box[n] = v
      } else if (box instanceof Map) box.set(text(k), v)
      else unread('changing ' + text(k))
    }
  }
  private either(): Run {
    const is = this.chain(0)
    if (!this.take('?')) return is
    const yes = this.single()
    this.need(':')
    const no = this.single()
    return (s, f) => (truth(is(s, f)) ? yes(s, f) : no(s, f))
  }
  private static RANKS: string[][] = [['??'], ['||'], ['&&'], ['|'], ['^'], ['&'], ['==', '!=', '===', '!=='], ['<', '>', '<=', '>='], ['<<', '>>', '>>>'], ['+', '-'], ['*', '/', '%']]
  private chain(rank: number): Run {
    if (rank === Parser.RANKS.length) return this.power()
    let a = this.chain(rank + 1)
    while (this.now.k === 'op' && Parser.RANKS[rank].includes(this.now.v)) {
      const op = this.t[this.at++].v, x = a, y = this.chain(rank + 1)
      a = op === '&&' ? (s, f) => { const v = x(s, f); return truth(v) ? y(s, f) : v }
        : op === '||' ? (s, f) => { const v = x(s, f); return truth(v) ? v : y(s, f) }
        : op === '??' ? (s, f) => x(s, f) ?? y(s, f)
        : op === '==' || op === '===' ? (s, f) => (use(f), same(x(s, f), y(s, f), op === '==='))
        : op === '!=' || op === '!==' ? (s, f) => (use(f), !same(x(s, f), y(s, f), op === '!=='))
        : rank === 7 ? (s, f) => (use(f), order(op, x(s, f), y(s, f)))
        : (s, f) => (use(f), calc(op, x(s, f), y(s, f)))
    }
    return a
  }
  private power(): Run {
    const a = this.unary()
    if (!this.take('**')) return a
    const b = this.power()
    return (s, f) => calc('**', a(s, f), b(s, f))
  }
  private unary(): Run {
    return this.down(() => {
      const { k, v } = this.now
      if (k === 'op' && (v === '-' || v === '+' || v === '!' || v === '~')) {
        this.at++
        const x = this.unary()
        return v === '-' ? (s, f) => { const w = worth(x(s, f)); return isList(w) ? calc('*', w, -1) : -num(w) } : v === '+' ? (s, f) => num(x(s, f)) : v === '!' ? (s, f) => !truth(x(s, f)) : (s, f) => ~num(x(s, f))
      }
      if (k === 'op' && (v === '++' || v === '--')) {
        this.at++
        const from = this.at, x = this.after(), to = this.at
        this.at = from
        const put = this.place(to)
        return (s, f) => { const n = num(x(s, f)) + (v === '++' ? 1 : -1); put(s, f, n); return n }
      }
      if (k === 'name' && v === 'typeof') {
        this.at++
        const x = this.unary()
        return (s, f) => { let w: unknown; try { w = worth(x(s, f)) } catch { return 'undefined' } return isList(w) || w instanceof Map || w === null ? 'object' : typeof w }
      }
      if (k === 'name' && v === 'new') {
        this.at++
        const name = this.name()
        if (name !== 'Array') throw new Unread('new ' + name)
        const args = this.take('(') ? this.args() : []
        return (s, f) => { const a = args.flatMap((x) => x(s, f)); return a.length === 1 && typeof a[0] === 'number' ? Array.from({ length: Math.min(20000, a[0]) }, () => 0) : a }
      }
      const from = this.at, x = this.after(), to = this.at
      if (this.now.k === 'op' && (this.now.v === '++' || this.now.v === '--') && !this.now.line) {
        const by = this.now.v === '++' ? 1 : -1
        this.at = from
        const put = this.place(to)
        this.at++
        return (s, f) => { const n = num(x(s, f)); put(s, f, n + by); return n }
      }
      return x
    })
  }
  private args(): Run[] {
    const out: Run[] = []
    while (!this.take(')')) {
      const all = this.take('...'), x = this.single()
      out.push(all ? (s, f) => { const v = worth(x(s, f)); return isList(v) ? v : [v] } : (s, f) => [x(s, f)])
      if (!this.is(')')) this.need(',')
    }
    return out
  }
  /** What follows a value: its parts and calls. */
  private after(): Run {
    let x = this.atom()
    for (;;) {
      const of = x
      if (this.take('.') || (this.is('?.') && this.t[this.at + 1].k === 'name' && this.take('?.'))) {
        const maybe = this.t[this.at - 1].v === '?.', name = this.name()
        x = (s, f) => { use(f); const o = of(s, f); return maybe && o == null ? undefined : part(o, name) }
      } else if (this.take('[')) {
        const key = this.expression()
        this.need(']')
        x = (s, f) => { use(f); return part(of(s, f), worth(key(s, f))) }
      } else if (this.is('(')) {
        this.at++
        const args = this.args()
        x = (s, f) => { use(f); return run(of(s, f), args.flatMap((a) => a(s, f) as unknown[])) }
      } else return x
    }
  }
  private atom(): Run {
    const t = this.t[this.at++]
    if (t.k === 'num') return () => t.n
    if (t.k === 'str') return () => t.v
    if (t.k === 'tpl') {
      const code = t.parts!.code.map((c) => new Parser(tokens(c)).expression()), { text: rows } = t.parts!
      return (s, f) => most(rows.map((r, i) => r + (code[i] ? text(code[i](s, f)) : '')).join(''))
    }
    if (t.k === 'name') {
      switch (t.v) {
        case 'true': return () => true
        case 'false': return () => false
        case 'null': return () => null
        case 'undefined': return () => undefined
        case 'function': {
          if (this.now.k === 'name') this.at++
          return this.routine()
        }
      }
      return (s) => s.read(t.v)
    }
    if (t.v === '(') {
      const e = this.expression()
      this.need(')')
      return e
    }
    if (t.v === '[') {
      const list: Run[] = []
      while (!this.take(']')) {
        const all = this.take('...'), x = this.single()
        list.push(all ? (s, f) => { const v = worth(x(s, f)); return isList(v) ? v : [v] } : (s, f) => [x(s, f)])
        if (!this.is(']')) this.need(',')
      }
      return (s, f) => (use(f), list.flatMap((x) => x(s, f) as unknown[]))
    }
    if (t.v === '{') {
      const list: [string, Run][] = []
      while (!this.take('}')) {
        const key = this.t[this.at++]
        if (key.k === 'op' || key.k === 'end') throw new Unread('a name is missing')
        list.push([key.v, this.take(':') ? this.single() : (s) => s.read(key.v)])
        if (!this.is('}')) this.need(',')
      }
      return (s, f) => new Map(list.map(([k, x]) => [k, x(s, f)]))
    }
    throw new Unread(t.k === 'end' ? 'the end is missing' : `“${t.v}” in an unexpected place`)
  }
}

export interface Formula { (names: (name: string) => unknown, fuel: Fuel): unknown }
/** Prepares a program. The result gives its value for the names of one moment. */
export function formula(source: string): Formula {
  if (source.length > 200000) throw new Unread('it is too long')
  const program = new Parser(tokens(source)).program()
  return (names, fuel) => {
    const v = program(new Scope(undefined, names), fuel)
    return v instanceof Stop ? v.value : v
  }
}
const MATH = new Map<string, unknown>([
  ...(['E', 'LN10', 'LN2', 'LOG10E', 'LOG2E', 'PI', 'SQRT1_2', 'SQRT2'] as const).map((k): [string, unknown] => [k, Math[k]]),
  ...(['abs', 'acos', 'asin', 'atan', 'atan2', 'ceil', 'cos', 'exp', 'floor', 'log', 'max', 'min', 'pow', 'round', 'sin', 'sqrt', 'tan', 'sign', 'trunc', 'hypot', 'cbrt', 'log2', 'log10', 'sinh', 'cosh', 'tanh'] as const).map((k): [string, unknown] => [k, (...a: unknown[]) => (Math[k] as (...n: number[]) => number)(...a.map(num))]),
])
/** What every program knows. */
export const COMMON = new Map<string, unknown>([
  ['Math', MATH], ['NaN', NaN], ['Infinity', Infinity],
  ['parseInt', (v: unknown, r: unknown) => parseInt(text(v), r === undefined ? 10 : num(r))], ['parseFloat', (v: unknown) => parseFloat(text(v))], ['isNaN', (v: unknown) => Number.isNaN(num(v))], ['isFinite', (v: unknown) => Number.isFinite(num(v))],
  ['Number', (v: unknown) => num(v)], ['String', (v: unknown) => text(v)], ['Boolean', (v: unknown) => truth(v)],
])
