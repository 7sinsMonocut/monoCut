// Runs small shaders on one shared WebGL2 surface: stacked effects and drawn backgrounds.
// A shader is only built when something uses it.
import { rgb } from './look'
import { sourceOf, type Stack } from './stylize'

const VERT = `#version 300 es
in vec2 p; out vec2 uv; void main(){ uv = p*.5+.5; gl_Position = vec4(p,0.,1.); }`
const HEAD = `#version 300 es
precision highp float; in vec2 uv; out vec4 o; uniform sampler2D tex; uniform vec2 size; uniform float time, unit;
const vec3 LUMA = vec3(.2126,.7152,.0722);
float hash(vec2 p){ vec3 q = fract(vec3(p.xyx)*.1031); q += dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.)),f.x),f.y); }
float fbm(vec2 p){ float s = 0., a = .5; for(int i=0;i<5;i++){ s += noise(p)*a; p = mat2(1.6,1.2,-1.2,1.6)*p+7.1; a *= .5; } return s; }
float drift(vec2 p, float z){ float i = floor(z), f = fract(z); f = f*f*(3.-2.*f); return mix(noise(p+vec2(i*37.1,i*17.3)),noise(p+vec2(i*37.1+37.1,i*17.3+17.3)),f); }
float folded(vec2 p, float z, float fine, float rest, float fold){ float s = 0., k = 0., a = 1.; for(int i=0;i<10;i++){ float w = clamp(fine-float(i),0.,1.)*a; if(w <= 0.) break; float n = drift(p+float(i)*19.7,z+float(i)*.37); if(fold > .5) n = fold > 1.5 ? 1.-abs(n*2.-1.) : abs(n*2.-1.); s += n*w; k += w; p *= 1.7857; a *= rest; } return s/max(k,.001); }
float clouded(vec2 p, float z, float fine, float rest){ return folded(p,z,fine,rest,0.); }
mat2 rot(float a){ float c = cos(a), s = sin(a); return mat2(c,s,-s,c); }
`
/** Row 0 of every texture is the top of the picture, so \`at\` runs down from the top left. */
const EFFECT = HEAD + `
vec4 pick(vec2 at){ return textureLod(tex, at, 0.); }
vec3 plain(vec4 c){ return c.a > 0. ? c.rgb/c.a : vec3(0.); }
vec2 plane(vec2 at){ return (at-.5)*size/size.y; }
vec2 paper(vec2 p){ return p*size.y/size+.5; }
vec2 spot(float x, float y){ return plane(vec2(x,y)*.01); }
vec3 bright(vec2 at, float level){ vec4 c = pick(at); return c.rgb*smoothstep(level*.9, level*.9+.18, dot(plain(c),LUMA)); }
vec4 lit(vec4 c, vec3 light){ light = clamp(light,0.,1.)*c.a; return vec4(c.rgb+light-c.rgb*light/max(c.a,.001), c.a); }
float edge(vec2 at, vec2 e){ vec3 a = pick(at-e).rgb, b = pick(at+vec2(e.x,-e.y)).rgb, c = pick(at+vec2(-e.x,e.y)).rgb, d = pick(at+e).rgb; vec3 g = abs(a-d)+abs(b-c); return max(g.r,max(g.g,g.b)); }
float halo(vec2 at, float r){ float s = 0., w = 0., j = hash(at*size)*6.2832; for(int i=0;i<56;i++){ float k = sqrt((float(i)+.5)/56.), g = exp(-k*k*2.2), q = float(i)*2.39996+j; s += pick(at+vec2(cos(q),sin(q))*k*r/size).a*g; w += g; } return s/w; }
`
const OUT = `#version 300 es
precision highp float; in vec2 uv; out vec4 o; uniform sampler2D tex; void main(){ o = texture(tex, vec2(uv.x,1.-uv.y)); }`

type Program = { id: WebGLProgram; at: Map<string, WebGLUniformLocation | null> }
type Values = Record<string, number | number[]>
class Shade {
  readonly canvas = document.createElement('canvas')
  private gl: WebGL2RenderingContext | null
  private programs = new Map<string, Program>()
  private broken = new Set<string>()
  private source?: WebGLTexture
  private rooms: { tex: WebGLTexture; fbo: WebGLFramebuffer; w: number; h: number }[] = []
  constructor() {
    this.gl = this.canvas.getContext('webgl2', { premultipliedAlpha: true, antialias: false, depth: false })
    if (this.gl) this.setup(this.gl)
    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault()
      this.gl = null
    })
    this.canvas.addEventListener('webglcontextrestored', () => {
      this.gl = this.canvas.getContext('webgl2')
      this.programs.clear()
      this.rooms = []
      if (this.gl) this.setup(this.gl)
    })
  }
  private setup(gl: WebGL2RenderingContext) {
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    this.source = this.texture(gl)
  }
  private texture(gl: WebGL2RenderingContext) {
    const tex = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, tex)
    // Whatever looks past the edge finds the picture mirrored, never a gap.
    for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, p, gl.MIRRORED_REPEAT)
    for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.LINEAR)
    return tex
  }
  private program(gl: WebGL2RenderingContext, name: string, frag: () => string) {
    const known = this.programs.get(name)
    if (known) return known
    const id = gl.createProgram()!
    for (const [type, code] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, frag()]] as const) {
      const shader = gl.createShader(type)!
      gl.shaderSource(shader, code)
      gl.compileShader(shader)
      if (!gl.isContextLost() && !gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(`Shader "${name}" failed: ${gl.getShaderInfoLog(shader)}`)
      gl.attachShader(id, shader)
    }
    gl.bindAttribLocation(id, 0, 'p')
    gl.linkProgram(id)
    const made = { id, at: new Map() }
    this.programs.set(name, made)
    return made
  }
  private pass(gl: WebGL2RenderingContext, p: Program, from: WebGLTexture | undefined, to: WebGLFramebuffer | null, w: number, h: number, values: Values) {
    gl.useProgram(p.id)
    gl.bindFramebuffer(gl.FRAMEBUFFER, to)
    gl.viewport(0, 0, w, h)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, from ?? null)
    for (const [name, v] of Object.entries({ size: [w, h], ...values })) {
      if (!p.at.has(name)) p.at.set(name, gl.getUniformLocation(p.id, name))
      const at = p.at.get(name)!
      if (typeof v === 'number') gl.uniform1f(at, v)
      else if (v.length === 2) gl.uniform2f(at, v[0], v[1])
      else gl.uniform3f(at, v[0], v[1], v[2])
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
  private room(gl: WebGL2RenderingContext, i: number, w: number, h: number) {
    const r = (this.rooms[i] ??= { tex: this.texture(gl), fbo: gl.createFramebuffer()!, w: 0, h: 0 })
    if (r.w !== w || r.h !== h) {
      gl.bindTexture(gl.TEXTURE_2D, r.tex)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
      gl.bindFramebuffer(gl.FRAMEBUFFER, r.fbo)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, r.tex, 0)
      Object.assign(r, { w, h })
    }
    return r
  }
  private resize(w: number, h: number) {
    if (this.canvas.width !== w) this.canvas.width = w
    if (this.canvas.height !== h) this.canvas.height = h
  }
  /** Run a stack over a picture. `unit` is one percent of the frame height in pixels of this picture. */
  effects(image: HTMLCanvasElement, stack: Stack, unit: number, time: number): HTMLCanvasElement | undefined {
    const gl = this.gl,
      { width: w, height: h } = image
    if (!gl) return
    this.resize(w, h)
    gl.disable(gl.BLEND)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.source!)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image)
    let now = this.source,
      i = 0
    for (const s of stack.steps) {
      if (this.broken.has(s.id)) continue
      let p: Program
      try {
        p = this.program(gl, s.id, () => EFFECT + sourceOf(s.id))
      } catch (e) {
        // A formula from somewhere else may not work on this graphics card. The rest of the picture still does.
        if (!s.id.includes('~')) throw e
        this.broken.add(s.id)
        console.warn(e)
        continue
      }
      const to = this.room(gl, i++ % 2, w, h)
      this.pass(gl, p, now, to.fbo, w, h, { unit, time, ...s.n, ...Object.fromEntries(Object.entries(s.c).map(([k, v]) => [k, rgb(v)])) })
      now = to.tex
    }
    this.pass(gl, this.program(gl, ':out', () => OUT), now, null, w, h, {})
    return this.canvas
  }
  /** What the graphics card says against a pass, or nothing when it is fine. */
  problem(step: string): string | undefined {
    if (!this.gl) return
    try {
      this.program(this.gl, step, () => EFFECT + sourceOf(step))
    } catch (e) {
      return (e as Error).message
    }
  }
  /** Draw a picture from nothing. */
  scene(name: string, code: () => string, w: number, h: number, values: Values): HTMLCanvasElement | undefined {
    const gl = this.gl
    if (!gl) return
    this.resize(w, h)
    gl.disable(gl.BLEND)
    this.pass(gl, this.program(gl, 'scene:' + name, () => HEAD + code()), undefined, null, w, h, values)
    return this.canvas
  }
}
let one: Shade | undefined
export const shade = () => (one ??= new Shade())
