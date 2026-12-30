// Music for every scene: finds the scenes, gives each one a mood, gets a piece of music for it and lays all of them
// under the voice, with crossfades, silences before hard cuts and more music where nobody speaks.
import { extra, save, speechSpans, type Context } from './actions'
import { eachBlock } from './analyze'
import { channelAt, rate, Strip } from './audio'
import { emit, toast } from './bus'
import { open } from './compose'
import { button, el, picker, slide } from './controls'
import { Loudness } from './dsp'
import { job, sheet } from './jobs'
import { addFile, layers, type Layer } from './layers'
import { layer } from './layouts'
import { connected, local } from './local'
import { sequence } from './monitor'
import { arrange, EVEN, findScenes, lengths, MOODS, readScenes, scorePrompt, type Join, type Piece, type Said, type Scene } from './moods'

const NAME = 'Scene music: '
const state = { scenes: [] as Scene[], made: new Map<string, File>(), level: -30, lift: 5, ready: undefined as boolean | undefined }
const idOf = (s: Scene, seconds: number) => JSON.stringify([s.style || s.mood, s.tempo, seconds])
const clock = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`
function spoken(): Said[] {
  // Karaoke captions are a few words each. Sentences are easier to judge.
  const out: Said[] = []
  for (const c of [...sequence().cues].filter((c) => c.kind !== 'title').sort((a, b) => a.startMs - b.startMs)) {
    const last = out[out.length - 1]
    if (last && c.startMs - last.end < 500 && !/[.!?…。！？]["”’)]*$/.test(last.text) && last.text.length < 240) (last.end = c.endMs), (last.text += ' ' + c.text.trim())
    else out.push({ start: c.startMs, end: c.endMs, text: c.text.trim() })
  }
  return out
}
async function weigh(file: File, signal: AbortSignal): Promise<Piece> {
  const meter = new Loudness(), strip = new Strip(rate), quiet: number[] = []
  strip.configure({ ...channelAt({ look: { v: EVEN } }, 0) })
  let length = 0
  const id = crypto.randomUUID()
  await addFile(layers, file, 'audio', 0, id, true)
  length = layers.library.get(id)!.duration
  layers.library.delete(id)
  await eachBlock(file, 0, length, signal, (L, R) => {
    strip.process(L, R, 0, L.length)
    meter.push(L, R)
    for (let i = 0; i + 2400 <= L.length && quiet.length < 200; i += 2400) quiet.push(L.subarray(i, i + 2400).reduce((s, x) => s + x * x, 0) / 2400)
  })
  const loud = meter.integrated(), first = quiet.findIndex((p) => 10 * Math.log10(p + 1e-12) > loud - 14)
  return { duration: length, loud: Number.isFinite(loud) ? loud : -20, lead: first > 5 ? (first - 1) * 50 : 0 }
}
/** Two free tracks that play into a bus, which leaves room for the voice. */
function tracks() {
  const mixer = (layers.mixer ??= {}),
    old = Object.keys(mixer).find((id) => id[0] === 'B' && mixer[id].name === 'Music'),
    bus = old ?? Array.from({ length: 8 }, (_, i) => 'B' + (i + 1)).find((id) => !mixer[id]),
    used = Math.max(-1, ...layers.tracks.filter((t) => layers.library.get(t.assetId)?.kind === 'audio').map((t) => t.lane ?? 0)),
    base = Math.min(60, used + 1)
  if (bus && !old) mixer[bus] = { name: 'Music', look: { v: { e2f: 1000, e2g: -1.5, e2q: 0.7, e3f: 2600, e3g: -3.5, e3q: 0.7, stereo: 115 } } }
  if (bus) for (const n of [base, base + 1]) mixer['A' + (n + 1)] = { ...mixer['A' + (n + 1)], to: bus }
  return base
}
async function compose(c: Context, files: Map<string, File>) {
  const { scenes } = state, total = c.total, want = lengths(scenes, total)
  const todo = scenes.flatMap((s, i) => (s.song || state.made.has(idOf(s, want[i])) ? [] : [i]))
  if (todo.length && !state.ready) throw Error('Some scenes need new music, which the song model makes on this computer. Give every scene a song of the project, or get the model in the Song maker.')
  if (todo.length) {
    const got = await job('Making the music…', async (j) => {
      j.report(NaN, 'About half a minute for each scene, on your graphics card.')
      return open(await local('song', { mode: 'score', seed: Math.floor(Math.random() * 1e9), scenes: todo.map((i) => ({ style: (scenes[i].style || MOODS[scenes[i].mood].style) + ', instrumental, no vocals, soft dynamics that leave room for a narrator', tempo: scenes[i].tempo, seconds: Math.min(480, Math.max(10, want[i])) })) }, j.signal, '', j.report))
    })
    if (!got) return false
    got.forEach((take, k) => state.made.set(idOf(scenes[todo[k]], want[todo[k]]), new File([take.sound], scenes[todo[k]].name.replace(/[^\p{L}\p{N} -]/gu, '').slice(0, 60).trim() + '.flac', { type: 'audio/flac' })))
    if (got.length < todo.length) throw Error(`${got.length} of ${todo.length} pieces are ready, then the graphics card ran out of memory. Close other programs or exports that use it and start again: only the missing pieces are made.`)
  }
  // Music that an earlier run placed makes way for the new one.
  layers.tracks = layers.tracks.filter((t) => !t.name?.startsWith(NAME))
  const songs = scenes.map((s, i) => (s.song ? layers.library.get(s.song)?.file : state.made.get(idOf(s, want[i]))))
  const speech = await speechSpans(files, () => false)
  if (!speech) return false
  const pieces = await job('Fitting the music to the voice…', async (j) => {
    const known = new Map<File, Piece>(), out: (Piece | undefined)[] = []
    for (const [i, f] of songs.entries()) {
      j.report(i / songs.length, `Scene ${i + 1} of ${songs.length}`)
      if (f && !known.has(f)) known.set(f, await weigh(f, j.signal))
      out.push(f && known.get(f))
    }
    return out
  })
  if (!pieces) return false
  const base = tracks(), own = new Map<File, string>()
  const add: Layer[] = []
  for (const [k, p] of arrange(scenes, speech, total, pieces, state.level, state.lift).entries()) {
    const file = songs[p.scene]!, known = scenes[p.scene].song ?? own.get(file) ?? [...layers.library].find(([, l]) => l.file === file)?.[0], id = known ?? crypto.randomUUID()
    if (!known) await addFile(layers, file, 'audio', 0, id, true)
    own.set(file, id)
    const { scene, ...fields } = p
    add.push(layer({ ...fields, assetId: id, width: 50, lane: base + (k % 2), name: (NAME + scenes[scene].name).slice(0, 120) }))
  }
  layers.audioTracks = Math.max(layers.audioTracks ?? 1, base + 2)
  layers.tracks = [...layers.tracks, ...add]
  emit('edit')
  toast(`Music for ${add.length} ${add.length === 1 ? 'scene' : 'scenes'} added`)
  return true
}
function form(body: HTMLElement, close: () => void, c: Context, files: Map<string, File>) {
  const show = () => form(body, close, c, files), said = spoken()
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
  const line = (...nodes: (Node | string)[]) => {
    const l = el('div', '', 'line')
    l.append(...nodes)
    return l
  }
  body.replaceChildren()
  body.classList.add('recap')
  if (!c.total) return body.append(el('p', 'Add your video first. Then every scene of it can get its own music.'))
  if (connected && state.ready === undefined) void local('song-state', {}, new AbortController().signal).then(async (r) => ((state.ready = !!JSON.parse(await r.text()).ready), body.isConnected && show()), () => (state.ready = false))
  state.scenes = state.scenes.filter((s) => s.at < c.total - 1000)
  if (!state.scenes.length) state.scenes = findScenes(said, (c.markers ?? []).filter((m) => m < c.total), c.total)
  body.append(el('p', (c.markers?.length ? 'A scene starts at each marker. ' : said.length ? 'The scenes and moods were read from the captions. ' : 'Set markers where the feeling changes, or add captions, and the scenes are found for you. ') + 'Correct them here, or let an AI of your choice read the story.'))
  const answer = el('textarea')
  answer.rows = 2
  answer.placeholder = 'Paste the answer of your AI here'
  answer.setAttribute('aria-label', 'Answer from the AI')
  answer.oninput = act(() => {
    if (!answer.value.trim()) return
    state.scenes = readScenes(answer.value, said, c.total)
    show()
    toast(`${state.scenes.length} scenes filled in`)
  })
  const prompt = button('Copy a prompt for your AI', act(async () => {
    const text = scorePrompt(said)
    try {
      await navigator.clipboard.writeText(text)
      toast('Prompt copied')
    } catch {
      save(new Blob([text], { type: 'text/markdown' }), 'music prompt.md')
    }
  }))
  prompt.disabled = !said.length
  body.append(line(button('Find the scenes again', () => ((state.scenes = []), show())), prompt, picker('Add songs of your own', 'audio/*', act2, true)), answer)
  function act2(list: File[]) {
    void act(async () => {
      for (const f of list) await addFile(layers, f, 'audio', 0, crypto.randomUUID(), true)
      emit('edit')
      show()
    })()
  }
  const songs = [...layers.library].filter(([, l]) => l.kind === 'audio' && l.duration > 8000 && !layers.tracks.some((t) => t.panel && layers.library.get(t.assetId) === l)).slice(0, 80)
  const table = el('div', '', 'scenes')
  for (const [i, s] of state.scenes.entries()) {
    const row = el('div', '', 'scene'), text = el('input')
    Object.assign(text, { type: 'text', value: s.style, maxLength: 1500, placeholder: MOODS[s.mood].style })
    text.setAttribute('aria-label', `Music of scene ${i + 1}`)
    text.onchange = () => (s.style = text.value.trim())
    const title = el('div', '', 'scene-name')
    title.append(el('b', clock(s.at)), el('span', s.name))
    const pick = (label: string, value: string, options: [string, string][], set: (v: string) => void) => {
      const n = el('select')
      for (const [id, name] of options) n.add(new Option(name, id))
      n.value = value
      n.setAttribute('aria-label', `${label} of scene ${i + 1}`)
      n.onchange = () => set(n.value)
      return n
    }
    row.append(
      title,
      pick('Mood', s.song ? 'song:' + s.song : s.mood, [...Object.entries(MOODS).map(([id, m]): [string, string] => [id, m.name]), ...songs.map(([id, l]): [string, string] => ['song:' + id, '♪ ' + l.file.name.slice(0, 50)])], (v) => {
        if (v.startsWith('song:')) s.song = v.slice(5)
        else Object.assign(s, { mood: v, song: undefined, style: '', tempo: MOODS[v].tempo, level: MOODS[v].level })
        show()
      }),
      pick('Start', s.join, [['blend', 'Flows in'], ['cut', 'Silence, then hard'], ['soft', 'Very softly']], (v) => (s.join = v as Join)),
      pick('Level', String(Math.round(s.level)), [-6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6].map((n) => [String(n), (n > 0 ? '+' : '') + String(n).replace('-', '−') + ' dB']), (v) => (s.level = Number(v))),
    )
    if (i) {
      const join = button('×', () => (state.scenes.splice(i, 1), show()))
      join.title = 'Let the scene before go on instead'
      join.setAttribute('aria-label', `Remove scene ${i + 1}`)
      row.append(join)
    }
    if (!s.song) row.append(text)
    table.append(row)
  }
  body.append(table)
  const fields = el('div', '', 'fields')
  fields.append(
    slide('Loudness of the music', state.level, -45, -14, 1, (v) => (state.level = v), ' LUFS'),
    slide('Louder where nobody speaks', state.lift, 0, 12, 1, (v) => (state.lift = v), ' dB'),
  )
  body.append(fields)
  const go = button('Add the music', act(async () => (await compose(c, files)) && close()), true)
  go.classList.add('go')
  body.append(go)
  if (!connected) body.append(el('p', 'Without AI tools, choose songs of your own for the scenes. With AI tools set up under Extensions, monoCut can also write new music for each scene.'))
}
extra.score = (c, files) => sheet('Music for every scene', (body, close) => form(body, close, c, files), true)
