// What this device can do, and what is therefore left out of menus, tabs and lists.
// Decided from facts, not from names: a small computer keeps its tools, a strong phone gets most of them.
import { connected } from './local'

const nav = navigator as Navigator & { deviceMemory?: number }
const matches = (query: string) => typeof matchMedia === 'function' && matchMedia(query).matches
/** The packaged Android app. It has no second window. Older ones cannot ask for the microphone and the camera either. */
const app = 'MonoCutFiles' in window,
  asks = !app || 'MonoCutScreen' in window
/** Fingers only: phones and tablets without a mouse. */
export const touch = matches('(pointer:coarse)') && !matches('(any-pointer:fine)')
export const phone = touch && Math.min(screen.width, screen.height) < 600
/** Few cores or little memory. Browsers do not always tell the memory. */
export const light = nav.hardwareConcurrency <= 4 || (nav.deviceMemory ?? 8) <= 4
const weak = touch && light
let graphics: boolean | undefined
/** WebGL2 draws effects, colors and 3D. */
function gpu() {
  if (graphics === undefined) {
    const gl = document.createElement('canvas').getContext('webgl2')
    graphics = !!gl
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
  }
  return graphics
}
export const microphone = asks && !!nav.mediaDevices?.getUserMedia && 'MediaRecorder' in window
export const camera = asks && !!nav.mediaDevices?.getUserMedia
/** The longest side of an export that is worth offering: a first guess, and what the video chip has shown. */
let proven = 0
export const maxEdge = () => Math.max(weak ? 1280 : touch || light ? 1920 : 3840, proven)
/** Phones differ too much to guess, so the video chip is asked once, a moment after the start. */
export async function learn(strength: (top: number) => Promise<number>) {
  if (maxEdge() >= 3840) return false
  const memory = nav.deviceMemory ?? 4, before = maxEdge()
  proven = await strength(memory < 3 ? 1920 : 3840)
  return maxEdge() > before
}

type Rule = [reason: string, applies: () => boolean]
const TOOLS: Rule = ['Needs the AI tools. Choose Set up AI tools under Extensions on a computer', () => !connected],
  MIC: Rule = ['The microphone cannot be used here', () => !microphone],
  WINDOW: Rule = ['Needs a computer with a second window', () => touch || app],
  BIG: Rule = ['Made for a larger screen', () => phone],
  STRONG: Rule = ['Needs more memory and speed than this device has', () => weak],
  GPU: Rule = ['Needs WebGL2, which this browser does not have', () => !gpu()]
const RULES: Record<string, Rule[]> = {}
const rule = (rules: Rule[], ...ids: string[]) => ids.forEach((id) => (RULES[id] = [...(RULES[id] ?? []), ...rules]))
rule([TOOLS], 'cutout', 'world', 'stems', 'revoice', 'images', 'fill', 'compose')
rule([['Needs a computer', () => touch && !connected]], 'speech-captions')
rule([MIC], 'record')
rule([WINDOW], 'stream')
rule([BIG], 'ai-setup', 'agent', 'keys', 'maximize', 'space-reset', 'space-review', 'space-effects', 'space-text', 'scopes', 'tab:Extensions')
rule([STRONG, GPU], 'beatcut')
rule([TOOLS, STRONG, GPU], 'portrait')
rule([STRONG], 'recap', 'documentary', 'pages', 'perform', 'follow', 'grade-track', 'check-file', 'slow-motion')
rule([STRONG, GPU], 'tab:3D', 'space-3d', 'add-camera', 'add-light', 'stand', 'spread', 'view-camera', 'view-free', 'camera-here', 'vrm', 'people')
rule([['Only in the desktop program', () => !('MonoCutDesktop' in window) || location.hostname === '127.0.0.1']], 'save-as')
rule([GPU], 'tab:Effects', 'space-color', 'space-effects', 'grade-node', 'grade-auto', 'grade-white', 'grade-track', 'grade-matte', 'grade-off', 'before-after', 'grade-still', 'grade-all', 'grade-each')

let everything = false
export const showEverything = (on: boolean) => (everything = on)
/** Why something does not work here, or an empty text. */
export const why = (id: string) => RULES[id]?.find(([, applies]) => applies())?.[0] ?? ''
export const hides = (id: string) => !everything && !!why(id)
