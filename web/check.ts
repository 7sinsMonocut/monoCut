// Look and listen to a finished file the way a viewer's player will.
import { CanvasSink } from 'mediabunny'
import { extra, type Context } from './actions'
import { eachBlock } from './analyze'
import { el } from './controls'
import { Loudness } from './dsp'
import { job, sheet, type Job } from './jobs'
import { openInput } from './layers'
import { finished } from './save'

export interface Finding { ok: boolean; name: string; note: string; at?: number }
const time = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`
/** Stretches where a condition holds for at least `min` ms. */
export function stretches(flags: boolean[], step: number, min: number): [number, number][] {
  const out: [number, number][] = []
  let from = -1
  for (let i = 0; i <= flags.length; i++) {
    if (flags[i]) from = from < 0 ? i : from
    else if (from >= 0) {
      if ((i - from) * step >= min) out.push([from * step, i * step])
      from = -1
    }
  }
  return out
}
export async function inspectFile(file: File, j: Job) {
  const out: Finding[] = []
  const say = (ok: boolean, name: string, note: string, at?: number) => out.push({ ok, name, note, at })
  const input = openInput(file)
  try {
    const video = await input.getPrimaryVideoTrack(),
      audio = await input.getPrimaryAudioTrack()
    if (!video && !audio) throw Error('There is no picture or sound in this file.')
    const v = video ? (await video.computeDuration()) * 1000 : 0,
      a = audio ? (await audio.computeDuration()) * 1000 : 0
    if (video) say(true, 'Picture', `${video.displayWidth} × ${video.displayHeight}, ${time(v)}`)
    else say(true, 'Picture', 'Sound only')
    if (video && audio) say(Math.abs(v - a) <= 500, 'Same length', Math.abs(v - a) <= 500 ? 'Picture and sound end together' : `Sound is ${Math.abs((v - a) / 1000).toFixed(1)} s ${a > v ? 'longer' : 'shorter'} than the picture`)
    if (!audio) say(false, 'Sound', 'This file has no sound')
    else {
      const m = new Loudness(), quiet: boolean[] = []
      await eachBlock(file, 0, a, j.signal, (L, R, ms) => {
        m.push(L, R)
        for (let i = 0; i + 4800 <= L.length; i += 4800) {
          let e = 0
          for (let k = i; k < i + 4800; k++) e += L[k] * L[k] + R[k] * R[k]
          quiet.push(e / 9600 < 1e-5)
        }
        j.report((ms / a) * 0.4, 'Listening')
      })
      const l = m.integrated(), p = m.peakDb()
      if (!Number.isFinite(l)) say(false, 'Sound', 'The whole file is silent')
      else {
        say(Math.abs(l + 14) <= 1.5, 'Loudness', `${l.toFixed(1)} LUFS` + (l < -15.5 ? ', quieter than most online video (−14)' : l > -12.5 ? ', louder than most online video (−14)' : ', right for online video'))
        say(p <= -0.9, 'Peaks', `${p.toFixed(1)} dBTP` + (p > -0.9 ? ', may distort after upload' : ', no clipping'))
        const gaps = stretches(quiet, 100, 3000)
        say(!gaps.length, 'Silence', gaps.length ? `${gaps.length} silent ${gaps.length === 1 ? 'part' : 'parts'} over 3 s, first at ${time(gaps[0][0])}` : 'No long silent parts', gaps[0]?.[0])
      }
    }
    if (video) {
      if (!(await video.canDecode())) say(false, 'Picture', 'This browser cannot decode the picture')
      else {
        const fps = Math.min(4, Math.max(0.5, 2400 / (v / 1000)))
        const sink = new CanvasSink(video, { width: 48, height: 27, fit: 'fill', poolSize: 1 })
        const first = await video.getFirstTimestamp(),
          times = Array.from({ length: Math.max(1, Math.floor((v / 1000) * fps)) }, (_, i) => first + i / fps)
        const c = el('canvas')
        c.width = 48
        c.height = 27
        const ctx = c.getContext('2d', { willReadFrequently: true })!
        const black: boolean[] = [], still: boolean[] = [false]
        let last: Uint8ClampedArray | undefined, n = 0
        for await (const f of sink.canvasesAtTimestamps(times)) {
          j.signal.throwIfAborted()
          if (f) ctx.drawImage(f.canvas, 0, 0)
          const d = ctx.getImageData(0, 0, 48, 27).data
          let max = 0, diff = 0
          for (let i = 0; i < d.length; i += 4) {
            max = Math.max(max, d[i], d[i + 1], d[i + 2])
            if (last) diff += Math.abs(d[i] - last[i]) + Math.abs(d[i + 1] - last[i + 1]) + Math.abs(d[i + 2] - last[i + 2])
          }
          black.push(max < 20)
          if (last) still.push(diff / (48 * 27 * 3) < 0.12)
          last = d
          if (++n % 10 === 0) (j.report(0.4 + (n / times.length) * 0.6, 'Watching'), await new Promise((r) => setTimeout(r)))
        }
        const dark = stretches(black, 1000 / fps, 500),
          frozen = stretches(still, 1000 / fps, 12000)
        say(!dark.length, 'Black picture', dark.length ? `${dark.length} black ${dark.length === 1 ? 'part' : 'parts'}, first at ${time(dark[0][0])}` : 'None', dark[0]?.[0])
        say(!frozen.length, 'Frozen picture', frozen.length ? `Nothing moves for ${Math.round((frozen[0][1] - frozen[0][0]) / 1000)} s from ${time(frozen[0][0])}` : 'Nothing stands still for long', frozen[0]?.[0])
      }
    }
    return out
  } finally {
    input.dispose()
  }
}
async function report(file: File) {
  const found = await job('Checking the finished file…', (j) => inspectFile(file, j))
  if (!found) return
  const bad = found.filter((f) => !f.ok).length
  await sheet('Finished file', (body) => {
    body.append(el('p', bad ? `${bad} ${bad === 1 ? 'thing is' : 'things are'} worth a look before you upload.` : 'Ready to upload.'))
    const list = el('div', '', 'findings')
    for (const f of found) {
      const row = el('div', '', f.ok ? '' : 'bad')
      row.append(el('i', f.ok ? '✓' : '!'), el('b', f.name), el('span', f.note))
      list.append(row)
    }
    body.append(list)
  })
}
extra.check = async () => {
  const blob = finished()
  if (!blob) throw Error('Export a video first.')
  await report(new File([blob], 'export', { type: blob.type }))
}
extra['check-file'] = (_c: Context) => {
  const input = el('input')
  Object.assign(input, { type: 'file', accept: 'video/*,audio/*' })
  input.onchange = () => input.files?.[0] && void report(input.files[0]).catch((e) => import('./bus').then((b) => b.emit('error', String(e?.message ?? e))))
  input.click()
}
