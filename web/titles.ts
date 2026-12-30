// Ready text styles. To add one, write one entry in STYLES: its card shows the real thing.
import { emit, toast } from './bus'
import { BUNDLED, bundled } from './fonts'
import { liveCard } from './gallery'
import { value, type Look } from './look'
import { monitorTime } from './monitor'
import type { TextCue } from './project'
import { shade } from './shade'
import { stackAt } from './stylize'
import { CueTarget, target } from './target'
import { drawText } from './text'

export interface TextStyle {
  name: string
  group: 'Titles' | 'Comic and anime' | 'Light and screen' | 'Names and places' | 'Captions'
  about?: string
  /** A font that comes with the editor, instead of `fontFamily`. */
  font?: keyof typeof BUNDLED
  sample?: string
  cue: Partial<TextCue>
  look: Look
}
const title = (name: string, group: TextStyle['group'], cue: Partial<TextCue>, look: Look, more: Partial<TextStyle> = {}): TextStyle => ({ name, group, cue: { kind: 'title', outline: false, ...cue }, look, ...more })
export const STYLES: TextStyle[] = [
  title('Clean title', 'Titles', { fontSize: 64 }, { s: { weight: '700', anim: 'fade' } }),
  title('Big and bold', 'Titles', { fontSize: 92 }, { v: { spacing: -2 }, s: { weight: '900', upper: '1', anim: 'pop' } }),
  title('Wide caps', 'Titles', { fontSize: 38 }, { v: { spacing: 34 }, s: { weight: '500', upper: '1', anim: 'fade' } }),
  title('Cinema', 'Titles', { fontSize: 46 }, { v: { spacing: 42, animIn: 1800, animOut: 900, animStep: 4 }, s: { weight: '300', upper: '1', anim: 'letters-close' } }, { font: 'narrow-light', about: 'Letters drift together' }),
  title('Poster', 'Titles', { fontSize: 120 }, { v: { leading: 95, animIn: 700 }, s: { weight: '400', upper: '1', anim: 'lines-rise' } }, { font: 'poster' }),
  title('Elegant', 'Titles', { fontSize: 66 }, { v: { animIn: 1300, animStep: 25 }, s: { weight: '600', anim: 'letters-focus' } }, { font: 'elegant', about: 'Letters become sharp one by one' }),
  title('Serif quote', 'Titles', { fontSize: 50, fontFamily: 'serif', maxWidth: 70 }, { v: { leading: 140 }, s: { weight: '400', italic: '1', anim: 'words' } }),
  title('Signature', 'Titles', { fontSize: 72 }, { v: { animIn: 1200, animStep: 60 }, s: { weight: '400', anim: 'letters-fade' } }, { font: 'brush' }),
  title('Soft and round', 'Titles', { fontSize: 76, color: '#fff3e2' }, { v: { shadow: 35, animIn: 800 }, s: { weight: '600', anim: 'letters-pop' } }, { font: 'rounded' }),
  title('Two colors', 'Titles', { fontSize: 84, color: '#7ee8fa' }, { v: { animIn: 700 }, s: { weight: '700', fill2: '#8f5bff', anim: 'letters-rise' } }, { font: 'poppins' }),
  title('Gold', 'Titles', { fontSize: 78, color: '#fff4c9' }, { v: { spacing: 6, animIn: 1200, fxShadeFar: 0.5, fxShadeSoft: 0.5, fxShadePower: 85 }, s: { weight: '600', upper: '1', fill2: '#b07a1e', anim: 'letters-focus', animLoop: 'shine', fx: 'shade' } }, { font: 'elegant', about: 'With a shine that runs through' }),
  title('Typewriter', 'Titles', { fontSize: 44, fontFamily: 'monospace' }, { v: { animIn: 1500 }, s: { weight: '500', anim: 'type' } }),
  title('Glow', 'Titles', { fontSize: 72 }, { v: { textGlow: 60 }, s: { weight: '700', anim: 'zoom' } }),
  title('Lyrics in the air', 'Titles', { fontSize: 62 }, { v: { spacing: 4, leading: 135, animIn: 1500, animOut: 1100, animStep: 35, animLoopMs: 5200, fxAuraReach: 5, fxAuraPower: 75, fxAuraPulse: 0 }, s: { weight: '400', anim: 'letters-float', animOrder: 'chance', animLoop: 'drift', fx: 'aura', fxAuraInk: '#a9c8ff' } }, { font: 'elegant', about: 'Letters float in and never quite stand still' }),
  title('Moonlit', 'Titles', { fontSize: 88, color: '#ffffff' }, { v: { spacing: 10, animIn: 1600, fxAuraReach: 7, fxAuraPower: 90, fxAuraPulse: 30, fxSweepPower: 90, fxSweepSpeed: 60 }, s: { weight: '600', fill2: '#8fb2ff', anim: 'letters-focus', animOrder: 'middle', fx: 'sweep,aura', fxAuraInk: '#5f8cff' } }, { font: 'elegant', about: 'Silver letters with passing light' }),
  title('Beat word', 'Titles', { fontSize: 190 }, { v: { spacing: 2, animIn: 260, animOut: 160, animLoopMs: 706, fxGhostsPower: 55, fxGhostsFar: 5 }, s: { weight: '400', upper: '1', anim: 'words-flash', animLoop: 'beat', fx: 'ghosts' } }, { font: 'poster', about: 'One word that hits on the beat. Set "One round" to the length of a beat.' }),

  title('Anime title', 'Comic and anime', { fontSize: 100, color: '#fff27a' }, { v: { spacing: 2, animIn: 600, animStep: 20, fxOutlineWidth: 0.9, fxShadeFar: 1, fxShadeSoft: 0, fxShadePower: 100 }, s: { weight: '700', italic: '1', fill2: '#ff5a36', anim: 'letters-stamp', fx: 'outline,shade', fxOutlineInk: '#ffffff', fxShadeInk: '#24105c' } }, { font: 'poppins', about: 'Fire colors, white edge and a hard shadow' }),
  title('Comic shout', 'Comic and anime', { fontSize: 118, color: '#ffd400', outline: true }, { v: { outlineW: 16, rotation: -5, spacing: 3, animIn: 500, fxShadeFar: 1.1, fxShadeSoft: 0, fxShadePower: 100 }, s: { upper: '1', weight: '400', outlineColor: '#111111', anim: 'letters-pop', fx: 'shade', fxShadeInk: '#e3262f' } }, { font: 'comic', sample: 'Bam!' }),
  title('Manga sound', 'Comic and anime', { fontSize: 130, color: '#ffffff', outline: true }, { v: { outlineW: 24, rotation: -9, animIn: 250, animAmt: 150, animLoopMs: 1300 }, s: { upper: '1', weight: '400', outlineColor: '#000000', anim: 'letters-stamp', animLoop: 'tremble' } }, { font: 'comic', sample: 'Doom', about: 'Hits the page and keeps trembling' }),
  title('Sticker', 'Comic and anime', { fontSize: 84, color: '#ff5f8f' }, { v: { rotation: -4, animIn: 500, fxOutlineWidth: 1.4, fxShadeFar: 0.7, fxShadeSoft: 0.8, fxShadePower: 55 }, s: { weight: '600', anim: 'words-pop', fx: 'outline,shade', fxOutlineInk: '#ffffff' } }, { font: 'rounded' }),
  title('Thin lyrics', 'Comic and anime', { fontSize: 46 }, { v: { animIn: 1200 }, s: { weight: '400', anim: 'words' } }, { font: 'thin-hand', about: 'Quiet handwriting, word by word' }),
  title('Red thread', 'Comic and anime', { fontSize: 78, color: '#ff4356' }, { v: { rotation: -3, animIn: 1600, animStep: 55, fxAuraReach: 3.5, fxAuraPower: 80 }, s: { weight: '400', anim: 'letters-fade', animLoop: 'drift', fx: 'aura', fxAuraInk: '#ff2a44' } }, { font: 'brush', about: 'Written in one red line' }),
  title('Paper animation', 'Comic and anime', { fontSize: 74 }, { v: { animIn: 600 }, s: { weight: '600', anim: 'letters-fade', animLoop: 'hand' } }, { font: 'handwriting', about: 'As if redrawn for every frame' }),
  title('Horror', 'Comic and anime', { fontSize: 90, color: '#d4121f' }, { v: { animIn: 1600, shadow: 80 }, s: { weight: '600', anim: 'letters-focus', animLoop: 'tremble', animOrder: 'chance' } }, { font: 'handwriting' }),

  title('Neon sign', 'Light and screen', { fontSize: 84, color: '#fff0fb' }, { v: { animIn: 1400, fxAuraReach: 4.5, fxAuraPower: 170, fxAuraPulse: 20 }, s: { weight: '400', anim: 'letters-neon', animLoop: 'flicker', animOrder: 'chance', fx: 'aura', fxAuraInk: '#ff2fb3' } }, { font: 'brush', about: 'Flickers on, and one letter has a bad contact' }),
  title('Broken signal', 'Light and screen', { fontSize: 88 }, { v: { animIn: 700, fxBlocksPower: 14 }, s: { weight: '700', upper: '1', anim: 'letters-glitch', fx: 'blocks' } }, { font: 'poppins' }),
  title('Terminal', 'Light and screen', { fontSize: 42, fontFamily: 'monospace', color: '#5dff9b', alignment: 'left', positionX: 10 }, { v: { animIn: 1400, animStep: 45, textGlow: 35 }, s: { weight: '500', anim: 'letters-decode' } }, { about: 'Random signs become the text' }),
  title('Video tape', 'Light and screen', { fontSize: 70 }, { v: { spacing: 8, fxTapePower: 60, fxTapeNoise_: 0 }, s: { weight: '600', upper: '1', anim: 'fade', fx: 'tape' } }, { font: 'narrow' }),
  title('Sunset', 'Light and screen', { fontSize: 120, color: '#ffe36e', outline: true }, { v: { outlineW: 5, spacing: 4, animIn: 700, fxShadeFar: 1.2, fxShadeSoft: 0, fxShadePower: 100 }, s: { weight: '400', upper: '1', fill2: '#ff2e88', outlineColor: '#ffffff', anim: 'letters-rise', fx: 'shade', fxShadeInk: '#3a1fa8' } }, { font: 'poster', about: 'Like the eighties' }),
  title('Rainbow', 'Light and screen', { fontSize: 80 }, { v: { animIn: 600, animLoopMs: 2600 }, s: { weight: '600', anim: 'letters-bounce', animLoop: 'rainbow' } }, { font: 'rounded' }),

  title('Name strip', 'Names and places', { fontSize: 34, positionX: 8, positionY: 78, alignment: 'left', background: true }, { v: { boxPad: 34, boxRadius: 12, boxOpacity: 88 }, s: { weight: '600', anim: 'slide-right' } }, { sample: 'Name' }),
  title('News strip', 'Names and places', { fontSize: 36, positionX: 7, positionY: 82, alignment: 'left', background: true }, { v: { boxPad: 40, boxOpacity: 100, leading: 150 }, s: { weight: '700', upper: '1', boxColor: '#c8102e', enter: 'left', leave: 'left' } }, { font: 'poppins', sample: 'Live' }),
  title('Place and time', 'Names and places', { fontSize: 36, positionX: 8, positionY: 14, alignment: 'left' }, { v: { spacing: 18, animIn: 1400 }, s: { weight: '600', upper: '1', anim: 'type' } }, { font: 'narrow', sample: 'Tokyo', about: 'For documentaries' }),
  title('Chapter', 'Names and places', { fontSize: 54, positionY: 50 }, { v: { spacing: 10, leading: 150, animIn: 1000 }, s: { weight: '600', anim: 'lines-cross' } }, { font: 'elegant', sample: 'Part one' }),

  { name: 'Caption', group: 'Captions', cue: { kind: 'subtitle', fontSize: 32 }, look: { s: { weight: '600' } } },
  { name: 'Boxed caption', group: 'Captions', cue: { kind: 'subtitle', fontSize: 30, background: true, outline: false }, look: { v: { boxPad: 26, boxRadius: 20 }, s: { weight: '600' } } },
  { name: 'Short-video caption', group: 'Captions', cue: { kind: 'subtitle', fontSize: 54, positionY: 70, maxWidth: 80 }, look: { v: { outlineW: 22 }, s: { weight: '900', upper: '1', anim: 'pop' } } },
  { name: 'Yellow words', group: 'Captions', font: 'poppins', about: 'Each word jumps in', cue: { kind: 'subtitle', fontSize: 50, positionY: 72, maxWidth: 80, color: '#ffe14a' }, look: { v: { outlineW: 20, animIn: 600, animOut: 0 }, s: { weight: '700', upper: '1', anim: 'words-pop' } } },
  { name: 'Quiet caption', group: 'Captions', cue: { kind: 'subtitle', fontSize: 27, positionY: 88, outline: false }, look: { v: { shadow: 60 }, s: { weight: '400', italic: '1', anim: 'fade' } } },
]
const base = (s: TextStyle): TextCue => ({
  id: 'cue-' + crypto.randomUUID(), text: s.cue.kind === 'title' ? 'Your title' : 'Your caption', startMs: 0, endMs: 4000, kind: 'title',
  fontSize: 32, fontFamily: 'sans-serif', positionX: 50, positionY: s.cue.kind === 'title' ? 45 : 84, maxWidth: 90, alignment: 'center', color: '#ffffff',
  outline: true, background: false, ...s.cue, look: structuredClone(s.look),
})
/** A text in one of the ready styles, with its font in the project. */
export async function styled(name: string, text: string, startMs: number, endMs: number, more: Partial<TextCue> = {}): Promise<TextCue> {
  const s = STYLES.find((s) => s.name === name)!, cue = base(s)
  if (s.font) cue.fontFamily = await bundled(s.font)
  return { ...cue, text, startMs: Math.round(startMs), endMs: Math.round(endMs), ...more }
}
async function add(s: TextStyle) {
  const cue = base(s)
  if (s.font) cue.fontFamily = await bundled(s.font)
  const t = target()
  // With text selected, a style card restyles it instead.
  if (t instanceof CueTarget) {
    if (t.locked) return emit('error', 'This item is locked. Unlock it to edit.')
    const { id, text, startMs, endMs, positionX, positionY } = t.cue
    emit('cue', { cue: { ...cue, id, text, startMs, endMs, positionX, positionY } })
    return toast(s.name + ' applied')
  }
  cue.startMs = Math.round(monitorTime())
  cue.endMs = cue.startMs + 4000
  emit('cue', { cue })
}
const loaded = new Map<string, Promise<unknown>>()
/** The cards use the bundled fonts without putting them into the project. */
function face(id: string) {
  if (!loaded.has(id)) loaded.set(id, new FontFace('card-' + id, `url(${BUNDLED[id].data})`).load().then((f) => document.fonts.add(f)))
  return loaded.get(id)!
}
/** Draw text with its stacked effects into a card. */
export function textArt(cue: TextCue) {
  let own: HTMLCanvasElement | undefined
  return (ctx: CanvasRenderingContext2D, ms: number) => {
    const { width, height } = ctx.canvas,
      stack = stackAt(cue.look, (n) => value(cue.look, n, ms))
    if (!stack) return drawText(ctx, cue, ms, false)
    own ??= Object.assign(document.createElement('canvas'), { width, height })
    const c = own.getContext('2d')!
    c.clearRect(0, 0, width, height)
    drawText(c, cue, ms, false)
    ctx.drawImage(shade().effects(own, stack, height / 100, ms / 1000) ?? own, 0, 0)
  }
}
export function styleCard(s: TextStyle) {
  const cue = { ...base(s), id: 'card-' + s.name, text: s.sample ?? 'Title', startMs: 0, endMs: 3000, positionX: 50, positionY: 50, alignment: 'center' as const, maxWidth: 100 }
  // Large enough to read in a small card.
  cue.fontSize = Math.round(Math.max(110, Math.min(190, cue.fontSize * 1.75)) * ((s.look.v?.spacing ?? 0) > 15 ? 0.7 : 1) * Math.min(1, 6 / cue.text.length))
  if (s.font) cue.fontFamily = 'card-' + s.font
  const draw = textArt(cue),
    c = liveCard(s.name, s.about ?? '', (ctx, seconds) => {
      ctx.fillStyle = '#3a4152'
      ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height)
      // The still picture shows the finished text, the pointer plays it from the start.
      draw(ctx, seconds === 4 ? 1950 : ((seconds - 4) * 1000) % 3000)
    }, () => add(s).catch((e) => emit('error', String(e?.message ?? e))))
  if (s.font) void face(s.font).then(() => (c as unknown as { show: () => void }).show())
  return c
}
