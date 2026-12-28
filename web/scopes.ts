// Live color scopes over the preview: brightness by position, red/green/blue side by side, and hue.
import { extra } from './actions'
import { el } from './controls'
import { draw, onFrame } from './monitor'

let box: HTMLElement | undefined
const VIEWS = [['Brightness', 160], ['Red, green, blue', 162], ['Hue', 100], ['Histogram', 160]] as const
const small = el('canvas')
small.width = 160
small.height = 90
const views = new Map<CanvasRenderingContext2D, string>()
let last = 0
function plot(ctx: CanvasRenderingContext2D, w: number, h: number, points: (put: (x: number, y: number, add: number) => void) => void, marks: (ctx: CanvasRenderingContext2D) => void, tint?: (x: number) => number[]) {
  const sum = new Float32Array(w * h)
  points((x, y, add) => {
    const at = (Math.max(0, Math.min(h - 1, y | 0)) * w + Math.max(0, Math.min(w - 1, x | 0)))
    sum[at] += add
  })
  const image = ctx.createImageData(w, h)
  for (let i = 0; i < sum.length; i++) {
    const v = 255 * (1 - Math.exp(-sum[i]))
    const t = tint?.(i % w)
    for (let c = 0; c < 3; c++) image.data[i * 4 + c] = t ? v * t[c] : v
    image.data[i * 4 + 3] = 255
  }
  ctx.putImageData(image, 0, 0)
  ctx.strokeStyle = '#ffffff28'
  ctx.lineWidth = 1
  marks(ctx)
}
function update(from: CanvasRenderingContext2D) {
  for (const ctx of views.keys()) if (!ctx.canvas.isConnected) views.delete(ctx)
  if (!views.size || performance.now() - last < 90) return
  last = performance.now()
  const s = small.getContext('2d', { willReadFrequently: true })!
  s.drawImage(from.canvas, 0, 0, 160, 90)
  const d = s.getImageData(0, 0, 160, 90).data
  const grid = (ctx: CanvasRenderingContext2D) => {
    for (const p of [0, 0.25, 0.5, 0.75, 1]) {
      ctx.beginPath()
      ctx.moveTo(0, Math.round(p * 99) + 0.5)
      ctx.lineTo(ctx.canvas.width, Math.round(p * 99) + 0.5)
      ctx.stroke()
    }
  }
  for (const [view, name] of views) {
  if (name === 'Brightness') plot(view, 160, 100, (put) => {
    for (let i = 0; i < d.length; i += 4) put((i / 4) % 160, 99 - (d[i] * 0.2126 + d[i + 1] * 0.7152 + d[i + 2] * 0.0722) * 0.388, 0.35)
  }, grid)
  if (name === 'Red, green, blue') plot(view, 162, 100, (put) => {
    for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) put(((i / 4) % 160) / 3 + c * 54, 99 - d[i + c] * 0.388, 0.2)
  }, (ctx) => {
    grid(ctx)
    for (const x of [53.5, 107.5]) (ctx.beginPath(), ctx.moveTo(x, 0), ctx.lineTo(x, 100), ctx.stroke())
  }, (x) => [[1, 0.36, 0.32], [0.35, 0.95, 0.45], [0.4, 0.58, 1]][Math.min(2, Math.floor(x / 54))])
  if (name === 'Hue') plot(view, 100, 100, (put) => {
    for (let i = 0; i < d.length; i += 4) {
      const [r, g, b] = [d[i], d[i + 1], d[i + 2]],
        y = r * 0.2126 + g * 0.7152 + b * 0.0722
      put(50 + ((b - y) / 1.8556) * 0.38, 50 - ((r - y) / 1.5748) * 0.38, 0.3)
    }
  }, (ctx) => {
    ctx.beginPath()
    ctx.arc(50, 50, 48, 0, 7)
    ctx.moveTo(50, 2)
    ctx.lineTo(50, 98)
    ctx.moveTo(2, 50)
    ctx.lineTo(98, 50)
    // The usual line for skin.
    ctx.moveTo(50, 50)
    ctx.lineTo(50 - 48 * 0.55, 50 - 48 * 0.835)
    ctx.stroke()
  })
  if (name === 'Histogram') histogram(view, d)
  }
}
/** How many dots have each brightness, for red, green and blue. */
function histogram(ctx: CanvasRenderingContext2D, d: Uint8ClampedArray) {
  const sums = [0, 1, 2].map(() => new Float32Array(80))
  for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) sums[c][Math.min(79, (d[i + c] * 80) >> 8)]++
  ctx.clearRect(0, 0, 160, 100)
  ctx.globalCompositeOperation = 'lighter'
  sums.forEach((sum, c) => {
    ctx.fillStyle = ['#d0453c', '#3aa655', '#3f74e0'][c]
    ctx.beginPath()
    ctx.moveTo(0, 100)
    sum.forEach((n, x) => ctx.lineTo(x * 2 + 1, 100 - Math.min(98, Math.sqrt(n / (d.length / 4)) * 190)))
    ctx.lineTo(160, 100)
    ctx.fill()
  })
  ctx.globalCompositeOperation = 'source-over'
}
/** One scope for a panel, with a choice of what it shows. */
export function scope(start = 'Red, green, blue') {
  const wrap = el('div', '', 'scope'),
    pick = el('select')
  pick.setAttribute('aria-label', 'Scope')
  for (const [name] of VIEWS) pick.add(new Option(name, name, false, name === start))
  const show = () => {
    const c = el('canvas')
    c.width = VIEWS.find(([name]) => name === pick.value)![1]
    c.height = 100
    wrap.replaceChildren(pick, c)
    views.set(c.getContext('2d')!, pick.value)
    last = 0
    draw()
  }
  pick.onchange = show
  show()
  return wrap
}
onFrame(update)
extra.scopes = () => {
  if (box?.isConnected) return box.remove()
  box = el('div', '', 'scopes')
  for (const [name, w] of VIEWS) {
    const f = el('figure'),
      c = el('canvas')
    c.width = w
    c.height = 100
    views.set(c.getContext('2d')!, name)
    f.append(c, el('figcaption', name))
    box.append(f)
  }
  const x = el('button', '×', 'icon')
  x.setAttribute('aria-label', 'Close scopes')
  x.onclick = () => box!.remove()
  box.append(x)
  document.body.append(box)
  last = 0
  draw()
}
