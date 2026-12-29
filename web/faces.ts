// Fonts by name. A font of this computer can be used by its family or by its full name, such as
// "Montserrat-Bold", which is how other programs write it down.
import { emit } from './bus'

const PLAIN = ['', 'sans-serif', 'serif', 'monospace', 'system-ui', 'cursive', 'fantasy']
/** Counts found fonts, because a new one changes the width of text. */
export let faces = 0
const known = new Map<string, 'asked' | 'here' | 'missing'>()
const quote = (name: string) => '"' + name.replace(/["\\]/g, '') + '"'
/** Look for a font of this computer. False when it is not there. */
export async function findFace(name: string): Promise<boolean> {
  if (PLAIN.includes(name) || /^mc-/.test(name)) return true
  const state = known.get(name)
  if (state && state !== 'asked') return state === 'here'
  known.set(name, 'asked')
  let found = false
  // As "Family-Style", then as "Family Style". Families are found by the canvas itself.
  for (const local of new Set([name, name.replace(/-/g, ' ')])) {
    try {
      document.fonts.add(await new FontFace(quote(name), `local(${quote(local)})`).load())
      found = true
      break
    } catch {
      // Not under this name.
    }
  }
  found ||= installed(name)
  known.set(name, found ? 'here' : 'missing')
  if (found) {
    faces++
    emit('refit')
  }
  return found
}
/** A family that is there changes the width of some text. */
function installed(name: string) {
  const ctx = document.createElement('canvas').getContext('2d')!
  return ['serif', 'monospace'].every((other) => {
    ctx.font = '72px ' + other
    const w = ctx.measureText('mWli10&@').width
    ctx.font = `72px ${quote(name)}, ${other}`
    return ctx.measureText('mWli10&@').width !== w
  })
}
/** The family for a canvas or a style sheet. An unknown name starts the search for it. */
export function faceOf(name: string) {
  if (PLAIN.includes(name)) return name || 'sans-serif'
  if (/^mc-/.test(name)) return name
  if (!known.has(name)) void findFace(name)
  return quote(name) + ', sans-serif'
}
