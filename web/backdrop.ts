// Moving backgrounds drawn from numbers: sky, weather, patterns, light. They need no files, never
// repeat and fit any size. To add one, write one entry in BACKDROPS.
import type { Layer } from './layers'
import { rgb, text, value, type Look } from './look'
import { OVERLAYS } from './overlays'
import { shade } from './shade'

export interface Backdrop {
  name: string
  group: 'Sky and weather' | 'Light and color' | 'Pattern' | 'Anime' | 'Texture' | 'Overlay'
  /** Behind, first and second color. */
  colors: [string, string, string]
  /** Lies over other pictures at first, without its own background. */
  over?: boolean
  v?: Record<string, number>
  /** Body of `vec4 scene(vec2 p, vec2 at)`. `p` is centered and one frame height tall before Size.
   * `t` runs in seconds times Speed, `many` is 1 at the usual amount, `soft` runs from 0 to 1.
   * It returns light and how much it covers, premultiplied. */
  code: string
}
/** Falling things in layers of cells. `body` sets \`hit\` from \`q\` (inside the cell), \`r\` (its random numbers) and \`z\` (0 far, 1 near). */
const fall = (layers: number, way: string, cells: string, body: string) => `vec4 s = vec4(0.);
  for(int i=0;i<${layers};i++){ float z = (float(i)+1.)/${layers}.; vec2 g = p*${cells}/mix(.35,1.,z) + ${way}*t*mix(.4,1.,z) + float(i)*13.7; g.y += hash(vec2(floor(g.x),float(i)+seed))*9.;
    vec2 n = floor(g); vec4 r = vec4(hash(n+seed), hash(n+seed+31.), hash(n+seed+57.), hash(n+seed+93.)); if(r.w > .55*many) continue; vec2 q = fract(g)-.5; vec4 hit = vec4(0.); ${body} s = hit+s*(1.-hit.a); }
  return s;`

export const BACKDROPS: Record<string, Backdrop> = {
  flow: {
    name: 'Flowing colors', group: 'Light and color', colors: ['#12082b', '#ff4d8d', '#4d7bff'],
    code: `vec2 q = vec2(fbm(p+t*.05), fbm(p+vec2(5.2,1.3)-t*.04)); float a = fbm(p+q*1.8+t*.03), b = fbm(p*1.2-q*1.6+9.); vec3 c = mix(back,one,smoothstep(.3,.72,a)*min(1.,many)); c = mix(c,two,smoothstep(.38,.75,b)*min(1.,many)*.9); return vec4(c,1.);`,
  },
  aurora: {
    name: 'Northern lights', group: 'Sky and weather', colors: ['#040a18', '#37ffa8', '#7a5cff'],
    code: `vec3 c = vec3(0.); float cover = 0.; for(int i=0;i<4;i++){ float f = float(i); float y = p.y+.12+f*.05+(fbm(vec2(p.x*1.1+t*.05+f*3.,f))-.5)*.75; float band = exp(-max(y,0.)*22.)*exp(min(y,0.)*mix(4.5,2.5,soft));
      float stripes = .45+.55*noise(vec2(p.x*22.+f*9.+t*.4+y*2.,t*.25)); float k = band*stripes*.62*many; c += mix(one,two,clamp(-y*1.8+f*.12,0.,1.))*k; cover += k; }
      float star = step(.9975,hash(floor(p*260.)))*.5*smoothstep(.3,-.4,p.y); return vec4(c+star,clamp(cover,0.,1.));`,
  },
  nebula: {
    name: 'Nebula', group: 'Sky and weather', colors: ['#03030a', '#8a4dff', '#ff7a5c'],
    code: `vec2 q = p*1.3; float a = fbm(q+vec2(t*.02,0.)+fbm(q*2.-t*.01)), b = fbm(q*1.7+9.-t*.015); vec3 c = one*pow(smoothstep(.35,.95,a),1.6)*1.5*many + two*pow(smoothstep(.45,.95,b),2.)*1.4*many; float k = clamp(max(c.r,max(c.g,c.b)),0.,1.);
      for(int i=0;i<3;i++){ vec2 g = p*(26.+float(i)*22.)+float(i)*7.+t*.02*float(i+1), n = floor(g); float h = hash(n+seed); vec2 m = vec2(hash(n+3.),hash(n+8.))*.6-.3; float d = length(fract(g)-.5-m); c += step(.8,h)*smoothstep(.09,.0,d)*(.5+.5*sin(t*2.+h*60.)); } return vec4(min(c,1.),k);`,
  },
  stars: {
    name: 'Night sky', group: 'Sky and weather', colors: ['#050914', '#ffffff', '#1d3a6b'],
    code: `vec3 c = two*smoothstep(-.4,.7,p.y+fbm(p*2.)*.3)*.8; float k = smoothstep(-.4,.7,p.y); for(int i=0;i<4;i++){ vec2 g = p*(14.+float(i)*13.)+vec2(t*.03,0.)+float(i)*11., n = floor(g); float h = hash(n+seed); vec2 m = vec2(hash(n+3.),hash(n+8.))*.7-.35; float d = length(fract(g)-.5-m);
      float s = step(1.-.32*many,h)*(smoothstep(.07,.0,d)+.25*exp(-d*14.))*(.55+.45*sin(t*(1.+h*3.)+h*80.)); c += one*s; k += s; } return vec4(min(c,1.),clamp(k,0.,1.));`,
  },
  warp: {
    name: 'Star flight', group: 'Sky and weather', colors: ['#02030a', '#ffffff', '#6aa8ff'],
    code: `vec3 c = vec3(0.); float a = atan(p.y,p.x), r = length(p)+.0001; for(int i=0;i<4;i++){ float f = float(i), n = floor(a*(34.+f*17.)+f*5.), h = hash(vec2(n,f+seed)); if(h > .5*many) continue; float u = fract(h*17.+t*(.25+h*.5)+f*.25), at_ = u*u*1.3; float len = (.03+.22*u)*(1.+soft*2.);
      float d = smoothstep(at_-len,at_,r)*step(r,at_), w = smoothstep(.5,.1,abs(fract(a*(34.+f*17.)+f*5.)-.5)); c += mix(two,one,u)*d*w*u*1.4; } return vec4(min(c,1.),clamp(max(c.r,max(c.g,c.b)),0.,1.));`,
  },
  clouds: {
    name: 'Clouds', group: 'Sky and weather', colors: ['#3f7fd6', '#ffffff', '#b9cbe6'],
    code: `vec2 q = p*vec2(1.2,2.); q.x += t*.06; float n = fbm(q+fbm(q*1.5+t*.02)*.8), k = smoothstep(.62-.2*many, .62-.2*many+mix(.1,.5,soft), n); float s = smoothstep(.2,.9,fbm(q*1.6+vec2(.12,.2))); return vec4(mix(two,one,s)*k,k);`,
  },
  fog: {
    name: 'Fog', group: 'Sky and weather', colors: ['#1c222c', '#cfd8e6', '#8a97ad'], over: true,
    code: `vec2 q = p*vec2(.9,1.7); float n = fbm(q+vec2(t*.09,0.)+fbm(q*1.4-t*.03)); float k = smoothstep(.25,.95,n)*.85*many; k = min(k,1.); return vec4(mix(two,one,n)*k,k);`,
  },
  rain: {
    name: 'Rain', group: 'Sky and weather', colors: ['#0d141f', '#cfe2ff', '#6f8fb8'], over: true, v: { sceneTurn: 8 },
    code: fall(5, 'vec2(0.,-3.6)', 'vec2(26.,2.6)', `float w = smoothstep(.16,.02,abs(q.x-(r.x-.5)*.5)), l = smoothstep(-.42,.1,q.y)*smoothstep(.46,.4,q.y); float k = w*l*mix(.15,.7,z*z); hit = vec4(mix(two,one,z)*k,k);`),
  },
  snow: {
    name: 'Snow', group: 'Sky and weather', colors: ['#16233a', '#ffffff', '#c9d8ee'], over: true,
    code: fall(6, 'vec2(.12,-.55)', 'vec2(7.)', `q += vec2(sin(t*.9+r.x*40.)*.16,(r.y-.5)*.4); q.x += (r.x-.5)*.3; float d = length(q), e = (.05+.07*r.z)*mix(.7,1.2,z); float k = smoothstep(e,e*mix(.7,.05,max(soft,1.-z)),d)*mix(.35,.95,z); hit = vec4(mix(two,one,z)*k,k);`),
  },
  petals: {
    name: 'Cherry petals', group: 'Anime', colors: ['#f7d9e3', '#ffb3cc', '#ff7fa8'], over: true,
    code: fall(5, 'vec2(-.45,-.42)', 'vec2(3.6)', `q += vec2(sin(t*.8+r.x*40.)*.14,cos(t*.6+r.y*30.)*.1); q = rot(r.x*6.28+t*(r.y-.5)*2.4)*q; q.y /= .35+.65*abs(cos(t*1.1*(.5+r.z)+r.z*20.)); float d = length(vec2(q.x*1.7,q.y)); float e = .17*(1.-.28*smoothstep(-.05,.18,q.y)*smoothstep(.05,0.,abs(q.x)));
      float k = smoothstep(e,e*mix(.88,.3,max(soft,abs(z-.7))),d); hit = vec4(mix(one,two,smoothstep(-.16,.16,q.y)*.7+.3*r.w)*k,k)*mix(.55,1.,z);`),
  },
  leaves: {
    name: 'Autumn leaves', group: 'Anime', colors: ['#5b3a24', '#ff9b3d', '#c4381f'], over: true,
    code: fall(5, 'vec2(-.3,-.5)', 'vec2(3.)', `q += vec2(sin(t*.7+r.x*40.)*.16,0.); q = rot(r.x*6.28+t*(r.y-.5)*2.)*q; q.x /= .3+.7*abs(cos(t*.9*(.5+r.z)+r.z*20.)); float w = .1*(1.-pow(abs(q.y)/.24,1.7)); float k = smoothstep(mix(.012,.06,max(soft,abs(z-.7))),0.,abs(q.x)-w)*step(abs(q.y),.24); vec3 c = mix(one,two,r.w*1.7); c *= 1.-.3*smoothstep(.012,0.,abs(q.x)); hit = vec4(c*k,k)*mix(.6,1.,z);`),
  },
  embers: {
    name: 'Sparks', group: 'Light and color', colors: ['#140604', '#ffb35c', '#ff4a1c'], over: true,
    code: fall(5, 'vec2(.1,.75)', 'vec2(8.)', `q += vec2(sin(t*2.+r.x*40.)*.2,(r.y-.5)*.4); float d = length(q*vec2(1.,.6)); float b = .6+.4*sin(t*9.*(.4+r.y)+r.z*50.); float k = (smoothstep(.06,.01,d)+exp(-d*13.)*.55)*b*mix(.4,1.,z); hit = vec4(min(mix(two,one,clamp(1.-d*7.,0.,1.))*k,1.),clamp(k,0.,1.));`),
  },
  bokeh: {
    name: 'Soft lights', group: 'Light and color', colors: ['#150d1f', '#ffc27a', '#ff6fae'],
    code: `vec4 s = vec4(0.); for(int i=0;i<5;i++){ float f = float(i); vec2 g = p*(1.7+f*.75)+vec2(t*.03*(f+1.)*.5,-t*.05)+f*7.3, n = floor(g); for(int a=-1;a<=1;a++) for(int b=-1;b<=1;b++){ vec2 m = n+vec2(float(a),float(b)); float h = hash(m+f*17.+seed); if(h > .42*many) continue; vec2 c = m+.5+(vec2(hash(m+3.),hash(m+9.))-.5)*.8; float d = length(g-c), e = .22+.3*hash(m+5.);
      float k = smoothstep(e,e-mix(.03,.35,soft),d)*(.55+.45*smoothstep(e*.55,e,d))*(.16+.16*sin(t*.8+h*90.)); s.rgb += mix(one,two,hash(m+21.))*k; s.a += k; } } return vec4(min(s.rgb,1.),min(s.a,1.));`,
  },
  bubbles: {
    name: 'Bubbles', group: 'Light and color', colors: ['#0b3a5c', '#d8f3ff', '#6cc7f0'],
    code: fall(5, 'vec2(0.,.35)', 'vec2(3.4)', `q += vec2(sin(t+r.x*40.)*.1,(r.y-.5)*.3); float e = .08+.24*r.z*r.z, d = length(q); float ring = smoothstep(e,e-.015,d)*smoothstep(e*.55,e,d), shine = smoothstep(e*.28,0.,length(q+vec2(e*.38,e*.4))); float k = clamp(ring*.75+shine*.9+smoothstep(e,e-.02,d)*.08,0.,1.)*mix(.4,1.,z); hit = vec4(mix(two,one,shine+ring*.4)*k,k);`),
  },
  sunburst: {
    name: 'Sun rays', group: 'Pattern', colors: ['#ff9d2e', '#ffd166', '#ffffff'],
    code: `float n = floor(12.*many+.5)*2., a = atan(p.y,p.x)+t*.12; float s = sin(a*n*.5), w = max(fwidth(a*n*.5),.0001); w = min(w,.5); float k = smoothstep(-w-soft*.9,w+soft*.9,s); vec3 c = mix(back,one,k); float m = exp(-length(p)*5.)*.8; return vec4(mix(c,two,m),max(k,m));`,
  },
  focus: {
    name: 'Focus lines', group: 'Anime', colors: ['#ffffff', '#111114', '#111114'], over: true, v: { sceneSpeed: 100 },
    code: `float f = floor(t*12.), a = atan(p.y,p.x)/6.28318+.5, r = length(p*vec2(size.y/size.x*1.25,1.)); float k = 0.; for(int i=0;i<2;i++){ float c = 90.+float(i)*70., n = floor(a*c), h = hash(vec2(n,f+float(i)*9.+seed)); if(h < .55*many){ float inner = .3+.22*hash(vec2(n,f+4.)); float w = .5*smoothstep(inner,inner+.55,r); k = max(k, smoothstep(w,w*mix(.75,.1,soft),abs(fract(a*c)-.5))*step(inner,r)); } } return vec4(mix(one,two,.5)*k,k);`,
  },
  rush: {
    name: 'Speed lines', group: 'Anime', colors: ['#0f2f86', '#ffffff', '#6fb4ff'],
    code: `vec4 s = vec4(0.); for(int i=0;i<4;i++){ float f = float(i), rows = 26.+f*26., n = floor(p.y*rows), h = hash(vec2(n,f+seed)); if(h > .5*many) continue; float x = p.x*.55+t*(1.4+h*3.)+h*30., u = fract(x), k = smoothstep(0.,.65,u)*smoothstep(1.,.9,u)*smoothstep(.5,.5-mix(.12,.45,soft),abs(fract(p.y*rows)-.5))*(.35+.65*hash(vec2(floor(x),n))); vec3 c = mix(two,one,h*2.); s = vec4(c*k,k)+s*(1.-k); } return s;`,
  },
  sparkle: {
    name: 'Sparkles', group: 'Anime', colors: ['#ff9ec7', '#ffffff', '#fff3a8'], over: true,
    code: `vec4 s = vec4(0.); for(int i=0;i<4;i++){ float f = float(i); vec2 g = p*(3.+f*1.6)+f*5.7, n = floor(g); float h = hash(n+f*9.+seed), life = t*.5+h*9., b = floor(life), u = fract(life); if(hash(n+b*3.1+f) > .45*many) continue; vec2 q = fract(g)-.5-(vec2(hash(n+b),hash(n-b))-.5)*.5; float e = .34*sin(u*3.1416)*(.4+.6*h); q = abs(q); float d = pow(q.x/max(e,.001),.55)+pow(q.y/max(e,.001),.55); float k = smoothstep(1.,mix(.8,.1,soft),d)+exp(-length(q)*18./max(e*3.,.05))*.4*sin(u*3.1416); k = clamp(k,0.,1.); s = vec4(mix(one,two,h)*k,k)+s*(1.-k); } return s;`,
  },
  synth: {
    name: 'Neon grid', group: 'Pattern', colors: ['#12002b', '#ff2fd0', '#ffb347'],
    code: `float y = p.y-.02; vec3 c = vec3(0.); float k = 0.; if(y > 0.){ float d = .16/y; vec2 g = vec2(p.x*d*5.,d*4.+t*1.1); vec2 w = max(fwidth(g),.0001)*(1.3+soft*3.), l = smoothstep(w*1.5,vec2(0.),abs(fract(g-.5)-.5)); float a = clamp(max(l.x,l.y)*min(many,1.5),0.,1.)*smoothstep(.0,.12,y); c += one*a; k = a; c += one*.35*exp(-y*14.); k = max(k,.35*exp(-y*14.)); }
      else { vec2 m = p+vec2(0.,.17); float r = length(m), cut = step(.35, fract((m.y+.02)*22.))+step(m.y,.0); float s = smoothstep(.235,.23,r)*clamp(cut,0.,1.); c = mix(two,one,smoothstep(-.2,.22,m.y))*s; k = s; float h = exp(-max(r-.23,0.)*9.)*.35*(1.-s); c += one*h; k = max(k,h); } return vec4(min(c,1.),k);`,
  },
  studio: {
    name: 'Studio grid', group: 'Pattern', colors: ['#040405', '#ffffff', '#d6dbe6'],
    code: `vec2 g = p*4.2+vec2(.5+t*.045,.18+t*.03), w = max(fwidth(g),.0001); vec2 d = abs(fract(g-.5)-.5); vec2 l = smoothstep(w+.0035+soft*.016,vec2(.0015),d), h = exp(-d*(20.-13.*soft)); vec2 m = vec2(.5*sin(t*.31+seed),-.12+.26*cos(t*.23)); float lamp = exp(-dot(p-m,p-m)*3.2), far = .16+lamp*.7; float k = clamp((max(l.x,l.y)+max(h.x,h.y)*.16*lamp)*far*min(many,1.6),0.,1.); vec3 c = one*k; float a = k;
      for(int i=0;i<3;i++){ float z = (float(i)+1.)/3.; vec2 q = p*9./z+vec2(-.22,.13)*t+float(i)*13.7+vec2(noise(p*2.+t*.1),noise(p*2.-t*.1))*.8, n = floor(q); vec4 r = vec4(hash(n+seed),hash(n+seed+31.),hash(n+seed+57.),hash(n+seed+93.)); if(r.w > .1*many) continue; q = rot(r.x*6.28+t*(r.y-.5)*2.)*(fract(q)-.5-(r.xy-.5)*.6); float s = smoothstep(1.,.2,length(q*vec2(1.,2.6))/(.03+.045*r.z))*(.3+.6*z)*(.5+.5*sin(t*1.1+r.z*40.)); c = mix(c,two,s); a = max(a,s); } return vec4(c,a);`,
  },
  gridpaper: {
    name: 'Grid paper', group: 'Pattern', colors: ['#f7f7f8', '#8d93a0', '#c9ccd4'], v: { sceneSoft: 20 },
    code: `vec2 g = p*4.2+vec2(.5+t*.045,.18+t*.03), w = max(fwidth(g),.0001); vec2 d = abs(fract(g-.5)-.5); vec2 l = smoothstep(w+.0035+soft*.016,vec2(.0015),d), h = exp(-d*(20.-13.*soft)); vec2 m = vec2(.5*sin(t*.31+seed),-.12+.26*cos(t*.23)); float lamp = exp(-dot(p-m,p-m)*3.2), far = .42+lamp*.3; float k = clamp((max(l.x,l.y)+max(h.x,h.y)*.16*lamp)*far*min(many,1.6),0.,1.); vec3 c = one*k; float a = k;
      for(int i=0;i<3;i++){ float z = (float(i)+1.)/3.; vec2 q = p*9./z+vec2(-.22,.13)*t+float(i)*13.7+vec2(noise(p*2.+t*.1),noise(p*2.-t*.1))*.8, n = floor(q); vec4 r = vec4(hash(n+seed),hash(n+seed+31.),hash(n+seed+57.),hash(n+seed+93.)); if(r.w > .1*many) continue; q = rot(r.x*6.28+t*(r.y-.5)*2.)*(fract(q)-.5-(r.xy-.5)*.6); float s = smoothstep(1.,.2,length(q*vec2(1.,2.6))/(.03+.045*r.z))*(.3+.6*z)*(.5+.5*sin(t*1.1+r.z*40.)); c = mix(c,two,s); a = max(a,s); } return vec4(c,a);`,
  },
  waves: {
    name: 'Paper waves', group: 'Pattern', colors: ['#0e2a47', '#1f6f8b', '#99e1d9'],
    code: `vec4 s = vec4(0.); float n = floor(5.*many+1.); for(int i=0;i<14;i++){ float f = float(i); if(f >= n) break; float u = f/max(1.,n-1.), y = -.32+u*.72+sin(p.x*(2.2+f*.35)+t*(.5+f*.13)+f*2.1)*.05+sin(p.x*4.7-t*.4+f)*.02; float k = smoothstep(-.0015-soft*.04,.0015+soft*.04,p.y-y), sh = exp(-max(y-p.y,0.)*30.)*.35*(1.-k); s.rgb *= 1.-sh; s = vec4(mix(two,one,u)*mix(1.,.55,u*u)*k,k)+s*(1.-k); } return s;`,
  },
  blobs: {
    name: 'Lava lamp', group: 'Light and color', colors: ['#26104a', '#ff5470', '#ffb84d'],
    code: `float s = 0., q = 0.; for(int i=0;i<9;i++){ float f = float(i); if(f > 9.*many*.7+1.) break; vec2 c = vec2(sin(t*.13*(1.+fract(f*.37))+f*3.9+seed)*size.x/size.y*.46, sin(t*.27*(1.+fract(f*.61))+f*2.1)*.5); float e = .1+.06*sin(f*5.); float k = e*e/max(dot(p-c,p-c),.0001); s += k; q += k*fract(f*.618); } float k = smoothstep(1.-mix(.03,.7,soft),1.+mix(.03,.7,soft),s); return vec4(mix(one,two,q/max(s,.001))*k,k);`,
  },
  dots: {
    name: 'Comic dots', group: 'Pattern', colors: ['#ffe14d', '#ff8a1f', '#ffffff'],
    code: `vec2 g = rot(.7854)*p*26.+vec2(t*.3,0.); float d = length(fract(g)-.5), e = .62*clamp((at.y*.9+.12)*many,0.,1.5); float w = max(fwidth(d),.001)+soft*.2; float k = smoothstep(e+w,e-w,d); return vec4(one*k,k);`,
  },
  stripes: {
    name: 'Stripes', group: 'Pattern', colors: ['#24304a', '#33436a', '#33436a'], v: { sceneTurn: 35 },
    code: `float x = p.x*8.+t*.4, w = max(fwidth(x),.001)+soft*.4, d = abs(fract(x)-.5)*2., e = clamp(.5*many,0.,1.); float k = smoothstep(e+w,e-w,d); return vec4(mix(one,two,step(1.,mod(x,2.)))*k,k);`,
  },
  checker: {
    name: 'Checkerboard', group: 'Pattern', colors: ['#f4f1ea', '#e0563f', '#e0563f'],
    code: `vec2 g = p*6.+vec2(t*.3,t*.15), w = max(fwidth(g),.001)*.7+soft*.3, q = smoothstep(-w,w,sin(g*3.14159)); float k = abs(q.x-q.y); return vec4(one*k,k);`,
  },
  hex: {
    name: 'Honeycomb', group: 'Pattern', colors: ['#0a1420', '#2be0ff', '#1b4f78'],
    code: `vec2 s = vec2(1.,1.7320508), g = p*7., a = mod(g,s)-s*.5, b = mod(g-s*.5,s)-s*.5, q = dot(a,a) < dot(b,b) ? a : b, n = g-q; q = abs(q); float d = .5-max(dot(q,normalize(s)),q.x), h = hash(floor(n*4.+.5)+seed); float k = smoothstep(.05+soft*.12,.0,d)*.55+smoothstep(.0,.1,d)*pow(.5+.5*sin(t*(.6+h)+h*40.),6.)*.7*many; k = clamp(k,0.,1.); return vec4(mix(two,one,k)*k,k);`,
  },
  circuit: {
    name: 'Data stream', group: 'Pattern', colors: ['#000a06', '#38ff9c', '#0c7a47'],
    code: `vec2 g = p*vec2(34.,17.); float col = floor(g.x), h = hash(vec2(col,seed)); float y = g.y-t*(3.+h*7.)-h*50.; float len = 14.+h*14., u = fract(y/len); vec2 cell = vec2(col,floor(g.y)); vec2 q = fract(vec2(g.x,g.y)); vec2 px_ = floor(q*vec2(5.,7.)); float on = step(.5,hash(px_+cell*7.3+floor(t*(2.+h*6.))))*step(px_.x,3.5)*step(px_.y,5.5)*step(.5,px_.x+.6); float k = pow(u,3.5-soft*2.)*on*step(h,.75*many); float head = smoothstep(.95,1.,u); return vec4(min(mix(two,one,u)*k+vec3(.7)*head*on*step(h,.75*many),1.),clamp(k+head*on*step(h,.75*many),0.,1.));`,
  },
  confetti: {
    name: 'Confetti', group: 'Pattern', colors: ['#241a4a', '#ffd23f', '#ff4f79'], over: true,
    code: fall(5, 'vec2(.05,-.7)', 'vec2(6.)', `q += vec2(sin(t*1.2+r.x*40.)*.14,(r.y-.5)*.3); q = rot(r.x*6.28+t*(r.y-.5)*5.)*q; float f = cos(t*3.*(.5+r.z)+r.z*20.); q.y /= .2+.8*abs(f); vec2 d = abs(q)-vec2(.09,.05); float k = smoothstep(.012+soft*.05,0.,max(d.x,d.y)); vec3 c = r.x < .34 ? one : r.x < .67 ? two : one.gbr; hit = vec4(c*(.7+.3*step(0.,f))*k,k);`),
  },
  marble: {
    name: 'Liquid marble', group: 'Texture', colors: ['#f2efe9', '#1f3b57', '#c9a227'],
    code: `vec2 q = p*1.1; for(int i=0;i<4;i++) q += vec2(sin(q.y*2.1+t*.12+float(i)*1.7),cos(q.x*1.9-t*.1+float(i)))*.32; float n = fbm(q*1.5), v = abs(sin((q.x+q.y)*3.+n*6.)); float a = smoothstep(.55*many+soft*.3,.0,v), b = smoothstep(.07,.0,abs(v-.62*min(many,1.4))); vec3 c = one*a*(1.-b)+two*b; return vec4(c,max(a,b));`,
  },
  paper: {
    name: 'Paper', group: 'Texture', colors: ['#efe6d2', '#8a7551', '#ffffff'], v: { sceneSpeed: 0 },
    code: `float n = fbm(p*7.)*.5+fbm(p*60.)*.3+hash(floor(at*size))*.2, f = smoothstep(.96,1.,noise(p*vec2(9.,190.)+fbm(p*5.)*6.)); float k = clamp((n-.42)*.75*many+f*.18+pow(length(at-.5)*1.25,3.)*.45,0.,1.); return vec4(one*k,k);`,
  },
  static: {
    name: 'TV noise', group: 'Texture', colors: ['#0a0a0a', '#ffffff', '#ffffff'],
    code: `float f = floor(t*25.); vec2 g = floor(p*(220.)); float n = hash(g+f*1.7+seed), k = clamp((n-.5)*1.3*many+.5,0.,1.)*(.8+.2*sin(at.y*9.+t*5.)); k *= 1.-.5*smoothstep(.06,0.,abs(fract(at.y-t*.21)-.5)); return vec4(one*k,k);`,
  },
  comets: {
    name: 'Falling stars', group: 'Sky and weather', colors: ['#050a1c', '#e9f6ff', '#5aa2ff'], over: true,
    code: `vec4 s = vec4(0.); vec2 w = normalize(vec2(-1.,.62)); for(int i=0;i<9;i++){ float f = float(i), rate = .16+.1*hash(vec2(f,seed)), u = t*rate+hash(vec2(f,seed+5.))*7., n = floor(u); u -= n; if(hash(vec2(f+n*3.,seed+9.)) > .6*many) continue;
      vec2 from = vec2(hash(vec2(n,f+1.))*2.6-.7, hash(vec2(n,f+2.))*.9-.95); float near = .4+.6*hash(vec2(n,f+4.)); vec2 q = p-(from+w*u*2.1*near); float along = dot(q,w), off = abs(dot(q,vec2(-w.y,w.x))), len = .55*near;
      float tail = along < 0. ? pow(max(0.,1.+along/len),2.) : 0.; float wide = (.0035+.006*soft)*near*(.25+tail); float k = tail*exp(-off*off/(wide*wide))+exp(-length(q)*(95.-60.*soft)/near)*1.2; k *= smoothstep(0.,.12,u)*smoothstep(1.,.65,u);
      s.rgb += mix(two,one,clamp(tail*tail+exp(-length(q)*60.),0.,1.))*k; s.a += k; } return clamp(s,0.,1.);`,
  },
  thread: {
    name: 'Red thread', group: 'Anime', colors: ['#0d0910', '#ff3b4e', '#ffb0a0'], over: true,
    code: `vec4 s = vec4(0.); float strands = floor(1.+2.*many); for(int i=0;i<5;i++){ float f = float(i); if(f >= strands) break; float x = p.x*1.1, y = sin(x*2.1+t*.35+f*2.1+seed)*.17+sin(x*4.3-t*.5+f*1.3)*.07*(1.+.5*sin(t*.2))+(fbm(vec2(x*1.3+f*9.+seed,t*.12))-.5)*.3;
      float slope = cos(x*2.1+t*.35+f*2.1+seed)*.39+cos(x*4.3-t*.5+f*1.3)*.33, d = abs(p.y-y)/sqrt(1.+slope*slope), w = .0032*(1.-f*.14); float twist = .72+.28*sin((x*170.+d*500.)); float k = smoothstep(w+.0016,w,d), g = exp(-d*(70.-52.*soft))*.38;
      vec3 c = mix(one,two,.35*sin(x*3.-t*.8+f)+.2)*twist; s.rgb = mix(s.rgb,c,k)+one*g*(1.-k); s.a = max(s.a,max(k,g)); } return clamp(s,0.,1.);`,
  },
  flare: {
    name: 'Sun flare', group: 'Light and color', colors: ['#120d16', '#ffd9a0', '#6f9bff'], over: true,
    code: `vec2 l = vec2(-.52+.22*sin(t*.13),-.3+.06*sin(t*.21)); float r = length(p-l); vec3 c = one*(exp(-r*7.)*1.1+exp(-r*2.2)*.42); float a = atan(p.y-l.y,p.x-l.x); c += one*exp(-r*3.4)*.35*pow(noise(vec2(a*7.,t*.15+seed)),2.);
      c += mix(one,two,.6)*exp(-abs(p.y-l.y)*(150.-90.*soft))*exp(-abs(p.x-l.x)*1.5)*.7; for(int i=1;i<7;i++){ float f = float(i), h = hash(vec2(f,seed+2.)); vec2 m = l*(1.-f*.48-h*.2); float e = .025+.09*h, d = length(p-m); c += mix(one,two,h)*(smoothstep(e,e*(.88-.5*soft),d)*.1+exp(-pow((d-e)*70.,2.))*.09)*many; }
      return vec4(min(c,1.),clamp(max(c.r,max(c.g,c.b)),0.,1.));`,
  },
  dust: {
    name: 'Floating dust', group: 'Texture', colors: ['#14110d', '#ffe9c4', '#ffffff'], over: true,
    code: fall(6, 'vec2(.06,.05)', 'vec2(5.)', `q += vec2(sin(t*.5+r.x*40.),cos(t*.4+r.y*40.))*.22; float d = length(q), e = .03+.05*r.z; float k = smoothstep(e,0.,d)*(.4+.6*sin(t*.7+r.z*60.)*.5+.3)*mix(.3,.8,z)*(.6+soft); k = clamp(k,0.,1.); hit = vec4(one*k,k);`),
  },
  ...OVERLAYS,
}
export const backdropNames = (): [string, string][] => Object.entries(BACKDROPS).map(([id, b]) => [id, b.name])
export const isBackdrop = (id: string) => Object.hasOwn(BACKDROPS, id)
const code = (id: string) => `uniform vec3 back, one, two; uniform float many, soft, seed, zoom, turn, clear, t;
vec4 scene(vec2 p, vec2 at){ ${BACKDROPS[id].code} }
void main(){ vec2 at = vec2(uv.x,1.-uv.y); vec2 p = rot(turn)*((at-.5)*size/size.y)/zoom; vec4 c = scene(p, at); c.a = clamp(c.a,0.,1.); c.rgb = min(c.rgb, vec3(1.)); if(clear > .5) o = vec4(min(c.rgb,vec3(c.a)),c.a); else o = vec4(c.rgb + back*(1.-c.a), 1.); }`

/** The background of a layer at a moment, on a surface that is valid until the next call. */
export function drawBackdrop(look: Look | null | undefined, t: number, w: number, h: number): HTMLCanvasElement | undefined {
  const id = text(look, 'scene', 'flow'),
    b = BACKDROPS[id]
  if (!b) return
  const get = (name: string) => value(look, name, t)
  // More than full HD is not visible in soft shapes and costs a lot.
  const k = Math.min(1, 2560 / Math.max(w, h))
  return shade().scene(id, () => code(id), Math.max(2, Math.round(w * k)), Math.max(2, Math.round(h * k)), {
    back: rgb(text(look, 'fill', b.colors[0]) || b.colors[0]), one: rgb(text(look, 'fill2', b.colors[1]) || b.colors[1]), two: rgb(text(look, 'strokeColor', b.colors[2]) || b.colors[2]),
    many: get('sceneMany') / 50, soft: get('sceneSoft') / 100, seed: get('sceneSeed'), zoom: get('sceneSize') / 100, turn: (get('sceneTurn') * Math.PI) / 180,
    clear: text(look, 'clear') ? 1 : 0, t: (t / 1000) * (get('sceneSpeed') / 100),
  })
}
/** A new background layer that fills the frame. */
export function backdropLayer(id: string, ratio: number): Partial<Layer> {
  const b = BACKDROPS[id]
  return { gen: 'scene', name: b.name, width: 100, look: { v: { ratio, ...b.v }, s: { scene: id, fill: b.colors[0], fill2: b.colors[1], strokeColor: b.colors[2], ...(b.over ? { clear: '1' } : {}) } } }
}
