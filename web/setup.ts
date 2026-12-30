// "Set up AI tools": one window from nothing to working models. The desktop program fetches what is needed itself
// (desktop/src/tools.rs). In a browser the window says how to get there.
import { extra } from './actions'
import { button, el } from './controls'
import { desktop } from './desktop'
import { touch } from './device'
import { extensions, fetching, installAll, openExtensions, size, type Extension, type State } from './extensions'
import { sheet } from './jobs'
import { connect, connected, local } from './local'

const PAGE = 'https://github.com/7sinsMonocut/monoCut/'
/** What a person gets, in the order most people want it. */
const WISHES: [kind: string, name: string][] = [
  ['listen', 'Captions from speech'], ['cutout', 'Remove backgrounds'], ['stems', 'Separate voice and music'], ['motion', 'Smooth slow motion'],
  ['upscale', 'Enlarge pictures'], ['voice', 'Read text in a copied voice'], ['revoice', 'Change a voice'], ['images', 'Make and change pictures'],
  ['song', 'Make songs'], ['avatar', '3D avatar from a picture'],
]
const FIRST = ['listen', 'cutout', 'stems', 'motion']
/** Software that comes with the first model, in MB at most. Most kinds share one copy (companion/ai.py), these have their own. */
const SHARED = 6000,
  OWN: Record<string, number> = { listen: 0, voice: 6000, song: 5000, upscale: 6000 }

interface Now { ready: boolean; running: boolean; text: string; share: number | null; problem: string }
const ask = async (what = '') => {
  const got = await fetch('/tools' + what, what ? { method: 'POST', body: '' } : {})
  if (!got.ok) throw Error('The program does not answer.')
  return (await got.json()) as Now
}
const rest = (ms: number) => new Promise((r) => setTimeout(r, ms))
const words = (e: unknown) => String((e as Error)?.message ?? e)

/** Python and FFmpeg. `report` hears what happens. */
async function prepare(signal: AbortSignal, report: (share: number, text: string) => void) {
  signal.addEventListener('abort', () => void ask('/stop').catch(() => {}), { once: true })
  let now = await ask('/setup')
  while (now.running) {
    report(now.share ?? NaN, now.text)
    await rest(300)
    now = await ask()
  }
  signal.throwIfAborted()
  if (!now.ready) throw Error(now.problem || 'The tools are not ready.')
  await media(signal, report)
  await connect()
}
const media = (signal: AbortSignal, report: (share: number, text: string) => void) => local('media-setup', {}, signal, '', (share, text) => report(share, text ?? ''))

/** The model for a wish: the best one that suits this computer and may be used for videos that earn money. */
const pick = (s: State, kind: string) => {
  const fits = s.extensions.filter((e) => e.kind === kind && e.fits !== 'no' && !e.noSale)
  return fits.find((e) => e.id === s.best[kind]) ?? fits.sort((a, b) => Number(b.fits === 'good') - Number(a.fits === 'good') || b.size - a.size)[0]
}
const download = (s: State, all: Extension[]) =>
  all.reduce((n, e) => n + e.size + (OWN[e.kind] ?? 0), 0) + (!s.shared && all.some((e) => !(e.kind in OWN)) ? SHARED : 0)
function choose(body: HTMLElement, s: State, close: () => void) {
  const chosen = new Map<string, Extension>(),
    list = el('div', '', 'setup-list'),
    sum = el('p', '', 'setup-sum'),
    go = button('Install', () => {
      const all = [...chosen.values()]
      close()
      openExtensions()
      void installAll(all)
    }, true)
  // Unpacking takes a little more than the download.
  const room = s.machine.disk * 1024 - 4000
  const count = () => {
    const all = [...chosen.values()],
      need = download(s, all)
    sum.textContent = !all.length ? 'Choose what you want. You can add and remove everything later under Extensions.' : `Up to ${size(need)} to download, with the software the models need. ${Math.round(s.machine.disk)} GB is free on this computer.${need > room ? ' That is not enough room.' : ' You can go on editing meanwhile.'}`
    go.disabled = !all.length || need > room
  }
  for (const [kind, name] of WISHES) {
    const have = s.extensions.some((e) => e.kind === kind && e.installed),
      e = pick(s, kind),
      row = el('label', '', 'setup-row'),
      box = el('input'),
      text = el('span')
    box.type = 'checkbox'
    box.disabled = have || !e || fetching(e.id)
    box.checked = have || (!!e && (fetching(e.id) || (FIRST.includes(kind) && (e.fits === 'good' || kind === 'listen'))))
    if (box.checked && !box.disabled) {
      if (download(s, [...chosen.values(), e!]) < room) chosen.set(kind, e!)
      else box.checked = false
    }
    box.onchange = () => {
      if (box.checked) chosen.set(kind, e!)
      else chosen.delete(kind)
      count()
    }
    const note = have ? 'Installed' : !e ? 'Needs a stronger graphics card or more memory' : fetching(e.id) ? 'Being installed' : `${e.name}, ${size(e.size)}${e.fits === 'slow' ? '. Slow on this computer' : ''}`
    text.append(el('b', name), el('small', note))
    row.append(box, text)
    list.append(row)
  }
  const line = el('div', '', 'line')
  line.append(go, button('Later', close))
  body.replaceChildren(el('p', 'The tools are ready. Which of them should monoCut install?'), list, sum, line)
  count()
}
function begin(body: HTMLElement, close: () => void) {
  const bar = el('progress'),
    note = el('p', '', 'setup-note'),
    line = el('div', '', 'line'),
    stop = new AbortController()
  bar.max = 1
  line.append(button('Cancel', () => stop.abort()))
  body.replaceChildren(el('p', 'This takes a few minutes, depending on your internet connection.'), bar, note, line)
  const report = (share: number, text: string) => {
    if (Number.isNaN(share)) bar.removeAttribute('value')
    else bar.value = share
    note.textContent = text + (Number.isNaN(share) ? '' : `, ${Math.round(share * 100)}%`)
  }
  report(NaN, 'Starting')
  body.closest('dialog')?.addEventListener('close', () => stop.abort(), { once: true })
  return prepare(stop.signal, report).then(() => next(body, close), (e) => {
    if (body.isConnected) hello(body, close, stop.signal.aborted ? '' : words(e))
  })
}
async function next(body: HTMLElement, close: () => void) {
  body.replaceChildren(el('p', 'Looking at this computer…'))
  try {
    choose(body, await extensions(true), close)
  } catch (e) {
    body.replaceChildren(el('p', words(e), 'problem'), button('Try again', () => void next(body, close)))
  }
}
function link(text: string, to: string, main = false) {
  const a = el('a', text, main ? 'button primary' : '')
  a.href = to
  a.target = '_blank'
  a.rel = 'noreferrer'
  return a
}
function hello(body: HTMLElement, close: () => void, problem = '') {
  const can = el('p', 'With AI tools monoCut can write captions from speech, remove backgrounds, separate voice and music, make slow motion smooth and more. They run on your own computer: nothing is uploaded, and there is no account and no fee.')
  const line = el('div', '', 'line')
  if (desktop) {
    line.append(button('Set up', () => void begin(body, close), true), button('Not now', close))
    body.replaceChildren(
      can,
      ...(problem ? [el('p', problem, 'problem')] : []),
      el('p', 'monoCut downloads Python and FFmpeg, two free programs, about 120 MB. They go into the folder .monocut in your home folder and change nothing else on this computer. After that you choose the tools.'),
      line,
      link('How this works, and how to do it by hand', PAGE + 'blob/main/docs/ai-tools.md'),
    )
    return
  }
  if (touch) return body.replaceChildren(can, el('p', 'They need a computer with Windows, macOS or Linux. Everything else in monoCut works here as well.'))
  line.append(link('Get monoCut for your computer', PAGE + 'releases', true))
  const steps = el('ol', '', 'setup-steps')
  steps.append(...['Install the desktop program and open it.', 'Choose Extensions, then Set up AI tools.', 'Choose what you want. monoCut fetches the rest.'].map((s) => el('li', s)))
  body.replaceChildren(can, el('p', 'A web page is not allowed to start programs on your computer, so this needs the desktop program:'), steps, line, link('Or keep the browser and set it up by hand', PAGE + 'blob/main/docs/ai-tools.md'))
}
export function openSetup() {
  return sheet('Set up AI tools', (body, close) => {
    body.classList.add('setup')
    if (connected) void next(body, close)
    else hello(body, close)
  })
}
extra['ai-setup'] = () => openSetup()
