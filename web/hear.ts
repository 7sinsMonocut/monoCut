// The words of a song with their times, from whichever listener Local Tools has.
import { local } from './local'
import type { Word } from './lyrics'

export async function hear(song: File, to: number, signal: AbortSignal): Promise<{ words: Word[]; language: string }> {
  const read = async (task: string, options: object, bytes?: Blob) => JSON.parse(await (await local(task, options, signal, bytes)).text())
  // The song model brings its own listener. Without it, use the speech model chosen in Studio.
  if ((await read('song-state', {})).ready) return read('song', { mode: 'read' }, song)
  return { words: await read('transcribe', { language: '', from: 0, to, script: '' }, song), language: '' }
}
