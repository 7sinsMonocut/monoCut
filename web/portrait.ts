// A 3D character that speaks and moves, made from one picture with a model on this computer.
import { extra } from './actions'
import { toast } from './bus'
import { addCharacter } from './characters'
import { askFiles, button, el } from './controls'
import { openExtensions, ready } from './extensions'
import { chosenPicture, openImages } from './images'
import { job, sheet } from './jobs'
import { connected, local } from './local'
import { unzip } from './unzip'

const state = { from: undefined as File | undefined, name: '', seed: 7, last: undefined as File | undefined }

extra.portrait = async (c, files, pages) => {
  if (!connected) throw Error('Making a 3D character from a picture needs the AI tools. Choose Set up AI tools under Extensions.')
  const model = (await ready('avatar'))[0]
  if (!model) {
    toast('Install the model for 3D avatars first')
    return openExtensions('avatar')
  }
  if (!(await ready('images')).some((e) => e.change)) {
    toast('It also needs a model that can change pictures: FLUX.2 klein')
    return openExtensions('images')
  }
  const chosen = chosenPicture(files)
  if (chosen) state.from = chosen
  let go = false,
    draw = false
  await sheet('A 3D character from a picture', (body, close) => {
    const show = () => {
      body.replaceChildren(el('p', 'One drawn character becomes a 3D avatar that speaks, blinks, waves and swings its hair and clothes. The whole body does not have to be visible; what is missing is drawn for you.'))
      const line = el('div', '', 'line')
      if (state.from) {
        const pic = el('img', '', 'from')
        pic.src = URL.createObjectURL(state.from)
        pic.onload = () => URL.revokeObjectURL(pic.src)
        pic.alt = 'The character'
        line.append(pic)
      }
      const use = (f?: File) => f && ((state.from = f), (state.seed = 7), show())
      line.append(
        button(state.from ? 'Another picture…' : 'Choose a picture…', () => void askFiles('A picture of one character', 'image/*').then(([f]) => use(f)), !state.from),
        button('Make a picture first…', () => ((draw = true), close())),
      )
      const name = el('input'),
        label = el('label', 'Name')
      name.value = state.name
      name.maxLength = 80
      name.placeholder = 'Avatar'
      name.oninput = () => (state.name = name.value)
      label.append(name)
      body.append(line, label, el('small', 'It works best with one character, seen from the front, with arms and hair that do not cover the body. Use only characters that you may use.'), ...model.busy.map((b) => el('p', b, 'warning')))
      const start = button('Make the character', () => ((go = true), close()), true)
      start.disabled = !state.from
      body.append(start)
    }
    show()
  })
  if (draw) return openImages(files, (f) => ((state.from = f), void extra.portrait(c, files, pages)))
  if (!go || !state.from) return
  const name = state.name.trim() || state.from.name.replace(/\.[^.]+$/, '').slice(0, 80) || 'Avatar'
  // The same picture again gives another try, not the same result.
  const again = state.last === state.from,
    seed = again ? (state.seed += 100) : state.seed
  const got = await job('Making the 3D character…', async (j) => {
    j.report(NaN, 'This runs on your computer and takes some minutes.')
    return unzip(await local('avatar', { model: model.id, name, seed }, j.signal, state.from, (d, t) => j.report(d, t)))
  })
  if (!got) return
  const made = got.get('avatar.vrm')
  if (!made) throw Error('No character came back.')
  state.last = state.from
  await addCharacter(new File([made], `${name.replace(/[\\/:*?"<>|]/g, ' ')}.vrm`, { type: 'model/gltf-binary' }))
  toast('Your character is on the timeline')
}
