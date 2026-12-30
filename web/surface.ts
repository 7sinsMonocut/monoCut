// What a realistic person is made of: skin, eyes, mouth and cloth as materials that work with every
// lamp of a scene. How light spreads in skin follows Humanoit (MIT), see relief.ts.
import { AdditiveBlending, Color, DoubleSide, MeshPhysicalMaterial, Vector3, Vector4, type IUniform, type MeshPhysicalMaterialParameters } from 'three'
import { diffusion, relief } from './relief'

const NOISE = `
float h31(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}
float vn(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z);}
float fbm(vec3 p){return .53*vn(p)+.27*vn(p*2.03+7.1)+.13*vn(p*4.1+3.7)+.07*vn(p*8.3+1.9);}
float blob(vec3 p,vec3 c,vec3 s){vec3 q=(p-c)/s;return exp(-dot(q,q));}
`
const VARY = 'varying vec3 vForm;varying vec4 vMask,vMask2;varying vec2 vLit;varying float vGrow;\n'
interface Parts { head?: string; color?: string; rough?: string; normal?: string; before?: string; lights?: string }
export type Surface = MeshPhysicalMaterial & { u: Record<string, IUniform> }

/** A usual material with own pieces of code. `form` is the resting body in metres, so everything painted stays in place when the body moves. */
function surface(id: string, settings: MeshPhysicalMaterialParameters, u: Record<string, IUniform>, { head = '', color = '', rough = '', normal = '', before = '', lights = '' }: Parts): Surface {
  const m = new MeshPhysicalMaterial(settings)
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u)
    s.vertexShader = 'attribute vec3 form;attribute vec4 mask,mask2;attribute vec2 lit;\n' + VARY + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvForm=form;vMask=mask;vMask2=mask2;vLit=lit;vGrow=length(modelViewMatrix[0].xyz);')
    s.fragmentShader = VARY + s.fragmentShader
      .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>
${NOISE}
vec3 bump(vec3 N,vec3 slope){ // a slope in the space of the resting body, put onto the surface as it is now
 vec3 sx=dFdx(-vViewPosition),sy=dFdy(-vViewPosition);vec2 d=vGrow*vec2(dot(slope,dFdx(vForm)),dot(slope,dFdy(vForm)));
 vec3 r1=cross(sy,N),r2=cross(N,sx);float det=dot(sx,r1);vec3 g=sign(det)*(d.x*r1+d.y*r2);return normalize(abs(det)*N-g);}
${head}
${lights}`)
      .replace('#include <map_fragment>', color)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${rough}`)
      .replace('#include <normal_fragment_maps>', normal)
      .replace('#include <lights_fragment_begin>', `${before}\n#include <lights_fragment_begin>`)
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse*=lightHere;reflectedLight.indirectSpecular*=lightHere*lightHere;reflectedLight.directDiffuse*=mix(1.,lightHere,.45);reflectedLight.directSpecular*=mix(1.,lightHere,.8);')
  }
  m.customProgramCacheKey = () => 'person-' + id
  return Object.assign(m, { u })
}
const tint = (c: string) => ({ value: new Color(c) })
/** Millimetres of the resting body, and the main direction of the surface there. */
const PLACE = `vec3 P=vForm*1000.;vec3 wN=abs(normalize(cross(dFdx(vForm),dFdy(vForm))+1e-12));`

export function skin(): Surface {
  return surface('skin', { roughness: 0.5, ior: 1.4, side: DoubleSide }, {
    skinDiffusion: { value: diffusion() }, relief: { value: relief() }, tone: tint('#c98f72'), lipTone: tint('#b0605a'), hairTone: tint('#3a261a'),
    // Freckles, stubble, shine, redness.
    say: { value: new Vector4(0, 0, 0.5, 0.6) }, bald: { value: 0 },
  }, {
    head: `uniform sampler2D relief,skinDiffusion;uniform vec3 tone,lipTone,hairTone;uniform vec4 say;uniform float bald;
float skinCurve,skinThin,skinOil;vec3 skinBase;
vec4 tile(vec3 p,vec3 w,float k){return texture2D(relief,p.zy*k+.32)*w.x+texture2D(relief,p.xz*k-.08)*w.y+texture2D(relief,p.xy*k)*w.z;}
vec3 slopeAt(vec3 p,vec3 w,float k){vec4 a=texture2D(relief,p.zy*k+.32),b=texture2D(relief,p.xz*k-.08),c=texture2D(relief,p.xy*k);float o=128./255.;
 return vec3(0.,a.g-o,a.r-o)*w.x+vec3(b.r-o,0.,b.g-o)*w.y+vec3(c.r-o,c.g-o,0.)*w.z;}
vec3 profileAt(float c,vec3 k){vec3 v=(sqrt(clamp(k/1.5,0.,1.))*64.+.5)/65.;float x=(c*64.+64.5)/129.;return vec3(texture2D(skinDiffusion,vec2(x,v.r)).r,texture2D(skinDiffusion,vec2(x,v.g)).g,texture2D(skinDiffusion,vec2(x,v.b)).b);}
`,
    color: `${PLACE}
vec3 A=vec3(abs(P.x),P.yz);float lightHere=mix(.12,1.,vLit.x);wN*=wN;wN*=wN;wN/=wN.x+wN.y+wN.z;
float isFace=smoothstep(1440.,1500.,P.y),front=smoothstep(60.,100.,P.z)*isFace;
float lip=smoothstep(.35,.75,vMask.x),ear=vMask.y,tongue=vMask.w;
float cheek=blob(A,vec3(43.,1571.,122.),vec3(21.,17.,30.)),nose=blob(A,vec3(0.,1564.,156.),vec3(15.,15.,18.)),chin=blob(A,vec3(0.,1494.,135.),vec3(20.,14.,20.));
float under=blob(A,vec3(30.,1587.,126.),vec3(17.,6.5,20.)),lid=blob(A,vec3(32.,1613.,128.),vec3(17.,6.,20.)),brow=blob(A,vec3(34.,1623.-.0018*pow(A.x-40.,2.),130.),vec3(21.,4.6,30.));
float big=fbm(P*.045),mid=fbm(P*.17+9.),small=fbm(P*.62+4.);
vec3 c=tone;
float red=say.w*(.62*cheek+.5*nose+.28*chin+.55*ear)+.2*lid+(big-.5)*.5+(mid-.5)*.4;
c*=exp(vec3(.10,-.42,-.34)*red);
c*=exp(-vec3(.10,.17,.12)*(under*.9+lid*.5));
c*=1.+(small-.5)*.10+(mid-.5)*.08;
c*=exp(-vec3(.12,.2,.3)*max(0.,big-.52)*1.2);
float spots=smoothstep(.70,.80,vn(P*.55+3.)*.62+vn(P*.21)*.4)*(front*.5+.5*cheek);c*=exp(-vec3(.45,.8,1.1)*spots*say.x);
float mark=smoothstep(.985,.995,vn(P*.16+21.));c*=exp(-vec3(.55,.9,1.2)*mark*.45);
float beard=front*smoothstep(1562.,1540.,P.y)*smoothstep(1462.,1482.,P.y)*(1.-lip)*smoothstep(8.,20.,length(vec2(A.x*.55,P.y-1533.)))+blob(A,vec3(9.,1545.,145.),vec3(15.,4.,12.));
c=mix(c,c*vec3(.72,.78,.85),clamp(beard,0.,1.)*say.y*(.55+.6*(small-.3)));
c=mix(c,mix(c,hairTone*.55,.8),smoothstep(.12,.85,brow+(small-.5)*.5)*.85);
c=mix(c,lipTone*(.86+.22*mid+.05+.05*sin(P.x*3.1+4.*vn(P*.35))),lip*(1.-tongue));
// Below hair the skin is dark, so a thin place never shines through.
float cap=smoothstep(.25,.95,vMask2.z+(small-.5)*.5)*step(1488.,P.y)*(1.-bald);c=mix(c,hairTone*.32,cap*.94);
diffuseColor.rgb=c;skinOil=clamp(say.z*(.25+.6*nose+.35*blob(A,vec3(0.,1640.,130.),vec3(34.,16.,20.))+.2*cheek)+.25*(small-.5),0.,1.);
`,
    rough: 'roughnessFactor=clamp(.3*cap+.64-.17*skinOil+.22*(small-.5)+.12*(mid-.5)-.24*lip,.26,.95);',
    normal: `vec3 smoothN=normal;
float seen=1.-smoothstep(.5,1.9,length(fwidth(P)));
vec3 sl=slopeAt(P,wN,1./26.)*1.5+slopeAt(P.zxy,wN.zxy,1./57.).yzx*.5;sl*=(.7+.7*nose+.5*cheek+.2*front)*(1.-.75*lip)*seen;
sl+=lip*vec3(cos(P.x*3.1+4.*vn(P*.35))*.16,0.,0.)*seen;
{float e=.5;float f0=fbm(P*.33+2.);sl+=vec3(fbm((P+vec3(e,0,0))*.33+2.)-f0,fbm((P+vec3(0,e,0))*.33+2.)-f0,fbm((P+vec3(0,0,e))*.33+2.)-f0)/e*.34*(1.-lip);}
normal=bump(normal,-sl);
skinThin=vLit.y*60.;float kx=length(dFdx(smoothN))/max(1e-5,length(dFdx(P))),ky=length(dFdy(smoothN))/max(1e-5,length(dFdy(P)));skinCurve=clamp(max(kx,ky),.008,.32);
diffuseColor.rgb*=1.-.35*tile(P,wN,1./26.).b*seen*(.5+nose);
`,
    before: 'skinBase=smoothN;',
    lights: `
void RE_Direct_Skin(const in IncidentLight l,const in vec3 pos,const in vec3 N,const in vec3 V,const in vec3 cN,const in PhysicalMaterial mat,inout ReflectedLight sum){
 vec3 L=l.direction;float nl=saturate(dot(N,L)),t=clamp(dot(skinBase,L),-1.,1.);
 PhysicalMaterial oil=mat;oil.roughness=max(.2,mat.roughness*.62);
 sum.directSpecular+=nl*l.color*mix(BRDF_GGX(L,V,N,mat),BRDF_GGX(L,V,N,oil),.25+.45*skinOil);
 vec3 soft=max(vec3(0.),vec3(max(t,0.))+profileAt(t,vec3(1.,.42,.3)*skinCurve*2.1));
 vec3 resp=mix(vec3(nl),soft*mix(1.,nl/max(t,.12),.35),vec3(.94,.72,.6));
 // Light from behind comes through thin places like the ears.
 float back=max(0.,-t),depth=skinThin/(3.4*(.62+.38*back));
 resp+=exp(-depth*vec3(1.,2.45,3.65))*vec3(.86,.46,.32)*back*mix(1.,pow(saturate(-dot(L,V)),3.),.4)*(1.-smoothstep(19.,31.,skinThin));
 sum.directDiffuse+=l.color*BRDF_Lambert(mat.diffuseColor)*resp;
 float fuzz=pow(1.-saturate(dot(skinBase,V)),3.)*(.14+.86*max(t,0.));sum.directSpecular+=l.color*fuzz*.022;}
#undef RE_Direct
#define RE_Direct RE_Direct_Skin
`,
  })
}
export const mouth = () => surface('mouth', { roughness: 0.28, side: DoubleSide }, {}, {
  color: `
float lightHere=vLit.x;vec3 P=vForm*1000.;float t=smoothstep(.4,.6,vMask2.x),g=smoothstep(.4,.6,vMask2.y),to=vMask.w;
vec3 c=vec3(.30,.075,.07);c=mix(c,vec3(.52,.19,.18),g);c=mix(c,vec3(.50,.18,.17)*(.8+.4*vn(P*1.4)),to);float inFront=mix(.1,.8,smoothstep(108.,136.,P.z));c=mix(c,vec3(.86,.80,.70)*inFront,t);diffuseColor.rgb=c;lightHere=mix(mix(lightHere,lightHere*lightHere,.5),inFront,t);`,
  rough: 'roughnessFactor=mix(.34,.2,t);',
})
export const eye = (centre: number[]) => surface('eye', { roughness: 0.3 }, { centre: { value: new Vector3(...centre) }, iris: tint('#54452f'), open: { value: 1 } }, {
  head: 'uniform vec3 centre,iris;uniform float open;',
  color: `
float lightHere=mix(.16,1.,vLit.x);vec3 q=(vForm-centre)*1000.;float r=length(q.xy),a=atan(q.y,q.x);if(q.z<0.)r=20.;
float R=5.9,pu=2.*open;vec3 w=vec3(.70,.665,.63);
float ve=smoothstep(.60,.74,fbm(vec3(q.xy*.9,3.)+vec3(vn(vec3(q.xy*2.,1.)))*.8))*smoothstep(5.,11.,r);w=mix(w,vec3(.68,.28,.24),ve*.30);w*=mix(vec3(1.),vec3(.95,.80,.76),smoothstep(8.,12.,r));
float fib=.5*vn(vec3(a*22.,r*.7,1.))+.35*vn(vec3(a*51.,r*1.5,4.))+.25*vn(vec3(a*9.,r*1.1,9.));
vec3 i=iris*(.45+1.25*fib);i=mix(i,iris*vec3(1.5,1.15,.7)+vec3(.05,.03,.0),smoothstep(3.4,2.2,r)*.55);i*=mix(1.,.28,smoothstep(4.7,5.9,r));i*=.72+.28*dot(normalize(q.xy+1e-4),vec2(0.,-1.));
i=mix(vec3(.004),i,smoothstep(pu-.18,pu+.22,r));
diffuseColor.rgb=mix(i,w,smoothstep(R-.45,R+.35,r));`,
  rough: 'roughnessFactor=.45;',
})
/** The wet window of the eye: only its reflections are seen. */
export const cornea = () => surface('cornea', { roughness: 0.04, color: 0, transparent: true, blending: AdditiveBlending, depthWrite: false, ior: 1.38 }, {}, { color: 'float lightHere=.3*mix(.1,1.,vLit.x);' })
/** Knitted, woven or leather. */
export function cloth(kind: 'top' | 'legs' | 'shoes') {
  const knit = kind === 'top' ? '1.' : '0.'
  return surface(kind, { roughness: kind === 'shoes' ? 0.5 : 0.86, sheen: kind === 'top' ? 0.45 : 0.1, sheenRoughness: 0.6, side: DoubleSide }, {}, {
    color: `
float lightHere=vLit.x;${PLACE}
vec2 U=wN.z>wN.x?P.xy:P.zy;float seen=1.-smoothstep(.3,1.3,length(fwidth(P)));
float rib=.5+.5*cos(U.x*2.6),v=.5+.5*cos(U.y*2.1+abs(fract(U.x*.414)-.5)*5.);diffuseColor.rgb*=mix(1.,.80+.24*rib*v,seen*${knit})*(.93+.14*fbm(P*.09));
float fold=fbm(vec3(P.x*.022,P.y*.012,P.z*.022)+vn(P*.012)*1.6);${kind === 'shoes' ? 'diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.62,.60,.56),1.-smoothstep(3.5,4.5,P.y));' : ''}`,
    normal: `
{float e=.6;vec3 q=vec3(.022,.012,.022);vec3 g=vec3(fbm((P+vec3(e,0,0))*q+vn((P+vec3(e,0,0))*.012)*1.6),fbm((P+vec3(0,e,0))*q+vn((P+vec3(0,e,0))*.012)*1.6),fbm((P+vec3(0,0,e))*q+vn((P+vec3(0,0,e))*.012)*1.6))-fold;
vec3 s=g/e*${kind === 'shoes' ? '1.' : '9.'};s.x+=${knit}*seen*sin(U.x*2.6)*.20*step(wN.x,wN.z);s.y+=${knit}*seen*sin(U.y*2.1)*.14;normal=bump(normal,s);}`,
  })
}
