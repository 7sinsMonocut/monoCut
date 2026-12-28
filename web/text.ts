// Caption and title drawing, shared by the live monitor and every export.
import type { TextCue } from './project'
import { animated, ease, text, value } from './look'

const measure = document.createElement('canvas').getContext('2d')!
interface Line {
  text: string
  width: number
}
interface Layout {
  key: string
  lines: Line[]
  size: number
  advance: number
}
const cache = new Map<string, Layout>()
export function fontOf(c: TextCue, size: number) {
  const style = text(c.look, 'italic') ? 'italic ' : ''
  return style + text(c.look, 'weight', '600') + ' ' + size + 'px ' + (c.fontFamily || 'sans-serif')
}
const spaced = (ctx: CanvasRenderingContext2D, px: number) => {
  // Older Safari ignores this property; text still renders with normal tracking.
  if ('letterSpacing' in ctx) ctx.letterSpacing = px + 'px'
}
function layout(c: TextCue, width: number, height: number): Layout {
  const words = text(c.look, 'upper') ? c.text.toLocaleUpperCase() : c.text
  const size = Math.max(4, Math.min((c.fontSize * height) / 540, height))
  const tracking = (value(c.look, 'spacing', 0) * size) / 100
  const font = fontOf(c, size)
  const key = [words, font, tracking, c.maxWidth, width, document.fonts.status].join('|')
  const known = cache.get(c.id)
  if (known?.key === key) return known
  measure.font = font
  spaced(measure, tracking)
  const max = (width * c.maxWidth) / 100
  const lines: Line[] = []
  const push = (line: string) => lines.push({ text: line, width: measure.measureText(line).width })
  for (const paragraph of words.split('\n')) {
    let line = ''
    for (const word of paragraph.split(/\s+/)) {
      const next = line ? line + ' ' + word : word
      if (line && measure.measureText(next).width > max) {
        push(line)
        line = word
      } else line = next
      // Languages without spaces, and long links, still have to fit.
      while ([...line].length > 1 && measure.measureText(line).width > max) {
        const letters = [...line]
        let n = letters.length - 1
        while (n > 1 && measure.measureText(letters.slice(0, n).join('')).width > max) n--
        push(letters.slice(0, n).join(''))
        line = letters.slice(n).join('')
      }
    }
    push(line)
  }
  const made = { key, lines, size, advance: (size * value(c.look, 'leading', 0)) / 100 }
  if (cache.size > 500) cache.clear()
  cache.set(c.id, made)
  return made
}
/** Bounding box in canvas pixels before animation, for the on-screen handles. */
export function textBox(c: TextCue, width: number, height: number, ms: number) {
  const l = layout(c, width, height)
  const t = ms - c.startMs
  const scale = value(c.look, 'scale', t) / 100
  const w = Math.max(...l.lines.map((s) => s.width), l.size)
  const x = (value(c.look, 'x', t, c.positionX) / 100) * width
  const left = c.alignment === 'left' ? x : c.alignment === 'right' ? x - w : x - w / 2
  return {
    cx: left + w / 2,
    cy: (value(c.look, 'y', t, c.positionY) / 100) * height,
    w: w * scale,
    h: l.lines.length * l.advance * scale,
    rotation: value(c.look, 'rotation', t),
  }
}
export function drawText(ctx: CanvasRenderingContext2D, c: TextCue, ms: number, karaoke: boolean) {
  const { width, height } = ctx.canvas
  const look = c.look
  const t = ms - c.startMs,
    left = c.endMs - ms
  const { lines, size, advance } = layout(c, width, height)
  const anim = text(look, 'anim')
  // Short cues still finish both halves of their animation.
  const half = (c.endMs - c.startMs) / 2
  const inMs = Math.min(half, value(look, 'animIn', 0)),
    outMs = Math.min(half, value(look, 'animOut', 0))
  const enter = anim && inMs ? Math.min(1, t / inMs) : 1,
    exit = anim && outMs ? Math.min(1, left / outMs) : 1
  const u = Math.max(0, Math.min(enter, exit))
  const soft = ease(u, 'out')
  let alpha = value(look, 'opacity', t) / 100,
    dx = 0,
    dy = 0,
    zoom = value(look, 'scale', t) / 100
  if (anim && !['type', 'words', 'wave'].includes(anim)) alpha *= soft
  if (anim === 'wave') alpha *= soft
  if (anim === 'pop') zoom *= enter < 1 ? 0.5 + 0.5 * ease(enter, 'overshoot') : 0.8 + 0.2 * soft
  if (anim === 'zoom') zoom *= 1.6 - 0.6 * soft
  if (anim === 'rise') dy = (1 - soft) * size * 1.2 * (exit < enter ? -1 : 1)
  if (anim === 'drop') dy = (1 - soft) * size * 1.2 * (exit < enter ? 1 : -1)
  if (anim === 'slide-left') dx = (1 - soft) * width * 0.18 * (exit < enter ? -1 : 1)
  if (anim === 'slide-right') dx = (1 - soft) * width * 0.18 * (exit < enter ? 1 : -1)
  if (alpha <= 0 || zoom <= 0) return
  const align = c.alignment
  const max = Math.max(...lines.map((l) => l.width), 1)
  const x = (value(look, 'x', t, c.positionX) / 100) * width,
    y = (value(look, 'y', t, c.positionY) / 100) * height
  // Rotate and scale around the block's visual centre.
  const centre = align === 'left' ? max / 2 : align === 'right' ? -max / 2 : 0
  ctx.save()
  ctx.globalAlpha = Math.min(1, alpha)
  ctx.translate(x + centre + dx, y + dy)
  ctx.rotate((value(look, 'rotation', t) * Math.PI) / 180)
  ctx.scale(zoom, zoom)
  ctx.translate(-centre, 0)
  ctx.font = fontOf(c, size)
  spaced(ctx, (value(look, 'spacing', 0) * size) / 100)
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'
  const first = -((lines.length - 1) * advance) / 2
  const start = (l: Line) => (align === 'left' ? 0 : align === 'right' ? -l.width : -l.width / 2)
  if (c.background) {
    const pad = (value(look, 'boxPad', 0) / 100) * size,
      round = (value(look, 'boxRadius', 0) / 100) * size
    ctx.save()
    ctx.globalAlpha *= value(look, 'boxOpacity', 0) / 100
    ctx.fillStyle = text(look, 'boxColor', '#000000')
    ctx.beginPath()
    lines.forEach((l, i) => {
      if (l.width) ctx.roundRect(start(l) - pad, first + i * advance - advance / 2, l.width + pad * 2, advance + 0.5, round)
    })
    ctx.fill()
    ctx.restore()
  }
  let fill: string | CanvasGradient = c.color
  if (text(look, 'fill2')) {
    fill = ctx.createLinearGradient(0, first - size / 2, 0, -first + size / 2)
    fill.addColorStop(0, c.color)
    fill.addColorStop(1, text(look, 'fill2'))
  }
  const outline = c.outline ? (value(look, 'outlineW', 0) / 100) * size : 0
  const shadow = value(look, 'shadow', 0) / 100,
    glow = value(look, 'textGlow', 0) / 100
  const letters = lines.reduce((n, l) => n + [...l.text].length, 0)
  const wordCount = lines.reduce((n, l) => n + (l.text.match(/\S+/g)?.length ?? 0), 0)
  const shown = value(look, 'reveal', t) / 100
  let seen = 0,
    seenWords = 0
  const paint = (part: string, px: number, py: number) => {
    if (!part) return
    if (glow || shadow || anim === 'blur') {
      ctx.save()
      ctx.shadowColor = glow ? c.color : '#000'
      ctx.shadowBlur = size * (glow ? glow * 1.2 : anim === 'blur' && u < 1 ? (1 - soft) * 0.8 : shadow * 0.45)
      if (!glow) ctx.shadowOffsetY = shadow * size * 0.12
    }
    if (outline) {
      ctx.lineWidth = outline
      ctx.strokeStyle = text(look, 'outlineColor', '#000000')
      ctx.strokeText(part, px, py)
    }
    ctx.fillStyle = fill
    ctx.fillText(part, px, py)
    if (glow || shadow || anim === 'blur') ctx.restore()
  }
  lines.forEach((l, i) => {
    const px = start(l),
      py = first + i * advance
    if (anim === 'type') {
      const chars = [...l.text]
      const show = Math.ceil(letters * u) - seen
      seen += chars.length
      paint(chars.slice(0, Math.max(0, show)).join(''), px, py)
    } else if (anim === 'words' || anim === 'wave' || shown < 1) {
      let at = px
      for (const word of l.text.split(/(\s+)/)) {
        const w = ctx.measureText(word).width
        if (word.trim()) {
          ctx.save()
          if (shown < 1) {
            // Each word fades in where it stands, so the line never moves.
            ctx.globalAlpha *= Math.max(0, Math.min(1, shown * wordCount - seenWords))
            paint(word, at, py)
          } else if (anim === 'words') {
            const p = Math.max(0, Math.min(1, u * wordCount - seenWords))
            ctx.globalAlpha *= p
            paint(word, at, py + (1 - ease(p, 'out')) * size * 0.3)
          } else paint(word, at, py + Math.sin(ms / 260 + seenWords * 0.8) * size * 0.14)
          ctx.restore()
          seenWords++
        }
        at += w
      }
    } else if (karaoke && c.kind === 'subtitle') {
      ctx.save()
      ctx.globalAlpha *= 0.45
      paint(l.text, px, py)
      ctx.restore()
      ctx.save()
      ctx.beginPath()
      const done = Math.max(0, Math.min(1, (t / (c.endMs - c.startMs)) * lines.length - i))
      ctx.rect(px - outline, py - advance, done * (l.width + outline * 2), advance * 2)
      ctx.clip()
      paint(l.text, px, py)
      ctx.restore()
    } else paint(l.text, px, py)
  })
  ctx.restore()
}
export const moves = (c: TextCue) => !!text(c.look, 'anim') || animated(c.look, 'x') || animated(c.look, 'reveal')
