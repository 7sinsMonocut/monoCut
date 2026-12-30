// Pictures from words, or from another picture, with a model on this computer.
import { addSource, extra, type Context } from './actions'
import { emit, toast } from './bus'
import { askFiles, button, check, el, num, select } from './controls'
import { separate } from './cutout'
import { openExtensions, ready, type Extension } from './extensions'
import { job, sheet } from './jobs'
import { addFile, freeLane, layers, layerSpan } from './layers'
import { connected, local } from './local'
import { monitorCanvas, monitorTime, sequence } from './monitor'
import { ClipTarget, LayerTarget, target } from './target'
import { unzip } from './unzip'

const SHAPES: Record<string, [string, number, number]> = {
  wide: ['16:9 landscape', 1344, 768], tall: ['9:16 vertical', 768, 1344], square: ['1:1 square', 1024, 1024], photo: ['3:2 photo', 1248, 832], poster: ['2:3 poster', 832, 1248],
}
/** Words that steer a picture. They are added to what you write, and you see them there. */
const STYLES: [string, string][] = [
  ['Anime', 'anime illustration, clean line art, detailed eyes, vivid colors'],
  ['Night city', 'at night, neon lights, wet streets, glowing signs, cinematic'],
  ['Soft lofi', 'cozy lofi illustration, muted colors, warm lamp light, calm mood'],
  ['Watercolor', 'delicate watercolor painting, paper texture'],
  ['Manga', 'black and white manga panel, screentone, dramatic ink lines'],
  ['Film photo', 'photograph, 35 mm film, natural light, shallow depth of field'],
  ['Empty scene', 'scenery only, no people'],
]
interface Made { file: File; url: string; words: string }
const state = { words: '', model: '', shape: 'wide', count: 1, seed: -1, from: undefined as File | undefined, made: [] as Made[], /** Only the thing itself, without what is around it. */ alone: false }
/** Where a picture goes instead, when another window asked for one. */
type Take = (file: File) => void

export async function openImages(files: Map<string, File>, take?: Take, words?: string) {
  if (words) (state.words = words), (state.from = undefined)
  if (!connected) throw Error('Making pictures needs the AI tools. Choose Set up AI tools under Extensions.')
  const list = await ready('images')
  if (!list.length) {
    toast('Install a model for pictures first')
    return openExtensions('images')
  }
  if (!list.some((e) => e.id === state.model)) state.model = list[0].id
  const [w, h] = [sequence().width, sequence().height]
  if (!state.made.length && w && h) state.shape = w / h > 1.4 ? 'wide' : w / h < 0.7 ? 'tall' : 'square'
  remover = (await ready('cutout'))[0]?.id ?? ''
  await sheet('Make a picture', (body, close) => form(body, close, list, files, take), true)
}
function form(body: HTMLElement, close: () => void, list: Extension[], files: Map<string, File>, take?: Take) {
  const show = () => form(body, close, list, files, take)
  const fail = (e: unknown) => {
    body.querySelector('.problem')?.remove()
    const p = el('p', String((e as Error)?.message ?? e), 'problem')
    p.setAttribute('role', 'alert')
    body.prepend(p)
  }
  body.replaceChildren()
  const model = list.find((e) => e.id === state.model)!
  const words = el('textarea')
  words.rows = 4
  words.maxLength = 3500
  words.value = state.words
  words.placeholder = state.from ? 'What should change? For example: make it night, with rain' : 'Describe the picture. For example: a girl with silver hair on a rooftop, looking at the city'
  words.setAttribute('aria-label', 'Describe the picture')
  words.oninput = () => (state.words = words.value)
  const styles = el('div', '', 'line chips')
  for (const [name, add] of STYLES)
    styles.append(button(name, () => {
      const now = words.value.trim()
      state.words = words.value = now.includes(add) ? now.replace(add, '').replace(/,\s*(,|$)/g, '$1').trim() : now ? `${now.replace(/[,.]$/, '')}, ${add}` : add
    }))
  body.append(words, styles)
  if (list.some((e) => e.change)) {
    const from = el('div', '', 'line')
    const use = (f?: File) => {
      state.from = f
      // Only some models can do this.
      if (f && !model.change) state.model = list.find((e) => e.change)!.id
      show()
    }
    if (state.from) {
      const pic = el('img', '', 'from')
      pic.src = URL.createObjectURL(state.from)
      pic.onload = () => URL.revokeObjectURL(pic.src)
      pic.alt = 'The picture that is changed'
      from.append(pic, el('span', 'This picture is changed.'), button('Make a new one instead', () => use()))
    } else {
      const chosen = chosenPicture(files)
      if (chosen) from.append(button('Change the selected picture', () => use(chosen)))
      from.append(button(chosen ? 'Change another picture…' : 'Change a picture…', () => void askFiles('Change a picture', 'image/*').then(([f]) => f && use(f), fail)))
      if (sequence().total) from.append(button('Change this frame', () => void frame().then(use, fail)))
      for (const m of state.made.slice(0, 1)) from.append(button('Change the last picture', () => use(m.file)))
    }
    if (from.childElementCount) body.append(from)
  }
  const options = el('div', '', 'fields')
  options.append(
    select('Model', state.model, list.map((e) => [e.id, e.name]), (v) => {
      state.model = v
      if (!list.find((e) => e.id === v)!.change) state.from = undefined
      show()
    }),
    select('Shape', state.shape, Object.entries(SHAPES).map(([id, [name]]) => [id, name]), (v) => (state.shape = v)),
    num('Pictures', state.count, 1, 4, (v) => (state.count = v)),
    check('Same again: keep the random start', state.seed >= 0, (v) => (state.seed = v ? lastSeed : -1)),
  )
  if (!state.from) {
    if (remover) options.append(check('Only the object, see-through around it', state.alone, (v) => (state.alone = v)))
    else options.append(button('Objects without a background: get a remover', () => (close(), openExtensions('cutout'))))
  }
  body.append(options, el('small', model.about ?? ''), ...model.busy.map((b) => el('p', b, 'warning')))
  const go = button(state.from ? 'Change the picture' : 'Make the picture', async () => {
    try {
      if (!state.words.trim()) throw Error('Describe the picture first.')
      await paint(model)
      show()
    } catch (e) {
      fail(e)
    }
  }, true)
  go.classList.add('go')
  body.append(go)
  if (!state.made.length) return
  const grid = el('div', '', 'made')
  for (const m of state.made) {
    const item = el('figure'),
      pic = el('img'),
      line = el('div', '', 'line')
    pic.src = m.url
    pic.alt = pic.title = m.words
    const put = (label: string, fn: () => unknown, main = false) => line.append(button(label, async () => {
      try {
        await fn()
      } catch (e) {
        fail(e)
      }
    }, main))
    if (take) put('Use this one', () => (close(), take(m.file)), true)
    else {
      put('Add to the timeline', async () => (await addSource(m.file, { insert: true }), toast('Added to the main track')), true)
      put('Add as a layer', async () => {
        const at = Math.round(monitorTime()),
          made = await addFile(layers, m.file, 'overlay', at)
        if (!made) return
        made.lane = 0
        layers.tracks.splice(layers.tracks.indexOf(made), 1)
        made.lane = freeLane(layers, false, at, at + layerSpan(made))
        layers.tracks.push(made)
        emit('edit')
        emit('select', { kind: 'layer', id: made.id })
        toast('Added as a layer at the playhead')
      })
      put('Save', () => {
        const a = el('a')
        a.href = m.url
        a.download = m.file.name
        a.click()
      })
    }
    item.append(pic, line)
    grid.append(item)
  }
  body.append(grid)
}
/** Different pictures without the window, for tools that need many. The model loads once for all of them. */
export async function drawMany(words: string[], shape: 'wide' | 'tall' | 'square', signal: AbortSignal, report: (share: number, text?: string) => void, wanted = '') {
  const have = await ready('images'), model = have.find((e) => e.id === wanted) ?? have[0]
  if (!model) throw Error('Install a model for pictures first: Extensions, Pictures.')
  const [, width, height] = SHAPES[shape], seed = Math.floor(Math.random() * 1e9)
  const got = await unzip(await local('image', { prompts: words, width, height, seed, model: model.id }, signal, '', report))
  if (got.size !== words.length) throw Error('The model did not return every picture.')
  return [...got].sort(([a], [b]) => a.localeCompare(b)).map(([, blob], i) => new File([blob], titled(words[i]) + '.png', { type: 'image/png' }))
}
const titled = (words: string) => words.replace(/[^\p{L}\p{N} ]/gu, '').split(/\s+/).slice(0, 6).join(' ') || 'Picture'
let lastSeed = 1,
  remover = ''
async function paint(model: Extension) {
  const words = state.words.trim()
  let [, width, height] = SHAPES[state.shape]
  if (state.from) {
    // A changed picture keeps its shape.
    const image = await createImageBitmap(state.from),
      k = Math.sqrt((1344 * 768) / (image.width * image.height))
    width = Math.max(256, Math.min(2048, Math.round((image.width * k) / 16) * 16))
    height = Math.max(256, Math.min(2048, Math.round((image.height * k) / 16) * 16))
    image.close()
  }
  const alone = state.alone && !state.from && !!remover,
    asked = alone ? `${words.replace(/[.\s]*$/, '')}. One single object, whole and centered, on a plain light gray background, nothing else in the picture.` : words
  const seed = state.seed >= 0 ? state.seed : Math.floor(Math.random() * 1e9)
  const got = await job(state.from ? 'Changing the picture…' : 'Making the picture…', async (j) => {
    j.report(NaN, 'This runs on your computer.')
    const got = await unzip(await local('image', { prompt: asked, width, height, count: state.count, seed, model: model.id, change: !!state.from }, j.signal, state.from ?? '', (d, t) => j.report(d, t)))
    if (alone)
      for (const [name, blob] of got) {
        j.report(NaN, 'Cutting it out')
        got.set(name, await trimmed((await separate(new File([blob], name, { type: 'image/png' }), remover, j)).subject))
      }
    return got
  })
  if (!got) return
  lastSeed = seed
  const base = titled(words)
  for (const [name, blob] of [...got].sort(([a], [b]) => b.localeCompare(a))) {
    const file = new File([blob], `${base}${got.size > 1 ? ' ' + (Number(name.replace(/\D/g, '')) + 1) : ''}.png`, { type: 'image/png' })
    state.made.unshift({ file, url: URL.createObjectURL(file), words })
  }
  for (const old of state.made.splice(12)) URL.revokeObjectURL(old.url)
}
/** Without the empty space around the object, so its handles sit where it is. */
async function trimmed(file: Blob): Promise<Blob> {
  const image = await createImageBitmap(file),
    c = el('canvas'),
    ctx = c.getContext('2d', { willReadFrequently: true })!,
    [w, h] = [(c.width = image.width), (c.height = image.height)]
  ctx.drawImage(image, 0, 0)
  const px = ctx.getImageData(0, 0, w, h).data
  let [l, t, r, b] = [w, h, -1, -1]
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (px[(y * w + x) * 4 + 3] > 12) (l = Math.min(l, x)), (r = Math.max(r, x)), (t = Math.min(t, y)), (b = y)
  if (r < l) return file
  ;[l, t, r, b] = [Math.max(0, l - 4), Math.max(0, t - 4), Math.min(w, r + 5), Math.min(h, b + 5)]
  c.width = r - l
  c.height = b - t
  ctx.drawImage(image, -l, -t)
  image.close()
  return new Promise((ok, bad) => c.toBlob((x) => (x ? ok(x) : bad(Error('The picture could not be saved.'))), 'image/png'))
}
export function chosenPicture(files: Map<string, File>) {
  const t = target(),
    item = t instanceof LayerTarget ? layers.library.get(t.layer.assetId) : undefined
  const file = t instanceof ClipTarget && t.clip.kind === 'image' ? files.get(t.clip.url) : item?.image ? item.file : undefined
  return file
}
async function frame() {
  const canvas = monitorCanvas()
  const blob = canvas && (await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png')))
  if (!blob) throw Error('This frame could not be read.')
  return new File([blob], 'Frame.png', { type: 'image/png' })
}
extra.images = (_: Context, files) => openImages(files)
