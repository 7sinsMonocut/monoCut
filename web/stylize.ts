// Effects that can be stacked on any clip, layer, text or the whole video, in any order.
// To add one, write one entry in EFFECTS: its settings become sliders with keyframes by themselves.
import { EDITS } from './edits'
import type { Look, Prop } from './look'

import type { Run } from './plug'
export type Setting = [label: string, def: number, min: number, max: number, step?: number, unit?: string]
export interface Effect {
  name: string
  group: 'Around it' | 'Distort' | 'Blur' | 'Light' | 'Style' | 'Color' | 'Screen' | 'Appear' | 'Made by you'
  about: string
  set: Record<string, Setting>
  colors?: Record<string, [label: string, def: string]>
  /** Used by monoCut itself and not offered in the library. */
  inner?: true
  /** Room it needs outside of the picture, in percent of the frame height. */
  room?: (get: (key: string) => number) => number
  /** Body of `vec4 run(vec2 at)`. `at` runs from the top left corner. Colors are premultiplied. */
  code: string
  /** Functions that `code` calls. */
  lib?: string
  /** Several bodies that run one after the other, each on the result of the one before. */
  passes?: string[]
  /** What a plug-in draws: whole shaders instead of `code`. See plug.ts. */
  runs?: Run[]
  /** Goes from one picture to the next, so it is a transition. */
  two?: boolean
  /** Shows nothing of the picture under it. */
  own?: boolean
  /** Settings that are a choice, with the names for 0, 1, 2 and so on. */
  pick?: Record<string, string[]>
  /** Changes whenever `passes` or `runs` changes. */
  mark?: string
}
const mix: Setting = ['Strength', 100, 0, 100, 1, '%'],
  angle = (def = 0): Setting => ['Angle', def, -360, 360, 1, '°'],
  speed: Setting = ['Speed', 100, 0, 400, 1, '%'],
  middle: Record<string, Setting> = { x: ['Center X', 50, -50, 150, 0.5, '%'], y: ['Center Y', 50, -50, 150, 0.5, '%'] }

export const EFFECTS: Record<string, Effect> = {
  outline: {
    name: 'Sticker outline', group: 'Around it', about: 'A line around a cut-out character, a shape or text.',
    set: { width: ['Width', 0.9, 0, 12, 0.05, '%'], soft: ['Softness', 0, 0, 100] }, colors: { ink: ['Color', '#ffffff'] },
    room: (get) => get('width') * (1 + get('soft') / 100),
    code: `vec4 c = pick(at); float a = 0.; float r = width*unit*(1.+soft*.01);
      for(int i=0;i<32;i++) for(int j=1;j<=3;j++){ float q = float(i)*.19635, k = float(j)/3.;
        float s = pick(at+vec2(cos(q),sin(q))*r*k/size).a; a = max(a, s*mix(1., 1.-k*k, soft*.01)); }
      return c + vec4(ink,1.)*a*(1.-c.a);`,
  },
  shade: {
    name: 'Drop shadow', group: 'Around it', about: 'A shadow on what lies behind.',
    set: { far: ['Distance', 1.6, 0, 30, 0.1, '%'], way: angle(45), soft: ['Softness', 1.6, 0, 20, 0.1, '%'], power: ['Opacity', 60, 0, 100, 1, '%'] }, colors: { ink: ['Color', '#000000'] },
    room: (get) => get('far') + get('soft') * 1.1,
    code: `vec4 c = pick(at); vec2 d = vec2(cos(radians(way)),sin(radians(way)))*far*unit/size;
      return c + vec4(ink,1.)*halo(at-d, soft*unit)*power*.01*(1.-c.a);`,
  },
  aura: {
    name: 'Glow around it', group: 'Around it', about: 'Light around a cut-out character, a shape or text.',
    set: { reach: ['Size', 5, 0, 30, 0.1, '%'], power: ['Brightness', 120, 0, 400, 1, '%'], pulse: ['Pulse', 0, 0, 100] }, colors: { ink: ['Color', '#6fb7ff'] },
    room: (get) => get('reach') * 1.1,
    code: `vec4 c = pick(at); float a = halo(at, reach*unit)*power*.01*(1.-pulse*.005*(1.-sin(time*4.)));
      return c + vec4(ink,1.)*clamp(a,0.,1.)*(1.-c.a);`,
  },
  rim: {
    name: 'Rim light', group: 'Around it', about: 'A lamp behind a cut-out character lights its edge on one side.',
    set: { way: angle(-60), width: ['Width', 1.6, 0.1, 12, 0.1, '%'], power: ['Strength', 110, 0, 400, 1, '%'], wrap: ['Around the other side', 15, 0, 100, 1, '%'], deep: ['Darken the rest', 25, 0, 100, 1, '%'] }, colors: { ink: ['Color', '#6fb7ff'] },
    code: `vec4 c = pick(at); vec2 d = vec2(cos(radians(way)),sin(radians(way))); float open = 0., w = 0., far = 0., v = 0.;
      for(int i=0;i<40;i++){ float k = (float(i)+.5)/40., q = float(i)*2.39996; vec2 e = vec2(cos(q),sin(q)); float side = max(0.,dot(e,d)), g = (1.-k*.7);
        float hole = 1.-pick(at+e*k*width*unit/size).a; open += hole*side*side*g; w += side*side*g; far += hole*g; v += g; }
      float edge_ = clamp(open/w*1.5,0.,1.)+far/v*wrap*.01, skin = .45+.9*dot(plain(c),LUMA); vec4 base = vec4(c.rgb*(1.-deep*.01*(1.-clamp(edge_*2.,0.,1.))), c.a);
      return lit(base, ink*edge_*skin*power*.013);`,
  },
  inner: {
    name: 'Inner shadow and glow', group: 'Around it', about: 'A shadow or light that falls inwards from the edge of a character, a shape or text.',
    set: { far: ['Distance', 1, 0, 30, 0.1, '%'], way: angle(60), soft: ['Softness', 1.6, 0, 20, 0.1, '%'], power: ['Strength', 60, 0, 400, 1, '%'], light: ['Light instead of shadow', 0, 0, 1, 1], heart: ['From the middle', 0, 0, 1, 1] }, colors: { ink: ['Color', '#000000'] },
    code: `vec4 c = pick(at); vec2 d = vec2(cos(radians(way)),sin(radians(way)))*far*unit/size; float a = halo(at-d, max(.5,soft*unit)); a = clamp((heart > .5 ? a : 1.-a)*power*.01,0.,1.);
      return light > .5 ? lit(c, ink*a) : vec4(mix(c.rgb, ink*c.a, a), c.a);`,
  },
  bevel: {
    name: 'Raised edges', group: 'Around it', about: 'Light on one side and shade on the other make a shape or text look thick.',
    set: { width: ['Width', 0.8, 0.05, 10, 0.05, '%'], way: angle(-120), power: ['Light', 70, 0, 300, 1, '%'], deep: ['Shade', 60, 0, 300, 1, '%'] }, colors: { ink: ['Light color', '#ffffff'], other: ['Shade color', '#000000'] },
    code: `vec4 c = pick(at); vec2 d = vec2(cos(radians(way)),sin(radians(way)))*width*unit/size; float r = max(.5,width*unit), g = clamp((halo(at-d*.5,r)-halo(at+d*.5,r))*2.4,-1.,1.);
      vec4 k = lit(c, ink*max(g,0.)*power*.01); return vec4(mix(k.rgb, other*c.a, clamp(-g*deep*.01,0.,1.)), c.a);`,
  },
  choke: {
    name: 'Tighter or wider edge', group: 'Around it', about: 'Eats into the edge of a cut-out, a shape or text, or lets it grow.',
    set: { move: ['Wider', -0.3, -6, 6, 0.02, '%'], soft: ['Softness', 0, 0, 5, 0.05, '%'] },
    room: (get) => Math.max(0, get('move')) + get('soft'),
    code: `vec4 c = pick(at), top = c; float r = abs(move)*unit, a = c.a; for(int i=0;i<32;i++) for(int j=1;j<=3;j++){ float q = float(i)*.19635; vec4 k = pick(at+vec2(cos(q),sin(q))*r*float(j)/3./size); if(k.a > top.a) top = k; a = move < 0. ? min(a,k.a) : max(a,k.a); }
      if(soft > 0.) a *= mix(1., smoothstep(.35,1.,halo(at,soft*unit+.5)), step(move,0.)); return vec4(plain(top)*a, a);`,
  },
  rough: {
    name: 'Rough edges', group: 'Around it', about: 'Torn, rusty or painted edges. Animate "Change" to keep them moving.',
    set: { deep: ['Depth', 1.2, 0, 20, 0.1, '%'], grain: ['Size', 3, 0.2, 60, 0.1, '%'], sharp: ['Sharpness', 60, 0, 100, 1, '%'], change: ['Change', 0, -36000, 36000, 1, '°'], fine: ['Detail', 3, 1, 6, 0.5], stain: ['Colored rim', 0, 0, 100, 1, '%'] }, colors: { ink: ['Rim color', '#993300'] },
    code: `vec4 c = pick(at); float n = clouded(plane(at)*100./grain, change/90., fine, .5), h = halo(at, max(.5,deep*unit)), v = (h-.5)*2., k = v+(n-.5)*1.7-.08, s = mix(.5,.03,sharp*.01), a = deep > 0. ? smoothstep(-s,s,k) : 1.;
      return vec4(mix(c.rgb, ink*c.a, (1.-smoothstep(0.,.45,k))*stain*.01)*a, c.a*a);`,
  },
  corners: {
    name: 'Round and soft edges', group: 'Around it', about: 'Rounded corners, or a border that fades out.',
    set: { round: ['Corners', 6, 0, 50, 0.5, '%'], soft: ['Soft edge', 0, 0, 40, 0.5, '%'] },
    code: `vec2 h = size*.5; float r = round_*.01*min(size.x,size.y)*1.; vec2 q = abs(at*size-h)-h+r;
      float d = length(max(q,0.))+min(max(q.x,q.y),0.)-r; float s = max(1., soft*unit);
      return pick(at)*clamp(soft > 0. ? smoothstep(0.,1.,-d/s) : .5-d, 0., 1.);`,
  },
  swirl: {
    name: 'Swirl', group: 'Distort', about: 'Twists the picture around a point.',
    set: { turn: ['Turn', 140, -1440, 1440, 1, '°'], reach: ['Size', 70, 1, 200, 1, '%'], ...middle },
    code: `vec2 m = spot(x,y), p = plane(at)-m; float f = 1.-smoothstep(0., reach*.01, length(p)); return pick(paper(rot(radians(turn)*f*f)*p+m));`,
  },
  bulge: {
    name: 'Bulge and pinch', group: 'Distort', about: 'A magnifying lens. Below zero it pulls inwards.',
    set: { power: ['Strength', 60, -100, 100], reach: ['Size', 55, 1, 200, 1, '%'], ...middle },
    code: `vec2 m = spot(x,y), p = plane(at)-m; float f = max(0.,1.-length(p)/(reach*.01)); return pick(paper(p*(1.-power*.009*f*f*(3.-2.*f))+m));`,
  },
  ripple: {
    name: 'Water ripple', group: 'Distort', about: 'Rings that spread from a point.',
    set: { power: ['Strength', 30, 0, 100], width: ['Ring size', 12, 1, 100, 0.5, '%'], speed, ...middle },
    code: `vec2 m = spot(x,y), p = plane(at)-m; float r = length(p); return pick(paper(p + p/max(r,.001)*sin((r*100./width-time*speed*.012)*6.2832)*power*.0006 + m));`,
  },
  beat: {
    name: 'Beat zoom', group: 'Distort', about: 'Pushes in on every beat. Set the beats a minute and where the first one is.',
    set: { power: ['Strength', 40, 0, 200, 1, '%'], rate: ['Beats a minute', 120, 1, 1200, 0.1], first: ['First beat', 0, 0, 3600, 0.01, 's'], fade: ['Length', 60, 1, 100, 1, '%'], blur: ['Blur', 50, 0, 100, 1, '%'], ...middle },
    code: `float u = fract((time-first)*rate/60.), k = step(first,time+.001)*pow(max(0.,1.-u/(fade*.01)),2.)*power*.0016; vec2 m = spot(x,y), p = plane(at)-m; vec4 s = vec4(0.); float j = hash(at*size);
      for(int i=0;i<14;i++) s += pick(paper(p*(1.-k*mix(1.,.45+1.1*(float(i)+j)/14.,blur*.01))+m)); return s/14.;`,
  },
  travel: {
    name: 'Camera move', group: 'Distort', about: 'One moment of a flow cut.', inner: true,
    set: {
      mx: ['Middle X', 50, -100, 200], my: ['Middle Y', 50, -100, 200], x: ['X', 0, -400, 400], y: ['Y', 0, -400, 400], zoom: ['Zoom', 0, -400, 400], turn: ['Turn', 0, -720, 720],
      x2: ['X after', 0, -400, 400], y2: ['Y after', 0, -400, 400], zoom2: ['Zoom after', 0, -400, 400], turn2: ['Turn after', 0, -720, 720],
    },
    code: `vec2 m = spot(mx,my), p = plane(at)-m, wide = vec2(size.x/size.y,1.); vec4 s = vec4(0.); float j = hash(at*size);
      for(int i=0;i<44;i++){ float q = (float(i)+j)/44.; vec2 d = mix(vec2(x,y),vec2(x2,y2),q)*.01*wide; vec2 g = paper(rot(-radians(mix(turn,turn2,q)))*(p-d)*exp(-mix(zoom,zoom2,q)*.01)+m);
        s += pick(1.-abs(mod(g,2.)-1.)); } return s/44.;`,
  },
  shift: {
    name: 'Shifted strips', group: 'Distort', about: 'Strips slide apart. Animate "Shift" to 0 and they snap together.',
    set: { move: ['Shift', 12, -200, 200, 0.5, '%'], many: ['Strips', 9, 1, 80, 1], way: angle(90), wild: ['Uneven', 60, 0, 100, 1, '%'], seed: ['Variation', 0, 0, 99, 1] },
    code: `float a = radians(way); vec2 d = vec2(cos(a),sin(a)), e = vec2(-d.y,d.x); float n = floor((dot(plane(at),d)+.5)*many); float h = mix(mod(n,2.)*2.-1., hash(vec2(n,seed+3.))*2.-1., wild*.01);
      return pick(paper(plane(at)+e*h*move*.01));`,
  },
  prism: {
    name: 'Prism', group: 'Distort', about: 'As if filmed through cut glass: the middle stays, the edges repeat in colors.',
    set: { power: ['Strength', 45, 0, 100], parts: ['Faces', 6, 2, 16, 1], clear: ['Clear middle', 35, 0, 100, 1, '%'], colors: ['Color fringe', 50, 0, 100, 1, '%'], turn: ['Turn', 0, -3600, 3600, 1, '°'], ...middle },
    code: `vec2 m = spot(x,y), p = plane(at)-m; float w = 6.28318/floor(parts), a = atan(p.y,p.x)+radians(turn), n = (floor(a/w)+.5)*w-radians(turn), r = length(p);
      vec2 d = vec2(cos(n),sin(n))*power*.0045; float k = smoothstep(clear*.006,clear*.006+.22,r); vec4 c = pick(at); float f = colors*.0035;
      vec4 q = pick(paper(p-d*(1.-f)+m)), g = pick(paper(p-d+m)), b = pick(paper(p-d*(1.+f)+m)); vec4 z = vec4(q.r,g.g,b.b,max(q.a,max(g.a,b.a))); return mix(c, max(z,c*.35), k*.85);`,
  },
  heat: {
    name: 'Heat haze', group: 'Distort', about: 'Shimmering air over hot ground or fire.',
    set: { power: ['Strength', 30, 0, 100], grain: ['Size', 30, 1, 100], speed },
    code: `vec2 p = plane(at)*(400./(grain+4.)), t = vec2(0.,time*speed*.02); return pick(at + (vec2(noise(p+t),noise(p+t+31.7))-.5)*power*.0009);`,
  },
  mirror: {
    name: 'Mirror', group: 'Distort', about: 'One half is repeated on the other side of a line.',
    set: { way: angle(), shift: ['Move the line', 0, -100, 100, 0.5, '%'] },
    code: `vec2 p = rot(radians(way))*plane(at); float s = shift*.005*size.x/size.y; p.x = s-abs(p.x-s); return pick(paper(rot(-radians(way))*p));`,
  },
  kaleido: {
    name: 'Kaleidoscope', group: 'Distort', about: 'The picture is folded into a pattern.',
    set: { parts: ['Parts', 6, 2, 32, 1], turn: ['Turn', 0, -3600, 3600, 1, '°'], zoom: ['Zoom', 100, 10, 500, 1, '%'], ...middle },
    code: `vec2 p = plane(at); float r = length(p)*100./zoom, w = 6.28318/floor(parts), a = mod(atan(p.y,p.x)+radians(turn), w); a = abs(a-w*.5);
      return pick(paper(vec2(cos(a),sin(a))*r+spot(x,y)));`,
  },
  frame: {
    name: 'Move and turn', group: 'Distort', about: 'Moves, turns and stretches the picture inside of itself. Past its edge there is nothing, a mirror image, or the picture again.',
    set: {
      x: ['Place X', 50, -5000, 5000, 0.1, '%'], y: ['Place Y', 50, -5000, 5000, 0.1, '%'], wide: ['Width', 100, -5000, 5000, 0.5, '%'], tall: ['Height', 100, -5000, 5000, 0.5, '%'], turn: ['Turn', 0, -36000, 36000, 0.5, '°'],
      lean: ['Slant', 0, -85, 85, 0.5, '°'], leanWay: ['Slant direction', 0, -360, 360, 1, '°'], mx: ['Turning point X', 50, -5000, 5000, 0.1, '%'], my: ['Turning point Y', 50, -5000, 5000, 0.1, '%'], edge_: ['Past the edge', 0, 0, 2, 1], clear: ['Opacity', 100, 0, 100, 1, '%'],
    },
    code: `vec4 s = vec4(0.); vec2 k = vec2(wide,tall)*.01; k = sign(k+1e-9)*max(abs(k),vec2(1e-4)); mat2 l = rot(radians(leanWay)); float t = tan(radians(lean));
      for(int i=0;i<4;i++){ vec2 b = at+(vec2(float(i&1),float(i>>1))-.5)*.5/size, p = rot(-radians(turn))*(plane(b)-spot(x,y)); p = p*l; p.x += t*p.y; p = l*p; vec2 g = paper(p/k+spot(mx,my));
        if(edge_ > 1.5) s += pick(fract(g)); else if(edge_ > .5) s += pick(1.-abs(mod(g,2.)-1.)); else { vec2 w = size*abs(k); vec2 e = clamp(g*w+.5,0.,1.)*clamp((1.-g)*w+.5,0.,1.); s += pick(clamp(g,0.,1.))*e.x*e.y; } }
      return s*.25*clear*.01;`,
  },
  pinned: {
    name: 'Four corners', group: 'Distort', about: 'Pulls each corner to its own place, to lay a picture on a screen or a wall.',
    set: { ax: ['Upper left X', 0, -500, 500, 0.1, '%'], ay: ['Upper left Y', 0, -500, 500, 0.1, '%'], bx: ['Upper right X', 100, -500, 500, 0.1, '%'], by: ['Upper right Y', 0, -500, 500, 0.1, '%'], cx: ['Lower left X', 0, -500, 500, 0.1, '%'], cy: ['Lower left Y', 100, -500, 500, 0.1, '%'], dx: ['Lower right X', 100, -500, 500, 0.1, '%'], dy: ['Lower right Y', 100, -500, 500, 0.1, '%'] },
    code: `vec2 a = vec2(ax,ay)*.01, b = vec2(bx,by)*.01, c = vec2(cx,cy)*.01, d = vec2(dx,dy)*.01, u = b-d, v = c-d, w = a-b-c+d; float q = u.x*v.y-u.y*v.x; if(abs(q) < 1e-7) return vec4(0.);
      float g = (w.x*v.y-w.y*v.x)/q, h = (u.x*w.y-u.y*w.x)/q; mat3 m = mat3(vec3(b-a+g*b,g),vec3(c-a+h*c,h),vec3(a,1.)); vec3 r = inverse(m)*vec3(at,1.); vec2 e = r.xy/r.z, f = fwidth(e)+1e-5;
      vec2 z = clamp(e/f+.5,0.,1.)*clamp((1.-e)/f+.5,0.,1.); return r.z*determinant(m) == 0. ? vec4(0.) : pick(clamp(e,0.,1.))*z.x*z.y;`,
  },
  waves: {
    name: 'Waves', group: 'Distort', about: 'The picture swims like a flag or a reflection.',
    set: { high: ['Height', 3, -100, 100, 0.1, '%'], wide: ['Length', 30, 0.5, 400, 0.5, '%'], way: angle(0), flow: ['Waves a second', 0.5, -20, 20, 0.05], phase: ['Phase', 0, -36000, 36000, 1, '°'], shape: ['Shape', 0, 0, 3, 1] },
    code: `vec2 p = plane(at), d = vec2(cos(radians(way)),sin(radians(way))); float a = dot(p,d)*100./wide-time*flow-phase/360., f = fract(a), v = shape < .5 ? sin(a*6.283185) : shape < 1.5 ? (f < .5 ? 1. : -1.) : shape < 2.5 ? abs(f*4.-2.)-1. : f*2.-1.; return pick(paper(p+vec2(-d.y,d.x)*v*high*.01));`,
  },
  polar: {
    name: 'Polar coordinates', group: 'Distort', about: 'Bends the picture into a circle, or unrolls a circle into a strip.',
    set: { power: ['Strength', 100, 0, 100, 0.5, '%'], back: ['Unroll instead', 0, 0, 1, 1] },
    code: `vec2 p = plane(at), q; if(back < .5) q = vec2(fract(atan(p.x,-p.y)/6.283185+1.), length(p)*2.); else { float a = at.x*6.283185; q = paper(vec2(sin(a),-cos(a))*at.y*.5); } return pick(mix(at,q,power*.01));`,
  },
  scatter: {
    name: 'Scattered grains', group: 'Distort', about: 'Throws every pixel a little to the side, like frosted glass or sand.',
    set: { power: ['Strength', 1, 0, 20, 0.05, '%'], way: ['Only one way', 0, 0, 2, 1], move: ['Always new', 0, 0, 1, 1] },
    code: `vec2 q = floor(at*size)+floor(time*12.)*move*17., d = vec2(hash(q),hash(q+57.3))-.5; if(way > .5) d *= way > 1.5 ? vec2(0.,1.) : vec2(1.,0.); return pick(at+d*2.*power*unit/size);`,
  },
  melt: {
    name: 'Turbulence', group: 'Distort', about: 'Pulls the picture apart like water, smoke or heat. Animate "Change" to keep it moving.',
    set: { power: ['Strength', 20, 0, 400, 1], grain: ['Size', 20, 0.5, 300, 0.5, '%'], change: ['Change', 0, -36000, 36000, 1, '°'], fine: ['Detail', 2, 1, 6, 0.5] },
    code: `vec2 p = plane(at), n = p*100./grain; float z = change/90., k = 0.; vec2 s = vec2(0.); float a = 1.; for(int i=0;i<6;i++){ float w = clamp(fine-float(i),0.,1.)*a; s += (vec2(noise(n+vec2(z,31.7)),noise(n+vec2(83.1,-z)))-.5)*w; k += a; n = n*2.03+17.3; a *= .5; } return pick(paper(p+s*power*grain*.0001));`,
  },
  mosaic: {
    name: 'Mosaic', group: 'Style', about: 'Large blocks, with their own number across and down.',
    set: { across: ['Across', 40, 1, 1000, 1], down: ['Down', 24, 1, 1000, 1] },
    code: `vec2 n = floor(vec2(across,down)+.5), q = floor(at*n); vec4 s = vec4(0.); for(int i=0;i<16;i++) s += pick((q+(vec2(float(i&3),float(i>>2))+.5)*.25)/n); return s/16.;`,
  },
  clouds: {
    name: 'Cloud pattern', group: 'Style', about: 'Moving clouds, smoke, marble or static, made from nothing. Animate "Change".',
    set: { mix, grain: ['Size', 30, 0.2, 400, 0.5, '%'], wide: ['Stretch sideways', 100, 5, 2000, 1, '%'], tall: ['Stretch up', 100, 5, 2000, 1, '%'], turn: ['Turn', 0, -3600, 3600, 1, '°'], high: ['Contrast', 100, 0, 1000, 1, '%'], level: ['Brightness', 0, -300, 300, 1], change: ['Change', 0, -36000, 36000, 1, '°'], fine: ['Detail', 6, 1, 10, 0.5], rest: ['Fine parts', 70, 10, 100, 1, '%'], fold: ['Folded', 0, 0, 2, 1], x: ['Move X', 50, -5000, 5000, 0.5, '%'], y: ['Move Y', 50, -5000, 5000, 0.5, '%'], over: ['Light only', 0, 0, 1, 1] },
    colors: { ink: ['Dark', '#000000'], other: ['Bright', '#ffffff'] },
    code: `vec4 c = pick(at); vec2 q = rot(-radians(turn))*(plane(at)-spot(x,y))*1e4/(grain*vec2(wide,tall)); float v = folded(q, change/90., fine, rest*.01, fold); v = clamp((v-.5)*high*.01*2.2+.5+level*.01,0.,1.);
      return over > .5 ? lit(c, mix(ink,other,v)*mix_*.01) : vec4(mix(c.rgb, mix(ink,other,v)*c.a, mix_*.01), c.a);`,
  },
  grid: {
    name: 'Grid', group: 'Style', about: 'Lines or a checkerboard over the picture.',
    set: { mix, wide: ['Width', 6, 0.2, 200, 0.1, '%'], tall: ['Height', 6, 0.2, 200, 0.1, '%'], line: ['Line', 0.4, 0, 20, 0.02, '%'], soft: ['Softness', 0, 0, 10, 0.05, '%'], check: ['Checkerboard', 0, 0, 1, 1], keep: ['Keep the picture', 100, 0, 100, 1, '%'], x: ['Move X', 50, -500, 500, 0.5, '%'], y: ['Move Y', 50, -500, 500, 0.5, '%'] }, colors: { ink: ['Color', '#ffffff'] },
    code: `vec4 c = pick(at); vec2 p = (at-vec2(x,y)*.01)*size/unit, b = vec2(wide,tall), e = abs(fract(p/b+.5)-.5)*b; float s = soft+1./unit, a;
      if(check > .5){ vec2 f = p/b, h = clamp(e/s, 0., 1.), g = mod(floor(f),2.); a = mix(.5, abs(g.x-g.y), min(h.x,h.y)); } else { vec2 l = 1.-smoothstep(vec2(line*.5-s*.5),vec2(line*.5+s*.5),e); a = max(l.x,l.y)*step(.0001,line); }
      return c*keep*.01*(1.-a*mix_*.01)+vec4(ink,1.)*a*mix_*.01*max(c.a, 1.-keep*.01);`,
  },
  tiles: {
    name: 'Tiles', group: 'Distort', about: 'The picture many times, side by side.',
    set: { many: ['Across', 3, 1, 24, 0.1], gap: ['Gap', 0, 0, 50, 0.5, '%'], flip: ['Turn every second one', 0, 0, 1, 1], slide: ['Slide', 0, -400, 400, 1, '%'] },
    code: `vec2 q = (at-.5)*many+.5+vec2(slide*.01*time*.25,0.), n = floor(q); q = fract(q);
      if(flip > .5 && mod(n.x+n.y,2.) > .5) q = 1.-q; vec2 e = (q-.5)/(1.-gap*.01)+.5;
      return any(lessThan(e,vec2(0.))) || any(greaterThan(e,vec2(1.))) ? vec4(0.) : pick(e);`,
  },
  shaking: {
    name: 'Camera shake', group: 'Distort', about: 'A steady tremble or a hard quake.',
    set: { power: ['Strength', 35, 0, 100], speed, turn: ['Turning', 30, 0, 100] },
    code: `float t = time*speed*.12; vec2 d = vec2(noise(vec2(t,1.7)),noise(vec2(t,9.3)))-.5; float a = (noise(vec2(t,5.1))-.5)*turn*power*.00004*6.;
      return pick(paper(rot(a)*plane(at)*(1.-power*.0006)+d*power*.0016));`,
  },
  blocks: {
    name: 'Broken blocks', group: 'Distort', about: 'Pieces of the picture jump, like a damaged file.',
    set: { power: ['Strength', 45, 0, 100], grain: ['Block size', 9, 1, 50, 0.5, '%'], speed },
    code: `float t = floor(time*speed*.1); vec2 cell = floor(at*size/(vec2(2.2,1.)*grain*unit)); float h = hash(cell+t*7.3);
      if(h < power*.006){ at += (vec2(hash(cell+t),hash(cell-t))-.5)*vec2(.35,.08); vec4 c = pick(at), d = pick(at+vec2(.012,0.)); return h < power*.002 ? vec4(d.r,c.gb,max(c.a,d.a)) : c; } return pick(at);`,
  },
  rush: {
    name: 'Zoom blur', group: 'Blur', about: 'Everything flies towards a point. Good for hits and drops.',
    set: { power: ['Strength', 35, 0, 100], ...middle },
    code: `vec2 m = vec2(x,y)*.01; vec4 s = vec4(0.); float j = hash(at*size); for(int i=0;i<28;i++) s += pick(mix(at,m,(float(i)+j)/28.*power*.005)); return s/28.;`,
  },
  motion: {
    name: 'Motion blur', group: 'Blur', about: 'Blur in one direction.',
    set: { reach: ['Length', 8, 0, 60, 0.1, '%'], way: angle() },
    room: (get) => get('reach') * 0.5,
    code: `vec2 d = vec2(cos(radians(way)),sin(radians(way)))*reach*unit/size; vec4 s = vec4(0.); float j = hash(at*size); for(int i=0;i<32;i++) s += pick(at+d*((float(i)+j)/32.-.5)); return s/32.;`,
  },
  whirl: {
    name: 'Spin blur', group: 'Blur', about: 'Blur around a point, like a turning wheel.',
    set: { turn: ['Strength', 14, 0, 180, 0.5, '°'], ...middle },
    code: `vec2 m = spot(x,y), p = plane(at)-m; vec4 s = vec4(0.); float j = hash(at*size); for(int i=0;i<32;i++) s += pick(paper(rot(radians(turn)*((float(i)+j)/32.-.5))*p+m)); return s/32.;`,
  },
  ghosts: {
    name: 'Ghost copies', group: 'Blur', about: 'Larger and fainter copies behind the picture, like a memory.',
    set: { power: ['Strength', 42, 0, 100, 1, '%'], many: ['Copies', 4, 1, 8, 1], far: ['Distance', 7, 0, 60, 0.5, '%'], turn: ['Turn each copy', 0, -90, 90, 0.5, '°'], ...middle }, colors: { ink: ['Near color', '#ffffff'], other: ['Far color', '#7fb4ff'] },
    code: `vec4 c = pick(at); vec2 m = spot(x,y), p = plane(at)-m; vec3 s = c.rgb; float a = c.a; for(int i=1;i<=8;i++){ float f = float(i); if(f > many) break; vec4 k = pick(paper(rot(radians(turn)*f)*p/(1.+far*.01*f)+m));
      float w = power*.01*pow(.62,f-1.)*.75; s = 1.-(1.-s)*(1.-k.rgb*mix(ink,other,f/many)*w); a = max(a,k.a*w); } return vec4(min(s,vec3(a)),a);`,
  },
  fringe: {
    name: 'Lens fringe', group: 'Blur', about: 'Colors run apart towards the edges, soft like an old lens.',
    set: { power: ['Strength', 40, 0, 200, 1, '%'], ...middle },
    code: `vec2 m = vec2(x,y)*.01, d = (at-m)*length(plane(at)-spot(x,y))*power*.0011; vec3 s = vec3(0.), w = vec3(0.); float a = 0., j = hash(at*size);
      for(int i=0;i<18;i++){ float u = (float(i)+j)/18.; vec4 k = pick(at-d*(u*2.-1.)); vec3 v = max(vec3(0.),1.-abs(vec3(u*2.,u*2.-1.,u*2.-2.))); s += k.rgb*v; w += v; a = max(a,k.a); } return vec4(min(s/w,vec3(a)),a);`,
  },
  tiltshift: {
    name: 'Tilt shift', group: 'Blur', about: 'Only a band stays sharp, so a city looks like a toy.',
    set: { power: ['Blur', 1.6, 0, 8, 0.05, '%'], place: ['Position', 55, 0, 100, 0.5, '%'], band: ['Sharp band', 25, 0, 100, 0.5, '%'], way: angle() },
    code: `vec2 p = rot(radians(way))*plane(at); float r = smoothstep(0.,.35,abs(p.y+.5-place*.01)-band*.005)*power*unit; vec4 s = pick(at); float w = 1., j = hash(at*size)*6.28;
      for(int i=0;i<36;i++){ float q = float(i)*2.39996+j; s += pick(at+vec2(cos(q),sin(q))*sqrt((float(i)+.5)/36.)*r/size); w += 1.; } return s/w;`,
  },
  streaks: {
    name: 'Light streaks', group: 'Light', about: 'Bright spots draw long lines, like a film lens.',
    set: { power: ['Strength', 55, 0, 300, 1, '%'], level: ['From brightness', 75, 0, 100, 1, '%'], reach: ['Length', 35, 1, 100, 0.5, '%'], way: angle() }, colors: { ink: ['Color', '#5aa9ff'] },
    code: `vec4 c = pick(at); vec2 d = vec2(cos(radians(way)),sin(radians(way)))*reach*unit/size; vec3 s = vec3(0.); float w = 0., j = hash(at*size);
      for(int i=0;i<40;i++){ float k = (float(i)+j)/20.-1., g = exp(-k*k*4.); s += bright(at+d*k, level*.01)*g; w += g; }
      s = s/w*mix(vec3(1.),ink,.75)*power*.05; return lit(c, s);`,
  },
  rays: {
    name: 'Light rays', group: 'Light', about: 'Rays shine from the bright parts, as through fog.',
    set: { power: ['Strength', 100, 0, 300, 1, '%'], level: ['From brightness', 60, 0, 100, 1, '%'], reach: ['Length', 60, 1, 100, 1, '%'], x: ['Source X', 50, -50, 150, 0.5, '%'], y: ['Source Y', 20, -50, 150, 0.5, '%'] }, colors: { ink: ['Color', '#ffe9c0'] },
    code: `vec4 c = pick(at); vec2 d = (vec2(x,y)*.01-at)*reach*.01; vec3 s = vec3(0.); float j = hash(at*size);
      for(int i=0;i<40;i++){ float k = (float(i)+j)/40.; s += bright(at+d*k, level*.01)*(1.-k); } return lit(c, s/20.*ink*power*.012);`,
  },
  dream: {
    name: 'Dream glow', group: 'Light', about: 'Bright parts bloom softly over the picture, like a memory.',
    set: { power: ['Strength', 60, 0, 200, 1, '%'], reach: ['Size', 7, 0.5, 30, 0.1, '%'], haze: ['Soften the picture', 25, 0, 100, 1, '%'] }, colors: { ink: ['Color', '#ffe9dc'] },
    code: `vec4 c = pick(at); vec3 s = vec3(0.); float w = 0., j = hash(at*size)*6.2832; for(int i=0;i<64;i++){ float k = sqrt((float(i)+.5)/64.), g = exp(-k*k*2.4), q = float(i)*2.39996+j;
      s += pick(at+vec2(cos(q),sin(q))*k*reach*unit/size).rgb*g; w += g; } s /= w; vec4 b = vec4(mix(c.rgb, min(s,vec3(c.a)), haze*.006), c.a); return lit(b, s*s*ink*power*.011);`,
  },
  glints: {
    name: 'Star glints', group: 'Light', about: 'The brightest spots sparkle with small crosses of light.',
    set: { power: ['Strength', 80, 0, 300, 1, '%'], level: ['From brightness', 82, 0, 100, 1, '%'], reach: ['Length', 9, 0.5, 60, 0.5, '%'], way: angle(45), speed }, colors: { ink: ['Color', '#fff4dc'] },
    code: `vec4 c = pick(at); vec3 s = vec3(0.); float j = hash(at*size); for(int q=0;q<2;q++){ float a = radians(way)+float(q)*1.5708; vec2 d = vec2(cos(a),sin(a))*reach*unit/size; float w = 0.; vec3 k = vec3(0.);
      for(int i=0;i<30;i++){ float u = (float(i)+j)/15.-1., g = exp(-abs(u)*4.5); k += bright(at+d*u, level*.01)*g; w += g; } s += k/w; }
      float tw = .35+1.3*noise(plane(at)*5.+vec2(time*speed*.016,0.)); return lit(c, s*tw*ink*power*.022);`,
  },
  hot: {
    name: 'White-hot', group: 'Light', about: 'Light parts burn to white with a colored rim, the rest goes black. For a single frame on the beat, or a glowing character.',
    set: { power: ['Strength', 100, 0, 100, 1, '%'], level: ['From brightness', 42, 0, 100, 1, '%'], reach: ['Glow', 5, 0.2, 30, 0.1, '%'] }, colors: { ink: ['Color of the heat', '#ff7a3a'] },
    code: `vec4 c = pick(at); vec3 p = plain(c); float l = max(dot(p,LUMA), max(p.r,max(p.g,p.b))*.82), t = level*.01, h = smoothstep(t-.12,t+.12,l), w = smoothstep(t+.08,t+.34,l); float s = 0., n = 0., j = hash(at*size)*6.2832;
      for(int i=0;i<56;i++){ float k = sqrt((float(i)+.5)/56.), g = exp(-k*k*2.2), q = float(i)*2.39996+j; vec4 b = pick(at+vec2(cos(q),sin(q))*k*reach*unit/size); s += smoothstep(t+.05,t+.3,max(b.r,max(b.g,b.b)))*g; n += g; } s /= n;
      vec3 f = mix(ink*h*(.35+.9*l), vec3(1.), w); f = f+(1.-f)*(1.-exp(-ink*s*1.6)); return vec4(mix(p,clamp(f,0.,1.),power*.01)*c.a, c.a);`,
  },
  pull: {
    name: 'Stretched light', group: 'Light', about: 'Bright edges are drawn out into long threads, as if the picture melts for a moment.',
    set: { power: ['Strength', 110, 0, 400, 1, '%'], reach: ['Length', 34, 1, 150, 1, '%'], way: angle(90), keep: ['Keep the picture', 25, 0, 100, 1, '%'] }, colors: { ink: ['Color', '#6fc4ff'] },
    code: `vec4 c = pick(at); vec2 d = vec2(cos(radians(way)),sin(radians(way)))*reach*unit/size, e = vec2(max(1.,unit*.18))/size; vec3 s = vec3(0.); float n = 0.; float row = hash(floor(vec2(dot(plane(at),vec2(-sin(radians(way)),cos(radians(way))))*260.,3.)));
      for(int i=0;i<40;i++){ float k = (float(i)+.5)/40., g = exp(-k*3.)*step(k,.25+.75*row); vec2 a = at-d*k; float q = edge(a,e); s += (ink*q*1.6+pick(a).rgb*q)*g; n += exp(-k*3.); }
      return vec4(clamp(c.rgb*keep*.01+s/n*power*.05,0.,1.), c.a);`,
  },
  sweep: {
    name: 'Light sweep', group: 'Light', about: 'A band of light runs across, for titles and logos. Animate "Place", or give it a speed.',
    set: { power: ['Strength', 70, 0, 300, 1, '%'], place: ['Place', 50, -50, 150, 0.5, '%'], speed: ['Speed', 0, 0, 400, 1, '%'], width: ['Width', 12, 1, 100, 0.5, '%'], way: angle(20) }, colors: { ink: ['Color', '#ffffff'] },
    code: `vec4 c = pick(at); float a = radians(way), k = dot(at-.5,vec2(cos(a),sin(a)))+.5, m = speed > 0. ? fract(time*speed*.004+place*.01)*1.8-.4 : place*.01; float d = (k-m)/(width*.01); return lit(c, ink*exp(-d*d*4.)*power*.01);`,
  },
  spark: {
    name: 'Light flare', group: 'Light', about: 'A flare on an eye, a blade or a lamp. Put it on the point, or on two for both eyes.',
    set: {
      power: ['Strength', 100, 0, 300, 1, '%'], reach: ['Size', 30, 1, 200, 1, '%'], streak: ['Long rays', 100, 0, 300, 1, '%'], flick: ['Twinkle', 20, 0, 100, 1, '%'], ...middle,
      pair: ['Second light', 0, 0, 100, 1, '%'], x2: ['Second X', 60, -50, 150, 0.5, '%'], y2: ['Second Y', 50, -50, 150, 0.5, '%'],
    }, colors: { ink: ['Color', '#5ab4ff'] },
    code: `vec4 c = pick(at); vec3 add = vec3(0.); float w = reach*.01*(1.-flick*.004*(1.+sin(time*31.)*sin(time*17.3)));
      for(int i=0;i<2;i++){ vec2 p = plane(at)-(i==0 ? spot(x,y) : spot(x2,y2)); float k = (i==0 ? 1. : pair*.01)*power*.01, r = length(p)/w;
        float core = exp(-r*r*260.), halo_ = exp(-r*9.)*.55, line = exp(-abs(p.y)/w*150.)*exp(-abs(p.x)/w*2.2)*streak*.01, up = exp(-abs(p.x)/w*170.)*exp(-abs(p.y)/w*9.)*streak*.005;
        add += k*(vec3(core*1.3+line*.35)+ink*(halo_+line+up+core)); }
      return vec4(c.rgb+(1.-c.rgb)*(1.-exp(-add*1.4)), max(c.a, clamp(max(add.r,max(add.g,add.b)),0.,1.)));`,
  },
  beams: {
    name: 'Light beams', group: 'Light', about: 'Beams shine out of an eye, a lamp or a window. Two points make a pair.',
    set: {
      power: ['Strength', 100, 0, 300, 1, '%'], way: angle(0), reach: ['Length', 90, 5, 300, 1, '%'], open: ['Width', 14, 1, 90, 0.5, '°'], dust: ['Dust in the light', 60, 0, 100, 1, '%'], speed, ...middle,
      pair: ['Second beam', 0, 0, 100, 1, '%'], x2: ['Second X', 60, -50, 150, 0.5, '%'], y2: ['Second Y', 50, -50, 150, 0.5, '%'], split: ['Turn the second', 0, -180, 180, 1, '°'],
    }, colors: { ink: ['Color', '#7cc4ff'] },
    code: `vec4 c = pick(at); vec3 s = vec3(0.); for(int i=0;i<2;i++){ vec2 p = plane(at)-(i==0 ? spot(x,y) : spot(x2,y2)); float k = i==0 ? 1. : pair*.01, a = radians(i==0 ? way : way+split);
        vec2 q = vec2(dot(p,vec2(cos(a),sin(a))), dot(p,vec2(-sin(a),cos(a)))); float r = length(p), l = reach*.01, wide = max(q.x,0.)*tan(radians(open*.5))+.004;
        float body = exp(-q.y*q.y/(wide*wide)*1.6)*smoothstep(-.004,.03,q.x)*pow(max(0.,1.-r/l),1.3), core = exp(-q.y*q.y/(wide*wide)*14.)*smoothstep(-.004,.02,q.x)*max(0.,1.-r/l*1.6);
        float fog = mix(1., .35+1.3*fbm(vec2(q.x*3.-time*speed*.004, q.y/wide*1.3+float(i)*9.)), dust*.01);
        s += k*(ink*body*fog*.75+mix(ink,vec3(1.),.7)*core*.5+mix(ink,vec3(1.),.8)*exp(-r*r*2600.)); }
      s *= power*.01; return vec4(c.rgb+(1.-c.rgb)*(1.-exp(-s*1.5)), max(c.a, clamp(max(s.r,max(s.g,s.b)),0.,1.)));`,
  },
  ember: {
    name: 'Only the light', group: 'Light', about: 'Everything goes dark except what shines near a point: eyes, a blade, a lamp. Animate "Strength" to come out of it.',
    set: { power: ['Strength', 80, 0, 100, 1, '%'], reach: ['Size', 45, 2, 200, 1, '%'], level: ['From brightness', 45, 0, 100, 1, '%'], bloom: ['Glow', 70, 0, 200, 1, '%'], ...middle },
    code: `vec4 c = pick(at); float a = power*.01, r = length(plane(at)-spot(x,y)), top = level*.01; vec3 p = plain(c);
      float see = dot(p,LUMA)*.6+max(p.r,max(p.g,p.b))*.4, size_ = mix(2.2, reach*.01, smoothstep(0.,.8,a)), near = exp(-r*r/(size_*size_));
      float hot = smoothstep(mix(-.5,top*.8,a), mix(.02,top+.18,a), see), keep = mix(1., hot*near, smoothstep(0.,.55,a)); vec4 dim = vec4(c.rgb*keep, c.a);
      vec3 s = vec3(0.); float w = 0., j = hash(at*size)*6.2832; for(int i=0;i<40;i++){ float k = sqrt((float(i)+.5)/40.), g = exp(-k*k*2.6), q = float(i)*2.39996+j; s += bright(at+vec2(cos(q),sin(q))*k*6.*unit/size, top)*g; w += g; }
      return lit(dim, s/w*near*bloom*.016*a);`,
  },
  leak: {
    name: 'Light leak', group: 'Light', about: 'Warm light drifts over the picture, like an old camera.',
    set: { power: ['Strength', 70, 0, 200, 1, '%'], speed, grain: ['Size', 50, 5, 200] }, colors: { ink: ['Color', '#ff7a2e'], other: ['Second color', '#ff2e6b'] },
    code: `vec2 p = plane(at)*(90./grain); float t = time*speed*.0022; float a = pow(fbm(p*.7+vec2(t,-t*.6)),2.2)*2.6, b = pow(fbm(p*.6-vec2(t*.8,t*.3)+17.),2.2)*2.6;
      float edge = smoothstep(.05,.75,length(at-.5)); return lit(pick(at), (ink*a+other*b)*(.35+edge)*power*.01);`,
  },
  flash: {
    name: 'Flash', group: 'Light', about: 'Short flashes, evenly spaced. One per beat at the right number.',
    set: { power: ['Strength', 80, 0, 100, 1, '%'], rate: ['Flashes a minute', 120, 1, 1200, 0.1], fade: ['Length', 35, 1, 100, 1, '%'] }, colors: { ink: ['Color', '#ffffff'] },
    code: `vec4 c = pick(at); float u = fract(time*rate/60.), k = power*.01*pow(max(0.,1.-u/(fade*.01)),2.); return vec4(mix(c.rgb, ink*c.a, k), c.a);`,
  },
  flicker: {
    name: 'Flicker', group: 'Light', about: 'Uneven light, like a candle or a faulty lamp.',
    set: { power: ['Strength', 35, 0, 100], speed },
    code: `vec4 c = pick(at); float t = time*speed*.09; float k = noise(vec2(t,2.))*.6+noise(vec2(t*3.1,8.))*.4; c.rgb *= 1.-power*.012*k; return c;`,
  },
  mist: {
    name: 'Drifting fog', group: 'Light', about: 'Fog passes in front of the picture.',
    set: { power: ['Strength', 55, 0, 100], grain: ['Size', 60, 5, 300], speed, low: ['Only near the ground', 0, 0, 100, 1, '%'] }, colors: { ink: ['Color', '#dfe6f2'] },
    code: `vec4 c = pick(at); vec2 p = plane(at)*vec2(1.,1.8)*(120./grain); float t = time*speed*.0012; float f = smoothstep(.25,.85,fbm(p+vec2(t*3.,0.)+fbm(p*1.7-t)));
      f *= mix(1., smoothstep(.2,1.,at.y), low*.01); return vec4(mix(c.rgb, ink*c.a, f*power*.01), c.a);`,
  },
  neon: {
    name: 'Neon edges', group: 'Style', about: 'Edges light up and the rest goes dark.',
    set: { power: ['Brightness', 120, 0, 400, 1, '%'], width: ['Line width', 0.22, 0.02, 2, 0.01, '%'], keep: ['Keep the picture', 15, 0, 100, 1, '%'], own: ['Its own colors', 40, 0, 100, 1, '%'] }, colors: { ink: ['Color', '#ff3df0'] },
    code: `vec4 c = pick(at); vec2 e = max(vec2(1.),vec2(width*unit))/size; float g = edge(at,e)+edge(at,e*2.2)*.5; vec3 own_ = c.a > 0. ? c.rgb/c.a : vec3(0.);
      own_ /= max(.2,max(own_.r,max(own_.g,own_.b))); return vec4(clamp(c.rgb*keep*.01+mix(ink,own_,own*.01)*g*power*.022,0.,1.)*max(c.a,.0), c.a);`,
  },
  inset: {
    name: 'Window in its own blur', group: 'Style', about: 'The picture in a smaller frame, with itself large and blurred behind.',
    set: { zoom: ['Window size', 78, 10, 100, 0.5, '%'], shape: ['Window shape', 1.78, 0.3, 4, 0.01], soft: ['Blur behind', 4, 0, 15, 0.1, '%'], dim: ['Darken behind', 45, 0, 100, 1, '%'], line: ['Frame', 0.35, 0, 5, 0.05, '%'] }, colors: { ink: ['Frame color', '#ffffff'] },
    code: `float a = size.x/size.y; vec2 h = vec2(min(a,shape),min(a,shape)/shape)*.5*zoom*.01, p = plane(at), d = abs(p)-h; float e = max(d.x,d.y); if(e < 0.) return pick(paper(p/(zoom*.01)));
      if(e < line*.01) return vec4(ink,1.); vec4 s = vec4(0.); float j = hash(at*size)*6.2832; for(int i=0;i<44;i++){ float k = sqrt((float(i)+.5)/44.), q = float(i)*2.39996+j; s += pick((at-.5)*.8+.5+vec2(cos(q),sin(q))*k*soft*unit/size); }
      s /= 44.; s.rgb *= (1.-dim*.01)*(1.-.45*smoothstep(.06,0.,e-line*.01)); return s;`,
  },
  poster: {
    name: 'Few colors', group: 'Style', about: 'Smooth shading turns into flat steps.',
    set: { levels: ['Steps', 5, 2, 24, 1], mix },
    code: `vec4 c = pick(at); vec3 q = plain(c); vec3 p = floor(q*(levels-1.)+.5)/(levels-1.); return vec4(mix(q,p,mix_*.01)*c.a, c.a);`,
  },
  halftone: {
    name: 'Print dots', group: 'Style', about: 'Dots like in comics and manga.',
    set: { grain: ['Dot size', 1.3, 0.3, 8, 0.05, '%'], way: angle(45), own: ['Its own colors', 0, 0, 100, 1, '%'], mix }, colors: { ink: ['Ink', '#111114'], paper_: ['Paper', '#ffffff'] },
    code: `vec4 c = pick(at); float s = grain*unit; vec2 q = rot(radians(way))*(at*size)/s, m = rot(-radians(way))*((floor(q)+.5)*s)/size; vec4 k = pick(m);
      float l = dot(plain(k),LUMA), r = sqrt(1.-clamp(l,0.,1.))*.72, d = length(fract(q)-.5), a = smoothstep(r+.7/s, r-.7/s, d); vec3 own_ = plain(k);
      vec3 z = mix(mix(paper_,vec3(1.),own*.01), mix(ink,own_*.8,own*.01), a); return vec4(mix(plain(c),z,mix_*.01)*c.a, c.a);`,
  },
  ink: {
    name: 'Black and white ink', group: 'Style', about: 'Hard black and white, like a manga page.',
    set: { level: ['Threshold', 45, 0, 100, 0.5, '%'], soft: ['Softness', 4, 0, 60, 0.5, '%'], lines: ['Draw the edges', 60, 0, 200, 1, '%'] }, colors: { ink: ['Ink', '#0c0c10'], paper_: ['Paper', '#ffffff'] },
    code: `vec4 c = pick(at); float l = dot(plain(c),LUMA); l -= edge(at,vec2(1.)/size*max(1.,unit*.12))*lines*.012; float k = smoothstep(level*.01-soft*.01-.002, level*.01+soft*.01+.002, l); return vec4(mix(ink,paper_,k)*c.a, c.a);`,
  },
  pencil: {
    name: 'Pencil drawing', group: 'Style', about: 'Edges and hatching on paper.',
    set: { width: ['Line width', 0.16, 0.02, 1, 0.01, '%'], hatch: ['Hatching', 60, 0, 100, 1, '%'], own: ['Its own colors', 0, 0, 100, 1, '%'] }, colors: { ink: ['Pencil', '#26262b'], paper_: ['Paper', '#f6f2e8'] },
    code: `vec4 c = pick(at); vec3 q = plain(c); float l = dot(q,LUMA), e = clamp(edge(at,max(vec2(1.),vec2(width*unit))/size)*2.4,0.,1.); vec2 p = at*size/unit;
      float n = noise(p*6.)*.5, h = 0.; float a = abs(fract((p.x+p.y)*1.15+n*.2)-.5), b = abs(fract((p.x-p.y)*1.15+n*.2)-.5);
      h += smoothstep(.65,.35,l)*smoothstep(.3,.1,a)*.6; h += smoothstep(.35,.12,l)*smoothstep(.3,.1,b)*.6; float k = clamp(e+h*hatch*.01,0.,1.)*(.7+n*.6);
      vec3 z = mix(paper_*(.97+.05*noise(p*9.)), mix(ink,q*.55,own*.01), clamp(k,0.,1.)); return vec4(z*mix(vec3(1.),q*.6+.45,own*.01)*c.a, c.a);`,
  },
  paint: {
    name: 'Oil painting', group: 'Style', about: 'Small areas melt into brush strokes.',
    set: { grain: ['Brush size', 0.7, 0.05, 3, 0.05, '%'] },
    code: `vec2 e = grain*unit/4./size; float best = 1e9; vec4 z = vec4(0.);
      for(int q=0;q<4;q++){ vec2 s = vec2(q<2?-1.:1., q==0||q==2?-1.:1.); vec4 m = vec4(0.); vec3 v = vec3(0.);
        for(int i=0;i<=4;i++) for(int j=0;j<=4;j++){ vec4 k = pick(at+s*vec2(float(i),float(j))*e); m += k; v += k.rgb*k.rgb; }
        m /= 25.; v = v/25.-m.rgb*m.rgb; float d = v.r+v.g+v.b; if(d < best){ best = d; z = m; } } return z;`,
  },
  emboss: {
    name: 'Emboss', group: 'Style', about: 'Pressed into metal or paper.',
    set: { power: ['Depth', 60, 0, 200, 1, '%'], width: ['Width', 0.2, 0.02, 2, 0.01, '%'], way: angle(45), keep: ['Keep the colors', 40, 0, 100, 1, '%'] },
    code: `vec4 c = pick(at); vec2 d = vec2(cos(radians(way)),sin(radians(way)))*max(1.,width*unit)/size; float g = dot(plain(pick(at+d))-plain(pick(at-d)),LUMA)*power*.02;
      return vec4(clamp(mix(vec3(.5),plain(c),keep*.01)+g,0.,1.)*c.a, c.a);`,
  },
  bulbs: {
    name: 'LED wall', group: 'Screen', about: 'The picture made of small round lamps.',
    set: { grain: ['Lamp size', 1.4, 0.3, 10, 0.05, '%'], gap: ['Gap', 25, 0, 80, 1, '%'], power: ['Brightness', 130, 0, 300, 1, '%'] },
    code: `float s = grain*unit; vec2 q = at*size/s; vec4 c = pick((floor(q)+.5)*s/size); float d = length(fract(q)-.5)*2.; float k = smoothstep(1.-gap*.01+.12,1.-gap*.01-.12,d);
      return vec4(min(c.rgb*k*power*.01+c.rgb*.06, vec3(c.a)), c.a);`,
  },
  crt: {
    name: 'Old monitor', group: 'Screen', about: 'Scan lines, curved glass and a slow bright bar.',
    set: { lines: ['Scan lines', 45, 0, 100], curve: ['Curved glass', 25, 0, 100], dots: ['Color dots', 30, 0, 100], bar: ['Moving bar', 25, 0, 100] },
    code: `vec2 p = at-.5; p *= 1.+dot(p,p)*curve*.006; at = p+.5; if(any(lessThan(at,vec2(0.)))||any(greaterThan(at,vec2(1.)))) return vec4(0.,0.,0.,curve > 0. ? 1. : 0.);
      vec4 c = pick(at); c.rgb *= 1.-lines*.007*(.5+.5*cos(at.y*size.y/max(unit*.42,2.)*6.2832)); float m = mod(floor(at.x*size.x/max(1.,unit*.14)),3.);
      c.rgb *= mix(vec3(1.), vec3(m<.5?1.5:.75, m>.5&&m<1.5?1.5:.75, m>1.5?1.5:.75), dots*.01); c.rgb *= 1.+bar*.006*smoothstep(.25,0.,abs(fract(at.y-time*.13)-.5)); return vec4(min(c.rgb,vec3(c.a)), c.a);`,
  },
  tape: {
    name: 'Video tape', group: 'Screen', about: 'Smeared colors, shaky lines and noise at the bottom.',
    set: { power: ['Wear', 50, 0, 100], noise_: ['Noise', 35, 0, 100], smear: ['Color smear', 50, 0, 100] },
    code: `float t = floor(time*24.), y = floor(at.y*240.); float j = (hash(vec2(y,t))-.5)*.0035*power*.02, w = smoothstep(.93,1.,at.y)*power*.01; j += w*(hash(vec2(y,t+3.))-.5)*.12;
      float r = smoothstep(.985,1.,sin(at.y*3.+time*1.7))*power*.0004; at.x += j+r; vec4 c = pick(at); vec3 q = plain(c), s = vec3(0.); for(int i=0;i<8;i++) s += plain(pick(at-vec2(float(i)*smear*.00006*8.,0.))); s /= 8.;
      float l = dot(q,LUMA); vec3 z = mix(q, vec3(l)+(s-dot(s,LUMA))*1.15, smear*.01); z += (hash(at*size*.5+t)-.5)*noise_*.004; z += step(.9985-noise_*.00003,hash(vec2(floor(at.x*90.)+y*3.,t)))*noise_*.008; return vec4(clamp(z,0.,1.)*c.a, c.a);`,
  },
  oldfilm: {
    name: 'Old film', group: 'Screen', about: 'Dust, scratches and an unsteady picture.',
    set: { dust: ['Dust', 45, 0, 100], scratch: ['Scratches', 40, 0, 100], sway: ['Unsteady', 30, 0, 100], sepia: ['Yellowed', 40, 0, 100, 1, '%'] },
    code: `float t = floor(time*16.); at += (vec2(hash(vec2(t,1.)),hash(vec2(t,2.)))-.5)*sway*.00012; vec4 c = pick(at); vec3 q = plain(c); q = mix(q, dot(q,LUMA)*vec3(1.12,.95,.7), sepia*.01); q *= 1.-sway*.002*hash(vec2(t,5.));
      vec2 p = plane(at); for(int i=0;i<7;i++){ float f = float(i); vec2 m = (vec2(hash(vec2(t,f)),hash(vec2(f,t+4.)))-.5)*vec2(size.x/size.y,1.); if(hash(vec2(t+9.,f)) < dust*.008){ float d = length((p-m)*rot(f)*vec2(1.,1.+3.*hash(vec2(f,t)))); q *= mix(.25,1.,smoothstep(.003,.008+.007*hash(vec2(f,1.)),d)); } }
      for(int i=0;i<3;i++){ float f = float(i), k = floor(time*3.+f); if(hash(vec2(k,f+20.)) < scratch*.008){ float m = hash(vec2(k,f+3.))+sin(at.y*4.+time)*.002; q += smoothstep(.0012,0.,abs(at.x-m))*.35*hash(vec2(floor(at.y*40.),t)); } } return vec4(clamp(q,0.,1.)*c.a, c.a);`,
  },
  bars: {
    name: 'Cinema bars', group: 'Screen', about: 'Black bars for a wide film picture.',
    set: { shape: ['Picture shape', 2.35, 0.3, 4, 0.01], open: ['Closed', 100, 0, 100, 1, '%'] }, colors: { ink: ['Color', '#000000'] },
    code: `float a = size.x/size.y, k = open*.01; vec2 h = (a < shape ? vec2(.5,.5*a/shape) : vec2(.5*shape/a,.5)); h = mix(vec2(.5),h,k); vec2 d = abs(at-.5)-h; vec4 c = pick(at); return max(d.x,d.y) > 0. ? vec4(ink,1.) : c;`,
  },
  duotone: {
    name: 'Two colors', group: 'Color', about: 'Dark parts take one color, bright parts the other.',
    set: { mix, level: ['Balance', 50, 1, 99, 1, '%'] }, colors: { dark: ['Dark parts', '#1b1464'], light: ['Bright parts', '#ffd166'] },
    code: `vec4 c = pick(at); vec3 q = plain(c); float l = pow(clamp(dot(q,LUMA),0.,1.), log(.5)/log(clamp(level*.01,.01,.99))); return vec4(mix(q, mix(dark,light,l), mix_*.01)*c.a, c.a);`,
  },
  tones: {
    name: 'Three colors', group: 'Color', about: 'One color for the dark, the middle and the bright parts.',
    set: { mix }, colors: { dark: ['Dark parts', '#101020'], mid: ['Middle', '#b04a5a'], light: ['Bright parts', '#fff0d0'] },
    code: `vec4 c = pick(at); vec3 q = plain(c); float l = dot(q,LUMA); vec3 v = l < .5 ? mix(dark,mid,l*2.) : mix(mid,light,l*2.-1.); return vec4(mix(q,v,mix_*.01)*c.a, c.a);`,
  },
  levels: {
    name: 'Levels', group: 'Color', about: 'Sets what counts as black and as white, and the middle between them.',
    set: { black: ['Black from', 0, -100, 200, 0.2, '%'], white: ['White from', 100, -100, 200, 0.2, '%'], middle_: ['Middle', 1, 0.05, 10, 0.01], low: ['Darkest result', 0, -100, 200, 0.2, '%'], high: ['Brightest result', 100, -100, 200, 0.2, '%'], part: ['All, red, green or blue', 0, 0, 3, 1] },
    code: `vec4 c = pick(at); vec3 q = plain(c), v = mix(vec3(low),vec3(high),pow(clamp((q*100.-black)/(abs(white-black) < .01 ? .01 : white-black),0.,1.),vec3(1./middle_)))*.01; v = clamp(v,0.,1.);
      if(part > .5) v = part < 1.5 ? vec3(v.r,q.gb) : part < 2.5 ? vec3(q.r,v.g,q.b) : vec3(q.rg,v.b); return vec4(v*c.a, c.a);`,
  },
  mixer: {
    name: 'Channel mixer', group: 'Color', about: 'Builds red, green and blue anew from each other.',
    set: Object.fromEntries((['r', 'g', 'b'] as const).flatMap((to, i) => (['r', 'g', 'b', 'k'] as const).map((from, k): [string, Setting] => [to + from, [`${['Red', 'Green', 'Blue'][i]}: ${['of red', 'of green', 'of blue', 'more light'][k]}`, i === k ? 100 : 0, -200, 200, 1, '%']]))),
    code: `vec4 c = pick(at); vec4 q = vec4(plain(c),1.)*.01; vec3 v = clamp(vec3(dot(q,vec4(rr,rg,rb,rk)),dot(q,vec4(gr,gg,gb,gk)),dot(q,vec4(br,bg,bb,bk))),0.,1.); return vec4(v*c.a, c.a);`,
  },
  gradient: {
    name: 'Gradient', group: 'Color', about: 'A blend of two colors between two points, over the picture or instead of it.',
    set: { mix, x: ['From X', 0, -500, 500, 0.5, '%'], y: ['From Y', 50, -500, 500, 0.5, '%'], x2: ['To X', 100, -500, 500, 0.5, '%'], y2: ['To Y', 50, -500, 500, 0.5, '%'], ring: ['Round', 0, 0, 1, 1] }, colors: { ink: ['From', '#101a3a'], other: ['To', '#ff8a5c'] },
    code: `vec4 c = pick(at); vec2 a = spot(x,y), d = spot(x2,y2)-a, p = plane(at)-a; float k = clamp(ring > .5 ? length(p)/max(length(d),1e-4) : dot(p,d)/max(dot(d,d),1e-6),0.,1.); return vec4(mix(plain(c),mix(ink,other,k),mix_*.01)*c.a, c.a);`,
  },
  stay: {
    name: 'One color stays', group: 'Color', about: 'Everything turns gray except for one color.',
    set: { power: ['Take the color away', 100, 0, 100, 1, '%'], near: ['Tolerance', 25, 0, 100, 0.5, '%'], soft: ['Softness', 15, 0, 100, 0.5, '%'] }, colors: { ink: ['Color that stays', '#ff3a3a'] },
    code: `vec4 c = pick(at); vec3 q = plain(c); float l = dot(q,LUMA), m = dot(ink,LUMA); vec3 a = q-l, b = ink-m; float d = length(normalize(a+1e-5)-normalize(b+1e-5))*.5*step(.02,length(a))+step(length(a),.02);
      return vec4(mix(q, vec3(l), smoothstep(near*.01,near*.01+soft*.01+.002,d)*power*.01)*c.a, c.a);`,
  },
  moonlit: {
    name: 'Moonlight', group: 'Color', about: 'Turns a day into a blue night and leaves lamps warm.',
    set: { mix, dark: ['Darkness', 45, 0, 100, 1, '%'], keep: ['Keep warm lights', 60, 0, 100, 1, '%'] }, colors: { ink: ['Night color', '#6f93d8'] },
    code: `vec4 c = pick(at); vec3 q = plain(c); float l = dot(q,LUMA); vec3 n = mix(vec3(l),q,.35)*ink*1.45; n = pow(max(n,vec3(0.)),vec3(1.+dark*.012))*(1.-dark*.002);
      float warm = smoothstep(.05,.35,q.r-q.b)*smoothstep(.45,.8,l)*keep*.01; return vec4(clamp(mix(q,mix(n,q,warm),mix_*.01),0.,1.)*c.a, c.a);`,
  },
  silver: {
    name: 'Silver film', group: 'Color', about: 'Hard contrast and pale colors, like film that kept its silver.',
    set: { mix: ['Strength', 70, 0, 100, 1, '%'] },
    code: `vec4 c = pick(at); vec3 q = plain(c); float l = dot(q,LUMA); vec3 z = mix(2.*q*l, 1.-2.*(1.-q)*(1.-l), smoothstep(.4,.6,l)); z = mix(vec3(dot(z,LUMA)),z,.75); return vec4(clamp(mix(q,z,mix_*.01),0.,1.)*c.a, c.a);`,
  },
  wash: {
    name: 'Color wash', group: 'Color', about: 'Two colors of light across the picture.',
    set: { mix: ['Strength', 60, 0, 100, 1, '%'], way: angle(30), turn: ['Turning', 0, -400, 400, 1, '%'] }, colors: { ink: ['Color', '#ff3d81'], other: ['Second color', '#3d7bff'] },
    code: `vec4 c = pick(at); vec3 q = plain(c); float a = radians(way)+time*turn*.01; float k = clamp(dot(plane(at),vec2(cos(a),sin(a)))*.8+.5,0.,1.); vec3 w = mix(ink,other,k);
      vec3 z = mix(2.*q*w, 1.-2.*(1.-q)*(1.-w), step(.5,q)); return vec4(mix(q,z,mix_*.01)*c.a, c.a);`,
  },
  rainbow: {
    name: 'Changing colors', group: 'Color', about: 'All colors wander through the picture.',
    set: { mix, speed, spread: ['Spread', 60, 0, 400, 1, '%'], way: angle() },
    code: `vec4 c = pick(at); vec3 q = plain(c); float a = time*speed*.012+dot(plane(at),vec2(cos(radians(way)),sin(radians(way))))*spread*.06; vec3 k = vec3(.57735); vec3 z = q*cos(a)+cross(k,q)*sin(a)+k*dot(k,q)*(1.-cos(a)); return vec4(clamp(mix(q,z,mix_*.01),0.,1.)*c.a, c.a);`,
  },
  crisp: {
    name: 'Crisp and deep', group: 'Color', about: 'Sharp lines, deep blacks and glowing lights: the finish of anime edits. Bright parts roll off softly and never burn out.',
    set: { mix, edges: ['Sharp lines', 35, 0, 200, 1, '%'], clear: ['Clarity', 25, 0, 200, 1, '%'], punch: ['Contrast', 30, 0, 100, 1, '%'], deep: ['Deep blacks', 15, 0, 100, 1, '%'], vivid: ['Color', 0, -100, 200, 1, '%'], glow: ['Glowing lights', 25, 0, 200, 1, '%'] },
    code: `vec4 c = pick(at); vec3 q = plain(c), a = vec3(0.), b = vec3(0.), l = vec3(0.); float f = max(1.,unit*.13);
      for(int i=0;i<8;i++){ float g = float(i)*.7854; vec2 d = vec2(cos(g),sin(g)); a += plain(pick(at+d*f/size)); }
      for(int i=0;i<24;i++){ float g = float(i)*2.39996, r = sqrt((float(i)+.5)/24.); vec3 v = plain(pick(at+vec2(cos(g),sin(g))*r*unit*5./size)); b += v; l += max(v-.62,0.)*2.; }
      a /= 8.; b /= 24.; l /= 24.; float y = dot(q,LUMA), w = y+clamp(y-dot(a,LUMA),-.16,.16)*edges*.02+(y-dot(b,LUMA))*clear*.006;
      w = clamp(w,0.,1.); w = mix(w, w*w*(3.-2.*w), punch*.01); w = max(w-deep*.0011,0.)/(1.-deep*.0011);
      vec3 z = q*(w/max(y,.004)); z = mix(z, q+(w-y), .5); z += l*glow*.008*(1.-clamp(z,0.,1.));
      float hi = max(z.r,max(z.g,z.b)), lo = min(z.r,min(z.g,z.b)); z = mix(vec3(dot(z,LUMA)), z, 1.+vivid*.01*(1.-clamp(hi-lo,0.,1.)*.6));
      hi = max(z.r,max(z.g,z.b)); if(hi > .78) z *= (.78+.22*(1.-exp(-(hi-.78)/.22)))/hi;
      return vec4(mix(q,clamp(z,0.,1.),mix_*.01)*c.a, c.a);`,
  },
  negative: {
    name: 'Negative', group: 'Color', about: 'Colors turned around.', set: { mix },
    code: `vec4 c = pick(at); vec3 q = plain(c); return vec4(mix(q,1.-q,mix_*.01)*c.a, c.a);`,
  },
  world: {
    name: 'Color world', group: 'Color', about: 'Gives every brightness its own color, so clips from anywhere belong to one place. One color may stay.',
    set: { power: ['Strength', 92, 0, 100, 1, '%'], deep: ['Contrast', 40, -50, 100, 1, '%'], lift: ['Brighter or darker', 0, -100, 100], own: ['Keep its own colors', 14, 0, 100, 1, '%'], keep: ['Let one color stay', 0, 0, 100, 1, '%'], wide: ['How close to it', 28, 2, 120, 1, '°'] },
    colors: { dark: ['Shadows', '#01060f'], mid: ['Dark parts', '#173a68'], light: ['Light parts', '#5089bb'], white: ['Highlights', '#eaf6ff'], stay: ['Color that stays', '#ff3a3a'] },
    code: `vec4 c = pick(at); vec3 p = plain(c); float l = dot(p,LUMA); l = pow(clamp(l,0.,1.), exp2(-lift*.012)); l = mix(l, l*l*(3.-2.*l), deep*.012);
      vec3 q = mix(dark, mid, smoothstep(0.,.24,l)); q = mix(q, light, smoothstep(.2,.52,l)); q = mix(q, white, smoothstep(.5,.95,l));
      vec3 grey = vec3(dot(p,LUMA)), tone = p-grey; q += tone*own*.01;
      vec3 a = stay-vec3(dot(stay,LUMA)); vec2 u = vec2(dot(tone,vec3(1.,-.5,-.5)), dot(tone,vec3(0.,.8660,-.8660))), v = vec2(dot(a,vec3(1.,-.5,-.5)), dot(a,vec3(0.,.8660,-.8660)));
      float far = degrees(acos(clamp(dot(normalize(u+1e-5),normalize(v+1e-5)),-1.,1.))), near = (1.-smoothstep(wide*.6,wide*1.3,far))*smoothstep(.05,.2,length(u));
      q = mix(q, mix(p, clamp(p*1.15,0.,1.), l), near*keep*.01); return vec4(clamp(mix(p,q,power*.01),0.,1.)*c.a, c.a);`,
  },
  drift: {
    name: 'Color wobble', group: 'Color', about: 'Red, green and blue tremble apart.',
    set: { power: ['Strength', 35, 0, 100], speed },
    room: (get) => get('power') * 0.02,
    code: `float t = time*speed*.05; vec2 a = (vec2(noise(vec2(t,1.)),noise(vec2(t,2.)))-.5)*power*.04*unit/size, b = (vec2(noise(vec2(t,3.)),noise(vec2(t,4.)))-.5)*power*.04*unit/size;
      vec4 r = pick(at+a), g = pick(at), z = pick(at+b); return vec4(r.r,g.g,z.b,max(g.a,max(r.a,z.a)));`,
  },
  burn: {
    name: 'Burn away', group: 'Appear', about: 'Dissolves with a glowing edge. Animate "Gone" from 100 to 0 to let it appear.',
    set: { gone: ['Gone', 35, 0, 100, 0.5, '%'], grain: ['Size', 30, 2, 200], width: ['Glowing edge', 30, 0, 100] }, colors: { ink: ['Edge color', '#ff9a3d'] },
    code: `vec4 c = pick(at); float n = fbm(plane(at)*(160./grain))*.9+noise(at*size/max(1.,unit*.5))*.05, k = gone*.0112-.06; float s = smoothstep(k,k+.015,n), e = smoothstep(k+width*.0022+.001,k,n)*step(.001,width);
      return vec4(mix(c.rgb, min(ink*1.2,vec3(1.))*c.a, e), c.a)*s*step(gone,99.9);`,
  },
  bloom: {
    name: 'Ink in water', group: 'Appear', about: 'Spreads from a point like a drop of ink. Animate "Shown".',
    set: { shown: ['Shown', 55, 0, 100, 0.5, '%'], grain: ['Size', 45, 2, 200], soft: ['Soft edge', 12, 0, 100, 0.5, '%'], ...middle },
    code: `vec2 p = plane(at)-spot(x,y); vec2 q = p*(130./grain); float r = length(p)/1.05*.62+fbm(q+fbm(q*1.7)*1.4)*.52-.1, s = soft*.004+.002; return pick(at)*(shown > 99.9 ? 1. : smoothstep(0.,s,shown*.01*(1.08+s)-r));`,
  },
  wipe: {
    name: 'Wipe', group: 'Appear', about: 'Uncovers the picture along a line. Animate "Shown".',
    set: { shown: ['Shown', 60, 0, 100, 0.5, '%'], way: angle(), soft: ['Soft edge', 5, 0, 100, 0.5, '%'] },
    code: `float a = radians(way); vec2 d = vec2(cos(a),sin(a)); float reach_ = abs(d.x)*.5+abs(d.y)*.5, k = (dot(at-.5,d)+reach_)/(2.*reach_), s = soft*.01+.0005; return pick(at)*smoothstep(0.,s,shown*.01*(1.+s)-k);`,
  },
  clock: {
    name: 'Clock hand', group: 'Appear', about: 'Uncovers the picture around a point. Animate "Shown".',
    set: { shown: ['Shown', 60, 0, 100, 0.5, '%'], way: ['Starts at', 0, -36000, 36000, 1, '°'], soft: ['Soft edge', 0, 0, 100, 0.5, '%'], back: ['Backwards', 0, 0, 1, 1], ...middle },
    code: `vec2 p = plane(at)-spot(x,y); float f = fract((atan(p.x,-p.y)-radians(way))/6.283185), s = soft*.01+.0008; if(back > .5) f = 1.-f; return pick(at)*(shown > 99.95 ? 1. : smoothstep(0.,s,shown*.01*(1.+s)-f));`,
  },
  luma: {
    name: 'See-through by brightness', group: 'Appear', about: 'Dark or bright parts vanish, for smoke, fire and light on black.',
    set: { from: ['Dark up to', 10, 0, 100, 0.5, '%'], to: ['Fully there from', 40, 0, 100, 0.5, '%'], other: ['Bright parts instead', 0, 0, 1, 1] },
    code: `vec4 c = pick(at); float l = dot(plain(c),LUMA), k = smoothstep(min(from,to-.1)*.01, to*.01, l); return c*(other > .5 ? 1.-k : k);`,
  },
  slats: {
    name: 'Strips', group: 'Appear', about: 'Opens in strips, one after the other. Animate "Shown".',
    set: { shown: ['Shown', 60, 0, 100, 0.5, '%'], many: ['Strips', 12, 1, 80, 1], way: angle(), after: ['One after the other', 60, 0, 100, 1, '%'] },
    code: `float a = radians(way); vec2 d = vec2(cos(a),sin(a)); float r = abs(d.x)*.5+abs(d.y)*.5, k = (dot(at-.5,d)+r)/(2.*r)*many, n = floor(k)/max(1.,many-1.), w = after*.01; float u = clamp((shown*.01*(1.+w)-n*w),0.,1.); return pick(at)*step(fract(k),u-.0001);`,
  },
  ...EDITS,
}
/** Names that mean something else in the shader. */
const inShader = (key: string) => (['mix', 'round'].includes(key) ? key + '_' : key)
const nameOf = (id: string, key: string) => 'fx' + id[0].toUpperCase() + id.slice(1) + key[0].toUpperCase() + key.slice(1).replace(/_$/, '')
export const settingsOf = (id: string) => Object.keys(EFFECTS[id].set).map((k) => nameOf(id, k))
export const colorsOf = (id: string) => Object.entries(EFFECTS[id].colors ?? {}).map(([k, [label, def]]): [string, string, string] => [nameOf(id, k), label, def])

export const styleProps = (): Record<string, Prop> =>
  Object.fromEntries(Object.entries(EFFECTS).flatMap(([id, e]) => Object.entries(e.set).map(([k, [label, def, min, max, step = 1, unit = '']]) => [nameOf(id, k), { group: 'fx:' + id, label, def, min, max, step, unit }])))
export const styleStrings = (): Record<string, (v: string) => boolean> => ({
  /** The stack: ids from first to last. An exclamation mark switches one off. */
  fx: (v) => {
    const ids = v.split(',').map((id) => id.replace('!', ''))
    return v === '' || (ids.length <= 24 && new Set(ids).size === ids.length && ids.every((id) => Object.hasOwn(EFFECTS, id)))
  },
  ...Object.fromEntries(Object.keys(EFFECTS).flatMap((id) => colorsOf(id).map(([n]) => [n, (v: string) => v === '' || /^#[a-f0-9]{6}$/i.test(v)]))),
})
export const stackOf = (look: Look | null | undefined) => (look?.s?.fx ? look.s.fx.split(',').map((id) => ({ id: id.replace('!', ''), on: id[0] !== '!' })) : [])

/** One effect with its settings at a moment, ready for the graphics card. */
export interface Step { id: string; n: Record<string, number>; c: Record<string, string> }
export interface Stack { steps: Step[]; room: number }
export const stepOf = (id: string, look: Look | null | undefined, value: (name: string) => number): Step => ({
  id,
  n: Object.fromEntries(Object.keys(EFFECTS[id].set).map((k) => [inShader(k), value(nameOf(id, k))])),
  c: Object.fromEntries(Object.entries(EFFECTS[id].colors ?? {}).map(([k, [, def]]) => [k, look?.s?.[nameOf(id, k)] || def])),
})
export function stackAt(look: Look | null | undefined, value: (name: string) => number): Stack | undefined {
  if (!look?.s?.fx) return
  const steps: Step[] = []
  let room = 0
  for (const { id, on } of stackOf(look)) {
    if (!on || !EFFECTS[id] || EFFECTS[id].two) continue
    const e = EFFECTS[id], { n, c } = stepOf(id, look, value)
    for (const one of e.runs ? [`${id}~0~${e.mark}`] : e.passes ? e.passes.map((_, i) => `${id}~${i}~${e.mark}`) : [id]) steps.push({ id: one, n, c })
    room = Math.max(room, 0) + (e.room?.((k) => n[inShader(k)]) ?? 0)
  }
  return steps.length ? { steps, room } : undefined
}
/** One effect with some settings of its own and the usual ones for the rest. */
export const only = (id: string, own: Record<string, number>, colors: Record<string, string> = {}): Stack => ({
  steps: [{
    id,
    n: Object.fromEntries(Object.entries(EFFECTS[id].set).map(([k, s]) => [inShader(k), own[k] ?? s[1]])),
    c: Object.fromEntries(Object.entries(EFFECTS[id].colors ?? {}).map(([k, [, def]]) => [k, colors[k] ?? def])),
  }],
  room: 0,
})
export const sourceOf = (step: string) => {
  const [id, part] = step.split('~'), e = EFFECTS[id]
  return `${Object.keys(e.set).map((k) => `uniform float ${inShader(k)};`).join('')}${Object.keys(e.colors ?? {}).map((k) => `uniform vec3 ${k};`).join('')}${e.lib ?? ''}
vec4 run(vec2 at){ ${part ? e.passes![+part] : e.code} }
void main(){ o = run(uv); }`
}
