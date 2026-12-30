// Pictures that come with monoCut: sample scenes for the cards, ready-made heads and bodies for the figure.
// They were made for monoCut with an image generator. Small WebP files, built into the page.
import bodyChin from './art/body-chin.webp?inline'
import bodyCrossed from './art/body-crossed.webp?inline'
import bodyFinger from './art/body-finger.webp?inline'
import bodyOpen from './art/body-open.webp?inline'
import bodyRest from './art/body-rest.webp?inline'
import elder from './art/face-elder.webp?inline'
import kiko from './art/face-kiko.webp?inline'
import kitsu from './art/face-kitsu.webp?inline'
import mint from './art/face-mint.webp?inline'
import nox from './art/face-nox.webp?inline'
import rin from './art/face-rin.webp?inline'
import shade from './art/face-shade.webp?inline'
import vera from './art/face-vera.webp?inline'
import person from './art/person.webp?inline'
import maya from './art/person-maya.webp?inline'
import omar from './art/person-omar.webp?inline'
import lin from './art/person-lin.webp?inline'
import leo from './art/person-leo.webp?inline'
import nora from './art/person-nora.webp?inline'
import sam from './art/person-sam.webp?inline'
import ada from './art/person-ada.webp?inline'
import ken from './art/person-ken.webp?inline'
import day from './art/scene-day.webp?inline'
import evening from './art/scene-evening.webp?inline'

const FILES: Record<string, string> = {
  'body-chin': bodyChin, 'body-crossed': bodyCrossed, 'body-finger': bodyFinger, 'body-open': bodyOpen, 'body-rest': bodyRest,
  'face-kiko': kiko, 'face-shade': shade, 'face-rin': rin, 'face-kitsu': kitsu, 'face-vera': vera, 'face-nox': nox, 'face-elder': elder, 'face-mint': mint,
  'person-maya': maya, 'person-omar': omar, 'person-lin': lin, 'person-leo': leo, 'person-nora': nora, 'person-sam': sam, 'person-ada': ada, 'person-ken': ken,
  person, 'scene-day': day, 'scene-evening': evening,
}
/** Ready-made heads: the setting names one of these instead of a file of the project. */
export const FACES: [id: string, name: string][] = [['face-shade', 'Shade'], ['face-kiko', 'Kiko'], ['face-rin', 'Rin'], ['face-kitsu', 'Kitsu'], ['face-vera', 'Vera'], ['face-nox', 'Nox'], ['face-elder', 'Elder'], ['face-mint', 'Mint']]
const held = new Map<string, HTMLImageElement>()
/** Everything is unpacked. Exports and cards wait for it. */
export const artReady = Promise.all(Object.entries(FILES).map(async ([name, src]) => {
  const image = new Image()
  image.src = src
  await image.decode().then(() => held.set(name, image), () => {})
}))
export function art(name: string) {
  const image = held.get(name)
  return image && { image, w: image.naturalWidth, h: image.naturalHeight }
}
