// The GPU side of the grade: one pass per node, in 16-bit floating point where the device can,
// so values beyond white survive from node to node.
import { WHEELS, LOGS, type Grade, type NodeAt, type Peek } from './nodes'

const VERT = `#version 300 es
in vec2 p; out vec2 uv;
void main(){ uv = p*.5+.5; gl_Position = vec4(p,0.,1.); }`
const COMMON = `#version 300 es
precision highp float; in vec2 uv; out vec4 o; uniform sampler2D tex;
const vec3 LUMA = vec3(.2126,.7152,.0722);
vec3 plain(vec4 c){ return c.a > 0. ? c.rgb/c.a : vec3(0.); }
`
/** Flat camera pictures to an ordinary one: log to light, wide colors to Rec.709, bright parts rolled off. */
const CAMERA = COMMON + `
uniform float camera;
vec3 power(vec3 c){ return pow(vec3(10.), c); }
void main(){
  vec4 src = texture(tex, uv); vec3 t = plain(src), l; mat3 m;
  if(camera < 1.5){ vec3 v = t*1023.;
    l = mix((v-95.)*.01125/76.2102946929, power((v-420.)/261.5)*.19-.01, step(171.2102946929, v));
    m = mat3(1.6269474,-.1785155,-.0444361, -.5401385,1.4179409,-.1959199, -.0868090,-.2394254,1.2403560);
  } else if(camera < 2.5){
    l = mix((t-.092809)/5.367655, (power((t-.385537)/.247190)-.052272)/5.555556, step(.1496582, t));
    m = mat3(1.617523,-.070573,-.021102, -.537287,1.334613,-.226954, -.080237,-.264040,1.248056);
  } else {
    l = mix((t-.125)/5.6, power((t-.598206)/.241514)-.00873, step(.181, t));
    m = mat3(1.806576,-.170090,-.025206, -.695697,1.305955,-.154468, -.110879,-.135865,1.179674);
  }
  l = max(m*l, vec3(0.));
  // Straight up to 60 percent light, then a soft shoulder that reaches white slowly.
  vec3 over = max(l-.6, 0.); l = min(l, .6) + .4*over/(over+.4);
  vec3 c = mix(l*4.5, 1.099*pow(l, vec3(.45))-.099, step(.018, l));
  o = vec4(c*src.a, src.a);
}`
const NODE = COMMON + `
uniform sampler2D curveTex; uniform vec2 size;
uniform float exposure, contrast, pivot, saturation, boost, hue, temperature, tint, shadows, highlights, detail, blur, sharpen, mixed;
uniform vec4 lift, gammaC, gain, offset, low, middle, high; uniform vec2 ranges;
uniform float curveOn, hueOn, selectOn, selectInvert, windowKind, windowInvert, qBlur, peek;
uniform vec3 qHue, qSat, qLum; uniform vec4 box; uniform vec2 turn; uniform float wSoft;
vec3 hsl(vec3 c){
  c = clamp(c,0.,1.); float hi = max(c.r,max(c.g,c.b)), lo = min(c.r,min(c.g,c.b)), d = hi-lo, l = (hi+lo)*.5, h = 0.;
  if(d > 1e-5) h = hi == c.r ? mod((c.g-c.b)/d,6.) : hi == c.g ? (c.b-c.r)/d+2. : (c.r-c.g)/d+4.;
  return vec3(h/6., d < 1e-5 ? 0. : d/max(1e-4,1.-abs(2.*l-1.)), l); }
float line(float x, float row, int part){ return texture(curveTex, vec2(clamp(x,0.,1.)*255./256.+.5/256., (row+.5)/3.))[part]; }
float band(float v, vec3 q){ return smoothstep(q.x-q.z-1e-4, q.x, v)*(1.-smoothstep(q.y, q.y+q.z+1e-4, v)); }
float chosen(vec3 c){
  vec3 k = hsl(c); float away = abs(fract(k.x-qHue.x+.5)-.5);
  float h = qHue.y >= .5 ? 1. : (1.-smoothstep(qHue.y, qHue.y+qHue.z+1e-4, away))*smoothstep(.02,.07,k.y);
  return h*band(k.y,qSat)*band(k.z,qLum); }
float matte(vec3 c){
  float k = 1.;
  if(selectOn > .5){
    k = chosen(c);
    if(qBlur > 0.){ float r = qBlur*size.y*.05, sum = k, n = 1.;
      for(int i=0;i<24;i++){ float a = float(i)*2.4, d = sqrt((float(i)+.5)/24.)*r;
        sum += chosen(plain(textureLod(tex, uv+vec2(cos(a),sin(a))*d/size, log2(max(1.,r*.3))))); n++; }
      k = sum/n; }
    if(selectInvert > .5) k = 1.-k; }
  if(windowKind > .5){
    vec2 d = (uv-box.xy)*vec2(size.x/size.y,1.); d = vec2(d.x*turn.x+d.y*turn.y, d.y*turn.x-d.x*turn.y);
    vec2 r = box.zw*.5*vec2(size.x/size.y,1.); float w, s = max(wSoft,.004);
    if(windowKind < 1.5){ float q = length(d/r); w = 1.-smoothstep(1.-s*.5, 1.+s*.5, q); }
    else if(windowKind < 2.5){ vec2 q = abs(d); vec2 e = vec2(s*.5*min(r.x,r.y)); vec2 f = 1.-smoothstep(r-e, r+e, q); w = f.x*f.y; }
    else w = 1.-smoothstep(-s*.5, s*.5, d.y/max(r.y*2.,.001));
    k *= windowInvert > .5 ? 1.-w : w; }
  return k; }
vec3 level(vec4 w){ return w.rgb+w.a; }
void main(){
  vec4 src = texture(tex, uv); vec3 from = plain(src), c = from;
  float keep = matte(from);
  if(peek > .5){ o = vec4(mix(vec3(.28+.22*clamp(dot(from,LUMA),0.,1.)), clamp(from,0.,1.), keep)*src.a, src.a); return; }
  if(blur > 0.){ float r = blur*blur*size.y*.07, lod = log2(max(1.,r*.28)); vec4 sum = vec4(0.);
    for(int i=0;i<32;i++){ float a = float(i)*2.4, d = sqrt((float(i)+.5)/32.)*r; sum += textureLod(tex, uv+vec2(cos(a),sin(a))*d/size, lod); }
    c = plain(sum); }
  if(sharpen > 0. || detail != 0.){
    vec3 fine = plain(textureLod(tex, uv, 1.5)), wide = plain(textureLod(tex, uv, log2(size.y/36.)));
    float l = clamp(dot(from,LUMA),0.,1.);
    c += (from-fine)*sharpen*2.2 + (dot(from,LUMA)-dot(wide,LUMA))*detail*.6*4.*l*(1.-l); }
  c *= exp2(exposure);
  c *= vec3(1.+temperature*.28, 1.-tint*.22, 1.-temperature*.28);
  float l = clamp(dot(c,LUMA),0.,1.);
  c += shadows*.42*(1.-smoothstep(0.,.62,l))*(c*.7+.08) + highlights*.42*smoothstep(.38,1.,l)*(1.1-c*.6);
  c = c*exp2(level(gain)*1.2) + level(lift)*.35*(1.-c) + level(offset)*.35;
  c = sign(c)*pow(abs(c), exp2(-level(gammaC)*1.6));
  l = clamp(dot(c,LUMA),0.,1.);
  float dark = 1.-smoothstep(ranges.x-.18, ranges.x+.18, l), light = smoothstep(ranges.y-.18, ranges.y+.18, l);
  c += (level(low)*dark + level(high)*light + level(middle)*clamp(1.-dark-light,0.,1.))*.35;
  c = (c-pivot)*contrast+pivot;
  if(hue != 0.){ float q = cos(hue), s = sin(hue); vec3 k = vec3(.57735); c = c*q + cross(k,c)*s + k*dot(k,c)*(1.-q); }
  if(curveOn > .5){
    c = clamp(c,0.,1.);
    c = vec3(line(c.r,0.,3), line(c.g,0.,3), line(c.b,0.,3));
    c = vec3(line(c.r,0.,0), line(c.g,0.,1), line(c.b,0.,2)); }
  float much = saturation;
  if(boost != 0.){ float s = hsl(c).y; much *= 1.+boost*(boost > 0. ? 1.4*(1.-s) : .9*(1.-s*.5)); }
  if(hueOn > .5){
    vec3 k = hsl(c); float sure = smoothstep(.015,.12,k.y);
    float by = (line(k.x,1.,0)-.5)*sure; float a = by*3.14159265;
    if(by != 0.){ float q = cos(a), s = sin(a); vec3 u = vec3(.57735); c = c*q + cross(u,c)*s + u*dot(u,c)*(1.-q); }
    much *= mix(1., line(k.x,1.,1)*2., sure)*line(k.z,1.,3)*2.*mix(1., line(k.y,2.,0)*2., sure);
    c *= 1.+(line(k.x,1.,2)-.5)*1.6*sure; }
  c = mix(vec3(dot(c,LUMA)), c, much);
  c = clamp(mix(from, c, keep*mixed), -.5, 8.);
  o = vec4(c*src.a, src.a);
}`

type Program = { id: WebGLProgram; at: Map<string, WebGLUniformLocation | null> }
export class Grader {
  private node: Program
  private camera: Program
  private curve: WebGLTexture
  private curveKey = ''
  private targets: { tex: WebGLTexture; fbo: WebGLFramebuffer; w: number; h: number }[] = []
  /** Half floats need an extension to be drawn into. Without it the nodes work in 8 bits. */
  private deep: boolean
  constructor(private gl: WebGL2RenderingContext) {
    this.deep = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'))
    this.node = this.build(NODE)
    this.camera = this.build(CAMERA)
    this.curve = this.texture()
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
  }
  private build(frag: string): Program {
    const gl = this.gl,
      id = gl.createProgram()!
    for (const [type, code] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, frag]] as const) {
      const shader = gl.createShader(type)!
      gl.shaderSource(shader, code)
      gl.compileShader(shader)
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error('Grade shader failed: ' + gl.getShaderInfoLog(shader))
      gl.attachShader(id, shader)
    }
    gl.bindAttribLocation(id, 0, 'p')
    gl.linkProgram(id)
    return { id, at: new Map() }
  }
  private texture() {
    const gl = this.gl,
      tex = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, tex)
    for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE)
    for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.LINEAR)
    return tex
  }
  private target(i: number, w: number, h: number) {
    const gl = this.gl
    // Making a texture binds it, which must not push the curves out of their place.
    gl.activeTexture(gl.TEXTURE0)
    const t = (this.targets[i] ??= { tex: this.texture(), fbo: gl.createFramebuffer()!, w: 0, h: 0 })
    if (t.w !== w || t.h !== h) {
      gl.bindTexture(gl.TEXTURE_2D, t.tex)
      if (this.deep) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null)
      else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.tex, 0)
      Object.assign(t, { w, h })
    }
    return t
  }
  /** Returns a texture with the same orientation as `source`. */
  run(source: WebGLTexture, w: number, h: number, grade: Grade, peek?: { node: number; show: Peek }): WebGLTexture {
    const gl = this.gl
    let from = source,
      next = 0
    const pass = (p: Program, set: (one: (name: string, ...v: number[]) => void) => void) => {
      const to = this.target(next, w, h)
      next = 1 - next
      gl.useProgram(p.id)
      const at = (name: string) => {
        if (!p.at.has(name)) p.at.set(name, gl.getUniformLocation(p.id, name))
        return p.at.get(name)!
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, to.fbo)
      gl.viewport(0, 0, w, h)
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, from)
      gl.uniform1i(at('tex'), 0)
      gl.uniform1i(at('curveTex'), 2)
      set((name, ...v) => {
        if (v.length === 1) gl.uniform1f(at(name), v[0])
        else if (v.length === 2) gl.uniform2f(at(name), v[0], v[1])
        else if (v.length === 3) gl.uniform3f(at(name), v[0], v[1], v[2])
        else gl.uniform4f(at(name), v[0], v[1], v[2], v[3])
      })
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      from = to.tex
    }
    const kind = ['', 'slog3', 'logc3', 'vlog'].indexOf(grade.camera)
    if (kind > 0) pass(this.camera, (set) => set('camera', kind))
    for (const node of grade.nodes) {
      if (peek?.show === 'input' && peek.node === node.id) break
      this.draw(node, w, h, from, pass, peek?.show === 'matte' && peek.node === node.id)
      if (peek?.node === node.id) break
    }
    gl.activeTexture(gl.TEXTURE0)
    return from
  }
  private draw(node: NodeAt, w: number, h: number, from: WebGLTexture, pass: (p: Program, set: (one: (name: string, ...v: number[]) => void) => void) => void, matte: boolean) {
    const gl = this.gl,
      n = node.n
    if (n.blur > 0 || n.sharpen > 0 || n.detail || (node.select && n.qBlur > 0)) {
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, from)
      gl.generateMipmap(gl.TEXTURE_2D)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    }
    gl.activeTexture(gl.TEXTURE2)
    gl.bindTexture(gl.TEXTURE_2D, this.curve)
    if (node.curves && this.curveKey !== node.curveKey) {
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, 256, 3, 0, gl.RGBA, gl.FLOAT, node.curves)
      this.curveKey = node.curveKey
    }
    pass(this.node, (set) => {
      set('size', w, h)
      set('exposure', n.exposure)
      set('hue', (n.hue * Math.PI) / 180)
      for (const name of ['contrast', 'pivot', 'saturation', 'boost', 'temperature', 'tint', 'shadows', 'highlights', 'detail', 'blur', 'sharpen', 'qBlur', 'wSoft']) set(name, n[name] / 100)
      set('mixed', n.mix / 100)
      for (const wheel of [...WHEELS, ...LOGS]) set(wheel === 'gamma' ? 'gammaC' : wheel, n[wheel + '.r'] / 100, n[wheel + '.g'] / 100, n[wheel + '.b'] / 100, n[wheel + '.m'] / 100)
      set('ranges', n.lowEnd / 100, n.highStart / 100)
      set('curveOn', node.curves ? 1 : 0)
      set('hueOn', node.curves && node.hueCurves ? 1 : 0)
      set('selectOn', node.select ? 1 : 0)
      set('selectInvert', node.selectInvert ? 1 : 0)
      set('qHue', n.qHue / 360, n.qWidth / 200, n.qSoftHue / 100)
      set('qSat', n.qSatLow / 100, n.qSatHigh / 100, n.qSatSoft / 100)
      set('qLum', n.qLumLow / 100, n.qLumHigh / 100, n.qLumSoft / 100)
      set('windowKind', Math.max(0, ['', 'ellipse', 'rect', 'linear'].indexOf(node.window)))
      set('windowInvert', node.windowInvert ? 1 : 0)
      set('box', n.wX / 100, n.wY / 100, n.wW / 100, n.wH / 100)
      const a = (n.wRot * Math.PI) / 180
      set('turn', Math.cos(a), Math.sin(a))
      set('peek', matte ? 1 : 0)
    })
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, from)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  }
}
