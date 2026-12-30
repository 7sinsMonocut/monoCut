// The gallery beside a grade: ready-made grades, and stills that keep a picture with its grade.
import { extra } from './actions'
import { emit, toast } from './bus'
import { el } from './controls'
import { Effects } from './fx'
import { applyGrade, gradeOf, matchTo } from './grade'
import { validateLook, pixels, type Look } from './look'
import { capture, onFrame } from './monitor'
import { order } from './nodes'
import { keepTables } from './tables'
import { target } from './target'

interface Still { id: string; name: string; picture: string; grade: Look }
const KEY = 'monocut.stills',
  MOST = 60
let list: Still[] = []
try {
  const got = JSON.parse(localStorage.getItem(KEY) ?? '[]') as Still[]
  list = got.filter((s) => {
    try {
      validateLook(s.grade)
      return typeof s.picture === 'string' && s.picture.startsWith('data:image/')
    } catch {
      return false
    }
  })
} catch {
  // An unreadable gallery starts empty.
}
const node = (v: Record<string, number>, c?: Look['c'], more: Look = {}): Look => ({
  v: { ...Object.fromEntries(Object.entries(v).map(([name, x]) => ['n1.' + name, x])), ...more.v },
  s: { nodes: '1', ...more.s },
  ...(c ? { c: Object.fromEntries(Object.entries(c).map(([name, x]) => ['n1.' + name, x])) } : {}),
})
/** Starting points for anime edits and film looks. They are ordinary nodes and can be changed. */
export const GRADES: [string, Look][] = [
  ['Teal and orange', node({ 'low.r': -14, 'low.g': 2, 'low.b': 14, 'high.r': 13, 'high.g': 3, 'high.b': -13, contrast: 112, boost: 18 })],
  ['Anime pop', node({ contrast: 116, boost: 45, saturation: 108, highlights: 12, detail: 18 }, { m: [[0, 0], [0.25, 0.21], [0.75, 0.81], [1, 1]] })],
  ['Soft pastel', node({ contrast: 82, 'lift.m': 16, 'gamma.m': 14, saturation: 84, 'high.r': 5, 'high.b': 6 })],
  ['Night blue', node({ exposure: -0.55, temperature: -34, 'low.b': 14, saturation: 82, contrast: 112 })],
  ['Golden hour', node({ temperature: 30, 'high.r': 10, 'high.g': 4, 'low.b': 6, boost: 14, 'gamma.m': 5 })],
  ['Faded film', node({ saturation: 80, 'gamma.r': 3, 'low.g': 4 }, { m: [[0, 0.09], [0.28, 0.27], [0.72, 0.75], [1, 0.93]] })],
  ['Bleach bypass', node({ saturation: 42, contrast: 138, highlights: -14, detail: 24 })],
  ['Neon', node({ 'low.r': 9, 'low.b': 24, 'high.r': 9, 'high.g': -8, 'high.b': 14, boost: 55, contrast: 122 })],
  ['Black and white', node({ saturation: 0, contrast: 118, detail: 16 })],
  ['Dream glow', node({ blur: 24, exposure: 0.35, mix: 42, 'gamma.m': 8, saturation: 112 })],
]
function store() {
  try {
    localStorage.setItem(KEY, JSON.stringify(list))
    void keepTables(list.map((s) => s.grade))
  } catch {
    list.pop()
    emit('error', 'The gallery is full. Delete a still first.')
  }
}
function grabStill() {
  const picture = capture(420).canvas.toDataURL('image/jpeg', 0.86)
  list.unshift({ id: crypto.randomUUID(), name: 'Still ' + (list.length + 1), picture, grade: gradeOf(target().look) })
  list.length = Math.min(MOST, list.length)
  store()
  paint()
  toast('Still saved with its grade')
}
async function dataOf(still: Still) {
  const image = new Image()
  image.src = still.picture
  await image.decode()
  const canvas = el('canvas')
  canvas.width = 240
  canvas.height = Math.max(2, Math.round((240 * image.height) / image.width))
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
  return ctx.getImageData(0, 0, canvas.width, canvas.height).data
}

// A still over half of the preview, with a border that can be dragged.
let wipe: { id: string; at: number } | undefined
let sheet: HTMLElement | undefined
function drawWipe() {
  const stage = document.querySelector<HTMLElement>('#stage'),
    canvas = document.querySelector<HTMLCanvasElement>('#monitor'),
    still = wipe && list.find((s) => s.id === wipe!.id)
  if (!stage || !canvas || !still || !root?.isConnected) return sheet?.remove()
  if (!sheet || sheet.parentElement !== stage) {
    sheet = el('div', '', 'wipe')
    sheet.append(el('img'), el('i'))
    stage.append(sheet)
    const own = sheet
    own.lastElementChild!.addEventListener('pointerdown', (e) => {
      const p = e as PointerEvent
      p.preventDefault()
      p.stopPropagation()
      ;(p.target as Element).setPointerCapture(p.pointerId)
      const move = (m: Event) => {
        const r = own.getBoundingClientRect()
        wipe!.at = Math.max(0.01, Math.min(0.99, ((m as PointerEvent).clientX - r.left) / r.width))
        drawWipe()
      }
      p.target!.addEventListener('pointermove', move)
      p.target!.addEventListener('lostpointercapture', () => p.target!.removeEventListener('pointermove', move), { once: true })
    })
  }
  const image = sheet.firstElementChild as HTMLImageElement
  if (image.getAttribute('src') !== still.picture) image.src = still.picture
  const k = Math.min(stage.clientWidth / canvas.width, stage.clientHeight / canvas.height),
    w = canvas.width * k,
    h = canvas.height * k
  Object.assign(sheet.style, { width: w + 'px', height: h + 'px', left: (stage.clientWidth - w) / 2 + 'px', top: (stage.clientHeight - h) / 2 + 'px' })
  sheet.style.setProperty('--wipe', wipe!.at * 100 + '%')
}
/** Pictures to wait for: a page that has just opened often has no decoded picture yet. */
let hopes = 0
onFrame(() => {
  if (wipe) drawWipe()
  if (hopes && root) paint()
})

let root: HTMLElement | null = null
const small = (label: string, title: string, click: () => unknown) => {
  const b = el('button', label, 'subtle')
  b.title = title
  b.onclick = click
  return b
}
let fx: Effects | undefined
function readyMade() {
  const wrap = el('div', '', 'grade-looks'),
    from = el('canvas')
  from.width = 160
  from.height = 90
  // The frame without its own grade shows best what a grade does.
  const t = target(),
    source = capture(160, { look: () => t.look, node: order(t.look)[0] ?? 0, show: 'input' }).canvas
  from.height = source.height
  const ctx = from.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(source, 0, 0)
  // Nothing but black: draw the examples again with the next picture, but not for ever.
  hopes = ctx.getImageData(0, 0, from.width, from.height).data.some((v, i) => i % 4 < 3 && v > 24) ? 0 : Math.max(0, hopes - 1)
  fx ??= new Effects()
  for (const [name, look] of GRADES) {
    const b = el('button', '', 'card'),
      c = el('canvas')
    c.width = 160
    c.height = from.height
    const px = pixels(look, 0),
      out = px && fx.apply(from, c.width, c.height, px)
    c.getContext('2d')!.drawImage(out ?? from, 0, 0)
    b.append(c, el('span', name))
    b.title = 'Use this grade'
    b.onclick = () => applyGrade(look)
    wrap.append(b)
  }
  return wrap
}
function paint() {
  if (!root) return
  const saved = el('div', '', 'grade-stills')
  for (const s of list) {
    const box = el('figure'),
      image = el('img'),
      row = el('div')
    image.src = s.picture
    image.alt = s.name
    image.title = 'Double-click to use this grade'
    image.ondblclick = () => applyGrade(s.grade)
    row.append(
      small('Apply', 'Use the grade of this still', () => applyGrade(s.grade)),
      small('Match', 'Make this picture look like the still', async () => matchTo(await dataOf(s))),
      small(wipe?.id === s.id ? 'Hide' : 'Compare', 'Show the still beside the preview', () => {
        wipe = wipe?.id === s.id ? undefined : { id: s.id, at: 0.5 }
        drawWipe()
        paint()
      }),
      small('×', 'Delete this still', () => {
        list = list.filter((x) => x !== s)
        if (wipe?.id === s.id) wipe = undefined
        store()
        drawWipe()
        paint()
      }),
    )
    box.append(image, el('figcaption', s.name), row)
    saved.append(box)
  }
  root.replaceChildren(
    small('Grab a still', 'Keep this picture and its grade', grabStill), ...(list.length ? [saved] : [el('small', 'A still keeps a picture with its grade. Use it on other clips, compare with it, or match colors to it.')]),
    el('h3', 'Ready-made grades'), readyMade(), small('Show them on this frame', 'Draw the examples with the picture under the playhead', paint),
  )
}
export function stills(now: HTMLElement | null) {
  if (now === root) return
  root = now
  hopes = now ? 12 : 0
  if (now) paint()
  else drawWipe()
}
extra['grade-still'] = () => (root?.isConnected ? grabStill() : emit('cmd', 'space-color'))
