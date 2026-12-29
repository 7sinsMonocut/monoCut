// Turns the drawn picture into the planes an encoder works with, on the graphics card, and reads them
// without waiting. Browsers without a direct way from a canvas to the encoder are several times faster with it.
const VERT = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0, 0, 1); }`
const FRAG = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uTex;
uniform ivec2 uSize;
out vec4 o;
vec3 at(vec2 p) { return texture(uTex, vec2(p.x, float(uSize.y) - p.y) / vec2(uSize)).rgb; }
float value(int n) {
  int pixels = uSize.x * uSize.y, half_ = uSize.x / 2, part = pixels / 4;
  if (n < pixels) return (16.0 + 219.0 * dot(at(vec2(n % uSize.x, n / uSize.x) + 0.5), vec3(0.2126, 0.7152, 0.0722))) / 255.0;
  n -= pixels;
  bool red = n >= part;
  if (red) n -= part;
  // One color for four pixels, taken from between them.
  vec3 c = at(vec2(n % half_, n / half_) * 2.0 + 1.0);
  return (128.0 + 224.0 * dot(c, red ? vec3(0.5, -0.454153, -0.045847) : vec3(-0.114572, -0.385428, 0.5))) / 255.0;
}
void main() {
  int n = (int(gl_FragCoord.y) * (uSize.x / 4) + int(gl_FragCoord.x)) * 4;
  o = vec4(value(n), value(n + 1), value(n + 2), value(n + 3));
}`
interface Wait { timestamp: number; duration: number; key: boolean; buffer?: WebGLBuffer; done?: WebGLSync }
export class Planar {
  private program: WebGLProgram
  private at: Record<string, WebGLUniformLocation | null>
  private copy: WebGLTexture
  private into: WebGLTexture
  private frame: WebGLFramebuffer
  /** The picture has to be drawn into this. A copy of the canvas would take some browsers half a second. */
  readonly input: WebGLFramebuffer
  private spare: WebGLBuffer[] = []
  private all: WebGLBuffer[] = []
  private waiting: Wait[] = []
  private data: Uint8Array<ArrayBuffer>
  private filled = false
  /** Only sizes that fit into whole blocks of four bytes. */
  static fits = (gl: WebGL2RenderingContext, width: number, height: number) => width % 4 === 0 && height % 2 === 0 && height * 1.5 <= gl.getParameter(gl.MAX_TEXTURE_SIZE)
  constructor(private gl: WebGL2RenderingContext, private width: number, private height: number, private give: (frame: VideoFrame, key: boolean) => void) {
    const program = (this.program = gl.createProgram()!)
    for (const [type, text] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const) {
      const s = gl.createShader(type)!
      gl.shaderSource(s, text)
      gl.compileShader(s)
      gl.attachShader(program, s)
    }
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program) || 'planes')
    this.at = { tex: gl.getUniformLocation(program, 'uTex'), size: gl.getUniformLocation(program, 'uSize') }
    const texture = (w: number, h: number, filter: number) => {
      const t = gl.createTexture()!
      gl.bindTexture(gl.TEXTURE_2D, t)
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h)
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v)
      return t
    }
    gl.activeTexture(gl.TEXTURE0)
    this.copy = texture(width, height, gl.LINEAR)
    this.into = texture(width / 4, height * 1.5, gl.NEAREST)
    const target = (t: WebGLTexture) => {
      const f = gl.createFramebuffer()!
      gl.bindFramebuffer(gl.FRAMEBUFFER, f)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0)
      return f
    }
    this.input = target(this.copy)
    this.frame = target(this.into)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    this.data = new Uint8Array(width * height * 1.5)
  }
  get depth() {
    return this.waiting.length
  }
  /** Takes what was drawn into `input`, or the last picture once more when nothing changed. */
  take(timestamp: number, duration: number, key: boolean, fresh: boolean) {
    const { gl, width, height } = this, wait: Wait = { timestamp, duration, key }
    if (fresh || (!this.filled && !this.waiting.length)) {
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, this.copy)
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.frame)
      gl.viewport(0, 0, width / 4, height * 1.5)
      gl.disable(gl.BLEND)
      gl.useProgram(this.program)
      gl.uniform1i(this.at.tex, 0)
      gl.uniform2i(this.at.size, width, height)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 3)
      let buffer = this.spare.pop()
      if (!buffer) {
        this.all.push((buffer = gl.createBuffer()!))
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer)
        gl.bufferData(gl.PIXEL_PACK_BUFFER, this.data.length, gl.STREAM_READ)
      }
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer)
      gl.readPixels(0, 0, width / 4, height * 1.5, gl.RGBA, gl.UNSIGNED_BYTE, 0)
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null)
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      wait.buffer = buffer
      wait.done = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)!
      gl.flush()
    }
    this.waiting.push(wait)
  }
  /** Hands over what is ready, in order. `all` waits for the rest. */
  collect(all = false) {
    const { gl } = this
    for (let w = this.waiting[0]; w; w = this.waiting[0]) {
      if (w.buffer) {
        if (!all && this.waiting.length < 4 && gl.getSyncParameter(w.done!, gl.SYNC_STATUS) !== gl.SIGNALED) return
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, w.buffer)
        gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, this.data)
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null)
        gl.deleteSync(w.done!)
        this.spare.push(w.buffer)
        this.filled = true
      }
      this.waiting.shift()
      const frame = new VideoFrame(this.data, { format: 'I420', codedWidth: this.width, codedHeight: this.height, timestamp: w.timestamp, duration: w.duration, colorSpace: { primaries: 'bt709', transfer: 'bt709', matrix: 'bt709', fullRange: false } })
      this.give(frame, w.key)
      frame.close()
    }
  }
  close() {
    const { gl } = this
    for (const b of this.all) gl.deleteBuffer(b)
    gl.deleteTexture(this.copy)
    gl.deleteTexture(this.into)
    gl.deleteFramebuffer(this.frame)
    gl.deleteFramebuffer(this.input)
    gl.deleteProgram(this.program)
    this.waiting = []
  }
}
