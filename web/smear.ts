// Motion blur. While the shutter is open an item is in many places, and the picture is the mean of them.
// One shader pass looks the item up in all of these places, so a wide movement costs hardly more than a small one.

/** Where an item lies: middle, size and turn in pixels of the frame. A negative size is a mirrored picture. */
export interface Spot {
  cx: number
  cy: number
  w: number
  h: number
  /** Degrees. */
  rotation: number
}
/** Milliseconds the shutter is open at 100 %: one frame of a film. The same for every frame rate, so preview and export agree. */
export const EXPOSURE = 1000 / 24
const MOST = 96

const VERT = `#version 300 es
in vec2 p; void main(){ gl_Position = vec4(p,0.,1.); }`
const FRAG = `#version 300 es
precision highp float; uniform sampler2D tex; uniform vec2 from; uniform float tall, many, rough, fine; uniform vec4 crop; uniform vec4 spot[${MOST}]; uniform vec2 turn[${MOST}]; out vec4 o;
void main(){
  vec2 at = vec2(gl_FragCoord.x, tall-gl_FragCoord.y)+from;
  // Between far steps every pixel looks at a slightly different moment, which hides the steps.
  float j = rough*(fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))))-.5);
  vec4 sum = vec4(0.);
  int n = int(many);
  for(int i=0;i<n;i++){
    float x = clamp(float(i)+j, 0., many-1.); int a = int(x), b = min(a+1,n-1); float f = x-float(a);
    vec4 s = mix(spot[a],spot[b],f); vec2 t = normalize(mix(turn[a],turn[b],f)), d = at-s.xy;
    vec2 q = vec2(d.x*t.x+d.y*t.y, d.y*t.x-d.x*t.y)/s.zw+.5;
    // The edge of the picture is one pixel soft.
    vec2 e = min(q-crop.xy, crop.zw-q)*abs(s.zw)+.5;
    float c = clamp(e.x,0.,1.)*clamp(e.y,0.,1.);
    if(c > 0.) sum += textureLod(tex, clamp(q,crop.xy,crop.zw), fine)*c;
  }
  o = sum/many;
}`

class Smear {
  readonly canvas = document.createElement('canvas')
  private gl: WebGL2RenderingContext | null
  private program?: WebGLProgram
  private at = new Map<string, WebGLUniformLocation | null>()
  constructor() {
    this.gl = this.canvas.getContext('webgl2', { premultipliedAlpha: true, antialias: false, depth: false })
    if (this.gl) this.setup(this.gl)
    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault()
      this.gl = null
    })
    this.canvas.addEventListener('webglcontextrestored', () => {
      this.gl = this.canvas.getContext('webgl2')
      if (this.gl) this.setup(this.gl)
    })
  }
  private setup(gl: WebGL2RenderingContext) {
    const program = (this.program = gl.createProgram()!)
    for (const [type, code] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const) {
      const shader = gl.createShader(type)!
      gl.shaderSource(shader, code)
      gl.compileShader(shader)
      if (!gl.isContextLost() && !gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error('Motion blur failed: ' + gl.getShaderInfoLog(shader))
      gl.attachShader(program, shader)
    }
    gl.bindAttribLocation(program, 0, 'p')
    gl.linkProgram(program)
    this.at.clear()
    for (const n of ['from', 'tall', 'many', 'rough', 'fine', 'crop', 'spot', 'turn']) this.at.set(n, gl.getUniformLocation(program, n))
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
    for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.disable(gl.BLEND)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
  }
  /** The part `area` of the frame with a picture `iw` wide at all of its spots. `far` is the longest way between two of them in pixels. */
  draw(image: TexImageSource, iw: number, crop: [number, number, number, number], spots: Spot[], area: [x: number, y: number, w: number, h: number], far: number): HTMLCanvasElement | undefined {
    const gl = this.gl, [x, y, w, h] = area
    if (!gl || w > gl.getParameter(gl.MAX_TEXTURE_SIZE) || h > gl.getParameter(gl.MAX_TEXTURE_SIZE)) return
    // Growing only: a new size for every frame of a movement would cost more than the drawing.
    if (this.canvas.width < w) this.canvas.width = w
    if (this.canvas.height < h) this.canvas.height = h
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image)
    // A picture shown much smaller than it is, or looked up in far steps, is read from smaller copies of itself.
    const shrink = iw / Math.max(1, Math.max(...spots.map((s) => Math.abs(s.w)))), fine = Math.max(0, Math.log2(Math.max(shrink, (far * shrink) / 2)))
    if (fine > 0) gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, fine > 0 ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR)
    gl.useProgram(this.program!)
    const at = (n: string) => this.at.get(n)!
    gl.uniform2f(at('from'), x, y)
    gl.uniform1f(at('tall'), h)
    gl.uniform1f(at('many'), spots.length)
    gl.uniform1f(at('rough'), far > 1.5 ? 1 : 0)
    gl.uniform1f(at('fine'), Math.min(fine, 6))
    gl.uniform4f(at('crop'), ...crop)
    gl.uniform4fv(at('spot'), spots.flatMap((s) => [s.cx, s.cy, s.w, s.h]))
    gl.uniform2fv(at('turn'), spots.flatMap((s) => [Math.cos((s.rotation * Math.PI) / 180), Math.sin((s.rotation * Math.PI) / 180)]))
    gl.viewport(0, 0, w, h)
    gl.enable(gl.SCISSOR_TEST)
    gl.scissor(0, 0, w, h)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    return this.canvas
  }
}
let shared: Smear | undefined
const corners = (s: Spot): [number, number][] => {
  const c = Math.cos((s.rotation * Math.PI) / 180), n = Math.sin((s.rotation * Math.PI) / 180)
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => [s.cx + ((i * s.w) / 2) * c - ((j * s.h) / 2) * n, s.cy + ((i * s.w) / 2) * n + ((j * s.h) / 2) * c])
}
/** The longest way that a corner goes between two moments. */
const way = (a: Spot, b: Spot) => {
  const p = corners(a), q = corners(b)
  return Math.max(Math.hypot(a.cx - b.cx, a.cy - b.cy), ...p.map(([x, y], i) => Math.hypot(x - q[i][0], y - q[i][1])))
}
/**
 * Draw a picture as the open shutter sees it. `path` gives its place from the opening (0) to the closing (1).
 * Gives false when it stands still or this device cannot do it, and then nothing is drawn.
 */
export function smear(ctx: CanvasRenderingContext2D, image: TexImageSource, iw: number, crop: [number, number, number, number], path: (u: number) => Spot, most: number): boolean {
  const rough = [0, 0.25, 0.5, 0.75, 1].map(path)
  let long = 0
  for (let i = 1; i < rough.length; i++) long += way(rough[i - 1], rough[i])
  if (!(long > 0.75)) return false
  const n = Math.max(3, Math.min(MOST, most, Math.ceil(long / 1.5) + 1)), spots = Array.from({ length: n }, (_, i) => path(i / (n - 1)))
  let far = 0
  for (let i = 1; i < n; i++) far = Math.max(far, way(spots[i - 1], spots[i]))
  // The part of the frame that it touches.
  const all = spots.flatMap(corners), { width: W, height: H } = ctx.canvas
  const x0 = Math.max(0, Math.floor(Math.min(...all.map((p) => p[0])) - 1)), y0 = Math.max(0, Math.floor(Math.min(...all.map((p) => p[1])) - 1))
  const x1 = Math.min(W, Math.ceil(Math.max(...all.map((p) => p[0])) + 1)), y1 = Math.min(H, Math.ceil(Math.max(...all.map((p) => p[1])) + 1))
  if (!(x1 > x0 && y1 > y0)) return true
  const made = (shared ??= new Smear()).draw(image, iw, crop, spots, [x0, y0, x1 - x0, y1 - y0], far)
  if (!made) return false
  // Row 0 of a WebGL picture is at the bottom, and it may be higher than what was drawn.
  ctx.drawImage(made, 0, made.height - (y1 - y0), x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0)
  return true
}
