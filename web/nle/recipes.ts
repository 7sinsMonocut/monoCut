// Presets of other editors as presets of monoCut: which files, what is in them, and what of a look belongs to one.
import type { Look } from '../look'
import { readAnimationPreset } from './aep'
import { presetOf, type Kit, type Row } from './build'
import type { Foreign, What } from './model'
import { readPremiere } from './prproj'

/** Files with presets of other editors, by their ending. */
export const PRESETS = ['.prfpset', '.ffx']
export const isPresetFile = (name: string) => PRESETS.some((end) => name.toLowerCase().endsWith(end))
export interface Recipe {
  name: string
  look: Look
  /** For text only. */
  text: boolean
  sound: boolean
  rows: Row[]
  /** How long its movement was and how it is laid onto items of other lengths. */
  span?: { ms: number; how: 'stretch' | 'end' }
}
export const readRecipes = (bytes: Uint8Array, name: string): Foreign => (/\.ffx$/i.test(name) ? readAnimationPreset(bytes, name) : readPremiere(new TextDecoder().decode(bytes), name))

/** The words and the shape of the sample are not a part of the preset. */
const SAMPLE = { v: ['size', 'ratio', 'wide', 'spacing', 'leading'], s: ['words', 'face', 'weight', 'fill', 'align', 'italic', 'upper'] } as const
function bare(look: Look, kind: What['kind']): Look {
  if (kind === 'drawing') return look
  const v = { ...look.v }, s = { ...look.s }
  for (const n of SAMPLE.v) delete v[n]
  for (const n of SAMPLE.s) delete s[n]
  // The place where the sample stood says nothing.
  for (const n of ['x', 'y', 'anchorX', 'anchorY']) if (v[n] !== undefined && Math.abs(v[n] - 50) < 0.6) delete v[n]
  if (kind === 'text') for (const n of ['x', 'y', 'anchorX', 'anchorY', 'scale'] as const) if (!look.k?.[n]) delete v[n]
  return { ...look, v, s }
}
export async function recipesOf(f: Foreign, kit: Kit): Promise<Recipe[]> {
  const out: Recipe[] = []
  for (const id of f.order) {
    const line = f.lines.get(id)!, made = await presetOf(f, id, kit)
    if (!made) continue
    const look = bare(made.look, made.kind)
    out.push({ name: line.name, look, text: made.kind === 'text', sound: !!line.pieces[0].loud, rows: made.rows, ...(line.fit && look.k && Object.keys(look.k).length && { span: { ms: line.length, how: line.fit } }) })
  }
  return out
}
