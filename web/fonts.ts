// Open fonts that come with the editor. One is copied into a project as a normal
// font file the first time it is used, so saved projects look the same anywhere.
import bangers from './fonts/bangers-latin-400-normal.woff2?inline'
import barlowLight from './fonts/barlow-condensed-latin-300-normal.woff2?inline'
import barlow from './fonts/barlow-condensed-latin-600-normal.woff2?inline'
import bebas from './fonts/bebas-neue-latin-400-normal.woff2?inline'
import caveat from './fonts/caveat-latin-600-normal.woff2?inline'
import fredoka from './fonts/fredoka-latin-600-normal.woff2?inline'
import pacifico from './fonts/pacifico-latin-400-normal.woff2?inline'
import playfair from './fonts/playfair-display-latin-600-normal.woff2?inline'
import poppins from './fonts/poppins-latin-700-normal.woff2?inline'
import sunrise from './fonts/waiting-for-the-sunrise-latin-400-normal.woff2?inline'
import { addFile, layers } from './layers'

export const BUNDLED: Record<string, { name: string; data: string }> = {
  rounded: { name: 'Rounded (Fredoka)', data: fredoka },
  poppins: { name: 'Geometric (Poppins)', data: poppins },
  narrow: { name: 'Narrow (Barlow Condensed)', data: barlow },
  'narrow-light': { name: 'Narrow light (Barlow Condensed)', data: barlowLight },
  poster: { name: 'Poster (Bebas Neue)', data: bebas },
  comic: { name: 'Comic (Bangers)', data: bangers },
  handwriting: { name: 'Handwriting (Caveat)', data: caveat },
  'thin-hand': { name: 'Thin handwriting (Waiting for the Sunrise)', data: sunrise },
  brush: { name: 'Brush (Pacifico)', data: pacifico },
  elegant: { name: 'Elegant (Playfair Display)', data: playfair },
}
/** Put a bundled font into the project if needed and return the family name to use. */
export async function bundled(id: string) {
  const font = BUNDLED[id],
    key = 'open-' + id
  if (!layers.library.has(key)) {
    const bytes = Uint8Array.from(atob(font.data.slice(font.data.indexOf(',') + 1)), (c) => c.charCodeAt(0))
    await addFile(layers, new File([bytes], font.name + '.woff2', { type: 'font/woff2' }), 'font', 0, key)
    document.fonts.add(layers.library.get(key)!.face!)
  }
  return 'mc-' + key
}
/** Menu entries for bundled fonts that are not in the project yet. Their value starts with "add:". */
export const offered = (): [string, string][] => Object.entries(BUNDLED).filter(([id]) => !layers.library.has('open-' + id)).map(([id, f]) => ['add:' + id, f.name])
/** Turn a menu value into a family name. */
export const family = async (value: string) => (value.startsWith('add:') ? bundled(value.slice(4)) : value)
