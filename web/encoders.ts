import { EncodedPacket, EncodedVideoPacketSource } from 'mediabunny'

/** H.264 High with the lowest level that allows this size, speed and bitrate. */
export function avc(width: number, height: number, fps: number, bitrate: number) {
  const blocks = Math.ceil(width / 16) * Math.ceil(height / 16)
  const level = [[0x28, 8192, 245760, 25e6], [0x2a, 8704, 522240, 62.5e6], [0x32, 22080, 589824, 168e6], [0x33, 36864, 983040, 300e6]].find(([, size, rate, bits]) => blocks <= size && blocks * fps <= rate && bitrate <= bits)?.[0] ?? 0x34
  return 'avc1.6400' + level.toString(16)
}
/** How many encoders share the work, and how many pictures each gets in a row. */
export function shares(cores: number, memory: number, width: number, height: number) {
  // Waiting pictures stay in memory: at most about 1 GB, or half of that where the memory is not known.
  const room = memory >= 8 ? 1e9 : memory ? 0 : 5e8
  for (let count = Math.min(4, Math.floor(cores / 3)); count > 1; count--) {
    const length = Math.min(30, Math.floor(room / (count * width * height * 4)) - 4)
    if (length >= 12) return { count, length }
  }
}
interface Part { packets: EncodedPacket[]; sent: number; size: number; full: boolean }
interface Member { encoder: VideoEncoder; waiting: { part: Part; timestamp: number; duration: number }[]; seen: number }

/**
 * Software encoders use one or two processor cores each. This gives every encoder its own second of the
 * video and puts the results back in order. Where the graphics card can encode, one encoder is faster.
 */
export class Crew {
  readonly source = new EncodedVideoPacketSource('avc')
  private parts: Part[] = []
  private count = 0
  private meta?: EncodedVideoChunkMetadata
  private failed?: Error
  private constructor(private members: Member[], private length: number, private fps: number) {}

  static async gather(canvas: HTMLCanvasElement, fps: number, bitrate: number): Promise<Crew | undefined> {
    const { width, height } = canvas,
      plan = shares(navigator.hardwareConcurrency || 1, (navigator as { deviceMemory?: number }).deviceMemory ?? 0, width, height)
    if (!plan) return
    const config: VideoEncoderConfig = { codec: avc(width, height, fps, bitrate), width, height, bitrate, framerate: fps, avc: { format: 'avc' } }
    let crew: Crew | undefined
    try {
      const can = async (hardwareAcceleration: HardwareAcceleration) => !!(await VideoEncoder.isConfigSupported({ ...config, hardwareAcceleration })).supported
      if ((await can('prefer-hardware')) || !(await can('prefer-software'))) return
      const heads: string[] = []
      const made = (crew = new Crew([], plan.length, fps))
      for (let i = 0; i < plan.count; i++) {
        const member: Member = { waiting: [], seen: 0, encoder: new VideoEncoder({
          error: (e) => (made.failed ??= e),
          output: (chunk, meta) => {
            const next = member.waiting.shift()
            if (next) return void next.part.packets.push(EncodedPacket.fromEncodedChunk(chunk).clone({ timestamp: next.timestamp, duration: next.duration }))
            // The first picture is only there to read how this encoder describes its video.
            const about = meta?.decoderConfig?.description
            made.meta ??= meta
            heads[i] = about ? String(new Uint8Array(ArrayBuffer.isView(about) ? about.buffer.slice(about.byteOffset, about.byteOffset + about.byteLength) : about)) : 'none ' + i
          },
        }) }
        made.members.push(member)
        member.encoder.configure(config)
        const frame = new VideoFrame(canvas, { timestamp: 0 })
        member.encoder.encode(frame, { keyFrame: true })
        frame.close()
        member.seen = 1
      }
      await Promise.all(made.members.map((m) => m.encoder.flush()))
      // One file has one description, so all of them have to agree.
      if (!made.failed && heads.length === plan.count && heads.every((h) => h === heads[0])) return made
    } catch {
      // The usual single encoder takes over.
    }
    crew?.close()
  }
  async add(canvas: HTMLCanvasElement, timestamp: number, duration: number) {
    const at = this.count++ % this.length, turn = Math.floor((this.count - 1) / this.length), m = this.members[turn % this.members.length]
    if (!at) this.parts.push({ packets: [], sent: 0, size: 0, full: false })
    const part = this.parts[this.parts.length - 1]
    // An encoder starts its next second when its last one is nearly done.
    while (!at && m.encoder.encodeQueueSize > 4) await this.pause(m.encoder)
    if (this.failed) throw this.failed
    // Each encoder sees its own pictures without gaps, so its bitrate stays right.
    const frame = new VideoFrame(canvas, { timestamp: Math.round((m.seen++ * 1e6) / this.fps), duration: Math.round(1e6 / this.fps) })
    m.waiting.push({ part, timestamp, duration })
    part.size++
    part.full = at === this.length - 1
    m.encoder.encode(frame, { keyFrame: !at })
    frame.close()
    if (at % 8 === 7) await this.pass()
  }
  private pause(encoder: VideoEncoder) {
    return new Promise<void>((go) => {
      const done = () => (clearTimeout(timer), encoder.removeEventListener('dequeue', done), go()), timer = setTimeout(done, 200)
      encoder.addEventListener('dequeue', done)
      if (this.failed) done()
    })
  }
  /** Hand on what is ready, in order. */
  private async pass() {
    for (let part = this.parts[0]; part; part = this.parts[0]) {
      while (part.packets.length) {
        part.sent++
        await this.source.add(part.packets.shift()!, this.meta)
      }
      if (!part.full || part.sent < part.size) return
      this.parts.shift()
    }
  }
  async finish() {
    await Promise.all(this.members.map((m) => m.encoder.flush()))
    if (this.failed) throw this.failed
    if (this.members.some((m) => m.waiting.length)) throw Error('The video encoder lost pictures. Try a smaller size.')
    if (this.parts.length) this.parts[this.parts.length - 1].full = true
    await this.pass()
    this.close()
  }
  close() {
    for (const m of this.members) if (m.encoder.state !== 'closed') m.encoder.close()
  }
}
