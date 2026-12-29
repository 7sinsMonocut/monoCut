// A shot taken apart: the character on its own layer with a light behind it, the background painted full, sparks between.
import { CanvasSink } from 'mediabunny'
import { el } from './controls'
import { cropped } from './enter'
import type { Job } from './jobs'
import { addFile, layers, openInput, type Layer } from './layers'
import { layer } from './layouts'
import { local } from './local'
import type { Handles, Look } from './look'
import { moved } from './slow'
import { unzip } from './unzip'

/** Both parts of a shot move at their own pace, like things that are near and far. Keys are in the time of the file. */
export function spread(near: Look, far: Look, a: [number, number], b: [number, number]) {
  const grow = (look: Look, by: [number, number], [from, to]: [number, number]) => {
    const have = look.k?.scale, base = look.v?.scale ?? 100, at = (v: number, t: number) => Math.round(v * (by[0] + ((by[1] - by[0]) * (t - from)) / Math.max(1, to - from))) / 100
    ;(look.k ??= {}).scale = have?.length ? have.map((k) => ({ ...k, v: at(k.v, k.t), ...(k.h && { h: [k.h[0], at(k.h[1], k.t), k.h[2], at(k.h[3], k.t)] as Handles }) })) : [{ t: Math.round(from), v: at(base, from), e: 'linear' }, { t: Math.round(to), v: at(base, to), e: 'linear' }]
  }
  grow(near, [100, 109], a)
  // What is painted in shows less when it is a little out of focus.
  grow(far, [112, 106], b)
  ;(far.v ??= {}).blur = Math.max(far.v.blur ?? 0, 4)
}
/** The first frame of a mask as `w` × `h` values. */
export async function maskAt(file: File, ms: number, w = 64, h = 36): Promise<Uint8Array | undefined> {
  const input = openInput(file)
  try {
    const track = await input.getPrimaryVideoTrack(), shot = track && (await new CanvasSink(track, { width: w, height: h, fit: 'fill' }).getCanvas(Math.max(0, ms) / 1000 + 0.01))
    if (!shot) return
    const c = el('canvas'), ctx = (Object.assign(c, { width: w, height: h }), c.getContext('2d', { willReadFrequently: true })!)
    ctx.drawImage(shot.canvas, 0, 0, w, h)
    const d = ctx.getImageData(0, 0, w, h).data
    return Uint8Array.from({ length: w * h }, (_, i) => d[i * 4])
  } finally {
    input.dispose()
  }
}
interface Cut { file: File; from: number; to: number; speed: number; look: Look; at: number; dur: number; width: number; ink: string }
export interface Apart { plate: File; back: Look; sub: Layer; dust: Layer[]; edges: ReturnType<typeof cropped>; /** How much of a title the character would cover, 0 to 1. */ hides: number }
/** Nothing comes back when no character stands out from the background. */
export async function takeApart(shot: Cut, model: string, ratio: number, j: Job, report: (share: number, text?: string) => void): Promise<Apart | undefined> {
  const got = await unzip(await local('cutout', { model, video: true, plate: true, from: shot.from, to: shot.to }, j.signal, shot.file, (d, t) => report(Number.isNaN(d) ? 0 : d, t))),
    mask = got.get('mask.webm'), plate = got.get('plate.mp4'), base = shot.file.name.replace(/\.[^.]+$/, '')
  if (!mask || !plate) return
  const cutFile = new File([mask], base + ' mask.webm', { type: 'video/webm' }), alpha = await maskAt(cutFile, 0), full = alpha ? alpha.reduce((n, v) => n + (v > 127 ? 1 : 0), 0) / alpha.length : 0
  if (!alpha || full < 0.04 || full > 0.82) return
  const [cut, own] = [crypto.randomUUID(), crypto.randomUUID()]
  await addFile(layers, cutFile, 'overlay', 0, cut, true)
  await addFile(layers, shot.file, 'overlay', 0, own, true)
  const near = structuredClone(shot.look), back = moved(shot.look, shot.from, shot.to)
  for (const name of ['trans', 'transInk', 'fit']) delete near.s?.[name]
  for (const name of Object.keys(near.v ?? {})) if (!/^n\d/.test(name)) delete near.v![name]
  for (const name of Object.keys(near.k ?? {})) if (!['scale', 'speed'].includes(name)) delete near.k![name]
  spread(near, back, [shot.from, shot.to], [0, Math.round(shot.to - shot.from)])
  Object.assign((near.v ??= {}), { cutFrom: shot.from, fxRimWay: -60, fxRimWidth: 2.2, fxRimPower: 140, fxRimDeep: 18 })
  Object.assign((near.s ??= {}), { cut, shot: '1', fx: 'rim', fxRimInk: shot.ink })
  Object.assign(back.v!, { brightness: 82, saturation: 115 })
  let hides = 0
  for (let y = 7; y < 18; y++) for (let x = 12; x < 52; x++) hides += alpha[y * 64 + x] > 127 ? 1 / 440 : 0
  const dust = (many: number, size: number, speed: number, lane: number, name: string) => layer({
    gen: 'scene', name, start: shot.at, to: shot.dur, opacity: 0.8, lane,
    look: { v: { ratio, sceneMany: many, sceneSize: size, sceneSpeed: speed, sceneSoft: 40, fadeIn: 200 }, s: { scene: 'embers', clear: '1', shot: '1', blend: 'lighter', fill: '#000000', fill2: shot.ink, strokeColor: shot.ink } },
  })
  return {
    plate: new File([plate], base + ' background.mp4', { type: 'video/mp4' }), back, hides, edges: cropped(alpha, 64, 36),
    sub: layer({ assetId: own, name: 'Subject', start: shot.at, from: shot.from, to: shot.to, speed: shot.speed, width: shot.width, lane: 1, look: near }),
    dust: [dust(17, 165, 260, 0, 'Sparks behind'), dust(10, 380, 330, 2, 'Sparks in front')],
  }
}
