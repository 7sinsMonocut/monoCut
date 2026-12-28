// Song maker: write a new song, or remake one in another style. The model runs on this computer, through Local Tools.
import { BlobReader, BlobWriter, TextWriter, ZipReader } from '@zip.js/zip.js'
import { extra, save, type Context } from './actions'
import { emit, toast } from './bus'
import { button, check as tick, el, num, picker, select, slide } from './controls'
import { job, sheet } from './jobs'
import { addFile, layers } from './layers'
import { hear } from './hear'
import { layer } from './layouts'
import { connected, local } from './local'
import { HOP, onsets } from './analyze'
import { beats } from './dsp'
import { alignLyrics, findChorus, loopOf, settle, shortPlan, tidyLyrics, wordsHeard, wordsToLines, type Line, type Word } from './lyrics'
import { soundLength } from './recap'
import { soundLook, SOUNDS } from './sounds'
import { takeSong } from './song'

/** Styles a song can be remade in. `finish` is the monoCut sound that suits the result, `soft` ones follow a quiet arrangement of the original and can be cut down to the chorus. Add a line to add a style. */
export const REMAKES: Record<string, { name: string; style: string; finish: string; soft?: { pace: number; tags: Record<'bare' | 'full' | 'break' | 'low' | 'end', string> } }> = {
  lofi: {
    name: 'Lofi: calm voice, soft keys, dusty drums', finish: 'tape',
    style: 'lo-fi hip hop remake, tender melodic vocal singing softly and close to the microphone, warm mellow electric piano, deep round sub bass, laid-back boom bap drums with soft kick and snare, dark warm tape sound, intimate and melancholic',
    soft: { pace: 0.97, tags: { bare: '[Chorus - soft, voice and keys only]', full: '[Chorus - drums and bass]', break: '[Instrumental break - drums and bass]', low: '[Chorus - low quiet voice, keys only]', end: '[Outro - keys only]' } },
  },
  acoustic: { name: 'Acoustic: voice and guitar', finish: 'normal', style: 'intimate acoustic cover, fingerpicked acoustic guitar, warm natural vocal, light percussion, close and dry recording' },
  piano: { name: 'Piano ballad', finish: 'hall', style: 'slow piano ballad, expressive gentle vocal, grand piano, soft strings, spacious and emotional' },
  jazz: { name: 'Late night jazz', finish: 'normal', style: 'smooth late night jazz, brushed drums, upright bass, warm piano, muted trumpet, relaxed swinging vocal' },
  synthwave: { name: 'Synthwave', finish: 'normal', style: 'retro 80s synthwave, pulsing analog bass, wide shimmering synth pads, gated drums, dreamy vocal with reverb' },
  orchestra: { name: 'Film orchestra', finish: 'hall', style: 'cinematic orchestral version, sweeping strings, french horns, deep percussion, choir, heartfelt vocal' },
  dance: { name: 'Dance club', finish: 'normal', style: 'energetic dance pop remix, four on the floor kick, bright synth lead, sidechained bass, clear powerful vocal' },
  rock: { name: 'Rock band', finish: 'normal', style: 'live rock band version, crunchy electric guitars, driving bass and drums, strong confident vocal' },
}
const LANGUAGES: [string, string][] = [
  ['en', 'English'], ['ja', 'Japanese'], ['ko', 'Korean'], ['zh', 'Chinese'], ['bn', 'Bengali'], ['hi', 'Hindi'], ['ur', 'Urdu'], ['ar', 'Arabic'], ['es', 'Spanish'], ['pt', 'Portuguese'],
  ['fr', 'French'], ['de', 'German'], ['it', 'Italian'], ['nl', 'Dutch'], ['pl', 'Polish'], ['ru', 'Russian'], ['tr', 'Turkish'], ['id', 'Indonesian'], ['vi', 'Vietnamese'], ['th', 'Thai'],
]
interface Sheet { title: string; style: string; lyrics: string; tempo: number; key: string; language: string; instrumental: boolean; seconds: number }
interface Take { file: File; url: string; title: string; timed: string; lines: Line[]; finish: string; note: string }
const blank = (): Sheet => ({ title: '', style: '', lyrics: '', tempo: 0, key: '', language: 'en', instrumental: false, seconds: 120 })
const state = { tab: 'new' as 'new' | 'remake', ready: undefined as boolean | undefined, about: '', fresh: blank(), again: { ...blank(), style: REMAKES.lofi.style }, original: undefined as File | undefined, remake: 'lofi', keep: 90, short: true, heard: undefined as { words: Word[]; language: string } | undefined, count: 2, takes: [] as Take[] }

const ask = async (task: string, options: object, signal: AbortSignal, bytes?: Blob) => JSON.parse(await (await local(task, options, signal, bytes)).text())
/** Take the known fields of an answer, whoever wrote it. */
export function fill(into: Sheet, got: Record<string, unknown>) {
  for (const name of ['title', 'style', 'lyrics', 'key'] as const) if (typeof got[name] === 'string') into[name] = (got[name] as string).trim()
  const tempo = Number(got.tempo), seconds = Number(got.seconds)
  if (tempo >= 30 && tempo <= 300) into.tempo = Math.round(tempo)
  if (seconds >= 10) into.seconds = Math.min(480, Math.round(seconds))
  if (LANGUAGES.some(([id]) => id === got.language)) into.language = got.language as string
  if (typeof got.instrumental === 'boolean') into.instrumental = got.instrumental
}
/** An answer pasted from any AI: one JSON object, with or without text around it. */
export function readSong(text: string) {
  const from = text.indexOf('{'), to = text.lastIndexOf('}')
  try {
    if (from < 0 || to < from) throw 0
    const got = JSON.parse(text.slice(from, to + 1))
    if (typeof got.style !== 'string' && typeof got.lyrics !== 'string') throw 0
    return got as Record<string, unknown>
  } catch {
    throw Error('No song was found in this answer. Paste everything the AI wrote, including the braces.')
  }
}
export const songPrompt = (about: string, language: string, instrumental: boolean, seconds: number) => `Write a song for an AI music model.

About: ${about || 'choose something fresh and specific'}
Length: about ${seconds} seconds
${instrumental ? 'No vocals.' : `Lyrics in ${language}.`}

Answer with one JSON object and nothing else:
{"title": "...", "style": "...", "lyrics": "...", "tempo": 90, "key": "G major"}

style: one paragraph of plain English: genre, mood, instruments, kind of voice, and how it is recorded. Do not name real artists or songs.
${instrumental ? 'lyrics: only section tags such as [Intro], [Verse], [Outro], each on its own line.' : `lyrics: original words, one short sung line per row, 4 to 9 words each. Put a section tag such as [Intro], [Verse 1], [Chorus], [Bridge] or [Outro] on its own line above each part. About ${Math.max(6, Math.round(seconds / 7))} sung lines fit this length. Use concrete images, natural stress and rhymes that do not force the sentence.`}
`
/** "[Verse 1 - Screamed]" keeps only the section, so a remake is not told to shout. */
export const plainTags = (lyrics: string) => lyrics.replace(/\[([^\]\n-]*?)\s*[-–:][^\]\n]*\]/g, '[$1]')

async function open(blob: Blob) {
  const reader = new ZipReader(new BlobReader(blob), { useWebWorkers: false })
  const files = new Map((await reader.getEntries()).flatMap((e) => (e.directory ? [] : [[e.filename, e] as const])))
  const list = JSON.parse(await files.get('song.json')!.getData(new TextWriter())) as { seed: number; tempo: number | null; key: string; timed: string; words?: Word[] }[]
  const out = []
  for (const [i, made] of list.entries()) out.push({ ...made, sound: await files.get(`${i}.flac`)!.getData(new BlobWriter('audio/flac')) })
  await reader.close()
  return out
}
/** The written lyrics with the times they were heard at. Nothing when too little was heard to trust it. */
export function timeLyrics(lines: string[], words: Word[], total: number): Line[] {
  return !lines.length || wordsHeard(lines, words) < 0.5 ? [] : settle(alignLyrics(lines, words, total), total)
}
/** The model's own times are a guess. Lines that all start together are a bad one. */
export function believable(lrc: string) {
  const at = [...lrc.matchAll(/^\[(\d+:[\d.]+)\](?!\[)./gm)].map((m) => m[1])
  return at.length > 0 && new Set(at).size === at.length
}
/** The song model gives no progress, so the clock shows that it is still working. */
const working = <T>(title: string, note: string, fn: (signal: AbortSignal, report: (done: number, text?: string) => void) => Promise<T>) =>
  job(title, async (j) => {
    const start = Date.now()
    let now = '', share = NaN
    const show = () => {
      const s = Math.round((Date.now() - start) / 1000)
      j.report(share, `${note} ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}${now ? '\n' + now : ''}`)
    }
    show()
    const timer = setInterval(show, 1000)
    try {
      return await fn(j.signal, (done, text) => ((share = done), (now = text ?? now), show()))
    } finally {
      clearInterval(timer)
    }
  })
/** What to send for a version made of choruses only: which parts of the original, and the words with a heading for each time. */
async function shorten(raw: string, original: File, shape: NonNullable<(typeof REMAKES)[string]['soft']>, bpm: number, signal: AbortSignal) {
  const total = await soundLength(original)
  const { words } = (state.heard ??= await hear(original, total, signal))
  const lines = alignLyrics(tidyLyrics(raw), words, total),
    chorus = findChorus(raw, lines)
  if (!chorus) throw Error('No chorus was found. Write [Chorus] above it in the words, or turn off "Short version".')
  const plan = shortPlan(loopOf(lines, chorus, bpm, total), bpm),
    sung = lines.slice(chorus.from, chorus.to).map((l) => l.text).join('\n')
  const lyrics = [...plan.map((p) => shape.tags[p.kind] + (p.kind === 'break' ? '' : '\n' + sung)), shape.tags.end].join('\n\n')
  return { parts: plan.map(({ kind: _, ...p }) => p), pace: shape.pace, lyrics }
}
async function make(s: Sheet, original?: File) {
  const style = s.style.trim(), lyrics = original ? plainTags(s.lyrics.trim()) : s.lyrics.trim()
  if (!style && !lyrics) throw Error('Describe the style or write the lyrics first.')
  if (!s.instrumental && !lyrics) throw Error(original ? 'Add the words of the song, let monoCut read them, or choose "No vocals".' : 'Write the lyrics, let monoCut write them, or choose "No vocals".')
  const shape = original && REMAKES[state.remake].soft
  let sung = lyrics
  const got = await working(original ? 'Remaking the song…' : 'Making the song…', 'This runs on your graphics card. A few minutes is normal.', async (signal, report) => {
    // A soft remake gets a new beat, which has to sit on the song's own.
    const pulse = shape && beats(await onsets(original!, 0, await soundLength(original!), signal), HOP)
    const cut = shape && state.short && !s.instrumental ? await shorten(lyrics, original!, shape, pulse!.bpm, signal) : undefined
    sung = cut?.lyrics ?? lyrics
    return open(await local('song', {
      mode: original ? 'remake' : 'song', style, lyrics: s.instrumental ? '' : sung, language: s.language, instrumental: s.instrumental, key: s.key,
      ...(s.tempo ? { tempo: s.tempo } : {}), ...(original ? { keep: state.keep / 100, ...(shape ? { soft: true, beats: pulse!.times.map(Math.round).slice(0, 4000) } : {}), ...(cut ? { parts: cut.parts, pace: cut.pace } : {}) } : { seconds: s.seconds }), count: state.count, seed: Math.floor(Math.random() * 1e9),
    }, signal, original, report))
  })
  if (!got) return
  const title = s.title.trim() || original?.name.replace(/\.[^.]+$/, '') || 'New song'
  const lines = s.instrumental ? [] : tidyLyrics(sung),
    made: (Take & { heard: number })[] = []
  for (const [i, take] of got.entries()) {
    const name = original ? `${title} (${state.remake})` : title, words = take.words ?? []
    const file = new File([take.sound], `${name}${got.length > 1 ? ' ' + (i + 1) : ''}.flac`, { type: 'audio/flac' })
    const heard = wordsHeard(lines, words)
    const known = timeLyrics(lines, words, await soundLength(file)),
      timed = known.length || !lines.length ? lines.join('\n') : believable(take.timed) ? take.timed : sung
    made.push({
      file, url: URL.createObjectURL(file), title: name, timed, lines: known, finish: original ? REMAKES[state.remake].finish : 'normal', heard,
      note: [take.tempo && `${take.tempo} BPM`, take.key, words.length && lines.length && `${Math.round(heard * 100)} % of the words are clear`].filter(Boolean).join(', '),
    })
  }
  // The take with the clearest words comes first.
  state.takes.unshift(...made.sort((a, b) => b.heard - a.heard))
  for (const old of state.takes.splice(12)) URL.revokeObjectURL(old.url)
}
async function place(c: Context, take: Take) {
  const id = crypto.randomUUID()
  await addFile(layers, take.file, 'audio', 0, id, true)
  const { duration } = layers.library.get(id)!
  const look = soundLook(take.finish)
  layers.tracks = [...layers.tracks, layer({ assetId: id, name: take.title, start: Math.round(c.total ? c.position : 0), to: duration, gain: 1, width: 50, ...(Object.keys(look.v ?? {}).length ? { look } : {}) })]
  emit('edit')
  toast('Added to the timeline')
}

function form(body: HTMLElement, close: () => void, c: Context, files: Map<string, File>) {
  const show = () => form(body, close, c, files)
  const act = (fn: () => unknown) => async () => {
    body.querySelector('.problem')?.remove()
    try {
      await fn()
    } catch (e) {
      const p = el('p', String((e as Error)?.message ?? e), 'problem')
      p.setAttribute('role', 'alert')
      body.prepend(p)
      body.closest('dialog')?.scrollTo(0, 0)
    }
  }
  const area = (label: string, value: string, rows: number, hint: string, set: (v: string) => void, max: number) => {
    const l = el('label', '', 'tall'), t = el('textarea')
    t.rows = rows
    t.value = value
    t.maxLength = max
    t.placeholder = hint
    t.oninput = () => set(t.value)
    l.append(el('span', label), t)
    return l
  }
  const line = (...nodes: (Node | string)[]) => {
    const l = el('div', '', 'line')
    l.append(...nodes)
    return l
  }
  body.replaceChildren()
  body.classList.add('recap')
  const again = state.tab === 'remake', s = again ? state.again : state.fresh
  const tabs = el('div', '', 'pills')
  for (const [id, name] of [['new', 'New song'], ['remake', 'Remake a song']] as const) {
    const b = button(name, () => ((state.tab = id), show()))
    b.setAttribute('aria-pressed', String(state.tab === id))
    tabs.append(b)
  }
  body.append(tabs)
  if (!connected) body.append(el('p', 'Songs are made on your own computer. Open monoCut through Local Tools to use this. You can still prepare a song here.'))
  else if (state.ready === undefined) {
    const p = el('p', 'Checking the song model…')
    body.append(p)
    void ask('song-state', {}, new AbortController().signal).then((r) => ((state.ready = r.ready), body.isConnected && show()), (e) => (p.textContent = 'The song model could not be checked: ' + (e?.message ?? e)))
  } else if (!state.ready)
    body.append(line(
      button('Get the song model', act(async () => {
        const got = await working('Getting the song model…', 'About 17 GB, once. If it stops, start it again to continue.', (signal) => ask('song-setup', {}, signal))
        if (got) (state.ready = got.ready), show()
      }), true),
      el('span', 'ACE-Step 1.5 sings and Whisper listens, both on this computer and free for any use (MIT). Downloads about 12.5 GB, plus up to 5 GB of shared software. A graphics card with 10 GB is recommended.'),
    ))
  const ready = connected && !!state.ready

  if (again) {
    const from = new Map<string, File>([...files, ...[...layers.library].map(([id, l]) => [id, l.file] as const)].filter(([, f]) => /^(audio|video)\//.test(f.type)))
    const choose = (f: File) => {
      state.original = f
      state.heard = undefined
      Object.assign(s, { lyrics: '', title: f.name.replace(/\.[^.]+$/, '') })
      show()
    }
    const first = line(picker(state.original ? 'Change the song' : '1. Choose a song', 'audio/*,video/*', ([f]) => f && choose(f)), el('span', state.original?.name ?? 'Use songs you made or are allowed to change.'))
    if (from.size) first.append(select('From this project', '', [['', 'Choose…'], ...[...from].map(([id, f]): [string, string] => [id, f.name])], (id) => id && choose(from.get(id)!)))
    body.append(first)
    const fields = el('div', '', 'fields')
    fields.append(select('New style', state.remake, Object.entries(REMAKES).map(([id, r]) => [id, r.name]), (id) => {
      state.remake = id
      s.style = REMAKES[id].style
      show()
    }))
    const keep = slide('Keep the original melody', state.keep, 0, 100, 5, (v) => (state.keep = v), '%')
    keep.title = 'High follows the original closely. Low keeps little more than the words.'
    fields.append(keep)
    if (REMAKES[state.remake].soft && !s.instrumental) {
      const short = tick('Short version: only the chorus', state.short, (v) => (state.short = v))
      short.title = 'About a minute and a half: voice and keys, then drums and bass, a break, and a low, quiet ending.'
      fields.append(short)
    }
    body.append(fields)
  } else {
    body.append(area('What is the song about?', state.about, 2, 'A calm night in the city, soft female voice, warm keys', (v) => (state.about = v), 1500))
    const answer = el('textarea')
    answer.rows = 2
    answer.placeholder = 'Paste the answer of your AI here'
    answer.setAttribute('aria-label', 'Answer from the AI')
    answer.oninput = act(() => {
      if (!answer.value.trim()) return
      fill(s, readSong(answer.value))
      show()
      toast('Style and lyrics filled in')
    })
    const write = button('Write it for me', act(async () => {
      if (!state.about.trim()) throw Error('Say what the song is about first.')
      const got = await working('Writing the song…', 'Style and lyrics take about a minute.', (signal) => ask('song', { mode: 'idea', about: state.about, language: s.language, instrumental: s.instrumental }, signal))
      if (got) fill(s, { ...got, language: s.language, instrumental: s.instrumental }), show()
    }), true)
    write.disabled = !ready
    body.append(line(write, button('Copy a prompt for your AI', act(async () => {
      const text = songPrompt(state.about.trim(), LANGUAGES.find(([id]) => id === s.language)![1], s.instrumental, s.seconds)
      try {
        await navigator.clipboard.writeText(text)
        toast('Prompt copied')
      } catch {
        save(new Blob([text], { type: 'text/markdown' }), 'song prompt.md')
      }
    })), el('span', 'A large AI such as Claude writes better lyrics than the small built-in writer.')), answer)
  }
  const words = area(again ? '2. Words of the song' : 'Lyrics', s.lyrics, 9, '[Verse 1]\nOne sung line per row\n\n[Chorus]\n…', (v) => (s.lyrics = v), 4096)
  const vocals = [area('Style', s.style, 3, 'Genre, mood, instruments and kind of voice', (v) => (s.style = v), 2000)]
  if (!s.instrumental) vocals.push(words)
  body.append(...vocals)
  if (again && !s.instrumental) {
    const read = button('Listen for the words', act(async () => {
      if (!state.original) throw Error('Choose a song first.')
      const got = await working('Listening to the song…', 'Words can be wrong. Check them before you go on.', async (signal) => hear(state.original!, await soundLength(state.original!), signal))
      if (!got) return
      state.heard = got
      if (!got.words.length) throw Error('No words were heard in this song.')
      fill(s, { lyrics: '[Verse]\n' + wordsToLines(got.words).map((l) => l.text).join('\n'), language: got.language })
      show()
    }))
    read.disabled = !ready || !state.original
    body.append(line(read, el('span', 'Or paste them. The remake sings what is written here.')))
  }
  const fields = el('div', '', 'fields')
  fields.append(
    select('Language', s.language, LANGUAGES, (v) => (s.language = v)),
    tick('No vocals', s.instrumental, (v) => ((s.instrumental = v), show())),
    ...(again ? [] : [num('Length in seconds', s.seconds, 10, 480, (v) => (s.seconds = v)), num('Tempo in BPM (0 is free)', s.tempo, 0, 300, (v) => (s.tempo = v && Math.max(30, v)))]),
    num('Takes', state.count, 1, 4, (v) => (state.count = Math.round(v))),
  )
  body.append(fields)
  const go = button(again ? 'Remake the song' : 'Make the song', act(async () => {
    if (again && !state.original) throw Error('Choose a song first.')
    await make(s, again ? state.original : undefined)
    show()
    body.querySelector('.take')?.scrollIntoView({ block: 'nearest' })
  }), true)
  go.classList.add('go')
  go.disabled = !ready
  body.append(go)
  if (state.takes.length) body.append(el('h3', 'Takes'))
  for (const take of state.takes) {
    const box = el('div', '', 'take'), player = el('audio')
    Object.assign(player, { controls: true, preload: 'metadata', src: take.url })
    const name = el('div')
    name.append(el('b', take.title), el('small', take.note))
    box.append(name, player, line(
      button('Make a music video', act(async () => {
        close()
        await takeSong(take.file, take.title, take.timed, take.finish, take.lines)
        void extra.song(c, files, new Map())
      }), true),
      button('Add to the timeline', act(async () => (await place(c, take), close()))),
      button('Save the file', () => save(take.file, take.file.name)),
    ))
    if (take.finish !== 'normal') box.append(el('small', `Placed with the sound "${SOUNDS[take.finish].name}". Change it on the right side of the editor.`))
    body.append(box)
  }
}
extra.compose = (c, files) => sheet('Song maker', (body, close) => form(body, close, c, files), true)
