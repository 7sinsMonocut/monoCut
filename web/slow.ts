// Speed, length, direction and smooth slow motion of one clip or layer, in one window.
import { addSource, extra, type Context } from './actions'
import { frameRate, mixed, reverse, reverseSound } from './bake'
import { emit, toast } from './bus'
import { button, check, el, num, select } from './controls'
import { ready, type Extension } from './extensions'
import { job, sheet, type Job } from './jobs'
import { addFile, layers } from './layers'
import { connected, local } from './local'
import { interpolate, pinned, type Look } from './look'
import { ClipTarget, LayerTarget, target } from './target'
import { unzip } from './unzip'
import { rateAt, spanOf } from './warp'

/** One item with footage, wherever it is. */
interface Piece {
  file: File
  from: number
  to: number
  speed: number
  look?: Look | null
  sound: boolean
}
function piece(files: Map<string, File>): Piece {
  const t = target()
  if (t.locked) throw Error('This item is locked. Unlock it to edit.')
  if (t instanceof ClipTarget && t.clip.kind === 'video') {
    const file = files.get(t.clip.url)
    if (file) return { file, from: t.clip.from, to: t.clip.to, speed: t.clip.speed, look: t.clip.look, sound: false }
  }
  if (t instanceof LayerTarget) {
    const item = layers.library.get(t.layer.assetId)
    if (item && !item.image && (item.kind === 'overlay' || item.kind === 'audio')) return { file: item.file, from: t.layer.from, to: t.layer.to, speed: t.layer.speed ?? 1, look: t.layer.look, sound: item.kind === 'audio' }
  }
  throw Error('Select a video clip or a sound first. A still picture has no speed.')
}
/** Keyframes after the part from `by` to `end` became a file of its own. */
export function moved(look: Look | null | undefined, by: number, end: number): Look {
  const out = structuredClone(look ?? {}) as Look
  for (const [name, all] of Object.entries(out.k ?? {})) {
    const keys = pinned(pinned(all, by), end)
    const inside = keys.filter((k) => k.t >= by && k.t <= end).map((k) => ({ ...k, t: Math.round(k.t - by) }))
    // What a key outside of the part did at its edges is kept there.
    if (keys[0].t < by && inside[0]?.t !== 0) inside.unshift({ ...keys.filter((k) => k.t < by).pop()!, t: 0, v: interpolate(keys, by) })
    if (keys[keys.length - 1].t > end && inside[inside.length - 1].t !== Math.round(end - by)) inside.push({ ...keys.find((k) => k.t > end)!, t: Math.round(end - by), v: interpolate(keys, end) })
    out.k![name] = inside
  }
  if (out.s?.cut) (out.v ??= {}).cutFrom = (out.v?.cutFrom ?? 0) - by
  return out
}
/** Give an item other footage that stands for the same part, and keep everything else about it. */
async function swap(made: File, p: Piece, speed: number, look: Look, mask?: File) {
  const t = target()
  if (t instanceof ClipTarget) {
    await addSource(made, { replace: t.id, swap: { speed, look } })
    return
  }
  if (!(t instanceof LayerTarget)) return
  const id = crypto.randomUUID()
  await addFile(layers, made, p.sound ? 'audio' : 'overlay', 0, id, true)
  if (mask) {
    const cut = crypto.randomUUID()
    await addFile(layers, mask, 'overlay', 0, cut, true)
    ;(look.s ??= {}).cut = cut
    ;(look.v ??= {}).cutFrom = 0
  }
  Object.assign(t.layer, { assetId: id, from: 0, to: Math.min(Math.round(p.to - p.from), layers.library.get(id)!.duration), look })
  if (speed === 1) delete t.layer.speed
  else t.layer.speed = speed
  emit('edit')
}
/** What a reversed file was made from, so turning back loses nothing. */
const origins = new Map<File, { file: File; from: number; to: number }>()
async function turn(p: Piece, speed = p.speed) {
  const t = target(),
    before = origins.get(p.file)
  if (before && t instanceof ClipTarget) {
    const start = Math.max(0, Math.round(before.to - p.to)),
      look = moved(p.look, p.from, p.to)
    for (const keys of Object.values(look.k ?? {})) for (const k of keys) k.t += start
    await addSource(before.file, { replace: t.id, swap: { speed, look }, part: [start, start + p.to - p.from] })
    return true
  }
  const cut = p.look?.s?.cut ? layers.library.get(p.look.s.cut) : undefined,
    late = p.look?.v?.cutFrom ?? 0
  const made = await job('Turning it around…', async (j) => {
    if (p.sound) return { file: await reverseSound(p.file, p.from, p.to, j) }
    const share = cut && !cut.image ? 0.6 : 1
    const file = await reverse(p.file, p.from, p.to, { signal: j.signal, report: (d) => j.report(d * share) })
    // The mask of a removed background has to run backwards as well.
    const mask = cut && !cut.image ? await reverse(cut.file, Math.max(0, p.from - late), p.to - late, { signal: j.signal, report: (d) => j.report(0.6 + d * 0.4) }) : undefined
    return { file, mask }
  })
  if (!made) return false
  origins.set(made.file, { file: p.file, from: p.from, to: p.to })
  await swap(made.file, p, speed, moved(p.look, p.from, p.to), made.mask)
  return true
}
/** The slowest moment of an item. */
function slowest(p: Piece, speed: number) {
  const item = { from: p.from, to: p.to, speed, look: p.look },
    n = 60
  let low = Infinity
  for (let i = 0; i <= n; i++) low = Math.min(low, rateAt(item, (spanOf(item) * i) / n))
  return low
}
const COUNTS = [2, 3, 4, 6, 8]
export const framesFor = (goal: number, have: number, rate: number) => COUNTS.find((n) => n * have * rate >= goal * 0.98) ?? 8
async function smooth(p: Piece, speed: number, model: string, times: number, drawn: boolean) {
  const cutoff = p.to - p.from
  const work = async (j: Job) => {
    if (model === 'mix') return mixed(p.file, p.from, p.to, times, j)
    const got = await unzip(await local('smooth', { model, from: p.from, to: p.to, times, drawn }, j.signal, p.file, (d, s) => j.report(d, s)))
    if (!got.has('smooth.mp4')) throw Error('No frames came back.')
    return new File([got.get('smooth.mp4')!], p.file.name.replace(/\.[^.]+$/, '') + ' smooth.mp4', { type: 'video/mp4' })
  }
  const made = await job('Making the frames in between…', work)
  if (!made) return false
  await swap(made, p, speed, moved(p.look, p.from, p.from + cutoff))
  return true
}
const kept = { model: '', drawn: true }
/** Speed, length, direction and smoothness, like "Speed/Duration" in Premiere Pro. */
async function dialog(c: Context, files: Map<string, File>, slow = false) {
  const p = piece(files),
    fps = p.sound ? 0 : await frameRate(p.file),
    goal = c.fps || 30
  let list: Extension[] = []
  if (connected && !p.sound) list = await ready('motion').catch(() => [])
  let speed = p.speed,
    backwards = false,
    fill = slow && !p.sound,
    go = false
  if (slow && speed >= 1) speed = 0.5
  if (kept.model !== 'mix' && !list.some((e) => e.id === kept.model)) kept.model = list[0]?.id ?? 'mix'
  const length = (s: number) => spanOf({ from: p.from, to: p.to, speed: s, look: p.look }) / 1000
  await sheet(slow ? 'Smooth slow motion' : 'Speed and length', (body, close) => {
    const show = () => {
      body.replaceChildren()
      const chips = el('div', '', 'seg wrap')
      for (const v of [0.125, 0.25, 0.5, 0.75, 1, 1.5, 2, 4]) {
        const b = button(Math.round(v * 1000) / 10 + ' %', () => ((speed = v), show()))
        b.setAttribute('aria-pressed', String(Math.abs(speed - v) < 0.001))
        chips.append(b)
      }
      const fields = el('div', '', 'fields')
      fields.append(
        num('Speed in %', Math.round(speed * 1000) / 10, 10, 1600, (v) => ((speed = v / 100), show()), 0.1),
        num('Length in seconds', Math.round(length(speed) * 1000) / 1000, 0.1, 36000, (v) => ((speed = Math.max(0.1, Math.min(16, (speed * length(speed)) / v))), show()), 0.001),
        check('Play backwards', backwards, (v) => (backwards = v)),
      )
      body.append(chips, fields)
      if (!p.sound) {
        const rate = slowest(p, speed),
          enough = fps * rate >= goal * 0.98,
          times = framesFor(goal, fps, rate)
        body.append(check('Make the frames in between, so slow motion does not stutter', fill, (v) => ((fill = v), show())))
        body.append(el('small', enough
          ? `This video has ${Math.round(fps)} frames per second, which is enough for this speed.`
          : `At its slowest moment ${Math.max(1, Math.round(fps * rate))} different frames per second would show. The video has ${goal}.`))
        if (fill && !enough) {
          const how = el('div', '', 'fields')
          how.append(
            select('Made by', kept.model, [...list.map((e): [string, string] => [e.id, e.name + ' (follows the movement)']), ['mix', 'Mixing neighbors (no model needed)']], (v) => ((kept.model = v), show())),
            ...(kept.model === 'mix' ? [] : [check('Anime and drawings: skip repeated frames', kept.drawn, (v) => (kept.drawn = v))]),
          )
          body.append(how, el('small', `${times} times as many frames are made.`))
          if (kept.model === 'mix')
            body.append(connected ? button('Install a model that follows the movement', () => (close(), void import('./extensions').then((m) => m.openExtensions('motion')))) : el('small', 'A model that follows the movement looks much better. Choose Set up AI tools under Extensions to get one.'))
        }
      }
      body.append(button('Apply', () => ((go = true), close()), true))
    }
    show()
  })
  if (!go) return
  const changed = Math.abs(speed - p.speed) > 0.0005
  speed = Math.round(speed * 1000) / 1000
  if (backwards && !(await turn(p, speed))) return
  if (fill && !p.sound) {
    const rate = slowest(p, speed)
    if (fps * rate < goal * 0.98) {
      // Turned around first, the item already has other footage.
      const now = backwards ? { ...piece(files), speed } : p
      if (!(await smooth(now, speed, kept.model, framesFor(goal, fps, rate), kept.drawn))) return
      return toast('Slow motion is smooth now')
    }
  }
  if (!backwards && changed) {
    const t = target()
    if (t instanceof ClipTarget) emit('clip', { id: t.id, speed })
    else if (t instanceof LayerTarget) t.patch({ speed }, 'speed')
  }
}
extra['speed-dialog'] = (c: Context, files) => dialog(c, files)
extra['slow-motion'] = (c: Context, files) => dialog(c, files, true)
extra.reverse = async (_c: Context, files) => {
  if (await turn(piece(files))) toast('Plays backwards')
}
