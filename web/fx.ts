// Pixel effects on one shared WebGL2 surface. It is only created when a project
// uses an effect, so plain cuts never pay for a GPU context.
import { Grader } from './gradefx'
import type { Pixels } from './look'

export interface Lut {
  name: string
  size: number
  /** RGB bytes, red fastest. */
  data: Uint8Array
}
export const luts = new Map<string, Lut>()

const VERT = `#version 300 es
in vec2 p; out vec2 uv;
void main(){ uv = p*.5+.5; gl_Position = vec4(p,0.,1.); }`
const BLUR = `#version 300 es
precision highp float; in vec2 uv; out vec4 o;
uniform sampler2D tex; uniform vec2 dir; uniform float radius, lod, down;
void main(){
  vec2 at = down > .5 ? vec2(uv.x,1.-uv.y) : uv;
  vec4 sum = vec4(0.); float total = 0.; float s = max(radius*.5,.001);
  for(int i=-16;i<=16;i++){ float x = float(i)/16.*radius; float w = exp(-x*x/(2.*s*s));
    sum += textureLod(tex, at + dir*x, lod)*w; total += w; }
  o = sum/total;
}`
const MAIN = `#version 300 es
precision highp float; precision highp sampler3D; in vec2 uv; out vec4 o;
uniform sampler2D tex, soft, curveTex; uniform sampler3D lutTex; uniform vec2 size;
uniform float exposure, brightness, contrast, saturation, temperature, tint, hue, highlights, shadows;
uniform vec3 lift, gammaC, gainC;
uniform float blurOn, sharpen, glow, vignette, grain, pixelate, glitch, wave, seed; uniform vec3 split; uniform float splitRed;
uniform sampler2D cutTex; uniform float cutOn, cutEdge, cutSoft, cutInvert;
uniform float keyOn, keyTol, keySoft, keySpill; uniform vec3 keyColor;
uniform float curveOn, lutOn, lutSize, lutMix;
uniform float lightOn, lightPower, lightAmbient, lightSize; uniform vec2 lightPos; uniform vec3 lightColor;
float hash(vec2 p){ vec3 q = fract(vec3(p.xyx)*.1031); q += dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
// The picture is stored top row first, everything drawn here bottom row first.
float kept(vec2 at){
  at.y = 1.-at.y; float k = texture(cutTex, at).r;
  if(cutSoft > 0.) for(int i=0;i<12;i++){ float a = float(i)*2.4, r = sqrt(float(i)+.5)/3.46*cutSoft*.03;
    k += texture(cutTex, at+vec2(cos(a)*size.y/size.x,sin(a))*r).r; if(i==11) k /= 13.; }
  float low = max(cutEdge,0.)*.9, high = 1.-max(-cutEdge,0.)*.9; k = clamp((k-low)/(high-low),0.,1.);
  return cutInvert > .5 ? 1.-k : k; }
vec4 pick(vec2 at){ vec4 c = blurOn > .5 ? texture(soft, at) : texture(tex, vec2(at.x,1.-at.y)); return cutOn > .5 ? c*kept(at) : c; }
vec3 plain(vec4 c){ return c.a > 0. ? c.rgb/c.a : vec3(0.); }
const vec3 LUMA = vec3(.2126,.7152,.0722);
void main(){
  vec2 at = uv;
  if(wave > 0.) at += vec2(sin(at.y*18.+seed*.35), cos(at.x*14.+seed*.31))*wave*.03;
  if(glitch > 0.){ float band = floor(at.y*24.); float r = hash(vec2(band,seed));
    if(r > 1.-glitch*.55) at.x += (hash(vec2(seed,band))-.5)*glitch*.35; }
  if(pixelate > 0.){ vec2 cells = max(vec2(1.), size/(1.+pixelate*size.y*.12)); at = (floor(at*cells)+.5)/cells; }
  vec4 src = pick(at); vec3 c = plain(src); float alpha = src.a;
  if(glitch > 0.){ float d = glitch*.018; c.r = plain(pick(at+vec2(d,0.))).r; c.b = plain(pick(at-vec2(d,0.))).b; }
  if(split != vec3(0.)){
    // Red shrinks towards the center and blue grows, like a cheap lens; x and y slide them apart.
    vec2 d = (at-.5)*split.x*.012 + vec2(split.y,-split.z)*.01*vec2(size.y/size.x,1.);
    // With 3D glasses colors green and blue stay together and only red slides.
    vec4 r = pick(at+d), b = splitRed > .5 ? src : pick(at-d); alpha = max(src.a, max(r.a,b.a));
    if(alpha > 0.) c = vec3(r.r, src.g, b.b)/alpha; }
  if(sharpen > 0.){ vec2 px = 1./size;
    vec3 near = plain(pick(at+vec2(px.x,0.)))+plain(pick(at-vec2(px.x,0.)))+plain(pick(at+vec2(0.,px.y)))+plain(pick(at-vec2(0.,px.y)));
    c += (c*4.-near)*sharpen*.7; }
  if(keyOn > .5){
    // Distance in chroma only, so shading on the backdrop still keys.
    vec2 a = vec2(dot(c,vec3(-.169,-.331,.5)), dot(c,vec3(.5,-.419,-.081)));
    vec2 b = vec2(dot(keyColor,vec3(-.169,-.331,.5)), dot(keyColor,vec3(.5,-.419,-.081)));
    float k = smoothstep(keyTol*.5, keyTol*.5+keySoft*.5+.001, distance(a,b)); alpha *= k;
    float spill = 1.-smoothstep(keyTol*.5, keyTol*.5+.35, distance(a,b));
    c = mix(c, vec3(dot(c,LUMA)), clamp(spill*keySpill*1.6,0.,1.)); }
  c *= exp2(exposure)*brightness;
  c *= vec3(1.+temperature*.28, 1.-tint*.22, 1.-temperature*.28);
  float l = clamp(dot(c,LUMA),0.,1.);
  c += shadows*.42*(1.-smoothstep(0.,.62,l))*(c*.7+.08) + highlights*.42*smoothstep(.38,1.,l)*(1.1-c*.6);
  c = (c-.5)*contrast+.5;
  c = c*(1.+gainC) + lift*.35*(1.-clamp(c,0.,1.));
  c = pow(max(c,vec3(0.)), exp2(-gammaC*1.6));
  if(hue != 0.){ float q = cos(hue), s = sin(hue); vec3 k = vec3(.57735); c = c*q + cross(k,c)*s + k*dot(k,c)*(1.-q); }
  c = mix(vec3(dot(c,LUMA)), c, saturation);
  c = clamp(c,0.,1.);
  if(curveOn > .5){ vec3 m = vec3(texture(curveTex,vec2(c.r*255./256.+.5/256.,.5)).a, texture(curveTex,vec2(c.g*255./256.+.5/256.,.5)).a, texture(curveTex,vec2(c.b*255./256.+.5/256.,.5)).a);
    c = vec3(texture(curveTex,vec2(m.r*255./256.+.5/256.,.5)).r, texture(curveTex,vec2(m.g*255./256.+.5/256.,.5)).g, texture(curveTex,vec2(m.b*255./256.+.5/256.,.5)).b); }
  if(lutOn > .5) c = mix(c, texture(lutTex, c*(lutSize-1.)/lutSize+.5/lutSize).rgb, lutMix);
  if(glow > 0.){ vec3 g = plain(texture(soft, at)); g = max(g-.45,0.)*1.8*glow; c = 1.-(1.-c)*(1.-clamp(g,0.,1.)); }
  if(lightOn > .5){ vec2 d = (vec2(uv.x,1.-uv.y)-lightPos)*vec2(size.x/size.y,1.);
    float fall = exp(-dot(d,d)/max(.0001,lightSize*lightSize)*2.2); c = c*(vec3(lightAmbient)+lightColor*lightPower*fall); }
  if(vignette > 0.){ vec2 d = uv-.5; c *= 1.-vignette*smoothstep(.18,.62,dot(d,d)*1.55); }
  if(grain > 0.) c += (hash(floor(uv*size)+seed*17.)-.5)*grain*.35;
  // A soft picture has fewer steps of brightness than its size needs. A trace of noise keeps them from showing as rings.
  if(blurOn > .5) c += (hash(floor(uv*size)+3.)+hash(floor(uv*size)+71.)-1.)*.55/255.;
  o = vec4(clamp(c,0.,1.)*alpha, alpha);
}`

const sizeOf = (i: TexImageSource): [number, number] =>
  i instanceof HTMLVideoElement ? [i.videoWidth, i.videoHeight] : i instanceof HTMLImageElement ? [i.naturalWidth, i.naturalHeight] : 'displayWidth' in i ? [i.displayWidth, i.displayHeight] : [i.width, i.height]

type Program = { id: WebGLProgram; at: Map<string, WebGLUniformLocation | null> }
export class Effects {
  readonly canvas = document.createElement('canvas')
  private gl: WebGL2RenderingContext | null
  private main!: Program
  private blur!: Program
  private source!: WebGLTexture
  private targets: { tex: WebGLTexture; fbo: WebGLFramebuffer; w: number; h: number }[] = []
  private curve!: WebGLTexture
  private curveKey = ''
  private cut!: WebGLTexture
  private lut!: WebGLTexture
  private lutKey = ''
  private grader?: Grader
  /** Blur is worked out in half floats where the graphics chip can. Eight bits would leave visible squares. */
  private fine = false
  constructor() {
    this.gl = this.canvas.getContext('webgl2', { premultipliedAlpha: true, antialias: false, depth: false })
    if (this.gl) this.setup(this.gl)
    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault()
      this.gl = null
    })
    this.canvas.addEventListener('webglcontextrestored', () => {
      this.gl = this.canvas.getContext('webgl2')
      this.targets = []
      this.curveKey = this.lutKey = ''
      this.grader = undefined
      if (this.gl) this.setup(this.gl)
    })
  }
  get available() {
    return !!this.gl
  }
  private setup(gl: WebGL2RenderingContext) {
    const build = (frag: string): Program => {
      const id = gl.createProgram()!
      for (const [type, code] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, frag]] as const) {
        const shader = gl.createShader(type)!
        gl.shaderSource(shader, code)
        gl.compileShader(shader)
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
          throw Error('Effect shader failed: ' + gl.getShaderInfoLog(shader))
        gl.attachShader(id, shader)
      }
      gl.bindAttribLocation(id, 0, 'p')
      gl.linkProgram(id)
      return { id, at: new Map() }
    }
    this.fine = !!(gl.getExtension('EXT_color_buffer_float') ?? gl.getExtension('EXT_color_buffer_half_float'))
    this.main = build(MAIN)
    this.blur = build(BLUR)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    this.source = this.texture(gl)
    this.curve = this.texture(gl)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    this.cut = this.texture(gl)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    this.lut = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_3D, this.lut)
    for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, p, gl.CLAMP_TO_EDGE)
    for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_3D, p, gl.LINEAR)
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB8, 1, 1, 1, 0, gl.RGB, gl.UNSIGNED_BYTE, null)
  }
  private texture(gl: WebGL2RenderingContext) {
    const tex = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, tex)
    for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE)
    for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.LINEAR)
    return tex
  }
  private target(gl: WebGL2RenderingContext, i: number, w: number, h: number) {
    let t = this.targets[i]
    if (!t) {
      t = this.targets[i] = { tex: this.texture(gl), fbo: gl.createFramebuffer()!, w: 0, h: 0 }
    }
    if (t.w !== w || t.h !== h) {
      gl.bindTexture(gl.TEXTURE_2D, t.tex)
      gl.texImage2D(gl.TEXTURE_2D, 0, this.fine ? gl.RGBA16F : gl.RGBA, w, h, 0, gl.RGBA, this.fine ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, null)
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.tex, 0)
      t.w = w
      t.h = h
    }
    return t
  }
  private set(gl: WebGL2RenderingContext, p: Program, name: string, ...v: number[]) {
    if (!p.at.has(name)) p.at.set(name, gl.getUniformLocation(p.id, name))
    const at = p.at.get(name)!
    if (v.length === 1) gl.uniform1f(at, v[0])
    else if (v.length === 2) gl.uniform2f(at, v[0], v[1])
    else gl.uniform3f(at, v[0], v[1], v[2])
  }
  private sampler(gl: WebGL2RenderingContext, p: Program, name: string, unit: number) {
    if (!p.at.has(name)) p.at.set(name, gl.getUniformLocation(p.id, name))
    gl.uniform1i(p.at.get(name)!, unit)
  }
  /** Returns a surface that stays valid until the next call. */
  apply(image: TexImageSource, w: number, h: number, px: Pixels): HTMLCanvasElement | undefined {
    const gl = this.gl
    if (!gl) return
    w = Math.max(1, Math.round(w))
    h = Math.max(1, Math.round(h))
    if (this.canvas.width !== w) this.canvas.width = w
    if (this.canvas.height !== h) this.canvas.height = h
    const n = px.n
    gl.disable(gl.BLEND)
    // The option to flip on upload is ignored for ImageBitmap, so the shaders turn the picture instead.
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.source)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image)
    // The grade comes first, so blur, glow and the look (LUT) work on the finished colors.
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    const base = px.grade ? (this.grader ??= new Grader(gl)).run(this.source, w, h, px.grade, px.peek) : this.source
    let soft = base
    if (n.blur > 0 || n.glow > 0) {
      // Radius is relative to height, so preview and export look alike.
      const radius = ((n.blur > 0 ? n.blur : 14) / 100) * h * 0.16
      const down = Math.max(1, Math.min(8, Math.floor(radius / 20)))
      const bw = Math.max(1, Math.round(w / down)), bh = Math.max(1, Math.round(h / down))
      gl.useProgram(this.blur.id)
      this.sampler(gl, this.blur, 'tex', 0)
      this.set(gl, this.blur, 'radius', radius)
      // The samples lie apart on a wide blur. Smaller copies of the picture cover what is between them.
      gl.bindTexture(gl.TEXTURE_2D, base)
      gl.generateMipmap(gl.TEXTURE_2D)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
      // A picture larger than the result has more dots between two samples. Missing them turns printed patterns into a grid.
      const [iw, ih] = base === this.source ? sizeOf(image) : [w, h], dense = Math.max(1, iw / w, ih / h)
      gl.viewport(0, 0, bw, bh)
      for (let i = 0; i < 2; i++) {
        const t = this.target(gl, i, bw, bh)
        gl.bindTexture(gl.TEXTURE_2D, soft)
        gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo)
        this.set(gl, this.blur, 'dir', i ? 0 : 1 / w, i ? 1 / h : 0)
        this.set(gl, this.blur, 'down', i ? 0 : 1)
        this.set(gl, this.blur, 'lod', i ? 0 : Math.log2(Math.max(1, radius / 16, down) * dense))
        gl.drawArrays(gl.TRIANGLES, 0, 3)
        soft = t.tex
      }
      gl.bindTexture(gl.TEXTURE_2D, base)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    }
    const p = this.main
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, w, h)
    gl.useProgram(p.id)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    gl.activeTexture(gl.TEXTURE2)
    gl.bindTexture(gl.TEXTURE_2D, this.curve)
    if (px.curves && px.curveKey !== this.curveKey) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, px.curves)
      this.curveKey = px.curveKey
    }
    const lut = px.lut ? luts.get(px.lut) : undefined
    gl.activeTexture(gl.TEXTURE3)
    gl.bindTexture(gl.TEXTURE_3D, this.lut)
    if (lut && this.lutKey !== px.lut) {
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
      gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB8, lut.size, lut.size, lut.size, 0, gl.RGB, gl.UNSIGNED_BYTE, lut.data)
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4)
      this.lutKey = px.lut
    }
    gl.activeTexture(gl.TEXTURE4)
    gl.bindTexture(gl.TEXTURE_2D, this.cut)
    if (px.cut) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, px.cut)
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, soft)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, base)
    this.sampler(gl, p, 'tex', 0)
    this.sampler(gl, p, 'soft', 1)
    this.sampler(gl, p, 'curveTex', 2)
    this.sampler(gl, p, 'lutTex', 3)
    this.sampler(gl, p, 'cutTex', 4)
    const set = (name: string, ...v: number[]) => this.set(gl, p, name, ...v)
    set('size', w, h)
    set('seed', px.seed % 4096)
    set('exposure', n.exposure)
    set('hue', (n.hue * Math.PI) / 180)
    for (const name of ['brightness', 'contrast', 'saturation', 'temperature', 'tint', 'highlights', 'shadows',
      'sharpen', 'glow', 'vignette', 'grain', 'pixelate', 'glitch', 'wave', 'keyTol', 'keySoft', 'keySpill',
      'lutMix', 'lightPower', 'lightAmbient', 'lightSize'])
      set(name, n[name] / 100)
    set('split', n.split / 100, n.splitX / 100, n.splitY / 100)
    set('splitRed', px.glasses ? 1 : 0)
    set('cutOn', px.cut ? 1 : 0)
    set('cutEdge', (n.cutEdge ?? 0) / 100)
    set('cutSoft', (n.cutSoft ?? 0) / 100)
    set('cutInvert', px.cutInvert ? 1 : 0)
    set('lift', n.liftR / 100, n.liftG / 100, n.liftB / 100)
    set('gammaC', n.gammaR / 100, n.gammaG / 100, n.gammaB / 100)
    set('gainC', n.gainR / 100, n.gainG / 100, n.gainB / 100)
    set('blurOn', n.blur > 0 ? 1 : 0)
    set('keyOn', px.keyColor ? 1 : 0)
    set('keyColor', ...(px.keyColor ?? [0, 0, 0]))
    set('curveOn', px.curves ? 1 : 0)
    set('lutOn', lut ? 1 : 0)
    set('lutSize', lut?.size ?? 1)
    set('lightOn', n.lightPower > 0 || n.lightAmbient !== 100 ? 1 : 0)
    set('lightPos', n.lightX / 100, n.lightY / 100)
    set('lightColor', ...px.lightColor)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    return this.canvas
  }
  close() {
    this.gl?.getExtension('WEBGL_lose_context')?.loseContext()
    this.gl = null
  }
}
/** The color of a table for a color that may lie between its steps. */
function between(values: ArrayLike<number>, from: number, size: number, c: number[]) {
  const x = c.map((v) => Math.max(0, Math.min(1, v)) * (size - 1)), a = x.map((v) => Math.min(size - 2, Math.floor(v))), out = [0, 0, 0]
  for (let k = 0; k < 8; k++) {
    const r = k & 1, g = (k >> 1) & 1, b = k >> 2, part = (i: number, up: number) => (up ? x[i] - a[i] : 1 - x[i] + a[i]), much = part(0, r) * part(1, g) * part(2, b)
    if (much) for (let i = 0; i < 3; i++) out[i] += much * values[from + (a[0] + r + (a[1] + g + (a[2] + b) * size) * size) * 3 + i]
  }
  return out
}
/** The same table with at most 33 steps for each color, which is an eighth of the size of the finest. */
export function coarser(lut: Lut, N = 33): Lut {
  if (lut.size <= N) return lut
  const data = new Uint8Array(N ** 3 * 3)
  for (let b = 0, at = 0; b < N; b++) for (let g = 0; g < N; g++) for (let r = 0; r < N; r++) for (const v of between(lut.data, 0, lut.size, [r / (N - 1), g / (N - 1), b / (N - 1)])) data[at++] = Math.round(v)
  return { ...lut, size: N, data }
}
/** A .cube file: a table over three colors, one curve for each color, or curves in front of a table. */
export function parseCube(source: string, name: string): Lut {
  let size = 0, line1 = 0
  const values: number[] = [], low = [0, 0, 0], high = [1, 1, 1]
  for (const raw of source.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const word = line.split(/\s+/), said = word[0].toUpperCase(), numbers = word.slice(1).map(Number)
    if (said === 'LUT_3D_SIZE') {
      size = numbers[0]
      if (!Number.isInteger(size) || size < 2 || size > 129) throw Error('This LUT size is not supported.')
    } else if (said === 'LUT_1D_SIZE') {
      line1 = numbers[0]
      if (!Number.isInteger(line1) || line1 < 2 || line1 > 65536) throw Error('This LUT size is not supported.')
    } else if (/^DOMAIN_(MIN|MAX)$/.test(said) && numbers.length >= 3) numbers.slice(0, 3).forEach((v, i) => ((said.endsWith('N') ? low : high)[i] = v))
    else if (/^LUT_[13]D_INPUT_RANGE$/.test(said) && numbers.length >= 2) (low.fill(numbers[0]), high.fill(numbers[1]))
    else if (/^[-+.\d]/.test(line)) {
      const row = word.map(Number)
      if (row.length < 3 || !row.slice(0, 3).every(Number.isFinite)) throw Error('Damaged .cube file.')
      values.push(row[0], row[1], row[2])
      if (values.length > (129 ** 3 + 65536) * 3) throw Error('This LUT is too large.')
    }
  }
  if ((!size && !line1) || values.length !== ((size && size ** 3) + line1) * 3) throw Error('The .cube file is incomplete.')
  if (!low.every((v, i) => Number.isFinite(v) && high[i] > v)) throw Error('Damaged .cube file.')
  const byte = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255), title = name.slice(0, 80)
  if (size && size <= 65 && !line1 && low.every((v) => !v) && high.every((v) => v === 1)) return { name: title, size, data: Uint8Array.from(values, byte) }
  // Everything else becomes a table over the colors from black to white.
  const N = Math.max(33, Math.min(65, size || 65)), data = new Uint8Array(N ** 3 * 3), from = line1 * 3
  const curve = (i: number, v: number) => {
    if (!line1) return v
    const x = Math.max(0, Math.min(1, v)) * (line1 - 1), a = Math.min(line1 - 2, Math.floor(x)), u = x - a
    return values[a * 3 + i] * (1 - u) + values[a * 3 + 3 + i] * u
  }
  const inputs = [0, 1, 2].map((i) => Array.from({ length: N }, (_, k) => curve(i, (k / (N - 1) - low[i]) / (high[i] - low[i]))))
  for (let b = 0, at = 0; b < N; b++) for (let g = 0; g < N; g++) for (let r = 0; r < N; r++) {
    const c = [inputs[0][r], inputs[1][g], inputs[2][b]]
    if (!size) for (const v of c) data[at++] = byte(v)
    else {
      for (const v of between(values, from, size, c)) data[at++] = byte(v)
    }
  }
  return { name: title, size: N, data }
}
/** Keep a table for this project and the next ones that are opened. The same one is there only once. */
export function keepLut(lut: Lut) {
  for (const [id, l] of luts) if (l.name === lut.name && l.size === lut.size && l.data.every((v, i) => v === lut.data[i])) return id
  const id = crypto.randomUUID()
  luts.set(id, lut)
  return id
}
