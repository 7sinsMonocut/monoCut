// Models and optional features in one list, as in VS Code: search, install, choose, remove.
// What exists and whether it suits this computer comes from Local Tools (companion/extensions.py).
import { extra } from './actions'
import { emit, toast } from './bus'
import { button, el, select } from './controls'
import { sheet } from './jobs'
import { connected, local, onConnect } from './local'
import { change, onSettings, setting, SETTINGS, openSettings } from './settings'

export interface Extension {
  id: string; kind: string; name: string; version?: string; by?: string; license: string; about?: string; link?: string
  needs: { graphics?: number; memory?: number; processor?: boolean }
  own: boolean; /** Uses files from elsewhere on this computer, so there is nothing to remove. */ kept: boolean; noSale: boolean; size: number; installed: boolean; fits: 'good' | 'slow' | 'no'; why: string; busy: string[]
  /** What a separation model hears. */
  parts?: string[] | null
  /** This picture model can change a picture. */
  change?: boolean
  /** It can paint inside an area and leave the rest alone. */
  fill?: boolean
}
export interface State {
  machine: { cores: number; system: string; memory: number | null; memoryFree: number | null; cards: { name: string; total: number; free: number }[]; disk: number; power: 'light' | 'balanced' | 'full' }
  kinds: Record<string, string>
  extensions: Extension[]
  problems: string[]
  best: Record<string, string>
  used: Record<string, string | null>
  folder: string
  /** The software most models share is installed. */
  shared: boolean
}
let known: State | undefined,
  asked = 0
function take(s: State) {
  known = s
  asked = Date.now()
  // Which model does which work is an ordinary setting.
  for (const [kind, name] of Object.entries(s.kinds)) {
    const id = 'models.' + kind
    const options = (): [string, string][] => [['auto', 'Automatic: the best one that fits'], ...known!.extensions.filter((e) => e.kind === kind && e.installed).map((e): [string, string] => [e.id, e.name])]
    if (!SETTINGS.some((x) => x.id === id)) SETTINGS.push({ id, group: 'Local models', label: name, usual: 'auto', tools: true, options })
  }
  return s
}
/** What is installed and what fits. Asked again after a few seconds, because free memory changes. */
export async function extensions(fresh = false) {
  if (!known || fresh || Date.now() - asked > 8000) take(JSON.parse(await (await local('extensions-state', {}, new AbortController().signal)).text()))
  return known!
}
/** Models for a kind of work that are ready, the chosen one first. */
export async function ready(kind: string) {
  const s = await extensions()
  return s.extensions.filter((e) => e.kind === kind && e.installed && e.fits !== 'no').sort((a, b) => Number(b.id === s.used[kind]) - Number(a.id === s.used[kind]))
}

// --- The tab ---------------------------------------------------------------------
let root: HTMLElement | undefined,
  search = '',
  only = ''
interface Work { share: number; text: string; stop: AbortController }
/** Downloads go on while you edit. */
const working = new Map<string, Work>()
export function openExtensions(kind = '') {
  only = kind
  search = ''
  emit('shelf', 'Extensions')
  if (root?.isConnected) paint()
}
export const size = (mb: number) => (mb >= 1000 ? (mb / 1024).toFixed(1) + ' GB' : Math.max(1, Math.round(mb)) + ' MB')
async function run(task: 'install' | 'remove', e: Extension) {
  if (working.has(e.id)) return
  const work: Work = { share: NaN, text: task === 'install' ? 'Waiting to start' : 'Removing', stop: new AbortController() }
  working.set(e.id, work)
  paint()
  try {
    const got = await local('extensions-' + task, { id: e.id }, work.stop.signal, '', (share, text) => {
      Object.assign(work, { share, text: text ?? work.text })
      progress(e.id)
    })
    take(JSON.parse(await got.text()))
    toast(e.name + (task === 'install' ? ' is ready' : ' was removed'))
  } catch (error) {
    if (!work.stop.signal.aborted) emit('error', String((error as Error)?.message ?? error))
  } finally {
    working.delete(e.id)
    paint()
  }
}
export const fetching = (id: string) => working.has(id)
/** One after another. All of them show that they wait. */
export async function installAll(list: Extension[]) {
  const todo = list.filter((e) => !working.has(e.id))
  for (const e of todo) working.set(e.id, { share: NaN, text: 'Waiting for the others', stop: new AbortController() })
  paint()
  for (const e of todo) {
    const stopped = working.get(e.id)?.stop.signal.aborted
    working.delete(e.id)
    if (stopped) paint()
    else await run('install', e)
  }
}
function progress(id: string) {
  const work = working.get(id)
  for (const box of root?.querySelectorAll<HTMLElement>(`[data-work="${id}"]`) ?? []) {
    const bar = box.querySelector('progress')!
    if (Number.isNaN(work!.share)) bar.removeAttribute('value')
    else bar.value = work!.share
    box.querySelector('small')!.textContent = work!.text + (Number.isNaN(work!.share) ? '' : `, ${Math.round(work!.share * 100)}%`)
  }
}
function act(e: Extension) {
  const line = el('div', '', 'ext-act')
  if (working.has(e.id)) {
    const box = el('div', '', 'ext-work'),
      bar = el('progress'),
      stop = button('Cancel', () => working.get(e.id)?.stop.abort())
    bar.max = 1
    box.dataset.work = e.id
    box.append(bar, el('small'))
    line.append(box, stop)
  } else if (e.kept) {
    line.append(el('small', 'Added by you'))
  } else if (e.installed) {
    line.append(button('Remove', () => remove(e)))
  } else {
    const b = button('Install', () => void run('install', e), e.fits !== 'no')
    b.setAttribute('aria-label', 'Install ' + e.name)
    line.append(b)
  }
  return line
}
async function remove(e: Extension) {
  await sheet('Remove ' + e.name + '?', (body, close) => {
    const line = el('div', '', 'line')
    line.append(button('Remove', () => (close(), void run('remove', e)), true), button('Keep', close))
    body.append(el('p', `This frees ${size(e.size)}. You can install it again at any time. Your projects and recordings stay.`), line)
  })
}
const FITS = { good: 'Runs well here', slow: 'Slow here', no: 'Not for this computer' }
function row(e: Extension, s: State) {
  const item = el('article', '', 'ext'),
    head = el('button', '', 'ext-head'),
    facts = el('small', '', 'ext-facts')
  head.append(el('b', e.name), el('span', e.about ?? ''))
  head.title = 'Show details'
  head.onclick = () => void details(e, s)
  if (s.used[e.kind] === e.id) facts.append(el('i', 'In use', 'tag on'))
  facts.append(el('i', FITS[e.fits], 'tag ' + e.fits), document.createTextNode(size(e.size)))
  facts.title = e.why
  item.append(head, facts, act(e))
  return item
}
function details(e: Extension, s: State) {
  return sheet(e.name, (body, close) => {
    const table = el('dl', '', 'facts')
    const fact = (name: string, value: string) => table.append(el('dt', name), el('dd', value))
    fact('For', s.kinds[e.kind])
    if (e.by) fact('Made by', e.by)
    if (e.version) fact('Version', e.version)
    fact('License', e.license + (e.noSale ? '. Not for paid work or videos that earn money.' : ''))
    fact('Download', size(e.size) + (e.installed || s.shared || ['listen', 'voice', 'song', 'upscale'].includes(e.kind) ? '' : ', and once about 6 GB of software that all models share'))
    const needs = [e.needs.graphics ? `${e.needs.graphics} GB graphics memory${e.needs.processor ? ', or slowly without a graphics card' : ''}` : '', e.needs.memory ? e.needs.memory + ' GB memory' : ''].filter(Boolean)
    if (needs.length) fact('Needs', needs.join(', '))
    fact('On this computer', e.why)
    body.append(el('p', e.about ?? ''), table, ...e.busy.map((b) => el('p', b, 'warning')))
    if (e.link?.startsWith('https://')) {
      const a = el('a', 'Open the page of this model')
      a.href = e.link
      a.target = '_blank'
      a.rel = 'noreferrer'
      body.append(a)
    }
    const line = el('div', '', 'line')
    if (e.installed && s.used[e.kind] !== e.id && e.fits !== 'no') line.append(button('Use this one', () => (close(), void use(e.kind, e.id)), true))
    if (!working.has(e.id) && !e.kept) line.append(e.installed ? button('Remove', () => (close(), void remove(e))) : button('Install', () => (close(), void run('install', e)), true))
    body.append(line)
  })
}
async function use(kind: string, id: string) {
  await change('models.' + kind, id)
  await extensions(true)
  paint()
}
const POWER = { light: 'Light', balanced: 'Balanced', full: 'Full power' }
function machine(s: State) {
  const m = s.machine,
    box = el('div', '', 'machine'),
    card = m.cards[0]
  const meter = (name: string, total: number, free: number) => {
    const line = el('div', '', 'meter'),
      bar = el('i')
    bar.style.width = Math.min(100, Math.max(2, (1 - free / total) * 100)) + '%'
    const track = el('span', '', 'track')
    track.append(bar)
    line.append(el('small', name), track, el('small', `${free.toFixed(1)} of ${Math.round(total)} GB free`))
    return line
  }
  const head = el('div', '', 'machine-head')
  head.append(el('b', 'This computer'), button(POWER[m.power], () => void openSettings('performance')))
  head.lastElementChild!.setAttribute('title', 'How much of the computer models may use')
  box.append(head)
  if (card) box.append(meter(card.name.replace(/NVIDIA |GeForce /g, ''), card.total, card.free))
  else box.append(el('small', 'No graphics card for models was found. Small models run on the processor.'))
  if (m.memory && m.memoryFree !== null) box.append(meter('Memory', m.memory, m.memoryFree))
  box.append(el('small', `${Math.round(m.disk)} GB of disk space free. One model works at a time and leaves memory when it is done.`))
  return box
}
const folded = new Map<string, boolean>()
function group(title: string, list: HTMLElement[], open = true) {
  const d = el('details', '', 'ext-group'),
    s = el('summary', title)
  d.open = folded.get(title) ?? open
  s.onclick = () => folded.set(title, !d.open)
  s.append(el('small', String(list.length)))
  d.append(s, ...list)
  return d
}
function features(words: string[]) {
  return SETTINGS.filter((s) => s.id.startsWith('features.') && words.every((w) => (s.label + ' ' + s.note).toLowerCase().includes(w))).map((s) => {
    const item = el('article', '', 'ext'),
      label = el('label', '', 'ext-head'),
      box = el('input')
    box.type = 'checkbox'
    box.checked = setting(s.id) as boolean
    box.onchange = () => void change(s.id, box.checked)
    const text = el('span')
    text.append(el('b', s.label), el('span', s.note))
    label.append(text, box)
    item.append(label)
    return item
  })
}
function paint() {
  if (!root?.isConnected) return
  const body = root.querySelector<HTMLElement>('.ext-list')!,
    words = search.toLowerCase().split(/\s+/).filter(Boolean),
    out: HTMLElement[] = []
  const mine = only ? [] : features(words)
  if (known) {
    const s = known
    const list = s.extensions.filter((e) => (!only || e.kind === only) && words.every((w) => [e.name, e.about, e.by, s.kinds[e.kind], e.kind].join(' ').toLowerCase().includes(w)))
      .sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name))
    const best = new Set(Object.values(s.best)),
      have = list.filter((e) => e.installed),
      good = list.filter((e) => !e.installed && best.has(e.id)),
      rest = list.filter((e) => !e.installed && !best.has(e.id))
    if (!words.length && !only) out.push(machine(s))
    if (have.length) out.push(group('Installed', have.map((e) => row(e, s))))
    if (good.length) out.push(group('Recommended for this computer', good.map((e) => row(e, s))))
    if (rest.length) out.push(group('More', rest.map((e) => row(e, s)), !!words.length || !!only))
    if (!list.length && !mine.length) out.push(el('p', 'Nothing was found.'))
    for (const p of s.problems) out.push(el('p', p, 'warning'))
  }
  if (mine.length) out.push(group('Part of monoCut', mine))
  if (!connected || (known && !known.extensions.some((e) => e.installed) && !words.length)) {
    const card = el('div', '', 'setup-card')
    card.append(el('b', 'AI tools'), el('p', 'Captions from speech, backgrounds removed, voice and music apart, smooth slow motion. On your own computer, nothing is uploaded.'), button('Set up AI tools…', () => emit('cmd', 'ai-setup'), true))
    out.unshift(card)
  }
  if (connected && known && !words.length) out.push(el('small', 'Add your own models as JSON files in ' + known.folder))
  body.replaceChildren(...out)
  for (const id of working.keys()) progress(id)
}
export function shelfTab(place: HTMLElement) {
  root = place
  const input = el('input')
  input.type = 'search'
  input.placeholder = 'Search extensions'
  input.setAttribute('aria-label', 'Search extensions')
  input.value = search
  input.oninput = () => ((search = input.value), paint())
  place.append(input)
  if (connected) {
    const kinds = select('Show', only, [['', 'Everything'], ...Object.entries(known?.kinds ?? {})], (v) => ((only = v), paint()))
    kinds.classList.add('ext-kind')
    place.append(kinds)
    const fill = () => {
      const pick = kinds.querySelector('select')!
      if (pick.options.length < 2) for (const [id, name] of Object.entries(known!.kinds)) pick.add(new Option(name, id, false, id === only))
    }
    const list = el('div', '', 'ext-list')
    list.append(el('p', 'Looking at this computer…'))
    place.append(list)
    extensions(true).then(() => (fill(), paint()), (e) => list.replaceChildren(el('p', String((e as Error)?.message ?? e), 'warning')))
  } else place.append(el('div', '', 'ext-list'))
  paint()
  onSettings(() => {
    if (!place.isConnected || root !== place) return false
    paint()
  })
}
extra.settings = () => openSettings('', connected ? extensions() : undefined)
extra.extensions = () => openExtensions()
// The tab was drawn without the tools.
onConnect(() => {
  if (!root?.isConnected) return
  const place = root
  place.replaceChildren()
  shelfTab(place)
})
