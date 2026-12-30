// Opening a project of another editor: which files it needs, which of its timelines, and afterwards an
// honest list of what came over the same, what is only close and what is missing.
import { CanvasSink } from 'mediabunny'
import { reverse, reverseSound } from '../bake'
import { button, check, el, row, select } from '../controls'
import { keepLut, luts, parseCube } from '../fx'
import { scriptNamed, scriptOf } from '../plugins'
import { findFace } from '../faces'
import { job, sheet, type Job } from '../jobs'
import { isImage, openInput, STILL_MS } from '../layers'
import type { Project } from '../project'
import { baseline, textSize } from '../text'
import { build, sceneOf, type Built, type Found, type Kit, type Row, type Scene } from './build'
import { lastOf, match, needed, tableId } from './find'
import type { Foreign } from './model'
import { timecodeOf } from '../timecode'
import { lettersOf, type Known } from './exchange'
import { readExchange } from './exchanged'
import { readAfterEffects } from './aep'
import { readResolve } from './drp'
import { readPremiere } from './prproj'
import { readRecipes, recipesOf, type Recipe } from './recipes'
import { readTemplates, type Template } from './templates'

/** Project files of other editors, by their ending. */
export const FOREIGN = ['.prproj', '.aep', '.drp', '.drt', '.fcpxml', '.xml', '.otio', '.edl']
export const isForeign = (name: string) => FOREIGN.some((end) => name.toLowerCase().endsWith(end))
const MOST = 1024 * 1024 * 1024

async function unpacked(file: File): Promise<string> {
  const head = new Uint8Array(await file.slice(0, 2).arrayBuffer())
  if (head[0] !== 0x1f || head[1] !== 0x8b) return file.text()
  // A small file can unpack into a huge one, so it is counted while it comes.
  const reader = file.stream().pipeThrough(new DecompressionStream('gzip')).getReader(), parts: BlobPart[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > MOST) throw Error('This project file is too large to read here.')
    parts.push(value)
  }
  return new Blob(parts).text()
}
export async function readForeign(file: File): Promise<Foreign> {
  if (file.size > MOST) throw Error('This project file is too large to read here.')
  if (/\.dr[pt]$/i.test(file.name)) return readResolve(file, file.name)
  if (/\.(fcpxml|xml|otio|edl)$/i.test(file.name)) return readExchange(lettersOf(new Uint8Array(await file.arrayBuffer())), file.name)
  return /\.aep$/i.test(file.name) ? readAfterEffects(new Uint8Array(await file.arrayBuffer()), file.name) : readPremiere(await unpacked(file), file.name)
}

const lengthOf = async (track: { computeDuration(): Promise<number>; getFirstTimestamp(): Promise<number> }) => Math.round(((await track.computeDuration()) - (await track.getFirstTimestamp())) * 1000)
/** A color table or a script that a grade names. */
async function tableIn(file: File, others: File[]): Promise<Found | string> {
  const found: Found = { file, kind: 'table', width: 0, height: 0, plays: 0, seen: 0, heard: 0 }
  if (/\.dctl$/i.test(file.name)) {
    const extra = await scriptOf(file, others)
    return typeof extra === 'string' ? extra : { ...found, extra }
  }
  try {
    if (file.size > 32 * 1024 * 1024) return 'is larger than 32 MB'
    return { ...found, extra: { lut: keepLut(parseCube(await file.text(), file.name)) } }
  } catch (e) {
    return 'cannot be used. ' + String((e as Error).message).replace(/\.$/, '')
  }
}
/** What the editor will find in a file, or a sentence about why it cannot be used. */
async function look(file: File): Promise<Found | string> {
  if (isImage(file)) {
    try {
      const b = await createImageBitmap(file), found: Found = { file, kind: 'image', width: b.width, height: b.height, plays: 5000, seen: STILL_MS, heard: 0 }
      b.close()
      return found
    } catch {
      return 'is a kind of picture that browsers cannot show. Save it as PNG'
    }
  }
  const input = openInput(file)
  try {
    const video = await input.getPrimaryVideoTrack(), audio = await input.getPrimaryAudioTrack(), heard = audio && (await audio.canDecode()) ? await lengthOf(audio) : 0
    if (!video) return heard > 0 ? { file, kind: 'audio', width: 0, height: 0, plays: 0, seen: 0, heard } : 'has no sound that can be played here. Convert it to WAV'
    const plays = (await video.canDecode()) ? await playerLength(file) : 0
    if (plays < 100) return 'uses a video format that browsers cannot play, as cameras and studios do. Convert it to MP4 (H.264) under the same name'
    return { file, kind: 'video', width: await video.getDisplayWidth(), height: await video.getDisplayHeight(), plays, seen: await lengthOf(video), heard }
  } catch {
    return 'cannot be read here'
  } finally {
    input.dispose()
  }
}
function playerLength(file: File) {
  return new Promise<number>((done) => {
    const v = el('video'), url = URL.createObjectURL(file), end = (ms: number) => {
      clearTimeout(timer)
      v.onloadedmetadata = v.onerror = null
      v.removeAttribute('src')
      v.load()
      URL.revokeObjectURL(url)
      done(ms)
    }
    const timer = setTimeout(() => end(0), 20000)
    v.preload = 'metadata'
    v.muted = true
    v.onloadedmetadata = () => end(v.videoWidth && Number.isFinite(v.duration) ? Math.round(v.duration * 1000) : 0)
    v.onerror = () => end(0)
    v.src = url
  })
}

const blobOf = (c: HTMLCanvasElement | OffscreenCanvas) => ('convertToBlob' in c ? c.convertToBlob({ type: 'image/png' }) : new Promise<Blob | null>((done) => c.toBlob(done, 'image/png')))
export async function card(name: string, w: number, h: number, words: string[]): Promise<File> {
  const k = Math.min(1, 1920 / Math.max(w, h)), c = el('canvas'), ctx = c.getContext('2d')!
  c.width = Math.max(2, Math.round(w * k))
  c.height = Math.max(2, Math.round(h * k))
  ctx.fillStyle = words.length ? '#26262b' : '#000'
  ctx.fillRect(0, 0, c.width, c.height)
  if (words.length) {
    const size = Math.max(6, Math.min(c.width, c.height) / 14)
    ctx.strokeStyle = '#ffffff26'
    ctx.lineWidth = Math.max(1, size / 14)
    ctx.strokeRect(size / 2, size / 2, c.width - size, c.height - size)
    ctx.fillStyle = '#ffffffb8'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    words.forEach((line, i) => {
      ctx.font = `${i ? 400 : 700} ${size * (i ? 0.62 : 1)}px sans-serif`
      ctx.fillText(line, c.width / 2, c.height / 2 + (i - (words.length - 1) / 2) * size * 1.3, c.width - size * 2)
    })
  }
  return new File([(await blobOf(c))!], name.replace(/[\\/:*?"<>|]/g, ' ').slice(0, 180), { type: 'image/png' })
}
function kitOf(found: Map<string, Found>, task: Job): Kit {
  return {
    found: (id) => found.get(id),
    async still(f, ms) {
      const input = openInput(f.file)
      try {
        const track = await input.getPrimaryVideoTrack(), shot = track && (await new CanvasSink(track).getCanvas(Math.max(0, ms) / 1000 + (await track.getFirstTimestamp()) + 0.002)), blob = shot && (await blobOf(shot.canvas))
        return blob ? new File([blob], f.file.name.replace(/\.[^.]*$/, '') + ` at ${(ms / 1000).toFixed(2)} s.png`, { type: 'image/png' }) : undefined
      } finally {
        input.dispose()
      }
    },
    async back(f, from, to, sound) {
      try {
        const made = await look(await (sound ? reverseSound : reverse)(f.file, Math.round(from), Math.round(to), { signal: task.signal, report: () => {} }))
        return typeof made === 'string' ? undefined : made
      } catch (e) {
        if (task.signal.aborted) throw e
      }
    },
    card,
    letters(cue, W, H) {
      const s = textSize(cue, W, H)
      return { ...s, base: baseline(cue, s.size) }
    },
    face: findFace,
    extra(path) {
      const own = found.get(tableId(path))?.extra, name = lastOf(path).toLowerCase()
      if (own) return own
      // One that was added earlier will do as well.
      const lut = [...luts].find(([, l]) => l.name.toLowerCase() === name)?.[0]
      return lut ? { lut } : /\.dctl$/.test(name) ? scriptNamed(lastOf(path)) : undefined
    },
    report: (done, text) => task.report(done, text),
  }
}

const SIGNS = { same: ['Came over', 'The same as in the other program, or as near as the eye can tell.'], close: ['Came over, but look at it', 'monoCut has an effect of its own for this, or a part of it is missing.'], left: ['Left out', 'monoCut has nothing for this yet.'] } as const
function listed(rows: Row[], how: Row['how']) {
  const own = rows.filter((r) => r.how === how)
  if (!own.length) return
  const box = el('details', '', 'came ' + how), head = el('summary', SIGNS[how][0]), list = el('ul')
  box.open = how !== 'same'
  head.append(el('b', String(own.reduce((n, r) => n + r.count, 0))))
  for (const r of own) {
    const line = el('li')
    line.append(el('span', r.kind), el('strong', r.name + (r.count > 1 ? ` × ${r.count}` : '')))
    if (r.note || (how === 'left' && r.where)) line.append(el('small', [r.note, how === 'left' ? r.where : ''].filter(Boolean).join(' · ')))
    list.append(line)
  }
  box.append(head, el('p', SIGNS[how][1]), list)
  return box
}
const words = (f: Foreign, rows: Row[]) => [`${f.app}: ${f.name}`, ...(['left', 'close', 'same'] as const).flatMap((how) => ['', SIGNS[how][0] + ':', ...rows.filter((r) => r.how === how).map((r) => `- ${r.kind}: ${r.name}${r.count > 1 ? ' x ' + r.count : ''}${r.note ? ' (' + r.note + ')' : ''}${r.where && how === 'left' ? ' [' + r.where + ']' : ''}`)])].join('\n')

/** Ask for its media, build it and tell what happened. Undefined when the person changes their mind. */
export async function openForeign(file: File): Promise<{ project: Project; assets: Map<string, File> } | undefined> {
  const f = await job('Reading the project…', async (j) => (j.report(NaN, file.name), readForeign(file)))
  if (!f) return
  if (!f.order.length) throw Error('There is no timeline with anything on it in this project.')
  let chosen = f.order[0], ready = false
  const files: File[] = [], found = new Map<string, Found>(), bad = new Map<string, string>()
  await sheet('Open a project of ' + f.app, (body, close) => {
    const info = el('p'), list = el('ul', '', 'need'), go = button('Open', () => ((ready = true), close()), true), wait = el('p', '', 'quiet')
    go.classList.add('go')
    const show = () => {
      const all = needed(f, chosen), gone = all.filter((m) => !found.has(m.id)), line = f.lines.get(chosen)!
      info.textContent = all.length ? (gone.length ? `“${line.name}” uses ${all.length} ${all.length === 1 ? 'file' : 'files'}. A project only remembers where they are, so show monoCut the files, or the folder they are in. ${gone.length === all.length ? '' : `${gone.length} still missing.`}` : `All ${all.length} files of “${line.name}” are here.`) : `“${line.name}” needs no files.`
      list.replaceChildren(
        ...all.map((m) => {
          const item = el('li', '', found.has(m.id) ? 'here' : 'gone'), why = bad.get(m.id)
          item.append(el('span', m.name), el('small', found.has(m.id) ? 'Found' : why ? 'It ' + why + '.' : 'Missing'))
          item.title = m.path
          return item
        }),
      )
      go.textContent = gone.length && gone.length < all.length ? `Open without ${gone.length} ${gone.length === 1 ? 'file' : 'files'}` : gone.length ? 'Open without any files' : 'Open'
    }
    const take = async (more: File[]) => {
      if (!more.length) return
      files.push(...more)
      go.disabled = true
      const all = [...new Map(f.order.flatMap((id) => needed(f, id)).map((m) => [m.id, m])).values()].filter((m) => !found.has(m.id))
      // The ones for the chosen timeline first, a few at a time.
      const now = new Set(needed(f, chosen).map((m) => m.id)), queue = all.sort((a, b) => Number(now.has(b.id)) - Number(now.has(a.id)))
      let n = 0
      const work = async () => {
        for (let m; (m = queue.shift()); ) {
          const own = match(m, more), got = own && (await (m.table ? tableIn(own, files) : look(own)))
          if (typeof got === 'string') bad.set(m.id, got)
          else if (got) (found.set(m.id, got), bad.delete(m.id))
          wait.textContent = `Looking at the files… ${++n} of ${all.length}`
        }
      }
      await Promise.all([work(), work(), work()])
      wait.textContent = ''
      go.disabled = false
      show()
    }
    const ask = (folder: boolean) => {
      const input = el('input')
      Object.assign(input, { type: 'file', multiple: true, webkitdirectory: folder, className: folder ? 'folder' : 'files', hidden: true })
      input.onchange = () => void take([...(input.files ?? [])])
      body.append(input)
      return input
    }
    const one = ask(false), many = ask(true)
    if (f.order.length > 1) body.append(select('Timeline', chosen, f.order.map((id): [string, string] => [id, f.lines.get(id)!.name]), (id) => ((chosen = id), show())))
    body.append(info, row(button('Choose files…', () => one.click()), button('Choose a folder…', () => many.click())), wait, list, go)
    show()
  })
  if (!ready) return
  const made: Built | undefined = await job('Rebuilding the project…', async (j) => {
    if (!f.again) return build(f, chosen, kitOf(found, j))
    const known: Known = new Map()
    for (const [id, x] of found) if (x.kind !== 'table') known.set(id, { width: x.width, height: x.height, length: x.kind === 'image' ? 0 : Math.max(x.seen, x.heard), code: x.kind === 'image' ? undefined : await timecodeOf(x.file).catch(() => undefined) })
    return build(f.again(known), chosen, kitOf(found, j))
  })
  if (!made) return
  await cameOver(f, made.rows, 'Start editing')
  return made
}
/** The list of what is the same, close or missing. */
export async function cameOver(f: Foreign, rows: Row[], next: string) {
  await sheet('What came over', (body, close) => {
    const go = button(next, close, true)
    go.classList.add('go')
    body.classList.add('came-over')
    for (const how of ['left', 'close', 'same'] as const) body.append(...[listed(rows, how)].filter((x) => x !== undefined))
    body.append(
      button('Save this list', () => {
        const a = el('a')
        a.href = URL.createObjectURL(new Blob([words(f, rows)], { type: 'text/plain' }))
        a.download = f.name + ' - what came over.txt'
        a.click()
        setTimeout(() => URL.revokeObjectURL(a.href), 10000)
      }),
      go,
    )
  })
}
/** The same thing said twice is one line. */
function gathered(rows: Row[]) {
  const all = new Map<string, Row>()
  for (const q of rows) {
    const key = [q.how, q.kind, q.name, q.note].join('|'), old = all.get(key)
    if (old) old.count += q.count
    else all.set(key, { ...q })
  }
  return [...all.values()]
}
const EMPTY: Omit<Row, 'name'> = { how: 'left', kind: 'Presets', note: 'nothing in it that monoCut has', count: 1, where: '' }
const full = (r: Recipe) => Object.values(r.look).some((x) => x && Object.keys(x).length)
const titled = (f: Foreign, files: File[]) => ({ ...f, name: files.length > 1 ? `${files.length} files` : f.name })
/** Presets of other editors, ready for monoCut's own list. */
export async function openPresets(files: File[]): Promise<Recipe[]> {
  const out: Recipe[] = [], rows: Row[] = []
  let last: Foreign | undefined
  await job('Reading the presets…', async (j) => {
    for (const file of files) {
      j.report(NaN, file.name)
      if (file.size > 64 * 1024 * 1024) throw Error('This file is too large for presets.')
      last = readRecipes(new Uint8Array(await file.arrayBuffer()), file.name)
      for (const r of await recipesOf(last, kitOf(new Map(), j))) {
        // What monoCut has nothing for at all would be an empty card.
        if (full(r)) out.push(r)
        else r.rows.push({ ...EMPTY, name: r.name })
        rows.push(...r.rows)
      }
    }
  })
  const all = gathered(rows)
  if (last && all.some((r) => r.how !== 'same')) await cameOver(titled(last, files), all, 'Go on')
  return out
}
/** Templates of other editors: graphics for the open project, which is `W` by `H`, and presets. Undefined when the person changes their mind. */
export async function openTemplates(files: File[], W: number, H: number): Promise<{ scenes: (Scene & { name: string })[]; presets: Recipe[] } | undefined> {
  const list = await job('Reading the templates…', async (j) => {
    const all: Template[] = []
    for (const file of files) (j.report(NaN, file.name), all.push(...(await readTemplates(file))))
    return all
  })
  if (!list?.length) return
  const scenes = list.filter((t) => t.as === 'scene'), wanted = new Set(scenes.length > 1 ? [] : scenes)
  // A pack may hold a hundred titles. Its effects take no room, so all of them come along.
  if (scenes.length > 1) {
    let ready = false
    const effects = list.filter((t) => t.as === 'preset' && t.f.order.length).length
    await sheet('Choose graphics', (body, close) => {
      const go = button('Add', () => ((ready = true), close()), true), box = el('div', '', 'pick-list'), find = el('input')
      go.classList.add('go')
      Object.assign(find, { type: 'search', placeholder: 'Search' })
      find.setAttribute('aria-label', 'Search templates')
      const rows = scenes.map((t) => ({ t, row: check(t.group ? `${t.name} (${t.group})` : t.name, false, (on) => (on ? wanted.add(t) : wanted.delete(t))) }))
      find.oninput = () => rows.forEach(({ t, row }) => (row.hidden = !`${t.name} ${t.group}`.toLowerCase().includes(find.value.trim().toLowerCase())))
      box.append(...rows.map((r) => r.row))
      body.append(el('p', `Every graphic becomes one layer at the playhead.${effects ? ` ${effects} effects from here go to “My presets”.` : ''}`), find, box, go)
    })
    if (!ready) return
  }
  const rows: Row[] = [], out: { scenes: (Scene & { name: string })[]; presets: Recipe[] } = { scenes: [], presets: [] }
  const done = await job('Rebuilding the templates…', async (j) => {
    for (const t of list) {
      if (t.as === 'scene') {
        if (!wanted.has(t)) continue
        const found = new Map<string, Found>()
        for (const m of needed(t.f, t.id)) {
          const own = match(m, t.files), got = own && (await (m.table ? tableIn(own, t.files) : look(own)))
          if (got && typeof got !== 'string') found.set(m.id, got)
        }
        const made = await sceneOf(t.f, t.id, kitOf(found, j), W, H)
        out.scenes.push({ ...made, name: t.name })
        rows.push(...made.rows)
      } else if (!t.f.order.length) rows.push(...t.f.notes.map((n): Row => ({ how: 'left', kind: 'Templates', name: t.name, note: n, count: 1, where: '' })))
      else for (const r of await recipesOf(t.f, kitOf(new Map(), j))) {
        if (full(r)) out.presets.push(r)
        else r.rows.push({ ...EMPTY, name: r.name })
        rows.push(...r.rows)
      }
    }
    return true
  })
  if (!done) return
  const all = gathered(rows)
  if (all.some((r) => r.how !== 'same')) await cameOver(titled(list[0].f, files), all, 'Go on')
  return out
}
