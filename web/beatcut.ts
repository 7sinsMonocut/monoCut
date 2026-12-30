// Beat edit: a song and clips become a fast edit. One shot for every beat, one camera move through every cut, and an
// order in which each shot hands something on to the next.
import { CanvasSink } from 'mediabunny'
import { extra, type Context } from './actions'
import { takeApart } from './apart'
import { HOP, levels, onsets } from './analyze'
import { bestStart, chain, choose, H, hit, lightOf, look, moments, opening, pace, steady, strongest, thin, W, ways, type Seen, type Shot, type Small } from './beatplan'
import { emit, toast } from './bus'
import { button, check, el, num, picker, select } from './controls'
import { beats } from './dsp'
import { openExtensions, ready } from './extensions'
import { bundled } from './fonts'
import { job, sheet, type Job } from './jobs'
import { LEAD, leadLayer, wayFor, windowLayer } from './enter'
import { addFile, isImage, layers, openInput, type Layer } from './layers'
import { correct, evenOut } from './even'
import { layer } from './layouts'
import { connected, local } from './local'
import type { Key, Look } from './look'
import { fileOf } from './monitor'
import type { TextCue } from './project'
import { soundLength } from './narrate'
import { shaped } from './shapes'
import { sources, type Source } from './sources'
import { unzip } from './unzip'

const FRAMES: Record<string, [number, number]> = { '16:9': [1920, 1080], '9:16': [1080, 1920], '1:1': [1080, 1080] }
const state = {
  song: undefined as File | undefined, clips: [] as File[], title: '', length: 30, songMs: 0, start: -1, every: 'auto', frame: '16:9',
  order: 'linked', crisp: true, hits: true, sounds: false, own: true, even: true, glow: true, smooth: false, card: true, behind: true, reach: true, apart: true,
}
let remover: string | undefined | null = null, frames: string | undefined
/** Fast at both cuts and slow between them. */
const CURVE: [number, number][] = [[0, 1.9], [0.2, 1.55], [0.42, 0.55], [0.68, 0.55], [0.86, 1.55], [1, 1.9]]
/** Small pictures of a clip, twelve a second, or fewer for very long ones. */
async function watch(file: File, j: Job, step: (done: number) => void): Promise<{ seen: Seen[]; fps: number; ms: number }> {
  const small = el('canvas')
  Object.assign(small, { width: W, height: H })
  const ctx = small.getContext('2d', { willReadFrequently: true })!,
    grab = (): Small => ctx.getImageData(0, 0, W, H).data
  if (isImage(file)) {
    const image = await createImageBitmap(file)
    ctx.drawImage(image, 0, 0, W, H)
    image.close()
    return { seen: [look(grab())], fps: 1, ms: 0 }
  }
  const input = openInput(file)
  try {
    const track = await input.getPrimaryVideoTrack()
    if (!track || !(await track.canDecode())) throw Error(file.name + ' cannot be read here.')
    const first = await track.getFirstTimestamp(), ms = ((await track.computeDuration()) - first) * 1000,
      fps = ms > 300000 ? 6 : 12, seen: Seen[] = []
    const sink = new CanvasSink(track, { width: W, height: H, fit: 'fill', poolSize: 1 })
    let before: Small | undefined
    for await (const frame of sink.canvasesAtTimestamps(Array.from({ length: Math.max(1, Math.floor((ms / 1000) * fps)) }, (_, i) => first + i / fps))) {
      j.signal.throwIfAborted()
      if (frame) ctx.drawImage(frame.canvas, 0, 0)
      const now = grab()
      seen.push(look(now, before))
      before = now
      if (seen.length % 24 === 0) {
        step(seen.length / fps / (ms / 1000))
        await new Promise((r) => setTimeout(r))
      }
    }
    return { seen, fps, ms: Math.floor(ms) }
  } finally {
    input.dispose()
  }
}
/** The media tab may already have this file. */
async function sourceOf(file: File): Promise<Source> {
  for (const s of sources.values()) {
    const f = fileOf(s.url)
    if (f && (f === file || (f.name === file.name && f.size === file.size && f.lastModified === file.lastModified))) return s
  }
  const { probe } = await import('./media')
  return JSON.parse(await probe(file))
}
async function blackPicture() {
  const c = el('canvas')
  Object.assign(c, { width: 1920, height: 1080 })
  const ctx = c.getContext('2d')!
  ctx.fillRect(0, 0, 1920, 1080)
  return new File([await new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/png'))], 'Black.png', { type: 'image/png' })
}
const line = (...list: [number, number, Key['e']?][]): Key[] => list.map(([t, v, e = 'linear']) => ({ t: Math.round(t), v, e }))

async function build(c: Context) {
  const [width, height] = FRAMES[state.frame]
  const made = await job('Making the beat edit…', async (j) => {
    // The song
    const song = state.song!, wanted = state.length * 1000
    j.report(0.02, 'Listening for the beat')
    const [onset, loud] = [await onsets(song, 0, state.songMs, j.signal), await levels(song, 0, state.songMs, j.signal)]
    const found = beats(onset, HOP)
    if (found.times.length < 8) throw Error('No steady beat was found in this song.')
    const even = steady(found.times), quick = (even[even.length - 1] - even[0]) / (even.length - 1), felt = pace(quick)
    // "Every beat" means the beat that is felt.
    let grid = thin(even, felt * (state.every === 'auto' ? 1 : Number(state.every)), onset, HOP)
    if (grid.length < 6) throw Error('The song is too short for this.')
    const beat = (grid[grid.length - 1] - grid[0]) / (grid.length - 1)
    let first = state.start < 0 ? 0 : Math.max(0, grid.findIndex((t) => t >= state.start * 1000 - beat / 2))
    if (state.start < 0) {
      const power = loud.map((db) => 10 ** (Math.max(-60, db) / 40))
      first = bestStart(grid, power, HOP, Math.min(grid.length - 5, Math.round(wanted / beat)))
    }
    grid = grid.slice(first)
    const tail = state.card && state.title.trim() ? Math.max(2, Math.round(3500 / beat)) : 0
    const units = Math.min(grid.length - 1, Math.max(4, Math.round(wanted / beat)))
    if (units < 4) throw Error('The song is too short after this place.')
    // The first shot stands longer when it carries the title.
    const title = state.title.trim(), long = title ? 2 : 1
    const marks = Array.from({ length: units + 1 }, (_, i) => Math.round(grid[i] - grid[0])).filter((_, i) => i === 0 || i >= long),
      count = marks.length - 1, need = Math.round(beat)

    // The clips
    const all: Shot[][] = [], length: number[] = []
    for (const [i, file] of state.clips.entries()) {
      j.report(0.05 + (0.55 * i) / state.clips.length, `Looking at clip ${i + 1} of ${state.clips.length}`)
      const w = await watch(file, j, (d) => j.report(0.05 + (0.55 * (i + d)) / state.clips.length))
      length.push(w.ms)
      if (!w.ms) {
        const s = w.seen[0]
        all.push([{ clip: i, from: 0, to: need, first: s.point, last: s.point, in: s.color, out: s.color, move: [0, 0], lively: 0.4 }])
        continue
      }
      let list = moments(i, w.seen, w.fps, need)
      if (!list.length) list = moments(i, w.seen, w.fps, need, false)
      all.push(list)
    }
    let shots = choose(all, count)
    if (!shots.length) throw Error('The clips are too short for this song. Use longer ones.')
    if (state.order === 'linked') shots = title ? opening(shots) : chain(shots)
    else shots.sort((a, b) => a.clip - b.clip || a.from - b.from)
    const strong = new Set(strongest(grid.slice(0, units + 1), onset, HOP).map((b) => marks.indexOf(Math.round(grid[b] - grid[0]))).filter((i) => i > 0))
    const way = ways(shots, (i) => strong.has(i))

    // The sounds in the clips: a shot starts where something hits, as long as its clip goes on after that.
    if (state.own) for (const [i, s] of shots.entries()) {
      if (!length[s.clip]) continue
      j.report(0.6 + (0.03 * i) / shots.length, 'Finding the hits in the clips')
      const dur = marks[i + 1] - marks[i], room = reach(all[s.clip], s) - dur
      const db = await levels(state.clips[s.clip], s.from, Math.min(length[s.clip], s.from + Math.max(dur * 0.4, room)), j.signal).catch(() => [])
      const at = Math.min(hit(db, HOP) * HOP, Math.max(room, dur * 0.35))
      if (at > 0) shots[i] = { ...s, from: s.from + Math.max(0, at - 20), to: Math.max(s.to, s.from + at + Math.min(dur, reach(all[s.clip], s) - at)) }
    }

    // The timeline
    j.report(0.63, 'Placing the shots')
    const used = [...new Set(shots.map((s) => s.clip))], list: Source[] = []
    for (const i of used) list.push(await sourceOf(state.clips[i]))
    const smoothed = new Map<number, File>()
    const clips = shots.map((s, i) => {
      const dur = marks[i + 1] - marks[i], still = !length[s.clip], src = list[used.indexOf(s.clip)]
      // A shot that has to stand longer goes on in its clip as far as there is no cut, then it gets slower.
      const from = still ? 0 : s.from, to = still ? dur : Math.max(from + 60, Math.min(length[s.clip], Math.round(s.from + (i === 0 && long > 1 ? Math.min(dur, reach(all[s.clip], s)) : Math.min(dur, s.to - s.from))))),
        grow = way[i] === 'out' ? [114, 105] : i % 3 === 2 && way[i] !== 'in' ? [112, 104] : [104, still ? 118 : 112]
      const look: Look = {
        s: { fit: 'cover', trans: 'flow-' + way[i] }, v: { transMs: Math.min(400, Math.round((dur * 0.55) / 10) * 10) },
        k: { scale: line([from, grow[0]], [to, grow[1]]), focusX: line([from, s.first[0] * 100], [to, s.last[0] * 100]), focusY: line([from, s.first[1] * 100], [to, s.last[1] * 100]) },
      }
      const strongCut = strong.has(i)
      if (state.glow && i) Object.assign(look.v!, { transGlow: strongCut ? 110 : 55 }) && (look.s!.transInk = lightOf(shots[i - 1].out, s.in))
      if (state.own && !still) {
        // Loud on the cut and out of the way of the next one.
        look.v!.lowCut = 120
        look.k!.volume = line([from, 110], [from + (to - from) * 0.45, 90], [to, 12])
      }
      return { source: used.indexOf(s.clip), start: from, end: to, muted: !state.own || still, speed: Math.max(0.1, Math.min(16, (to - from) / dur)), look, src }
    })
    if (state.even) for (const [i, c] of clips.entries()) {
      j.report(0.63 + (0.05 * i) / clips.length, 'Balancing the colors')
      correct(c.look, await evenOut(state.clips[shots[i].clip], c.start, c.end, j.signal))
    }
    if (state.smooth && frames) for (const [i, c] of clips.entries()) {
      if (!length[shots[i].clip] || c.end - c.start < 400) continue
      const file = state.clips[shots[i].clip], say = `Extra frames for shot ${i + 1} of ${clips.length}`
      const got = await unzip(await local('smooth', { model: frames, from: c.start, to: c.end, times: 4, drawn: true }, j.signal, file, (d) => j.report(0.68 + (0.2 * (i + (d || 0))) / clips.length, say)))
      if (!got.has('smooth.mp4')) continue
      const made = await sourceOf(new File([got.get('smooth.mp4')!], `${file.name.replace(/\.[^.]+$/, '')} ${i + 1} smooth.mp4`, { type: 'video/mp4' })), by = c.start, long = Math.min(c.end - c.start, made.duration)
      for (const keys of Object.values(c.look.k!)) for (const k of keys) k.t = Math.max(0, Math.min(long, k.t - by))
      Object.assign(c, { source: list.push(made) - 1, src: made, start: 0, end: long, speed: long / (marks[i + 1] - marks[i]) })
      c.look.k!.speed = shaped(CURVE, 0, long).map((k) => ({ ...k, v: Math.round(k.v * 100) / 100 }))
      smoothed.set(i, new File([got.get('smooth.mp4')!], made.name, { type: 'video/mp4' }))
    }
    const end = marks[count], total = end + (tail ? Math.round(tail * beat) : 0)
    const tracks: Layer[] = []

    // Shots that reach into each other: on the strongest beats the next character is there first, stands apart from its
    // background and is lit anew. Elsewhere only the light goes on, or the next shot opens inside the old one.
    const turns = [...strong].filter((i) => i < count), wide = (i: number) => Math.max(1, (height * clips[i].src.width) / clips[i].src.height / width) * 100, taken = new Set<number>(),
      whole = (i: number) => smoothed.get(i) ?? state.clips[shots[i].clip], lead = (i: number) => Math.min(LEAD, Math.round((marks[i] - marks[i - 1]) * 0.6))
    let hidden = false
    if (state.apart && remover) {
      const tries = [...(title && state.behind ? [0] : []), ...turns].filter((i) => length[shots[i].clip]).slice(0, 7)
      for (const [n, i] of tries.entries()) {
        const a = clips[i], dur = marks[i + 1] - marks[i]
        const got = await takeApart({ file: whole(i), from: a.start, to: a.end, speed: a.speed, look: a.look, at: marks[i], dur, width: wide(i), ink: lightOf(shots[i].in, shots[i].out) }, remover, (height / width) * 100, j,
          (d) => j.report(0.68 + (0.27 * (n + d)) / tries.length, `Lifting the character out of shot ${i + 1}`)).catch((e) => { if (j.signal.aborted) throw e; return undefined })
        if (!got) continue
        taken.add(i)
        if (!i) hidden = got.hides > 0.5
        const src = await sourceOf(got.plate)
        Object.assign(a, { source: list.push(src) - 1, src, start: 0, end: Math.min(src.duration, Math.round(a.end - a.start)), look: got.back })
        tracks.push(got.sub, ...got.dust)
        if (!i) continue
        const kind = 'flow-lead-' + wayFor(got.edges, i % 2 ? 'up' : 'left')
        Object.assign(a.look.s!, { trans: kind })
        Object.assign(a.look.v!, { transMs: 400, transGlow: 0 })
        tracks.push({ ...leadLayer(got.sub, kind, lead(i)), lane: 3 })
      }
    }
    // Between the strongest beats as well, but never twice in a row.
    const more = Array.from({ length: count }, (_, i) => i).filter((i) => i % 4 === 2 && ![i - 1, i, i + 1].some((k) => strong.has(k) || taken.has(k)))
    if (state.reach) for (const [n, i] of [...turns.filter((i) => !taken.has(i)), ...more].sort((a, b) => a - b).entries()) {
      const a = clips[i], before = clips[i - 1], still = !length[shots[i].clip]
      if (n % 2 === 0 || still) {
        a.look.s!.trans = 'flow-ember'
        a.look.v!.transMs = 440
        continue
      }
      a.look.s!.trans = 'flow-through'
      a.look.v!.transMs = 400
      const id = crypto.randomUUID(), focus = (name: string) => before.look.k![name].at(-1)!.v
      await addFile(layers, whole(i), 'overlay', 0, id, true)
      tracks.push({ ...windowLayer(layer({ assetId: id, name: 'Shot', start: marks[i], from: a.start, to: a.end, speed: a.speed, width: wide(i), look: { v: Object.fromEntries(Object.entries(a.look.v ?? {}).filter(([k]) => /^n\d/.test(k))), s: a.look.s?.nodes ? { nodes: a.look.s.nodes } : {}, k: { scale: a.look.k!.scale } } }), [focus('focusX'), focus('focusY')], lead(i)), lane: 3 })
    }

    // Title, with the character of the first shot in front of it when a background remover is there.
    const cues: TextCue[] = [], cue = (fields: Partial<TextCue>): TextCue => ({
      id: 'cue-' + crypto.randomUUID(), text: title, startMs: 0, endMs: end, kind: 'title', fontSize: 100, fontFamily: 'sans-serif', positionX: 50, positionY: 50, maxWidth: 100,
      alignment: 'center', color: '#ffffff', outline: false, background: false, ...fields,
    })
    if (title) {
      const fontFamily = await bundled('poster'), room = ((width / height) * 540 * 0.9) / Math.max(2, [...title].length * 0.43),
        glow = { fxAuraReach: 6, fxAuraPower: 90 }, s = { weight: '400', upper: '1', fx: 'aura', fxAuraInk: '#5aa8ff' }
      let front = taken.has(0) && !hidden
      if (!taken.has(0) && state.behind && remover && length[shots[0].clip]) {
        const file = smoothed.get(0) ?? state.clips[shots[0].clip], a = clips[0]
        const got = await unzip(await local('cutout', { model: remover, video: true, from: a.start, to: a.end }, j.signal, file, (d, t) => j.report(Number.isNaN(d) ? d : 0.65 + d * 0.3, t)))
        if (got.has('mask.webm')) {
          const [cut, own] = [crypto.randomUUID(), crypto.randomUUID()]
          await addFile(layers, new File([got.get('mask.webm')!], file.name.replace(/\.[^.]+$/, '') + ' mask.webm', { type: 'video/webm' }), 'overlay', 0, cut, true)
          await addFile(layers, file, 'overlay', 0, own, true)
          const grow = a.look.k!.scale, grade = Object.fromEntries(Object.entries(a.look.v ?? {}).filter(([n]) => /^n\d/.test(n)))
          tracks.push(layer({
            assetId: own, name: 'Subject', start: 0, from: a.start, to: a.end, speed: a.speed, width: Math.max(1, (height * a.src.width) / a.src.height / width) * 100,
            look: { v: { ...grade, cutFrom: a.start }, s: { ...(a.look.s?.nodes ? { nodes: a.look.s.nodes } : {}), cut, shot: '1' }, k: { scale: [grow[0], { ...grow[1], v: grow[1].v + 4 }], ...(a.look.k?.speed ? { speed: a.look.k.speed } : {}) } },
          }))
          front = true
        }
      }
      cues.push(cue({
        startMs: 125, endMs: marks[1], fontFamily, fontSize: Math.round(Math.max(12, Math.min(front ? 330 : 260, room))), positionY: front ? 34 : 50,
        look: { v: glow, s: { ...s, shot: hidden ? 'front' : '1' }, k: { scale: line([0, 126, 'out'], [260, 100], [marks[1], 107]) } },
      }))
      if (tail) {
        const span = total - end, pulses = Array.from({ length: tail - 2 }, (_, n) => n + 1).flatMap((n): [number, number, Key['e']?][] => [[n * beat - 1, 100 + n, 'hold'], [n * beat, 108 + n, 'out'], [n * beat + beat / 2, 100 + n]])
        cues.push(cue({
          startMs: end, endMs: total, fontFamily, fontSize: Math.round(Math.max(12, Math.min(150, room * 0.8))), positionY: 48,
          look: { v: glow, s, k: { scale: line([0, 145, 'out'], [300, 100], ...pulses), opacity: line([0, 100], [span * 0.72, 100], [span * 0.96, 0]) } },
        }))
        list.push(await sourceOf(await blackPicture()))
        clips.push({ source: list.length - 1, start: 0, end: span, muted: true, speed: 1, look: { s: { trans: 'flow-in' }, v: { transMs: 360, transGlow: state.glow ? 120 : 0 } }, src: list[list.length - 1] })
      }
    }

    // Sound
    const id = crypto.randomUUID()
    await addFile(layers, song, 'audio', 0, id, true)
    const begin = Math.max(0, Math.round(grid[0]))
    tracks.push(layer({ assetId: id, name: 'Song', from: begin, to: Math.min(layers.library.get(id)!.duration, begin + total), gain: state.own ? 0.8 : 1, width: 50, look: { v: { fadeIn: 20, fadeOut: tail ? Math.round(beat * 3.5) : 700 }, s: {} } }))
    if (state.sounds) {
      const { sfxItem, sfxId, recipeOf } = await import('./sfx')
      const lanes: number[] = []
      const sound = async (sfx: string, at: number, gain: number) => {
        const look = { s: { sfx }, v: {} }, item = sfxItem(look)!, key = sfxId(recipeOf(look)!)
        if (!layers.library.has(key)) layers.library.set(key, item)
        const start = Math.max(0, Math.round(at))
        let lane = lanes.findIndex((e) => e <= start)
        if (lane < 0) lane = lanes.push(0) - 1
        lanes[lane] = start + item.duration
        tracks.push(layer({ assetId: key, name: item.file.name.replace('.wav', ''), start, to: item.duration, gain, width: 50, lane: lane + 1, look }))
      }
      await sound('airhit', 0, 0.3)
      for (const [i, w] of way.entries()) if (i > 1 && strong.has(i)) await sound('whoosh', marks[i] - 440, 0.12)
      else if (i > 1 && i % 4 === 0 && w !== 'in') await sound('whoosh', marks[i] - 440, 0.08)
      if (tail) await sound('airhit', end, 0.3)
    }
    const flashes = [0, ...strong].sort((a, b) => a - b).map((i) => marks[i])
    if (tail) flashes.push(end)
    const master: Look | undefined = state.crisp || state.hits ? {
      v: { vignette: 15 }, s: state.crisp ? { fx: 'crisp' } : {},
      ...(state.hits ? { k: { brightness: line([0, 100, 'hold'], ...flashes.flatMap((t): [number, number, Key['e']?][] => [...(t ? ([[t - 1, 100, 'hold']] as [number, number, Key['e']?][]) : []), [t + (t ? 0 : 1), 125, 'out'], [t + 240, 100, 'hold']])) } } : {}),
    } : undefined
    layers.tracks = [...layers.tracks.filter((t) => t.panel), ...tracks]
    layers.visual = 'off'
    if (master) layers.master = master
    else delete layers.master
    const links = shots.slice(1).map((s, i) => Math.hypot(s.first[0] - shots[i].last[0], s.first[1] - shots[i].last[1]))
    return {
      sources: list, clips: clips.map(({ src: _, ...clip }) => clip), cues, markers: [], replace: true, frame: state.frame, ...(c.total ? {} : { title: title || null }),
      about: `${count} shots at ${Math.round(60000 / quick / felt)} beats a minute` + (links.length ? `, from ${Math.floor(begin / 60000)}:${String(Math.floor(begin / 1000) % 60).padStart(2, '0')} of the song` : ''),
    }
  })
  if (!made) return false
  const { about, ...timeline } = made
  emit('timeline', timeline)
  toast(about)
  return true
}
/** How long a clip goes on without a cut from the start of a shot. */
function reach(list: Shot[], s: Shot) {
  let to = s.to
  for (const o of [...list].sort((a, b) => a.from - b.from)) if (o.from > s.from && o.from <= to) to = Math.max(to, o.to)
  return to - s.from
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
  const song = el('div', '', 'line'), film = el('div', '', 'line')
  song.append(
    picker(state.song ? 'Change the song' : '1. Choose a song', 'audio/*,video/*', ([f]) => f && void act(async () => {
      state.songMs = await soundLength(f)
      Object.assign(state, { song: f, start: -1 })
      show()
    })()),
    el('span', state.song ? `${state.song.name}, ${Math.floor(state.songMs / 60000)}:${String(Math.floor(state.songMs / 1000) % 60).padStart(2, '0')}` : 'Songs with a clear beat work best'),
  )
  film.append(
    picker(state.clips.length ? 'Add clips' : '2. Choose clips or pictures', 'video/*,image/*', (f) => {
      state.clips.push(...f.filter((x) => !state.clips.some((o) => o.name === x.name && o.size === x.size)))
      show()
    }, true),
    el('span', state.clips.length ? `${state.clips.length} ${state.clips.length === 1 ? 'clip' : 'clips'}` : 'Long videos are fine: the best moments between their cuts are used'),
  )
  if (state.clips.length) film.append(button('Start over', () => ((state.clips = []), show())))
  body.append(song, film)
  const title = el('label', 'Title'), input = el('input')
  Object.assign(input, { value: state.title, maxLength: 60, placeholder: 'Optional' })
  input.oninput = () => {
    if (!!state.title.trim() !== !!input.value.trim()) setTimeout(() => (show(), body.querySelector<HTMLInputElement>('label input')?.focus()))
    state.title = input.value
  }
  title.append(input)
  body.append(title)
  const options = el('div', '', 'fields')
  options.append(
    num('Length in seconds', state.length, 5, 600, (v) => (state.length = v), 1),
    select('Start of the song', state.start < 0 ? 'best' : 'own', [['best', 'Where it opens up'], ['own', 'At a time of my own']], (v) => ((state.start = v === 'best' ? -1 : 0), show())),
    ...(state.start < 0 ? [] : [num('Start at second', state.start, 0, Math.max(0, Math.floor(state.songMs / 1000) - 3), (v) => (state.start = v), 0.1)]),
    select('A new shot', state.every, [['auto', 'Every beat'], ['2', 'Every 2 beats'], ['4', 'Every 4 beats']], (v) => (state.every = v)),
    select('Order', state.order, [['linked', 'Each shot leads into the next'], ['own', 'As in the list of clips']], (v) => (state.order = v)),
    select('Frame shape', state.frame, [['16:9', '16:9 landscape'], ['9:16', '9:16 vertical'], ['1:1', '1:1 square']], (v) => (state.frame = v)),
    check('Crisp and deep colors', state.crisp, (v) => (state.crisp = v)),
    check('Light on strong beats', state.hits, (v) => (state.hits = v)),
    check('Light that crosses the cuts', state.glow, (v) => (state.glow = v)),
    check('Shots that reach into each other', state.reach, (v) => (state.reach = v)),
    ...(remover ? [check('Characters step out of their shots (half a minute each)', state.apart, (v) => (state.apart = v))] : []),
    check('Same color balance in every shot', state.even, (v) => (state.even = v)),
    check('Sounds of the clips on the beat', state.own, (v) => (state.own = v)),
    check('Extra whooshes', state.sounds, (v) => (state.sounds = v)),
    ...(frames ? [check('Smooth slow motion (takes some minutes)', state.smooth, (v) => (state.smooth = v))] : []),
  )
  if (state.title.trim()) {
    options.append(check('End with the title', state.card, (v) => (state.card = v)))
    if (remover) options.append(check('Character in front of the title', state.behind, (v) => (state.behind = v)))
  }
  body.append(options)
  if (connected && remover === undefined) {
    const more = el('div', '', 'line')
    more.append(button('Get a background remover', () => (close(), openExtensions('cutout'))), el('span', 'It lifts characters out of their shots, so they enter before the cut and stand in front of the title.'))
    body.append(more)
  }
  if (c.total) body.append(el('p', 'This replaces what is on the timeline now. Undo brings that back.'))
  const go = button('Make the edit', act(async () => {
    if (!state.song) throw Error('Choose a song first.')
    if (!state.clips.length) throw Error('Choose some clips first.')
    if (await build(c)) close()
  }), true)
  go.classList.add('go')
  body.append(go)
}
extra.beatcut = async (c) => {
  if (remover === null || !remover) remover = connected ? (await ready('cutout').catch(() => []))[0]?.id : undefined
  if (connected) frames ??= (await ready('motion').catch(() => []))[0]?.id
  await sheet('Beat edit', (body, close) => form(body, close, c), true)
}
