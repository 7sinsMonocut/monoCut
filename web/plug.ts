// Plug-ins that are shaders in plain text: ISF effects, GL Transitions, DCTL from Resolve and pictures from Shadertoy.
// Their code runs on the graphics card only and can do nothing but colors. Here it gets the names it expects,
// everything of ours is called mc_…, and what can be set becomes an ordinary setting with keyframes.
import { Parser, Reader, Sheet, Unit, val, type Files, type Val } from './clike'
import { formula } from './nle/formula'
import type { Setting } from './stylize'

export interface Plug {
  from: 'isf' | 'glt' | 'toy' | 'dctl'
  code: string
  /** The other half of some ISF effects (.vs). */
  vert?: string
  /** Files that the code names, such as DCTL_Functions.h. */
  more?: Record<string, string>
}
/** One run of the shader. Runs with a name fill a picture that the later ones read. */
export interface Run { frag: string; to?: string; reads: string[]; size?: (w: number, h: number) => [number, number] }
export interface Plugged {
  about: string
  set: Record<string, Setting>
  colors: Record<string, [label: string, def: string]>
  pick: Record<string, string[]>
  /** Files it needs, by name in small letters. */
  needs?: string[]
  /** Names under which Resolve keeps the settings of a DCTL, with ours. */
  stored?: Record<string, string>
  runs: Run[]
  two: boolean
  /** It draws by itself and shows nothing of the picture under it. */
  own: boolean
}
export const PLUGS = ['.fs', '.isf', '.glsl', '.frag', '.dctl']

const num = (v: number) => (Number.isInteger(v) ? v + '.' : String(Math.round(v * 1e6) / 1e6)), hex = (c: number[]) => '#' + [0, 1, 2].map((i) => Math.round(Math.max(0, Math.min(1, Number(c[i]) || 0)) * 255).toString(16).padStart(2, '0')).join('')
const nice = (raw: unknown, name: string) => (typeof raw === 'string' && raw.trim() ? raw.trim() : name.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase())).slice(0, 40)
const real = (v: unknown, def: number) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'boolean' ? Number(v) : def)

/** Settings in the order they come, with the lines that give the shader their values. */
class Settings {
  set: Record<string, Setting> = { strength: ['Strength', 100, 0, 100, 1, '%'] }
  colors: Plugged['colors'] = {}
  pick: Plugged['pick'] = {}
  /** What the names of the plug-in stand for. */
  names = new Map<string, Val>()
  private n = 0
  number(label: string, def: number, lo?: number, hi?: number, whole = false, fine?: number): string {
    if (this.n > 60) throw Error('It has too many settings.')
    const key = 'n' + this.n++
    lo ??= Math.min(0, def * 2)
    hi ??= Math.max(1, def * 2)
    if (lo > hi) [lo, hi] = [hi, lo]
    if (lo === hi) hi = lo + 1
    const step = whole ? 1 : fine ?? Number((10 ** Math.floor(Math.log10((hi - lo) / 100))).toPrecision(1))
    this.set[key] = [label, Math.max(lo, Math.min(hi, def)), lo, hi, step]
    return 'mc_' + key
  }
  choice(label: string, def: number, names: string[]): string {
    const at = this.number(label, def, 0, Math.max(1, names.length - 1), true)
    this.pick[at.slice(3)] = names.map((n) => String(n).slice(0, 40))
    return at
  }
  /** A point in percent from the upper left corner. The first one is called x and y, so it can follow something in the picture. */
  point(label: string, [x, y]: number[], lo = [0, 0], hi = [1, 1]): string {
    const first = !('x' in this.set), key = first ? '' : 'p' + this.n++, [kx, ky] = first ? ['x', 'y'] : [key + 'x', key + 'y']
    this.set[kx] = [label + ' X', x * 100, Math.min(lo[0], x) * 100, Math.max(hi[0], x) * 100, 0.5, '%']
    this.set[ky] = [label + ' Y', (1 - y) * 100, Math.min(1 - hi[1], 1 - y) * 100, Math.max(1 - lo[1], 1 - y) * 100, 0.5, '%']
    return `vec2(mc_${kx}*.01,1.-mc_${ky}*.01)`
  }
  color(label: string, def: number[]): string {
    const key = 'c' + this.n++
    this.colors[key] = [label, hex(def)]
    return 'mc_' + key
  }
  give(type: string, name: string, value: string, free = false) { this.names.set(name, { ...val(/[<>?]/.test(value) ? `(${value})` : value, type), ...(free && { free }) }) }
}
const HEAD = `#version 300 es
precision highp float; precision highp int; in vec2 uv; out vec4 mc_o; uniform sampler2D mc_tex, mc_tex2; uniform vec2 mc_size; uniform float mc_time, mc_unit, mc_u;
uniform float mc_zero;
#define mc_inf uintBitsToFloat(0x7f800000u)
vec4 mc_out, mc_frag; vec2 mc_at; void mc_none(){}
vec4 mc_norm(sampler2D s, vec2 p){ p = clamp(p,0.,1.); vec4 c = textureLod(s, vec2(p.x,1.-p.y), 0.); return c.a > 0. ? vec4(c.rgb/c.a,c.a) : vec4(0.); }
vec4 mc_pixel(sampler2D s, vec2 p){ return mc_norm(s, p/vec2(textureSize(s,0))); }
vec4 mc_hand(sampler2D s, vec2 p){ vec2 z = vec2(textureSize(s,0)); p = floor(p); return mc_norm(s, vec2((p.x+.5)/z.x, 1.-(p.y+.5)/z.y)); }
vec2 mc_big(sampler2D s){ return vec2(textureSize(s,0)); }
`
const start = 'mc_at = vec2(uv.x,1.-uv.y); mc_frag = vec4(mc_at*mc_size,.5,1.); mc_out = vec4(0.,0.,0.,1.);'
/** The whole shader. Every picture between two runs keeps what the code said, only the last one is laid over the original. */
const whole = (s: Settings, samplers: string[], sheet: Sheet, run: string, last: boolean, two = false) => `${HEAD}${Object.keys(s.set).map((k) => `uniform float mc_${k};`).join('')}${Object.keys(s.colors).map((k) => `uniform vec3 mc_${k};`).join('')}${samplers.map((n) => `uniform sampler2D mc_to_${n};`).join('')}
${sheet.text()}
void main(){ ${start} ${sheet.init.join(' ')} ${run}
vec4 c = vec4(clamp(mc_out.rgb,0.,1.),clamp(mc_out.a,0.,1.)); if(!(c.r+c.g+c.b+c.a >= 0.)) c = vec4(0.); c.rgb *= c.a; mc_o = ${last && !two ? 'mix(textureLod(mc_tex,uv,0.),c,mc_strength*.01)' : 'c'}; }`
const parse = (code: string, files: Files = new Map(), defines: Record<string, string> = {}) => new Parser(new Reader(files, { GL_ES: '1', __VERSION__: '300', GL_FRAGMENT_PRECISION_HIGH: '1', ...defines }).read(code)).program()
const none = { n: 'void' }
/** Functions for looking at a picture, under all the names they had. */
function look(n: string, a: Val[], u: Unit): Val | undefined {
  const pic = a[0]?.t.n === 'sampler2D' ? a[0].c : undefined, two = (i: number) => u.to(a[i], { n: 'vec2' }).c, seen = (c: string): Val => ({ c, t: { n: 'vec4' } })
  if (!pic) return
  if (/^(IMG_NORM_PIXEL|texture|texture2D|textureLod|texture2DLod|texture2DLodEXT|textureGrad)$/.test(n)) return a[1].t.n === 'vec2' ? seen(`mc_norm(${pic},${a[1].c})`) : undefined
  if (/^(IMG_PIXEL|texture2DRect)$/.test(n)) return seen(`mc_pixel(${pic},${two(1)})`)
  if (n === 'texelFetch') return seen(`mc_pixel(${pic},${two(1)}+.5)`)
  if (n === 'IMG_THIS_PIXEL' || n === 'IMG_THIS_NORM_PIXEL') return seen(`mc_norm(${pic},mc_at)`)
  if (n === 'IMG_SIZE') return { c: `mc_big(${pic})`, t: { n: 'vec2' } }
  if (n === 'textureSize') return { c: `textureSize(${pic},0)`, t: { n: 'ivec2' } }
}

interface Input { NAME: string; TYPE: string; LABEL?: string; DEFAULT?: unknown; MIN?: unknown; MAX?: unknown; VALUES?: unknown; LABELS?: unknown }
function isf(code: string, vert = ''): Plugged {
  const head = /^\s*\/\*([\s\S]*?)\*\//.exec(code)
  let info: { DESCRIPTION?: unknown; INPUTS?: Input[]; PASSES?: Record<string, unknown>[]; IMPORTED?: unknown; PERSISTENT_BUFFERS?: unknown }
  try {
    // Commas too many are common in files that people write by hand.
    info = JSON.parse(head![1].replace(/,(\s*[\]}])/g, '$1'))
  } catch {
    throw Error('Its description at the top cannot be read.')
  }
  const inputs = Array.isArray(info.INPUTS) ? info.INPUTS : [], passes = Array.isArray(info.PASSES) && info.PASSES.length ? info.PASSES : [{}], s = new Settings(), names: Record<string, string> = {}
  if (info.PERSISTENT_BUFFERS || passes.some((p) => p.PERSISTENT || p.persistent)) throw Error('It needs its own earlier pictures, which monoCut cannot give when you jump around in a video.')
  if (info.IMPORTED && Object.keys(info.IMPORTED).length) throw Error('It needs pictures that are not part of the file.')
  if (passes.length > 12) throw Error('It has too many passes.')
  const pictures = inputs.filter((i) => i.TYPE === 'image').map((i) => i.NAME), two = pictures.includes('startImage') && pictures.includes('endImage')
  for (const i of inputs) {
    if (!/^[A-Za-z_]\w{0,60}$/.test(i.NAME) || i.NAME.startsWith('mc_')) throw Error('A setting has a name that cannot be used.')
    const label = nice(i.LABEL, i.NAME), row = (v: unknown, def: number[]) => (Array.isArray(v) ? def.map((d, k) => real(v[k], d)) : def)
    switch (i.TYPE) {
      case 'image':
        if (two && (i.NAME === 'startImage' || i.NAME === 'endImage')) names[i.NAME] = i.NAME === 'startImage' ? 'mc_tex' : 'mc_tex2'
        else if (!two && (i.NAME === 'inputImage' || pictures.length === 1)) names[i.NAME] = 'mc_tex'
        else throw Error('It needs a second picture.')
        break
      case 'float':
        if (two && i.NAME === 'progress') names[i.NAME] = 'mc_u'
        else s.give('float', i.NAME, s.number(label, real(i.DEFAULT, 0), i.MIN === undefined ? undefined : real(i.MIN, 0), i.MAX === undefined ? undefined : real(i.MAX, 1)))
        break
      case 'bool': s.give('bool', i.NAME, `${s.choice(label, real(i.DEFAULT, 0), ['Off', 'On'])} > .5`); break
      case 'event': s.give('bool', i.NAME, 'false'); break
      case 'long': {
        const values = Array.isArray(i.VALUES) ? i.VALUES.map((v) => Math.round(real(v, 0))) : []
        if (values.length > 1) {
          const at = s.choice(label, Math.max(0, values.indexOf(real(i.DEFAULT, values[0]))), values.map((v, k) => (Array.isArray(i.LABELS) ? String(i.LABELS[k] ?? v) : String(v))))
          s.give('int', i.NAME, values.slice(0, -1).map((v, k) => `${at} < ${k}.5 ? ${v} : `).join('') + values[values.length - 1])
        } else s.give('int', i.NAME, `int(${s.number(label, real(i.DEFAULT, 0), real(i.MIN, 0), real(i.MAX, 10), true)}+.5)`)
        break
      }
      case 'point2D': {
        const hi = row(i.MAX, [1, 1]), lo = row(i.MIN, [0, 0]), def = row(i.DEFAULT, [0.5, 0.5])
        // Some count in pixels instead of shares of the picture.
        s.give('vec2', i.NAME, Math.max(...hi, ...def) <= 1.5 ? s.point(label, def, lo, hi) : `vec2(${s.number(label + ' X', def[0], lo[0], Math.max(hi[0], def[0]))},${s.number(label + ' Y', def[1], lo[1], Math.max(hi[1], def[1]))})`)
        break
      }
      case 'color': {
        const c = row(i.DEFAULT, [1, 1, 1, 1])
        s.give('vec4', i.NAME, `vec4(${s.color(label, c)},${num(c[3])})`)
        break
      }
      default: throw Error(/audio/i.test(i.TYPE) ? 'It draws from a sound. monoCut has sound pictures of its own for that.' : `It has a setting of the unknown kind “${String(i.TYPE).slice(0, 20)}”.`)
    }
  }
  const targets = [...new Set(passes.flatMap((p) => (typeof p.TARGET === 'string' && /^[A-Za-z_]\w*$/.test(p.TARGET) ? [p.TARGET] : [])))]
  for (const [n, c] of Object.entries(names)) s.names.set(n, val(c, c === 'mc_u' ? 'float' : 'sampler2D'))
  for (const n of targets) s.names.set(n, val('mc_to_' + n, 'sampler2D'))
  for (const [n, c, t] of [['RENDERSIZE', 'mc_size', 'vec2'], ['TIME', 'mc_time', 'float'], ['TIMEDELTA', '(1./30.)', 'float'], ['FRAMEINDEX', 'int(mc_time*30.)', 'int'], ['DATE', 'vec4(2026.,1.,1.,mc_time)', 'vec4'], ['isf_FragNormCoord', 'mc_at', 'vec2'], ['vv_FragNormCoord', 'mc_at', 'vec2'],
    ['isf_fragCoord', 'mc_frag', 'vec4'], ['isf_FragCoord', 'mc_frag', 'vec4'], ['gl_FragCoord', 'mc_frag', 'vec4'], ['gl_FragColor', 'mc_out', 'vec4'], ['isf_FragColor', 'mc_out', 'vec4'], ['gl_Position', 'mc_out', 'vec4']]) s.names.set(n, val(c, t))
  const front = vert.trim() ? parse(vert) : undefined, main = parse(code.slice(head![0].length))
  if (!front && [...main.globals.values()].some((g) => (g.way === 'varying' || g.way === 'in') && !s.names.has(g.n))) throw Error('It comes in two files. Choose the one ending in .vs together with it.')
  const call = (n: string, a: Val[], u: Unit) => (/^(isf|vv)_(vert|frag)ShaderInit$/.test(n) ? { c: 'mc_none()', t: none } : look(n, a, u))
  const size = (p: Record<string, unknown>) => {
    if (p.WIDTH === undefined && p.HEIGHT === undefined) return
    const one = (raw: unknown, usual: string) => formula(String(raw ?? usual).replace(/\$(\w+)/g, (_, n: string) => 'v_' + n)), w = one(p.WIDTH, '$WIDTH'), h = one(p.HEIGHT, '$HEIGHT')
    return (W: number, H: number): [number, number] => {
      const named = (n: string): unknown => (n === 'v_WIDTH' ? W : n === 'v_HEIGHT' ? H : n === 'floor' ? (v: number) => Math.floor(v) : n === 'max' ? Math.max : n === 'min' ? Math.min : n.startsWith('v_') ? real(inputs.find((i) => 'v_' + i.NAME === n)?.DEFAULT, 1) : undefined), fit = (v: unknown, most: number) => Math.max(1, Math.min(4096, Math.round(Number(v)) || most))
      return [fit(w(named, { left: 2000 }), W), fit(h(named, { left: 2000 }), H)]
    }
  }
  const runs = passes.map((p, i): Run => {
    const to = typeof p.TARGET === 'string' && targets.includes(p.TARGET) ? p.TARGET : undefined, last = i === passes.length - 1, sheet = new Sheet(), given = new Map(s.names).set('PASSINDEX', val(String(i), 'int', i))
    let run = ''
    if (front) {
      // What the first half hands over is an ordinary value here, worked out for every point.
      const u = new Unit(front, { lang: 'glsl', mark: 'v_', names: given, call }, sheet), f = u.entry('main')
      if (f) run = u.use(f, []).c + '; mc_out = vec4(0.,0.,0.,1.); '
      for (const g of front.globals.values()) if (g.way === 'varying' || g.way === 'out') given.set(g.n, u.see({ k: 'id', n: g.n }))
    }
    for (const g of main.globals.values()) if (g.way === 'out') given.set(g.n, val('mc_out', 'vec4'))
    const u = new Unit(main, { lang: 'glsl', mark: 'n_', names: given, call }, sheet), f = u.entry('main')
    if (!f) throw Error('It has no main part.')
    run += u.use(f, []).c + ';'
    return { frag: whole(s, targets, sheet, run, last, two), reads: targets, ...(to && !last && { to }), ...(!last && { size: size(p) }) }
  })
  return { about: typeof info.DESCRIPTION === 'string' ? info.DESCRIPTION.trim().slice(0, 200) : '', set: s.set, colors: s.colors, pick: s.pick, runs, two, own: !pictures.length }
}

/** Numbers of a value such as vec4(0., 0., 0., 1.). One number stands for all of them. */
function numbers(text: string, many: number, def = 0): number[] {
  const all = (text.replace(/[iub]?vec\d|\bfloat\b|\bint\b/g, '').replace(/\b(\d+\.?\d*|\.\d+)\s*\/\s*(\d+\.?\d*|\.\d+)/g, (_, a, b) => String(Number(a) / Number(b))).match(/-?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/gi) ?? []).map(Number)
  if (/\btrue\b/.test(text)) all.push(1)
  return Array.from({ length: many }, (_, i) => all[i] ?? (all.length === 1 ? all[0] : def))
}
function transition(code: string): Plugged {
  const s = new Settings(), about = /^\s*\/\/\s*Description:\s*(.+)$/im.exec(code)?.[1]
  // What can be set stands in lines like: uniform float strength; // = 0.4
  const plain = code.replace(/\r\n?/g, '\n').replace(/((?:^|\n)[^\S\n]*(?:\/\/[^\n]*\n[^\S\n]*)?)uniform\s+(\w+)\s+([^;]+);([^\n]*)/g, (all, front: string, type: string, list: string, rest: string) => {
    const said = /=\s*(.+?)(?:\*\/)?\s*$/.exec(rest)?.[1] ?? '', range = /@range\(\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*\)\s*([^\n*]*)/.exec(front + rest)
    for (const part of parts(list)) {
      const [, name, inside, set] = /^\s*(?:\/\*.*?\*\/\s*)?(\w+)\s*(?:\/\*\s*=?\s*(.*?)\*\/|=\s*(.*))?\s*$/.exec(part) ?? []
      if (!name) throw Error('A setting cannot be read.')
      if (['progress', 'ratio'].includes(name)) continue
      const from = inside || set || said, label = nice(range?.[3]?.trim(), name), lo = range ? Number(range[1]) : undefined, hi = range ? Number(range[2]) : undefined
      if (type === 'float') s.give('float', name, s.number(label, numbers(from, 1)[0], lo, hi))
      else if (type === 'int') s.give('int', name, `int(floor(${s.number(label, numbers(from, 1)[0], lo, hi ?? Math.max(10, numbers(from, 1)[0] * 3), true)}+.5))`)
      else if (type === 'bool') s.give('bool', name, `${s.choice(label, numbers(from, 1)[0], ['Off', 'On'])} > .5`)
      else if (/^i?vec2$/.test(type)) {
        const [x, y] = numbers(from, 2), whole = type === 'ivec2'
        s.give(type, name, `${type}(${s.number(label + ' X', x, lo, hi, whole)},${s.number(label + ' Y', y, lo, hi, whole)})`)
      } else if (type === 'vec3' || type === 'vec4') {
        const v = numbers(from, type === 'vec3' ? 3 : 4, 1)
        if (v.every((x) => x >= 0 && x <= 1)) s.give(type, name, type === 'vec3' ? s.color(label, v) : `vec4(${s.color(label, v)},${num(v[3])})`)
        else s.give(type, name, `${type}(${v.map((x, i) => s.number(`${label} ${i + 1}`, x)).join(',')})`)
      } else throw Error(type === 'sampler2D' ? 'It needs another picture that is not part of the file.' : `It has a setting of the unknown kind “${type}”.`)
    }
    return front
  })
  delete s.set.strength
  for (const [n, c, t] of [['progress', 'mc_u', 'float'], ['ratio', '(mc_size.x/mc_size.y)', 'float'], ['gl_FragCoord', 'mc_frag', 'vec4'], ['resolution', 'mc_size', 'vec2']]) s.names.set(n, val(c, t))
  const sheet = new Sheet(), u = new Unit(parse(plain), { lang: 'glsl', mark: 'n_', names: s.names, call: (n, a, u) => (n === 'getFromColor' || n === 'getToColor' ? { c: `mc_norm(${n === 'getToColor' ? 'mc_tex2' : 'mc_tex'},${u.to(a[0], { n: 'vec2' }).c})`, t: { n: 'vec4' } } : look(n, a, u)) }, sheet), f = u.entry('transition')
  if (!f) throw Error('It has no main part.')
  const run = `mc_out = ${u.use(f, [val('mc_at', 'vec2')]).c};`
  return { about: about?.trim().slice(0, 200) ?? '', set: s.set, colors: s.colors, pick: s.pick, two: true, own: false, runs: [{ frag: whole(s, [], sheet, run, true, true), reads: [] }] }
}
function toy(code: string): Plugged {
  if (/\biChannel[1-3]\b/.test(code)) throw Error('It needs more than one picture.')
  const s = new Settings(), used = /\biChannel0\b/.test(code), sheet = new Sheet()
  for (const [n, c, t] of [['iResolution', 'vec3(mc_size,1.)', 'vec3'], ['iTime', 'mc_time', 'float'], ['iGlobalTime', 'mc_time', 'float'], ['iTimeDelta', '(1./30.)', 'float'], ['iFrame', 'int(mc_time*30.)', 'int'], ['iFrameRate', '30.', 'float'], ['iMouse', 'vec4(0.)', 'vec4'], ['iDate', 'vec4(2026.,1.,1.,mc_time)', 'vec4'], ['gl_FragCoord', 'mc_frag', 'vec4'], ['iChannel0', 'mc_tex', 'sampler2D']]) s.names.set(n, val(c, t))
  s.names.set('iChannelResolution', { c: 'vec3[4](vec3(mc_big(mc_tex),1.),vec3(1.),vec3(1.),vec3(1.))', t: { n: 'vec3', d: [4] } })
  const u = new Unit(parse(code), { lang: 'glsl', mark: 'n_', names: s.names, call: look }, sheet), f = u.entry('mainImage')
  if (!f) throw Error('It has no main part.')
  const run = u.use(f, [val('mc_out', 'vec4'), val('mc_frag.xy', 'vec2')]).c + '; mc_out.a = 1.;'
  return { about: '', set: s.set, colors: s.colors, pick: s.pick, two: false, own: !used, runs: [{ frag: whole(s, [], sheet, run, true), reads: [] }] }
}
/** Parts between commas, but not the commas in brackets. */
function parts(text: string): string[] {
  const out = ['']
  let deep = 0
  for (const c of text) {
    if (c === '{' || c === '(') deep++
    if (c === '}' || c === ')') deep--
    if (c === ',' && deep <= 0) out.push('')
    else out[out.length - 1] += c
  }
  return out.map((p) => p.trim())
}
function dctl(code: string, more: Record<string, string> = {}): Plugged {
  const s = new Settings(), files: Files = new Map(Object.entries(more).map(([n, t]) => [n.toLowerCase(), t])), reader = new Reader(files, { __RESOLVE_VER_MAJOR__: '19', __RESOLVE_VER_MINOR__: '0', DEVICE_IS_OPENCL: '1', DEFINE_DCTL_ALPHA_MODE_STRAIGHT: '' }, ['DEFINE_UI_PARAMS', 'DEFINE_UI_TOOLTIP', 'DEFINE_LUT', 'DEFINE_CUBE_LUT', 'DEFINE_ACES_PARAM'])
  const list = reader.read(code), program = new Parser(list).program(), sheet = new Sheet()
  if (reader.said.some((l) => /LUT$/.test(l.name))) throw Error('It loads a color table (LUT). Put the table on the clip with “Load LUT” instead.')
  if (reader.said.some((l) => /ACES/.test(l.name))) throw Error('It only describes a color space for ACES and draws nothing by itself.')
  const stored: Record<string, string> = {}, counted: Record<string, number> = {}
  for (const l of reader.said) {
    if (l.name !== 'DEFINE_UI_PARAMS') continue
    const had = new Set(Object.keys(s.set))
    const [name, label, kind, ...rest] = parts(l.args), at = (i: number, def: number) => reader.number((rest[i] ?? '').replace(/[{}]/g, '')) ?? def, title = nice(label, name), names = (t = '') => parts(t.trim().replace(/^\{|\}$/g, '')).filter(Boolean)
    if (!/^[A-Za-z_]\w{0,80}$/.test(name)) throw Error('A setting has a name that cannot be used.')
    if (kind === 'DCTLUI_SLIDER_FLOAT') s.give('float', name, s.number(title, at(0, 0), at(1, 0), at(2, 1)), true)
    else if (kind === 'DCTLUI_SLIDER_INT') s.give('int', name, `int(floor(${s.number(title, at(0, 0), at(1, 0), at(2, 10), true)}+.5))`, true)
    else if (kind === 'DCTLUI_VALUE_BOX') s.give('float', name, s.number(title, at(0, 0), Math.min(-10, at(0, 0) * 10), Math.max(10, at(0, 0) * 10), false, 0.01), true)
    else if (kind === 'DCTLUI_CHECK_BOX') s.give('int', name, `int(${s.choice(title, at(0, 0) ? 1 : 0, ['Off', 'On'])}+.5)`, true)
    else if (kind === 'DCTLUI_COMBO_BOX') {
      const all = names(rest[1]), said = names(rest[2])
      if (!all.length) throw Error('A setting cannot be read.')
      all.forEach((n, i) => s.names.set(n, val(String(i), 'int', i)))
      const own = Math.max(0, all.indexOf(rest[0]))
      s.give('int', name, `int(${s.choice(title, /^\w*[A-Za-z_]\w*$/.test(rest[0]) ? own : at(0, 0), said.length === all.length ? said : all)}+.5)`, true)
    } else if (kind === 'DCTLUI_COLOR_PICKER') {
      const c = rest.join(',').replace(/[{}]/g, '').split(',').map((v) => reader.number(v) ?? 1)
      s.give('vec3', name, s.color(title, c), true)
    } else throw Error('A setting cannot be read.')
    // It counts each kind of setting on its own: sliderFloatParam0, sliderFloatParam1, checkBoxParam0.
    const word = ({ DCTLUI_SLIDER_FLOAT: 'sliderFloat', DCTLUI_SLIDER_INT: 'sliderInt', DCTLUI_VALUE_BOX: 'valueBox', DCTLUI_CHECK_BOX: 'checkBox', DCTLUI_COMBO_BOX: 'comboBox' } as Record<string, string>)[kind], key = Object.keys(s.set).find((k) => !had.has(k))
    if (word && key) stored[`${word}Param${(counted[word] = (counted[word] ?? -1) + 1)}`] = key
  }
  for (const [n, c, t] of [['TIMELINE_FRAME_INDEX', 'int(mc_time*30.+1.)', 'int'], ['TRANSITION_PROGRESS', 'mc_u', 'float'], ['INFINITY', 'mc_inf', 'float'], ['NAN', '(0./mc_zero)', 'float'], ['FLT_MAX', '3.402823466e38', 'float'], ['FLT_MIN', '1.175494351e-38', 'float'], ['FLT_EPSILON', '1.192092896e-7', 'float'], ['M_PI', '3.14159265359', 'float'], ['M_PI_F', '3.14159265359', 'float'], ['NULL', '0', 'int']]) s.names.set(n, val(c, t))
  const u = new Unit(program, { lang: 'dctl', mark: 'n_', names: s.names, call: (n, a, u) => {
    if (!/^_tex2D/.test(n) || a[0]?.t.n !== '__TEXTURE__') return
    const f = (i: number) => u.to(a[i], { n: 'float' }).c, at = a.length === 2 ? `mc_hand(${a[0].c},${a[1].c})` : `mc_hand(${a[0].c},vec2(${f(1)},${f(2)}))`
    return { c: `${at}.${a[0].t.ch!.slice(-1)}`, t: { n: 'float' } }
  } }, sheet), two = u.entry('transition'), f = two ?? u.entry('transform')
  if (!f) throw Error('It has no main part. It may only be a helper for other files.')
  if (two) delete s.set.strength
  // Whole numbers first (size and place), then the colors or the pictures that they come from.
  let whole_ = 0, color = 0
  const given = f.p.map((p): Val => {
    if (p.t.n === 'int') return val(['int(mc_size.x)', 'int(mc_size.y)', 'int(uv.x*mc_size.x)', 'int(uv.y*mc_size.y)'][whole_++] ?? '0', 'int')
    const i = color++, ch = 'rgba'[i % 4], from = i < 4 ? 'mc_tex' : 'mc_tex2'
    return p.t.n === '__TEXTURE__' ? { c: from, t: { n: '__TEXTURE__', ch: from + ch } } : val(`mc_norm(mc_tex,mc_at).${ch}`, 'float')
  })
  if (two && color === 6) given.slice(-3).forEach((v, i) => (v.c = 'mc_tex2', v.t.ch = 'mc_tex2' + 'rgb'[i]))
  const r = u.use(f, given), run = `mc_out = ${r.t.n === 'vec4' ? r.c : `vec4(${r.c},mc_norm(mc_tex,mc_at).a)`};`
  return { about: '', set: s.set, colors: s.colors, pick: s.pick, stored, needs: [...reader.used], two: !!two, own: false, runs: [{ frag: whole(s, [], sheet, run, true, !!two), reads: [] }] }
}
/** Which kind of shader a text is. */
export function kindOf(code: string): Plug['from'] | undefined {
  if (/^\s*\/\*\s*\{/.test(code)) return 'isf'
  if (/\bvec4\s+transition\s*\(/.test(code)) return 'glt'
  if (/\b(transform|transition)\s*\(\s*int\b/.test(code)) return 'dctl'
  return /\bvoid\s+mainImage\s*\(/.test(code) ? 'toy' : undefined
}
/** Throws with a plain sentence when the plug-in cannot be used. */
export const plugged = (p: Plug): Plugged => (p.from === 'isf' ? isf(p.code, p.vert) : p.from === 'glt' ? transition(p.code) : p.from === 'dctl' ? dctl(p.code, p.more) : toy(p.code))
