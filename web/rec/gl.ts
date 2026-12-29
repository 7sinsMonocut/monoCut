// Draws a scene with WebGL2: sharp scaling, crop, round corners, borders, shadow, colors, green screen,
// hidden areas and transitions. Runs in a worker or in the page.
import { lookOf, place, type Box, type Item, type Scene } from './model'

const VERT = `#version 300 es
uniform vec4 uBox; uniform vec2 uSize; uniform float uTurn, uPad; uniform vec4 uView;
out vec2 vAt;
void main(){
  vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vec2 p = (c - .5) * (uBox.zw + 2. * uPad);
  vAt = p;
  float s = sin(uTurn), k = cos(uTurn);
  vec2 q = uBox.xy + uBox.zw * .5 + vec2(p.x * k - p.y * s, p.x * s + p.y * k);
  q = (q / uSize - uView.xy) / uView.zw;
  gl_Position = vec4(q * 2. - 1., 0., 1.);
}`
const LAYER = `#version 300 es
precision highp float;
uniform sampler2D uTex; uniform int uKind; uniform vec4 uBox, uPart; uniform vec2 uTexSize, uFlip; uniform float uScale;
uniform float uOpacity, uRound, uBorder, uShadow; uniform vec4 uBorderColor, uColorA, uColorB; uniform float uSlope;
uniform vec4 uTone; uniform float uWarm; uniform int uKey; uniform vec3 uKeyColor, uKeySet; uniform vec2 uHide; uniform vec2 uSize; uniform vec4 uView;
in vec2 vAt; out vec4 o;
float edge(vec2 p, vec2 h, float r){ vec2 q = abs(p) - h + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }
vec4 cubic(vec2 uv){
  vec2 p = uv * uTexSize - .5, f = fract(p); p = floor(p);
  vec2 a = f * (-.5 + f * (1. - .5 * f)), b = 1. + f * f * (-2.5 + 1.5 * f), c = f * (.5 + f * (2. - 1.5 * f)), d = f * f * (-.5 + .5 * f);
  vec2 m = b + c, at = p + .5 + c / m, lo = p - .5, hi = p + 2.5;
  #define T(x, y) texture(uTex, vec2(x, y) / uTexSize)
  vec4 s = T(at.x, at.y) * m.x * m.y + T(at.x, lo.y) * m.x * a.y + T(at.x, hi.y) * m.x * d.y + T(lo.x, at.y) * a.x * m.y + T(hi.x, at.y) * d.x * m.y;
  return clamp(s / (m.x * m.y + m.x * a.y + m.x * d.y + a.x * m.y + d.x * m.y), 0., 1.);
}
vec4 pick(vec2 uv){
  vec2 k = uPart.zw * uTexSize / uBox.zw / uScale;
  float r = max(k.x, k.y);
  if (r < .97) return cubic(uv);
  if (r < 1.03) return texture(uTex, uv);
  // Smaller than the source: the average of everything that falls on this point.
  int n = int(clamp(ceil(r), 2., 6.)); vec2 step_ = k / uTexSize / float(n); vec4 sum = vec4(0.);
  for (int y = 0; y < n; y++) for (int x = 0; x < n; x++) sum += texture(uTex, uv + (vec2(x, y) + .5 - float(n) * .5) * step_);
  return sum / float(n * n);
}
vec3 yuv(vec3 c){ return vec3(dot(c, vec3(.2126, .7152, .0722)), dot(c, vec3(-.1146, -.3854, .5)), dot(c, vec3(.5, -.4542, -.0458))); }
void main(){
  vec2 h = uBox.zw * .5; float r = min(h.x, h.y) * uRound, d = edge(vAt, h, r), aa = 1. / uScale;
  float cover = clamp(.5 - d / aa, 0., 1.);
  vec2 q = vAt / uBox.zw * uFlip + .5; vec4 c;
  if (uKind == 1) { float t = clamp(dot(q - .5, vec2(sin(uSlope), -cos(uSlope))) / (abs(sin(uSlope)) + abs(cos(uSlope))) + .5, 0., 1.); c = mix(uColorA, uColorB, t); c.rgb *= c.a; }
  else if (uKind == 2) {
    // What lies below, blurred or in blocks. Coarse copies make both cheap.
    vec2 at = gl_FragCoord.xy; float s = uHide.x;
    if (uHide.y > .5) at = (floor(at / s) + .5) * s;
    float lod = max(0., log2(s) - (uHide.y > .5 ? 1. : 1.5)); vec2 px = vec2(s * .5); vec4 sum = vec4(0.); float all = 0.;
    for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) { float w = uHide.y > .5 ? (abs(x) < 2 && abs(y) < 2 ? 1. : 0.) : exp(-float(x * x + y * y) * .35); sum += textureLod(uTex, (at + vec2(x, y) * px * (uHide.y > .5 ? .6 : 1.)) / uSize, lod) * w; all += w; }
    c = vec4((sum / all).rgb, 1.);
  }
  else {
    c = pick(uPart.xy + q * uPart.zw);
    if (uKey == 1 && c.a > 0.) {
      vec3 rgb = c.rgb / c.a, a = yuv(rgb), b = yuv(uKeyColor); float far = distance(a.yz, b.yz), m = smoothstep(uKeySet.x, uKeySet.x + uKeySet.y, far);
      // Light that the screen throws on hair and shoulders.
      vec2 dir = normalize(b.yz + 1e-5); float spill = max(0., dot(a.yz, dir)) * uKeySet.z; vec2 uvz = a.yz - dir * spill;
      rgb = vec3(a.x + 1.5748 * uvz.y, a.x - .1873 * uvz.x - .4681 * uvz.y, a.x + 1.8556 * uvz.x); c = vec4(clamp(rgb, 0., 1.), 1.) * (c.a * m);
    }
    if (c.a > 0.) {
      vec3 x = c.rgb / c.a; x.r += uWarm; x.b -= uWarm;
      x = (x - .5) * uTone.y + .5 + uTone.x; float l = dot(x, vec3(.2126, .7152, .0722)); x = mix(vec3(l), x, uTone.z);
      c.rgb = pow(clamp(x, 0., 1.), vec3(uTone.w)) * c.a;
    }
  }
  if (uBorder > 0.) c = mix(c, uBorderColor, clamp(.5 + (d + uBorder) / aa, 0., 1.));
  c *= cover;
  if (uShadow > 0.) { float away = edge(vAt - vec2(0., uShadow * .25), h, r); c += vec4(0., 0., 0., 1.) * (1. - c.a) * .55 * (1. - smoothstep(-uShadow * .4, uShadow, away)); }
  o = c * uOpacity;
}`
const MIX = `#version 300 es
precision highp float;
uniform sampler2D uA, uB; uniform float uT; uniform int uKind; uniform vec2 uSize; in vec2 vAt; out vec4 o;
vec3 soft(sampler2D s, vec2 at, float r){ vec3 c = vec3(0.); float n = 0.; for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) { c += textureLod(s, at + vec2(x, y) * r / uSize, max(0., log2(max(r, 1.)))).rgb; n++; } return c / n; }
void main(){
  vec2 p = vAt / uSize + .5; vec3 a, b; vec2 up = vec2(p.x, 1. - p.y);
  if (uKind == 0) { o = vec4(texture(uA, up).rgb, 1.); return; }
  if (uKind == 2) { o = vec4(up.x < 1. - uT ? texture(uA, up + vec2(uT, 0.)).rgb : texture(uB, up - vec2(1. - uT, 0.)).rgb, 1.); return; }
  a = texture(uA, up).rgb; b = texture(uB, up).rgb; float m = uT;
  if (uKind == 3) m = 1. - smoothstep(uT * 1.1 - .1, uT * 1.1, up.x);
  if (uKind == 4) { vec2 q = (up - .5) * uSize; float r = length(uSize) * .52 * uT; m = 1. - smoothstep(r - 2., r + 2., length(q)); }
  if (uKind == 5) { float r = sin(uT * 3.14159) * uSize.y * .03; if (r > .5) { a = soft(uA, up, r); b = soft(uB, up, r); } m = smoothstep(.3, .7, uT); }
  o = vec4(mix(a, b, m), 1.);
}`
const KIND: Record<string, number> = { fade: 1, slide: 2, wipe: 3, circle: 4, blur: 5 }

export type Input = VideoFrame | ImageBitmap | HTMLVideoElement
interface Texture { tex: WebGLTexture; w: number; h: number }
interface Program { program: WebGLProgram; at: Record<string, WebGLUniformLocation | null> }
interface Surface { tex: WebGLTexture; frame: WebGLFramebuffer; levels: number }
/** How a source looks that needs no picture. */
export interface Paint { hide?: boolean; colors?: [string, string, number] }

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255 || 0)
export class Painter {
  readonly gl: WebGL2RenderingContext
  private layer: Program
  private mixer: Program
  private textures = new Map<string, Texture>()
  private surfaces: Surface[] = []
  private below?: Surface
  /** Bound while a plain color is drawn. A picture that is drawn on must never be an input too. */
  private blank: WebGLTexture
  constructor(readonly canvas: OffscreenCanvas | HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, desynchronized: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' }) as WebGL2RenderingContext | null
    if (!gl) throw Error('The recorder needs WebGL2, which this browser does not have.')
    this.gl = gl
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    this.layer = this.program(LAYER)
    this.mixer = this.program(MIX)
    gl.bindVertexArray(gl.createVertexArray())
    this.blank = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, this.blank)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4))
    this.edges(gl.LINEAR)
    this.resize(canvas.width, canvas.height)
  }
  private program(fragment: string): Program {
    const gl = this.gl, program = gl.createProgram()!
    for (const [type, text] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const s = gl.createShader(type)!
      gl.shaderSource(s, text)
      gl.compileShader(s)
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s) || 'The recorder could not start its graphics.')
      gl.attachShader(program, s)
    }
    gl.linkProgram(program)
    const at: Program['at'] = {}
    for (let i = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) - 1; i >= 0; i--) {
      const { name } = gl.getActiveUniform(program, i)!
      at[name] = gl.getUniformLocation(program, name)
    }
    return { program, at }
  }
  private surface(): Surface {
    const gl = this.gl, { width, height } = this.canvas, levels = Math.floor(Math.log2(Math.max(width, height))) + 1, tex = gl.createTexture()!, frame = gl.createFramebuffer()!
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.texStorage2D(gl.TEXTURE_2D, levels, gl.RGBA8, width, height)
    this.edges(gl.LINEAR_MIPMAP_LINEAR)
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
    return { tex, frame, levels }
  }
  private edges(min: number) {
    const gl = this.gl
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, min)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  }
  resize(width: number, height: number) {
    const gl = this.gl
    this.canvas.width = width
    this.canvas.height = height
    for (const s of [...this.surfaces, ...(this.below ? [this.below] : [])]) (gl.deleteTexture(s.tex), gl.deleteFramebuffer(s.frame))
    this.surfaces = [this.surface(), this.surface()]
    this.below = undefined
  }
  /** New picture of a source. Returns true when its size changed. */
  update(id: string, input: Input) {
    const gl = this.gl, w = 'displayWidth' in input ? input.displayWidth : 'videoWidth' in input ? input.videoWidth : input.width, h = 'displayHeight' in input ? input.displayHeight : 'videoHeight' in input ? input.videoHeight : input.height
    if (!w || !h) return false
    let t = this.textures.get(id)
    const changed = !t || t.w !== w || t.h !== h
    if (!t) {
      t = { tex: gl.createTexture()!, w, h }
      this.textures.set(id, t)
      gl.bindTexture(gl.TEXTURE_2D, t.tex)
      this.edges(gl.LINEAR)
    } else gl.bindTexture(gl.TEXTURE_2D, t.tex)
    t.w = w
    t.h = h
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, input)
    return changed
  }
  size(id: string) {
    const t = this.textures.get(id)
    return t && { w: t.w, h: t.h }
  }
  drop(id: string) {
    const t = this.textures.get(id)
    if (t) this.gl.deleteTexture(t.tex)
    this.textures.delete(id)
  }
  private scene(into: Surface, scene: Scene, paints: Record<string, Paint>, view: Box) {
    const gl = this.gl, { width: W, height: H } = this.canvas, u = this.layer.at, zoom = 1 / view.w
    gl.bindFramebuffer(gl.FRAMEBUFFER, into.frame)
    gl.viewport(0, 0, W, H)
    const [r, g, b] = rgb(scene.color)
    gl.clearColor(r, g, b, 1)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.useProgram(this.layer.program)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.activeTexture(gl.TEXTURE0)
    gl.uniform1i(u.uTex, 0)
    gl.uniform2f(u.uSize, W, H)
    gl.uniform4f(u.uView, view.x, view.y, view.w, view.h)
    gl.uniform1f(u.uScale, zoom)
    for (const i of scene.items) {
      if (!i.shown) continue
      const paint = paints[i.source], t = this.textures.get(i.source), opacity = lookOf<number>(i, 'opacity') / 100
      if ((!paint && !t) || opacity <= 0) continue
      const { box, part } = place(i, paint ? undefined : t, W, H), unit = H / 1080
      // Straight pictures land on whole pixels, which keeps small text sharp.
      if (!i.turn && zoom === 1) {
        const x = Math.round(box.x), y = Math.round(box.y)
        box.w = Math.max(1, Math.round(box.x + box.w) - x)
        box.h = Math.max(1, Math.round(box.y + box.h) - y)
        box.x = x
        box.y = y
      }
      const shadow = lookOf<number>(i, 'shadow') * unit, border = lookOf<number>(i, 'border') * unit
      gl.uniform4f(u.uBox, box.x, box.y, box.w, box.h)
      gl.uniform1f(u.uTurn, (i.turn * Math.PI) / 180)
      gl.uniform1f(u.uPad, shadow * 1.3 + 1)
      gl.uniform1f(u.uOpacity, Math.min(1, opacity))
      gl.uniform1f(u.uRound, lookOf<number>(i, 'round') / 100)
      gl.uniform1f(u.uBorder, border)
      gl.uniform1f(u.uShadow, shadow)
      gl.uniform4f(u.uBorderColor, ...(rgb(lookOf<string>(i, 'borderColor')) as [number, number, number]), 1)
      if (paint?.colors) {
        gl.bindTexture(gl.TEXTURE_2D, this.blank)
        gl.uniform1i(u.uKind, 1)
        gl.uniform4f(u.uColorA, ...(rgb(paint.colors[0]) as [number, number, number]), 1)
        gl.uniform4f(u.uColorB, ...(rgb(paint.colors[1]) as [number, number, number]), 1)
        gl.uniform1f(u.uSlope, (paint.colors[2] * Math.PI) / 180)
        gl.uniform2f(u.uFlip, 1, 1)
      } else if (paint?.hide) {
        // Looks at a copy, because a picture cannot be read while it is drawn on.
        const copy = (this.below ??= this.surface())
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, into.frame)
        gl.bindTexture(gl.TEXTURE_2D, copy.tex)
        gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, W, H)
        gl.generateMipmap(gl.TEXTURE_2D)
        gl.bindFramebuffer(gl.FRAMEBUFFER, into.frame)
        gl.uniform1i(u.uKind, 2)
        gl.uniform2f(u.uHide, Math.max(4, (lookOf<number>(i, 'strength') / 100) * 80 * unit * zoom), lookOf<boolean>(i, 'pixels') ? 1 : 0)
      } else if (t) {
        gl.uniform1i(u.uKind, 0)
        gl.bindTexture(gl.TEXTURE_2D, t.tex)
        gl.uniform2f(u.uTexSize, t.w, t.h)
        gl.uniform4f(u.uPart, part.x, part.y, part.w, part.h)
        gl.uniform2f(u.uFlip, lookOf<boolean>(i, 'flipX') ? -1 : 1, lookOf<boolean>(i, 'flipY') ? -1 : 1)
        gl.uniform4f(u.uTone, lookOf<number>(i, 'bright') / 200, 1 + lookOf<number>(i, 'contrast') / 100, lookOf<number>(i, 'color') / 100, 1 / Math.max(0.1, lookOf<number>(i, 'gamma')))
        gl.uniform1f(u.uWarm, lookOf<number>(i, 'warm') / 600)
        gl.uniform1i(u.uKey, lookOf<boolean>(i, 'key') ? 1 : 0)
        gl.uniform3f(u.uKeyColor, ...(rgb(lookOf<string>(i, 'keyColor')) as [number, number, number]))
        gl.uniform3f(u.uKeySet, lookOf<number>(i, 'keyNear') / 200, Math.max(0.004, lookOf<number>(i, 'keySoft') / 200), lookOf<number>(i, 'keySpill') / 100)
      }
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    }
    gl.disable(gl.BLEND)
  }
  /** Draws one scene, or two of them during a transition, to the canvas and where else it is needed. */
  draw(a: Scene, paints: Record<string, Paint>, view: Box, change?: { to: Scene; kind: string; t: number }, also?: WebGLFramebuffer) {
    const gl = this.gl, { width: W, height: H } = this.canvas, u = this.mixer.at, kind = change ? (KIND[change.kind] ?? 1) : 0
    this.scene(this.surfaces[0], a, paints, view)
    if (change) this.scene(this.surfaces[1], change.to, paints, view)
    if (kind === 5) for (const s of this.surfaces) (gl.bindTexture(gl.TEXTURE_2D, s.tex), gl.generateMipmap(gl.TEXTURE_2D))
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, W, H)
    gl.useProgram(this.mixer.program)
    gl.uniform4f(u.uBox, 0, 0, W, H)
    gl.uniform2f(u.uSize, W, H)
    gl.uniform1f(u.uTurn, 0)
    gl.uniform1f(u.uPad, 0)
    gl.uniform4f(u.uView, 0, 0, 1, 1)
    gl.uniform1i(u.uKind, kind)
    gl.uniform1f(u.uT, change?.t ?? 0)
    this.sample(0, this.surfaces[0], kind === 5)
    this.sample(1, this.surfaces[1], kind === 5)
    gl.uniform1i(u.uA, 0)
    gl.uniform1i(u.uB, 1)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    if (also) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, also)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    }
    gl.activeTexture(gl.TEXTURE0)
  }
  private sample(unit: number, s: Surface, levels: boolean) {
    const gl = this.gl
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, s.tex)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, levels ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR)
  }
  close() {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
}
/** Two scenes for the "move" transition: sources in both glide, others fade. */
export function between(a: Scene, b: Scene, t: number): Scene {
  const mixed = (x: number, y: number) => x + (y - x) * t, items: Item[] = [], left = [...a.items]
  const fade = (i: Item, k: number): Item => ({ ...i, look: { ...i.look, opacity: lookOf<number>(i, 'opacity') * k } })
  for (const to of b.items) {
    if (!to.shown) continue
    const k = left.findIndex((i) => i.shown && i.source === to.source)
    if (k < 0) {
      items.push(fade(to, t))
      continue
    }
    const from = left.splice(k, 1)[0], look = { ...(t < 0.5 ? from.look : to.look) }
    for (const n of ['opacity', 'round', 'border', 'shadow', 'bright', 'contrast', 'color', 'warm']) look[n] = mixed(lookOf<number>(from, n), lookOf<number>(to, n))
    items.push({ ...to, x: mixed(from.x, to.x), y: mixed(from.y, to.y), w: mixed(from.w, to.w), h: mixed(from.h, to.h), turn: mixed(from.turn, to.turn), crop: to.crop.map((v, n) => mixed(from.crop[n], v)) as Item['crop'], look })
  }
  const c = rgb(a.color).map((v, i) => Math.round(mixed(v, rgb(b.color)[i]) * 255).toString(16).padStart(2, '0')).join('')
  return { ...b, color: '#' + c, items: [...left.filter((i) => i.shown).map((i) => fade(i, 1 - t)), ...items] }
}
