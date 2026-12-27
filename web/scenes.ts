export type Point = { x: number; y: number }
export type Key = {
  id: string
  panelId: string
  atMs: number
  centerX: number
  centerY: number
  scale: number
  holdMs: number
  easing: string
}
export interface Scene {
  id: string
  url: string
  polygon: Point[]
  cropShape: string
  durationMs: number
  layout: string
  blurBackground: boolean
  blurRadius: number
  shadow: boolean
  narration: string
  keys: Key[]
}
function bounds(p: Point[]) {
  const xs = p.map((q) => q.x),
    ys = p.map((q) => q.y)
  const x = Math.min(...xs),
    y = Math.min(...ys)
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }
}
function ease(t: number, kind: string) {
  return kind === 'linear' ? t : kind === 'ease-out' ? 1 - (1 - t) ** 2 : t * t * (3 - 2 * t)
}
function focus(scene: Scene, ms: number) {
  const keys = scene.keys
  if (!keys.length) return
  const i = keys.findIndex((k) => ms < k.atMs)
  if (i < 0) return keys[keys.length - 1]
  if (i === 0) return keys[0]
  const a = keys[i - 1],
    b = keys[i],
    start = Math.min(a.atMs + a.holdMs, b.atMs - 1)
  const u = ease(Math.max(0, (ms - start) / (b.atMs - start)), a.easing)
  return {
    centerX: a.centerX + u * (b.centerX - a.centerX),
    centerY: a.centerY + u * (b.centerY - a.centerY),
    scale: a.scale + u * (b.scale - a.scale),
  }
}
export class SceneRenderer {
  private image?: ImageBitmap
  private previous?: ImageBitmap
  private current?: Scene
  private bg = document.createElement('canvas')
  constructor(private files: Map<string, File>) {}
  private async load(url: string) {
    const file = this.files.get(url)
    if (!file) throw Error('Missing page image.')
    return createImageBitmap(file)
  }
  async draw(ctx: CanvasRenderingContext2D, scene: Scene, ms: number, prior?: Scene) {
    const { width: w, height: h } = ctx.canvas
    const rect = bounds(scene.polygon)
    const changed = this.current !== scene
    if (changed) {
      this.previous?.close()
      this.previous = undefined
      if (this.current?.url !== scene.url) {
        if (scene.layout === 'scroll' && prior && prior.url !== scene.url) {
          if (this.current === prior) this.previous = this.image
          else {
            this.image?.close()
            this.previous = await this.load(prior.url)
          }
        } else this.image?.close()
        this.image = await this.load(scene.url)
      }
      this.current = scene
    }
    const image = this.image!,
      iw = image.width,
      ih = image.height
    let sx = rect.x * iw,
      sy = rect.y * ih,
      sw = rect.w * iw,
      sh = rect.h * ih
    if (!sw || !sh) throw Error('Panel has an empty crop.')
    const key = focus(scene, ms)
    if (scene.layout === 'scroll') {
      const scale = (w / iw) * (key?.scale ?? 1),
        ph = ih * scale
      const last = prior ? bounds(prior.polygon) : rect
      const prevH = this.previous ? (this.previous.height * w) / this.previous.width : 0
      const from = (last.y + last.h / 2) * (prevH || ph) - prevH
      const to = (rect.y + rect.h / 2) * ph
      const y = key ? key.centerY * ph : from + (to - from) * ease(ms / scene.durationMs, 'ease-in-out')
      const offset = Math.max(-prevH, Math.min(Math.max(0, ph - h), y - h / 2))
      if (this.previous) ctx.drawImage(this.previous, 0, -prevH - offset, w, prevH)
      ctx.drawImage(image, w / 2 - (key?.centerX ?? 0.5) * iw * scale, -offset, iw * scale, ph)
      return
    }
    if (['square', 'circle'].includes(scene.cropShape)) {
      const side = Math.min(sw, sh)
      sx += (sw - side) / 2
      sy += (sh - side) / 2
      sw = sh = side
    }
    if (scene.blurBackground) {
      if (changed) {
        const bg = this.bg
        bg.width = Math.min(480, w)
        bg.height = Math.round((h * bg.width) / w)
        const c = bg.getContext('2d')!
        const scale = 1.24 * Math.max(bg.width / sw, bg.height / sh)
        c.filter = 'blur(' + Math.min(24, (scene.blurRadius * bg.width) / w) + 'px)'
        c.drawImage(
          image,
          sx,
          sy,
          sw,
          sh,
          (bg.width - sw * scale) / 2,
          (bg.height - sh * scale) / 2,
          sw * scale,
          sh * scale,
        )
      }
      ctx.save()
      ctx.globalAlpha = 0.8
      ctx.drawImage(this.bg, 0, 0, w, h)
      ctx.restore()
    }
    const scale =
      Math.min((w * (scene.layout === 'free' ? 0.96 : 0.84)) / sw, (h * 0.82) / sh) * (key?.scale ?? 1)
    const dw = sw * scale,
      dh = sh * scale
    const x = w / 2 - (key ? key.centerX * iw - sx : sw / 2) * scale
    const y = h / 2 - (key ? key.centerY * ih - sy : sh / 2) * scale
    const shape = new Path2D()
    if (scene.cropShape === 'circle') shape.arc(x + dw / 2, y + dh / 2, dw / 2, 0, Math.PI * 2)
    else if (scene.cropShape === 'polygon') {
      for (const p of scene.polygon) shape.lineTo(x + (p.x * iw - sx) * scale, y + (p.y * ih - sy) * scale)
      shape.closePath()
    } else shape.rect(x, y, dw, dh)
    ctx.save()
    if (scene.shadow) {
      ctx.shadowColor = '#000c'
      ctx.shadowBlur = Math.max(6, w * 0.014)
      ctx.shadowOffsetY = h * 0.01
      ctx.fillStyle = '#000'
      ctx.fill(shape)
      ctx.shadowColor = 'transparent'
    }
    ctx.clip(shape)
    ctx.drawImage(image, sx, sy, sw, sh, x, y, dw, dh)
    ctx.restore()
  }
  close() {
    this.previous?.close()
    this.image?.close()
  }
}
