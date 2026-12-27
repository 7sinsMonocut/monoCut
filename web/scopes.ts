// Live color scopes over the preview: brightness by position, red/green/blue side by side, and hue.
import { extra } from './actions'
import { el } from './controls'
import { draw, onFrame } from './monitor'

let box: HTMLElement | undefined
const small = el('canvas')
small.width = 160
small.height = 90
const views: Record<string, CanvasRenderingContext2D> = {}
let last = 0
function plot(name: string, w: number, h: number, points: (put: (x: number, y: number, add: number) => void) => void, marks: (ctx: CanvasRenderingContext2D) => void) {
  const ctx = views[name],
    sum = new Float32Array(w * h)
  points((x, y, add) => {
    const at = (Math.max(0, Math.min(h - 1, y | 0)) * w + Math.max(0, Math.min(w - 1, x | 0)))
    sum[at] += add
  })
  const image = ctx.createImageData(w, h)
  for (let i = 0; i < sum.length; i++) {
    const v = 255 * (1 - Math.exp(-sum[i]))
    image.data[i * 4] = image.data[i * 4 + 1] = image.data[i * 4 + 2] = v
    image.data[i * 4 + 3] = 255
  }
  ctx.putImageData(image, 0, 0)
  ctx.strokeStyle = '#ffffff28'
  ctx.lineWidth = 1
  marks(ctx)
}
function update(from: CanvasRenderingContext2D) {
  if (!box || !box.isConnected || performance.now() - last < 90) return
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
  plot('Brightness', 160, 100, (put) => {
    for (let i = 0; i < d.length; i += 4) put((i / 4) % 160, 99 - (d[i] * 0.2126 + d[i + 1] * 0.7152 + d[i + 2] * 0.0722) * 0.388, 0.35)
  }, grid)
  plot('Red, green, blue', 162, 100, (put) => {
    for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) put(((i / 4) % 160) / 3 + c * 54, 99 - d[i + c] * 0.388, 0.2)
  }, (ctx) => {
    grid(ctx)
    for (const x of [53.5, 107.5]) (ctx.beginPath(), ctx.moveTo(x, 0), ctx.lineTo(x, 100), ctx.stroke())
  })
  plot('Hue', 100, 100, (put) => {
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
}
onFrame(update)
extra.scopes = () => {
  if (box?.isConnected) return box.remove()
  box = el('div', '', 'scopes')
  for (const [name, w] of [['Brightness', 160], ['Red, green, blue', 162], ['Hue', 100]] as const) {
    const f = el('figure'),
      c = el('canvas')
    c.width = w
    c.height = 100
    views[name] = c.getContext('2d')!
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
