// Faces that speak: a drawn mouth, and pictures that change with the mouth and the eyes.
// Everything follows the settings `mouthOpen`, `mouthWide` and `blink`, so lip sync, keyframes,
// a webcam or a puppet all drive a face in the same way.
import type { Layers, Layer } from './layers'
import { rgb, text, value, type Look } from './look'
import { vowel } from './vowels'

/** Slots of a talking picture. The layer's own picture is the closed mouth with open eyes. */
export const POSES: [string, string][] = [
  ['poseA', 'A: wide open'], ['poseI', 'I: teeth'], ['poseU', 'U: small round'], ['poseE', 'E: half open'], ['poseO', 'O: round'],
  ['poseB', 'Eyes closed'], ['poseBA', 'Eyes closed, talking'],
]
/** When a shape has no picture, the most similar one that has. */
const NEXT: Record<string, string> = { A: 'AEOIU', E: 'EAIOU', I: 'IEAUO', O: 'OAUEI', U: 'UOEAI' }
export const hasPoses = (look: Look | null | undefined) => POSES.some(([n]) => look?.s?.[n])
export const isLively = (look: Look | null | undefined) => !!look?.s?.lively

const noise = (n: number) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453
  return x - Math.floor(x)
}
/** Eyes that blink by themselves every two to six seconds, the same in preview and export. */
export function eyelid(look: Look | null | undefined, t: number, ms: number, seed = 0) {
  const set = value(look, 'blink', t)
  if (!isLively(look) || look?.k?.blink?.length) return set
  const cell = Math.floor(ms / 3600),
    at = (noise(cell + seed) * 0.6 + 0.2) * 3600,
    since = ms - cell * 3600 - at,
    // Now and then twice in a row.
    again = noise(cell * 7 + seed) > 0.8 ? since - 260 : since
  const shut = (d: number) => (d < 0 || d > 190 ? 0 : d < 60 ? d / 60 : d < 100 ? 1 : 1 - (d - 100) / 90)
  return Math.max(set, 100 * Math.max(shut(since), shut(again)))
}
const seedOf = (id: string) => [...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 9973, 7)
/** The picture that fits the mouth and the eyes right now. */
export function poseOf(data: Layers, t: Layer, at: number, ms: number) {
  const look = t.look
  if (!hasPoses(look)) return
  const shape = vowel(value(look, 'mouthOpen', at) / 100, value(look, 'mouthWide', at) / 100),
    shut = eyelid(look, at, ms, seedOf(t.id)) > 50,
    get = (name: string) => data.library.get(text(look, name))?.image
  const image = (shut ? (shape && get('poseBA')) || get('poseB') : undefined) ?? (shape ? [...NEXT[shape]].map((s) => get('pose' + s)).find(Boolean) : undefined)
  return image && { image, w: image.width, h: image.height }
}
/** Small movements of something alive, as shares of its height and degrees. */
export function idle(t: Layer, at: number, ms: number) {
  // A drawn character breathes and hops with its own body.
  if (t.gen === 'doll') return
  const hop = value(t.look, 'hop', at) / 100,
    breath = value(t.look, 'breath', at) / 100
  if (!hop && !breath) return
  const s = ms / 1000,
    seed = seedOf(t.id)
  return {
    up: hop * 0.05 * Math.min(1, value(t.look, 'mouthOpen', at) / 60) + breath * 0.008 * Math.sin(s * 1.9 + seed),
    turn: breath * (0.9 * Math.sin(s * 0.8 + seed) + 0.5 * Math.sin(s * 1.37 + seed * 2)),
    tall: 1 + breath * 0.008 * Math.sin(s * 1.9 + seed),
  }
}

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
export const MOUTHS: [string, string][] = [['', 'Anime'], ['bold', 'Cartoon with teeth'], ['flat', 'Simple shape'], ['lips', 'Painted lips']]
/** Draws into the box 0, 0, w, h. */
export function drawMouth(ctx: Ctx, w: number, h: number, look: Look | null | undefined, t: number, frameH: number) {
  const open = value(look, 'mouthOpen', t) / 100,
    wide = value(look, 'mouthWide', t) / 100,
    smile = value(look, 'smile', t) / 100,
    kind = text(look, 'mouth'),
    line = Math.max(1, (value(look, 'strokeW', t) / 540) * frameH),
    ink = text(look, 'strokeColor', '#3a1d1d'),
    skin = text(look, 'fill2'),
    cx = w / 2,
    cy = h * 0.42
  if (skin) {
    // Skin over the mouth of the picture underneath, soft at its edge.
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1),
      c = rgb(skin).map((v) => Math.round(v * 255)).join()
    g.addColorStop(0, `rgb(${c})`)
    g.addColorStop(0.72, `rgb(${c})`)
    g.addColorStop(1, `rgba(${c},0)`)
    ctx.save()
    ctx.translate(w / 2, h / 2)
    ctx.scale(w / 2, h / 2)
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.arc(0, 0, 1, 0, 7)
    ctx.fill()
    ctx.restore()
  }
  const half = w * (0.27 + (wide > 0 ? 0.08 * wide : 0.13 * wide) - 0.02 * open),
    drop = h * 0.5 * open,
    lift = h * 0.1 * smile
  ctx.lineCap = ctx.lineJoin = 'round'
  ctx.lineWidth = line
  ctx.strokeStyle = ink
  if (open < 0.07) {
    ctx.beginPath()
    ctx.moveTo(cx - half, cy - lift * 0.6)
    ctx.quadraticCurveTo(cx, cy + lift * 1.6, cx + half, cy - lift * 0.6)
    if (kind === 'lips') {
      ctx.lineWidth = line * 2.6
      ctx.strokeStyle = text(look, 'fill', '#c4475a')
    }
    ctx.stroke()
    return
  }
  // Rounded shapes are as tall as they are wide; spread ones have a flat top.
  const round = Math.max(0, -wide),
    rise = drop * (0.16 + 0.34 * round) - lift * 0.4,
    shape = new Path2D()
  shape.moveTo(cx - half, cy - lift * 0.5)
  shape.bezierCurveTo(cx - half * 0.72, cy - rise - lift * 0.2, cx + half * 0.72, cy - rise - lift * 0.2, cx + half, cy - lift * 0.5)
  shape.bezierCurveTo(cx + half * (0.9 + 0.2 * round), cy + drop * 1.15 + lift * 0.4, cx - half * (0.9 + 0.2 * round), cy + drop * 1.15 + lift * 0.4, cx - half, cy - lift * 0.5)
  shape.closePath()
  const bottom = cy + drop * 0.86 + lift * 0.3
  ctx.fillStyle = kind === 'flat' ? ink : '#6d1f2a'
  ctx.fill(shape)
  if (kind === 'flat') return
  ctx.save()
  ctx.clip(shape)
  ctx.fillStyle = '#e0717f'
  ctx.beginPath()
  ctx.ellipse(cx, bottom + drop * 0.12, half * 0.72, Math.max(drop * 0.42, 0.1), 0, 0, 7)
  ctx.fill()
  if (kind === 'bold' || kind === 'lips' || wide > 0.45) {
    ctx.fillStyle = '#fffaf4'
    const teeth = kind ? drop * 0.27 + line : drop * 0.16
    ctx.fillRect(cx - half, cy - rise - drop * 0.2, half * 2, rise * 0.75 + drop * 0.2 + teeth)
  }
  ctx.restore()
  if (kind === 'lips') {
    ctx.lineWidth = line * 2.6
    ctx.strokeStyle = text(look, 'fill', '#c4475a')
  }
  ctx.stroke(shape)
}
