// Media of the main track, as the editor and the web side both know it.
export interface Source {
  id: string
  name: string
  url: string
  thumb: string
  duration: number
  width: number
  height: number
  kind: string
}
/** Pictures and videos for the main track, whether they are used or not. */
export const sources = new Map<string, Source>()
