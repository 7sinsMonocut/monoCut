// Voices cloned from a short recording. They are stored and read on this computer, through Local Tools.
import { BlobReader, BlobWriter, TextWriter, ZipReader } from '@zip.js/zip.js'
import { local } from './local'

export interface Voices { ready: boolean; voices: string[] }
export const READS = ['English', 'Chinese', 'Japanese', 'Korean', 'German', 'French', 'Russian', 'Portuguese', 'Spanish', 'Italian']
const ask = async (task: string, options: object, signal = new AbortController().signal, bytes?: Blob) =>
  JSON.parse(await (await local(task, options, signal, bytes)).text()) as Voices
export const voices = () => ask('voices-state', {})
export const getReader = (signal: AbortSignal) => ask('voices-setup', {}, signal)
export const addVoice = (file: File, options: { name: string; text: string; allowed: boolean; from?: number }, signal: AbortSignal) => ask('voices-add', options, signal, file)
export const removeVoice = (name: string) => ask('voices-remove', { name })

/** One WAV for each line, handed over as soon as its group is done. Returns the lines worth a listen. */
export async function speak(name: string, language: string, lines: string[], signal: AbortSignal, take: (i: number, sound: Blob) => Promise<void>, report: (done: number) => void) {
  const doubtful: number[] = [],
    // Loading the model takes a moment, so groups are not too small.
    group = 32
  for (let from = 0; from < lines.length; from += group) {
    signal.throwIfAborted()
    report(from)
    const part = lines.slice(from, from + group)
    const reader = new ZipReader(new BlobReader(await local('speak', { name, language }, signal, JSON.stringify(part))), { useWebWorkers: false })
    const found = new Map((await reader.getEntries()).flatMap((e) => (e.directory ? [] : [[e.filename, e] as const])))
    for (const i of part.keys()) {
      const entry = found.get(String(i))
      if (!entry) throw Error('The voice left out a line.')
      await take(from + i, await entry.getData(new BlobWriter('audio/wav')))
    }
    const notes = found.get('doubtful.json')
    if (notes) for (const i of JSON.parse(await notes.getData(new TextWriter())) as number[]) doubtful.push(from + i)
    await reader.close()
  }
  return doubtful
}
