// Frame composition. The live monitor and the exporter both call Renderer.render,
// so what is on screen is what gets encoded.
import { art } from './art'
import { drawDoll } from './doll'
import { drawMouth, idle, poseOf } from './face'
import { Effects } from './fx'
import {
  captionsVisible, isVisible, layerEnd, layers as live, neutralColor, primaryVisible, seen, type Layer, type Layers,
} from './layers'
import { ease, neutral, pixels, text, value, type Look, type Pixels } from './look'
import { sourceAt } from './warp'
import { Matrix4, Vector3 } from 'three'
import { Space, space, type Item, type Lamp } from './scene'
import { drawBackdrop } from './backdrop'
import { moveAt, type Pose } from './moves'
import { cutOut, inUse } from './outlines'
import { bodyAt, seedOf } from './puppet'
import { shade, type Span } from './shade'
import { EXPOSURE, smear } from './smear'
import { filled } from './filled'
import { flowAt, isFlow, lightAt } from './flow'
import { EFFECTS, only, stackAt, stepOf, type Stack } from './stylize'
import { active, cameraOf, cameraView, inSpace, isSolid, layerPose, placeOf, pose, posed, reader, type View } from './space'
import { gradeAt, type Peek } from './nodes'
import type { TextCue } from './project'
import { draw as drawLines, moves } from './drawing'
import { celAt, drawCel, type Cel } from './sketch'
import { drawText } from './text'
import { drawWords, wordsSize } from './words'
import { DEEP, within } from './nest'
import { visualize, WINDOW } from './visualize'

export interface SeqClip {
  id: string
  url: string
  kind: 'video' | 'image'
  /** Timeline position and length in ms. */
  at: number
  dur: number
  from: number
  to: number
  speed: number
  muted: boolean
  look?: Look | null
}
export interface Sequence {
  width: number
  height: number
  total: number
  clips: SeqClip[]
  cues: TextCue[]
}
export interface Frame {
  image: CanvasImageSource & TexImageSource
  w: number
  h: number
  /** Empty room on the left and on the top of what the item is, as shares of the picture. The other sides have the same. */
  room?: [number, number]
}
const fresh = (w: number, h: number) => {
  const c = canvas()
  c.width = Math.max(1, Math.round(w))
  c.height = Math.max(1, Math.round(h))
  return c.getContext('2d')!
}
export type Frames = (id: string, sourceMs: number) => Frame | undefined
type Ctx = CanvasRenderingContext2D
/** Samples that end at the current moment, for sound pictures. */
export type Heard = Float32Array
const SILENCE = new Float32Array(WINDOW)
type Box = { cx: number; cy: number; w: number; h: number; rotation: number }

export function polyline(kind: string, w: number, h: number, look: Look | undefined | null, t: number): [number, number][] {
  const out: [number, number][] = []
  if (kind === 'path') {
    const p = (look?.p ?? []).map(([x, y]): [number, number] => [(x * w) / 100, (y * h) / 100])
    if (!text(look, 'smooth') && !text(look, 'maskSmooth')) return p
    const closed = !!text(look, 'closed') || !!text(look, 'maskSmooth')
    const at = (i: number) => (closed ? p[(i + p.length) % p.length] : p[Math.max(0, Math.min(p.length - 1, i))])
    if (p.length < 3) return p
    for (let i = 0; i < (closed ? p.length : p.length - 1); i++) {
      const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)]
      for (let s = 0; s < 14; s++) {
        const u = s / 14
        const mix = (n: 0 | 1) =>
          0.5 * (2 * b[n] + (c[n] - a[n]) * u + (2 * a[n] - 5 * b[n] + 4 * c[n] - d[n]) * u * u + (3 * b[n] - a[n] - 3 * c[n] + d[n]) * u ** 3)
        out.push([mix(0), mix(1)])
      }
    }
    if (!closed) out.push(p[p.length - 1])
    return out
  }
  if (kind === 'ellipse') {
    for (let i = 0; i < 96; i++) {
      const a = (i / 96) * Math.PI * 2
      out.push([w / 2 + (Math.cos(a) * w) / 2, h / 2 + (Math.sin(a) * h) / 2])
    }
  } else if (kind === 'polygon' || kind === 'star') {
    const n = Math.round(value(look, 'sides', t)) * (kind === 'star' ? 2 : 1)
    const inner = value(look, 'inner', t) / 100
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 - Math.PI / 2,
        r = kind === 'star' && i % 2 ? inner : 1
      out.push([w / 2 + (Math.cos(a) * w * r) / 2, h / 2 + (Math.sin(a) * h * r) / 2])
    }
  } else if (kind === 'heart') {
    for (let i = 0; i < 96; i++) {
      const a = (i / 96) * Math.PI * 2
      out.push([
        w / 2 + ((16 * Math.sin(a) ** 3) / 32) * w,
        h * 0.43 - ((13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) / 29) * h,
      ])
    }
  } else if (kind === 'line') out.push([0, h / 2], [w, h / 2])
  else if (kind === 'arrow') {
    const head = Math.min(w * 0.4, h)
    out.push([0, h * 0.32], [w - head, h * 0.32], [w - head, 0], [w, h / 2], [w - head, h], [w - head, h * 0.68], [0, h * 0.68])
  } else {
    const r = (value(look, 'radius', t) / 200) * Math.min(w, h)
    if (r < 0.5) out.push([0, 0], [w, 0], [w, h], [0, h])
    else
      for (const [cx, cy, from] of [[w - r, r, -90], [w - r, h - r, 0], [r, h - r, 90], [r, r, 180]])
        for (let i = 0; i <= 10; i++) {
          const a = ((from + i * 9) * Math.PI) / 180
          out.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r])
        }
  }
  return out
}
const OPEN = (kind: string, look: Look | undefined | null) => kind === 'line' || (kind === 'path' && !text(look, 'closed'))
function trace(points: [number, number][], closed: boolean) {
  const path = new Path2D()
  points.forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x, y)))
  if (closed) path.closePath()
  return path
}
function canvas() {
  const c = document.createElement('canvas')
  c.width = c.height = 1
  return c
}
/** Timeline milliseconds to this item's own time, where keys live. */
export const layerTime = (t: Layer, ms: number) => sourceAt(t, ms - t.start)
export const clipTime = (c: SeqClip, ms: number) => sourceAt(c, ms - c.at)

/** What the animations of an item do at a moment. */
export const clipPose = (c: SeqClip, ms: number) => moveAt(c.look, ms - c.at, c.dur, (n) => value(c.look, n, clipTime(c, ms)))
function shift(box: Box, p: Pose | undefined, W: number, H: number) {
  if (!p) return box
  box.cx += p.x * W
  box.cy += p.y * H
  box.w *= p.w
  box.h *= p.h
  box.rotation += p.turn
  return box
}
/** Its own stretch, and the point it turns and grows around. The box is given by its middle afterwards. */
function formed(box: Box, look: Look | undefined | null, t: number) {
  if (!look?.v && !look?.k) return box
  box.w *= value(look, 'scaleX', t) / 100
  box.h *= value(look, 'scaleY', t) / 100
  const dx = (0.5 - value(look, 'anchorX', t) / 100) * box.w,
    dy = (0.5 - value(look, 'anchorY', t) / 100) * box.h
  if (dx || dy) {
    const r = (box.rotation * Math.PI) / 180
    box.cx += dx * Math.cos(r) - dy * Math.sin(r)
    box.cy += dx * Math.sin(r) + dy * Math.cos(r)
  }
  return box
}
/** Added to the id of a layer, it names the mask of that layer. */
export const CUT = ':cut'

/** Finished stills held at once; bounds memory on long picture timelines. */
const KEPT = 6

/** Settings that change nothing, to build on. */
const plain = (): Pixels => ({ n: neutral(), curveKey: '', lut: '', seed: 0, lightColor: [1, 1, 1] })
/** How far a clip has come in through its transition, from 0 to 1. */
export function arrival(c: SeqClip, ms: number) {
  const kind = text(c.look, 'trans'), length = Math.min(value(c.look, 'transMs', 0), c.dur)
  return !kind || isFlow(kind) || !length ? 1 : Math.min(1, (ms - c.at) / length)
}
export class Renderer {
  private heard: Heard = SILENCE
  private paused = false
  /** Motion blur of everything that has none of its own. */
  private shutter = 0
  private fx?: Effects
  private pool = new Map<string, HTMLCanvasElement>()
  /** Set when an effect was requested but this device has no WebGL2. */
  missing = false
  /** Look at the 3D objects from elsewhere while editing. Exports never set it. */
  free?: (ms: number, ratio: number) => { view: View; lines: (data: Layers) => Float32Array; grid: boolean }
  /** Points across the lens for a blurred background. */
  fine = 12
  /** What the grading panel wants to see of one look. Exports never set it. */
  peek?: { look: () => Look | null | undefined; node: number; show: Peek }
  private pixels(look: Look | undefined | null, t: number): Pixels | undefined {
    const px = pixels(look, t),
      peek = this.peek
    if (!peek || !look || peek.look() !== look) return px
    const grade = gradeAt(look, (name) => value(look, name, t), peek.node)
    return grade ? { ...plain(), ...(peek.show === 'matte' ? px : {}), grade, peek: { node: peek.node, show: peek.show } } : px
  }
  /** Pictures in the making of a nest never use the canvases of what is around it. */
  private depth = 0
  private scratch(name: string, w: number, h: number) {
    if (this.depth) name = this.depth + name
    let c = this.pool.get(name)
    if (!c) this.pool.set(name, (c = canvas()))
    w = Math.max(1, Math.round(w))
    h = Math.max(1, Math.round(h))
    if (c.width !== w || c.height !== h) {
      c.width = w
      c.height = h
    }
    const ctx = c.getContext('2d')!
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
    ctx.clearRect(0, 0, w, h)
    return ctx
  }
  private made = new Map<string, HTMLCanvasElement | null>()
  private still = new Map<object, { w: number; h: number; frame: Frame }>()
  private cels = new Map<Cel, HTMLCanvasElement>()
  private ids = new WeakMap<object, number>()
  private nextId = 0
  private effect(image: Frame['image'], w: number, h: number, px: Pixels) {
    // A still with settled settings gives the same result every frame, so keep it.
    const n = px.n
    const settled = image instanceof ImageBitmap && !px.cut && !(n.grain > 0 || n.glitch > 0 || n.wave > 0)
    let key = ''
    if (settled) {
      let id = this.ids.get(image)
      if (!id) this.ids.set(image, (id = ++this.nextId))
      key = JSON.stringify([id, w, h, n, px.keyColor, px.lightColor, px.curveKey, px.lut, px.glasses, px.peek, px.grade?.camera, px.grade?.nodes.map((q) => ({ ...q, curves: 0 }))])
      const kept = this.made.get(key)
      if (kept) {
        this.made.delete(key)
        this.made.set(key, kept)
        return kept
      }
    }
    this.fx ??= new Effects()
    const out = this.fx.apply(image, w, h, px)
    if (!out) {
      this.missing = true
      return
    }
    if (!settled) return out
    // Copy only on the second identical request, so keyframed effects never pay for it.
    const again = this.made.delete(key)
    let copy: HTMLCanvasElement | null = null
    if (again) {
      copy = canvas()
      copy.width = out.width
      copy.height = out.height
      copy.getContext('2d')!.drawImage(out, 0, 0)
    }
    this.made.set(key, copy)
    while (this.made.size > KEPT) this.made.delete(this.made.keys().next().value!)
    return copy ?? out
  }
  private shape(kind: string, look: Look | undefined | null, w: number, h: number, t: number, frameH: number): Frame {
    const line = kind === 'line' || kind === 'path'
    const stroke = (Math.max(value(look, 'strokeW', t), line && !text(look, 'fill') ? 1 : 0) / 540) * frameH
    const pad = Math.ceil(stroke / 2) + 1
    const ctx = this.scratch('shape', w + pad * 2, h + pad * 2)
    const c = ctx.canvas
    ctx.translate(pad, pad)
    const points = polyline(kind, w, h, look, t)
    if (points.length > 1) {
      const open = OPEN(kind, look)
      const path = trace(points, !open)
      const fill = text(look, 'fill', line ? '' : '#ffffff')
      const progress = value(look, 'draw', t) / 100
      if (fill && !open) {
        const second = text(look, 'fill2')
        if (second) {
          const a = (value(look, 'angle', t) * Math.PI) / 180,
            r = (Math.abs(Math.cos(a)) * w + Math.abs(Math.sin(a)) * h) / 2
          const g = ctx.createLinearGradient(w / 2 - Math.cos(a) * r, h / 2 - Math.sin(a) * r, w / 2 + Math.cos(a) * r, h / 2 + Math.sin(a) * r)
          g.addColorStop(0, fill)
          g.addColorStop(1, second)
          ctx.fillStyle = g
        } else ctx.fillStyle = fill
        ctx.globalAlpha = progress
        ctx.fill(path)
        ctx.globalAlpha = 1
      }
      if (stroke > 0 && progress > 0) {
        ctx.lineWidth = stroke
        ctx.lineJoin = ctx.lineCap = 'round'
        ctx.strokeStyle = text(look, 'strokeColor', '#ffffff')
        if (progress < 1) {
          let length = 0
          for (let i = 1; i < points.length + (open ? 0 : 1); i++) {
            const a = points[i - 1], b = points[i % points.length]
            length += Math.hypot(b[0] - a[0], b[1] - a[1])
          }
          ctx.setLineDash([length * progress, length + 1])
        }
        ctx.stroke(path)
        ctx.setLineDash([])
      }
    }
    return { image: c, w: c.width, h: c.height, room: [pad / c.width, pad / c.height] }
  }
  /** How long the item that is drawn has been there, and how long it stays. */
  private span: Span = [0, 3600]
  private during = (since: number, left: number) => void (this.span = [Math.max(0, since) / 1000, Math.max(0, left) / 1000])
  /** The stacked effects over a finished picture. Without WebGL2 the picture stays as it is. */
  private stacked(image: HTMLCanvasElement, stack: Stack, unit: number, t: number) {
    const out = shade().effects(image, stack, unit, (t / 1000) % 3600, this.span)
    if (!out) this.missing = true
    return out ?? image
  }
  /** Text with its stacked effects. */
  private words(ctx: Ctx, c: TextCue, ms: number, karaoke: boolean) {
    const t = ms - c.startMs,
      stack = stackAt(c.look, (name) => value(c.look, name, t))
    if (!stack) return drawText(ctx, c, ms, karaoke)
    const { width: W, height: H } = ctx.canvas,
      own = this.scratch('words', W, H)
    drawText(own, c, ms, karaoke)
    this.during(t, c.endMs - ms)
    ctx.drawImage(this.stacked(own.canvas, stack, H / 100, t), 0, 0)
  }
  /** Draw one picture. `size` is its untransformed box in frame pixels. */
  private paint(ctx: Ctx, frame: Frame, look: Look | undefined | null, t: number, box: Box, alpha: number, flat = false, cut?: Frame, tall = ctx.canvas.height, moving?: (ms: number) => Box) {
    // How the picture stands to its box, so that it can be drawn in the box of another moment.
    const [bw, bh] = [Math.abs(box.w), Math.abs(box.h)]
    const crop = flat ? [0, 0, 0, 0] : ['cropL', 'cropT', 'cropR', 'cropB'].map((n) => value(look, n, t) / 100)
    const px = this.pixels(look, t)
    if (px && cut) px.cut = cut.image
    const mask = text(look, 'mask'),
      outlines = inUse(look?.m),
      stack = stackAt(look, (name) => value(look, name, t))
    const keep = [Math.max(0.01, 1 - crop[0] - crop[2]), Math.max(0.01, 1 - crop[1] - crop[3])]
    // A turning card shows its back as a mirror image.
    const back = box.w < 0,
      under = box.h < 0
    if (back || under) box = { ...box, w: Math.abs(box.w), h: Math.abs(box.h) }
    if (alpha <= 0 || box.w < 0.5 || box.h < 0.5) return
    let image: CanvasImageSource = frame.image,
      sw = frame.w,
      sh = frame.h
    let stacked: HTMLCanvasElement | undefined,
      wide = box.w,
      high = box.h
    if (px || mask || outlines.length || stack) {
      // Work at the size it will appear, never above the source or a sane limit.
      const limit = Math.min(1, (stack ? 2560 : 4096) / Math.max(box.w, box.h), stack ? 1 : Math.max(frame.w / box.w, frame.h / box.h, 0.05))
      let w = Math.max(2, Math.round(box.w * limit)),
        h = Math.max(2, Math.round(box.h * limit))
      // A slow zoom on a still changes size every frame: step it so the result can be reused.
      if ((look?.k?.scale || look?.k?.scaleX) && frame.image instanceof ImageBitmap) {
        const step = Math.ceil(w / 128) * 128
        h = Math.max(2, Math.round((h * step) / w))
        w = step
      }
      if (px) {
        const out = this.effect(frame.image, w, h, px)
        if (out) {
          image = out
          sw = w
          sh = h
        }
      }
      if (mask) {
        const m = this.scratch('mask', w, h)
        m.drawImage(image, 0, 0, sw, sh, 0, 0, w, h)
        const mw = (value(look, 'maskW', t) / 100) * w,
          mh = (value(look, 'maskH', t) / 100) * h
        const path = trace(polyline(mask, mw, mh, look, t), true)
        const feather = (value(look, 'maskFeather', t) / 100) * Math.min(w, h) * 0.5
        const cut = this.scratch('cut', w, h)
        // Shadows are the one blur every canvas implementation supports.
        const far = feather > 0.5 ? (w + mw + h + mh) * 4 : 0
        if (far) {
          cut.shadowColor = '#000'
          cut.shadowBlur = feather
          cut.shadowOffsetX = far
        }
        cut.translate((value(look, 'maskX', t) / 100) * w - far, (value(look, 'maskY', t) / 100) * h)
        cut.rotate((value(look, 'maskRot', t) * Math.PI) / 180)
        cut.translate(-mw / 2, -mh / 2)
        cut.fill(path)
        cut.shadowColor = 'transparent'
        m.globalCompositeOperation = text(look, 'maskInvert') ? 'destination-out' : 'destination-in'
        m.drawImage(cut.canvas, 0, 0)
        image = m.canvas
        sw = w
        sh = h
      }
      if (outlines.length) {
        // The lines belong to the item itself, not to the empty room around it.
        const px = (frame.room?.[0] ?? 0) * w, py = (frame.room?.[1] ?? 0) * h
        const kept = cutOut(outlines, t, w - px * 2, h - py * 2, (name) => this.scratch(name, w, h), px, py)
        const m = this.scratch('outlined', w, h)
        m.drawImage(image, 0, 0, sw, sh, 0, 0, w, h)
        m.globalCompositeOperation = 'destination-in'
        m.drawImage(kept, 0, 0)
        image = m.canvas
        sw = w
        sh = h
      }
      if (stack) {
        const unit = ((tall / 100) * w) / box.w,
          room = flat ? 0 : Math.ceil(stack.room * unit),
          whole = this.scratch('stack', w + room * 2, h + room * 2)
        whole.imageSmoothingQuality = 'medium'
        whole.drawImage(image, crop[0] * sw, crop[1] * sh, keep[0] * sw, keep[1] * sh, room + crop[0] * w, room + crop[1] * h, keep[0] * w, keep[1] * h)
        stacked = this.stacked(whole.canvas, stack, unit, t)
        wide *= whole.canvas.width / w
        high *= whole.canvas.height / h
      }
    }
    ctx.save()
    ctx.globalAlpha *= Math.min(1, alpha)
    const blend = text(look, 'blend')
    if (blend && blend !== 'normal') ctx.globalCompositeOperation = blend as GlobalCompositeOperation
    const open = moving ? (value(look, 'motionBlur', t, this.shutter) / 100) * EXPOSURE : 0
    if (open > 0) {
      const own = stacked ?? (image as TexImageSource), kx = (wide / bw) * (text(look, 'flipX') ? -1 : 1), ky = (high / bh) * (text(look, 'flipY') ? -1 : 1)
      const path = (u: number) => {
        const b = moving!((u - 0.5) * open)
        return { cx: b.cx, cy: b.cy, w: b.w * kx || 0.01, h: b.h * ky || 0.01, rotation: b.rotation }
      }
      if (smear(ctx, own, stacked ? stacked.width : sw, stacked ? [0, 0, 1, 1] : [crop[0], crop[1], 1 - crop[2], 1 - crop[3]], path, this.fine <= 4 ? 24 : 96)) return ctx.restore()
    }
    ctx.translate(box.cx, box.cy)
    if (box.rotation) ctx.rotate((box.rotation * Math.PI) / 180)
    if (!flat) ctx.scale(!!text(look, 'flipX') !== back ? -1 : 1, !!text(look, 'flipY') !== under ? -1 : 1)
    ctx.imageSmoothingQuality = 'medium'
    if (stacked) ctx.drawImage(stacked, -wide / 2, -high / 2, wide, high)
    else ctx.drawImage(
      image, crop[0] * sw, crop[1] * sh, keep[0] * sw, keep[1] * sh,
      (crop[0] - 0.5) * box.w, (crop[1] - 0.5) * box.h, keep[0] * box.w, keep[1] * box.h,
    )
    ctx.restore()
  }
  clipBox(c: SeqClip, ms: number, frame: { w: number; h: number }, W: number, H: number): Box {
    const t = clipTime(c, ms),
      look = c.look,
      fit = text(look, 'fit', 'contain')
    const scale = value(look, 'scale', t) / 100
    const k = fit === 'cover' ? Math.max(W / frame.w, H / frame.h) : Math.min(W / frame.w, H / frame.h)
    return formed(shift({
      cx: (value(look, 'x', t) / 100) * W,
      cy: (value(look, 'y', t) / 100) * H,
      w: (fit === 'stretch' ? W : frame.w * k) * scale,
      h: (fit === 'stretch' ? H : frame.h * k) * scale,
      rotation: value(look, 'rotation', t),
    }, clipPose(c, ms), W, H), look, t)
  }
  /** With a `group`, a clip in space joins its neighbors instead of being drawn at once. */
  private clip(ctx: Ctx, c: SeqClip, ms: number, frames: Frames, group?: (Item | undefined)[]) {
    const { width: W, height: H } = ctx.canvas
    const t = clipTime(c, ms)
    const frame = frames(c.id, Math.max(c.from, t))
    if (!frame) return
    this.during(ms - c.at, c.at + c.dur - ms)
    const alpha = (value(c.look, 'opacity', t) / 100) * envelope(c.look, ms - c.at, c.dur) * (clipPose(c, ms)?.alpha ?? 1)
    if (text(c.look, 'fit') === 'blur') {
      const k = Math.max(W / frame.w, H / frame.h) * 1.1
      const n = neutral()
      // The blur is as strong for a tall picture as for a wide one, although much less of it fits in.
      const soft = value(c.look, 'backBlur', t) * Math.min(1, (H * 1.1) / (frame.h * k)), wide = Math.min(W, soft < 5 ? 1920 : soft < 15 ? 960 : 640)
      const back = this.effect(filled(frame.image, frame.w, frame.h) ?? frame.image, wide, (wide * frame.h) / frame.w, {
        n: { ...n, blur: soft, brightness: value(c.look, 'backLight', t) }, curveKey: '', lut: '', seed: 0, lightColor: [1, 1, 1],
      })
      if (back) {
        ctx.save()
        ctx.globalAlpha *= alpha
        ctx.drawImage(back, W / 2 - (frame.w * k) / 2, H / 2 - (frame.h * k) / 2, frame.w * k, frame.h * k)
        ctx.restore()
      }
    }
    if (group && text(c.look, 'space')) group.push(this.clipItem(c, ms, frames, W, H))
    else if (text(c.look, 'space')) this.stand(ctx, live, [this.clipItem(c, ms, frames, W, H)], ms)
    else this.paint(ctx, frame, c.look, t, this.clipBox(c, ms, frame, W, H), alpha, false, undefined, H, (by) => this.clipBox(c, Math.max(c.at, Math.min(c.at + c.dur - 1, ms + by)), frame, W, H))
  }
  private primary(ctx: Ctx, seq: Sequence, ms: number, frames: Frames, group: (Item | undefined)[]) {
    const i = findClip(seq.clips, ms)
    if (i < 0) return
    const b = seq.clips[i],
      a = seq.clips[i - 1]
    const kind = text(b.look, 'trans'), u = arrival(b, ms)
    if (u >= 1) return this.clip(ctx, b, ms, frames, group)
    const { width: W, height: H } = ctx.canvas
    const A = this.scratch('from', W, H),
      B = this.scratch('to', W, H)
    if (a) this.clip(A, a, ms, frames)
    this.clip(B, b, ms, frames)
    if (EFFECTS[kind]?.two) {
      const t = clipTime(b, ms), out = shade().cross(A.canvas, B.canvas, stepOf(kind, b.look, (n) => value(b.look, n, t)), Math.max(0, u), H / 100, Math.max(0, ms - b.at) / 1000)
      if (out) return ctx.drawImage(out, 0, 0)
      if (out === undefined) this.missing = true
    }
    blend(ctx, A.canvas, B.canvas, EFFECTS[kind]?.two ? 'dissolve' : kind, Math.max(0, u), (image, w, h, amount) => {
      const n = neutral()
      return this.effect(image, w, h, { n: { ...n, blur: amount }, curveKey: '', lut: '', seed: 0, lightColor: [1, 1, 1] }) ?? image
    }, (image, stack) => this.stacked(image, stack, H / 100, ms - b.at))
  }
  layerBox(data: Layers, t: Layer, ms: number, frame: { w: number; h: number } | undefined, W: number, H: number): Box {
    const at = layerTime(t, ms),
      box = {
        cx: (value(t.look, 'x', at, t.x) / 100) * W,
        cy: (value(t.look, 'y', at, t.y) / 100) * H,
        ...this.sized(data, t, at, frame, W, H),
        rotation: value(t.look, 'rotation', at),
      }
    formed(shift(box, layerPose(t, ms), W, H), t.look, at)
    const alive = idle(t, at, ms)
    if (alive) {
      // The feet stay where they are.
      const r = (alive.turn * Math.PI) / 180
      box.cy -= alive.up * box.h + ((alive.tall - 1) * box.h) / 2
      box.cx += Math.sin(r) * box.h * 0.5
      box.h *= alive.tall
      box.rotation += alive.turn
    }
    // Follow the parent chain. A broken or circular link simply stops.
    const seen = new Set([t.id])
    let up = text(t.look, 'parent')
    while (up && !seen.has(up)) {
      seen.add(up)
      const p = data.tracks.find((x) => x.id === up)
      if (!p) break
      const pt = layerTime(p, ms),
        move = layerPose(p, ms),
        k = (value(p.look, 'scale', pt) / 100) * (move ? Math.abs(move.h) : 1),
        alive = idle(p, pt, ms),
        turn = value(p.look, 'rotation', pt) + (alive?.turn ?? 0) + (move?.turn ?? 0),
        r = (turn * Math.PI) / 180,
        kx = (k * value(p.look, 'scaleX', pt)) / 100,
        ky = (k * value(p.look, 'scaleY', pt)) / 100
      const dx = (box.cx - W / 2) * kx,
        dy = (box.cy - H / 2) * ky
      box.cx = (value(p.look, 'x', pt, p.x) / 100 + (move?.x ?? 0)) * W + dx * Math.cos(r) - dy * Math.sin(r)
      box.cy = (value(p.look, 'y', pt, p.y) / 100 + (move?.y ?? 0)) * H + dx * Math.sin(r) + dy * Math.cos(r)
      if (alive) {
        const own = data.library.get(p.assetId)?.image,
          tall = ((W * p.width * k) / 100) * (p.gen ? value(p.look, 'ratio', pt) / 100 : own ? own.height / own.width : 9 / 16)
        box.cy -= alive.up * tall + ((alive.tall - 1) * tall) / 2
        box.cx += Math.sin((alive.turn * Math.PI) / 180) * tall * 0.5
      }
      // A mirrored parent turns it the other way. An uneven stretch slants what lies across it, and the nearest box stands in for that.
      const r2 = ((box.rotation * Math.PI) / 180) * (kx * ky < 0 ? -1 : 1),
        c = Math.cos(r2),
        s = Math.sin(r2),
        ax = Math.abs(kx),
        ay = Math.abs(ky)
      box.w *= Math.hypot(ax * c, ay * s) * (kx < 0 ? -1 : 1)
      box.h *= Math.hypot(ax * s, ay * c) * (ky < 0 ? -1 : 1)
      box.rotation = turn + ((r2 + (ax === ay ? 0 : (Math.atan2(ay * s, ax * c) + Math.atan2(ax * s, ay * c)) / 2 - Math.atan2(s, c))) * 180) / Math.PI
      up = text(p.look, 'parent')
    }
    return box
  }
  /** Width and height of a layer in frame pixels, before its own stretch and its parents. */
  private sized(data: Layers, t: Layer, at: number, frame: { w: number; h: number } | undefined, W: number, H: number) {
    const scale = value(t.look, 'scale', at) / 100
    if (t.gen === 'text') {
      const { w, h } = wordsSize(t, at, W, H)
      return { w: w * scale, h: h * scale }
    }
    const w = (W * t.width * scale) / 100
    const nest = t.gen === 'nest' ? data.nests?.[text(t.look, 'nest')] : undefined
    return { w, h: w * (t.gen ? ((nest ? nest.height / nest.width : 1) * value(t.look, 'ratio', at)) / 100 : frame ? frame.h / frame.w : 9 / 16) }
  }
  /** A flat picture that stands in space, already cropped, masked and with its effects. */
  private flat(id: string, look: Look | undefined | null, t: number, box: Box, place: Matrix4, alpha: number, H: number, frame: Frame, cut?: Frame): Item | undefined {
    if (alpha <= 0 || box.w < 0.5 || box.h < 0.5) return
    // Keep more detail than the frame shows, for when the camera comes closer.
    const k = Math.min(Math.max(1, Math.min(2, frame.w / box.w)), 4096 / Math.max(box.w, box.h)),
      w = Math.max(2, Math.round(box.w * k)),
      h = Math.max(2, Math.round(box.h * k)),
      room = Math.ceil(((stackAt(look, (name) => value(look, name, t))?.room ?? 0) / 100) * H * k),
      into = this.scratch('plane:' + id, w + room * 2, h + room * 2),
      { width, height } = into.canvas
    this.paint(into, frame, { ...look, s: { ...look?.s, blend: 'normal' } }, t, { cx: width / 2, cy: height / 2, w, h, rotation: 0 }, 1, false, cut, H * k)
    return { ...this.thing(id, look, t, alpha), place, wide: ((box.w * width) / w / H) * 100, tall: height / width, picture: into.canvas }
  }
  /** The settings that every item in space has. */
  private thing(id: string, look: Look | undefined | null, t: number, alpha: number): Item {
    const get = reader(look, t)
    return {
      id, alpha, place: new Matrix4(), wide: 1, tall: 1, time: t, add: ['lighter', 'screen'].includes(text(look, 'blend')), color: text(look, 'fill', '#d9d9de') || '#d9d9de',
      metal: get('metal') / 100, rough: get('rough') / 100, shine: get('shine') / 100, finish: text(look, 'finish'), lit: text(look, 'lit') === '1',
      copies: { count: Math.round(get('copies')), step: [get('copyX'), get('copyY'), get('copyZ')], turn: get('copyTurn') },
    }
  }
  /** One layer as an item in space, or undefined when nothing of it is visible. */
  item(data: Layers, t: Layer, ms: number, frames: Frames, W: number, H: number): Item | undefined {
    const at = layerTime(t, ms),
      ratio = W / H,
      move = layerPose(t, ms),
      alpha = (value(t.look, 'opacity', at, t.opacity * 100) / 100) * envelope(t.look, ms - t.start, layerEnd(t) - t.start, t.fade) * (move?.alpha ?? 1)
    this.during(ms - t.start, layerEnd(t) - ms)
    const place = placeOf(data, t, ms, ratio), open = (value(t.look, 'motionBlur', at, this.shutter) / 100) * EXPOSURE,
      during = (u: number) => Math.max(t.start, Math.min(layerEnd(t) - 1, ms + (u - 0.5) * open))
    if (isSolid(data, t)) {
      if (alpha <= 0) return
      const get = reader(t.look, at),
        model = data.library.get(t.assetId)?.model,
        size = (ms: number) => Math.max(1e-4, value(t.look, 'scale', layerTime(t, ms))) * Math.max(0.001, Math.abs(layerPose(t, ms)?.h ?? 1)), now = open ? size(ms) : 1
      return {
        ...(open && { moved: (u: number) => ((s) => placeOf(data, t, during(u), ratio).scale(new Vector3(s, s, s)))(size(during(u)) / now) }),
        ...this.thing(t.id, t.look, at, alpha), place, model, ...(model?.avatar ? { time: ms, look: model.avatar.wear && { s: t.look?.s, v: { personStubble: get('personStubble'), personFreckles: get('personFreckles') } }, body: (before: number) => bodyAt(t.look, layerTime(t, Math.max(t.start, ms - before)), ms - before, seedOf(t.id)) } : {}), image: data.library.get(text(t.look, 'tex'))?.image, wide: ((ratio * t.width * get('scale')) / 100) * Math.max(0.001, Math.abs(move?.h ?? 1)),
        solid: model ? undefined : {
          mesh: text(t.look, 'mesh', 'cube'), tall: get('ratio') / 100, deep: get('deep') / 100, bevel: get('bevel'), words: text(t.look, 'words', 'Text'), font: text(t.look, 'face'),
        },
      }
    }
    const frame = t.gen ? undefined : (poseOf(data, t, at, ms) ?? frames(t.id, at))
    if (!t.gen && !frame) return
    // Parents act through the place, so the size comes from the layer alone.
    const boxAt = (ms: number) => {
      const at = layerTime(t, ms), move = layerPose(t, ms), { w, h } = this.sized(data, t, at, frame, W, H)
      return formed({ cx: 0, cy: 0, w: w * Math.abs(move?.w ?? 1), h: h * Math.abs(move?.h ?? 1), rotation: 0 }, t.look, at)
    }
    const box = boxAt(ms), push = (place: Matrix4, box: Box) => (box.cx || box.cy ? place.multiply(new Matrix4().makeTranslation((box.cx / H) * 100, (-box.cy / H) * 100, 0)) : place)
    push(place, box)
    const [bw, bh] = [Math.abs(box.w) || 1, Math.abs(box.h) || 1],
      moved = open ? (u: number) => ((b) => push(placeOf(data, t, during(u), ratio), b).scale(new Vector3(Math.abs(b.w) / bw || 1e-4, Math.abs(b.h) / bh || 1e-4, 1)))(boxAt(during(u))) : undefined,
      swept = (i: Item | undefined) => i && (moved ? { ...i, moved } : i)
    const turned = (name: string, by: number) => (!!text(t.look, name) !== by < 0 ? '1' : ''),
      look = box.w < 0 || box.h < 0 ? { ...t.look, s: { ...t.look?.s, flipX: turned('flipX', box.w), flipY: turned('flipY', box.h) } } : t.look
    Object.assign(box, { cx: 0, cy: 0, w: Math.abs(box.w), h: Math.abs(box.h) })
    if (!t.gen) {
      const own = text(t.look, 'cut') ? frames(t.id + CUT, at - value(t.look, 'cutFrom', at)) : undefined
      if (text(t.look, 'cut') && !own && data.library.has(text(t.look, 'cut'))) return
      return swept(this.flat(t.id, look, at, box, place, alpha, H, frame!, own))
    }
    const drawn = this.drawn(data, t, box, at, ms, H, W, frames)
    return swept(this.flat(t.id, look, at, t.gen === 'scene' || t.gen === 'nest' ? box : { ...box, w: drawn.w, h: drawn.h }, place, alpha, H, drawn))
  }
  /** Width, height and thickness of a layer in space, before its place is applied. */
  extent(data: Layers, t: Layer, ms: number, frame: { w: number; h: number } | undefined, W: number, H: number): [number, number, number] | undefined {
    const at = layerTime(t, ms)
    if (isSolid(data, t)) {
      const i = this.item(data, { ...t, opacity: 1, fade: 0, look: { ...t.look, v: { ...t.look?.v, opacity: 100, fadeIn: 0, fadeOut: 0 }, k: { ...t.look?.k, opacity: [] } } }, ms, () => undefined, W, H)
      return i && Space.size(i)
    }
    if (!t.gen && !frame) return
    const { w, h } = this.sized(data, t, at, frame, W, H)
    return [(w / H) * 100, (h / H) * 100, 0]
  }
  private clipItem(c: SeqClip, ms: number, frames: Frames, W: number, H: number): Item | undefined {
    const t = clipTime(c, ms),
      frame = frames(c.id, Math.max(c.from, t))
    if (!frame) return
    const move = clipPose(c, ms),
      alpha = (value(c.look, 'opacity', t) / 100) * envelope(c.look, ms - c.at, c.dur) * (move?.alpha ?? 1),
      box = this.clipBox(c, ms, frame, W, H)
    const put = (box: Box, t: number, move: Pose | undefined) => pose((name, base) => (name === 'x' ? (box.cx / W) * 100 : name === 'y' ? (box.cy / H) * 100 : posed(reader(c.look, t), move)(name, base)), W / H),
      place = put(box, t, move), open = (value(c.look, 'motionBlur', t, this.shutter) / 100) * EXPOSURE
    const moved = (u: number) => {
      const when = Math.max(c.at, Math.min(c.at + c.dur - 1, ms + (u - 0.5) * open)), b = this.clipBox(c, when, frame, W, H)
      return put(b, clipTime(c, when), clipPose(c, when)).scale(new Vector3(Math.abs(b.w / box.w) || 1e-4, Math.abs(b.h / box.h) || 1e-4, 1))
    }
    const item = this.flat(c.id, c.look, t, { ...box, w: Math.abs(box.w), h: Math.abs(box.h) }, place, alpha, H, frame)
    return item && (open ? { ...item, moved } : item)
  }
  private cueItem(c: TextCue, ms: number, karaoke: boolean, W: number, H: number): Item {
    const into = this.scratch('plane:' + c.id, W, H),
      t = ms - c.startMs,
      get = reader(c.look, t),
      ratio = W / H
    this.words(into, c, ms, karaoke)
    // The text is drawn over the whole frame, so it has to turn around its own middle.
    const middle = new Vector3((get('x', c.positionX) - 50) * ratio, 50 - get('y', c.positionY), 0),
      place = pose((name, base) => (name === 'rotation' ? 0 : get(name, base)), ratio, c.positionX, c.positionY).multiply(new Matrix4().makeTranslation(-middle.x, -middle.y, 0))
    return { ...this.thing(c.id, c.look, t, 1), place, wide: ratio * 100, tall: 1 / ratio, picture: into.canvas }
  }
  /** Draw neighbors in space together, so that they can hide, cross and shade each other. */
  private stand(ctx: Ctx, data: Layers, items: (Item | undefined)[], ms: number) {
    const list = items.filter((i) => i !== undefined)
    if (!list.length) return
    const { width: W, height: H } = ctx.canvas,
      three = space()
    if (!three) {
      this.missing = true
      return
    }
    // The camera has a shutter of its own, and moves in front of things that stand still.
    const eye = active(data, ms, 'camera')[0], open = (eye ? value(eye.look, 'motionBlur', layerTime(eye, ms), this.shutter) / 100 : 0) * EXPOSURE, view = cameraOf(data, ms, W / H)
    const sweep = (u: number) => (open ? cameraView(data, eye, Math.max(eye.start, Math.min(layerEnd(eye) - 1, ms + (u - 0.5) * open)), W / H) : view)
    ctx.drawImage(three.draw(list, lampsOf(data, ms, W / H), view, W, H, this.fine, undefined, open || list.some((i) => i.moved) ? sweep : undefined), 0, 0)
  }
  /** The workshop view: only what stands in space, with a floor grid and marks for camera and lights. */
  private workshop(ctx: Ctx, seq: Sequence, data: Layers, ms: number, frames: Frames) {
    const { width: W, height: H } = ctx.canvas,
      { view, lines, grid } = this.free!(ms, W / H),
      three = space()
    ctx.fillStyle = '#2b2d31'
    ctx.fillRect(0, 0, W, H)
    if (!three) return
    const items = this.standing(seq, data, ms, frames, W, H)
    ctx.drawImage(three.draw(items, lampsOf(data, ms, W / H), { ...view, aperture: 0, haze: 0 }, W, H, 1, { lines: lines(data), grid }), 0, 0)
  }
  /** Everything in space at one moment. */
  standing(seq: Sequence, data: Layers, ms: number, frames: Frames, W: number, H: number): Item[] {
    const clip = seq.clips[findClip(seq.clips, ms)]
    return [
      clip && primaryVisible(data) && text(clip.look, 'space') ? this.clipItem(clip, ms, frames, W, H) : undefined,
      ...drawOrder(data, ms).filter((t) => inSpace(data, t)).map((t) => this.item(data, t, ms, frames, W, H)),
      ...(captionsVisible(data) ? seq.cues.filter((c) => text(c.look, 'space') && c.startMs <= ms && ms < c.endMs && !data.hidden.includes(c.id)).map((c) => this.cueItem(c, ms, data.karaoke, W, H)) : []),
    ].filter((i) => i !== undefined)
  }
  private drawn(data: Layers, t: Layer, box: Box, at: number, ms: number, H: number, W: number, frames: Frames): Frame {
    if (t.gen === 'text') {
      // As sharp as it is shown, and enlarged beyond that. Stretching comes afterwards.
      const own = wordsSize(t, at, W, H),
        k = Math.min(6, Math.max(0.02, box.w / own.w, box.h / own.h), 8000 / Math.max(own.w, own.h)),
        made = drawWords((w, h) => this.scratch('text', w, h), t, at, ms, W, H, k)
      return { image: made.image, w: (made.w * box.w) / (own.w * k), h: (made.h * box.h) / (own.h * k), room: [made.pad / made.w, made.pad / made.h] }
    }
    if (t.gen === 'drawing') {
      const d = t.look?.d
      if (!d) return this.shape('rect', { s: { fill: '' } }, box.w, box.h, at, H)
      const k = Math.min(1, 4096 / Math.max(box.w, box.h)), w = Math.max(1, Math.round(box.w * k)), h = Math.max(1, Math.round(box.h * k))
      // One that stands still is drawn once for as long as it keeps its size.
      const own = this.still.get(d.list)
      if (own && own.w === w && own.h === h) return { ...own.frame, w: (own.frame.w * box.w) / w, h: (own.frame.h * box.h) / h }
      const rests = !moves(d.list) && w * h < 4e6, frame = drawLines((w, h) => (rests ? fresh(w, h) : this.scratch('drawing', w, h)), d, at, w, h)
      if (rests) {
        this.still.delete(d.list)
        this.still.set(d.list, { w, h, frame })
        while (this.still.size > 24) this.still.delete(this.still.keys().next().value!)
      }
      return { ...frame, w: (frame.w * box.w) / w, h: (frame.h * box.h) / h }
    }
    if (t.gen === 'sketch') {
      const f = t.look?.f, i = f ? celAt(f, at) : -1
      if (!f || i < 0 || !f.cels[i].s.length) return this.shape('rect', { s: { fill: '' } }, box.w, box.h, at, H)
      const k = Math.min(1, 4096 / Math.max(box.w, box.h)), w = Math.max(1, Math.round(box.w * k)), h = Math.max(1, Math.round(box.h * k)), cel = f.cels[i]
      // Each picture is held for some frames and may come back in a loop.
      let own = this.cels.get(cel)
      if (own?.width !== w || own.height !== h) {
        const ctx = fresh(w, h)
        drawCel(ctx, f, i)
        own = ctx.canvas
      }
      this.cels.delete(cel)
      this.cels.set(cel, own)
      while (this.cels.size > 6) this.cels.delete(this.cels.keys().next().value!)
      return { image: own, w: box.w, h: box.h }
    }
    if (t.gen === 'nest') {
      const nest = data.nests?.[text(t.look, 'nest')],
        k = Math.min(1, 4096 / Math.max(box.w, box.h)),
        into = this.scratch('nest', box.w * k, box.h * k)
      if (nest && this.depth < DEEP) {
        const inner = within(data, t)
        this.depth++
        try {
          this.pile(into, inner, drawOrder(inner, ms), ms, frames)
        } finally {
          this.depth--
        }
        this.during(ms - t.start, layerEnd(t) - ms)
      }
      return { image: into.canvas, w: box.w, h: box.h }
    }
    if (t.gen === 'mouth') {
      const face = this.scratch('mouth', box.w, box.h)
      drawMouth(face, face.canvas.width, face.canvas.height, t.look, at, H)
      return { image: face.canvas, w: face.canvas.width, h: face.canvas.height }
    }
    if (t.gen === 'doll') {
      // Very close up it is drawn a little smaller and enlarged, which nobody sees and keeps playing smooth.
      const k = Math.min(1, 3000 / Math.max(box.w, box.h)),
        sheet = this.scratch('doll', box.w * k, box.h * k),
        seed = seedOf(t.id)
      drawDoll(sheet, sheet.canvas.width, sheet.canvas.height, t.look, (before) => bodyAt(t.look, layerTime(t, Math.max(t.start, ms - before)), ms - before, seed), at, (name, pose) => {
        // The picture that is the head may also be a video, which plays along.
        const id = text(t.look, name), item = data.library.get(id)?.image
        return item ? { image: item, w: item.width, h: item.height } : (art(pose ? 'body-' + pose : id) ?? (name === 'dollPic' && id ? frames(t.id + CUT, at) : undefined))
      })
      return { image: sheet.canvas, w: box.w, h: box.h }
    }
    if (t.gen === 'scene') {
      const made = drawBackdrop(t.look, at, box.w, box.h)
      if (made) return { image: made, w: made.width, h: made.height }
      this.missing = true
      return this.shape('rect', t.look, box.w, box.h, at, H)
    }
    if (t.gen !== 'sound') return this.shape(t.gen!, t.look, box.w, box.h, at, H)
    const made = this.scratch('sound', box.w, box.h)
    visualize(made, this.heard, ms, text(t.look, 'sound', 'spectrum'), { color: text(t.look, 'fill'), back: text(t.look, 'fill2') }, this.paused ? undefined : t)
    return { image: made.canvas, w: made.canvas.width, h: made.canvas.height }
  }
  private layer(ctx: Ctx, data: Layers, t: Layer, ms: number, frames: Frames) {
    const { width: W, height: H } = ctx.canvas
    const at = layerTime(t, ms),
      length = layerEnd(t) - t.start
    const alpha = (value(t.look, 'opacity', at, t.opacity * 100) / 100) * envelope(t.look, ms - t.start, length, t.fade) * (layerPose(t, ms)?.alpha ?? 1)
    if (['null', 'camera', 'light'].includes(t.gen ?? '') || alpha <= 0) return
    this.during(ms - t.start, layerEnd(t) - ms)
    if (inSpace(data, t)) {
      const own = text(t.look, 'blend', 'normal')
      if (own === 'normal' || own === 'lighter') return this.stand(ctx, data, [this.item(data, t, ms, frames, W, H)], ms)
      // Other blend modes need the picture below, which is not in the 3D scene.
      const alone = this.scratch('alone', W, H)
      this.stand(alone, data, [this.item(data, t, ms, frames, W, H)], ms)
      ctx.save()
      ctx.globalCompositeOperation = own as GlobalCompositeOperation
      ctx.drawImage(alone.canvas, 0, 0)
      ctx.restore()
      return
    }
    if (t.gen === 'adjust') {
      const copy = this.scratch('adjust', W, H)
      copy.drawImage(ctx.canvas, 0, 0)
      const look = { ...t.look, s: { ...t.look?.s } }
      this.paint(ctx, { image: copy.canvas, w: W, h: H }, look, at, { cx: W / 2, cy: H / 2, w: W, h: H, rotation: 0 }, alpha, true)
      return
    }
    const frame = t.gen ? undefined : (poseOf(data, t, at, ms) ?? frames(t.id, at))
    if (!t.gen && !frame) return
    const box = this.layerBox(data, t, ms, frame, W, H),
      moving = (by: number) => this.layerBox(data, t, Math.max(t.start, Math.min(layerEnd(t) - 1, ms + by)), frame, W, H)
    if (!t.gen) {
      const own = text(t.look, 'cut') ? frames(t.id + CUT, at - value(t.look, 'cutFrom', at)) : undefined
      // Without its mask yet, the whole picture would flash up.
      if (text(t.look, 'cut') && !own && data.library.has(text(t.look, 'cut'))) return
      const wrap = value(t.look, 'wrap', at)
      if (wrap > 0 && alpha > 0 && text(t.look, 'blend', 'normal') === 'normal') return this.wrapped(ctx, (into) => this.paint(into, frame!, t.look, at, box, 1, false, own, H, moving), alpha, wrap / 100, value(t.look, 'wrapSize', at) / 100)
      return this.paint(ctx, frame!, t.look, at, box, alpha, false, own, H, moving)
    }
    const drawn = this.drawn(data, t, { ...box, w: Math.abs(box.w), h: Math.abs(box.h) }, at, ms, H, W, frames)
    // A background has its own limit in size and is enlarged to its place.
    const fills = t.gen === 'scene' || t.gen === 'nest', kx = fills ? 1 : drawn.w / Math.max(1e-6, Math.abs(box.w)), ky = fills ? 1 : drawn.h / Math.max(1e-6, Math.abs(box.h))
    const grown = (b: Box) => (fills ? b : { ...b, w: b.w * kx, h: b.h * ky })
    this.paint(ctx, drawn, t.look, at, fills ? box : { ...box, w: drawn.w * Math.sign(box.w || 1), h: drawn.h * Math.sign(box.h || 1) }, alpha, false, undefined, H, (by) => grown(moving(by)))
  }
  /** A cut-out with the light of what is behind it on its edges, as a camera would see it. */
  private wrapped(ctx: Ctx, draw: (into: Ctx) => void, alpha: number, power: number, reach: number) {
    const { width: W, height: H } = ctx.canvas,
      own = this.scratch('wrap-own', W, H)
    draw(own)
    // Making a picture small and large again is a soft blur that every browser has.
    const soft = (name: string, from: HTMLCanvasElement) => {
      let last = from
      for (let k = 2, i = 0; k <= 4 + reach * 28; k *= 2, i++) {
        const next = this.scratch('wrap-' + name + i, Math.max(2, Math.round(W / k)), Math.max(2, Math.round(H / k)))
        next.imageSmoothingQuality = 'high'
        next.drawImage(last, 0, 0, next.canvas.width, next.canvas.height)
        last = next.canvas
      }
      return last
    }
    const behind = soft('back', ctx.canvas), shape = soft('shape', own.canvas), edge = this.scratch('wrap-edge', W, H)
    edge.imageSmoothingQuality = 'high'
    edge.fillRect(0, 0, W, H)
    edge.globalCompositeOperation = 'destination-out'
    edge.drawImage(shape, 0, 0, W, H)
    edge.globalCompositeOperation = 'destination-in'
    edge.drawImage(own.canvas, 0, 0)
    edge.globalCompositeOperation = 'source-in'
    edge.drawImage(behind, 0, 0, W, H)
    ctx.save()
    ctx.globalAlpha *= alpha
    ctx.drawImage(own.canvas, 0, 0)
    ctx.globalCompositeOperation = 'lighter'
    const whole = ctx.globalAlpha
    for (let left = power * 1.4; left > 0.01; left -= 1) {
      ctx.globalAlpha = whole * Math.min(1, left)
      ctx.drawImage(edge.canvas, 0, 0)
    }
    ctx.restore()
  }
  /** Layers on top of each other. Neighbors in space are drawn together. */
  private pile(ctx: Ctx, data: Layers, shown: Layer[], ms: number, frames: Frames, group: (Item | undefined)[] = []) {
    const { width: W, height: H } = ctx.canvas
    const flush = () => {
      if (group.length) this.stand(ctx, data, group, ms)
      group.length = 0
    }
    for (let i = 0; i < shown.length; i++) {
      const t = shown[i],
        above = shown[i + 1]
      const matte = above && text(t.look, 'matte')
      if (['null', 'camera', 'light'].includes(t.gen ?? '')) continue
      if (!matte && inSpace(data, t) && ['normal', 'lighter'].includes(text(t.look, 'blend', 'normal'))) {
        group.push(this.item(data, t, ms, frames, W, H))
        continue
      }
      flush()
      if (matte) {
        const hold = this.scratch('matte', W, H),
          cut = this.scratch('matte-cut', W, H)
        this.layer(hold, data, t, ms, frames)
        this.layer(cut, data, above, ms, frames)
        ctx.save()
        ctx.globalCompositeOperation = (text(t.look, 'blend') || 'source-over').replace('normal', 'source-over') as GlobalCompositeOperation
        if (matte.startsWith('alpha')) {
          hold.globalCompositeOperation = matte === 'alpha' ? 'destination-in' : 'destination-out'
          hold.drawImage(cut.canvas, 0, 0)
          ctx.drawImage(hold.canvas, 0, 0)
        } else {
          const out = this.effect(hold.canvas, W, H, { ...plain(), cut: cut.canvas, cutInvert: matte === 'luma-invert' })
          if (out) ctx.drawImage(out, 0, 0)
        }
        ctx.restore()
        i++
      } else this.layer(ctx, data, t, ms, frames)
    }
    flush()
  }
  render(ctx: Ctx, seq: Sequence, data: Layers, ms: number, frames: Frames, extra?: { before?: () => void; after?: () => void; heard?: Heard; paused?: boolean }) {
    this.heard = extra?.heard ?? SILENCE
    this.paused = !!extra?.paused
    this.shutter = data.master ? value(data.master, 'motionBlur', ms) : 0
    const { width: W, height: H } = ctx.canvas
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
    ctx.fillStyle = '#000'
    ctx.fillRect(0, 0, W, H)
    if (this.free) return this.workshop(ctx, seq, data, ms, frames)
    const group: (Item | undefined)[] = []
    const flush = () => {
      if (group.length) this.stand(ctx, data, group, ms)
      group.length = 0
    }
    extra?.before?.()
    if (primaryVisible(data) && seq.clips.length) this.primary(ctx, seq, ms, frames, group)
    if (data.blur) flush()
    if (data.blur) this.master(ctx, { v: { blur: Math.min(100, (data.blur / 540) * 625) } }, ms)
    const cues = captionsVisible(data) ? seq.cues.filter((c) => c.startMs <= ms && ms < c.endMs && !data.hidden.includes(c.id)) : [],
      write = (list: TextCue[]) => {
        for (const cue of list)
          if (text(cue.look, 'space')) group.push(this.cueItem(cue, ms, data.karaoke, W, H))
          else (flush(), this.words(ctx, cue, ms, data.karaoke))
        flush()
      },
      shown = drawOrder(data, ms)
    const pile = (shown: Layer[]) => this.pile(ctx, data, shown, ms, frames, group)
    const here = primaryVisible(data) ? findClip(seq.clips, ms) : -1,
      flow = here < 0 ? undefined : flowAt(seq.clips, here, ms),
      through = (pass?: Stack) => pass && (flush(), ctx.drawImage(this.stacked(ctx.canvas, pass, H / 100, ms), 0, 0))
    // The character came first and stands still already: only what is behind it arrives.
    if (flow?.under) through(flow)
    // What belongs to the shot lies on the picture and goes along with the camera through a cut.
    if (group.length && (shown.some((t) => text(t.look, 'shot')) || cues.some((c) => text(c.look, 'shot')))) flush()
    write(cues.filter((c) => text(c.look, 'shot') === '1'))
    pile(shown.filter((t) => text(t.look, 'shot')))
    write(cues.filter((c) => text(c.look, 'shot') === 'front'))
    if (!flow?.under) through(flow)
    if (here >= 0) through(lightAt(seq.clips, here, ms))
    pile(shown.filter((t) => !text(t.look, 'shot')))
    const c = data.color ?? neutralColor()
    if (c.brightness !== 1 || c.contrast !== 1 || c.saturation !== 1)
      this.master(ctx, { v: { brightness: c.brightness * 100, contrast: c.contrast * 100, saturation: c.saturation * 100 } }, ms)
    if (data.master) this.master(ctx, data.master, ms)
    if (data.visual !== 'off') visualize(ctx, this.heard, ms, data.visual, {}, this.paused ? undefined : this)
    extra?.after?.()
    write(cues.filter((c) => !text(c.look, 'shot')))
    // Pictures of items that are gone need no memory.
    if (this.pool.size > 48) for (const name of this.pool.keys()) if (name.startsWith('plane:')) this.pool.delete(name)
  }
  private master(ctx: Ctx, look: Look, ms: number) {
    const px = this.pixels(look, ms),
      { width: W, height: H } = ctx.canvas
    const out = px && this.effect(ctx.canvas, W, H, px)
    if (out) ctx.drawImage(out, 0, 0)
    const stack = stackAt(look, (name) => value(look, name, ms))
    this.during(ms, 3600000)
    if (stack) ctx.drawImage(this.stacked(ctx.canvas, stack, H / 100, ms), 0, 0)
  }
  close() {
    this.fx?.close()
    this.pool.clear()
    this.made.clear()
  }
}
export const lampsOf = (data: Layers, ms: number, ratio: number): Lamp[] =>
  active(data, ms, 'light').slice(0, 8).map((t) => {
    const get = reader(t.look, layerTime(t, ms))
    return {
      id: t.id, kind: text(t.look, 'lamp', 'point'), place: aimed(data, t, placeOf(data, t, ms, ratio), ms, ratio), power: ((get('power') / 100) * get('opacity', t.opacity * 100)) / 100, cone: get('cone'),
      color: text(t.look, 'fill', '#ffffff') || '#ffffff', shadow: text(t.look, 'shadow') !== 'off', even: text(t.look, 'even') === '1', soft: get('soft') / 100,
    }
  })
/** A light that points at something turns with it. */
function aimed(data: Layers, t: Layer, place: Matrix4, ms: number, ratio: number) {
  const id = text(t.look, 'aim'),
    to = id && id !== t.id ? data.tracks.find((x) => x.id === id) : undefined
  if (!to) return place
  const from = new Vector3().setFromMatrixPosition(place)
  return new Matrix4().lookAt(from, new Vector3().setFromMatrixPosition(placeOf(data, to, ms, ratio)), new Vector3(0, 1, 0.0001)).setPosition(from)
}
export function drawOrder(data: Layers, ms: number) {
  return data.tracks
    .map((t, i) => ({ t, z: (t.lane ?? 0) * 100000 + i }))
    .filter(({ t }) => !t.panel && isPicture(data, t) && ms >= t.start && ms < layerEnd(t) && isVisible(data, t))
    .sort((a, b) => a.z - b.z)
    .map(({ t }) => t)
}
/** Whether any picture on the timeline is drawn from the sound. */
export const showsSound = (data: Layers) => data.visual !== 'off' || data.tracks.some((t) => t.gen === 'sound')
export const isPicture = (data: Layers, t: Layer) => !!t.gen || seen(data.library.get(t.assetId)?.kind)
export function findClip(clips: SeqClip[], ms: number) {
  let lo = 0,
    hi = clips.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1,
      c = clips[mid]
    if (ms < c.at) hi = mid - 1
    else if (ms >= c.at + c.dur) lo = mid + 1
    else return mid
  }
  return -1
}
export function envelope(look: Look | undefined | null, local: number, length: number, fade = 0) {
  const a = value(look, 'fadeIn', 0) || fade,
    b = value(look, 'fadeOut', 0) || fade
  return Math.max(0, Math.min(1, a ? local / a : 1, b ? (length - local) / b : 1))
}
/** Draw the way from picture `a` to picture `b`. `u` runs from 0 to 1. */
export function blend(
  ctx: Ctx, a: HTMLCanvasElement, b: HTMLCanvasElement, kind: string, u: number,
  soften: (image: HTMLCanvasElement, w: number, h: number, amount: number) => CanvasImageSource,
  through: (image: HTMLCanvasElement, stack: Stack) => CanvasImageSource,
) {
  const { width: W, height: H } = ctx.canvas
  const e = ease(u, 'smooth')
  const at = (image: CanvasImageSource, x = 0, y = 0, alpha = 1, k = 1) => {
    ctx.save()
    ctx.globalAlpha = alpha
    ctx.drawImage(image, x, y, W * k, H * k)
    ctx.restore()
  }
  const [name, way] = kind.split('-')
  const dx = way === 'left' ? -1 : way === 'right' ? 1 : 0,
    dy = way === 'up' ? -1 : way === 'down' ? 1 : 0
  if (name === 'dissolve') {
    // True cross-fade: both pictures are weighted, so black never leaks through.
    at(a, 0, 0, 1 - u)
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    at(b, 0, 0, u)
    ctx.restore()
  } else if (name === 'black' || name === 'white') {
    at(u < 0.5 ? a : b)
    ctx.save()
    ctx.globalAlpha = 1 - Math.abs(u - 0.5) * 2
    ctx.fillStyle = name
    ctx.fillRect(0, 0, W, H)
    ctx.restore()
  } else if (name === 'push') {
    at(a, dx * e * W, dy * e * H)
    at(b, dx * (e - 1) * W, dy * (e - 1) * H)
  } else if (name === 'slide') {
    at(a)
    at(b, dx * (e - 1) * W, dy * (e - 1) * H)
  } else if (name === 'zoom' || name === 'spin') {
    const draw = (image: CanvasImageSource, scale: number, turn: number, alpha: number) => {
      ctx.save()
      ctx.globalAlpha = alpha
      ctx.translate(W / 2, H / 2)
      ctx.rotate(turn)
      ctx.scale(scale, scale)
      ctx.drawImage(image, -W / 2, -H / 2)
      ctx.restore()
    }
    const turn = name === 'spin' ? 1.4 : 0
    draw(a, 1 + e * 1.4, e * turn, 1)
    draw(b, 0.6 + e * 0.4, (e - 1) * turn, Math.min(1, u * 1.6))
  } else if (name === 'blur') {
    const image = u < 0.5 ? a : b,
      amount = (1 - Math.abs(u - 0.5) * 2) * 70
    at(amount > 1 ? soften(image, W, H, amount) : image)
  } else if (name === 'flash') {
    // The new picture is there at once, so the hit sits exactly on the cut.
    const left = (1 - u) ** 3,
      k = 1 + left * 0.16
    at(through(b, only('rush', { power: left * 34 })), (W - W * k) / 2, (H - H * k) / 2, 1, k)
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    at(b, (W - W * k) / 2, (H - H * k) / 2, left * 0.6, k)
    ctx.globalCompositeOperation = 'source-over'
    ctx.globalAlpha = left * 0.6
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, W, H)
    ctx.restore()
  } else if (name === 'whip') {
    // Both pictures lie side by side, then the whole pan is blurred, so there is no seam.
    at(a, dx * e * W)
    at(b, dx * (e - 1) * W)
    at(through(ctx.canvas, only('motion', { reach: (4 * u * (1 - u)) ** 1.5 * 46, way: 0 })))
  } else if (name === 'pull') {
    const first = u < 0.5, v = first ? u * 2 : (u - 0.5) * 2,
      k = first ? 1 + v ** 3 * 0.5 : 1.5 - (1 - (1 - v) ** 3) * 0.5
    at(through(first ? a : b, only('rush', { power: (1 - Math.abs(u - 0.5) * 2) ** 1.4 * 80 })), (W - W * k) / 2, (H - H * k) / 2, 1, k)
  } else if (name === 'whirl') {
    const near = (1 - Math.abs(u - 0.5) * 2) ** 1.6
    ctx.save()
    ctx.translate(W / 2, H / 2)
    ctx.rotate((u < 0.5 ? 1 : -1) * near * 0.35)
    ctx.scale(1 + near * 0.45, 1 + near * 0.45)
    ctx.drawImage(through(u < 0.5 ? a : b, only('whirl', { turn: near * 75 })), -W / 2, -H / 2, W, H)
    ctx.restore()
  } else if (name === 'strips') {
    const far = (1 - Math.abs(u - 0.5) * 2) ** 2.2 * 150
    at(through(u < 0.5 ? a : b, only('shift', { move: u < 0.5 ? far : -far, many: 11, way: 90 })))
  } else if (name === 'glitch') {
    const near = 1 - Math.abs(u - 0.5) * 2,
      // It jumps back and forth a few times before the new picture stays.
      late = Math.sin(Math.floor(u * 14) * 127.1) * 0.22 * near
    at(through(u + late < 0.5 ? a : b, only('blocks', { power: 25 + near * 95, grain: 7, speed: 180 })))
  } else if (name === 'burn') {
    at(b)
    at(through(a, only('burn', { gone: Math.min(99.95, u * 100), grain: 45, width: 45 })))
  } else if (name === 'ink') {
    at(a)
    at(through(b, only('bloom', { shown: e * 100 })))
  } else {
    at(a)
    ctx.save()
    ctx.beginPath()
    if (name === 'wipe') {
      if (way === 'left') ctx.rect(W * (1 - e), 0, W * e, H)
      else if (way === 'right') ctx.rect(0, 0, W * e, H)
      else if (way === 'up') ctx.rect(0, H * (1 - e), W, H * e)
      else ctx.rect(0, 0, W, H * e)
    } else if (name === 'iris') ctx.arc(W / 2, H / 2, (e * Math.hypot(W, H)) / 2, 0, Math.PI * 2)
    else if (name === 'clock') {
      ctx.moveTo(W / 2, H / 2)
      ctx.arc(W / 2, H / 2, Math.hypot(W, H), -Math.PI / 2, -Math.PI / 2 + u * Math.PI * 2)
    } else for (let i = 0; i < 8; i++) ctx.rect((i * W) / 8, 0, (e * W) / 8 + 0.5, H)
    ctx.clip()
    // Wipes over letterboxed media must replace the old picture, not reveal it.
    ctx.fillStyle = '#000'
    ctx.fillRect(0, 0, W, H)
    ctx.drawImage(b, 0, 0)
    ctx.restore()
  }
}
export { live }
