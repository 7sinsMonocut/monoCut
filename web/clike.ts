// Reads the C-like languages that picture plug-ins are written in (GLSL of any age, and DCTL) and writes GLSL for this
// browser. Only the functions that the plug-in really uses are written, every name gets a mark in front of it, and
// whole numbers become fractions where the graphics card insists on it. Nothing here runs any of the code.
export class Odd extends Error {}
const fail = (why: string): never => { throw new Odd(why) }

// ---------------------------------------------------------------- pieces of text, #define and #if
type Tok = { t: string; no?: Set<string> }
const TOKEN = /\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|\n|[^\S\n]+|[A-Za-z_]\w*|0[xX][\da-fA-F]+[uUlL]*|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?[a-zA-Z]*|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)'|<<=|>>=|\+\+|--|->|<<|>>|<=|>=|==|!=|&&|\|\||[+\-*/%&|^]=|##|[^]/g
const word = (t: string | undefined) => t !== undefined && /^[A-Za-z_]/.test(t)
const MOST = 400_000
interface Macro { args?: string[]; body: Tok[] }
/** Text by file name, for lines such as #include "colors.h". */
export type Files = Map<string, string>
export class Reader {
  macros = new Map<string, Macro>()
  /** Lines such as DEFINE_UI_PARAMS(…), kept as they were written. */
  said: { name: string; args: string }[] = []
  /** Which of the files were really needed. */
  used = new Set<string>()
  private left = MOST
  private deep = 0
  constructor(private files: Files, defines: Record<string, string>, private keep: string[] = []) {
    for (const [k, v] of Object.entries(defines)) this.macros.set(k, { body: this.cut(v) })
  }
  private cut(text: string): Tok[] {
    return (text.match(TOKEN) ?? []).filter((t) => !/^(\s|\/\/|\/\*)/.test(t)).map((t) => ({ t }))
  }
  read(text: string): Tok[] {
    if (text.length > MOST) fail('It is too long.')
    if (++this.deep > 20) fail('Its files name each other in a circle.')
    const out: Tok[] = [], on: { now: boolean; was: boolean }[] = [], clean = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/\\[^\S\n]*\n/g, ' ').replace(/\/\*[\s\S]*?(\*\/|$)/g, (c) => c.replace(/[^\n]/g, '') || ' ').replace(/\/\/[^\n]*/g, '')
    let line: Tok[] = []
    const flush = () => { out.push(...this.expand(line)); line = [] }, live = () => on.every((o) => o.now), lines = clean.split('\n')
    for (let i = 0; i < lines.length; i++) {
      const hash = /^\s*#\s*(\w*)(.*)$/.exec(lines[i])
      if (hash) {
        const [, what, rest] = hash, name = /^\s*(\w+)/.exec(rest)?.[1] ?? ''
        if (/^(if|ifdef|ifndef)$/.test(what)) {
          const now = live() && (what === 'if' ? this.test(rest) : this.macros.has(name) === (what === 'ifdef'))
          on.push({ now, was: now || !live() })
        } else if (what === 'elif' || what === 'else') {
          const top = on.pop() ?? fail('An #else stands alone.')
          const now = !top.was && live() && (what === 'else' || this.test(rest))
          on.push({ now, was: top.was || now })
        } else if (what === 'endif') on.pop()
        else if (live()) {
          flush()
          if (what === 'define') {
            const m = /^\s*(\w+)(\(([^)]*)\))?(.*)$/.exec(rest)
            if (m) this.macros.set(m[1], { ...(m[2] !== undefined && { args: m[3].split(',').map((a) => a.trim()).filter(Boolean) }), body: this.cut(m[4]) })
          } else if (what === 'undef') this.macros.delete(name)
          else if (what === 'include') {
            const file = /["<]([^">]+)[">]/.exec(rest)?.[1].split(/[\\/]/).pop() ?? '', found = this.files.get(file.toLowerCase())
            if (found === undefined) fail(`It needs the file “${file}”. Choose both files together.`)
            this.used.add(file.toLowerCase())
            out.push(...this.read(found!))
          }
        }
        continue
      }
      if (!live()) continue
      const raw = /^\s*(\w+)\s*\(/.exec(lines[i])
      if (raw && this.keep.includes(raw[1])) {
        flush()
        let all = lines[i]
        while (!/\)\s*;?\s*$/.test(all) && i + 1 < lines.length) all += lines[++i]
        this.said.push({ name: raw[1], args: all.slice(all.indexOf('(') + 1, all.lastIndexOf(')')) })
        continue
      }
      line.push(...this.cut(lines[i]))
    }
    flush()
    this.deep--
    return out
  }
  private expand(list: Tok[]): Tok[] {
    const out: Tok[] = [], todo = list.slice().reverse()
    while (todo.length) {
      const k = todo.pop()!, m = word(k.t) ? this.macros.get(k.t) : undefined
      if (--this.left < 0) fail('It is too long.')
      if (!m || k.no?.has(k.t)) {
        out.push(k)
        continue
      }
      const no = new Set(k.no).add(k.t)
      let body = m.body
      if (m.args) {
        if (todo[todo.length - 1]?.t !== '(') {
          out.push(k)
          continue
        }
        todo.pop()
        const args: Tok[][] = [[]]
        for (let deep = 1; todo.length; ) {
          const x = todo.pop()!
          if (x.t === '(' || x.t === '[' || x.t === '{') deep++
          else if (x.t === ')' || x.t === ']' || x.t === '}') { if (!--deep) break }
          else if (x.t === ',' && deep === 1) {
            args.push([])
            continue
          }
          args[args.length - 1].push(x)
        }
        body = body.flatMap((b, i) => {
          const at = m.args!.indexOf(b.t)
          return at < 0 ? [b] : body[i - 1]?.t === '##' || body[i + 1]?.t === '##' ? (args[at] ?? []) : this.expand(args[at] ?? [])
        })
      }
      const glued: Tok[] = []
      for (let i = 0; i < body.length; i++) {
        if (body[i].t === '##' && glued.length && body[i + 1]) glued.push({ t: glued.pop()!.t + body[++i].t })
        else glued.push(body[i])
      }
      for (let i = glued.length; i--; ) todo.push({ t: glued[i].t, no: new Set([...no, ...(glued[i].no ?? [])]) })
    }
    return out
  }
  private test(text: string): boolean {
    const list = this.cut(text)
    for (let i = 0; i < list.length; i++)
      if (list[i].t === 'defined') {
        const open = list[i + 1]?.t === '(', name = list[i + (open ? 2 : 1)]?.t ?? ''
        list.splice(i, open ? 4 : 2, { t: this.macros.has(name) ? '1' : '0' })
      }
    return !!this.value(list)
  }
  /** What a constant is, for #if and for settings. */
  number(text: string): number | undefined {
    try {
      return this.value(this.cut(text))
    } catch {
      return
    }
  }
  private value(list: Tok[]): number {
    const v = fold(new Parser(this.expand(list)).expr(), () => 0)
    return v ?? fail('An #if cannot be read.')
  }
}

// ---------------------------------------------------------------- the parts of a program
export interface Type { n: string; d?: number[]; ch?: string }
interface TypeRef { n: string; ptr?: boolean; dims?: (Expr | undefined)[]; fixed?: boolean }
type Expr =
  | { k: 'num'; v: string; t: string } | { k: 'id'; n: string } | { k: 'bin'; o: string; a: Expr; b: Expr } | { k: 'un'; o: string; a: Expr } | { k: 'post'; o: string; a: Expr } | { k: 'set'; o: string; a: Expr; b: Expr } | { k: 'if'; a: Expr; b: Expr; c: Expr }
  | { k: 'call'; n: string; a: Expr[] } | { k: 'make'; t: TypeRef; a: Expr[] } | { k: 'dot'; a: Expr; n: string } | { k: 'size'; a: Expr } | { k: 'at'; a: Expr; i: Expr } | { k: 'cast'; t: TypeRef; a: Expr } | { k: 'list'; a: Expr[]; text?: boolean } | { k: 'both'; a: Expr; b: Expr }
interface One { n: string; dims: (Expr | undefined)[]; e?: Expr; ptr?: boolean }
type Line =
  | { k: 'var'; t: TypeRef; fixed: boolean; all: One[] } | { k: 'do'; e: Expr } | { k: 'if'; c: Expr; a: Line; b?: Line } | { k: 'for'; i?: Line; c?: Expr; s?: Expr; b: Line } | { k: 'while'; c: Expr; b: Line; last?: boolean }
  | { k: 'back'; e?: Expr } | { k: 'word'; w: string } | { k: 'all'; b: Line[] } | { k: 'switch'; e: Expr; b: Line[] } | { k: 'case'; e?: Expr }
interface Param { t: TypeRef; n: string; dims: (Expr | undefined)[]; way: 'in' | 'out' | 'inout' }
interface Func { n: string; t: TypeRef; p: Param[]; b: Line; i: number }
interface Global { n: string; t: TypeRef; dims: (Expr | undefined)[]; e?: Expr; fixed: boolean; way?: string }

const SAME: Record<string, string> = { float2: 'vec2', float3: 'vec3', float4: 'vec4', int2: 'ivec2', int3: 'ivec3', int4: 'ivec4', uint2: 'uvec2', uint3: 'uvec3', uint4: 'uvec4', half: 'float', double: 'float', half2: 'vec2', half3: 'vec3', half4: 'vec4', char: 'int', short: 'int', long: 'int', unsigned: 'uint', signed: 'int', mat2x2: 'mat2', mat3x3: 'mat3', mat4x4: 'mat4', size_t: 'int', uchar: 'uint', ushort: 'uint' }
const BASIC = new Set('void float int uint bool vec2 vec3 vec4 ivec2 ivec3 ivec4 uvec2 uvec3 uvec4 bvec2 bvec3 bvec4 mat2 mat3 mat4 mat2x3 mat2x4 mat3x2 mat3x4 mat4x2 mat4x3 sampler2D __TEXTURE__'.split(' '))
const SKIP = new Set('__DEVICE__ __PRIVATE__ __OVERLOAD_INLINE__ inline static extern register volatile highp mediump lowp smooth flat centroid invariant __inline__ __forceinline__ __global__ precise'.split(' '))
const FIXED = new Set('const __CONSTANT__ __CONSTANTREF__'.split(' ')), WAY = new Set('in out inout uniform varying attribute'.split(' '))
const ORDER: Record<string, number> = { '||': 1, '&&': 3, '|': 4, '^': 5, '&': 6, '==': 7, '!=': 7, '<': 8, '>': 8, '<=': 8, '>=': 8, '<<': 9, '>>': 9, '+': 10, '-': 10, '*': 11, '/': 11, '%': 11 }
const SETS = new Set('= += -= *= /= %= &= |= ^= <<= >>='.split(' '))
export class Parser {
  funcs: Func[] = []
  globals = new Map<string, Global>()
  structs = new Map<string, Param[]>()
  alias = new Map<string, TypeRef>()
  enums = new Map<string, number>()
  private i = 0
  constructor(private list: Tok[]) {}
  private get t() { return this.list[this.i]?.t }
  private peek(n = 1) { return this.list[this.i + n]?.t }
  private is(t: string) { return this.t === t && (this.i++, true) }
  private need(t: string) { if (!this.is(t)) fail(`“${t}” is missing before “${[0, 1, 2, 3].map((n) => this.peek(n) ?? '').join(' ').trim() || 'the end'}”.`) }
  private name() { const t = this.t; if (!word(t)) fail(`A name is missing before “${t ?? 'the end'}”.`); this.i++; return t! }
  private isType(t = this.t) { return t !== undefined && (BASIC.has(t) || Object.hasOwn(SAME, t) || this.structs.has(t) || this.alias.has(t)) }
  private isStart(): boolean {
    let n = 0
    const word1 = (t?: string) => t !== undefined && (SKIP.has(t) || FIXED.has(t) || WAY.has(t))
    while (word1(this.peek(n))) n++
    const t = this.peek(n)
    if (t === 'struct' || t === 'enum') return true
    if (!this.isType(t)) return false
    // The name of a type can also be used as a name, and vec3(…).x starts with one.
    const next = this.peek(n + 1)
    return n > 0 || word(next) || next === '[' || (next === '*' && word(this.peek(n + 2)))
  }
  private dims(): (Expr | undefined)[] {
    const out: (Expr | undefined)[] = []
    while (this.is('[')) {
      out.push(this.t === ']' ? undefined : this.expr())
      this.need(']')
    }
    return out
  }
  private type(): { t: TypeRef; way?: string } {
    let way: string | undefined, fixed = false, small: string | undefined
    for (;;) {
      const t = this.t ?? fail('It ends too early.')
      if (t === 'layout') {
        this.i++
        this.need('(')
        while (this.t && !this.is(')')) this.i++
      } else if (SKIP.has(t)) this.i++
      else if (FIXED.has(t)) (fixed = true), this.i++
      else if (WAY.has(t)) (way = t), this.i++
      else if (/^(unsigned|signed|long|short)$/.test(t) && this.isType(this.peek())) (small ??= t === 'unsigned' ? 'uint' : undefined), this.i++
      else break
    }
    let n = this.t ?? ''
    if (n === 'struct') {
      this.i++
      if (word(this.t) && this.peek() !== '{') n = this.name()
      else n = this.struct(word(this.t) ? this.name() : undefined)
    } else if (n === 'enum') n = this.many()
    else if (this.isType()) this.i++
    else fail(`“${n}” is not known.`)
    let t: TypeRef = { n: small ?? SAME[n] ?? n }
    const known = this.alias.get(n)
    if (known) t = { ...known }
    // Words such as const may also stand behind the type.
    while (this.t && (FIXED.has(this.t) || SKIP.has(this.t))) fixed ||= FIXED.has(this.t), this.i++
    if (this.t === '*' || this.t === '&') (t.ptr = true), this.i++
    while (this.t === 'const' || this.t === '__restrict__' || this.t === '*') this.i++
    if (this.t === '[') t.dims = this.dims()
    if (fixed) t.fixed = true
    return { t, way }
  }
  private struct(name = 'S' + this.structs.size): string {
    const all: Param[] = []
    this.structs.set(name, all)
    this.need('{')
    while (!this.is('}')) {
      const { t } = this.type()
      do {
        const n = this.name(), dims = this.dims()
        if (this.t === '(') fail('It uses parts of C++ that a picture effect does not need.')
        all.push({ t, n, dims, way: 'in' })
      } while (this.is(','))
      this.need(';')
    }
    return name
  }
  private many(): string {
    this.need('enum')
    if (word(this.t)) this.alias.set(this.name(), { n: 'int' })
    if (this.is('{')) {
      let v = 0
      while (!this.is('}')) {
        const n = this.name()
        if (this.is('=')) v = fold(this.one(), (x) => this.enums.get(x)) ?? fail('A list of names cannot be read.')
        this.enums.set(n, v++)
        this.is(',')
      }
    }
    return 'int'
  }
  program(): this {
    while (this.t) {
      if (this.is(';')) continue
      if (this.is('precision')) {
        while (this.t && !this.is(';')) this.i++
        continue
      }
      if (this.t === '__attribute__' || this.t === 'template' || this.t === 'namespace' || this.t === 'class') fail('It uses parts of C++ that a picture effect does not need.')
      if (this.is('typedef')) {
        const { t } = this.type()
        do {
          this.is('*')
          const n = this.name(), dims = this.dims()
          if (this.structs.has(n)) continue
          this.alias.set(n, dims.length ? { ...t, dims } : t)
        } while (this.is(','))
        this.need(';')
        continue
      }
      const { t, way } = this.type()
      if (this.is(';')) continue
      const n = this.name()
      if (this.is('(')) {
        const p: Param[] = []
        while (!this.is(')')) {
          if (this.t === 'void' && this.peek() === ')') {
            this.i++
            continue
          }
          const { t, way } = this.type(), n = word(this.t) ? this.name() : '_', dims = this.dims()
          p.push({ t, n, dims, way: way === 'out' || way === 'inout' ? way : 'in' })
          if (this.t !== ')') this.need(',')
        }
        if (this.is(';')) continue
        this.funcs.push({ n, t, p, b: this.block(), i: this.funcs.length })
        continue
      }
      for (let name = n; ; name = this.name()) {
        const dims = this.dims(), e = this.is('=') ? this.init() : undefined
        this.globals.set(name, { n: name, t, dims, e, fixed: !!t.fixed, way })
        if (!this.is(',')) break
      }
      this.need(';')
    }
    return this
  }
  private init(): Expr {
    if (!this.is('{')) return this.one()
    const a: Expr[] = []
    while (!this.is('}')) {
      a.push(this.init())
      if (this.t !== '}') this.need(',')
    }
    return { k: 'list', a }
  }
  private block(): Line {
    this.need('{')
    const b: Line[] = []
    while (!this.is('}')) b.push(this.line())
    return { k: 'all', b }
  }
  private line(): Line {
    const t = this.t ?? fail('It ends too early.')
    if (t === '{') return this.block()
    if (this.is(';')) return { k: 'all', b: [] }
    if (this.is('if')) {
      this.need('(')
      const c = this.expr()
      this.need(')')
      const a = this.line()
      return { k: 'if', c, a, ...(this.is('else') && { b: this.line() }) }
    }
    if (this.is('for')) {
      this.need('(')
      const i = this.is(';') ? undefined : this.plain(), c = this.t === ';' ? undefined : this.expr()
      this.need(';')
      const s = this.t === ')' ? undefined : this.expr()
      this.need(')')
      return { k: 'for', i, c, s, b: this.line() }
    }
    if (this.is('while')) {
      this.need('(')
      const c = this.expr()
      this.need(')')
      return { k: 'while', c, b: this.line() }
    }
    if (this.is('do')) {
      const b = this.line()
      this.need('while')
      this.need('(')
      const c = this.expr()
      this.need(')')
      this.need(';')
      return { k: 'while', c, b, last: true }
    }
    if (this.is('switch')) {
      this.need('(')
      const e = this.expr()
      this.need(')')
      this.need('{')
      const b: Line[] = []
      while (!this.is('}')) {
        if (this.is('case')) b.push({ k: 'case', e: this.expr() }), this.need(':')
        else if (this.is('default')) b.push({ k: 'case' }), this.need(':')
        else b.push(this.line())
      }
      return { k: 'switch', e, b }
    }
    if (this.is('return')) {
      const e = this.t === ';' ? undefined : this.t === '{' ? this.init() : this.expr()
      this.need(';')
      return { k: 'back', e }
    }
    if (t === 'break' || t === 'continue' || t === 'discard') {
      this.i++
      this.need(';')
      return { k: 'word', w: t }
    }
    if (t === 'goto') fail('It jumps around in its code, which no shader can do.')
    return this.plain()
  }
  /** A new name or something to work out, up to the semicolon. */
  private plain(): Line {
    if (!this.isStart()) {
      const e = this.expr()
      this.need(';')
      return { k: 'do', e }
    }
    const { t } = this.type(), all: One[] = []
    if (this.is(';')) return { k: 'all', b: [] }
    do {
      const ptr = this.is('*') || undefined, n = this.name(), dims = this.dims()
      all.push({ n, dims, e: this.is('=') ? this.init() : undefined, ptr })
    } while (this.is(','))
    this.need(';')
    return { k: 'var', t, fixed: !!t.fixed, all }
  }
  expr(): Expr {
    let a = this.one()
    while (this.is(',')) a = { k: 'both', a, b: this.one() }
    return a
  }
  private one(): Expr {
    const a = this.pair(0)
    if (this.is('?')) {
      const b = this.expr()
      this.need(':')
      return { k: 'if', a, b, c: this.one() }
    }
    if (this.t !== undefined && SETS.has(this.t)) {
      const o = this.t
      this.i++
      return { k: 'set', o, a, b: this.t === '{' ? this.init() : this.one() }
    }
    return a
  }
  private pair(least: number): Expr {
    let a = this.unary()
    for (;;) {
      const o = this.t ?? '', p = Object.hasOwn(ORDER, o) ? ORDER[o] : 0
      if (!p || p <= least) return a
      this.i++
      a = { k: 'bin', o, a, b: this.pair(p) }
    }
  }
  private unary(): Expr {
    const t = this.t ?? fail('It ends too early.')
    if (/^(-|\+|!|~|\+\+|--|\*|&)$/.test(t)) {
      this.i++
      return { k: 'un', o: t, a: this.unary() }
    }
    if (t === '(') {
      // (float)x and (__PRIVATE__ int *)&x
      const from = this.i++
      let n = 0
      while (this.peek(n) && (SKIP.has(this.peek(n)!) || FIXED.has(this.peek(n)!))) n++
      if (this.isType(this.peek(n))) {
        const kept = this.i, { t } = this.type()
        if (this.is(')') && !/^([)\];,.]|[-+*/%<>=!&|^?:]=?|&&|\|\||==)$/.test(this.t ?? ')') || (this.list[this.i - 1]?.t === ')' && /^[-&*!~]$/.test(this.t ?? '') && this.list[kept]?.t !== ')')) return { k: 'cast', t, a: this.t === '{' ? this.init() : this.unary() }
      }
      this.i = from
    }
    return this.after(this.first())
  }
  private after(a: Expr): Expr {
    for (;;) {
      if (this.is('[')) {
        a = { k: 'at', a, i: this.expr() }
        this.need(']')
      } else if (this.is('.') || this.is('->')) {
        const n = this.name()
        if (n === 'length' && this.is('(')) {
          this.need(')')
          a = { k: 'size', a }
        } else if (this.t === '(') fail('It uses parts of C++ that a picture effect does not need.')
        else a = { k: 'dot', a, n }
      } else if (this.t === '++' || this.t === '--') a = { k: 'post', o: this.list[this.i++].t, a }
      else return a
    }
  }
  private first(): Expr {
    const t = this.t ?? fail('It ends too early.')
    if (this.is('(')) {
      const e = this.expr()
      this.need(')')
      return e
    }
    if (/^[\d.]/.test(t)) {
      this.i++
      if (/^0x/i.test(t)) return { k: 'num', v: t.replace(/[uUlL]+$/, ''), t: /u/i.test(t) ? 'uint' : 'int' }
      const [, v, end] = /^([\d.]+(?:[eE][+-]?\d+)?)(\w*)$/.exec(t) ?? fail(`“${t}” is no number.`)
      if (/[.eE]/.test(v) || /^(f|lf|h)$/i.test(end)) return { k: 'num', v, t: 'float' }
      return { k: 'num', v: String(parseInt(v, v.length > 1 && v[0] === '0' ? 8 : 10)), t: /u/i.test(end) ? 'uint' : 'int' }
    }
    if (t === 'true' || t === 'false') return this.i++, { k: 'num', v: t, t: 'bool' }
    if (t === '{') return this.init()
    if (t[0] === "'" && t.length > 2) return this.i++, { k: 'num', v: String(t[1] === '\\' ? ({ n: 10, t: 9, 0: 0 } as Record<string, number>)[t[2]] ?? t.charCodeAt(2) : t.charCodeAt(1)), t: 'int' }
    if (t[0] === '"' && t.length > 1) return this.i++, { k: 'list', text: true, a: [...t.slice(1, -1).replace(/\\(.)/g, (_, c: string) => (c === 'n' ? '\n' : c)), '\0'].map((c) => ({ k: 'num', v: String(c.charCodeAt(0)), t: 'int' })) }
    if (!word(t)) fail(`“${t}” is not expected here.`)
    if (this.isType() && (this.peek() === '(' || this.peek() === '[')) {
      const { t } = this.type()
      return { k: 'make', t, a: this.args() }
    }
    this.i++
    return this.t === '(' ? { k: 'call', n: t, a: this.args() } : { k: 'id', n: t }
  }
  private args(): Expr[] {
    const a: Expr[] = []
    this.need('(')
    while (!this.is(')')) {
      if (this.t === 'void' && this.peek() === ')') this.i++
      else a.push(this.t === '{' ? this.init() : this.one())
      if (this.t !== ')') this.need(',')
    }
    return a
  }
}
/** The value of something that never changes. */
function fold(e: Expr, known: (n: string) => number | undefined): number | undefined {
  const f = (x: Expr) => fold(x, known)
  if (e.k === 'num') return e.v === 'true' ? 1 : e.v === 'false' ? 0 : Number(e.v)
  if (e.k === 'id') return known(e.n)
  if (e.k === 'cast' || (e.k === 'make' && e.a.length === 1)) {
    const v = f(e.k === 'cast' ? e.a : e.a[0])
    return v === undefined ? v : e.t.n === 'int' || e.t.n === 'uint' ? Math.trunc(v) : v
  }
  if (e.k === 'un') {
    const v = f(e.a)
    return v === undefined ? v : e.o === '-' ? -v : e.o === '+' ? v : e.o === '!' ? Number(!v) : e.o === '~' ? ~v : undefined
  }
  if (e.k === 'if') {
    const v = f(e.a)
    return v === undefined ? v : f(v ? e.b : e.c)
  }
  if (e.k !== 'bin') return
  const a = f(e.a), b = f(e.b)
  if (a === undefined || b === undefined) return
  switch (e.o) {
    case '+': return a + b
    case '-': return a - b
    case '*': return a * b
    case '/': return Number.isInteger(a) && Number.isInteger(b) && b ? Math.trunc(a / b) : a / b
    case '%': return a % b
    case '<<': return a << b
    case '>>': return a >> b
    case '&': return a & b
    case '|': return a | b
    case '^': return a ^ b
    case '&&': return Number(!!a && !!b)
    case '||': return Number(!!a || !!b)
    case '==': return Number(a === b)
    case '!=': return Number(a !== b)
    case '<': return Number(a < b)
    case '>': return Number(a > b)
    case '<=': return Number(a <= b)
    case '>=': return Number(a >= b)
  }
}

// ---------------------------------------------------------------- types, and writing it down again
/** A piece of finished code: what it says, its type, whether it never changes, and its value if that is known. */
export interface Val { c: string; t: Type; con?: boolean; k?: number; /** The plug-in may change it for itself. */ free?: boolean; /** Another name for something. */ held?: boolean; /** What it was at first. */ first?: number }
export const val = (c: string, n: string, k?: number): Val => ({ c, t: { n }, ...(k !== undefined && { k, con: true }) })
const many = (n: string) => (/^[biu]?vec\d$/.test(n) ? Number(n.slice(-1)) : 1), scalar = (n: string) => /^(float|int|uint|bool)$/.test(n)
const base = (n: string) => (/^vec/.test(n) ? 'float' : n.startsWith('ivec') ? 'int' : n.startsWith('uvec') ? 'uint' : n.startsWith('bvec') ? 'bool' : n)
const wide = (b: string, n: number) => (n === 1 ? b : (b === 'float' ? '' : b[0]) + 'vec' + n), simple = (n: string) => scalar(base(n))
const same = (a: Type, b: Type) => a.n === b.n && (a.d ?? []).join() === (b.d ?? []).join() && a.ch === b.ch
const show = (t: Type) => t.n + (t.d ? `[${t.d.reduce((a, b) => a * b, 1)}]` : '')
const matrix = (n: string) => { const m = /^mat(\d)(?:x(\d))?$/.exec(n); return m ? [Number(m[1]), Number(m[2] ?? m[1])] : undefined }
const fraction = (v: number) => (Number.isFinite(v) ? (/[.e]/.test(String(v)) ? String(v) : v + '.') : 'mc_inf')

/** Functions that work on every number of a vector by itself. */
const EACH = 'radians degrees sin cos tan asin acos atan sinh cosh tanh asinh acosh atanh pow exp log exp2 log2 sqrt inversesqrt abs sign floor trunc round roundEven ceil fract mod min max clamp mix step smoothstep dFdx dFdy fwidth normalize reflect refract faceforward'.split(' ')
const WHOLE = new Set('abs sign min max clamp'.split(' '))
const ONE = new Set('length distance dot determinant'.split(' '))
/** What only the C languages have. Written for one number, and made for vectors out of that. */
const EXTRA: Record<string, [args: number, code: string]> = {
  pow_: [2, 'float mc_pow_(float a, float b){ return a > 0. ? pow(a,b) : a == 0. ? (b == 0. ? 1. : b > 0. ? 0. : mc_inf) : b == floor(b) ? pow(-a,b)*(mod(b,2.) == 0. ? 1. : -1.) : 0.; }'],
  fmod: [2, 'float mc_fmod(float a, float b){ return a-b*trunc(a/b); }'], log10: [1, 'float mc_log10(float a){ return log2(a)*.30102999566; }'], exp10: [1, 'float mc_exp10(float a){ return exp2(a*3.32192809489); }'],
  copysign: [2, 'float mc_copysign(float a, float b){ return floatBitsToUint(b) >> 31u == 1u ? -abs(a) : abs(a); }'], saturate: [1, 'float mc_saturate(float a){ return clamp(a,0.,1.); }'], hypot: [2, 'float mc_hypot(float a, float b){ return length(vec2(a,b)); }'],
  atan2: [2, 'float mc_atan2(float a, float b){ return a == 0. && b == 0. ? 0. : atan(a,b); }'], cospi: [1, 'float mc_cospi(float a){ return cos(a*3.14159265359); }'], sinpi: [1, 'float mc_sinpi(float a){ return sin(a*3.14159265359); }'],
  fdim: [2, 'float mc_fdim(float a, float b){ return max(a-b,0.); }'], fma: [3, 'float mc_fma(float a, float b, float c){ return a*b+c; }'], fdivide: [2, 'float mc_fdivide(float a, float b){ return a/b; }'], frecip: [1, 'float mc_frecip(float a){ return 1./a; }'],
  roundup: [1, 'float mc_roundup(float a){ return sign(a)*floor(abs(a)+.5); }'], cbrt: [1, 'float mc_cbrt(float a){ return sign(a)*pow(abs(a),1./3.); }'], log1p: [1, 'float mc_log1p(float a){ return log(1.+a); }'], expm1: [1, 'float mc_expm1(float a){ return exp(a)-1.; }'],
  clamp_: [3, 'float mc_clamp_(float a, float b, float c){ return min(max(a,b),c); }'], logsafe: [1, 'float mc_logsafe(float a){ return a > 0. ? log(a) : -88.; }'],
}
const C: Record<string, string> = {
  fabs: 'abs', abs: 'abs', pow: 'pow_', log: 'log', log2: 'log2', log10: 'log10', exp: 'exp', exp2: 'exp2', exp10: 'exp10', copysign: 'copysign', fmax: 'max', fmin: 'min', max: 'max', min: 'min', clamp: 'clamp_', saturate: 'saturate', sqrt: 'sqrt', ceil: 'ceil', floor: 'floor', trunc: 'trunc', round: 'roundup', rint: 'roundEven', fmod: 'fmod', hypot: 'hypot',
  cos: 'cos', sin: 'sin', cospi: 'cospi', sinpi: 'sinpi', tan: 'tan', acos: 'acos', asin: 'asin', atan: 'atan', atan2: 'atan2', acosh: 'acosh', asinh: 'asinh', atanh: 'atanh', cosh: 'cosh', sinh: 'sinh', tanh: 'tanh', fdim: 'fdim', fma: 'fma', mad: 'fma', rsqrt: 'inversesqrt', fdivide: 'fdivide', frecip: 'frecip', mix: 'mix', lerp: 'mix', fract: 'fract', frac: 'fract', cbrt: 'cbrt', log1p: 'log1p', expm1: 'expm1',
  smoothstep: 'smoothstep', step: 'step', sign: 'sign', normalize: 'normalize', length: 'length', distance: 'distance', dot: 'dot', cross: 'cross', reflect: 'reflect', radians: 'radians', degrees: 'degrees',
}
export interface World {
  lang: 'glsl' | 'dctl'
  /** Marks the names of this file. */
  mark: string
  names: Map<string, Val>
  /** Functions of the program that the plug-in was made for. */
  call?: (n: string, a: Val[], u: Unit) => Val | undefined
}
/** What several files write into together. */
export class Sheet {
  top: string[] = []
  init: string[] = []
  extra = new Set<string>()
  text() { return this.top.join('\n') }
}
type Scope = Map<string, Val>
const clean = (n: string) => n.replace(/__+/g, (m) => '_' + m.length + '_')
export class Unit {
  private made = new Map<string, { name: string; t: Type } | null>()
  private known = new Map<string, Val>()
  private built = new Set<string>()
  private scopes: Scope[] = []
  private gives: Type = { n: 'void' }
  constructor(private p: Parser, private w: World, private out: Sheet) {}

  private tag(n: string) { return clean(this.w.mark + n) }
  // ---- types
  private count(e: Expr | undefined): number {
    const v = e && fold(e, (n) => this.steady(n) ?? this.scopes.reduce<number | undefined>((had, s) => (s.has(n) ? s.get(n)!.first : had), undefined))
    if (v === undefined || !(v >= 1 && v <= 65536)) return fail('The size of a list is not known.')
    return Math.trunc(v)
  }
  private steady(n: string): number | undefined {
    if (this.p.enums.has(n)) return this.p.enums.get(n)
    for (let i = this.scopes.length; i--; ) if (this.scopes[i].has(n)) return this.scopes[i].get(n)!.k
    return this.p.globals.has(n) ? this.global(n).k : this.w.names.get(n)?.k
  }
  private type(t: TypeRef, dims: (Expr | undefined)[] = [], e?: Expr): Type {
    const d = [...dims, ...(t.dims ?? [])]
    if (this.p.structs.has(t.n)) this.struct(t.n)
    else if (!BASIC.has(t.n)) fail(`“${t.n}” is not known.`)
    if (!d.length) return { n: t.n }
    // A list that is written out says by itself how long it is.
    const long = (x: Expr | undefined): number => (x?.k === 'list' || x?.k === 'make' ? x.a.length : fail('The size of a list is not known.'))
    return { n: t.n, d: d.map((x, i) => (x ? this.count(x) : i ? fail('The size of a list is not known.') : long(e))) }
  }
  private struct(n: string) {
    if (this.built.has(n)) return
    this.built.add(n)
    const parts = this.p.structs.get(n)!.map((f) => { const t = this.type(f.t, f.dims); return `${this.write(t)} ${clean('m_' + f.n)}${t.d ? show(t).slice(t.n.length) : ''};` })
    this.out.top.push(`struct ${this.write({ n })} { ${parts.join(' ')} };`)
  }
  private write(t: Type) { return this.p.structs.has(t.n) ? clean(this.w.mark + 's_' + t.n) : t.n }
  private full(t: Type) { return this.write(t) + (t.d ? show(t).slice(t.n.length) : '') }

  // ---- turning one type into another
  to(v: Val, t: Type): Val {
    if (same(v.t, t)) return v
    const a = v.t.n, b = t.n
    if (v.t.d || t.d || !simple(a) || !simple(b) || (many(a) > 1 && many(a) !== many(b))) return fail(`${show(v.t)} cannot become ${show(t)}.`)
    if (many(b) === 1 && v.k !== undefined) {
      const k = b === 'bool' ? Number(!!v.k) : b === 'float' ? v.k : Math.trunc(v.k)
      if (b === 'float' && /^-?[\d.]+$/.test(v.c)) return { c: k < 0 ? `(${fraction(k)})` : fraction(k), t, con: true, k }
      return { c: `${b}(${v.c})`, t, con: v.con, k }
    }
    return { c: `${b}(${many(a) === 1 && many(b) > 1 && base(a) !== base(b) ? `${base(b)}(${v.c})` : v.c})`, t, con: v.con }
  }
  private truth(v: Val): string { return this.to(v, { n: 'bool' }).c }
  private mixed(a: Type, b: Type): Type {
    if (a.d || b.d || !simple(a.n) || !simple(b.n)) return same(a, b) ? a : fail(`${show(a)} and ${show(b)} do not fit together.`)
    const kinds = [base(a.n), base(b.n)], n = Math.max(many(a.n), many(b.n))
    return { n: wide(kinds.includes('float') ? 'float' : kinds.includes('uint') ? 'uint' : 'int', n) }
  }

  // ---- finding names
  private find(n: string): Val {
    for (let i = this.scopes.length; i--; ) if (this.scopes[i].has(n)) return this.scopes[i].get(n)!
    if (this.p.enums.has(n)) return val(String(this.p.enums.get(n)), 'int', this.p.enums.get(n))
    if (this.p.globals.has(n)) return this.global(n)
    const said = this.w.names.get(n) ?? fail(`“${n}” is not known.`)
    if (!said.free) return said
    const had = this.known.get(n)
    if (had) return had
    const v = { c: this.tag(n), t: said.t }
    this.out.top.push(`${said.t.n} ${v.c};`)
    this.out.init.push(`${v.c} = ${said.c};`)
    this.known.set(n, v)
    return v
  }
  private global(n: string): Val {
    const had = this.known.get(n), g = this.p.globals.get(n)!
    if (had) return had
    const said = this.w.names.get(n)
    // What the program gives is only announced in the file.
    if (said && g.way) return said
    const kept = this.scopes
    this.scopes = []
    const t = this.type(g.t, g.dims, g.e), name = this.tag(n), v: Val = { c: name, t }
    if (g.e) {
      const e = this.start(g.e, t)
      if (g.fixed && e.con) {
        this.out.top.push(`const ${this.write(t)} ${name}${t.d ? show(t).slice(t.n.length) : ''} = ${e.c};`)
        v.con = true
        if (!t.d) v.k = e.k
      } else {
        this.out.top.push(`${this.write(t)} ${name}${t.d ? show(t).slice(t.n.length) : ''};`)
        this.out.init.push(`${name} = ${e.c};`)
      }
    } else this.out.top.push(`${this.write(t)} ${name}${t.d ? show(t).slice(t.n.length) : ''};`)
    this.scopes = kept
    this.known.set(n, v)
    return v
  }
  /** The first value of something, also written as { 1, 2, 3 }. */
  private start(e: Expr, t: Type): Val {
    if (e.k !== 'list') return this.to(this.see(e), t)
    const zero = (x: Type): Val => (x.d ? this.start({ k: 'list', a: [] }, x) : this.p.structs.has(x.n) ? this.start({ k: 'list', a: [] }, x) : matrix(x.n) ? { c: `${x.n}(0.)`, t: x, con: true } : this.to(val('0', 'int', 0), x))
    let parts: Val[]
    if (t.d) {
      const size = t.d.reduce((a, b) => a * b, 1), inner: Type = { n: t.n }
      // Lists in lists are one long list.
      const flat = (x: Expr, d: number[]): Expr[] => {
        if (!d.length || x.k !== 'list') return [x]
        const each = d.slice(1).reduce((a, b) => a * b, 1), nested = d.length > 1 && x.a.some((y) => y.k === 'list')
        const all = nested ? x.a.flatMap((y) => flat(y, d.slice(1))) : x.a
        while (all.length < each * d[0]) all.push({ k: 'list', a: [] })
        return all
      }
      parts = flat(e, t.d).slice(0, size).map((x) => (x.k === 'list' && !x.a.length ? zero(inner) : this.start(x, inner)))
      return { c: `${this.write(inner)}[${size}](${parts.map((p) => p.c).join(',')})`, t, con: parts.every((p) => p.con) }
    }
    if (this.p.structs.has(t.n)) {
      parts = this.p.structs.get(t.n)!.map((f, i) => { const ft = this.type(f.t, f.dims); return e.a[i] ? this.start(e.a[i], ft) : zero(ft) })
      return { c: `${this.write(t)}(${parts.map((p) => p.c).join(',')})`, t, con: parts.every((p) => p.con) }
    }
    const n = many(t.n)
    if (n === 1) return e.a.length ? this.start(e.a[0], t) : zero(t)
    parts = Array.from({ length: n }, (_, i) => this.start(e.a[i] ?? { k: 'num', v: '0', t: 'int' }, { n: base(t.n) }))
    return { c: `${t.n}(${parts.map((p) => p.c).join(',')})`, t, con: parts.every((p) => p.con) }
  }

  // ---- expressions
  see(e: Expr): Val {
    switch (e.k) {
      case 'num': return e.t === 'float' ? { c: fraction(Number(e.v)), t: { n: 'float' }, con: true, k: Number(e.v) } : e.t === 'bool' ? val(e.v, 'bool', Number(e.v === 'true')) : val(e.t === 'uint' ? e.v + 'u' : Number(e.v) > 2147483647 ? e.v + 'u' : e.v, e.t === 'uint' || Number(e.v) > 2147483647 ? 'uint' : 'int', Number(e.v))
      case 'id': return this.find(e.n)
      case 'both': {
        const a = this.see(e.a), b = this.see(e.b)
        return { c: `(${a.c},${b.c})`, t: b.t }
      }
      case 'list': return e.text ? this.start(e, { n: 'int', d: [e.a.length] }) : fail('A list stands where it cannot be read.')
      case 'cast': return this.cast(e)
      case 'size': return ((v) => val(String(v), 'int', v))(this.see(e.a).t.d?.[0] ?? many(this.see(e.a).t.n))
      case 'dot': return this.member(this.see(e.a), e.n)
      case 'at': return this.at(this.see(e.a), this.see(e.i))
      case 'if': {
        const c = this.see(e.a), a = this.see(e.b), b = this.see(e.c), t = same(a.t, b.t) ? a.t : this.mixed(a.t, b.t)
        return { c: `(${this.truth(c)} ? ${this.to(a, t).c} : ${this.to(b, t).c})`, t, con: a.con && b.con && c.con }
      }
      case 'set': return this.assign(e)
      case 'post': {
        const a = this.see(e.a)
        return { c: `${a.c}${e.o}`, t: a.t }
      }
      case 'un': return this.unary(e)
      case 'bin': {
        const v = this.pair(e.o, this.see(e.a), this.see(e.b)), k = v.con ? fold(e, (n) => this.steady(n)) : undefined
        return k !== undefined && scalar(v.t.n) ? { ...v, k } : v
      }
      case 'make': return this.make(e)
      case 'call': return this.call(e)
    }
  }
  private cast(e: Expr & { k: 'cast' }): Val {
    const t = this.type(e.t)
    if (e.a.k === 'list') return this.start(e.a, t)
    const v = this.see(e.a)
    if (e.t.ptr) return { ...v, t: { ...v.t } }
    if (t.n === 'void') return v
    return many(v.t.n) > many(t.n) && many(t.n) === 1 ? fail(`${show(v.t)} cannot become ${show(t)}.`) : this.to(v, t)
  }
  private unary(e: Expr & { k: 'un' }): Val {
    if (e.o === '&') return this.see(e.a)
    if (e.o === '*') {
      // *((int*)&x) looks at the same bits in another way.
      if (e.a.k === 'cast' && e.a.t.ptr) {
        const v = this.see(e.a.a), to = this.type({ n: e.a.t.n }).n
        const how: Record<string, string> = { 'float>int': 'floatBitsToInt', 'float>uint': 'floatBitsToUint', 'int>float': 'intBitsToFloat', 'uint>float': 'uintBitsToFloat', 'int>uint': 'uint', 'uint>int': 'int' }
        return v.t.n === to ? v : { c: `${how[v.t.n + '>' + to] ?? fail('It looks at the memory in a way no shader can.')}(${v.c})`, t: { n: to } }
      }
      const v = this.see(e.a)
      return v.t.d ? this.at(v, val('0', 'int', 0)) : v
    }
    const v = this.see(e.a)
    if (e.o === '++' || e.o === '--') return { c: `${e.o}${v.c}`, t: v.t }
    if (e.o === '!') return many(v.t.n) > 1 ? { c: `not(${v.c})`, t: v.t } : { c: `(!${this.truth(v)})`, t: { n: 'bool' }, con: v.con, ...(v.k !== undefined && { k: Number(!v.k) }) }
    const n = base(v.t.n) === 'bool' ? this.to(v, { n: wide('int', many(v.t.n)) }) : v
    return { c: `(${e.o}${n.c})`, t: n.t, con: n.con, ...(n.k !== undefined && { k: e.o === '-' ? -n.k : e.o === '~' ? ~n.k : n.k }) }
  }
  private member(a: Val, n: string): Val {
    const parts = !a.t.d && this.p.structs.get(a.t.n), f = parts && parts.find((p) => p.n === n)
    if (f) return { c: `${a.c}.${clean('m_' + n)}`, t: this.type(f.t, f.dims) }
    if (a.t.d || !simple(a.t.n) || !/^([xyzw]{1,4}|[rgba]{1,4}|[stpq]{1,4})$/.test(n)) fail(`“${n}” is not a part of ${show(a.t)}.`)
    if (many(a.t.n) === 1) return n.length === 1 ? a : { c: `${wide(a.t.n, n.length)}(${a.c})`, t: { n: wide(a.t.n, n.length) } }
    return { c: `${a.c}.${n}`, t: { n: wide(base(a.t.n), n.length) } }
  }
  private at(a: Val, i: Val): Val {
    const at = this.to(i, { n: base(i.t.n) === 'uint' ? 'uint' : 'int' })
    // Lists in lists are one long list, so the first index makes larger steps.
    const deep = (a as Val & { off?: string; rest?: number[] }), rest = deep.rest ?? a.t.d
    if (rest) {
      const each = rest.slice(1).reduce((x, y) => x * y, 1), off = (deep.off ? deep.off + '+' : '') + (each > 1 ? `${this.to(at, { n: 'int' }).c}*${each}` : at.c)
      if (rest.length > 1) return { c: a.c, t: { n: a.t.n, d: rest.slice(1) }, off, rest: rest.slice(1) } as Val
      return { c: `${a.c}[${off}]`, t: { n: a.t.n } }
    }
    const m = matrix(a.t.n)
    if (m) return { c: `${a.c}[${at.c}]`, t: { n: 'vec' + m[1] } }
    return many(a.t.n) > 1 ? { c: `${a.c}[${at.c}]`, t: { n: base(a.t.n) } } : fail(`${show(a.t)} is no list.`)
  }
  private pair(o: string, a: Val, b: Val): Val {
    const con = a.con && b.con
    if (a.t.n === '__TEXTURE__' || b.t.n === '__TEXTURE__') fail('A picture stands where a number is needed.')
    if (o === '&&' || o === '||') return { c: `(${this.truth(a)} ${o} ${this.truth(b)})`, t: { n: 'bool' }, con }
    const ma = matrix(a.t.n), mb = matrix(b.t.n)
    if ((ma || mb) && !a.t.d && !b.t.d) {
      const side = (v: Val) => (matrix(v.t.n) ? v : this.to(v, { n: wide('float', many(v.t.n)) })), x = side(a), y = side(b), c = `(${x.c}${o}${y.c})`
      if (o === '==' || o === '!=') return { c, t: { n: 'bool' }, con }
      if (ma && mb) return { c, t: o === '*' ? { n: mb[0] === ma[1] ? 'mat' + ma[1] : `mat${mb[0]}x${ma[1]}` } : a.t, con }
      if (many(x.t.n) > 1 || many(y.t.n) > 1) return { c, t: { n: 'vec' + (ma ? ma[1] : mb![0]) }, con }
      return { c, t: ma ? a.t : b.t, con }
    }
    if (o === '==' || o === '!=') {
      if (same(a.t, b.t)) return { c: `(${a.c} ${o} ${b.c})`, t: { n: 'bool' }, con }
      const t = this.mixed(a.t, b.t)
      return { c: `(${this.to(a, t).c} ${o} ${this.to(b, t).c})`, t: { n: 'bool' }, con }
    }
    const t = this.mixed(a.t, b.t), each = (v: Val) => this.to(v, { n: many(v.t.n) === 1 && !/^[<>]=?$/.test(o) ? base(t.n) : t.n })
    if (/^[<>]=?$/.test(o)) return many(t.n) > 1 ? { c: `${{ '<': 'lessThan', '>': 'greaterThan', '<=': 'lessThanEqual', '>=': 'greaterThanEqual' }[o]}(${each(a).c},${each(b).c})`, t: { n: wide('bool', many(t.n)) }, con } : { c: `(${each(a).c} ${o} ${each(b).c})`, t: { n: 'bool' }, con }
    if (o === '<<' || o === '>>') {
      const left = base(a.t.n) === 'bool' ? this.to(a, { n: 'int' }) : a
      return { c: `(${left.c} ${o} ${b.c})`, t: left.t, con }
    }
    if (/^[%&|^]$/.test(o)) {
      if (base(t.n) === 'float') return o === '%' ? this.extra('fmod', [a, b]) : fail(`“${o}” needs whole numbers.`)
      if (base(a.t.n) === 'bool' && base(b.t.n) === 'bool' && o !== '%') return { c: `((${this.to(a, { n: 'int' }).c} ${o} ${this.to(b, { n: 'int' }).c}) != 0)`, t: { n: 'bool' }, con }
    }
    return { c: `(${each(a).c} ${o} ${each(b).c})`, t, con }
  }
  private assign(e: Expr & { k: 'set' }): Val {
    const a = this.see(e.a)
    if (a.held && e.a.k === 'id') fail('It keeps an address in memory, which no shader can.')
    if (e.o === '=') return { c: `(${a.c} = ${this.start(e.b, a.t).c})`, t: a.t }
    const o = e.o.slice(0, -1), b = this.see(e.b), native = matrix(a.t.n) || matrix(b.t.n) || (base(a.t.n) === base(b.t.n) && base(a.t.n) !== 'bool' && many(b.t.n) <= many(a.t.n) && !(o === '%' && base(a.t.n) === 'float')) || o === '<<' || o === '>>'
    if (native) return { c: `(${a.c} ${e.o} ${matrix(a.t.n) && scalar(b.t.n) ? this.to(b, { n: 'float' }).c : b.c})`, t: a.t }
    if (base(a.t.n) === 'float' && o !== '%') return { c: `(${a.c} ${e.o} ${this.to(b, { n: wide('float', many(b.t.n)) }).c})`, t: a.t }
    return { c: `(${a.c} = ${this.to(this.pair(o, a, b), a.t).c})`, t: a.t }
  }
  private make(e: Expr & { k: 'make' }): Val {
    if (e.t.dims) {
      const t = this.type(e.t, [], { k: 'make', t: e.t, a: e.a }), a = e.a.map((x) => this.start(x, { n: t.n }))
      return { c: `${this.full(t)}(${a.map((x) => x.c).join(',')})`, t, con: a.every((x) => x.con) }
    }
    const t = this.type(e.t)
    if (this.p.structs.has(t.n)) return this.start({ k: 'list', a: e.a }, t)
    const a = e.a.map((x) => this.see(x)), all = a.every((x) => x.con)
    if (a.length === 1 && simple(a[0].t.n) && simple(t.n) && many(a[0].t.n) <= many(t.n)) return this.to(a[0], t)
    if (!a.length) return this.start({ k: 'list', a: [] }, t)
    return { c: `${t.n}(${a.map((x) => x.c).join(',')})`, t, con: all }
  }

  // ---- functions
  /** A function for each number of a vector. */
  extra(n: string, a: Val[]): Val {
    const [args, code] = EXTRA[n], wideest = Math.max(...a.map((x) => many(x.t.n))), t = { n: wide('float', wideest) }
    if (a.length !== args) fail(`“${n}” gets a wrong number of values.`)
    const add = (key: string, text: string) => { if (!this.out.extra.has(key)) this.out.extra.add(key), this.out.top.push(text) }
    add(n, code)
    if (wideest > 1) {
      const names = 'abc'.slice(0, args).split('')
      add(n + wideest, `${t.n} mc_${n}(${names.map((x) => `${t.n} ${x}`).join(', ')}){ return ${t.n}(${'xyzw'.slice(0, wideest).split('').map((q) => `mc_${n}(${names.map((x) => x + '.' + q).join(',')})`).join(',')}); }`)
    }
    return { c: `mc_${n}(${a.map((x) => this.to(x, t).c).join(',')})`, t }
  }
  /** A function that every graphics card has. */
  private known3(n: string, a: Val[]): Val | undefined {
    const con = a.every((x) => x.con)
    if (a.some((x) => x.t.d || (!simple(x.t.n) && !matrix(x.t.n)))) return
    if (n === 'mod' && a.every((x) => base(x.t.n) !== 'float')) a = a.map((x) => this.to(x, { n: wide('float', many(x.t.n)) }))
    if (EACH.includes(n) || ONE.has(n) || n === 'cross') {
      if (a.some((x) => matrix(x.t.n))) return n === 'determinant' ? { c: `determinant(${a[0].c})`, t: { n: 'float' } } : undefined
      const whole = WHOLE.has(n) && a.every((x) => base(x.t.n) !== 'float'), kind = whole ? (a.every((x) => base(x.t.n) === 'uint') && n !== 'abs' && n !== 'sign' ? 'uint' : 'int') : 'float', t = { n: wide(kind, n === 'refract' ? many(a[0].t.n) : Math.max(...a.map((x) => many(x.t.n)))) }
      const choose = n === 'mix' && base(a[2]?.t.n ?? '') === 'bool', c = a.map((x, i) => (choose && i === 2 ? (many(x.t.n) === 1 && many(t.n) > 1 ? `b${t.n}(${x.c})` : x.c) : this.to(x, n === 'refract' && i === 2 ? { n: 'float' } : t).c))
      return { c: `${n}(${c.join(',')})`, t: ONE.has(n) ? { n: 'float' } : t, con: con && !n.startsWith('dF') && n !== 'fwidth' }
    }
    if (/^(lessThan|greaterThan)(Equal)?$|^(notE|e)qual$/.test(n)) {
      const t = this.mixed(a[0].t, a[1].t)
      return { c: `${n}(${a.map((x) => this.to(x, t).c).join(',')})`, t: { n: wide('bool', many(t.n)) } }
    }
    if (n === 'any' || n === 'all') return { c: `${n}(${a[0].c})`, t: { n: 'bool' } }
    if (n === 'not') return { c: `not(${a[0].c})`, t: a[0].t }
    if (n === 'isnan' || n === 'isinf') {
      const f = this.to(a[0], { n: wide('float', many(a[0].t.n)) })
      return { c: `${n}(${f.c})`, t: { n: wide('bool', many(f.t.n)) } }
    }
    const bits: Record<string, string> = { floatBitsToInt: 'int', floatBitsToUint: 'uint', intBitsToFloat: 'float', uintBitsToFloat: 'float' }
    if (Object.hasOwn(bits, n)) return { c: `${n}(${a[0].c})`, t: { n: wide(bits[n], many(a[0].t.n)) } }
    const m = a[0] && matrix(a[0].t.n)
    if (n === 'inverse' && m) return { c: `inverse(${a[0].c})`, t: a[0].t }
    if (n === 'transpose' && m) return { c: `transpose(${a[0].c})`, t: { n: m[0] === m[1] ? 'mat' + m[0] : `mat${m[1]}x${m[0]}` } }
    if (n === 'matrixCompMult') return { c: `matrixCompMult(${a[0].c},${a[1].c})`, t: a[0].t }
    if (n === 'outerProduct') return { c: `outerProduct(${a[0].c},${a[1].c})`, t: { n: many(a[0].t.n) === many(a[1].t.n) ? 'mat' + many(a[0].t.n) : `mat${many(a[1].t.n)}x${many(a[0].t.n)}` } }
    if (n === 'modf') return { c: `modf(${a[0].c},${a[1].c})`, t: a[0].t }
  }
  private call(e: Expr & { k: 'call' }): Val {
    const a = e.a.map((x) => this.see(x)), own = this.p.funcs.filter((f) => f.n === e.n && f.p.length === a.length)
    // The one that fits best: every value that must change its type counts against a function.
    const cost = (f: Func) => f.p.reduce((sum, p, i) => {
      const n = p.t.n, from = a[i].t.n, list = !!(p.dims.length || p.t.dims)
      if (n === from) return sum + (p.t.ptr || list === !!a[i].t.d ? 0 : 20)
      return sum + (simple(n) && simple(from) && !a[i].t.d && (many(from) === many(n) || (many(from) === 1 && this.w.lang === 'dctl')) ? 1 + Number(many(from) !== many(n)) * 4 : 1000)
    }, 0)
    const best = own.sort((x, y) => cost(x) - cost(y))[0]
    const theirs = best && cost(best) < 1000 ? undefined : this.w.call?.(e.n, a, this) ?? this.builtin(e.n, a)
    if (theirs) return theirs
    if (!best || cost(best) >= 1000) return fail(own.length ? `“${e.n}” gets values that do not fit.` : `The function “${e.n}” is not known.`)
    return this.use(best, a)
  }
  private builtin(n: string, a: Val[]): Val | undefined {
    if (this.w.lang === 'glsl') return this.known3(n, a)
    const make = /^(?:make|to)_(float|int|uint)([234])$/.exec(n)
    if (make) {
      const t = { n: wide(make[1], Number(make[2])) }
      return a.length === 1 ? this.to(a[0], t) : { c: `${t.n}(${a.map((x) => x.c).join(',')})`, t, con: a.every((x) => x.con) }
    }
    if (/^_?(is_?nan|is_?inf|isfinite|signbit)f?$/.test(n)) {
      const x = this.to(a[0], { n: 'float' }).c
      return { c: n.includes('signbit') ? `(floatBitsToUint(${x}) >> 31u == 1u)` : n.includes('finite') ? `(!isnan(${x}) && !isinf(${x}))` : `is${n.includes('nan') ? 'nan' : 'inf'}(${x})`, t: { n: 'bool' } }
    }
    if (/^_?ldexpf?$/.test(n)) return { c: `(${this.to(a[0], { n: 'float' }).c}*exp2(${this.to(a[1], { n: 'float' }).c}))`, t: { n: 'float' } }
    if (/^as_(float|int|uint)$/.test(n)) return this.known3({ float: base(a[0].t.n) === 'uint' ? 'uintBitsToFloat' : 'intBitsToFloat', int: 'floatBitsToInt', uint: 'floatBitsToUint' }[n.slice(3) as 'float'], a)
    const plain = n.replace(/^_/, ''), key = [plain, plain.replace(/f$/, ''), plain.replace(/f?[234]$/, '')].find((k) => Object.hasOwn(C, k)), to = key && C[key]
    if (!to) return
    if (Object.hasOwn(EXTRA, to)) {
      if (to === 'clamp_' && a.every((x) => /^(int|uint)$/.test(x.t.n))) return this.known3('clamp', a)
      const v = this.extra(to, a.map((x) => this.to(x, { n: wide('float', many(x.t.n)) })))
      return v
    }
    return this.known3(to, a)
  }
  /** Writes a function of the plug-in for these values, and gives the call. */
  use(f: Func, a: Val[]): Val {
    // Pictures and lists have no type of their own in the function, they come with the call.
    const types = f.p.map((p, i): Type => {
      const list = [...p.dims, ...(p.t.dims ?? [])]
      if (p.t.n === '__TEXTURE__') return a[i].t.n === '__TEXTURE__' ? a[i].t : fail('A picture is missing.')
      if (p.t.ptr || (list.length && (!list[0] || (this.w.lang === 'dctl' && a[i].t.d && a[i].t.n === p.t.n)))) {
        if (a[i].t.d && (a[i] as { rest?: number[] }).rest) fail('It hands over a part of a list, which no shader can.')
        this.type({ n: p.t.n })
        return p.t.ptr && !a[i].t.d ? { n: p.t.n } : a[i].t
      }
      return this.type(p.t, p.dims)
    })
    const key = f.i + '|' + types.map((t) => show(t) + (t.ch ?? '')).join() + a.map((v) => Number(!!v.con)).join(''), had = this.made.get(key),
      // In C a list is always the list itself and never a copy.
      way = (p: Param, i: number) => ((p.t.ptr || (types[i].d && this.w.lang === 'dctl')) && !p.t.fixed && !a[i].con ? 'inout' : p.way)
    if (had === null) fail('One of its functions calls itself, which no shader can.')
    let made = had
    if (!made) {
      this.made.set(key, null)
      const kept = this.scopes, gave = this.gives, scope: Scope = new Map(), name = `${this.tag(f.n)}_${this.made.size}`
      this.scopes = [scope]
      this.gives = this.type(f.t)
      const heads = f.p.flatMap((p, i) => {
        if (types[i].n === '__TEXTURE__') return scope.set(p.n, { c: types[i].ch!.slice(0, -1), t: types[i] }), []
        const own = this.tag(p.n === '_' ? 'none' + i : p.n)
        scope.set(p.n, { c: own, t: types[i] })
        return [`${way(p, i) === 'in' ? '' : way(p, i) + ' '}${this.write(types[i])} ${own}${types[i].d ? show(types[i]).slice(types[i].n.length) : ''}`]
      }), body = this.line(f.b), t = this.gives
      // In C a function may end without giving anything back.
      this.out.top.push(`${this.full(t)} ${name}(${heads.join(', ')})${t.n === 'void' ? body : body.replace(/\}$/, `return ${this.start({ k: 'list', a: [] }, t).c}; }`)}`)
      this.scopes = kept
      this.gives = gave
      this.made.set(key, (made = { name, t }))
    }
    const args = a.flatMap((v, i) => (types[i].n === '__TEXTURE__' ? [] : [way(f.p[i], i) === 'in' ? this.to(v, types[i]).c : same(v.t, types[i]) ? v.c.replace(/^\((.*)\)$/, (all, x: string) => (/^[\w.[\]]+$/.test(x) ? x : all)) : fail(`“${f.n}” gets values that do not fit.`)]))
    return { c: `${made.name}(${args.join(',')})`, t: made.t }
  }
  entry(n: string): Func | undefined { return this.p.funcs.find((f) => f.n === n) }

  // ---- lines
  private inside(b: Line): string {
    this.scopes.push(new Map())
    const c = b.k === 'all' ? this.line(b) : `{ ${this.line(b)} }`
    this.scopes.pop()
    return c
  }
  private line(l: Line): string {
    switch (l.k) {
      case 'all': {
        this.scopes.push(new Map())
        const c = l.b.map((x) => this.line(x)).join(' ')
        this.scopes.pop()
        return `{ ${c} }`
      }
      case 'do': {
        const c = this.see(l.e).c
        return (/^\(.*\)$/.test(c) && l.e.k === 'set' ? c.slice(1, -1) : c) + ';'
      }
      case 'var': return l.all.map((o) => {
        if ((o.ptr || l.t.ptr) && o.e) {
          // An address is only another name for the thing it belongs to, as long as it stays there.
          const x = o.e.k === 'cast' && o.e.t.ptr ? o.e.a : o.e, v = this.see(x), n = this.type({ n: l.t.n }).n
          if (v.t.n !== n || !/^[\w.]+$/.test(v.c)) fail('It keeps an address in memory, which no shader can.')
          this.scopes[this.scopes.length - 1].set(o.n, { ...v, k: undefined, con: false, held: true })
          return ''
        }
        const t = this.type(l.t, o.dims, o.e), e = o.e && this.start(o.e, t), v: Val = { c: this.tag(o.n), t }
        if (l.fixed && e?.k !== undefined) v.k = e.k
        if (e?.k !== undefined) v.first = e.k
        this.scopes[this.scopes.length - 1].set(o.n, v)
        return `${this.write(t)} ${v.c}${t.d ? show(t).slice(t.n.length) : ''}${e ? ' = ' + e.c : ''};`
      }).join(' ')
      case 'if': return `if (${this.truth(this.see(l.c))}) ${this.inside(l.a)}${l.b ? ' else ' + this.inside(l.b) : ''}`
      case 'for': {
        this.scopes.push(new Map())
        const i = l.i ? this.line(l.i) : ''
        // Several new names at once stand before the loop.
        const one = l.i?.k !== 'var' || l.i.all.length === 1, c = `for (${one ? i || ';' : ';'} ${l.c ? this.truth(this.see(l.c)) : ''}; ${l.s ? this.see(l.s).c : ''}) ${this.inside(l.b)}`
        this.scopes.pop()
        return one ? c : `{ ${i} ${c} }`
      }
      case 'while': return l.last ? `do ${this.inside(l.b)} while (${this.truth(this.see(l.c))});` : `while (${this.truth(this.see(l.c))}) ${this.inside(l.b)}`
      case 'back': return l.e && this.gives.n !== 'void' ? `return ${this.start(l.e, this.gives).c};` : this.gives.n !== 'void' ? `return ${this.start({ k: 'list', a: [] }, this.gives).c};` : 'return;'
      case 'word': return l.w + ';'
      case 'switch': {
        this.scopes.push(new Map())
        const v = this.see(l.e), c = l.b.map((x) => (x.k === 'case' ? (x.e ? `case ${this.count1(x.e)}:` : 'default:') : this.line(x))).join(' ')
        this.scopes.pop()
        return `switch (${this.to(v, { n: 'int' }).c}) { ${c}${/:$/.test(c) ? ' break;' : ''} }`
      }
      case 'case': return fail('A “case” stands alone.')
    }
  }
  private count1(e: Expr): number {
    const v = fold(e, (n) => this.steady(n))
    return v === undefined ? fail('A “case” has no fixed value.') : Math.trunc(v)
  }
}
