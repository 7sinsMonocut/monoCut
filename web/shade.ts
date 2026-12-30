// Runs small shaders on one shared WebGL2 surface: stacked effects and drawn backgrounds.
// A shader is only built when something uses it.
import { rgb } from './look'
import { EFFECTS, sourceOf, type Stack, type Step } from './stylize'

const VERT = `#version 300 es
in vec2 p; out vec2 uv; void main(){ uv = p*.5+.5; gl_Position = vec4(p,0.,1.); }`
const HEAD = `#version 300 es
precision highp float; in vec2 uv; out vec4 o; uniform sampler2D tex; uniform vec2 size; uniform float time, unit, since, left;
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

/** Seconds since the item began, and until it ends. */
export type Span = [since: number, left: number]
type Program = { id: WebGLProgram; at: Map<string, WebGLUniformLocation | null> }
type Values = Record<string, number | number[]>
type Room = { tex: WebGLTexture; fbo: WebGLFramebuffer; w: number; h: number }
/** The whole text for one pass of an effect. A plug-in brings its own. */
const textOf = (step: string) => {
  const [id, part] = step.split('~'), runs = EFFECTS[id]?.runs
  return runs ? runs[+part].frag : EFFECT + sourceOf(step)
}
class Shade {
  readonly canvas = document.createElement('canvas')
  private gl: WebGL2RenderingContext | null
  private programs = new Map<string, Program>()
  private broken = new Set<string>()
  private source?: WebGLTexture
  private second?: WebGLTexture
  /** The plug-in that drew last, and when the graphics card gave up on one. */
  private last = ''
  private gaveUp = { name: '', at: -1e9 }
  private none?: WebGLTexture
  private rooms = new Map<number | string, Room>()
  constructor() {
    this.gl = this.canvas.getContext('webgl2', { premultipliedAlpha: true, antialias: false, depth: false })
    if (this.gl) this.setup(this.gl)
    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault()
      this.gl = null
      // Once may be chance, such as a computer that slept. Twice in a row it is too much for this graphics card.
      if (this.last && this.gaveUp.name === this.last && performance.now() - this.gaveUp.at < 60000) this.broken.add(this.last)
      this.gaveUp = { name: this.last, at: performance.now() }
    })
    this.canvas.addEventListener('webglcontextrestored', () => {
      this.gl = this.canvas.getContext('webgl2')
      this.programs.clear()
      this.rooms.clear()
      if (this.gl) this.setup(this.gl)
    })
  }
  private setup(gl: WebGL2RenderingContext) {
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    this.source = this.texture(gl)
    this.second = this.texture(gl)
    this.none = this.texture(gl)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4))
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
  private room(gl: WebGL2RenderingContext, i: number | string, w: number, h: number) {
    const r = this.rooms.get(i) ?? { tex: this.texture(gl), fbo: gl.createFramebuffer()!, w: 0, h: 0 }
    this.rooms.set(i, r)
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
  /** The passes of a plug-in. Those in between go to pictures with a name, which the later ones look at. */
  private plug(gl: WebGL2RenderingContext, s: Step, from: WebGLTexture, next: WebGLTexture, u: number, to: Room, unit: number, time: number): boolean {
    const [id, , sign] = s.id.split('~'), done = new Set<string>()
    for (const [i, run] of (EFFECTS[id]?.runs ?? []).entries()) {
      const name = `${id}~${i}~${sign}`
      if (this.broken.has(name)) return false
      let p: Program
      try {
        p = this.program(gl, name, () => textOf(name))
      } catch (e) {
        this.broken.add(name)
        console.warn(e)
        return false
      }
      this.last = name
      const [w, h] = run.size?.(to.w, to.h) ?? [to.w, to.h], key = 'plug:' + run.to
      // A pass that looks at the picture it draws gets another one to draw on.
      const room = run.to ? this.room(gl, done.has(run.to) ? 'spare' : key, w, h) : to
      gl.useProgram(p.id)
      const shown = [['mc_tex', from], ['mc_tex2', next], ...run.reads.map((n) => ['mc_to_' + n, done.has(n) ? this.rooms.get('plug:' + n)!.tex : this.none!])] as [string, WebGLTexture][]
      shown.forEach(([n, tex], k) => {
        gl.activeTexture(gl.TEXTURE0 + k)
        gl.bindTexture(gl.TEXTURE_2D, tex)
        gl.uniform1i(gl.getUniformLocation(p.id, n), k)
      })
      // Points that the shader leaves out stay empty.
      gl.bindFramebuffer(gl.FRAMEBUFFER, room.fbo)
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
      const values = { size: [w, h], time, unit, u, ...s.n, ...Object.fromEntries(Object.entries(s.c).map(([k, v]) => [k, rgb(v)])) }
      this.pass(gl, p, from, room.fbo, w, h, Object.fromEntries(Object.entries(values).map(([k, v]) => ['mc_' + k, v])))
      if (!run.to) return true
      if (done.has(run.to)) {
        const old = this.rooms.get(key)!
        this.rooms.set(key, room).set('spare', old)
      }
      done.add(run.to)
    }
    return false
  }
  private upload(gl: WebGL2RenderingContext, to: WebGLTexture, image: HTMLCanvasElement) {
    gl.disable(gl.BLEND)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, to)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image)
  }
  /** From one picture to the next with a transition from a plug-in. `u` runs from 0 to 1. Gives null when this graphics card cannot do it. */
  cross(a: HTMLCanvasElement, b: HTMLCanvasElement, s: Step, u: number, unit: number, time: number): HTMLCanvasElement | null | undefined {
    const gl = this.gl, { width: w, height: h } = a
    if (!gl) return
    this.resize(w, h)
    this.upload(gl, this.source!, a)
    this.upload(gl, this.second!, b)
    const to = this.room(gl, 0, w, h)
    if (!this.plug(gl, { ...s, id: `${s.id}~0~${EFFECTS[s.id].mark}` }, this.source!, this.second!, u, to, unit, time)) return null
    this.pass(gl, this.program(gl, ':out', () => OUT), to.tex, null, w, h, {})
    return this.canvas
  }
  /** Run a stack over a picture. `unit` is one percent of the frame height in pixels of this picture.
   * `time` is the clock of the item, which may begin in the middle of a clip. */
  effects(image: HTMLCanvasElement, stack: Stack, unit: number, time: number, [since, left]: Span = [time, 3600]): HTMLCanvasElement | undefined {
    const gl = this.gl,
      { width: w, height: h } = image
    if (!gl) return
    this.resize(w, h)
    this.upload(gl, this.source!, image)
    let now = this.source!,
      i = 0
    for (const s of stack.steps) {
      if (this.broken.has(s.id)) continue
      if (EFFECTS[s.id.split('~')[0]]?.runs) {
        const to = this.room(gl, i % 2, w, h)
        if (this.plug(gl, s, now, this.none!, 0, to, unit, time)) (now = to.tex), i++
        continue
      }
      let p: Program
      try {
        p = this.program(gl, s.id, () => textOf(s.id))
      } catch (e) {
        // A formula from somewhere else may not work on this graphics card. The rest of the picture still does.
        if (!s.id.includes('~')) throw e
        this.broken.add(s.id)
        console.warn(e)
        continue
      }
      const to = this.room(gl, i++ % 2, w, h)
      this.pass(gl, p, now, to.fbo, w, h, { unit, time, since, left, ...s.n, ...Object.fromEntries(Object.entries(s.c).map(([k, v]) => [k, rgb(v)])) })
      now = to.tex
    }
    this.pass(gl, this.program(gl, ':out', () => OUT), now, null, w, h, {})
    return this.canvas
  }
  /** What the graphics card says against a pass, or nothing when it is fine. */
  problem(step: string): string | undefined {
    if (!this.gl) return
    try {
      this.program(this.gl, step, () => textOf(step))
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
