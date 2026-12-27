// Thumbnail maker: one or two pictures, a short text, 1280 × 720.
import { extra, save } from './actions'
import { toast } from './bus'
import { button, el, picker, select } from './controls'
import { sheet } from './jobs'
import { grab } from './monitor'

export type Picture = HTMLCanvasElement
interface Start {
  text: string
  pictures: Picture[]
  name: string
  /** Offer another picture from the same work. */
  more?: () => Promise<Picture | undefined>
}
export async function toCanvas(blob: Blob): Promise<Picture> {
  const image = await createImageBitmap(blob),
    canvas = el('canvas')
  canvas.width = image.width
  canvas.height = image.height
  canvas.getContext('2d')!.drawImage(image, 0, 0)
  image.close()
  return canvas
}
export interface Design {
  text: string
  size: number
  place: 'left' | 'center' | 'right' | 'bottom'
  style: 'outline' | 'box' | 'plain'
  tone: 'natural' | 'dark' | 'gray'
  tilt: boolean
  /** Picture size in percent of a full frame, and which part of it shows, 0 to 100. */
  zoom: number
  x: number
  y: number
}
export function drawThumbnail(ctx: CanvasRenderingContext2D, pictures: Picture[], d: Design) {
  const { width: W, height: H } = ctx.canvas
  ctx.save()
  ctx.fillStyle = '#111'
  ctx.fillRect(0, 0, W, H)
  const list = pictures.slice(0, 2)
  list.forEach((p, i) => {
    const w = W / list.length,
      slant = list.length > 1 ? H * 0.12 : 0
    ctx.save()
    ctx.beginPath()
    if (!i) ctx.moveTo(0, 0), ctx.lineTo(w + slant / 2, 0), ctx.lineTo(w - slant / 2, H), ctx.lineTo(0, H)
    else ctx.moveTo(w + slant / 2, 0), ctx.lineTo(W, 0), ctx.lineTo(W, H), ctx.lineTo(w - slant / 2, H)
    ctx.closePath()
    ctx.clip()
    const area = list.length > 1 ? w + slant : W,
      x = i ? W - area : 0
    const k = Math.max(area / p.width, H / p.height) * (d.zoom / 100),
      pw = p.width * k, ph = p.height * k
    ctx.drawImage(p, x + ((area - pw) * d.x) / 100, ((H - ph) * d.y) / 100, pw, ph)
    ctx.restore()
    if (i) {
      ctx.strokeStyle = '#fff'
      ctx.lineWidth = 10
      ctx.beginPath()
      ctx.moveTo(w + slant / 2, -10)
      ctx.lineTo(w - slant / 2, H + 10)
      ctx.stroke()
    }
  })
  if (d.tone === 'gray') {
    ctx.globalCompositeOperation = 'saturation'
    ctx.fillStyle = '#808080'
    ctx.fillRect(0, 0, W, H)
    ctx.globalCompositeOperation = 'source-over'
  }
  const text = d.text.trim().toUpperCase()
  if (d.tone !== 'natural' || text) {
    const across = d.place === 'left' || d.place === 'right'
    const g = across ? ctx.createLinearGradient(d.place === 'left' ? 0 : W, 0, d.place === 'left' ? W : 0, 0) : ctx.createLinearGradient(0, H, 0, 0)
    g.addColorStop(0, d.tone === 'dark' ? '#000000d8' : '#00000090')
    g.addColorStop(0.75, d.tone === 'dark' ? '#00000030' : '#00000000')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, W, H)
  }
  if (text) {
    const room = (d.place === 'left' || d.place === 'right' ? 0.52 : 0.92) * W
    const font = (px: number) => `900 ${px}px "Arial Black", Impact, "Noto Sans", sans-serif`
    let px = (d.size / 100) * H * 0.42,
      lines: string[] = []
    // Shrink until the words fit their area.
    for (; px > 24; px *= 0.94) {
      ctx.font = font(px)
      lines = []
      for (const w of text.split(/\s+/)) {
        const last = lines[lines.length - 1]
        if (last && ctx.measureText(last + ' ' + w).width <= room) lines[lines.length - 1] = last + ' ' + w
        else lines.push(w)
      }
      if (lines.length * px * 1.05 < H * 0.86 && lines.every((l) => ctx.measureText(l).width <= room)) break
    }
    const x = d.place === 'left' ? W * 0.04 : d.place === 'right' ? W * 0.96 : W / 2,
      block = lines.length * px * 1.05,
      top = d.place === 'bottom' ? H * 0.95 - block : (H - block) / 2
    ctx.textAlign = d.place === 'left' ? 'left' : d.place === 'right' ? 'right' : 'center'
    ctx.textBaseline = 'middle'
    ctx.lineJoin = 'round'
    if (d.tilt) {
      ctx.translate(x, H / 2)
      ctx.rotate(-0.05)
      ctx.translate(-x, -H / 2)
    }
    lines.forEach((l, i) => {
      const y = top + (i + 0.5) * px * 1.05
      if (d.style === 'box') {
        const w = ctx.measureText(l).width + px * 0.4,
          left = d.place === 'left' ? x - px * 0.2 : d.place === 'right' ? x - w + px * 0.2 : x - w / 2
        ctx.fillStyle = '#fff'
        ctx.fillRect(left, y - px * 0.52, w, px * 1.02)
      }
      if (d.style === 'outline') {
        ctx.strokeStyle = '#000'
        ctx.lineWidth = px * 0.24
        ctx.strokeText(l, x, y)
      }
      ctx.fillStyle = d.style === 'box' ? '#000' : '#fff'
      ctx.fillText(l, x, y)
    })
  }
  ctx.restore()
}
export async function openThumbnail(start: Start) {
  const pictures = start.pictures.slice()
  const d: Design = { text: start.text, size: 60, place: 'left', style: 'outline', tone: 'natural', tilt: false, zoom: 100, x: 50, y: 30 } // tall pictures show their upper part, where faces usually are
  await sheet('Thumbnail', (body) => {
    const canvas = el('canvas', '', 'thumb-view')
    canvas.width = 1280
    canvas.height = 720
    const paint = () => drawThumbnail(canvas.getContext('2d')!, pictures, d)
    const text = el('input')
    text.value = d.text
    text.maxLength = 60
    text.oninput = () => ((d.text = text.value), paint())
    const slide = (name: string, k: 'size' | 'zoom' | 'x' | 'y', min: number, max: number) => {
      const range = el('input')
      Object.assign(range, { type: 'range', min, max, value: d[k] })
      range.oninput = () => ((d[k] = range.valueAsNumber), paint())
      const l = label(name, range)
      l.dataset.k = k
      return l
    }
    // Drag the picture itself to move it.
    canvas.onpointerdown = (e) => {
      canvas.setPointerCapture(e.pointerId)
      const from = { x: d.x, y: d.y }, box = canvas.getBoundingClientRect()
      canvas.onpointermove = (m) => {
        const to = (v: number) => Math.max(0, Math.min(100, Math.round(v)))
        d.x = to(from.x - ((m.clientX - e.clientX) / box.width) * 150)
        d.y = to(from.y - ((m.clientY - e.clientY) / box.height) * 150)
        for (const k of ['x', 'y'] as const) options.querySelector<HTMLInputElement>(`[data-k=${k}] input`)!.value = String(d[k])
        paint()
      }
      canvas.onpointerup = canvas.onpointercancel = () => (canvas.onpointermove = null)
    }
    const set = <K extends keyof Design>(k: K) => (v: string) => ((d[k] = v as Design[K]), paint())
    const label = (name: string, node: HTMLElement) => {
      const l = el('label', name)
      l.append(node)
      return l
    }
    const put = async (p: Promise<Picture | undefined>) => {
      const found = await p
      if (!found) return
      // Keep the first picture; a third one replaces the second.
      if (pictures.length > 1) pictures.pop()
      pictures.push(found)
      paint()
    }
    const line = el('div', '', 'line')
    line.append(picker('Add a second picture', 'image/*', ([f]) => f && void put(toCanvas(f))))
    if (start.more) line.append(button('Choose another panel', () => void put(start.more!())))
    line.append(
      button('Swap', () => (pictures.reverse(), paint())),
      button('Use one picture', () => (pictures.splice(1), paint())),
    )
    const options = el('div', '', 'fields')
    options.append(
      label('Text', text), slide('Text size', 'size', 20, 100),
      select('Text place', d.place, [['left', 'Left'], ['center', 'Center'], ['right', 'Right'], ['bottom', 'Bottom']], set('place')),
      select('Text style', d.style, [['outline', 'Outlined'], ['box', 'White boxes'], ['plain', 'Plain']], set('style')),
      select('Picture', d.tone, [['natural', 'Natural'], ['dark', 'Darker'], ['gray', 'Black and white']], set('tone')),
      slide('Picture size', 'zoom', 100, 300), slide('Picture left or right', 'x', 0, 100), slide('Picture up or down', 'y', 0, 100),
      select('Angle', '', [['', 'Straight'], ['1', 'Tilted']], (v) => ((d.tilt = !!v), paint())),
    )
    const go = button('Save the thumbnail', () =>
      canvas.toBlob((b) => {
        if (!b) return
        save(b, start.name + '.jpg')
        toast(`Saved, ${Math.round(b.size / 1024)} KB`)
      }, 'image/jpeg', 0.92), true)
    go.classList.add('go')
    body.append(canvas, line, options, go)
    paint()
  }, true)
}
extra.thumbnail = async (c) => {
  if (!c.total) throw Error('Put something on the timeline first, and move the playhead to a good frame.')
  await openThumbnail({ text: '', pictures: [await toCanvas(await grab())], name: 'thumbnail' })
}
