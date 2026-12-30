// Music video builder: a song, a picture and lyrics become an editable timeline.
import { extra, type Context } from './actions'
import { eachBlock } from './analyze'
import { emit, toast } from './bus'
import { button, check as tick, el, num, picker, select } from './controls'
import { hides } from './device'
import { Loudness } from './dsp'
import { job, sheet } from './jobs'
import { addFile, layers, openInput } from './layers'
import { hear } from './hear'
import { separate } from './cutout'
import { openExtensions, ready } from './extensions'
import { openImages } from './images'
import { connected } from './local'
import { cutOut, DEPTH, LAYOUTS, layer, revealKeys, wander } from './layouts'
import { alignLyrics, settle, spread, tidyLyrics, timedLyrics, wordsToLines, wordTimes, type Line } from './lyrics'
import type { TextCue } from './project'
import { around, Bass, movement, part, scaled, USUAL } from './react'
import { soundLength } from './narrate'
import { soundLook, soundNames, SOUNDS } from './sounds'
import { visualNames } from './visualize'

const FRAMES: Record<string, [number, number]> = { '16:9': [1920, 1080], '9:16': [1080, 1920], '1:1': [1080, 1080] }
const state = {
  song: undefined as File | undefined, art: undefined as File | undefined, title: '', artist: '', text: '', lines: [] as Line[],
  style: 'normal', layout: 'cover', visual: 'arc', frame: '16:9', drift: true, sweep: true, length: 0, speed: 0, glow: '',
  /** Follow the bass, cut the character out, and what to show behind it. */
  beat: false, cut: false, back: undefined as File | undefined,
}
/** Whether a background remover is installed. Asked once per window. */
let remover: boolean | undefined
const apart = new WeakMap<File, { subject: File; background: File }>()
async function readTags(file: File) {
  const input = openInput(file)
  try {
    const t = await input.getMetadataTags()
    state.title = t.title ?? file.name.replace(/\.[^.]+$/, '')
    state.artist = t.artist ?? ''
    if (typeof t.lyrics === 'string' && t.lyrics.trim()) state.text = t.lyrics
    const image = t.images?.find((i) => i.kind === 'coverFront') ?? t.images?.[0]
    if (image) state.art = new File([image.data as BlobPart], 'Cover.' + (image.mimeType.split('/')[1] ?? 'jpg'), { type: image.mimeType })
  } catch {
    state.title = file.name.replace(/\.[^.]+$/, '')
  } finally {
    input.dispose()
  }
}
/** Start the builder with a song from elsewhere in the editor. */
export async function takeSong(song: File, title: string, text: string, style = 'normal', lines: Line[] = []) {
  state.length = await soundLength(song)
  Object.assign(state, { song, title, text, style, art: undefined, artist: '', lines, speed: 0 })
}
/** Plain dark cover for songs without a picture. */
async function blankCover() {
  const c = el('canvas')
  c.width = 1920
  c.height = 1080
  const ctx = c.getContext('2d')!,
    g = ctx.createRadialGradient(960, 420, 60, 960, 540, 1150)
  g.addColorStop(0, '#4a4a52')
  g.addColorStop(1, '#0b0b0d')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 1920, 1080)
  const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/png'))
  return new File([blob], 'Plain background.png', { type: 'image/png' })
}
/** Lines from the text box, with their own times when it has any. */
function readText() {
  const timed = timedLyrics(state.text, state.length)
  if (timed.length) {
    state.lines = timed
    return true
  }
  const plain = tidyLyrics(state.text)
  // Editing words keeps the timing as long as the number of lines stays the same.
  if (state.lines.length === plain.length) state.lines = state.lines.map((l, i) => ({ ...l, text: plain[i] }))
  else state.lines = []
  return false
}
/** Play the song and note when each line starts. */
function tap(song: File, words: string[]) {
  return new Promise<Line[] | undefined>((resolve) => {
    let result: Line[] | undefined
    const starts: number[] = [],
      stops = new Map<number, number>()
    const player = new Audio(URL.createObjectURL(song))
    void sheet('Tap the lyrics', (body, close) => {
      const now = el('div', '', 'tap'),
        clock = el('small', '0:00')
      const paint = () => {
        const i = starts.length
        now.replaceChildren(el('p', words[i - 1] ?? 'Get ready'), el('b', words[i] ?? 'That was the last line'), el('p', words[i + 1] ?? ''))
      }
      const hit = () => {
        if (player.paused) return void player.play()
        if (starts.length < words.length) starts.push(player.currentTime * 1000)
        paint()
      }
      const back = () => {
        const at = starts.pop()
        if (at !== undefined) player.currentTime = Math.max(0, at / 1000 - 3)
        stops.delete(starts.length)
        paint()
      }
      const go = button('Start', () => (hit(), go.blur()), true)
      go.classList.add('go')
      player.onplay = () => (go.textContent = 'Tap when the bold line starts')
      player.ontimeupdate = () => (clock.textContent = `${Math.floor(player.currentTime / 60)}:${String(Math.floor(player.currentTime % 60)).padStart(2, '0')}`)
      const line = el('div', '', 'line')
      line.append(
        button('Back one line', back),
        button('Line ends here', () => starts.length && stops.set(starts.length - 1, player.currentTime * 1000)),
        button('Done', () => {
          if (starts.length) {
            const total = player.duration * 1000
            const known = starts.map((s, i): Line => ({ text: words[i], start: s, end: stops.get(i) ?? Math.min(starts[i + 1] ?? total, s + 9000) }))
            const left = words.slice(starts.length)
            result = [...known, ...spread(left, known[known.length - 1].end, total)]
          }
          close()
        }),
        clock,
      )
      body.append(el('p', 'Press Space, or tap the button, exactly when the bold line is sung.'), now, go, line)
      body.closest('dialog')
      const keys = (e: KeyboardEvent) => {
        if (!body.isConnected) return removeEventListener('keydown', keys, true)
        if (e.key === ' ') (e.preventDefault(), e.stopPropagation(), !e.repeat && hit())
        if (e.key === 'Backspace') (e.preventDefault(), back())
      }
      addEventListener('keydown', keys, true)
      paint()
    }).then(() => {
      player.pause()
      URL.revokeObjectURL(player.src)
      resolve(result)
    })
  })
}
async function listen(words: string[]) {
  return job('Listening to the song…', async (j) => {
    j.report(0.1, 'This runs on your computer and can take a few minutes')
    const { words: heard } = await hear(state.song!, state.length, j.signal)
    if (!heard.length) throw Error('No words were heard in this song.')
    return settle(words.length ? alignLyrics(words, heard, state.length) : wordsToLines(heard), state.length)
  })
}
async function build(c: Context) {
  const { probe } = await import('./media')
  const made = await job('Building the music video…', async (j) => {
    const song = state.song!,
      speed = state.speed || SOUNDS[state.style].speed
    const id = crypto.randomUUID()
    await addFile(layers, song, 'audio', 0, id, true)
    const duration = layers.library.get(id)!.duration,
      total = Math.round(duration / speed)
    const meter = new Loudness(),
      bass = new Bass()
    await eachBlock(song, 0, duration, j.signal, (L, R, ms) => {
      meter.push(L, R)
      bass.push(L, R)
      j.report((ms / duration) * 0.6, 'Measuring the song')
    })
    const now = meter.integrated(),
      gain = Number.isFinite(now) ? 10 ** (Math.min(-14 - now, -1 - meter.peakDb()) / 20) : 1
    let art = state.art ?? (await blankCover()),
      subject: File | undefined
    if (state.cut && state.art) {
      if (!state.art.type.startsWith('image/')) throw Error('The character can be cut out of pictures here. For a video, build first and then use "Remove the background" on it.')
      const image = await createImageBitmap(state.art),
        loose = cutOut(image)
      image.close()
      if (loose) {
        subject = state.art
        art = state.back ?? (await blankCover())
      } else {
        const model = (await ready('cutout'))[0]?.id
        if (!model) throw Error('Install a background remover under Extensions first.')
        const two = apart.get(state.art) ?? (await separate(state.art, model, { signal: j.signal, report: (d, text) => j.report(Number.isNaN(d) ? d : 0.6 + d * 0.25, text) }))
        apart.set(state.art, two)
        subject = two.subject
        art = state.back ?? two.background
      }
    }
    j.report(0.85, 'Placing pictures and lyrics')
    const move = state.beat ? movement(bass.levels(), speed, { ...USUAL, sway: state.drift ? USUAL.sway : 0 }) : undefined
    const moving = art.type.startsWith('video/')
    const source = JSON.parse(await probe(art)) as { duration: number }
    const [width, height] = FRAMES[state.frame]
    const placed = await LAYOUTS[state.layout].place({
      art, moving, width, height, total, title: state.title.trim(), artist: state.artist.trim(), visual: state.visual, glow: state.glow, drift: state.drift, subject, move,
    })
    const look = placed.clip
    const calm = subject ? DEPTH : { sway: 1, zoom: 1 }
    if (move) look.k = { x: around(move.x, 50, calm.sway), y: around(move.y, 50, calm.sway), scale: scaled(move.scale, look.v?.scale ?? 100, calm.zoom) }
    else if (state.drift && !moving)
      look.k = { x: wander(total, 50, 1.6, [6100, 17300]), y: wander(total, 50, 2, [5300, 14900], 1) }
    const clips = []
    // A video background repeats until the song ends.
    const span = moving ? source.duration : total
    for (let at = 0; at < total; at += span) clips.push({ source: 0, start: 0, end: Math.max(50, Math.min(span, total - at)), muted: true, speed: 1, look: { ...structuredClone(look), ...(look.k ? { k: moving ? Object.fromEntries(Object.entries(look.k).map(([n, keys]) => [n, part(keys, at, Math.min(at + span, total))])) : structuredClone(look.k) } : {}) } })
    const sound = soundLook(state.style)
    const recording = layer({
      assetId: id, to: duration, gain: Math.max(0.05, Math.min(4, gain)), ...(speed !== 1 ? { speed } : {}), look: { ...sound, v: { ...sound.v, fadeOut: 1200 } }, width: 50,
    })
    if (speed === 1) delete recording.look!.s
    const text = (fields: Partial<TextCue>): TextCue => ({
      id: 'cue-' + crypto.randomUUID(), text: '', startMs: 0, endMs: total, kind: 'subtitle', fontSize: 40, fontFamily: 'sans-serif', positionX: 50, positionY: 48,
      maxWidth: 84, alignment: 'center', color: '#ffffff', outline: false, background: false, look: { s: { weight: '800', anim: 'fade' }, v: { shadow: 70, animIn: 180, animOut: 180 } }, ...fields,
    })
    const cues = settle(state.lines, duration).map((l) => {
      const cue = text({ text: l.text, startMs: Math.round(l.start / speed), endMs: Math.round(l.end / speed), ...structuredClone(placed.lyric(l.text)) })
      if (placed.wordByWord) (cue.look ??= {}).k = { ...cue.look?.k, reveal: revealKeys(wordTimes(l).map((t) => Math.round((t - l.start) / speed))) }
      return cue
    })
    if (placed.pause)
      for (const [i, c] of [...cues.entries()].slice(1)) {
        const from = cues[i - 1].endMs + 700, to = c.startMs - 700
        if (to - from > 4000) cues.push(text({ startMs: from, endMs: to, ...structuredClone(placed.lyric(placed.pause)) }))
      }
    for (const name of placed.names) cues.push(text({ kind: 'title', fontSize: 21, look: { s: { weight: '600' }, v: { shadow: 60, spacing: 1, fadeIn: 700 } }, ...structuredClone(name) }))
    layers.tracks = [...layers.tracks.filter((t) => t.panel), recording, ...placed.layers]
    layers.visual = 'off'
    layers.karaoke = state.sweep
    const name = [state.title.trim(), state.artist.trim()].filter(Boolean)
    return { sources: [source], clips, cues, markers: [], replace: true, frame: state.frame, ...(c.total ? {} : { title: name.join(' - ') || null }) }
  })
  if (!made) return false
  emit('timeline', made)
  toast('The music video is on the timeline')
  return true
}
function form(body: HTMLElement, close: () => void, c: Context) {
  const show = () => form(body, close, c)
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
  body.replaceChildren()
  body.classList.add('recap')
  const input = (label: string, value: string, set: (v: string) => void) => {
    const l = el('label', label),
      i = el('input')
    i.value = value
    i.maxLength = 120
    i.oninput = () => set(i.value)
    l.append(i)
    return l
  }
  const files = el('div', '', 'line')
  files.append(
    picker(state.song ? 'Change the song' : '1. Choose a song', 'audio/*,video/*', ([f]) => f && void act(async () => {
      state.length = await soundLength(f)
      Object.assign(state, { song: f, art: undefined, text: '', lines: [], artist: '' })
      await readTags(f)
      show()
    })()),
    el('span', state.song ? `${state.song.name}, ${Math.floor(state.length / 60000)}:${String(Math.floor(state.length / 1000) % 60).padStart(2, '0')}` : 'MP3, WAV, FLAC, M4A or a video with sound'),
  )
  if (!state.song && !hides('compose')) files.append(button('Make one with AI', () => (close(), extra.compose(c, new Map(), new Map()))))
  body.append(files)
  if (!state.song) return
  const art = el('div', '', 'line')
  art.append(picker(state.art ? 'Change the picture' : '2. Choose a picture or video', 'image/*,video/*', ([f]) => f && ((state.art = f), show())), el('span', state.art?.name ?? 'Or leave it out for a plain dark background'))
  const paint = (label: string, set: (f: File) => void) => connected && art.append(button(label, act(() => openImages(new Map(), (f) => (set(f), show())))))
  paint('Make one with AI', (f) => (state.art = f))
  if (state.art?.type.startsWith('image/')) {
    art.append(tick('Character and background apart', state.cut, (v) => ((state.cut = v), show())))
    if (state.cut) {
      art.append(picker(state.back ? 'Change what is behind' : 'Put something else behind', 'image/*,video/*', ([f]) => f && ((state.back = f), show())), el('span', state.back?.name ?? 'The background is painted in where the character was'))
      paint('Make a background with AI', (f) => (state.back = f))
      if (state.back) art.append(button('Use the original background', () => ((state.back = undefined), show())))
      if (connected && remover === undefined) void ready('cutout').then((l) => ((remover = !!l.length), remover || show()), () => {})
      if (!connected) art.append(el('span', 'Needs a picture that is already cut out, or the AI tools to do it.'))
      else if (remover === false) art.append(button('Get a background remover', () => (close(), openExtensions('cutout')), true))
    }
  }
  body.append(art)
  const fields = el('div', '', 'fields')
  fields.append(input('Title', state.title, (v) => (state.title = v)), input('Artist', state.artist, (v) => (state.artist = v)))
  body.append(fields)
  const area = el('textarea')
  area.rows = 8
  area.value = state.text
  area.placeholder = '3. Paste the lyrics, one line per row. LRC and SRT text keeps its times.'
  area.setAttribute('aria-label', 'Lyrics')
  const timing = el('p')
  const report = () => {
    const timed = readText(),
      count = tidyLyrics(state.text).length
    timing.textContent = timed ? `${state.lines.length} ${state.lines.length === 1 ? 'line has its' : 'lines have their'} own times.` : state.lines.length ? `${state.lines.length} ${state.lines.length === 1 ? 'line is' : 'lines are'} timed.` : count ? `${count} lines need times. Tap along with the song${connected ? ', or let monoCut listen' : ''}. Without that they are spread evenly.` : 'No lyrics: the video shows the title and the sound picture.'
  }
  area.oninput = () => {
    state.text = area.value
    report()
  }
  const times = el('div', '', 'line')
  times.append(
    picker('Open a lyrics file', '.lrc,.srt,.vtt,.txt', ([f]) => f && void f.text().then((t) => ((state.text = t), (state.lines = []), show()))),
    button('Tap the times', act(async () => {
      const words = state.lines.length ? state.lines.map((l) => l.text) : tidyLyrics(state.text)
      if (!words.length) throw Error('Paste the lyrics first.')
      const lines = await tap(state.song!, words)
      if (lines) {
        state.text = lines.map((l) => l.text).join('\n')
        state.lines = settle(lines, state.length)
      }
      show()
    })),
  )
  if (connected)
    times.append(button('Find the times by listening', act(async () => {
      const lines = await listen(state.lines.length ? state.lines.map((l) => l.text) : tidyLyrics(state.text))
      if (lines) (state.text = lines.map((l) => l.text).join('\n')), (state.lines = lines)
      show()
    })))
  body.append(area, timing, times)
  report()
  const options = el('div', '', 'fields')
  options.append(
    select('Layout', state.layout, Object.entries(LAYOUTS).map(([id, l]) => [id, l.name]), (v) => {
      Object.assign(state, { layout: v, speed: 0, beat: false }, LAYOUTS[v].choose)
      show()
    }),
    select('Sound', state.style, soundNames(), (v) => {
      Object.assign(state, { style: v, speed: 0 })
      show()
    }),
    num('Speed', state.speed || SOUNDS[state.style].speed, 0.5, 2, (v) => (state.speed = v), 0.01),
    select('Sound picture', state.visual, [...visualNames(), ['off', 'None']], (v) => (state.visual = v)),
    select('Frame shape', state.frame, [['16:9', '16:9 landscape'], ['9:16', '9:16 vertical'], ['1:1', '1:1 square']], (v) => (state.frame = v)),
    tick('Gentle movement', state.drift, (v) => (state.drift = v)),
    tick('Move with the beat', state.beat, (v) => (state.beat = v)),
    tick('Light up words as they are sung', state.sweep, (v) => (state.sweep = v)),
  )
  body.append(options)
  if (c.total) body.append(el('p', 'This replaces what is on the timeline now. Undo brings that back.'))
  const go = button('Build the music video', act(async () => {
    if (!state.lines.length) {
      const words = tidyLyrics(state.text)
      if (words.length) state.lines = spread(words, state.length * 0.06, state.length * 0.96)
    }
    if (await build(c)) close()
  }), true)
  go.classList.add('go')
  body.append(go)
}
extra.song = (c) => ((remover = undefined), sheet('Music video', (body, close) => form(body, close, c), true))
