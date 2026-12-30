// The same words and melody in another voice, made by a model on this computer.
import { extra, soundLayer } from './actions'
import { toast } from './bus'
import { button, check, el, field, picker, select, slide } from './controls'
import { openExtensions, ready } from './extensions'
import { job, sheet, type Job } from './jobs'
import { layers } from './layers'
import { connected, local } from './local'
import { monitorTime } from './monitor'
import { beside } from './stems'
import { ClipTarget, target } from './target'
import { unzip } from './unzip'

interface Voice {
  id: string
  name: string
  /** Added by the user, so it can be removed. */
  own: boolean
  /** Its usual height in Hz, when that is known. */
  high: number | null
}
const ask = async (task: string, options: object = {}, signal = new AbortController().signal, bytes?: Blob, j?: Job) =>
  (JSON.parse(await (await local(task, options, signal, bytes, j && ((d, t) => j.report(d, t)))).text()) as { voices: Voice[] }).voices
const HEIGHTS: [string, string][] = [['', 'I do not know'], ['110', 'Low, like most men'], ['155', 'In the middle'], ['210', 'High, like most women'], ['280', 'Very high, like a child']]
/** Rounds of practice. The times are for a graphics card of the middle class. */
const PRACTICE: [string, string][] = [['300', 'Short: about 4 minutes'], ['750', 'Good: about 9 minutes'], ['1750', 'Long: about 20 minutes']]
const state = { voice: '', fit: true, key: 0, music: false }
let heard: HTMLAudioElement | undefined

interface Made { file: File; key: number }
async function change(file: File, voice: Voice, from: number, to: number, j: Job): Promise<Made> {
  j.report(NaN, 'This runs on your computer.')
  const got = await unzip(await local('revoice', { voice: voice.id, fit: state.fit, key: state.key, music: state.music, from, to }, j.signal, file, (d, t) => j.report(d, t))),
    sound = got.get('voice.flac')
  if (!sound) throw Error('No sound came back.')
  const about = JSON.parse((await got.get('about.json')?.text()) ?? '{}') as { key?: number }
  return { file: new File([sound], `${file.name.replace(/\.[^.]+$/, '')} ${voice.name.toLowerCase()}.flac`, { type: 'audio/flac' }), key: about.key ?? 0 }
}
/** How far the voice moved, in words. */
const moved = (key: number) => (Math.abs(key) < 0.5 ? 'The pitch stayed as it was' : `The pitch went ${key > 0 ? 'up' : 'down'} by ${Math.abs(key)} half tone${Math.abs(key) === 1 ? '' : 's'}`)

extra.revoice = async (_, files) => {
  if (!connected) throw Error('Changing a voice needs the AI tools. Choose Set up AI tools under Extensions.')
  const t = target(),
    clip = t instanceof ClipTarget && t.clip.kind === 'video' ? t.clip : undefined,
    song = clip ? undefined : soundLayer(),
    used = clip ?? song,
    file = clip ? files.get(clip.url) : song && layers.library.get(song.assetId)?.file
  if (!file || !used) throw Error('Select a clip or a sound with a voice first.')
  if (song?.locked) throw Error('This sound is locked. Unlock it to edit.')
  if (!(await ready('revoice')).length) {
    toast('Install the model for changing voices first')
    return openExtensions('revoice')
  }
  const apart = (await ready('stems')).length > 0
  if (!apart) state.music = false
  let list = await ask('revoice-state'),
    go = false
  await sheet('Change the voice', (body, close) => {
    const problem = el('p', '', 'warning')
    /** Buttons here show what went wrong in the window itself. */
    const act = (fn: () => Promise<void>) => () => {
      problem.textContent = ''
      fn().catch((e) => (problem.textContent = e?.message ?? String(e)))
    }
    const draw = (adding: '' | 'file' | 'learn' = '') => {
      if (!list.some((v) => v.id === state.voice)) state.voice = list[0]?.id ?? ''
      const now = list.find((v) => v.id === state.voice)
      problem.textContent = ''
      body.replaceChildren(el('p', `The voice in “${file.name}” becomes another one. Words, timing, feeling and melody stay. The original is muted and stays in the project.`))
      if (adding) return body.append(adding === 'file' ? form() : lesson(), problem)
      const line = el('div', '', 'line')
      line.append(button('Learn a voice…', () => draw('learn')), button('Add a voice file…', () => draw('file')))
      if (now?.own)
        line.append(button('Remove this voice', act(async () => {
          if (confirm(`Remove the voice “${now.name}” from this computer?`)) (list = await ask('revoice-remove', { name: now.id })), draw()
        })))
      body.append(
        select('New voice', state.voice, list.map((v) => [v.id, v.name]), (v) => ((state.voice = v), draw())),
        line,
        ...(now?.high ? [check('Move the pitch to where this voice is at home', state.fit, (v) => (state.fit = v))] : []),
        slide(now?.high ? 'Higher or lower' : 'Higher or lower (man to woman: about 12)', state.key, -24, 24, 1, (v) => (state.key = v), ' half tones'),
        apart ? check('There is music with the voice. Keep it', state.music, (v) => (state.music = v)) : el('small', 'For songs, first install a model for separating voice and instruments in Extensions.'),
      )
      const make = el('div', '', 'line'),
        player = el('div')
      make.append(
        button('Change the voice', () => ((go = true), close()), true),
        button('Listen to 8 seconds', act(async () => {
          // From the playhead when it is on this sound, or else from where the sound begins.
          const start = clip ? clip.at : song!.start,
            off = (monitorTime() - start) * (used.speed ?? 1),
            from = Math.round(off > 0 && used.from + off < used.to - 1000 ? used.from + off : used.from),
            made = await job('Trying the voice…', (j) => change(file, now!, from, Math.min(used.to, from + 8000), j))
          if (!made) return
          heard?.pause()
          if (heard) URL.revokeObjectURL(heard.src)
          heard = el('audio')
          heard.controls = true
          heard.src = URL.createObjectURL(made.file)
          heard.currentTime = from / 1000
          player.replaceChildren(heard, el('small', moved(made.key) + '.'))
          await heard.play().catch(() => {})
        })),
      )
      body.append(make, player, problem)
    }
    const form = () => {
      const box = el('div'),
        name = el('input'),
        chosen = el('span', 'No file'),
        pick = el('div', '', 'line'),
        end = el('div', '', 'line')
      let from: File | undefined,
        high = '',
        allowed = false
      name.maxLength = 40
      name.placeholder = 'My voice'
      pick.append(picker('Choose a voice file', '.pth,.zip', ([f]) => {
        from = f ?? from
        chosen.textContent = from?.name ?? 'No file'
        name.value ||= from?.name.replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N}_ -]+/gu, ' ').trim().slice(0, 40).trim() ?? ''
      }), chosen)
      end.append(
        button('Save the voice', act(async () => {
          if (!from) throw Error('Choose a voice file first.')
          if (!allowed) throw Error('Confirm that you may use this voice.')
          const title = name.value.trim() || 'My voice',
            got = await job('Saving the voice…', (j) => ask('revoice-add', { name: title, high: Number(high) || null, allowed }, j.signal, from, j))
          if (!got) return
          list = got
          state.voice = title
          draw()
        }), true),
        button('Back', () => draw()),
      )
      box.append(
        el('p', 'monoCut opens RVC voices: a file that ends with .pth, or a .zip with one inside.'),
        pick, field('Name of the voice', name),
        select('How high is this voice?', high, HEIGHTS, (v) => (high = v)),
        check('This is my voice, or its owner agreed to this use', false, (v) => (allowed = v)), end,
      )
      return box
    }
    const lesson = () => {
      const box = el('div'),
        name = el('input'),
        chosen = el('span', ''),
        pick = el('div', '', 'line'),
        end = el('div', '', 'line')
      let from = file,
        rounds = 750,
        allowed = false
      const show = () => (chosen.textContent = from.name)
      name.maxLength = 40
      name.placeholder = 'My voice'
      pick.append(picker('Another recording', 'audio/*,video/*', ([f]) => ((from = f ?? from), show())), chosen)
      show()
      end.append(
        button('Learn this voice', act(async () => {
          if (!allowed) throw Error('Confirm that this is your voice, or that its owner agreed.')
          const title = name.value.trim() || 'My voice'
          if (list.some((v) => v.own && v.name === title) && !confirm(`Replace the voice “${title}”?`)) return
          await job('Learning the voice…', (j) => {
            j.report(NaN, 'This runs on your computer. If you cancel after a while, what was learned so far is kept.')
            return ask('revoice-learn', { name: title, rounds, allowed }, j.signal, from, j)
          })
          // Also after stopping early there can be a voice.
          list = await ask('revoice-state')
          if (list.some((v) => v.id === title)) state.voice = title
          draw()
        }), true),
        button('Back', () => draw()),
      )
      box.append(
        el('p', 'monoCut practices until it can speak like the recording. Use 3 to 20 minutes of one person talking or singing, without music, echo or noise. The more different it is, the better.'),
        pick, field('Name of the voice', name),
        select('Practice', String(rounds), PRACTICE, (v) => (rounds = Number(v))),
        check('This is my voice, or its owner agreed to this copy', false, (v) => (allowed = v)), end,
      )
      return box
    }
    draw()
  })
  heard?.pause()
  if (!go) return
  const voice = list.find((v) => v.id === state.voice)
  if (!voice) throw Error('Choose a voice first.')
  const made = await job('Changing the voice…', (j) => change(file, voice, used.from, used.to, j))
  if (!made) return
  await beside([[voice.name, made.file]], song, clip)
  toast(`${moved(made.key)}. The original is muted`)
}
