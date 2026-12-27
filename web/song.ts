// Music video builder: a song, a picture and lyrics become an editable timeline.
import { extra, type Context } from './actions'
import { eachBlock } from './analyze'
import { emit, toast } from './bus'
import { button, check as tick, el, picker, select } from './controls'
import { Loudness } from './dsp'
import { job, sheet } from './jobs'
import { addFile, layers, openInput, type Layer } from './layers'
import { connected, local } from './local'
import type { Key, Look } from './look'
import { alignLyrics, settle, spread, tidyLyrics, timedLyrics, wordsToLines, type Line, type Word } from './lyrics'
import type { TextCue } from './project'
import { soundLength } from './recap'

const STYLES: Record<string, { name: string; speed: number; look: Look }> = {
  normal: { name: 'As recorded', speed: 1, look: {} },
  nightcore: { name: 'Nightcore: faster and higher', speed: 1.12, look: { s: { pitch: 'shift' }, v: { lowCut: 65, mid: 1.5, treble: 2 } } },
  fast: { name: 'Hard nightcore', speed: 1.25, look: { s: { pitch: 'shift' }, v: { bass: 5, treble: 3, compress: 25 } } },
  slowed: { name: 'Slowed with echo', speed: 0.86, look: { s: { pitch: 'shift' }, v: { bass: 2, echo: 22 } } },
}
const state = {
  song: undefined as File | undefined, art: undefined as File | undefined, title: '', artist: '', text: '', lines: [] as Line[],
  style: 'normal', layout: 'cover', visual: 'arc', frame: '16:9', drift: true, sweep: true, length: 0,
}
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
    const blob = await local('transcribe', { language: '', from: 0, to: state.length, script: '' }, j.signal, state.song!)
    const heard = JSON.parse(await blob.text()) as Word[]
    if (!heard.length) throw Error('No words were heard in this song.')
    return settle(words.length ? alignLyrics(words, heard, state.length) : wordsToLines(heard), state.length)
  })
}
async function build(c: Context) {
  const { probe } = await import('./media')
  const made = await job('Building the music video…', async (j) => {
    const song = state.song!, style = STYLES[state.style],
      wide = state.frame === '16:9'
    const id = crypto.randomUUID()
    await addFile(layers, song, 'audio', 0, id, true)
    const duration = layers.library.get(id)!.duration,
      total = Math.round(duration / style.speed)
    const meter = new Loudness()
    await eachBlock(song, 0, duration, j.signal, (L, R, ms) => {
      meter.push(L, R)
      j.report((ms / duration) * 0.8, 'Measuring the song')
    })
    const now = meter.integrated(),
      gain = Number.isFinite(now) ? 10 ** (Math.min(-14 - now, -1 - meter.peakDb()) / 20) : 1
    j.report(0.85, 'Placing pictures and lyrics')
    const art = state.art ?? (await blankCover())
    const moving = art.type.startsWith('video/')
    const source = JSON.parse(await probe(art)) as { duration: number }
    const card = state.layout === 'card' && !moving
    const look: Look = {
      s: { fit: 'cover' },
      v: { brightness: card ? 45 : 62, ...(card ? { blur: 45 } : {}), vignette: 35, scale: 106, ...(moving ? {} : { fadeIn: 700, fadeOut: 1500 }) },
    }
    if (state.drift && !moving) {
      // A slow figure-of-eight that never shows the edge of the picture.
      const x: Key[] = [], y: Key[] = []
      for (let t = 0, i = 0; t <= total; t += 5000, i++) {
        x.push({ t, v: 50 + Math.sin(i * 0.9) * 2, e: 'smooth' })
        y.push({ t, v: 50 + Math.sin(i * 1.8) * 1.4, e: 'smooth' })
      }
      look.k = { x, y }
    }
    const clips = []
    // A video background repeats until the song ends.
    const span = moving ? source.duration : total
    for (let at = 0; at < total; at += span) clips.push({ source: 0, start: 0, end: Math.max(50, Math.min(span, total - at)), muted: true, speed: 1, look: structuredClone(look) })
    const tracks: Layer[] = [{
      id: crypto.randomUUID(), assetId: id, start: 0, from: 0, to: duration, gain: Math.max(0.05, Math.min(4, gain)), panel: '', locked: false, muted: false, solo: false, hidden: false,
      lane: 0, x: 50, y: 50, width: 50, opacity: 1, fade: 0, ...(style.speed !== 1 ? { speed: style.speed } : {}), look: { ...structuredClone(style.look), v: { ...style.look.v, fadeOut: 1200 } },
    }]
    if (card) {
      const cover = crypto.randomUUID()
      await addFile(layers, art, 'overlay', 0, cover, true)
      const image = layers.library.get(cover)!.image!
      const width = Math.min(wide ? 34 : 62, ((wide ? 62 : 38) * image.width) / image.height * (wide ? 9 / 16 : 16 / 9))
      tracks.push({
        id: crypto.randomUUID(), assetId: cover, start: 0, from: 0, to: total, gain: 0, panel: '', locked: false, muted: false, solo: false, hidden: false,
        lane: 0, x: wide ? 24 : 50, y: wide ? 46 : 27, width, opacity: 1, fade: 0, look: { v: { fadeIn: 700, fadeOut: 1500 } }, name: 'Cover',
      })
    }
    const text = (fields: Partial<TextCue>): TextCue => ({
      id: 'cue-' + crypto.randomUUID(), text: '', startMs: 0, endMs: total, kind: 'subtitle', fontSize: 40, fontFamily: 'sans-serif', positionX: card && wide ? 69 : 50, positionY: card ? (wide ? 46 : 62) : 48,
      maxWidth: card && wide ? 52 : 84, alignment: 'center', color: '#ffffff', outline: false, background: false, look: { s: { weight: '800', anim: 'fade' }, v: { shadow: 70, animIn: 180, animOut: 180 } }, ...fields,
    })
    const cues = settle(state.lines, duration).map((l) => text({ text: l.text, startMs: Math.round(l.start / style.speed), endMs: Math.round(l.end / style.speed), fontSize: wide ? 40 : 34 }))
    const name = [state.title.trim(), state.artist.trim()].filter(Boolean)
    if (name.length)
      cues.push(text({
        text: name.join('\n'), kind: 'title', fontSize: 21, positionX: card && wide ? 24 : 50, positionY: card ? (wide ? 84 : 49) : wide ? 10 : 8, maxWidth: card && wide ? 40 : 80,
        look: { s: { weight: '600' }, v: { shadow: 60, spacing: 1, fadeIn: 700 } },
      }))
    layers.tracks = [...layers.tracks.filter((t) => t.panel), ...tracks]
    layers.visual = state.visual as typeof layers.visual
    layers.karaoke = state.sweep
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
  body.append(files)
  if (!state.song) return
  const art = el('div', '', 'line')
  art.append(picker(state.art ? 'Change the picture' : '2. Choose a picture or video', 'image/*,video/*', ([f]) => f && ((state.art = f), show())), el('span', state.art?.name ?? 'Or leave it out for a plain dark background'))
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
    timing.textContent = timed ? `${state.lines.length} lines with their own times.` : state.lines.length ? `${state.lines.length} lines are timed.` : count ? `${count} lines need times. Tap along with the song${connected ? ', or let Local Tools listen' : ''}. Without that they are spread evenly.` : 'No lyrics: the video shows the title and the sound picture.'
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
    times.append(button('Listen with Local Tools', act(async () => {
      const lines = await listen(state.lines.length ? state.lines.map((l) => l.text) : tidyLyrics(state.text))
      if (lines) (state.text = lines.map((l) => l.text).join('\n')), (state.lines = lines)
      show()
    })))
  body.append(area, timing, times)
  report()
  const options = el('div', '', 'fields')
  options.append(
    select('Sound', state.style, Object.entries(STYLES).map(([id, s]) => [id, s.name]), (v) => (state.style = v)),
    select('Layout', state.layout, [['cover', 'Full picture'], ['card', 'Cover card on a blurred background']], (v) => (state.layout = v)),
    select('Sound picture', state.visual, [['arc', 'Mirrored arc'], ['spectrum', 'Spectrum'], ['wave', 'Waveform'], ['pulse', 'Pulse'], ['off', 'None']], (v) => (state.visual = v)),
    select('Frame shape', state.frame, [['16:9', '16:9 landscape'], ['9:16', '9:16 vertical'], ['1:1', '1:1 square']], (v) => (state.frame = v)),
    tick('Slow background movement', state.drift, (v) => (state.drift = v)),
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
extra.song = (c) => sheet('Music video', (body, close) => form(body, close, c), true)
