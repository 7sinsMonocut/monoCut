// Effects that people build themselves. A recipe is a row of blocks. Every block becomes one shader pass,
// so each works on what the one before it made. The result is an ordinary effect with sliders and keyframes.
import { learn, TRANSITIONS } from './look'
import { plugged, type Plug, type Plugged } from './plug'
import { colorsOf, EFFECTS, settingsOf, styleProps, type Effect } from './stylize'

type Range = [label: string, def: number, min: number, max: number, step?: number, unit?: string]
export interface Block {
  name: string
  group: 'Move' | 'Blur' | 'Color' | 'Light' | 'Pattern' | 'Formula'
  about: string
  set: Record<string, Range>
  colors?: Record<string, [label: string, def: string]>
  words?: Record<string, [label: string, def: string]>
  /** `move` gives a new place `q` for the point `p` (frame height = 1, middle = 0). `color` gives a new color `c`. */
  kind: 'move' | 'color'
  code: string
}
const reachy = 'float j = hash(at*size);'
export const BLOCKS: Record<string, Block> = {
  slide: { name: 'Slide', group: 'Move', about: 'Moves the picture. Past the edge it goes on mirrored.', kind: 'move', set: { right: ['To the right', 10, -100, 100, 0.5, '%'], down: ['Down', 0, -100, 100, 0.5, '%'] }, code: 'q = p - vec2(right,down)*.01;' },
  zoom: { name: 'Zoom', group: 'Move', about: 'Nearer or further.', kind: 'move', set: { size_: ['Size', 120, 10, 800, 1, '%'] }, code: 'q = m + (p-m)/max(.05,size_*.01);' },
  turn: { name: 'Turn', group: 'Move', about: 'Turns the picture.', kind: 'move', set: { way: ['Angle', 10, -360, 360, 0.5, '°'] }, code: 'q = m + rot(-radians(way))*(p-m);' },
  wave: { name: 'Waves', group: 'Move', about: 'The picture swims.', kind: 'move', set: { high: ['Height', 3, 0, 40, 0.1, '%'], wide: ['Length', 30, 1, 200, 1, '%'], way: ['Direction', 0, -360, 360, 1, '°'], flow: ['Speed', 50, -400, 400, 1, '%'] }, code: 'vec2 d = vec2(cos(radians(way)),sin(radians(way))); q = p + vec2(-d.y,d.x)*sin((dot(p,d)*100./wide - time*flow*.01)*6.2832)*high*.01;' },
  melt: { name: 'Uneven', group: 'Move', about: 'Pulls the picture apart like heat or water.', kind: 'move', set: { high: ['Strength', 4, 0, 60, 0.1, '%'], wide: ['Size', 20, 1, 200, 1, '%'], flow: ['Speed', 60, -400, 400, 1, '%'] }, code: 'vec2 n = p*100./wide; float z = time*flow*.01; q = p + (vec2(fbm(n+vec2(z,3.)),fbm(n+vec2(8.,-z)))-.48)*high*.02;' },
  swirl: { name: 'Swirl', group: 'Move', about: 'Twists around the center.', kind: 'move', set: { way: ['Turn', 90, -1440, 1440, 1, '°'], wide: ['Size', 60, 1, 300, 1, '%'] }, code: 'float f = 1.-smoothstep(0.,wide*.01,length(p-m)); q = m + rot(radians(way)*f*f)*(p-m);' },
  lens: { name: 'Lens', group: 'Move', about: 'Bulges out, or pulls in below zero.', kind: 'move', set: { high: ['Strength', 50, -100, 100], wide: ['Size', 60, 1, 300, 1, '%'] }, code: 'float f = max(0.,1.-length(p-m)/(wide*.01)); q = m + (p-m)*(1.-high*.009*f*f*(3.-2.*f));' },
  mirror: { name: 'Mirror', group: 'Move', about: 'One half shows the other half.', kind: 'move', set: { way: ['Direction', 0, -360, 360, 1, '°'] }, code: 'vec2 d = vec2(cos(radians(way)),sin(radians(way))), e = p-m; q = m + e - d*max(0.,dot(e,d))*2.;' },
  petals: { name: 'Kaleidoscope', group: 'Move', about: 'The same slice all around the center.', kind: 'move', set: { many: ['Slices', 6, 2, 32, 1], way: ['Turn', 0, -360, 360, 1, '°'] }, code: 'vec2 e = p-m; float w = 6.2832/floor(many), a = atan(e.y,e.x)+radians(way); a = abs(mod(a,w)-w*.5); q = m + vec2(cos(a),sin(a))*length(e);' },
  tiles: { name: 'Tiles', group: 'Move', about: 'The picture many times.', kind: 'move', set: { many: ['How many', 3, 1, 20, 0.5] }, code: 'q = plane(fract((paper(p)-.5)*many+.5));' },
  strips: { name: 'Strips', group: 'Move', about: 'Strips jump sideways, as in a broken signal.', kind: 'move', set: { high: ['Distance', 8, 0, 100, 0.5, '%'], many: ['Strips', 24, 1, 200, 1], few: ['How many move', 40, 0, 100, 1, '%'], flow: ['Changes a second', 12, 0, 60, 1] }, code: 'vec2 n = vec2(floor((paper(p).y)*many), floor(time*flow)); q = p + vec2((hash(n)*2.-1.)*high*.01*step(hash(n+7.),few*.01),0.);' },
  pixels: { name: 'Pixels', group: 'Move', about: 'Large square pixels.', kind: 'move', set: { wide: ['Size', 2, 0.1, 30, 0.1, '%'] }, code: 'float w = max(.001,wide*.01); q = (floor(p/w)+.5)*w;' },
  soft: { name: 'Blur', group: 'Blur', about: 'Soft in every direction.', kind: 'color', set: { wide: ['Size', 2, 0, 20, 0.1, '%'] }, code: `${reachy} vec4 s = vec4(0.); float w = 0.; for(int i=0;i<40;i++){ float k = sqrt((float(i)+.5)/40.), a = float(i)*2.39996+j*6.2832, g = exp(-k*k*2.); s += pick(at+vec2(cos(a),sin(a))*k*wide*unit/size)*g; w += g; } c = s/w;` },
  drag: { name: 'Motion blur', group: 'Blur', about: 'Blurred along one direction.', kind: 'color', set: { wide: ['Length', 6, 0, 60, 0.1, '%'], way: ['Direction', 0, -360, 360, 1, '°'] }, code: `${reachy} vec2 d = vec2(cos(radians(way)),sin(radians(way)))*wide*unit/size; vec4 s = vec4(0.); for(int i=0;i<28;i++) s += pick(at+d*((float(i)+j)/28.-.5)); c = s/28.;` },
  rush: { name: 'Zoom blur', group: 'Blur', about: 'Blurred towards the center.', kind: 'color', set: { wide: ['Strength', 20, 0, 100] }, code: `${reachy} vec4 s = vec4(0.); for(int i=0;i<28;i++) s += pick(paper(m+(p-m)*(1.-wide*.006*(float(i)+j)/28.))); c = s/28.;` },
  whirl: { name: 'Spin blur', group: 'Blur', about: 'Blurred around the center.', kind: 'color', set: { wide: ['Strength', 12, 0, 180, 0.5, '°'] }, code: `${reachy} vec4 s = vec4(0.); for(int i=0;i<28;i++) s += pick(paper(m+rot(radians(wide)*((float(i)+j)/28.-.5))*(p-m))); c = s/28.;` },
  echo: { name: 'Copies', group: 'Blur', about: 'See-through copies in a row.', kind: 'color', set: { many: ['Copies', 4, 1, 12, 1], wide: ['Distance', 4, 0, 60, 0.1, '%'], way: ['Direction', 0, -360, 360, 1, '°'], fade: ['Fade', 40, 0, 95, 1, '%'] }, code: 'vec2 d = vec2(cos(radians(way)),sin(radians(way)))*wide*unit/size; float g = 1.; for(int i=1;i<=12;i++){ if(float(i)>many) break; g *= 1.-fade*.01; c = lit(c, pick(at-d*float(i)).rgb*g); }' },
  split: { name: 'Split colors', group: 'Color', about: 'Red and blue drift apart.', kind: 'color', set: { wide: ['Distance', 0.8, 0, 20, 0.05, '%'], way: ['Direction', 0, -360, 360, 1, '°'], out_: ['From the center', 0, 0, 100, 1, '%'] }, code: 'vec2 d = mix(vec2(cos(radians(way)),sin(radians(way))), (p-m)*1.6, out_*.01)*wide*unit/size; vec4 a = pick(at+d), b = pick(at-d); c = vec4(a.r,c.g,b.b,max(c.a,max(a.a,b.a)));' },
  tone: { name: 'Light and contrast', group: 'Color', about: 'Brightness, contrast and color strength.', kind: 'color', set: { light: ['Brightness', 100, 0, 400, 1, '%'], hard: ['Contrast', 115, 0, 300, 1, '%'], full: ['Color strength', 110, 0, 300, 1, '%'] }, code: 'vec3 v = plain(c)*light*.01; v = (v-.5)*hard*.01+.5; v = mix(vec3(dot(v,LUMA)),v,full*.01); c = vec4(clamp(v,0.,1.)*c.a,c.a);' },
  tint: { name: 'Tint', group: 'Color', about: 'Lays one color over the picture.', kind: 'color', set: { much: ['Amount', 40, 0, 100, 1, '%'] }, colors: { ink: ['Color', '#ff5a3c'] }, code: 'vec3 v = plain(c); float l = dot(v,LUMA); c = vec4(mix(v, clamp(ink*l*1.8,0.,1.), much*.01)*c.a, c.a);' },
  two: { name: 'Two colors', group: 'Color', about: 'One color for the dark parts and one for the bright ones.', kind: 'color', set: { much: ['Amount', 100, 0, 100, 1, '%'] }, colors: { dark: ['Dark parts', '#150a3c'], ink: ['Bright parts', '#ff9d6b'] }, code: 'vec3 v = plain(c); c = vec4(mix(v, mix(dark,ink,smoothstep(0.,1.,dot(v,LUMA))), much*.01)*c.a, c.a);' },
  hue: { name: 'Turn the colors', group: 'Color', about: 'Runs through the rainbow.', kind: 'color', set: { way: ['Turn', 60, -360, 360, 1, '°'] }, code: 'vec3 k = vec3(.57735), v = plain(c); float a = radians(way); v = v*cos(a)+cross(k,v)*sin(a)+k*dot(k,v)*(1.-cos(a)); c = vec4(clamp(v,0.,1.)*c.a,c.a);' },
  steps: { name: 'Few colors', group: 'Color', about: 'Flat areas as in a poster.', kind: 'color', set: { many: ['Levels', 5, 2, 32, 1] }, code: 'c = vec4(floor(plain(c)*(many-.01))/(many-1.)*c.a, c.a);' },
  negative: { name: 'Negative', group: 'Color', about: 'Turns light into dark.', kind: 'color', set: { much: ['Amount', 100, 0, 100, 1, '%'] }, code: 'vec3 v = plain(c); c = vec4(mix(v,1.-v,much*.01)*c.a,c.a);' },
  glow: { name: 'Glow', group: 'Light', about: 'Bright parts shine into their surroundings.', kind: 'color', set: { much: ['Brightness', 80, 0, 400, 1, '%'], wide: ['Size', 6, 0, 40, 0.1, '%'], from: ['From brightness', 60, 0, 100, 1, '%'] }, colors: { ink: ['Color', '#ffffff'] }, code: `${reachy} vec3 s = vec3(0.); float w = 0.; for(int i=0;i<48;i++){ float k = sqrt((float(i)+.5)/48.), a = float(i)*2.39996+j*6.2832, g = exp(-k*k*2.4); s += bright(at+vec2(cos(a),sin(a))*k*wide*unit/size,from*.01)*g; w += g; } c = lit(c, s/w*ink*much*.02);` },
  rays: { name: 'Rays', group: 'Light', about: 'Light streams away from the center.', kind: 'color', set: { much: ['Brightness', 80, 0, 400, 1, '%'], wide: ['Length', 60, 0, 100, 1, '%'], from: ['From brightness', 55, 0, 100, 1, '%'] }, colors: { ink: ['Color', '#ffffff'] }, code: `${reachy} vec3 s = vec3(0.); for(int i=0;i<44;i++){ float k = (float(i)+j)/44.; s += bright(paper(m+(p-m)*(1.-k*wide*.0095)),from*.01)*(1.-k); } c = lit(c, s/22.*ink*much*.015);` },
  flare: { name: 'Flare', group: 'Light', about: 'A light with a long streak on the center point.', kind: 'color', set: { much: ['Brightness', 120, 0, 400, 1, '%'], wide: ['Size', 24, 1, 200, 1, '%'], tail: ['Streak', 80, 0, 300, 1, '%'] }, colors: { ink: ['Color', '#66b8ff'] }, code: 'vec2 e = (p-m)/(wide*.01); float r = length(e), g = exp(-r*r*7.)*.6 + .05/(r*r*18.+.06)*exp(-r*2.) + exp(-abs(e.y)*34.)*exp(-abs(e.x)*3./max(.05,tail*.02))*step(.01,tail); vec3 v = ink*g + vec3(1.)*exp(-r*r*70.); c = lit(c, v*much*.01);' },
  lines: { name: 'Shining lines', group: 'Light', about: 'Lights up the edges in the picture.', kind: 'color', set: { much: ['Brightness', 150, 0, 600, 1, '%'], wide: ['Width', 0.15, 0.02, 2, 0.01, '%'], hide: ['Darken the rest', 30, 0, 100, 1, '%'] }, colors: { ink: ['Color', '#4fd8ff'] }, code: 'float g = smoothstep(.08,.7,edge(at, vec2(wide*unit)/size)); c.rgb *= 1.-hide*.01; c = lit(c, ink*g*much*.01);' },
  shade: { name: 'Dark edges', group: 'Light', about: 'Darker away from the center.', kind: 'color', set: { much: ['Strength', 60, 0, 100, 1, '%'], wide: ['Free middle', 40, 0, 150, 1, '%'] }, code: 'c.rgb *= 1.-much*.01*smoothstep(wide*.01, wide*.01+.7, length(p-m));' },
  flash: { name: 'Flash', group: 'Light', about: 'Covers the picture with light. Let it move on the beat.', kind: 'color', set: { much: ['Amount', 0, 0, 100, 1, '%'] }, colors: { ink: ['Color', '#ffffff'] }, code: 'c = lit(c, ink*much*.01);' },
  grain: { name: 'Grain', group: 'Pattern', about: 'Film grain or dust.', kind: 'color', set: { much: ['Strength', 14, 0, 100], wide: ['Size', 0.2, 0.05, 5, 0.05, '%'], flow: ['Changes a second', 24, 0, 60, 1] }, code: 'float g = hash(floor(at*size/(wide*unit))+floor(time*flow)*17.)-.5; c.rgb = clamp(c.rgb+g*much*.01*c.a,0.,c.a);' },
  smoke: { name: 'Smoke', group: 'Pattern', about: 'Moving clouds of one color.', kind: 'color', set: { much: ['Amount', 60, 0, 200, 1, '%'], wide: ['Size', 40, 2, 300, 1, '%'], flow: ['Speed', 40, -400, 400, 1, '%'] }, colors: { ink: ['Color', '#8fa6ff'] }, code: 'vec2 n = p*100./wide; float z = time*flow*.01; float f = fbm(n+vec2(fbm(n+z),fbm(n-z*.7))*1.6+vec2(z,0.)); c = lit(c, ink*smoothstep(.4,.95,f)*much*.01);' },
  scan: { name: 'Lines', group: 'Pattern', about: 'Stripes over the picture.', kind: 'color', set: { much: ['Strength', 30, 0, 100, 1, '%'], wide: ['Distance', 1, 0.2, 50, 0.1, '%'], way: ['Direction', 90, -360, 360, 1, '°'], flow: ['Speed', 0, -400, 400, 1, '%'] }, code: 'vec2 d = vec2(cos(radians(way)),sin(radians(way))); float s = .5+.5*sin((dot(p,d)*100./wide-time*flow*.02)*6.2832); c.rgb *= 1.-much*.01*s;' },
  dots: { name: 'Dots', group: 'Pattern', about: 'Printed dots as in a comic.', kind: 'color', set: { wide: ['Size', 1.6, 0.2, 20, 0.1, '%'], way: ['Turn', 30, -360, 360, 1, '°'] }, colors: { ink: ['Dots', '#101018'], back: ['Paper', '#fff6e6'] }, code: 'float w = wide*.01; mat2 r = rot(radians(way)); vec2 e = r*p/w, i = floor(e)+.5; vec4 v = pick(paper(i*w*r)); float k = sqrt(1.-dot(plain(v),LUMA))*.72, d = smoothstep(k+.09,k-.09,length(e-i)); c = vec4(mix(back,ink,d)*c.a,c.a);' },
  shape: { name: 'Move by formula', group: 'Formula', about: 'Your own formula. x and y are the place (0 is the center, the frame is 1 high), r the distance, a the angle, t the seconds, k the amount.', kind: 'move', set: { k: ['Amount k', 1, -10, 10, 0.01] }, words: { fx: ['New x', 'x + sin(y*20 + t*4)*0.02*k'], fy: ['New y', 'y'] }, code: '{ float x = p.x-m.x, y = p.y-m.y, r = length(p-m), a = atan(y,x+1e-6), t = time; q = m + vec2(float(<fx>),float(<fy>)); }' },
  paint: { name: 'Color by formula', group: 'Formula', about: 'Your own formula. red, green, blue and light are the picture (0 to 1), x and y the place, r the distance, a the angle, t the seconds, k the amount.', kind: 'color', set: { k: ['Amount k', 1, -10, 10, 0.01] }, words: { fr: ['New red', 'red'], fg: ['New green', 'green'], fb: ['New blue', 'blue*(1 + 0.4*k*sin(t*3))'] }, code: '{ vec3 v = plain(c); float red = v.r, green = v.g, blue = v.b, light = dot(v,LUMA), x = p.x-m.x, y = p.y-m.y, r = length(p-m), a = atan(y,x+1e-6), t = time; c = vec4(clamp(vec3(float(<fr>),float(<fg>),float(<fb>)),0.,1.)*c.a,c.a); }' },
}
export const AREAS: [string, string][] = [['', 'Everywhere'], ['near', 'Around the center'], ['far', 'Away from the center'], ['bright', 'Bright parts'], ['dark', 'Dark parts'], ['color', 'Colorful parts'], ['lines', 'On edges in the picture']]
export const DRIVES: [string, string][] = [['', 'Stays'], ['wave', 'Swings'], ['pulse', 'Pulses'], ['shake', 'Trembles'], ['jump', 'Jumps'], ['beat', 'On the beat'], ['grow', 'Keeps growing']]
/** A value: how much, what moves it, how far and how often, and whether it gets a slider. */
export interface Knob { v: number; by?: string; far?: number; rate?: number; own?: string }
export interface Part { id: string; kind: string; off?: true; set: Record<string, Knob>; colors?: Record<string, string>; words?: Record<string, string>; area?: string; reach?: number }
export interface Recipe { id: string; name: string; about: string; parts: Part[]; /** A shader from somewhere else instead of blocks. */ plug?: Plug }

const WORDS = new Set('x y r a t k red green blue light sin cos tan asin acos atan abs sign floor ceil fract min max mix clamp step smoothstep pow sqrt exp log mod noise hash fbm vec2'.split(' '))
/** One expression without anything that could be more than arithmetic. Whole numbers become fractions as the graphics card wants them. */
export function formula(raw: string): string {
  if (!raw.trim() || raw.length > 400) throw Error('A formula needs 1 to 400 characters.')
  const odd = raw.match(/[^\w\s.+\-*/(),?:<>=!&|]/)
  if (odd) throw Error(`“${odd[0]}” cannot be used in a formula.`)
  if (/(^|[^<>=!])=([^=]|$)|\+\+|--|\/\/|\/\*/.test(raw)) throw Error('A formula only calculates. It cannot change a value.')
  for (const w of raw.match(/[a-z_]\w*/gi) ?? []) if (!WORDS.has(w) && !/^e\d*$/i.test(w)) throw Error(`“${w}” is not known. Use ${[...WORDS].slice(0, 10).join(', ')}, sin, abs, mix and so on.`)
  let deep = 0
  for (const ch of raw) if ((deep += ch === '(' ? 1 : ch === ')' ? -1 : 0) < 0) break
  if (deep) throw Error('A bracket is missing in the formula.')
  return raw.replace(/(?<![\w.])(\d+\.?\d*(?:e[+-]?\d+)?|\.\d+)(?![\w.])/gi, (n) => (/[.e]/i.test(n) ? n : n + '.'))
}
const num = (v: number) => (Number.isInteger(v) ? v + '.' : String(Math.round(v * 1e5) / 1e5))

/** Throws with a plain sentence when something in the recipe is wrong. Files and projects come from anywhere. */
export function checkRecipe(raw: unknown): asserts raw is Recipe {
  const r = raw as Recipe, fail = (why = 'This effect cannot be read.'): never => { throw Error(why) }
  const line = (v: unknown, max: number) => typeof v === 'string' && v.length <= max
  if (!r || typeof r !== 'object' || !/^my[a-z0-9]{6,12}$/.test(r.id) || !line(r.name, 60) || !r.name.trim() || !line(r.about, 200) || !Array.isArray(r.parts)) fail()
  if (r.plug) {
    const p = r.plug, more = p.more ?? {}
    if (r.parts.length || !['isf', 'glt', 'toy', 'dctl'].includes(p.from) || !line(p.code, 400_000) || !line(p.vert ?? '', 400_000) || typeof more !== 'object' || Object.keys(more).length > 20 || !Object.values(more).every((t) => line(t, 400_000))) fail()
    return void readPlug(p)
  }
  if (!r.parts.length || r.parts.length > 12) fail('An effect needs 1 to 12 blocks.')
  const seen = new Set<string>()
  for (const p of r.parts) {
    const b = p && Object.hasOwn(BLOCKS, p.kind) ? BLOCKS[p.kind] : fail()
    if (!/^[a-z][a-z0-9]{0,7}$/.test(p.id) || seen.has(p.id) || !p.set || typeof p.set !== 'object' || !AREAS.some((a) => a[0] === (p.area ?? ''))) fail()
    if (p.reach !== undefined && !(p.reach >= 1 && p.reach <= 300)) fail()
    seen.add(p.id)
    for (const [k, [, , min, max]] of Object.entries(b.set)) {
      const s = p.set[k]
      if (!s || !(s.v >= min && s.v <= max) || !DRIVES.some((d) => d[0] === (s.by ?? '')) || !(Math.abs(s.far ?? 0) <= 10000) || !((s.rate ?? 1) >= 0 && (s.rate ?? 1) <= 60) || (s.own !== undefined && (!line(s.own, 40) || !s.own.trim()))) fail()
    }
    for (const k of Object.keys(b.colors ?? {})) if (!/^#[a-f0-9]{6}$/i.test(p.colors?.[k] ?? '')) fail()
    for (const k of Object.keys(b.words ?? {})) formula(String(p.words?.[k] ?? ''))
  }
}
const read = new Map<string, Plugged>()
/** A plug-in, read only once. Throws with a plain sentence when it cannot be used. */
function readPlug(p: Plug): Plugged {
  const key = mark(JSON.stringify([p.from, p.code, p.vert, p.more]))
  if (!read.has(key)) read.set(key, plugged(p))
  return read.get(key)!
}
const central = /\bm\b/
/** The effect that a recipe stands for. */
export function brew(r: Recipe): Effect {
  if (r.plug) {
    const { set, colors, pick, runs, two, own, about } = readPlug(r.plug)
    return { name: r.name.trim(), group: 'Made by you', about: r.about || about || 'A plug-in.', set, colors, pick, runs, two, own, code: 'return pick(at);', mark: mark(runs.map((x) => x.frag).join()) }
  }
  const parts = r.parts.filter((p) => !p.off), set: Effect['set'] = { strength: ['Strength', 100, 0, 100, 1, '%'] }, colors: NonNullable<Effect['colors']> = {}
  if (parts.some((p) => central.test(BLOCKS[p.kind].code) || p.area === 'near' || p.area === 'far')) Object.assign(set, { x: ['Center X', 50, -50, 150, 0.5, '%'], y: ['Center Y', 50, -50, 150, 0.5, '%'] })
  if (parts.some((p) => Object.values(p.set).some((s) => s.by === 'beat'))) Object.assign(set, { bpm: ['Beats a minute', 120, 1, 1200, 0.01], first: ['First beat', 0, 0, 3600, 0.001, 's'] })
  const passes = parts.map((p, i) => {
    const b = BLOCKS[p.kind], lines: string[] = []
    Object.entries(b.set).forEach(([k, [label, , min, max, step, unit]], j) => {
      const s = p.set[k], name = p.id + k.replace('_', ''), far = num(s.far ?? 0), rate = num(s.rate ?? 1), seed = num(i * 7 + j * 3 + 1)
      if (s.own !== undefined) set[name] = [s.own || label, s.v, min, max, step ?? 1, unit ?? '']
      const base = s.own !== undefined ? name : num(s.v),
        move = { wave: `${far}*sin(time*${rate}*6.2832)`, pulse: `${far}*exp(-fract(time*${rate})*4.)`, shake: `${far}*(noise(vec2(time*${rate}*6.,${seed}))*2.-1.)`, jump: `${far}*(hash(vec2(floor(time*${rate}),${seed}))*2.-1.)`, beat: `${far}*step(first,time+.001)*exp(-fract((time-first)*bpm/60.)*5.)`, grow: `${far}*time*${rate}` }[s.by ?? '']
      // Values that move stay inside of what the block can take, only turns may go on for ever.
      lines.push(`float ${k} = ${!move ? base : unit === '°' ? `${base}+${move}` : `clamp(${base}+${move},${num(min)},${num(max)})`};`)
    })
    for (const [k, [label]] of Object.entries(b.colors ?? {})) {
      const name = p.id + k
      colors[name] = [parts.length > 1 ? `${b.name}: ${label}` : label, p.colors![k]]
      lines.push(`vec3 ${k} = ${name};`)
    }
    const code = b.code.replace(/<(\w+)>/g, (_, k: string) => formula(p.words![k])),
      reach = num((p.reach ?? 40) * 0.01),
      area = {
        near: `1.-smoothstep(${reach}*.35,${reach},length(p-m))`, far: `smoothstep(${reach}*.35,${reach},length(p-m))`, bright: 'smoothstep(.35,.75,dot(plain(pick(at)),LUMA))', dark: '1.-smoothstep(.2,.6,dot(plain(pick(at)),LUMA))',
        color: 'smoothstep(.12,.45,max(max(pick(at).r,pick(at).g),pick(at).b)-min(min(pick(at).r,pick(at).g),pick(at).b))', lines: 'smoothstep(.06,.5,edge(at,vec2(.2*unit)/size))',
      }[p.area ?? ''] ?? '1.'
    return `vec2 p = plane(at), m = ${'x' in set ? 'spot(x,y)' : 'vec2(0.)'}; float amount_ = strength*.01*(${area}); ${lines.join(' ')} ${b.kind === 'move' ? `vec2 q = p; ${code} return pick(paper(mix(p,q,amount_)));` : `vec4 c = pick(at), was_ = c; ${code} return mix(was_,c,amount_);`}`
  })
  return { name: r.name.trim(), group: 'Made by you', about: r.about || 'An effect from the effect maker.', set, colors, code: 'return pick(at);', passes: passes.length ? passes : undefined, mark: mark(JSON.stringify(parts)) }
}
/** A short sign for a text, so that a changed recipe gets fresh shaders. */
export const mark = (s: string) => {
  let h = 5381
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0
  return h.toString(36)
}
/** All recipes known now, by id. Those in the storage of the browser and those that came with the project. */
export const recipes = new Map<string, Recipe>()
export function addRecipe(raw: unknown): Recipe {
  checkRecipe(raw)
  const r = structuredClone(raw)
  recipes.set(r.id, r)
  EFFECTS[r.id] = brew(r)
  if (EFFECTS[r.id].two) {
    const at = TRANSITIONS.findIndex((t) => t[0] === r.id)
    TRANSITIONS.splice(at < 0 ? TRANSITIONS.length : at, Number(at >= 0), [r.id, r.name.trim()])
  }
  const mine = settingsOf(r.id), props = styleProps()
  learn(Object.fromEntries(mine.map((n) => [n, props[n]])), Object.fromEntries(colorsOf(r.id).map(([n]) => [n, (v: string) => v === '' || /^#[a-f0-9]{6}$/i.test(v)])))
  return r
}
const KEY = 'monocut.effects.own'
export function loadRecipes(raw = localStorage.getItem(KEY)) {
  try {
    for (const r of JSON.parse(raw ?? '[]') as unknown[]) try { addRecipe(r) } catch { /* One broken entry does not take the others with it. */ }
  } catch { /* Not readable: start without. */ }
}
export function keepRecipe(r: Recipe | string) {
  const id = typeof r === 'string' ? r : r.id
  let all: Recipe[] = []
  try { all = (JSON.parse(localStorage.getItem(KEY) ?? '[]') as Recipe[]).filter((x) => x?.id !== id) } catch { /* Written anew. */ }
  localStorage.setItem(KEY, JSON.stringify(typeof r === 'string' ? all : [...all, r]))
}
export const fresh = (kind: string, id: string, first = true): Part => {
  const b = BLOCKS[kind]
  return {
    id, kind, set: Object.fromEntries(Object.entries(b.set).map(([k, [label, v]], i) => [k, { v, ...(first && !i ? { own: label } : {}) }])),
    ...(b.colors ? { colors: Object.fromEntries(Object.entries(b.colors).map(([k, c]) => [k, c[1]])) } : {}), ...(b.words ? { words: Object.fromEntries(Object.entries(b.words).map(([k, w]) => [k, w[1]])) } : {}),
  }
}
export const newId = () => 'my' + Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => (b % 36).toString(36)).join('')
/** The recipes that these looks need, to travel inside of a project. */
export const usedRecipes = (looks: ({ s?: Record<string, string> } | null | undefined)[]) =>
  [...new Set(looks.flatMap((l) => `${l?.s?.fx ?? ''},${l?.s?.trans ?? ''}`.split(',').map((id) => id.replace('!', ''))))].flatMap((id) => recipes.get(id) ?? [])
if (typeof localStorage !== 'undefined') loadRecipes()
