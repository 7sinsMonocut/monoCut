// Picks the reader for a timeline that another editor exported.
import { readEdl } from './edl'
import type { Known } from './exchange'
import { readFcpxml } from './fcpxml'
import type { Foreign } from './model'
import { readOtio } from './otio'
import { readXmeml } from './xmeml'
import { readXml } from './xml'

/** Timelines that any editor can pass on. What they leave out is asked of the chosen files later. */
export function readExchange(text: string, name: string): Foreign {
  const reader = (): ((known?: Known) => Foreign) => {
    if (/\.otio$/i.test(name)) return (known) => readOtio(text, name, known)
    if (/\.edl$/i.test(name)) return (known) => readEdl(text, name, known)
    const top = readXml(text)
    if (top.tag === 'fcpxml') return (known) => readFcpxml(top, name, known)
    if (top.tag === 'xmeml') return (known) => readXmeml(top, name, known)
    throw Error('This XML file holds no timeline. monoCut reads the XML that Final Cut Pro, Premiere Pro and DaVinci Resolve export.')
  }
  const read = reader()
  return { ...read(), again: read }
}
