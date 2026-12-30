// What every workspace with a narrator shares: a sound for each line, recorded, read by this computer or cut out of
// one long reading, and music under all of it.
import { eachBlock, HOP, levels } from './analyze'
import { emit, toast } from './bus'
import { button, check as tick, el, field, picker, select } from './controls'
import { Loudness, silences } from './dsp'
import { job, type Job } from './jobs'
import { addFile, layers, type Layer } from './layers'
import { connected, local } from './local'
import { readingMs, speakable, splitTakes } from './story'
import { addVoice, getReader, READS, removeVoice, speak, voices, type Voices } from './voices'

export interface Line { code: string; text: string; /** Shown instead of the code. */ name?: string; picture: () => HTMLElement }
export abstract class Narrator {
  abstract prefs: { voice: string; language: string }
  abstract keep(): void
  abstract show(step?: number): void
  /** Takes are sounds of the project whose names begin with this. */
  mark = 'Voice '
  body!: HTMLElement
  close!: () => void
  urls: string[] = []
  takes() {
    const out = new Map<string, { id: string; duration: number; file: File }>()
    for (const [id, item] of layers.library)
      if (item.kind === 'audio' && item.file.name.startsWith(this.mark)) out.set(item.file.name.slice(this.mark.length).replace(/\.\w+$/, ''), { id, duration: item.duration, file: item.file })
    return out
  }
  async take(code: string, sound: Blob, ext = 'wav') {
    const old = this.takes().get(code)
    // Keep a take that the timeline still uses, but under another name.
    if (old) {
      if (layers.tracks.some((t) => t.assetId === old.id)) layers.library.get(old.id)!.file = new File([old.file], 'Earlier ' + old.file.name, { type: old.file.type })
      else layers.library.delete(old.id)
    }
    await addFile(layers, new File([sound], `${this.mark}${code}.${ext}`, { type: sound.type || 'audio/' + ext }), 'audio', 0, crypto.randomUUID(), true)
    emit('edit')
  }
  problem(error: unknown) {
    emit('error', String((error as Error)?.message ?? error))
    toast(String((error as Error)?.message ?? error))
    const bar = this.body.querySelector('.problem') ?? el('p', '', 'problem')
    bar.textContent = String((error as Error)?.message ?? error)
    bar.setAttribute('role', 'alert')
    this.body.firstElementChild!.after(bar)
  }
  act(fn: () => unknown) {
    return async () => {
      this.body.querySelector('.problem')?.remove()
      try {
        await fn()
      } catch (e) {
        this.problem(e)
      }
    }
  }
  next(main: HTMLElement, label: string, step: number, ready = true) {
    const b = button(label, () => this.show(step), true)
    b.disabled = !ready
    b.classList.add('go')
    main.append(b)
  }
  /** Lines the voice may have misread. */
  unsure = new Set<string>()
  /** Read lines aloud with the chosen voice. */
  async read(todo: { code: string; text: string }[]) {
    if (!todo.length) throw Error('Every line has a voice already.')
    const doubtful = await job('Reading aloud…', async (j) => {
      const report = (i: number) => j.report(i / todo.length, `${i} of ${todo.length} lines`)
      if (this.prefs.voice.startsWith('my:'))
        return speak(this.prefs.voice.slice(3), READS.includes(this.prefs.language) ? this.prefs.language : 'Auto', todo.map((l) => l.text), j.signal, (i, sound) => this.take(todo[i].code, sound), report)
      for (const [i, l] of todo.entries()) {
        j.signal.throwIfAborted()
        report(i)
        await this.take(l.code, await local('voice', { voice: this.prefs.voice }, j.signal, l.text))
      }
      return []
    })
    if (doubtful) for (const l of todo) this.unsure.delete(l.code)
    for (const i of doubtful ?? []) this.unsure.add(todo[i].code)
    this.show()
    if (doubtful) toast(doubtful.length ? `${doubtful.length} lines are marked for a listen` : 'Every line has a voice')
  }
  /** Lines read by this computer: a built-in voice, or one cloned from a recording. */
  reader(lines: { code: string; text: string }[], takes: Map<string, unknown>) {
    const box = el('div'), mine = 'my:'
    const paint = (have: Voices, adding = false) => {
      box.replaceChildren()
      if (this.prefs.voice.startsWith(mine) && !(have.ready && have.voices.includes(this.prefs.voice.slice(3)))) this.prefs.voice = 'slt'
      const marked = lines.filter((l) => this.unsure.has(l.code))
      const line = el('div', '', 'line')
      line.append(
        select('Voice', this.prefs.voice, [...(have.ready ? have.voices.map((v): [string, string] => [mine + v, v]) : []), ...['slt', 'awb', 'rms', 'kal', 'kal16'].map((v): [string, string] => [v, 'Built-in ' + v])], (v) => ((this.prefs.voice = v), this.keep(), paint(have))),
        button('Read missing lines', this.act(() => this.read(lines.filter((l) => !takes.has(l.code)))), true),
        button('Read every line again', this.act(() => this.read(lines))),
      )
      if (marked.length) line.append(button('Read marked lines again', this.act(() => this.read(marked))))
      box.append(line)
      const more = el('div', '', 'line')
      if (!have.ready)
        more.append(
          button('Get voice cloning', this.act(async () => {
            const now = await job('Getting Qwen3-TTS…', (j) => (j.report(0, 'This happens once and can take a while.'), getReader(j.signal)))
            if (now) paint(now, true)
          })),
          el('span', 'Reads in your own voice, copied from a short recording. Qwen3-TTS runs on this computer and is free for any use. Downloads about 5 GB, plus up to 6 GB of shared software. A graphics card with 8 GB is recommended.'),
        )
      else if (!adding) more.append(button('Add a voice', () => paint(have, true)))
      if (have.ready && this.prefs.voice.startsWith(mine))
        more.append(button('Remove this voice', this.act(async () => {
          if (confirm(`Remove the voice "${this.prefs.voice.slice(3)}" from this computer?`)) paint(await removeVoice(this.prefs.voice.slice(3)))
        })))
      box.append(more)
      if (have.ready && adding) box.append(this.voiceForm((now, name) => ((this.prefs.voice = mine + name), this.keep(), paint(now))))
    }
    box.append(el('p', 'Looking for voices…'))
    void voices().then(paint, (e) => box.replaceChildren(el('p', 'The voices could not be checked: ' + (e?.message ?? e))))
    return box
  }
  voiceForm(done: (now: Voices, name: string) => void) {
    const form = el('div'), name = el('input'), text = el('textarea'), chosen = el('span', 'No recording')
    let file: File | undefined, allowed = false
    name.maxLength = 40
    name.placeholder = 'My voice'
    text.rows = 2
    text.placeholder = 'Optional. With the exact words the copy is closer, and the recording can be 30 seconds at most.'
    const pick = el('div', '', 'line')
    pick.append(picker('Choose a recording', 'audio/*,video/*', ([f]) => ((file = f ?? file), (chosen.textContent = file?.name ?? 'No recording'))), chosen)
    form.append(
      el('p', 'Use 10 to 30 seconds of one person talking, without music or noise.'),
      pick, field('Name of the voice', name), field('Words in the recording', text),
      tick('This is my voice, or its owner agreed to this copy', false, (v) => (allowed = v)),
      button('Save the voice', this.act(async () => {
        if (!file) throw Error('Choose a recording first.')
        if (!allowed) throw Error('Confirm that this is your voice, or that its owner agreed.')
        const title = name.value.trim() || 'My voice', now = await job('Saving the voice…', (j) => addVoice(file!, { name: title, text: text.value, allowed }, j.signal))
        if (now) done(now, title)
      }), true),
    )
    return form
  }
  recorder?: MediaRecorder
  async record(code: string, b: HTMLElement) {
    if (this.recorder) return this.recorder.stop()
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true } })
    } catch {
      throw Error('Allow the microphone to record.')
    }
    const parts: Blob[] = [],
      r = (this.recorder = new MediaRecorder(stream))
    b.textContent = 'Stop'
    r.ondataavailable = (e) => parts.push(e.data)
    r.onstop = this.act(async () => {
      this.recorder = undefined
      for (const t of stream.getTracks()) t.stop()
      await this.take(code, new Blob(parts, { type: r.mimeType }), r.mimeType.includes('mp4') ? 'm4a' : 'webm')
      this.show()
    })
    r.start()
  }
  async splitLong(file: File | undefined, lines: { code: string; text: string }[]) {
    if (!file) return
    const done = await job('Finding the pauses…', async (j) => {
      const list = await levels(file, 0, await soundLength(file), j.signal)
      const sorted = list.slice().sort((a, b) => a - b),
        quiet = sorted[Math.floor(sorted.length * 0.1)],
        loud = sorted[Math.floor(sorted.length * 0.85)]
      const pauses = silences(list, HOP, { threshold: Math.max(-60, Math.min(-20, quiet + (loud - quiet) * 0.4)), min: 260, pad: 40 })
      const total = list.length * HOP
      const spans = splitTakes(pauses.filter(([a, b]) => a > 0 && b < total), total, lines.map((l) => l.text.length + 12))
      for (const [i, [a, b]] of spans.entries()) {
        j.report(i / spans.length, `Line ${i + 1} of ${spans.length}`)
        await this.take(lines[i].code, await wav(file, a, b, j.signal))
      }
      return true
    })
    if (done) (toast('Split into ' + lines.length + ' lines. Listen to a few before going on.'), this.show())
  }
  /** Every line with its picture, its sound and the ways to get one. */
  voiceRows(main: HTMLElement, list: Line[]) {
    const takes = this.takes()
    const rows = el('div', '', 'lines')
    for (const g of list) {
      const { text } = g, take = takes.get(g.code)
      const row = el('div', '', 'panel-line voice'),
        side = el('div')
      const record = button(take ? 'Record again' : 'Record', this.act(() => this.record(g.code, record)))
      side.append(el('b', g.name ?? g.code), el('small', take ? `${(take.duration / 1000).toFixed(1)} s${this.unsure.has(g.code) ? ' · listen to this one' : ''}` : `about ${(readingMs(text) / 1000).toFixed(0)} s without a voice`), record)
      if (connected) side.append(button(take ? 'Read again' : 'Read', this.act(() => this.read([{ code: g.code, text: speakable(text) }]))))
      if (take) {
        const url = URL.createObjectURL(take.file)
        this.urls.push(url)
        const play = el('audio')
        play.controls = true
        play.preload = 'none'
        play.src = url
        side.append(play)
      }
      row.append(g.picture(), side, el('p', text))
      rows.append(row)
    }
    main.append(rows)
  }
}
/** 1:02:03, the way YouTube reads times in a description. */
export function clock(ms: number) {
  const s = Math.floor(ms / 1000), two = (n: number) => String(n).padStart(2, '0'), h = Math.floor(s / 3600)
  return (h ? h + ':' + two(Math.floor(s / 60) % 60) : Math.floor(s / 60)) + ':' + two(s % 60)
}
export const sound = (assetId: string, start: number, from: number, to: number, lane: number): Layer => ({
  id: crypto.randomUUID(), assetId, start, from, to, gain: 1, panel: '', locked: false, muted: false, solo: false, hidden: false, lane, x: 50, y: 50, width: 50, opacity: 1, fade: 0,
})
export async function soundLength(file: File) {
  const { openInput } = await import('./layers')
  const input = openInput(file)
  try {
    const t = await input.getPrimaryAudioTrack()
    if (!t) throw Error('There is no sound in ' + file.name)
    return Math.round((await t.computeDuration()) * 1000)
  } finally {
    input.dispose()
  }
}
/** Part of a file as 16-bit mono WAV. */
export async function wav(file: File, from: number, to: number, signal: AbortSignal) {
  const n = Math.round(((to - from) / 1000) * 48000),
    data = new DataView(new ArrayBuffer(44 + n * 2))
  const text = (at: number, s: string) => [...s].forEach((c, i) => data.setUint8(at + i, c.charCodeAt(0)))
  text(0, 'RIFF'), data.setUint32(4, 36 + n * 2, true), text(8, 'WAVEfmt '), data.setUint32(16, 16, true), data.setUint16(20, 1, true), data.setUint16(22, 1, true)
  data.setUint32(24, 48000, true), data.setUint32(28, 96000, true), data.setUint16(32, 2, true), data.setUint16(34, 16, true), text(36, 'data'), data.setUint32(40, n * 2, true)
  let at = 0
  await eachBlock(file, from, to, signal, (L, R) => {
    for (let i = 0; i < L.length && at < n; i++, at++) data.setInt16(44 + at * 2, Math.max(-1, Math.min(1, (L[i] + R[i]) / 2)) * 32767, true)
  })
  return new Blob([data], { type: 'audio/wav' })
}
/** Songs one after another under a video of `at` milliseconds, from the first one again when they are too short. */
export async function bed(files: File[], at: number, voice: boolean, j: Job, from: number) {
  const out: Layer[] = []
  const songs: { id: string; length: number; gain: number }[] = []
  for (const [i, file] of files.entries()) {
    j.report(from + (i / files.length) * 0.1, 'Adding music')
    const id = crypto.randomUUID()
    await addFile(layers, file, 'audio', 0, id, true)
    const { duration } = layers.library.get(id)!, m = new Loudness()
    await eachBlock(file, 0, Math.min(duration, 180000), j.signal, (L, R) => m.push(L, R))
    const parts = m.shortTerm().sort((a, b) => a - b),
      loud = parts[Math.floor(parts.length * 0.95)] ?? m.integrated()
    // The loud parts of the music sit well under the voice.
    const level = Number.isFinite(loud) ? 10 ** (((voice ? -14 - 23.5 : -20) - loud) / 20) : 0.1
    songs.push({ id, length: duration, gain: Math.max(0.005, Math.min(2, level)) })
  }
  // From the first song again when the video is longer than all of them.
  for (let i = 0, start = 0; songs.length && start < at; i++) {
    const { id, length, gain } = songs[i % songs.length], t = sound(id, start, 0, Math.min(length, at - start), 1)
    t.gain = gain
    t.look = { v: { fadeIn: start ? 600 : 0, fadeOut: 1500 } }
    out.push(t)
    start += length + 2000
  }
  return out
}
/** The window is closed: its players stop loading before their files are let go. */
export function release(box: HTMLElement, urls: string[]) {
  for (const player of box.querySelectorAll('audio')) {
    player.pause()
    player.removeAttribute('src')
    player.load()
  }
  for (const url of urls.splice(0)) URL.revokeObjectURL(url)
}
