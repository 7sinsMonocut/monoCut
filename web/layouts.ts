// Arrangements for the song builder. A layout only says how the picture, the sound
// picture and the words are placed; everything it returns is ordinary timeline content.
import { bundled } from './fonts'
import { addFile, layers, STILL_MS, type Layer } from './layers'
import type { Key, Look } from './look'
import type { TextCue } from './project'
import { fontOf } from './text'

export interface Stage {
  art: File
  /** The background is a video. */
  moving: boolean
  width: number
  height: number
  total: number
  title: string
  artist: string
  visual: string
  /** Glow color, or empty to take it from the picture. */
  glow: string
}
export interface Placed {
  clip: Look
  layers: Layer[]
  lyric: (text: string) => Partial<TextCue>
  names: Partial<TextCue>[]
}
export interface Layout {
  name: string
  /** Choices that fit this layout, set when it is picked. */
  choose?: { visual?: string; style?: string; sweep?: boolean }
  place(s: Stage): Promise<Placed>
}
export const layer = (fields: Partial<Layer>): Layer => ({
  id: crypto.randomUUID(), assetId: '', start: 0, from: 0, to: 5000, gain: 0, panel: '', locked: false, muted: false, solo: false, hidden: false,
  lane: 0, x: 50, y: 50, width: 100, opacity: 1, fade: 0, ...fields,
})
/** Slow, never quite repeating movement: two sine waves around `middle`. */
export function wander(total: number, middle: number, reach: number, periods: [number, number], phase = 0): Key[] {
  const step = Math.max(200, Math.ceil(total / 6000)),
    out: Key[] = []
  for (let t = 0; t < total + step; t += step)
    out.push({ t, v: Math.round((middle + reach * (0.45 * Math.sin((t / periods[0]) * 2 * Math.PI + phase) + 0.55 * Math.sin((t / periods[1]) * 2 * Math.PI + phase * 1.7))) * 1000) / 1000, e: 'linear' })
  return out
}
const hsl = (h: number, s: number, l: number) => {
  const f = (n: number) => {
    const k = (n + h / 30) % 12
    return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0')
  }
  return '#' + f(0) + f(8) + f(4)
}
function hueOf(r: number, g: number, b: number) {
  const top = Math.max(r, g, b), d = top - Math.min(r, g, b)
  if (!d) return { h: 0, s: 0, v: top / 255 }
  const h = top === r ? ((g - b) / d + 6) % 6 : top === g ? (b - r) / d + 2 : (r - g) / d + 4
  return { h: h * 60, s: d / top, v: top / 255 }
}
/** Glow, body and outline colors that belong together, from a chosen color or the most vivid part of a picture. */
export async function palette(art: File, glow = '') {
  let h = 197
  if (glow) h = hueOf(parseInt(glow.slice(1, 3), 16), parseInt(glow.slice(3, 5), 16), parseInt(glow.slice(5, 7), 16)).h
  else if (art.type.startsWith('image/')) {
    const image = await createImageBitmap(art, { resizeWidth: 48, resizeHeight: 48 })
    const c = document.createElement('canvas')
    c.width = c.height = 48
    const ctx = c.getContext('2d', { willReadFrequently: true })!
    ctx.drawImage(image, 0, 0)
    image.close()
    const d = ctx.getImageData(0, 0, 48, 48).data, bins = new Float32Array(24)
    for (let i = 0; i < d.length; i += 4) {
      const p = hueOf(d[i], d[i + 1], d[i + 2])
      if (p.s > 0.25 && p.v > 0.2) bins[Math.floor(p.h / 15) % 24] += p.s * p.v
    }
    const best = bins.indexOf(Math.max(...bins))
    // A nearly colorless picture keeps the usual blue.
    if (bins[best] > 40) h = best * 15 + 7
  }
  return { glow: glow || hsl(h, 1, 0.61), body: hsl((h + 45) % 360, 0.6, 0.125), edge: hsl((h + 30) % 360, 0.62, 0.55), flat: hsl(h, 0.36, 0.34) }
}
const pen = document.createElement('canvas').getContext('2d')!
/** Largest whole size up to `size` that keeps the text on one line. */
export function oneLine(text: string, cue: Partial<TextCue>, width: number, height: number) {
  const c = { fontFamily: 'sans-serif', ...cue } as TextCue
  const words = c.look?.s?.upper ? text.toLocaleUpperCase() : text
  let size = c.fontSize
  for (; size > 6; size--) {
    pen.font = fontOf(c, (size * height) / 540)
    const spacing = ((c.look?.v?.spacing ?? 0) / 100) * ((size * height) / 540) * words.length
    if (pen.measureText(words).width + spacing <= (width * c.maxWidth) / 100) break
  }
  return size
}
const soundPicture = (s: Stage, look: Look = {}): Layer[] =>
  s.visual === 'off' ? [] : [layer({
    gen: 'sound', name: 'Sound picture', to: s.total, look: { ...look, s: { sound: s.visual, ...look.s }, v: { ratio: (s.height / s.width) * 100, fadeIn: 700, fadeOut: 1500, ...look.v } },
  })]
const together = (s: Stage) => [s.title, s.artist].filter(Boolean).join('\n')
const fading = (s: Stage): Record<string, number> => (s.moving ? {} : { fadeIn: 700, fadeOut: 1500 })

export const LAYOUTS: Record<string, Layout> = {
  cover: {
    name: 'Full picture',
    choose: { visual: 'arc' },
    async place(s) {
      const wide = s.width > s.height
      return {
        clip: { s: { fit: 'cover' }, v: { brightness: 62, vignette: 35, scale: 106, ...fading(s) } },
        layers: soundPicture(s),
        lyric: () => ({ fontSize: wide ? 40 : 34, positionY: 48 }),
        names: together(s) ? [{ text: together(s), positionY: wide ? 10 : 8, maxWidth: 80 }] : [],
      }
    },
  },
  card: {
    name: 'Cover card on a blurred background',
    choose: { visual: 'arc' },
    async place(s) {
      const wide = s.width > s.height
      if (s.moving) return LAYOUTS.cover.place(s)
      const id = crypto.randomUUID()
      await addFile(layers, s.art, 'overlay', 0, id, true)
      const image = layers.library.get(id)!.image!
      const width = Math.min(wide ? 34 : 62, (((wide ? 62 : 38) * image.width) / image.height) * (s.height / s.width))
      const cover = layer({ assetId: id, to: Math.min(STILL_MS, s.total), lane: 1, x: wide ? 24 : 50, y: wide ? 46 : 27, width, look: { v: { fadeIn: 700, fadeOut: 1500 } }, name: 'Cover' })
      return {
        clip: { s: { fit: 'cover' }, v: { brightness: 45, blur: 45, vignette: 35, scale: 106, ...fading(s) } },
        layers: [...soundPicture(s), cover],
        lyric: () => ({ fontSize: wide ? 40 : 34, positionX: wide ? 69 : 50, positionY: wide ? 46 : 62, maxWidth: wide ? 52 : 84 }),
        names: together(s) ? [{ text: together(s), positionX: wide ? 24 : 50, positionY: wide ? 84 : 49, maxWidth: wide ? 40 : 80 }] : [],
      }
    },
  },
  quiet: {
    name: 'Lofi: small picture on a flat color, handwriting and a thin wave',
    choose: { visual: 'wave', sweep: false },
    async place(s) {
      const wide = s.width > s.height,
        [hand, colors] = await Promise.all([bundled('handwriting'), palette(s.art, s.glow)])
      const shown = wide ? 42 : 38,
        fade = { fadeIn: 1200, fadeOut: 1800 }
      const picture: Layer[] = []
      if (!s.moving) {
        const id = crypto.randomUUID()
        await addFile(layers, s.art, 'overlay', 0, id, true)
        const image = layers.library.get(id)!.image!,
          // At most this wide, and at most `shown` percent of the height.
          width = Math.min(wide ? 52 : 84, ((shown * image.width) / image.height) * (s.height / s.width)),
          tall = (width * image.height) / image.width
        picture.push(
          layer({ gen: 'rect', name: 'Flat color', to: s.total, look: { s: { fill: colors.flat }, v: { ratio: (s.height / s.width) * 100 } } }),
          layer({ gen: 'rect', name: 'Picture frame', to: s.total, lane: 1, y: 42, width: width + 1.2, look: { s: { fill: '#f3ead8' }, v: { ratio: ((tall + 1.2) / (width + 1.2)) * 100, ...fade } } }),
          layer({ assetId: id, name: 'Picture', to: Math.min(STILL_MS, s.total), lane: 2, y: 42, width, look: { v: { saturation: 82, contrast: 94, ...fade } } }),
        )
      }
      const words: Partial<TextCue> = {
        fontFamily: hand, fontSize: wide ? 34 : 30, color: '#f7efe0', positionY: wide ? 76 : 70, maxWidth: 84,
        look: { s: { weight: '600', anim: 'fade' }, v: { shadow: 0, animIn: 350, animOut: 350 } },
      }
      return {
        clip: { s: { fit: 'cover' }, v: { ...(s.moving ? { brightness: 70, saturation: 75 } : {}), ...fading(s) } },
        layers: [
          ...picture,
          ...soundPicture(s, { s: { fill: '#f7efe0' }, v: { ratio: 14, opacity: 75 } }).map((l) => ({ ...l, lane: 3, y: wide ? 87 : 84, width: wide ? 46 : 78 })),
          layer({ gen: 'adjust', name: 'Film grain', to: s.total, lane: 4, look: { v: { grain: 16, vignette: 18 } } }),
        ],
        lyric: () => words,
        names: together(s) ? [{ text: [s.title, s.artist].filter(Boolean).join('  ·  '), fontFamily: hand, fontSize: wide ? 21 : 20, color: '#f7efe0', positionY: wide ? 95 : 93, maxWidth: 84, look: { s: { weight: '600' }, v: { shadow: 0, opacity: 80, fadeIn: 1200 } } }] : [],
      }
    },
  },
  skyline: {
    name: 'Nightcore: lyric bar, 3D glasses colors and skyline',
    choose: { visual: 'skyline', style: 'nightcore', sweep: false },
    async place(s) {
      const { width: w, height: h, total } = s,
        // Everything is sized by the short side, so tall and square videos look related.
        u = Math.min(w, h) / h
      const [rounded, thin, narrow, colors] = await Promise.all([bundled('rounded'), bundled('narrow-light'), bundled('narrow'), palette(s.art, s.glow)])
      const tall = 8.7 * u,
        // Phones cover the very top of tall videos with their own buttons.
        middle = h > w ? 13 : tall / 2
      const line = (y: number, lane: number) =>
        layer({ gen: 'rect', name: 'Bar line', to: total, lane, y, look: { s: { fill: '#ffffff' }, v: { ratio: Math.max(0.1, (Math.max(1.4, h / 700) / w) * 100), opacity: 55 } } })
      const lyric: Partial<TextCue> = {
        fontFamily: rounded, fontSize: Math.round(31 * u), positionX: 50, positionY: Math.round(middle), maxWidth: 94, outline: true,
        look: { s: { weight: '600', anim: 'fade', outlineColor: colors.edge }, v: { outlineW: 14, shadow: 28, animIn: 160, animOut: 160, y: middle - 0.1 * u } },
      }
      const artist: Partial<TextCue> = {
        text: s.artist, fontFamily: thin, fontSize: Math.round(20 * u), positionY: Math.round(100 - 7.6 * u), maxWidth: 80,
        look: { s: { weight: '300', upper: '1' }, v: { spacing: 4, fadeIn: 700, y: 100 - 7.6 * u } },
      }
      const title: Partial<TextCue> = {
        text: s.title, fontFamily: narrow, fontSize: Math.round(25 * u), positionY: Math.round(100 - 3.3 * u), maxWidth: 86,
        look: { s: { weight: '600', upper: '1' }, v: { spacing: 5, fadeIn: 700, y: 100 - 3.3 * u } },
      }
      if (!s.artist) (title.look!.v!.y = 100 - 5.2 * u), (title.positionY = Math.round(100 - 5.2 * u))
      return {
        clip: { s: { fit: 'cover' }, v: { scale: 107, ...fading(s) } },
        layers: [
          ...soundPicture(s, { s: { fill: colors.glow, fill2: colors.body } }),
          layer({
            gen: 'adjust', name: '3D glasses colors', to: total, lane: 1,
            look: { v: { split: 30 }, k: { splitX: wander(total, 0, 22, [3700, 11300]), splitY: wander(total, 0, 20, [4600, 9100], 2) } },
          }),
          layer({ gen: 'adjust', name: 'Lyric bar', to: total, lane: 2, look: { s: { mask: 'rect' }, v: { blur: 30, brightness: 103, maskX: 50, maskW: 120, maskY: middle, maskH: tall } } }),
          layer({ gen: 'rect', name: 'Lyric bar shade', to: total, lane: 3, y: middle, look: { s: { fill: '#ffffff' }, v: { ratio: (tall / 100) * (h / w) * 100, opacity: 13 } } }),
          line(middle + tall / 2, 4),
          ...(h > w ? [line(middle - tall / 2, 5)] : []),
        ],
        lyric: (text) => ({ ...lyric, fontSize: oneLine(text, lyric, w, h) }),
        names: [artist, title].filter((n) => n.text).map((n) => ({ ...n, fontSize: oneLine(n.text!, n, w, h) })),
      }
    },
  },
}
