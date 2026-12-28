// Lip sync: a voice becomes keyframes for `mouthOpen` and `mouthWide`. A drawn mouth, a set of
// pictures or an avatar shows them. Nothing leaves the computer and no model is needed.
import { character, isPuppet } from './characters'
import { addLayer, extra, type Context } from './actions'
import { eachBlock } from './analyze'
import { emit, toast } from './bus'
import { button, el, select, slide } from './controls'
import { drawMouth, hasPoses, MOUTHS, POSES } from './face'
import { colored, flag, group, line, press, prop, section, style, sync, type SectionPart } from './inspector'
import { job, sheet } from './jobs'
import { addFile, isImage, layerEnd, layers, layerTrackId, openInput, type Layer } from './layers'
import { PROPS, type Key, type Look } from './look'
import { sequence } from './monitor'
import { thin } from './react'
import { LayerTarget, target } from './target'
import { held, Listener, PACE } from './vowels'
import { sourceAt, spanOf, timeOf } from './warp'

interface Part {
  file: File
  start: number
  from: number
  to: number
  speed?: number
  look?: Look | null
}
interface Voice {
  id: string
  name: string
  parts: Part[]
}
/** Every sound on the timeline that could be a voice, first alone and then whole tracks. */
async function voices(files: Map<string, File>): Promise<Voice[]> {
  const one: Voice[] = [],
    tracks = new Map<string, Part[]>()
  const add = (id: string, track: string, part: Part) => {
    one.push({ id, name: part.file.name, parts: [part] })
    tracks.set(track, [...(tracks.get(track) ?? []), part])
  }
  for (const t of layers.tracks) {
    const item = layers.library.get(t.assetId)
    if (!t.gen && !t.panel && item?.hasAudio) add(t.id, layerTrackId(layers, t), { file: item.file, start: t.start, from: t.from, to: t.to, speed: t.speed, look: t.look })
  }
  const heard = new Map<File, boolean>()
  for (const c of sequence().clips) {
    const file = files.get(c.url)
    if (c.kind !== 'video' || !file) continue
    if (!heard.has(file)) {
      const input = openInput(file)
      heard.set(file, !!(await input.getPrimaryAudioTrack().catch(() => null)))
      input.dispose()
    }
    if (heard.get(file)) add(c.id, 'V1', { file, start: c.at, from: c.from, to: c.to, speed: c.speed, look: c.look })
  }
  return [...[...tracks].filter(([, parts]) => parts.length > 1).map(([id, parts]) => ({ id, name: `Everything on ${id} (${parts.length} parts)`, parts })), ...one]
}
interface Style {
  /** Milliseconds each shape stays, or 0 for a mouth that moves smoothly. */
  hold: number
  strength: number
}
/** Mouth settings on the clock of the timeline, a little early because that looks right. */
const EARLY = 40
export async function speak(part: Part, how: Style, signal: AbortSignal, report: (d: number) => void) {
  const ears = new Listener()
  await eachBlock(part.file, part.from, part.to, signal, (L, R, ms) => {
    ears.push(L, R)
    report((ms - part.from) / (part.to - part.from))
  })
  const m = ears.mouth(),
    when = (t: number) => part.start + timeOf({ from: part.from, to: part.to, speed: part.speed, look: part.look }, part.from + t) - EARLY,
    much = (v: number) => Math.round(Math.max(0, Math.min(100, v * 100 * how.strength)))
  if (how.hold) {
    const list = held(m, how.hold * (part.speed ?? 1))
    return {
      open: list.map((h) => ({ t: when(h.t), v: much(h.open), e: 'hold' as const })),
      wide: list.map((h) => ({ t: when(h.t), v: Math.round(h.wide * 100), e: 'hold' as const })),
    }
  }
  const points = (v: Float32Array, scale: (x: number) => number): [number, number][] => Array.from(v, (x, i) => [i * PACE, scale(x)])
  const own = (keys: Key[]) => keys.map((k) => ({ ...k, t: when(k.t) }))
  return { open: own(thin(points(m.open, much), 5)), wide: own(thin(points(m.wide, (x) => x * 100), 14)) }
}
/** Put new keys into a stretch of time and keep the keys around it, so each line of a voice can be synced alone. */
export function lay(old: Key[] | undefined, fresh: Key[], from: number, to: number): Key[] {
  const out = [...(old ?? []).filter((k) => k.t < from || k.t > to), ...fresh.filter((k) => k.t >= from && k.t <= to)].sort((a, b) => a.t - b.t)
  // Equal neighbors and doubled times say nothing new.
  return out.filter((k, i) => !i || (k.t > out[i - 1].t && !(k.v === out[i - 1].v && k.v === out[i + 1]?.v)))
}
/** Listens first, then writes the keys to the layer that `find` returns. */
export async function sing(find: () => string, parts: Part[], how: Style) {
  const done = await job('Listening to the voice…', async (j) => {
    const made = []
    for (const [i, part] of parts.entries()) made.push(await speak(part, how, j.signal, (d) => j.report((i + d) / parts.length)))
    return made
  })
  if (!done) return false
  if (!done.some((m) => m.open.some((k) => k.v > 0))) throw Error('No voice was found in this sound.')
  const id = find(),
    layer = layers.tracks.find((t) => t.id === id)
  if (!layer) return false
  const t = new LayerTarget(layer),
    ease = how.hold ? ('hold' as const) : ('linear' as const)
  t.change((look) => {
    const k = (look.k ??= {})
    parts.forEach((part, i) => {
      const a = Math.max(layer.start, part.start - EARLY),
        b = Math.min(layerEnd(layer), part.start + spanOf(part))
      if (b <= a) return
      const own = (ms: number) => Math.max(0, Math.round(sourceAt(layer, ms - layer.start)))
      const put = (name: 'open' | 'wide') => {
        const keys = done[i][name].filter((q) => q.t >= a && q.t < b).map((q) => ({ ...q, t: own(q.t), v: Math.max(PROPS.mouthWide.min, q.v) }))
        // Closed before the first and after the last sound.
        const edge = name === 'open' ? 0 : (keys[keys.length - 1]?.v ?? 0)
        // A voice that starts at once must not hold the mouth open in the time before it.
        if (name === 'open' && keys[0]?.t === own(a) && a > layer.start) keys[0].t++
        if (keys[0]?.t !== own(a)) keys.unshift({ t: own(a), v: name === 'open' ? 0 : (keys[0]?.v ?? 0), e: ease })
        keys.push({ t: own(b), v: edge, e: 'hold' })
        return keys
      }
      k.mouthOpen = lay(k.mouthOpen, put('open'), own(a), own(b))
      k.mouthWide = lay(k.mouthWide, put('wide'), own(a), own(b))
    })
    if (k.mouthOpen.length > 20000 || k.mouthWide.length > 20000) throw Error('This voice is too long for one layer. Split the layer first.')
    delete look.v?.mouthOpen
    delete look.v?.mouthWide
  })
  return true
}

/** Avatars move smoothly, drawn pictures in steps, unless something else was chosen. */
const kept = { hold: 80, live: 0, strength: 100 }
const isFace = (t: Layer) => t.gen === 'mouth' || (!t.gen && !!layers.library.get(t.assetId)?.image) || isPuppet(t)
/** The selected picture or mouth. */
function chosen() {
  const t = target()
  return t instanceof LayerTarget && isFace(t.layer) ? t.layer : character()?.layer
}
/** The lips of a layer follow the first voice under it. Nothing happens without one. */
export async function singFor(id: string, files: Map<string, File>) {
  const face = layers.tracks.find((t) => t.id === id)
  if (!face) return false
  const under = (await voices(files)).filter((v) => v.parts.some((p) => p.start < layerEnd(face) && p.start + spanOf(p) > face.start)),
    // Recorded and read voices first, songs and noises later.
    best = under.find((v) => /voice|speech|narrat|speak/i.test(v.name)) ?? under[0]
  return best ? sing(() => id, best.parts, { hold: 0, strength: 1 }) : false
}
async function dialog(_: Context, files: Map<string, File>) {
  const list = await voices(files)
  if (!list.length) throw Error('Add a voice to the timeline first: record one, import a sound, or let the computer read a text.')
  const on = target()
  if (on.locked) throw Error('This item is locked. Unlock it to edit.')
  const face = chosen(),
    // A face speaks with the voice below it, unless a sound was selected.
    near = list.find((v) => v.id === on.id) ?? list.find((v) => v.parts.length === 1 && face && v.parts[0].start < layerEnd(face) && v.parts[0].start + spanOf(v.parts[0]) > face.start) ?? list[0]
  const pace = face && isPuppet(face) ? 'live' : 'hold'
  let voice = near.id,
    way = face && (face.gen === 'mouth' || isPuppet(face) || hasPoses(face.look)) ? 'same' : 'mouth',
    go = false
  await sheet('Lip sync', (body, close) => {
    const show = () => {
      body.replaceChildren(
        el('p', way === 'same' ? 'The mouth of the selected layer follows the voice. The result is keyframes, which you can still change.' : face ? 'A mouth is drawn on the selected picture and follows it. Drag it to its place and give it the skin color, so it covers the old mouth.' : 'A drawn mouth is added. To let a picture speak, select its layer first.'),
        select('Voice', voice, list.map((v): [string, string] => [v.id, v.name]), (v) => (voice = v)),
        ...(face && way !== 'same'
          ? [select('How it speaks', way, [['mouth', 'With a drawn mouth'], ['poses', 'By changing between pictures']], (v) => ((way = v), show()))]
          : []),
        ...(way === 'poses' ? [el('p', 'Choose the pictures with other mouths, all of the same size. Names such as "a.png", "o.png", "talk.png" or "blink.png" are put in the right place.')] : []),
        select('Movement', String(kept[pace]), [['80', 'Like anime: 12 shapes per second'], ['120', 'Fewer shapes: 8 per second'], ['40', 'Lively: 24 shapes per second'], ...(way === 'poses' || hasPoses(face?.look) ? [] : [['0', 'Smooth'] as [string, string]])], (v) => (kept[pace] = Number(v))),
        slide('How far it opens', kept.strength, 20, 200, 5, (v) => (kept.strength = v), '%'),
        el('small', 'Music under the voice confuses it. Use "Separate voice and instruments" first.'),
        button(way === 'poses' ? 'Choose the pictures' : 'Make it speak', () => ((go = true), close()), true),
      )
    }
    show()
  })
  if (!go) return
  const parts = list.find((v) => v.id === voice)!.parts
  if (way === 'poses' && !(await choosePoses(face!))) return
  const mouth = () => {
    if (way !== 'mouth') return face!.id
    const start = face?.start ?? Math.min(...parts.map((p) => p.start)),
      end = face ? layerEnd(face) : Math.max(...parts.map((p) => p.start + spanOf(p)))
    addLayer({ ...structuredClone(MOUTH), name: 'Mouth', ...(face ? { width: 10, look: { ...MOUTH.look, s: { parent: face.id } } } : {}) }, start, Math.max(200, Math.round(end - start)))
    return layers.tracks[layers.tracks.length - 1].id
  }
  if (await sing(mouth, parts, { hold: way === 'poses' ? kept.hold || 80 : kept[pace], strength: kept.strength / 100 })) toast('It speaks now')
}
extra.lips = dialog
export const MOUTH: Partial<Layer> & { look: Look } = { gen: 'mouth', width: 22, look: { v: { ratio: 70, strokeW: 3 } } }
export function mouthArt(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.fillStyle = '#e9c3a7'
  ctx.fillRect(0, 0, w, h)
  ctx.translate(w * 0.2, h * 0.12)
  drawMouth(ctx, w * 0.6, h * 0.8, { v: { mouthOpen: 75, strokeW: 14 } }, 0, h)
}

// --- Pictures for each mouth --------------------------------------------------------------------------
/** Which slot a file belongs to, by its name. An empty text is the layer's own picture. */
export function slotOf(name: string): string | undefined {
  const words = name.toLowerCase().replace(/\.[^.]+$/, '').split(/[^a-z]+/).filter(Boolean),
    has = (...list: string[]) => words.some((w) => list.includes(w)),
    shut = has('blink', 'eyesclosed', 'blinking') || (has('eye', 'eyes') && has('closed', 'close', 'shut')),
    talks = has('talk', 'talking', 'speak', 'speaking', 'open', 'mouthopen') && !(has('eyes') && has('open') && !has('mouth'))
  if (shut) return talks ? 'poseBA' : 'poseB'
  const vowels = ['a', 'i', 'u', 'e', 'o'].filter((v) => has(v))
  if (vowels.length) return 'pose' + vowels[vowels.length - 1].toUpperCase()
  if (talks) return 'poseA'
  if (has('closed', 'idle', 'base', 'normal', 'neutral', 'quiet', 'n')) return ''
}
const ask = (multiple: boolean) =>
  new Promise<File[]>((done) => {
    const input = el('input')
    Object.assign(input, { type: 'file', accept: 'image/*', multiple })
    input.onchange = () => done([...(input.files ?? [])])
    input.oncancel = () => done([])
    input.click()
  })
async function store(file: File) {
  if (!isImage(file)) throw Error(file.name + ' is not a picture.')
  const id = crypto.randomUUID()
  await addFile(layers, file, 'overlay', 0, id, true)
  return id
}
async function choosePoses(layer: Layer) {
  const files = await ask(true)
  if (!files.length) return false
  const free = POSES.map(([n]) => n).filter((n) => !layer.look?.s?.[n]),
    put: Record<string, string> = {}
  let own = ''
  for (const f of files.sort((a, b) => a.name.localeCompare(b.name))) {
    const slot = slotOf(f.name) ?? free.find((n) => !put[n] && !files.some((x) => slotOf(x.name) === n)),
      id = await store(f)
    if (slot === '') own = id
    else if (slot) put[slot] = id
  }
  if (own) layer.assetId = own
  new LayerTarget(layer).change((look) => Object.assign((look.s ??= {}), put))
  return true
}
/** Slots with small pictures. A click chooses one. */
function slots(t: LayerTarget) {
  const wrap = el('div', '', 'poses')
  for (const [name, label] of POSES) {
    const b = el('button', '', 'pose'),
      c = el('canvas')
    c.width = 96
    c.height = 72
    b.append(c, el('span', label))
    b.setAttribute('aria-label', 'Picture for ' + label)
    b.title = 'Choose the picture for this. Right-click to take it away.'
    b.onclick = async () => {
      const [file] = await ask(false)
      if (file) t.setText(name, await store(file).catch((e) => (emit('error', String(e?.message ?? e)), '')))
    }
    b.oncontextmenu = (e) => {
      e.preventDefault()
      t.setText(name, '')
    }
    sync(() => {
      const image = layers.library.get(target().text(name))?.image,
        ctx = c.getContext('2d')!
      ctx.clearRect(0, 0, 96, 72)
      b.classList.toggle('empty', !image)
      if (!image) return
      const k = Math.min(96 / image.width, 72 / image.height)
      ctx.drawImage(image, (96 - image.width * k) / 2, (72 - image.height * k) / 2, image.width * k, image.height * k)
    })
    wrap.append(b)
  }
  return wrap
}
/** The "Talking" part of the settings, for pictures and drawn mouths. */
export function facePanel(t: LayerTarget) {
  if (!isFace(t.layer) || isPuppet(t.layer)) return
  const drawn = t.layer.gen === 'mouth',
    alive: SectionPart[] = [line(flag('Blink by itself', 'lively')), prop('blink'), prop('hop', 'Hop while talking'), prop('breath', 'Breathing')]
  section(
    drawn ? 'Mouth' : 'Talking', [...group('face'), ...(drawn ? ['mouth', 'fill', 'fill2', 'strokeColor', 'strokeW'] : ['lively', ...POSES.map(([n]) => n)])],
    press('Lip sync…', () => emit('cmd', 'lips'), 'The mouth follows a voice on the timeline'),
    (drawn || hasPoses(t.look)) && prop('mouthOpen'), (drawn || hasPoses(t.look)) && prop('mouthWide', 'Round or spread'),
    drawn && prop('smile'), drawn && style('Style', 'mouth', MOUTHS),
    drawn && colored('Line', 'strokeColor', '#3a1d1d'), drawn && prop('strokeW', 'Line width', [0, 20]),
    drawn && colored('Skin under it', 'fill2', '', 'None'), drawn && colored('Lips', 'fill', '', 'Usual'), drawn && prop('ratio', 'Height ratio', [10, 200]),
    !drawn && slots(t),
    !drawn && press('Choose several pictures…', () => void choosePoses(t.layer).catch((e) => emit('error', String(e?.message ?? e))), 'Files named a, i, u, e, o, talk or blink go to the right place'),
    ...(drawn ? [] : alive),
  )
}
