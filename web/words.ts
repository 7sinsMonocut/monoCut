// Text that is a layer: it lies between other pictures, follows a parent, and takes masks and effects.
// It is drawn by the same code as captions and titles.
import { reach } from './animator'
import { layerEnd, type Layer } from './layers'
import { PROPS, text, value, type Look } from './look'
import type { TextCue } from './project'
import { drawText, textSize } from './text'

/** The layer already takes care of these. */
const PLACE = new Set([...Object.keys(PROPS).filter((n) => ['transform', 'fade', 'moves'].includes(PROPS[n].group)), 'x', 'y'])
const bare = new WeakMap<Look, Look>()
function lettersOf(look: Look | undefined): Look {
  if (!look) return {}
  let out = bare.get(look)
  if (!out) {
    const keep = <T,>(all: Record<string, T> | undefined) => Object.fromEntries(Object.entries(all ?? {}).filter(([n]) => !PLACE.has(n)))
    const { enter: _a, leave: _b, loop: _c, ...s } = look.s ?? {}
    bare.set(look, (out = { v: keep(look.v), k: keep(look.k), s, ...(look.a && { a: look.a }) }))
  }
  return out
}
/** The text of a layer as a title. `at` is the layer's own time, where its keys live. */
export function cueOf(t: Layer, at: number): TextCue {
  const s = t.look?.s ?? {}
  return {
    id: t.id, text: s.words || 'Text', startMs: t.start, endMs: layerEnd(t), kind: 'title', fontSize: value(t.look, 'size', at), fontFamily: s.face || 'sans-serif',
    positionX: 50, positionY: 50, maxWidth: value(t.look, 'wide', at) || 1e5, alignment: (s.align || 'center') as 'center', color: s.fill || '#ffffff', outline: s.outlined === '1', background: s.boxed === '1',
    look: lettersOf(t.look),
  }
}
export function wordsSize(t: Layer, at: number, W: number, H: number) {
  const { w, h } = textSize(cueOf(t, at), W, H)
  return { w, h }
}
/** Room around the letters for outlines, shadows and letters that fly in, in letter heights. */
const room = (look: Look | undefined | null) => Math.min(20, reach(look?.a)) + (text(look, 'anim') || text(look, 'animLoop') ? 3 : 0.4 + value(look, 'outlineW', 0) / 100 + (value(look, 'shadow', 0) + value(look, 'textGlow', 0)) / 60 + (text(look, 'boxed') ? value(look, 'boxPad', 0) / 100 : 0))
/** Draw it `k` times as large as in a frame of W by H. `canvas` gives a clean one of the asked size. */
export function drawWords(canvas: (w: number, h: number) => CanvasRenderingContext2D, t: Layer, at: number, ms: number, W: number, H: number, k: number) {
  const cue = cueOf(t, at),
    sheet = { width: W * k, height: H * k },
    { w, h, size } = textSize(cue, sheet.width, sheet.height),
    pad = Math.ceil(size * room(t.look)),
    ctx = canvas(Math.min(8192, w + pad * 2), Math.min(8192, h + pad * 2))
  // Letters are timed by the timeline, like titles, and keys by the clock of the layer.
  const by = at - (ms - t.start)
  drawText(ctx, { ...cue, look: by ? shifted(cue.look!, by) : cue.look }, ms, false, sheet, by)
  return { image: ctx.canvas, w: ctx.canvas.width, h: ctx.canvas.height, pad }
}
function shifted(look: Look, by: number): Look {
  return look.k && by ? { ...look, k: Object.fromEntries(Object.entries(look.k).map(([n, keys]) => [n, keys.map((q) => ({ ...q, t: q.t - by }))])) } : look
}
