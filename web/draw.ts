// Frame composition. The live monitor and the exporter both call Renderer.render,
// so what is on screen is what gets encoded.
import { Effects } from './fx'
import {
  captionsVisible, isVisible, layerEnd, layers as live, neutralColor, primaryVisible, type Layer, type Layers,
} from './layers'
import { ease, neutral, pixels, text, value, type Look, type Pixels } from './look'
import { sourceAt } from './warp'
import { gradeAt, type Peek } from './nodes'
import type { TextCue } from './project'
import { drawText } from './text'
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

/** Added to the id of a layer, it names the mask of that layer. */
export const CUT = ':cut'

/** Finished stills held at once; bounds memory on long picture timelines. */
const KEPT = 6

/** Settings that change nothing, to build on. */
const plain = (): Pixels => ({ n: neutral(), curveKey: '', lut: '', seed: 0, lightColor: [1, 1, 1] })
export class Renderer {
  private heard: Heard = SILENCE
  private paused = false
  private fx?: Effects
  private pool = new Map<string, HTMLCanvasElement>()
  /** Set when an effect was requested but this device has no WebGL2. */
  missing = false
  /** What the grading panel wants to see of one look. Exports never set it. */
  peek?: { look: () => Look | null | undefined; node: number; show: Peek }
  private pixels(look: Look | undefined | null, t: number): Pixels | undefined {
    const px = pixels(look, t),
      peek = this.peek
    if (!peek || !look || peek.look() !== look) return px
    const grade = gradeAt(look, (name) => value(look, name, t), peek.node)
    return grade ? { ...plain(), ...(peek.show === 'matte' ? px : {}), grade, peek: { node: peek.node, show: peek.show } } : px
  }
  private scratch(name: string, w: number, h: number) {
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
    return { image: c, w: c.width, h: c.height }
  }
  /** Draw one picture. `size` is its untransformed box in frame pixels. */
  private paint(ctx: Ctx, frame: Frame, look: Look | undefined | null, t: number, box: Box, alpha: number, flat = false, cut?: Frame) {
    const crop = flat ? [0, 0, 0, 0] : ['cropL', 'cropT', 'cropR', 'cropB'].map((n) => value(look, n, t) / 100)
    const px = this.pixels(look, t)
    if (px && cut) px.cut = cut.image
    const mask = text(look, 'mask')
    const keep = [Math.max(0.01, 1 - crop[0] - crop[2]), Math.max(0.01, 1 - crop[1] - crop[3])]
    if (alpha <= 0 || box.w < 0.5 || box.h < 0.5) return
    let image: CanvasImageSource = frame.image,
      sw = frame.w,
      sh = frame.h
    if (px || mask) {
      // Work at the size it will appear, never above the source or a sane limit.
      const limit = Math.min(1, 4096 / Math.max(box.w, box.h), Math.max(frame.w / box.w, frame.h / box.h, 0.05))
      let w = Math.max(2, Math.round(box.w * limit)),
        h = Math.max(2, Math.round(box.h * limit))
      // A slow zoom on a still changes size every frame: step it so the result can be reused.
      if (look?.k?.scale && frame.image instanceof ImageBitmap) {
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
    }
    ctx.save()
    ctx.globalAlpha *= Math.min(1, alpha)
    const blend = text(look, 'blend')
    if (blend && blend !== 'normal') ctx.globalCompositeOperation = blend as GlobalCompositeOperation
    ctx.translate(box.cx, box.cy)
    if (box.rotation) ctx.rotate((box.rotation * Math.PI) / 180)
    if (!flat) ctx.scale(text(look, 'flipX') ? -1 : 1, text(look, 'flipY') ? -1 : 1)
    ctx.imageSmoothingQuality = 'medium'
    ctx.drawImage(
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
    return {
      cx: (value(look, 'x', t) / 100) * W,
      cy: (value(look, 'y', t) / 100) * H,
      w: (fit === 'stretch' ? W : frame.w * k) * scale,
      h: (fit === 'stretch' ? H : frame.h * k) * scale,
      rotation: value(look, 'rotation', t),
    }
  }
  private clip(ctx: Ctx, c: SeqClip, ms: number, frames: Frames) {
    const { width: W, height: H } = ctx.canvas
    const t = clipTime(c, ms)
    const frame = frames(c.id, Math.max(c.from, t))
    if (!frame) return
    const alpha = (value(c.look, 'opacity', t) / 100) * envelope(c.look, ms - c.at, c.dur)
    if (text(c.look, 'fit') === 'blur') {
      const k = Math.max(W / frame.w, H / frame.h) * 1.1
      const n = neutral()
      const back = this.effect(frame.image, Math.min(W, 640), (Math.min(W, 640) * frame.h) / frame.w, {
        n: { ...n, blur: 60, brightness: value(c.look, 'backLight', t) }, curveKey: '', lut: '', seed: 0, lightColor: [1, 1, 1],
      })
      if (back) {
        ctx.save()
        ctx.globalAlpha *= alpha
        ctx.drawImage(back, W / 2 - (frame.w * k) / 2, H / 2 - (frame.h * k) / 2, frame.w * k, frame.h * k)
        ctx.restore()
      }
    }
    this.paint(ctx, frame, c.look, t, this.clipBox(c, ms, frame, W, H), alpha)
  }
  private primary(ctx: Ctx, seq: Sequence, ms: number, frames: Frames) {
    const i = findClip(seq.clips, ms)
    if (i < 0) return
    const b = seq.clips[i],
      a = seq.clips[i - 1]
    const kind = text(b.look, 'trans')
    const length = Math.min(value(b.look, 'transMs', 0), b.dur)
    const u = (ms - b.at) / length
    if (!kind || u >= 1) return this.clip(ctx, b, ms, frames)
    const { width: W, height: H } = ctx.canvas
    const A = this.scratch('from', W, H),
      B = this.scratch('to', W, H)
    if (a) this.clip(A, a, ms, frames)
    this.clip(B, b, ms, frames)
    blend(ctx, A.canvas, B.canvas, kind, Math.max(0, u), (image, w, h, amount) => {
      const n = neutral()
      return this.effect(image, w, h, { n: { ...n, blur: amount }, curveKey: '', lut: '', seed: 0, lightColor: [1, 1, 1] }) ?? image
    })
  }
  layerBox(data: Layers, t: Layer, ms: number, frame: { w: number; h: number } | undefined, W: number, H: number): Box {
    const at = layerTime(t, ms),
      scale = value(t.look, 'scale', at) / 100
    const w = (W * t.width * scale) / 100
    const ratio = t.gen ? value(t.look, 'ratio', at) / 100 : frame ? frame.h / frame.w : 9 / 16
    const box = {
      cx: (value(t.look, 'x', at, t.x) / 100) * W,
      cy: (value(t.look, 'y', at, t.y) / 100) * H,
      w,
      h: w * ratio,
      rotation: value(t.look, 'rotation', at),
    }
    // Follow the parent chain. A broken or circular link simply stops.
    const seen = new Set([t.id])
    let up = text(t.look, 'parent')
    while (up && !seen.has(up)) {
      seen.add(up)
      const p = data.tracks.find((x) => x.id === up)
      if (!p) break
      const pt = layerTime(p, ms),
        k = value(p.look, 'scale', pt) / 100,
        turn = value(p.look, 'rotation', pt),
        r = (turn * Math.PI) / 180
      const dx = (box.cx - W / 2) * k,
        dy = (box.cy - H / 2) * k
      box.cx = (value(p.look, 'x', pt, p.x) / 100) * W + dx * Math.cos(r) - dy * Math.sin(r)
      box.cy = (value(p.look, 'y', pt, p.y) / 100) * H + dx * Math.sin(r) + dy * Math.cos(r)
      box.w *= k
      box.h *= k
      box.rotation += turn
      up = text(p.look, 'parent')
    }
    return box
  }
  private layer(ctx: Ctx, data: Layers, t: Layer, ms: number, frames: Frames) {
    const { width: W, height: H } = ctx.canvas
    const at = layerTime(t, ms),
      length = layerEnd(t) - t.start
    const alpha = (value(t.look, 'opacity', at, t.opacity * 100) / 100) * envelope(t.look, ms - t.start, length, t.fade)
    if (t.gen === 'null' || alpha <= 0) return
    if (t.gen === 'adjust') {
      const copy = this.scratch('adjust', W, H)
      copy.drawImage(ctx.canvas, 0, 0)
      const look = { ...t.look, s: { ...t.look?.s } }
      this.paint(ctx, { image: copy.canvas, w: W, h: H }, look, at, { cx: W / 2, cy: H / 2, w: W, h: H, rotation: 0 }, alpha, true)
      return
    }
    const frame = t.gen ? undefined : frames(t.id, at)
    if (!t.gen && !frame) return
    const box = this.layerBox(data, t, ms, frame, W, H)
    if (!t.gen) {
      const own = text(t.look, 'cut') ? frames(t.id + CUT, at - value(t.look, 'cutFrom', at)) : undefined
      // Without its mask yet, the whole picture would flash up.
      if (text(t.look, 'cut') && !own && data.library.has(text(t.look, 'cut'))) return
      return this.paint(ctx, frame!, t.look, at, box, alpha, false, own)
    }
    if (t.gen === 'sound') {
      const made = this.scratch('sound', box.w, box.h)
      visualize(made, this.heard, ms, text(t.look, 'sound', 'spectrum'), { color: text(t.look, 'fill'), back: text(t.look, 'fill2') }, this.paused ? undefined : t)
      return this.paint(ctx, { image: made.canvas, w: made.canvas.width, h: made.canvas.height }, t.look, at, box, alpha)
    }
    const drawn = this.shape(t.gen, t.look, box.w, box.h, at, H)
    this.paint(ctx, drawn, t.look, at, { ...box, w: drawn.w, h: drawn.h }, alpha)
  }
  render(ctx: Ctx, seq: Sequence, data: Layers, ms: number, frames: Frames, extra?: { before?: () => void; after?: () => void; heard?: Heard; paused?: boolean }) {
    this.heard = extra?.heard ?? SILENCE
    this.paused = !!extra?.paused
    const { width: W, height: H } = ctx.canvas
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
    ctx.fillStyle = '#000'
    ctx.fillRect(0, 0, W, H)
    extra?.before?.()
    if (primaryVisible(data) && seq.clips.length) this.primary(ctx, seq, ms, frames)
    if (data.blur) this.master(ctx, { v: { blur: Math.min(100, (data.blur / 540) * 625) } }, ms)
    const shown = drawOrder(data, ms)
    for (let i = 0; i < shown.length; i++) {
      const t = shown[i],
        above = shown[i + 1]
      const matte = above && text(t.look, 'matte')
      if (matte) {
        const hold = this.scratch('matte', W, H),
          cut = this.scratch('matte-cut', W, H)
        this.layer(hold, data, t, ms, frames)
        this.layer(cut, data, above, ms, frames)
        if (matte === 'alpha') {
          hold.globalCompositeOperation = 'destination-in'
          hold.drawImage(cut.canvas, 0, 0)
          ctx.drawImage(hold.canvas, 0, 0)
        } else {
          const out = this.effect(hold.canvas, W, H, { ...plain(), cut: cut.canvas, cutInvert: matte === 'luma-invert' })
          if (out) ctx.drawImage(out, 0, 0)
        }
        i++
      } else this.layer(ctx, data, t, ms, frames)
    }
    const c = data.color ?? neutralColor()
    if (c.brightness !== 1 || c.contrast !== 1 || c.saturation !== 1)
      this.master(ctx, { v: { brightness: c.brightness * 100, contrast: c.contrast * 100, saturation: c.saturation * 100 } }, ms)
    if (data.master) this.master(ctx, data.master, ms)
    if (data.visual !== 'off') visualize(ctx, this.heard, ms, data.visual, {}, this.paused ? undefined : this)
    extra?.after?.()
    if (captionsVisible(data))
      for (const cue of seq.cues)
        if (cue.startMs <= ms && ms < cue.endMs && !data.hidden.includes(cue.id)) drawText(ctx, cue, ms, data.karaoke)
  }
  private master(ctx: Ctx, look: Look, ms: number) {
    const px = this.pixels(look, ms)
    if (!px) return
    const { width: W, height: H } = ctx.canvas
    const out = this.effect(ctx.canvas, W, H, px)
    if (out) ctx.drawImage(out, 0, 0)
  }
  close() {
    this.fx?.close()
    this.pool.clear()
    this.made.clear()
  }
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
export const isPicture = (data: Layers, t: Layer) => !!t.gen || data.library.get(t.assetId)?.kind === 'overlay'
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
function blend(
  ctx: Ctx, a: HTMLCanvasElement, b: HTMLCanvasElement, kind: string, u: number,
  soften: (image: HTMLCanvasElement, w: number, h: number, amount: number) => CanvasImageSource,
) {
  const { width: W, height: H } = ctx.canvas
  const e = ease(u, 'smooth')
  const at = (image: CanvasImageSource, x = 0, y = 0, alpha = 1) => {
    ctx.save()
    ctx.globalAlpha = alpha
    ctx.drawImage(image, x, y, W, H)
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
