// One recording: puts pictures and sound into a file, leaves out pauses, and makes it a tidy file at the end.
import { ALL_FORMATS, AudioSample, AudioSampleSource, BlobSource, Conversion, EncodedPacket, EncodedVideoPacketSource, Input, MkvOutputFormat, Mp4OutputFormat, Output, StreamTarget, WebMOutputFormat, type OutputFormat } from 'mediabunny'
import { soundCodec } from '../codec'
import type { News } from './engine'
import { Spans, type Codec, type Container, type Tape } from './model'
import { Patchwork, Pieces, shelf, type Take } from './shelf'

export type Packet = Extract<News, { t: 'packet' }>
const RATE = 48000, CHUNK = 4800
const WEBCODEC = { h264: 'avc', hevc: 'hevc', vp9: 'vp9', av1: 'av1' } as const
const samples = (us: number) => Math.round((us * RATE) / 1e6)
export const MIME: Record<Container, string> = { mp4: 'video/mp4', mkv: 'video/x-matroska', webm: 'video/webm' }
const growing = (c: Container): OutputFormat =>
  c === 'mp4' ? new Mp4OutputFormat({ fastStart: 'fragmented', minimumFragmentDuration: 1 }) : new (c === 'mkv' ? MkvOutputFormat : WebMOutputFormat)({ appendOnly: true, minimumClusterDuration: 1 })
const tidy = (c: Container): OutputFormat => (c === 'mp4' ? new Mp4OutputFormat({ fastStart: false }) : new (c === 'mkv' ? MkvOutputFormat : WebMOutputFormat)())

export interface Plan {
  info: Take
  container: Container
  codec: Codec
  fps: number
  kbps: number
  sounds: { name: string; tape: Tape }[]
}
/** Where the growing file goes: into the store of recordings, or out to a broadcast. */
export interface Sink { stream: WritableStream<{ data: Uint8Array<ArrayBuffer>; position: number }>; size: number; failed?: Error; rest(): Promise<unknown> }
export class Reel {
  readonly spans = new Spans()
  readonly pieces: Sink
  private output: Output
  private video: EncodedVideoPacketSource
  private audio: { source: AudioSampleSource; tape: Tape }[] = []
  private queue: Promise<unknown>
  private wants = true
  private told = false
  /** Session time in µs up to which sound was written, and the end of the last picture. */
  private heard = 0
  private end = 0
  private written = 0
  private closing = false
  failed?: Error
  private constructor(readonly plan: Plan, codec: Awaited<ReturnType<typeof soundCodec>>, private meta?: EncodedVideoChunkMetadata, sink?: Sink) {
    this.pieces = sink ?? new Pieces(plan.info.id)
    this.output = new Output({ format: growing(plan.container), target: new StreamTarget(this.pieces.stream) })
    this.video = new EncodedVideoPacketSource(WEBCODEC[plan.codec])
    this.output.addVideoTrack(this.video, { frameRate: plan.fps })
    if (codec)
      for (const { name, tape } of plan.sounds) {
        const source = new AudioSampleSource({ codec, bitrate: plan.kbps * 1000 })
        this.output.addAudioTrack(source, { name })
        this.audio.push({ source, tape })
      }
    else plan.info.sounds = []
    this.output.setMetadataTags({ title: plan.info.name, date: new Date(plan.info.at) })
    this.queue = this.output.start()
  }
  static async open(plan: Plan, meta?: EncodedVideoChunkMetadata, sink?: Sink) {
    const codec = plan.sounds.length ? await soundCodec(plan.container !== 'webm', { numberOfChannels: 2, sampleRate: RATE, bitrate: plan.kbps * 1000 }) : undefined
    if (!sink) await shelf.put(plan.info).catch(() => {})
    return new Reel(plan, codec, meta, sink)
  }
  private later(fn: () => Promise<unknown>) {
    this.queue = this.queue.then(() => (this.failed ? undefined : fn())).catch((e) => (this.failed ??= this.pieces.failed ?? (e instanceof Error ? e : Error(String(e)))))
  }
  /** True when this picture could not start anything, because only a full picture can. */
  add(p: Packet) {
    if (p.meta) this.meta = p.meta
    if (this.closing) return
    if (this.wants) {
      if (!p.key) return
      this.wants = false
      if (!this.told) this.heard = p.at
      this.spans.open(p.at)
    }
    const at = this.spans.at(p.at)
    if (at === undefined) return
    // Some encoders send their pictures out of order.
    this.end = Math.max(this.end, p.at + p.long)
    const meta = this.told ? undefined : this.meta
    this.told = true
    this.later(() => this.video.add(new EncodedPacket(new Uint8Array(p.data), p.key ? 'key' : 'delta', at / 1e6, p.long / 1e6), meta))
    this.sound()
  }
  get waiting() {
    return this.wants
  }
  pause() {
    if (this.wants) return
    this.spans.close(this.end)
    this.wants = true
    this.sound()
  }
  /** The length of the file in ms so far. */
  get ms() {
    return this.spans.length(this.end) / 1000
  }
  /** Writes the sound that belongs to the pictures so far. */
  sound(all = false) {
    if (!this.audio.length) return
    const here = Math.min(...this.audio.map((a) => a.tape.to || Infinity)), known = Number.isFinite(here) ? (here * 1e6) / RATE : 0
    const until = all ? this.end : Math.min(this.end, known)
    if (!all && until - this.heard < 2e5) return
    for (const s of this.spans.between(this.heard, until)) {
      const from = samples(s.from), to = samples(s.to)
      for (let a = from; a < to; a += CHUNK) {
        const b = Math.min(to, a + CHUNK), timestamp = this.written / RATE
        this.written += b - a
        for (const { source, tape } of this.audio) {
          const data = tape.read(a, b)
          this.later(async () => {
            const sample = new AudioSample({ data, format: 'f32', numberOfChannels: 2, sampleRate: RATE, timestamp })
            await source.add(sample)
            sample.close()
          })
        }
      }
    }
    this.heard = Math.max(this.heard, until)
  }
  /** Ends a file that is not kept. */
  async close() {
    this.closing = true
    this.later(() => this.output.finalize())
    await this.queue
  }
  /** Ends the file. `undefined` when nothing was recorded. */
  async finish(): Promise<Take | undefined> {
    this.sound(true)
    this.closing = true
    const { info } = this.plan
    info.ms = Math.round(this.ms)
    this.later(() => this.output.finalize())
    await this.queue
    // After an error the file is not closed properly, but what was written before still counts.
    if (this.failed) (console.warn('Recording: ' + this.failed.message), await this.pieces.rest())
    info.size = this.pieces.size
    if (!info.ms) {
      if (!this.failed) await this.output.cancel().catch(() => {})
      await shelf.remove(info.id).catch(() => {})
      if (this.failed) throw this.failed
      return
    }
    if (this.failed && !(await shelf.parts(info.id)).length) throw this.failed
    return info
  }
}
/**
 * Turns the pieces into a normal file with an index, which every player and editor can jump around in.
 * Nothing is encoded again. Also rescues a recording that was cut off.
 */
export async function wrap(info: Take, report: (done: number) => void = () => {}): Promise<Blob> {
  const parts = await shelf.parts(info.id)
  if (!parts.length) throw Error('Nothing is left of this recording.')
  const raw = new Blob(parts, { type: info.mime }), container = info.ext as Container
  let file: Blob = raw
  const input = new Input({ source: new BlobSource(raw), formats: ALL_FORMATS })
  try {
    const target = new Patchwork(), output = new Output({ format: tidy(container), target: new StreamTarget(target.stream, { chunked: true, chunkSize: 4 * 1024 * 1024 }) })
    const conversion = await Conversion.init({ input, output, tracks: 'all', showWarnings: false })
    if (!conversion.isValid) throw Error('copy')
    conversion.onProgress = report
    await conversion.execute()
    file = target.blob(info.mime)
  } catch (e) {
    // The pieces themselves already play, so nothing is lost here.
    console.warn('The recording keeps its first form: ' + ((e as Error)?.message ?? e))
  } finally {
    input.dispose()
  }
  if (!info.ms) {
    const again = new Input({ source: new BlobSource(file), formats: ALL_FORMATS })
    info.ms = Math.round((await again.computeDuration().catch(() => 0)) * 1000)
    again.dispose()
  }
  info.size = file.size
  info.done = true
  await shelf.finish(info, file)
  return file
}
/** One sound track of a recording as a file, not encoded again. */
export async function soundOf(file: File, track: number, name: string): Promise<File | undefined> {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS }), webm = file.name.endsWith('.webm')
  try {
    const target = new Patchwork(), output = new Output({ format: webm ? new WebMOutputFormat() : new Mp4OutputFormat({ fastStart: false }), target: new StreamTarget(target.stream) })
    let n = 0
    const conversion = await Conversion.init({ input, output, tracks: 'all', showWarnings: false, video: { discard: true }, audio: () => (n++ === track ? {} : { discard: true }) })
    if (!conversion.isValid) return
    await conversion.execute()
    return new File([target.blob(webm ? 'audio/webm' : 'audio/mp4')], `${name.replace(/[\\/:*?"<>|]/g, '-')}.${webm ? 'webm' : 'm4a'}`, { type: webm ? 'audio/webm' : 'audio/mp4' })
  } catch {
    return
  } finally {
    input.dispose()
  }
}
