// Settings live in one JSON text with comments, like in VS Code. The window below edits the same text.
// With Local Tools it is the file ~/.monocut/settings.json, otherwise it stays in this browser.
import { extra } from './actions'
import { emit, toast } from './bus'
import { button, el } from './controls'
import { maxEdge, showEverything } from './device'
import { lightCopies } from './light'
import { sheet } from './jobs'
import { connected, onConnect, settingsFile } from './local'

type Value = string | number | boolean | Record<string, string>
const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b)
export interface Setting {
  id: string
  group: string
  label: string
  note?: string
  usual: Value
  /** Possible values with their names. */
  options?: () => [Value, string][]
  range?: [number, number]
  /** Its name in the editor itself, for settings that are not read here. */
  editor?: string
  /** Only does something with Local Tools. */
  tools?: boolean
}
/** A frame of any size, the way src/settings.rs reads it. */
const ownFrame = (v: string) => /^\d{2,4}x\d{2,4}$/.test(v) && v.split('x').every((n) => Number(n) >= 16 && Number(n) <= 8192)
const pairs = (list: [Value, string][]) => () => list
/** Feature modules add their settings here. */
export const SETTINGS: Setting[] = [
  { id: 'interface.colors', group: 'Interface', label: 'Interface colors', usual: '', editor: 'colors', options: pairs([['', 'Dark with blue'], ['mono', 'Monochrome']]) },
  { id: 'interface.workspace', group: 'Interface', label: 'Workspace', note: 'How the panels are arranged.', usual: '', editor: 'workspace', options: pairs([['', 'Editing'], ['color', 'Color'], ['effects', 'Effects'], ['audio', 'Audio'], ['text', 'Text'], ['review', 'Review']]) },
  { id: 'keyboard.set', group: 'Keyboard', label: 'Key set', note: 'The keys of Premiere Pro, or the ones of monoCut.', usual: '', editor: 'keys', options: pairs([['', 'monoCut'], ['premiere', 'Premiere Pro']]) },
  { id: 'keyboard.custom', group: 'Keyboard', label: 'Your own keys', note: 'Written as JSON: { "split": "S, Ctrl B" }. An empty text takes the keys away.', usual: {}, editor: 'own_keys' },
  { id: 'interface.tools', group: 'Interface', label: 'Tools to show', note: 'Tools that cannot work on this device are left out of menus, tabs and search.', usual: 'fitting', options: pairs([['fitting', 'The ones that work here'], ['all', 'All of them']]) },
  { id: 'interface.lowPower', group: 'Interface', label: 'Low power', note: 'Smaller previews and exports for slow computers.', usual: false, editor: 'eco' },
  { id: 'project.frame', group: 'Projects', label: 'Frame shape', usual: 'source', note: 'Or a size of its own, written as "2048x858" in the settings file.', editor: 'frame', options: () => {
      const own = String(values['project.frame'] ?? '')
      return [['source', 'Same as first clip'], ['16:9', '16:9 landscape'], ['9:16', '9:16 vertical'], ['1:1', '1:1 square'], ['4:5', '4:5 portrait'], ['4:3', '4:3 classic'], ['21:9', '21:9 cinema'], ...(ownFrame(own) ? [[own, own.replace('x', ' × ')] as [Value, string]] : [])]
    } },
  { id: 'project.autosave', group: 'Projects', label: 'Autosave on this device', note: 'Clearing the site data of this browser removes autosaved projects. Save a .monocut file for anything you want to keep.', usual: true, editor: 'autosave' },
  { id: 'project.addImports', group: 'Projects', label: 'Add imports to timeline', usual: true, editor: 'append' },
  { id: 'playback.loop', group: 'Playback', label: 'Loop playback', usual: false, editor: 'repeat' },
  { id: 'playback.step', group: 'Playback', label: 'Arrow key step', usual: 1, editor: 'step', options: pairs([[1, '1 second'], [5, '5 seconds'], [10, '10 seconds']]) },
  { id: 'playback.lightCopies', group: 'Playback', label: 'Light copies of large videos', note: 'The preview plays small copies of videos larger than 1080p. The export always reads the original files.', usual: 'auto', options: pairs([['auto', 'On phones and small computers'], ['always', 'Always'], ['never', 'Never']]) },
  { id: 'export.format', group: 'Export', label: 'Usual format', usual: 'webm', editor: 'format', options: pairs([['mp4', 'MP4'], ['webm', 'WebM'], ['gif', 'GIF'], ['wav', 'WAV, sound only']]) },
  { id: 'export.longEdge', group: 'Export', label: 'Usual size', usual: 1280, editor: 'edge', options: () => ([[854, '480p'], [1280, '720p'], [1920, '1080p'], [2560, '1440p'], [3840, '4K']] as [number, string][]).filter(([n]) => n <= Math.max(maxEdge(), Number(values['export.longEdge']) || 0)) },
  { id: 'export.framesPerSecond', group: 'Export', label: 'Usual frame rate', usual: 30, editor: 'fps', options: pairs([[24, '24'], [25, '25'], [30, '30'], [48, '48'], [60, '60']]) },
  { id: 'export.megabits', group: 'Export', label: 'Usual quality', note: 'Megabits per second.', usual: 3, editor: 'mbps', options: pairs([1, 3, 6, 12, 24, 50].map((n) => [n, n + ' Mbit/s'])) },
  { id: 'performance.mode', group: 'Local models', label: 'How much of the computer to use', note: 'Automatic looks at your graphics card and memory.', usual: 'auto', tools: true, options: pairs([['auto', 'Automatic'], ['light', 'Light: small models and pictures'], ['balanced', 'Balanced'], ['full', 'Full power']]) },
  { id: 'performance.maxGraphicsMemory', group: 'Local models', label: 'Graphics memory to use, in GB', note: '0 uses all of it.', usual: 0, range: [0, 1024], tools: true },
  { id: 'performance.keepMemoryFree', group: 'Local models', label: 'Memory to keep free, in percent', note: 'A job that would use more is stopped before the computer hangs.', usual: 8, range: [2, 60], tools: true },
]

// --- The text ----------------------------------------------------------------
const KEY = 'monocut.settings.json'
const EMPTY = '// monoCut settings. Anything that is not listed uses its usual value.\n{\n}\n'
const TOKEN = /"(?:\\.|[^"\\\n])*"|\/\/[^\n]*|\/\*[\s\S]*?\*\/|[{}[\],:]|[^\s{}[\],:"/]+|\S/g
interface Token { text: string; at: number }
const tokens = (text: string): Token[] => [...text.matchAll(TOKEN)].map((m) => ({ text: m[0], at: m.index! })).filter((t) => !/^\/[/*]/.test(t.text))
/** JSON with `//` and block comments, and a comma after the last entry. */
export function parse(text: string): Record<string, unknown> {
  const list = tokens(text)
  if (!list.length) return {}
  const clean = list.filter((t, i) => !(t.text === ',' && /^[}\]]$/.test(list[i + 1]?.text ?? ''))).map((t) => t.text).join(' ')
  let got: unknown
  try {
    got = JSON.parse(clean)
  } catch {
    // Find the first entry that does not fit, for a useful message.
    let good = 0
    for (let i = 1; i <= list.length; i++) {
      try {
        JSON.parse(list.slice(0, i).map((t) => t.text).join(' '))
        good = i
      } catch (e) {
        if (!/end of|unexpected end|unterminated|expected/i.test(String(e))) break
      }
    }
    const at = list[Math.min(good, list.length - 1)].at
    throw Error(`The settings are not valid JSON. Check quotes and commas${good ? ' near line ' + text.slice(0, at).split('\n').length : ''}.`)
  }
  if (!got || typeof got !== 'object' || Array.isArray(got)) throw Error('The settings have to be one object in { }.')
  return got as Record<string, unknown>
}
/** The same text with one entry changed, or removed when `value` is undefined. Comments stay. */
export function patch(text: string, id: string, value?: unknown) {
  if (!tokens(text).length) text = EMPTY
  const list = tokens(text)
  let depth = 0
  for (let i = 0; i < list.length; i++) {
    const t = list[i]
    if (depth === 1 && t.text === JSON.stringify(id) && list[i + 1]?.text === ':') {
      // The value ends at the comma or bracket on this level.
      let end = i + 2, inner = 0
      for (; end < list.length; end++) {
        if (!inner && /^[,}]$/.test(list[end].text)) break
        if (/^[{[]$/.test(list[end].text)) inner++
        if (/^[}\]]$/.test(list[end].text)) inner--
      }
      const last = list[end - 1], stop = last.at + last.text.length
      if (value !== undefined) return text.slice(0, list[i + 2].at) + JSON.stringify(value) + text.slice(stop)
      const from = Math.max(text.lastIndexOf('\n', t.at), list[i - 1].at),
        to = list[end]?.text === ',' ? list[end].at + 1 : stop
      return text.slice(0, from + (text[from] === '\n' ? 0 : 1)) + text.slice(to)
    }
    if (/^[{[]$/.test(t.text)) depth++
    if (/^[}\]]$/.test(t.text)) depth--
  }
  if (value === undefined) return text
  const close = list[list.length - 1], before = list[list.length - 2]
  const head = text.slice(0, before.at + before.text.length), rest = text.slice(before.at + before.text.length, close.at).trimEnd()
  return head + (/^[{,]$/.test(before.text) ? '' : ',') + rest + `\n  ${JSON.stringify(id)}: ${JSON.stringify(value)}\n` + text.slice(close.at)
}

// --- Values --------------------------------------------------------------------
let text = '',
  values: Record<string, unknown> = {},
  problem = '',
  started: Promise<void> | undefined
const fits = (s: Setting, v: unknown): v is Value =>
  s.options ? s.options().some(([o]) => o === v) || (s.id.startsWith('models.') && typeof v === 'string') || (s.id === 'project.frame' && typeof v === 'string' && ownFrame(v))
  : typeof s.usual === 'object' ? !!v && typeof v === 'object' && !Array.isArray(v) && Object.values(v).every((x) => typeof x === 'string')
  : typeof v === typeof s.usual && (typeof v !== 'number' || (Number.isFinite(v) && v >= (s.range?.[0] ?? -Infinity) && v <= (s.range?.[1] ?? Infinity)))
export function setting(id: string): Value {
  const s = SETTINGS.find((x) => x.id === id)!
  return fits(s, values[id]) ? (values[id] as Value) : s.usual
}
const watchers = new Set<() => void>()
/** Called after any change until it returns false. */
export const onSettings = (fn: () => boolean | void) => {
  const run = () => void (fn() === false && watchers.delete(run))
  watchers.add(run)
}
/** Hand the values over to the editor: all of them at the start, later only the changed ones, because an open project has its own. */
function apply(before?: Map<string, Value>) {
  lightCopies(String(setting('playback.lightCopies')))
  showEverything(setting('interface.tools') === 'all')
  const out: Record<string, unknown> = {},
    plugins: Record<string, boolean> = {}
  for (const s of SETTINGS) {
    if (s.editor?.startsWith('plugins.')) plugins[s.editor.slice(8)] = setting(s.id) as boolean
    else if (s.editor && !(before && same(before.get(s.id), setting(s.id)))) out[s.editor] = setting(s.id)
  }
  emit('settings', { ...out, plugins })
  for (const run of [...watchers]) run()
}
async function store(next: string) {
  const got = parse(next), before = new Map(SETTINGS.map((s) => [s.id, setting(s.id)]))
  text = next
  values = got
  problem = ''
  try {
    localStorage.setItem(KEY, next)
  } catch {
    // A full or blocked store only means that the file is the one copy.
  }
  apply(before)
  if (connected) await settingsFile(next)
}
let queue: Promise<unknown> = Promise.resolve()
export function change(id: string, value: Value | undefined) {
  const s = SETTINGS.find((x) => x.id === id)
  return (queue = queue.then(async () => {
    await started
    if (problem) throw Error(problem + ' Correct it with "Edit as JSON" first.')
    // The usual value needs no entry.
    const next = patch(text, id, same(value, s?.usual) ? undefined : value)
    if (next !== text) await store(next)
  }).catch((e) => emit('error', String((e as Error)?.message ?? e))))
}

interface Start { now: Record<string, unknown>; usual: Record<string, unknown>; plugins: { id: string; name: string; version: string; about: string }[] }
extra['settings-start'] = (c) => (started = (async () => {
  const start = c as unknown as Start
  for (const p of start.plugins) SETTINGS.push({ id: 'features.' + p.id, group: 'Optional features', label: p.name + ' · v' + p.version, note: p.about + '. Stays on this device.', usual: false, editor: 'plugins.' + p.id })
  for (const s of SETTINGS) if (s.editor && s.editor in start.usual) s.usual = start.usual[s.editor] as Value
  try {
    text = localStorage.getItem(KEY) ?? ''
  } catch {
    text = ''
  }
  let file = false
  if (connected)
    try {
      const got = await settingsFile()
      file = !!got.text.trim()
      if (file) text = got.text
    } catch {
      // The copy in this browser is used.
    }
  if (text.trim())
    try {
      values = parse(text)
    } catch (e) {
      problem = (e as Error).message
      return
    }
  else {
    // First start with a settings file: take over what was set before.
    for (const s of SETTINGS) {
      const plugin = s.editor?.startsWith('plugins.'),
        now = plugin ? (start.now.plugins as Record<string, boolean>)?.[s.editor!.slice(8)] : s.editor && start.now[s.editor]
      if (now !== undefined && !same(now, s.usual) && fits(s, now)) text = patch(text, s.id, now)
    }
    if (!text) return
    values = parse(text)
  }
  apply()
  if (connected && !file) await settingsFile(text)
})())
/** Something was changed elsewhere in the editor, such as the loop button. */
extra['settings-changed'] = async (c) => {
  await started
  if (problem) return
  const changed = c as unknown as Record<string, unknown>
  for (const s of SETTINGS) {
    const plugins = changed.plugins as Record<string, boolean> | undefined
    const now = s.editor?.startsWith('plugins.') ? plugins && (plugins[s.editor.slice(8)] ?? false) : s.editor && changed[s.editor]
    if (now !== undefined && fits(s, now) && !same(now, setting(s.id))) void change(s.id, now)
  }
}

/** The tools became ready while the editor is open: their file counts, or gets what is set here. */
onConnect(async () => {
  await started
  const got = await settingsFile().catch(() => undefined)
  if (got?.text.trim()) await store(got.text).catch(() => {})
  else if (text) await settingsFile(text).catch(() => {})
})

// --- The window ------------------------------------------------------------------
/** `later` adds settings that are only known after a moment. */
export function openSettings(find = '', later?: Promise<unknown>) {
  return sheet('Settings', (body, close) => {
    let json = false
    const search = el('input'),
      list = el('div', '', 'settings-list'),
      bar = el('div', '', 'settings-bar'),
      flip = button('', () => ((json = !json), draw()))
    search.type = 'search'
    search.placeholder = 'Search settings'
    search.setAttribute('aria-label', 'Search settings')
    search.value = find
    search.oninput = () => draw()
    bar.append(search, flip)
    const done = button('Done', close, true)
    done.classList.add('go')
    body.append(bar, list, done)
    const draw = () => {
      search.hidden = json
      done.hidden = json
      flip.textContent = json ? 'Back to the list' : 'Edit as JSON'
      list.replaceChildren(...(json || problem ? asText() : asList()))
    }
    function asList() {
      const words = search.value.toLowerCase().split(/\s+/).filter(Boolean),
        out: HTMLElement[] = []
      let group = ''
      const shown = SETTINGS.filter((s) => (!s.tools || connected) && words.every((w) => [s.id, s.label, s.group, s.note].join(' ').toLowerCase().includes(w)))
      for (const name of [...new Set(shown.map((s) => s.group))])
        for (const s of shown.filter((x) => x.group === name)) {
          if (group !== name) out.push(el('h3', (group = name)))
          out.push(line(s))
        }
      if (!out.length) out.push(el('p', 'No setting has these words.'))
      if (!connected) out.push(el('small', 'Settings stay in this browser. With AI tools set up they are a file you can copy to another computer.'))
      return out
    }
    function line(s: Setting) {
      const row = el('div', '', 'setting'),
        label = el('label', s.label),
        reset = button('Reset', () => set(undefined))
      const mark = () => {
        const own = s.id in values
        row.classList.toggle('own', own)
        reset.hidden = !own
      }
      const set = (v: Value | undefined) => void change(s.id, v).then(() => (mark(), v === undefined && draw()))
      const now = setting(s.id)
      let input: HTMLElement
      if (typeof s.usual === 'object') input = button('Edit as JSON', () => ((json = true), draw()))
      else if (s.options) {
        const pick = (input = el('select')),
          options = s.options()
        options.forEach(([v, name], i) => pick.add(new Option(name, String(v), false, options[i][0] === now)))
        pick.onchange = () => set(options[pick.selectedIndex][0])
      } else {
        const field = (input = el('input'))
        if (typeof s.usual === 'boolean') {
          field.type = 'checkbox'
          field.checked = now as boolean
          field.onchange = () => set(field.checked)
        } else {
          field.type = typeof s.usual === 'number' ? 'number' : 'text'
          field.value = String(now)
          if (s.range) [field.min, field.max] = s.range.map(String)
          field.onchange = () => {
            const v = typeof s.usual === 'number' ? field.valueAsNumber : field.value
            if (fits(s, v)) set(v)
            else field.value = String(setting(s.id))
          }
        }
      }
      label.append(input)
      row.append(label, el('small', s.note ?? ''), el('code', s.id), reset)
      mark()
      return row
    }
    function asText() {
      const area = el('textarea', '', 'settings-json'),
        note = el('p', problem || (connected ? 'This is the file .monocut/settings.json in your home folder.' : 'These settings are kept in this browser.'), problem ? 'problem' : ''),
        names = el('details')
      area.value = text || EMPTY
      area.spellcheck = false
      area.setAttribute('aria-label', 'Settings as JSON')
      area.onkeydown = (e) => {
        if (e.key === 'Tab' && !e.shiftKey) {
          e.preventDefault()
          area.setRangeText('  ', area.selectionStart, area.selectionEnd, 'end')
        }
        if (e.key === 's' && (e.ctrlKey || e.metaKey)) (e.preventDefault(), void keep())
      }
      const keep = async () => {
        try {
          await store(area.value)
          const odd = Object.keys(values).filter((id) => {
            const s = SETTINGS.find((x) => x.id === id)
            return s ? !fits(s, values[id]) : !id.startsWith('models.')
          })
          note.className = odd.length ? 'warning' : ''
          note.textContent = odd.length ? 'Saved. These entries are unknown or have a value that is not possible, so they do nothing: ' + odd.join(', ') : 'Saved.'
        } catch (e) {
          note.className = 'problem'
          note.textContent = (e as Error).message
        }
      }
      names.append(el('summary', 'All settings and their values'))
      const table = el('div', '', 'settings-names')
      for (const s of SETTINGS)
        table.append(el('code', JSON.stringify(s.id)), el('small', s.options ? s.options().map(([v]) => JSON.stringify(v)).join('  ') : typeof s.usual === 'boolean' ? 'true  false' : typeof s.usual === 'object' ? '{ "command": "keys" }' : s.range ? s.range.join(' to ') : 'text'))
      names.append(table)
      const line = el('div', '', 'line')
      line.append(button('Save the settings', keep, true), button('Copy', () => void navigator.clipboard.writeText(area.value).then(() => toast('Settings copied'))))
      return [note, area, line, names]
    }
    draw()
    void later?.then(() => json || draw(), () => {})
    if (!json && !problem) search.focus()
  })
}
