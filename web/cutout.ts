// Remove the background of a picture or video with a model on this computer, through Local Tools.
import { addSource, extra, type Context } from './actions'
import { spread } from './apart'
import { emit, toast } from './bus'
import { button, check, el, select } from './controls'
import { openExtensions, ready } from './extensions'
import { job, sheet, type Job } from './jobs'
import { addFile, freeLane, isImage, layerEnd, layers, layerSpan, STILL_MS, type Layer } from './layers'
import { connected, local } from './local'
import { sequence } from './monitor'
import { moved } from './slow'
import { ClipTarget, LayerTarget, target } from './target'
import { unzip } from './unzip'

const named = (blob: Blob, name: string, type: string) => new File([blob], name, { type })
/** The subject on its own, and the background with the subject painted over. */
export async function separate(picture: File, model: string, j: Job) {
  const got = await unzip(await local('cutout', { model }, j.signal, picture, (d, t) => j.report(d, t))),
    base = picture.name.replace(/\.[^.]+$/, '')
  if (!got.has('subject.png') || !got.has('background.png')) throw Error('The background remover returned nothing.')
  return { subject: named(got.get('subject.png')!, base + ' subject.png', 'image/png'), background: named(got.get('background.png')!, base + ' background.png', 'image/png') }
}
let model = '',
  behind = true,
  stage: 'whole' | 'empty' | 'none' = 'whole',
  apart = true
async function dialog(c: Context, files: Map<string, File>) {
  if (!connected) throw Error('Removing backgrounds needs the AI tools. Choose Set up AI tools under Extensions. Without them, use "Remove a color" or draw a mask.')
  const t = target()
  const item = t instanceof LayerTarget ? layers.library.get(t.layer.assetId) : undefined
  const file = t instanceof ClipTarget ? files.get(t.clip.url) : item?.kind === 'overlay' ? item.file : undefined
  if (!file) throw Error('Select a picture or a video first.')
  if (t.locked) throw Error('This item is locked. Unlock it to edit.')
  const list = await ready('cutout')
  if (!list.length) {
    toast('Install a background remover first')
    return openExtensions('cutout')
  }
  if (!list.some((e) => e.id === model)) model = list[0].id
  const still = isImage(file),
    main = t instanceof ClipTarget
  let go = false
  const deep = check('Depth: both move at their own pace', apart, (v) => (apart = v))
  deep.hidden = stage !== 'empty'
  await sheet('Remove the background', (body, close) => {
    body.append(
      el('p', still ? 'The subject gets a layer of its own. Move, animate and color it apart from what is behind it.' : 'The model follows the subject through this part of the video. The video itself stays as it is; you can adjust the edge afterwards.'),
      select('Model', model, list.map((e) => [e.id, e.name]), (v) => ((model = v), (note.textContent = list.find((e) => e.id === v)!.about ?? ''))),
      ...(still || !main
        ? [check(still ? 'Keep the background as its own layer, with the subject painted over' : 'Keep the whole video underneath, to blur, darken or put text between', behind, (v) => (behind = v))]
        : [
            select('Behind the subject', stage, [['whole', 'The whole video, to blur, darken or put text between'], ['empty', 'The background with the subject painted over'], ['none', 'Nothing']], (v) => ((stage = v as typeof stage), (deep.hidden = v !== 'empty'))),
            deep,
          ]),
    )
    const note = el('small', list.find((e) => e.id === model)!.about ?? '')
    body.querySelector('label')!.after(note)
    const warn = list.find((e) => e.id === model)!.busy.join(' ')
    if (warn) body.append(el('p', warn, 'warning'))
    body.append(button('Remove it', () => ((go = true), close()), true))
  })
  if (!go) return
  const layerFrom = t instanceof LayerTarget ? t.layer.from : (t as ClipTarget).clip.from,
    layerTo = t instanceof LayerTarget ? t.layer.to : (t as ClipTarget).clip.to
  const made = await job('Removing the background…', async (j) => {
    if (still) return separate(file, model, j)
    const got = await unzip(await local('cutout', { model, video: true, plate: main && stage === 'empty', from: layerFrom, to: layerTo }, j.signal, file, (d, s) => j.report(d, s)))
    if (!got.has('mask.webm')) throw Error('The background remover returned nothing.')
    const base = file.name.replace(/\.[^.]+$/, '')
    return { mask: named(got.get('mask.webm')!, base + ' mask.webm', 'video/webm'), plate: got.has('plate.mp4') ? named(got.get('plate.mp4')!, base + ' background.mp4', 'video/mp4') : undefined }
  })
  if (!made) return
  const add = async (f: File) => {
    const id = crypto.randomUUID()
    await addFile(layers, f, 'overlay', 0, id, true)
    return id
  }
  const seq = sequence()
  /** The subject as a layer exactly over the clip it came from. */
  const over = (assetId: string, clip: ClipTarget['clip'], w: number, h: number): Layer => {
    const fit = clip.look?.s?.fit ?? 'contain',
      k = fit === 'cover' ? Math.max(seq.width / w, seq.height / h) : Math.min(seq.width / w, seq.height / h),
      look = structuredClone(clip.look ?? {})
    for (const name of ['fit', 'trans']) delete look.s?.[name]
    for (const name of ['transMs', 'backLight', 'backBlur']) delete look.v?.[name]
    const layer: Layer = {
      id: crypto.randomUUID(), assetId, start: Math.round(clip.at), from: still ? 0 : clip.from, to: still ? Math.min(STILL_MS, Math.round(clip.dur)) : clip.to, gain: 0, panel: '', locked: false,
      x: 50, y: 50, width: Math.min(400, ((w * k) / seq.width) * 100), opacity: 1, fade: 0, lane: 0, name: 'Subject', ...(clip.speed !== 1 && !still ? { speed: clip.speed } : {}), look,
    }
    // Right above the main track: everything else moves up.
    const until = layerEnd(layer)
    if (layers.tracks.some((x) => !x.panel && (x.gen || layers.library.get(x.assetId)?.kind === 'overlay') && !(x.lane ?? 0) && x.start < until && layerEnd(x) > layer.start))
      for (const x of layers.tracks) if (x.gen || layers.library.get(x.assetId)?.kind === 'overlay') x.lane = Math.min(62, (x.lane ?? 0) + 1)
    return layer
  }
  if ('subject' in made) {
    const front = await add(made.subject)
    if (t instanceof LayerTarget) {
      const layer = layers.tracks.find((x) => x.id === t.id)
      if (!layer) return
      if (behind) {
        const back = { ...structuredClone(layer), id: crypto.randomUUID(), assetId: await add(made.background), name: 'Background' }
        layers.tracks.splice(layers.tracks.indexOf(layer), 0, back)
        layer.lane = Math.max((layer.lane ?? 0) + 1, 0)
        if (layers.tracks.some((x) => x !== layer && !x.panel && x.lane === layer.lane && layers.library.get(x.assetId)?.kind !== 'audio' && x.start < layerEnd(layer) && layerEnd(x) > layer.start)) {
          layers.tracks.splice(layers.tracks.indexOf(layer), 1)
          layer.lane = freeLane(layers, false, layer.start, layer.start + layerSpan(layer))
          layers.tracks.push(layer)
        }
      }
      Object.assign(layer, { assetId: front, name: 'Subject' })
      emit('edit')
      emit('select', { kind: 'layer', id: layer.id })
    } else {
      const clip = (t as ClipTarget).clip,
        image = layers.library.get(front)!.image!,
        layer = over(front, clip, image.width, image.height)
      const { probe } = await import('./media')
      const back = behind ? made.background : named(await black(image.width, image.height), 'Black.png', 'image/png')
      const source = JSON.parse(await probe(back))
      // Same length as before, so nothing after it moves.
      source.duration = Math.max(source.duration, clip.to)
      emit('source', { source, insert: false, replace: clip.id, keep: true })
      layers.tracks.push(layer)
      emit('edit')
      emit('select', { kind: 'layer', id: layer.id })
    }
  } else {
    const cut = await add(made.mask)
    if (t instanceof LayerTarget) {
      if (behind) {
        const layer = layers.tracks.find((x) => x.id === t.id)
        if (layer) {
          const back = { ...structuredClone(layer), id: crypto.randomUUID(), name: 'Whole video' }
          layer.gain = 0
          layers.tracks.splice(layers.tracks.indexOf(layer), 0, back)
          layer.lane = freeLane(layers, false, layer.start, layerEnd(layer))
        }
      }
      ;(target() as LayerTarget).change((look) => {
        ;(look.s ??= {}).cut = cut
        ;(look.v ??= {}).cutFrom = layerFrom
      })
    } else {
      const clip = (t as ClipTarget).clip,
        video = crypto.randomUUID()
      await addFile(layers, file, 'overlay', 0, video, true)
      const size = await sizeOf(file),
        layer = over(video, clip, size.w, size.h)
      ;(layer.look!.s ??= {}).cut = cut
      ;(layer.look!.v ??= {}).cutFrom = layerFrom
      layer.look!.s!.shot = '1'
      layers.tracks.push(layer)
      if (made.plate) {
        // The painted background is silent, so the character keeps the sound of the shot.
        if (!clip.muted) layer.gain = 1
        const look = moved(clip.look, clip.from, clip.to)
        delete look.s?.fx
        if (apart) spread(layer.look!, look, [clip.from, clip.to], [0, Math.round(clip.to - clip.from)])
        await addSource(made.plate, { replace: clip.id, swap: { speed: clip.speed, look } })
      }
      if (stage === 'none') emit('clip', { id: clip.id, look: { ...clip.look, v: { ...clip.look?.v, opacity: 0 } } })
      emit('edit')
      emit('select', { kind: 'layer', id: layer.id })
    }
  }
  toast(main ? 'The subject is a layer of its own above the main track' : 'The background is gone')
}
async function black(w: number, h: number) {
  const c = el('canvas')
  c.width = w
  c.height = h
  c.getContext('2d')!.fillRect(0, 0, w, h)
  return new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/png'))
}
export async function sizeOf(file: File) {
  if (isImage(file)) {
    const b = await createImageBitmap(file)
    return { w: b.width, h: b.height }
  }
  const v = el('video'),
    url = URL.createObjectURL(file)
  try {
    await new Promise((ok, no) => {
      v.onloadedmetadata = ok
      v.onerror = no
      v.src = url
    })
    return { w: v.videoWidth, h: v.videoHeight }
  } finally {
    URL.revokeObjectURL(url)
  }
}
extra.cutout = (c, files) => dialog(c, files)
/** Only the character, for when something else comes behind it. */
export async function cutAlone(c: Context, files: Map<string, File>) {
  const before = stage
  stage = 'none'
  try {
    await dialog(c, files)
  } finally {
    stage = before
  }
}
