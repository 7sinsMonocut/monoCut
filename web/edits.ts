// What fast anime edits are made of: shakes that hit on a cut, light on edges, burning and torn
// pictures. The effects join the others in stylize.ts. SHAKES and FINISHES are ready settings for them.
import type { Look } from './look'
import type { Effect, Setting } from './stylize'

const speed: Setting = ['Speed', 100, 0, 400, 1, '%'],
  mix: Setting = ['Strength', 100, 0, 100, 1, '%'],
  angle = (def = 0): Setting => ['Angle', def, -360, 360, 1, '°'],
  calm = (def: number): Setting => ['Dies after (0 stays)', def, 0, 20, 0.01, 's'],
  middle: Record<string, Setting> = { x: ['Center X', 50, -50, 150, 0.5, '%'], y: ['Center Y', 50, -50, 150, 0.5, '%'] }
/** From 1 down to 0 after the start of the item, or 1 all the time. */
const dying = '(calm > .005 ? exp(-since*3./calm) : 1.)'

export const EDITS: Record<string, Effect> = {
  hit: {
    name: 'Hit shake', group: 'Distort', about: 'The picture is thrown at the start of the clip, swings back and drifts on. Ready ones are under "Shakes".',
    set: {
      power: ['Strength', 100, 0, 400, 1, '%'], x: ['Throw sideways', 5, -100, 100, 0.1, '%'], y: ['Throw down', 5, -100, 100, 0.1, '%'], turn: ['Twist', 11, -360, 360, 0.1, '°'], calm: ['Throw dies after', 0.18, 0.01, 5, 0.01, 's'],
      zoom: ['Punch in', 0, -90, 400, 1, '%'], slow: ['Punch dies after', 0.4, 0.01, 5, 0.01, 's'], glide: ['Drifts on', 100, -400, 400, 1, '%'],
      swayX: ['Sway sideways', 0, -100, 100, 0.1, '%'], swayY: ['Sway up and down', 0, -100, 100, 0.1, '%'], swayZ: ['Sway in size', 0, -90, 90, 0.1, '%'], swayT: ['Sway in turning', 0, -180, 180, 0.1, '°'], rate: ['Sways per second', 3, 0, 30, 0.1], rest: ['Sway dies after', 0.5, 0.01, 20, 0.01, 's'],
      blur: ['Motion blur', 70, 0, 400, 1, '%'], split: ['Colors run after each other', 0, 0, 200, 1, 'ms'], flash: ['Flash', 0, 0, 100, 1, '%'], flicker: ['Flickering light', 0, 0, 100, 1, '%'], black: ['A black frame', 0, 0, 1, 1],
      leave: ['Pulls away before the end', 0, 0, 300, 1, '%'], every: ['Again every (0 once)', 0, 0, 60, 0.001, 's'],
    },
    // Where the picture is at a moment after the hit: x, y, size, turn.
    lib: `vec4 pose(float s){ s = max(s,0.); float a = exp(-s*3./calm), z = exp(-s*3./slow), w = cos(6.28318*rate*s)*exp(-s*3./rest), d = (1.-exp(-s*3.))*glide*.01;
        return vec4((vec2(x,y)*a+vec2(swayX,swayY)*w-vec2(1.9,2.6)*d)*power*.0001, max(.05,1.+(zoom*z+swayZ*w)*power*.0001), radians((turn*a+swayT*w-4.6*d)*power*.01)); }
      vec2 go(vec2 at, float s, float end){ vec4 m = pose(s); float u = pow(clamp(1.-end/.17,0.,1.),2.5)*leave*.01; m.y -= .08*u; m.z *= max(.1,1.-.06*u); return paper(rot(-m.w)*(plane(at)-m.xy)/m.z); }`,
    code: `float s = every > .001 ? mod(since,every) : since, end = every > .001 ? min(every-s,left) : left, j = hash(at*size); vec4 c = vec4(0.);
      for(int i=0;i<16;i++){ float h = (float(i)+j)/16.*blur*.00042; vec4 k = pick(go(at,s+h,end-h));
        if(split > .1){ vec4 g = pick(go(at,s+h+split*.001,end-h)), b = pick(go(at,s+h+split*.002,end-h)); k = vec4(k.r,g.g,b.b,max(k.a,max(g.a,b.a))); } c += k; }
      c /= 16.; c.rgb *= 1.+flicker*.018*(hash(vec2(floor(s*30.),3.))-.5)*exp(-s*5.); float f = flash*.01*exp(-s*22.); c.rgb = mix(min(c.rgb*(1.+f*2.),vec3(c.a)), vec3(c.a), f);
      if(black > .5 && s > .06 && s < .1) c.rgb = vec3(0.); return c;`,
  },
  splash: {
    name: 'Liquid hit', group: 'Distort', about: 'The picture is stirred like water at the start and settles, with colors running apart.',
    set: { power: ['Strength', 60, 0, 300, 1, '%'], calm: calm(0.7), grain: ['Wave size', 40, 5, 300, 1, '%'], split: ['Colors run apart', 60, 0, 300, 1, '%'], speed },
    code: `float a = power*.01*${dying}, t = since*speed*.022; vec2 p = plane(at)*(190./grain), f = vec2(noise(p+vec2(t,0.)),noise(p+vec2(5.3,-t)))+.5*vec2(noise(p*2.1+vec2(7.,t)),noise(p*2.1+vec2(-t,3.)))-.75;
      f *= a*.2; float q = split*.0045; vec4 r = pick(at+f), g = pick(at+f*(1.+q)), b = pick(at+f*(1.+q*2.)); return vec4(r.r,g.g,b.b,max(r.a,max(g.a,b.a)));`,
  },
  cutlines: {
    name: 'Small glitches', group: 'Distort', about: 'Thin strips jump sideways for a moment and take on a color.',
    set: { power: ['How often', 55, 0, 100, 1, '%'], many: ['Strips', 10, 1, 24, 1], thick: ['Height', 1.8, 0.1, 20, 0.1, '%'], shift: ['Jump', 9, 0, 100, 0.5, '%'], tint: ['Color', 60, 0, 100, 1, '%'], speed }, colors: { ink: ['Color', '#ff7a2a'], other: ['Second color', '#36d8ff'] },
    code: `float t = floor(time*speed*.14), hit = -1.; vec2 to = at; for(int i=0;i<24;i++){ float f = float(i); if(f >= many) break; if(hash(vec2(f+9.,t)) > power*.01) continue; float y = hash(vec2(f,t)), x = hash(vec2(f+3.,t))*1.1-.2, len = .08+.5*hash(vec2(f+5.,t)), high = (.15+hash(vec2(f+7.,t)))*thick*.005;
        if(abs(at.y-y) < high && at.x > x && at.x < x+len){ to.x = at.x+(hash(vec2(f+11.,t))-.5)*shift*.02; hit = f; } }
      vec4 c = pick(to); if(hit < 0.) return c; vec3 v = hash(vec2(hit+13.,t)) > .35 ? ink : other; return vec4(mix(c.rgb, v*c.a*max(.25,dot(plain(c),LUMA)*1.3), tint*.01), c.a);`,
  },
  around: {
    name: 'Sharp in the middle', group: 'Blur', about: 'The edges of the frame blur and their colors run apart, so the eye stays on the face.',
    set: { power: ['Blur', 2.6, 0, 20, 0.1, '%'], clear: ['Sharp middle', 20, 0, 150, 0.5, '%'], split: ['Colors run apart', 100, 0, 400, 1, '%'], ...middle },
    code: `vec2 p = plane(at)-spot(x,y); float r = length(p), b = smoothstep(clear*.01,clear*.01+.55,r)*power; vec2 d = p/max(r,1e-4)*size.y/size; vec3 s = vec3(0.), w = vec3(0.); float a = 0., j = hash(at*size);
      for(int i=0;i<56;i++){ float q = float(i)*2.39996+j*6.2832, u = fract(float(i)*.61803+j); vec4 k = pick(at+vec2(cos(q),sin(q))*sqrt((float(i)+.5)/56.)*b*unit/size+d*(u*2.-1.)*b*split*.00008);
        vec3 v = max(vec3(0.),1.-abs(vec3(u*2.,u*2.-1.,u*2.-2.)))+.02; s += k.rgb*v; w += v; a += k.a; } a /= 36.; return vec4(min(s/w,vec3(a)),a);`,
  },
  spectrum: {
    name: 'Rainbow edges', group: 'Light', about: 'Light in all colors runs along the lines of the picture.',
    set: { power: ['Brightness', 130, 0, 400, 1, '%'], reach: ['Glow', 2.4, 0, 15, 0.1, '%'], width: ['Line width', 0.16, 0.02, 2, 0.01, '%'], part: ['How much lights up', 60, 0, 100, 1, '%'], spread: ['Colors at once', 70, 0, 400, 1, '%'], dim: ['Darken the rest', 35, 0, 100, 1, '%'], speed },
    code: `vec4 c = pick(at); vec2 p = plane(at), e = max(vec2(1.),vec2(width*unit))/size; float t = time*speed*.01, on = smoothstep(.95-part*.01,1.25-part*.01,noise(p*2.4+vec2(t*1.1,-t*.8))+.12), g = 0., w = 0., j = hash(at*size)*6.2832;
      if(on > .005){ for(int i=0;i<22;i++){ float k = sqrt((float(i)+.5)/22.), q = float(i)*2.39996+j, m = exp(-k*k*3.); g += smoothstep(.2,.7,edge(at+vec2(cos(q),sin(q))*k*reach*unit/size,e))*m; w += m; } g = g/w*1.7+smoothstep(.2,.7,edge(at,e))*.9; }
      float h = (p.x+p.y*.6)*spread*.012+t*.22+noise(p*1.6)*.5; vec3 ink = clamp(abs(fract(h+vec3(0.,.6667,.3333))*6.-3.)-1.,0.,1.); g *= on*power*.01; return lit(vec4(c.rgb*(1.-dim*.01),c.a), ink*g+g*g*.18);`,
  },
  cinders: {
    name: 'Burning sparks', group: 'Light', about: 'Glowing veins and sparks drift over the picture as if it were burning.',
    set: { power: ['Brightness', 170, 0, 400, 1, '%'], grain: ['Size', 62, 5, 200, 1, '%'], many: ['Amount', 50, 0, 100, 1, '%'], dim: ['Darken the picture', 25, 0, 100, 1, '%'], speed }, colors: { ink: ['Color', '#ff6a1f'], hot: ['Hottest', '#ffe2b0'] },
    code: `vec4 c = pick(at); vec2 p = plane(at)*(100./grain); float t = time*speed*.01; vec2 q = p+vec2(t*.06,t*.12); float f = fbm(q+fbm(q*1.7+t*.05)*1.4), near = abs(f-.5), vein = exp(-near*90.), wide = exp(-near*mix(40.,9.,many*.01)), s = 0.;
      for(int i=0;i<3;i++){ vec2 g = q*(13.+float(i)*11.)+float(i)*7.3, n = floor(g); float h = hash(n), d = length(fract(g)-.5-(vec2(hash(n+3.),hash(n+8.))-.5)*.6); s += (smoothstep(.2,.0,d)+exp(-d*9.)*.35)*step(h,.62)*(.45+.55*sin(t*7.*(h+.3)+h*90.)); }
      float k = (vein*.35*smoothstep(.3,.7,fbm(q*2.+4.))+s*wide*1.15)*power*.01; return lit(vec4(c.rgb*(1.-dim*.01),c.a), ink*k+hot*k*k*.45);`,
  },
  overlight: {
    name: 'Too much light', group: 'Light', about: 'The picture burns out in light at the start and comes back, like looking into the sun.',
    set: { power: ['Strength', 110, 0, 400, 1, '%'], calm: calm(0.6), reach: ['Glow', 16, 0, 60, 0.5, '%'], split: ['Colors run apart', 40, 0, 300, 1, '%'] }, colors: { ink: ['Light', '#ffd9a6'] },
    code: `float a = power*.01*${dying}; vec4 c = pick(at); vec2 d = (at-.5)*a*split*.0004; vec3 q = vec3(plain(pick(at-d)).r,plain(c).g,plain(pick(at+d)).b), s = vec3(0.); float w = 0., j = hash(at*size)*6.2832;
      for(int i=0;i<40;i++){ float k = sqrt((float(i)+.5)/40.), g = exp(-k*k*2.4), h = float(i)*2.39996+j; s += max(plain(pick(at+vec2(cos(h),sin(h))*k*reach*unit/size))-.3,0.)*g; w += g; }
      vec3 z = q*(1.+a*.9)+s/w*ink*a*2.2; return vec4(min(z,1.)*c.a, c.a);`,
  },
  dotshade: {
    name: 'Dotted shadows', group: 'Style', about: 'Black and white, with the half-dark parts made of dots.',
    set: { grain: ['Dot size', 1.5, 0.3, 10, 0.05, '%'], level: ['White from', 52, 1, 100, 0.5, '%'], low: ['Dots from', 9, 0, 99, 0.5, '%'], way: angle(24), mix }, colors: { ink: ['Dark', '#050507'], paper_: ['Light', '#ffffff'] },
    code: `vec4 c = pick(at); vec3 v = plain(c); float l = dot(v,LUMA), s = grain*unit, a = low*.01, b = max(level*.01,a+.01); vec2 q = rot(radians(way))*(at*size)/s, m = rot(-radians(way))*((floor(q)+.5)*s)/size;
      float r = .52*sqrt(clamp((dot(plain(pick(m)),LUMA)-a)/(b-a),0.,1.)), k = smoothstep(r+.8/s,r-.8/s,length(fract(q)-.5))*step(.03,r)*smoothstep(a*.5,a+.02,l); k = max(k,smoothstep(b-.012,b+.012,l));
      return vec4(mix(v,mix(ink,paper_,k),mix_*.01)*c.a, c.a);`,
  },
  trace: {
    name: 'Lines of light', group: 'Style', about: 'Only thin glowing lines are left, and a beam of light passes over them.',
    set: { power: ['Brightness', 140, 0, 400, 1, '%'], width: ['Line width', 0.14, 0.02, 2, 0.01, '%'], rest: ['Lines without the beam', 45, 0, 100, 1, '%'], band: ['Beam width', 24, 1, 200, 1, '%'], rate: ['Beams per second', 0.8, 0, 10, 0.05], way: angle(20), own: ['Its own colors', 45, 0, 100, 1, '%'], keep: ['Keep the picture', 0, 0, 100, 1, '%'] }, colors: { ink: ['Light', '#ffd7a4'] },
    code: `vec4 c = pick(at); vec2 p = plane(at), e = max(vec2(1.),vec2(width*unit))/size; float g = smoothstep(.1,.45,edge(at,e)), far = (dot(p,vec2(cos(radians(way)),sin(radians(way))))-mix(-1.25,1.25,fract(since*rate+.18)))/(band*.01), b = exp(-far*far), s = 0., w = 0., j = hash(at*size)*6.2832;
      if(b > .01) for(int i=0;i<24;i++){ float k = sqrt((float(i)+.5)/24.), q = float(i)*2.39996+j, m = exp(-k*k*2.5); s += smoothstep(.1,.45,edge(at+vec2(cos(q),sin(q))*k*2.6*unit/size,e))*m; w += m; }
      vec3 v = plain(c), z = mix(ink, clamp(v*1.5+.15,0.,1.), own*.01); z = z*(g*(rest*.01+b)+(w > 0. ? s/w : 0.)*b*1.3)*power*.01+v*(keep*.01); return vec4(min(z,1.)*c.a, c.a);`,
  },
  double: {
    name: 'Colored double', group: 'Color', about: 'A shifted copy glows in one color behind a gray picture.',
    set: { power: ['Strength', 110, 0, 400, 1, '%'], far: ['Distance', 1.5, 0, 30, 0.1, '%'], way: angle(200), soft: ['Softness', 0.4, 0, 10, 0.1, '%'], gray: ['Take the color away', 100, 0, 100, 1, '%'] }, colors: { ink: ['Color', '#ff2414'] },
    code: `vec4 c = pick(at); vec3 q = plain(c); float l = dot(q,LUMA), s = 0., j = hash(at*size)*6.2832; vec2 d = vec2(cos(radians(way)),sin(radians(way)))*far*unit/size;
      for(int i=0;i<12;i++){ float h = float(i)*2.39996+j; s += dot(plain(pick(at-d+vec2(cos(h),sin(h))*sqrt((float(i)+.5)/12.)*soft*unit/size)),LUMA); }
      vec3 z = mix(q,vec3(l),gray*.01)+ink*max(0.,s/12.-l-.02)*power*.016; return vec4(clamp(z,0.,1.)*c.a, c.a);`,
  },
  oil: {
    name: 'Oil film', group: 'Color', about: 'Colors like oil on water flow through the picture and follow its light.',
    set: { mix, bands: ['Colors by brightness', 120, 0, 600, 1, '%'], grain: ['Size', 70, 5, 400, 1, '%'], speed },
    code: `vec4 c = pick(at); vec3 q = plain(c); float l = dot(q,LUMA), t = time*speed*.01; vec2 p = plane(at)*(100./grain); float h = l*bands*.01+fbm(p+vec2(t*.12,-t*.07))*1.5+t*.12; vec3 z = (.66+.36*cos(6.28318*(h+vec3(0.,.33,.67))))*smoothstep(.02,.42,l);
      z = mix(z, vec3(1.), smoothstep(.7,1.,l)*.75); return vec4(mix(q,z,mix_*.01)*c.a, c.a);`,
  },
  underworld: {
    name: 'Clouds in the dark', group: 'Color', about: 'The dark parts open up and colored clouds move in them.',
    set: { power: ['Strength', 95, 0, 100, 1, '%'], level: ['Dark up to', 15, 0, 100, 0.5, '%'], soft: ['Softness', 9, 0.5, 100, 0.5, '%'], grain: ['Cloud size', 55, 5, 400, 1, '%'], speed }, colors: { ink: ['Clouds', '#d3150d'], deep: ['Behind them', '#1a0203'] },
    code: `vec4 c = pick(at); vec3 q = plain(c); float l = dot(q,LUMA)*.6, j = hash(at*size)*6.2832, t = time*speed*.01; for(int i=0;i<12;i++){ float h = float(i)*2.39996+j; l += dot(plain(pick(at+vec2(cos(h),sin(h))*sqrt((float(i)+.5)/12.)*.7*unit/size)),LUMA)*.0333; }
      vec2 p = plane(at)*(100./grain); float n = fbm(p+vec2(t*.22,t*.05)+fbm(p*1.6-t*.12)*1.1), m = 1.-smoothstep(level*.01-soft*.01,level*.01+soft*.01,l); return vec4(mix(q,mix(deep,ink,smoothstep(.45,.85,n)),m*power*.01)*c.a, c.a);`,
  },
  torn: {
    name: 'Torn open', group: 'Appear', about: 'The picture tears in from one side in ragged strips. Animate "Shown".',
    set: { shown: ['Shown', 60, 0, 100, 0.5, '%'], way: angle(), rough: ['Ragged', 55, 0, 100, 1, '%'], smear: ['Pulled along', 60, 0, 200, 1, '%'], soft: ['Soft edge', 1, 0, 100, 0.5, '%'] },
    code: `if(shown > 99.95) return pick(at); float a = radians(way); vec2 d = vec2(cos(a),sin(a)); float r = abs(d.x)*.5+abs(d.y)*.5, k = (dot(at-.5,d)+r)/(2.*r), s = dot(at-.5,vec2(-d.y,d.x)), w = rough*.007;
      float n = clamp((noise(vec2(s*8.,3.))-.5)*1.3+(noise(vec2(s*31.,7.))-.5)*.7+(fbm(plane(at)*vec2(3.,9.)+4.)-.5)*.6,-1.,1.), gap = shown*.01*(1.+w*2.1)-w*1.05+n*w-k;
      float near = exp(-max(gap,0.)*11.)*smear*.01*smoothstep(1.,.8,shown*.01); return pick(at-d*near*.2*(.3+noise(vec2(s*70.,1.))))*smoothstep(0.,soft*.01+.002,gap);`,
  },
}

type Ready = [name: string, about: string, look: Look]
/** An effect with settings of its own: `at('hit', { turn: 11 })` gives `{ fxHitTurn: 11 }`. */
const at = <T>(id: string, own: Record<string, T>) => Object.fromEntries(Object.entries(own).map(([k, v]) => ['fx' + id[0].toUpperCase() + id.slice(1) + k[0].toUpperCase() + k.slice(1), v]))
const shake = (name: string, about: string, own: Record<string, number>): Ready => [name, about, { v: at('hit', own), s: { fx: 'hit' } }]
const still = { x: 0, y: 0, turn: 0, glide: 0 }
export const SHAKES: Ready[] = [
  shake('Twist', 'Turns in and drifts on', {}),
  shake('Twist and flicker', 'The light is unsteady for a moment', { flicker: 70 }),
  shake('Thrown down', 'A hard throw with a flash', { x: 6, y: 17, turn: 9, zoom: 14, slow: 0.12, flash: 45 }),
  shake('Twist in colors', 'Red, green and blue arrive one after the other', { split: 28 }),
  shake('Spring', 'Too small, too large, and still', { swayZ: -19, rate: 5, rest: 0.42 }),
  shake('Bounce', 'Comes down and bounces', { swayY: 7, rate: 3.6, rest: 0.55 }),
  shake('Twist and punch', 'Turns in from up close', { y: 9, turn: 10, zoom: 45, slow: 0.4 }),
  shake('Side slam', 'Slides in from the side with a flash', { ...still, x: -7, calm: 0.3, swayZ: 20, rate: 4.6, rest: 0.3, flash: 40, leave: 100 }),
  shake('Rocking', 'Rocks from side to side like a boat', { ...still, y: 13, calm: 0.06, swayX: -4.5, swayT: 3, rate: 2.5, rest: 0.95, leave: 100 }),
  shake('Zoom punch', 'Starts very close and pulls back', { ...still, y: 18, calm: 0.06, zoom: 42, slow: 0.62, swayX: -2.6, swayT: -4, rate: 2, rest: 1, leave: 100 }),
  shake('Zoom and bounce', 'Pulls back while it bounces', { ...still, y: 13, calm: 0.06, zoom: 34, slow: 0.45, swayX: 2.6, swayY: -5, rate: 3, rest: 0.75, leave: 100 }),
  shake('Jolt', 'One hard knock, then quiet', { ...still, y: 27, calm: 0.06, zoom: 45, slow: 0.06, swayX: 7, rate: 3.2, rest: 0.4, leave: 100 }),
  shake('Quiver', 'A knock that trembles in size', { ...still, y: 27, calm: 0.06, zoom: 45, slow: 0.06, swayZ: -6, rate: 7.5, rest: 0.55, leave: 100 }),
  shake('Flash cut', 'Flash, one black frame, flickering light', { ...still, x: -9, calm: 0.5, zoom: 20, slow: 0.3, flash: 55, flicker: 80, black: 1, leave: 100 }),
]
const finish = (name: string, about: string, fx: string, v: Record<string, number>, s: Record<string, string> = {}): Ready => [name, about, { v, s: { fx, ...s } }]
export const FINISHES: Ready[] = [
  finish('Only the eyes', 'Everything goes dark except what shines, in an unsteady light', 'ember,flicker', { ...at('ember', { power: 84, reach: 80, level: 82, bloom: 150 }), ...at('flicker', { power: 24, speed: 160 }) }),
  finish('On fire', 'Black, red, orange, yellow and white', 'world', at('world', { power: 100, deep: 60, lift: 6, own: 0 }), at('world', { dark: '#0c0b0c', mid: '#d61a05', light: '#ffb21f', white: '#ffffff' })),
  finish('Pale light', 'Two pale colors wander over a grayer picture', 'stay,wash', { ...at('stay', { power: 55, near: 0, soft: 0 }), ...at('wash', { mix: 62, way: 40, turn: 45 }) }, at('wash', { ink: '#ff9a5c', other: '#6f8dff' })),
  finish('Gray negative', 'For single hits and flashes', 'duotone', at('duotone', { mix: 100 }), at('duotone', { dark: '#ffffff', light: '#000000' })),
  finish('Ink black', 'Plain black and white', 'duotone', at('duotone', { mix: 100, level: 54 }), at('duotone', { dark: '#000000', light: '#ffffff' })),
  finish('Blue television', 'An old curved screen in blue light', 'duotone,crt', { ...at('duotone', { mix: 82, level: 56 }), ...at('crt', { lines: 75, curve: 60, dots: 20, bar: 45 }) }, at('duotone', { dark: '#05030d', light: '#9a90ff' })),
]
