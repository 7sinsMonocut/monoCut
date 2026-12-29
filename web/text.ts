// Caption and title drawing, shared by the live monitor and every export.
import type { TextCue } from './project'
import { animated, ease, text, value } from './look'
import { animate, inUse, stepped, tinted, type Spot } from './animator'
import { hasLetters, LETTERS, partOf, pieces, split, SWINGS, turnOf, type Bit, type Piece } from './letters'
import { hasMoves, moveAt } from './moves'
import { faceOf, faces } from './faces'

const measure = document.createElement('canvas').getContext('2d')!
interface Line {
  text: string
  width: number
  /** Letters with their places, made when an animation needs them. */
  pieces?: Piece[]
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
  return style + text(c.look, 'weight', '600') + ' ' + size + 'px ' + faceOf(c.fontFamily)
}
const spaced = (ctx: CanvasRenderingContext2D, px: number) => {
  // Older Safari ignores this property; text still renders with normal tracking.
  if ('letterSpacing' in ctx) ctx.letterSpacing = px + 'px'
}
function layout(c: TextCue, width: number, height: number): Layout {
  const words = text(c.look, 'upper') ? c.text.toLocaleUpperCase() : c.text
  const size = Math.max(4, Math.min((c.fontSize * height) / 540, height * 4))
  const tracking = (value(c.look, 'spacing', 0) * size) / 100
  const font = fontOf(c, size)
  const key = [words, font, tracking, c.maxWidth, width, height, faces, document.fonts.status].join('|')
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
/** Width and height of a text without any place, size or turn of its own. */
export function textSize(c: TextCue, width: number, height: number) {
  const l = layout(c, width, height)
  return { w: Math.max(...l.lines.map((s) => s.width), 1), h: l.lines.length * l.advance, size: l.size, advance: l.advance, lines: l.lines.length }
}
/** How far the baseline lies under the middle of a line. */
export function baseline(c: TextCue, size: number) {
  measure.font = fontOf(c, size)
  measure.textBaseline = 'alphabetic'
  const a = measure.measureText('Hx').fontBoundingBoxAscent
  measure.textBaseline = 'middle'
  const b = measure.measureText('Hx').fontBoundingBoxAscent
  measure.textBaseline = 'alphabetic'
  return a - b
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
/** With a `room`, the text stands in the middle of the canvas, as large as in a frame of that size. `clock` is how
 *  far the keys of its letter animators are ahead of its start. */
export function drawText(ctx: CanvasRenderingContext2D, c: TextCue, ms: number, karaoke: boolean, room?: { width: number; height: number }, clock = 0) {
  const { width, height } = room ?? ctx.canvas
  const look = c.look
  const t = ms - c.startMs,
    left = c.endMs - ms
  const { lines, size, advance } = layout(c, width, height)
  const comes = text(look, 'anim'),
    leaves = text(look, 'animLeave') === 'none' ? '' : text(look, 'animLeave') || comes
  // Short cues still finish both halves of their animation.
  const half = (c.endMs - c.startMs) / 2
  const inMs = Math.min(half, value(look, 'animIn', 0)),
    outMs = Math.min(half, value(look, 'animOut', 0))
  const enter = comes && inMs ? Math.min(1, t / inMs) : 1,
    exit = leaves && outMs ? Math.min(1, left / outMs) : 1
  const anim = exit < enter ? leaves : comes,
    part = LETTERS[anim],
    swing = SWINGS[text(look, 'animLoop')]
  const u = Math.max(0, Math.min(enter, exit))
  const soft = ease(u, 'out')
  let alpha = value(look, 'opacity', t) / 100,
    dx = 0,
    dy = 0,
    zoom = value(look, 'scale', t) / 100
  if (anim && !part && !['type', 'words', 'wave'].includes(anim)) alpha *= soft
  if (anim === 'wave') alpha *= soft
  if (anim === 'pop') zoom *= enter < 1 ? 0.5 + 0.5 * ease(enter, 'overshoot') : 0.8 + 0.2 * soft
  if (anim === 'zoom') zoom *= 1.6 - 0.6 * soft
  if (anim === 'rise') dy = (1 - soft) * size * 1.2 * (exit < enter ? -1 : 1)
  if (anim === 'drop') dy = (1 - soft) * size * 1.2 * (exit < enter ? 1 : -1)
  if (anim === 'slide-left') dx = (1 - soft) * width * 0.18 * (exit < enter ? -1 : 1)
  if (anim === 'slide-right') dx = (1 - soft) * width * 0.18 * (exit < enter ? 1 : -1)
  const pose = moveAt(look, t, c.endMs - c.startMs, (n) => value(look, n, t))
  if (pose) {
    alpha *= pose.alpha
    dx += pose.x * width
    dy += pose.y * height
  }
  if (alpha <= 0 || zoom <= 0) return
  const align = c.alignment
  const max = Math.max(...lines.map((l) => l.width), 1)
  // Rotate and scale around the block's visual centre.
  const centre = align === 'left' ? max / 2 : align === 'right' ? -max / 2 : 0
  const x = room ? ctx.canvas.width / 2 - centre : (value(look, 'x', t, c.positionX) / 100) * width,
    y = room ? ctx.canvas.height / 2 : (value(look, 'y', t, c.positionY) / 100) * height
  ctx.save()
  ctx.globalAlpha = Math.min(1, alpha)
  ctx.translate(x + centre + dx, y + dy)
  ctx.rotate(((value(look, 'rotation', t) + (pose?.turn ?? 0)) * Math.PI) / 180)
  ctx.scale(zoom * (pose?.w ?? 1), zoom * (pose?.h ?? 1))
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
  // Pieces one by one: while they come or go, and always when they keep moving.
  const movers = inUse(look?.a)
  if (movers.length || (shown >= 1 && ( (part && u < 1) || (swing && !['type', 'words', 'wave'].includes(anim))))) {
    for (const l of lines) l.pieces ??= pieces(l.text, l.width, (s) => ctx.measureText(s).width)
    const step = value(look, 'animStep', 0) / 100,
      k = value(look, 'animAmt', 0) / 100,
      round = t / Math.max(1, value(look, 'animLoopMs', 0)),
      much = value(look, 'animLoopAmt', 0) / 100,
      order = text(look, 'animOrder'),
      unit = part?.unit ?? 'letter',
      total = unit === 'line' ? lines.length : unit === 'word' ? lines.reduce((n, l) => n + (l.pieces!.length ? l.pieces!.at(-1)!.word + 1 : 0), 0) : lines.reduce((n, l) => n + l.pieces!.length, 0)
    // What animators change, for every piece, and where wider letters push the ones after them.
    const spots: Spot[] = [],
      count: Spot = { sign: 0, mark: 0, word: 0, line: lines.length }
    if (movers.length)
      lines.forEach((l, line) => {
        for (const p of l.pieces!) spots.push({ sign: count.sign + p.at, mark: count.mark++, word: count.word + p.word, line })
        count.sign += split(l.text).length
        count.word += l.pieces!.length ? l.pieces!.at(-1)!.word + 1 : 0
      })
    const bits = movers.length ? animate(movers, spots, count, t + clock, c.endMs - c.startMs) : undefined,
      foot = bits ? baseline(c, size) : 0,
      // The first animator that says what turns together decides for all.
      a0 = movers.find((a) => a.around)?.around,
      push: number[] = [],
      lower: number[] = []
    if (bits) {
      let n = 0,
        down = 0
      for (const [i, l] of lines.entries()) {
        const list = l.pieces!,
          from = n
        let x = 0
        for (const [j, p] of list.entries()) {
          if (j) x += ((bits[n - 1].spacing + bits[n].spacing) / 2) * (p.at - list[j - 1].at)
          push[n++] = x
        }
        if (i) down += bits[from]?.leading ?? 0
        const back = align === 'left' ? 0 : align === 'right' ? x : x / 2
        for (let j = from; j < n; j++) (push[j] = (push[j] - back) * size), (lower[j] = down * size)
      }
    }
    const place = (b: Partial<Bit>, x: number, y: number) => {
      ctx.translate(x + (b.x ?? 0) * size, y + (b.y ?? 0) * size)
      if (b.turn) ctx.rotate((b.turn * Math.PI) / 180)
      ctx.scale(b.w ?? 1, b.h ?? 1)
      ctx.translate(-x, -y)
      ctx.globalAlpha *= Math.max(0, Math.min(1, b.alpha ?? 1))
    }
    // Outlines and shadows of all pieces lie under all letters.
    const passes = outline || shadow || glow || bits?.some((b) => b.outline > 0) ? ['under', 'over'] : ['over']
    for (const pass of passes) {
      let letter = 0,
        words = 0
      lines.forEach((l, i) => {
        const px = start(l),
          py = first + i * advance
        for (const p of l.pieces!) {
          const n = unit === 'line' ? i : unit === 'word' ? words + p.word : letter,
            turn = turnOf(n, total, order),
            own = part && u < 1 ? part.at(partOf(u, exit < enter ? total - 1 - turn : turn, total, step), k, n, total, p.sign) : {},
            also = swing ? swing.at(round, much, letter) : {}
          const m = bits?.[letter]
          letter++
          if (own.alpha === 0 || m?.alpha === 0) continue
          // The older ways to come in, which the lines below draw without animators.
          let seen = 1
          if (movers.length) {
            if (anim === 'type' && letter > Math.ceil(spots.length * u)) continue
            if (shown < 1) seen = Math.max(0, Math.min(1, shown * wordCount - words - p.word))
            else if (anim === 'words') seen = Math.max(0, Math.min(1, u * wordCount - words - p.word))
            if (seen <= 0) continue
          }
          ctx.save()
          ctx.globalAlpha *= seen
          if (m) {
            const x = px + (a0 === 'all' || a0 === 'line' ? l.width / 2 : a0 === 'word' ? p.wordX + p.wordW / 2 : p.x + p.w / 2),
              y = a0 === 'all' ? 0 : py + foot
            ctx.translate(x + push[letter - 1] + m.x * size, y + lower[letter - 1] + m.y * size)
            ctx.rotate((m.turn * Math.PI) / 180)
            if (m.skew) {
              const r = (m.axis * Math.PI) / 180
              ctx.rotate(r)
              ctx.transform(1, 0, -Math.tan((Math.max(-85, Math.min(85, m.skew)) * Math.PI) / 180), 1, 0, 0)
              ctx.rotate(-r)
            }
            ctx.scale(m.w || 1e-4, m.h || 1e-4)
            ctx.translate(-x - m.ax * size, -y - m.ay * size)
            ctx.globalAlpha *= m.alpha
          }
          place(own, px + (unit === 'line' ? l.width / 2 : unit === 'word' ? p.wordX + p.wordW / 2 : p.x + p.w / 2), py)
          place(also, px + p.x + p.w / 2, py)
          const sign = m?.step ? stepped(own.sign ?? p.sign, m.step) : (own.sign ?? p.sign),
            x = px + p.x + (sign !== p.sign ? (p.w - ctx.measureText(sign).width) / 2 : 0),
            plain = own.color ?? also.color,
            color = (m && tinted(plain ?? c.color, m.color, m.hue, m.sat, m.light)) ?? plain,
            edge = Math.max(0, outline + (m?.outline ?? 0) * size),
            blur = ((own.blur ?? 0) + (m?.blur ?? 0)) * size
          if (blur > 0.4) {
            // Only the shadow of a letter far outside is seen: the one blur every canvas has.
            if (pass === 'over') {
              const now = ctx.getTransform(),
                far = width * 4
              ctx.setTransform(now.a, now.b, now.c, now.d, now.e - far, now.f)
              ctx.shadowOffsetX = far
              ctx.shadowBlur = blur
              ctx.shadowColor = color ?? c.color
              ctx.fillStyle = '#000'
              ctx.fillText(sign, x, py)
            }
          } else if (pass === 'under') {
            ctx.shadowColor = glow ? (color ?? c.color) : shadow ? '#000' : 'transparent'
            ctx.shadowBlur = size * (glow ? glow * 1.2 : shadow * 0.45)
            if (!glow) ctx.shadowOffsetY = shadow * size * 0.12
            if (edge) {
              const own = text(look, 'outlineColor', '#000000')
              ctx.lineWidth = edge
              ctx.strokeStyle = (m?.line.length && tinted(own, m.line)) || own
              ctx.strokeText(sign, x, py)
            } else {
              ctx.fillStyle = color ?? fill
              ctx.fillText(sign, x, py)
            }
          } else {
            ctx.fillStyle = color ?? fill
            ctx.fillText(sign, x, py)
          }
          ctx.restore()
        }
        words += l.pieces!.length ? l.pieces!.at(-1)!.word + 1 : 0
      })
    }
    return ctx.restore()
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
export const moves = (c: TextCue) => hasLetters(c.look) || hasMoves(c.look) || animated(c.look, 'x') || animated(c.look, 'reveal')
