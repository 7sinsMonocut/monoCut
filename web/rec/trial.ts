// How many pictures a second this device can draw and encode, so the first settings already fit it.
import { Planar } from './planar'
import { bitrate, codecString, SETTINGS, works } from './model'

export async function trial(width: number, height: number, live: boolean): Promise<number> {
  const s = { ...SETTINGS, width, height }, can = await works(s)
  if (!can) return 0
  const bits = bitrate({ ...s, codec: can.codec }), canvas = typeof OffscreenCanvas === 'undefined' ? Object.assign(document.createElement('canvas'), { width, height }) : new OffscreenCanvas(width, height)
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false }) as WebGL2RenderingContext | null
  if (!gl) return 0
  const base: VideoEncoderConfig = { codec: codecString(can.codec, width, height, s.fps, bits), width, height, framerate: s.fps, bitrate: bits, latencyMode: 'realtime' }
  const hard: VideoEncoderConfig = { ...base, hardwareAcceleration: 'prefer-hardware' }
  let done = 0, failed = false, from = 0, last = 0
  const encoder = new VideoEncoder({ output: () => void (done++, (last = performance.now())), error: () => (failed = true) })
  try {
    encoder.configure((await VideoEncoder.isConfigSupported(hard).then((x) => x.supported, () => false)) ? hard : base)
    const planar = live && Planar.fits(gl, width, height) ? new Planar(gl, width, height, (frame, keyFrame) => encoder.encode(frame, { keyFrame })) : undefined
    const begun = performance.now(), late = () => performance.now() - (from || begun) > 1500
    for (let n = 0; n < 50 && !failed && !late(); n++) {
      // Many moving patches, about as much work as a busy screen.
      gl.bindFramebuffer(gl.FRAMEBUFFER, planar?.input ?? null)
      gl.enable(gl.SCISSOR_TEST)
      for (let i = 0; i < 60; i++) {
        gl.scissor((i * 131 + n * 9) % width, (i * 77 + n * 5) % height, width / 9, height / 9)
        gl.clearColor(((i * 37) % 100) / 100, ((i * 59) % 100) / 100, ((i * 83 + n) % 100) / 100, 1)
        gl.clear(gl.COLOR_BUFFER_BIT)
      }
      gl.disable(gl.SCISSOR_TEST)
      const timestamp = Math.round((n * 1e6) / s.fps)
      if (planar) (planar.take(timestamp, Math.round(1e6 / s.fps), !n, true), planar.collect())
      else {
        const frame = new VideoFrame(canvas, { timestamp })
        encoder.encode(frame, { keyFrame: !n })
        frame.close()
      }
      while (encoder.encodeQueueSize > 3 && !failed && !late()) await new Promise((r) => setTimeout(r, 1))
      // Starting up does not count.
      if (n === 4) (planar?.collect(true), await encoder.flush(), (done = 0), (from = performance.now()))
    }
    if (failed || !from) return 0
    planar?.collect(true)
    await Promise.race([encoder.flush().catch(() => {}), new Promise((r) => setTimeout(r, 1200))])
    return done && last > from ? (done * 1000) / (last - from) : 5
  } catch {
    return 0
  } finally {
    if (encoder.state !== 'closed') encoder.close()
    gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
}
/** Size and speed that a device keeps up with, with some room left for everything else it does. */
export function fitting(rate: number): { width: number; height: number; fps: number } {
  return rate >= 85 || !rate ? { width: 1920, height: 1080, fps: 60 } : rate >= 42 ? { width: 1920, height: 1080, fps: 30 } : { width: 1280, height: 720, fps: rate >= 8 ? 30 : 24 }
}
