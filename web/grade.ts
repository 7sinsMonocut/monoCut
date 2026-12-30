// The Color workspace: grade nodes with wheels, curves, color selection and windows for the
// selected item, or for the whole video. Everything is stored in the look of that item.
import { extra } from './actions'
import { emit, toast } from './bus'
import { browse, el, hot } from './controls'
import { findClip } from './draw'
import { keepLut, luts, parseCube } from './fx'
import { fit, measure, solve } from './match'
import { capture, monitorTime, onFrame, peekAt, sequence } from './monitor'
import { boxOf, pickPoint, view } from './gizmo'
import { job } from './jobs'
import { clampProp, putKey, value, type Curve, type Look } from './look'
import { CAMERAS, FIELDS, floats, HUE_CURVES, isNodeName, LAID, LOGS, MIXER, NODES, order, PARTS, RGB_CURVES, WHEELS, wheelTitle, type Peek } from './nodes'
import { scope } from './scopes'
import { HOME, SPACES, spaceName } from './spaces'
import { stills } from './stills'
import { choose, ClipTarget, LayerTarget, MasterTarget, onSelection, target } from './target'
import { follow, lostNote, putTrack, videoFile, type Spot } from './track'

let root: HTMLElement | null = null
let syncs: (() => void)[] = []
let node = 1
type Line = (typeof RGB_CURVES | typeof HUE_CURVES)[number]
let look = 'wheels',
  line = 'm' as Line,
  side = 'select'
let matte = false

/** The node being worked on. A look without nodes shows an empty first one. */
const nodes = () => (order(target().look).length ? order(target().look) : [1])
const at = () => (nodes().includes(node) ? node : (node = nodes()[nodes().length - 1]))
const full = (name: string) => `n${at()}.${name}`
const get = (name: string) => target().get(full(name))
const mark = (name: string) => target().text(full(name))
function change(fn: (look: Look) => void, tag = '') {
  const list = nodes().join(',')
  target().change((look) => {
    const s = (look.s ??= {})
    s.nodes ||= list
    fn(look)
  }, tag && 'grade' + at() + tag)
}
export function set(values: Record<string, number>, tag = Object.keys(values)[0]) {
  const time = target().time,
    own = Object.entries(values).map(([name, v]) => [full(name), v] as const)
  change((look) => {
    for (const [name, raw] of own) {
      const v = clampProp(name, raw)
      if (look.k?.[name]?.length) putKey(look, name, time, v)
      else (look.v ??= {})[name] = v
    }
  }, tag)
}
const flag = (name: string, on: boolean | string) => {
  const id = full(name)
  change((look) => (look.s![id] = on === true ? '1' : on || ''))
}
const reset = (names: string[]) => {
  const own = names.map(full)
  change((look) => {
    for (const n of own) (delete look.v?.[n], delete look.k?.[n], delete look.s?.[n], delete look.c?.[n])
  })
}
/** Everything that belongs to one node. */
const parts = (id: number) => (name: string) => name.startsWith(`n${id}.`)
function each(look: Look, fn: (part: Record<string, unknown>, name: string) => void) {
  for (const part of [look.v, look.k, look.s, look.c]) if (part) for (const name of Object.keys(part)) fn(part as Record<string, unknown>, name)
}

// --- Nodes ------------------------------------------------------------------------
function add(copy = false) {
  const list = nodes(),
    free = Array.from({ length: NODES }, (_, i) => i + 1).find((i) => !list.includes(i)),
    from = at()
  if (!free) return toast(`A grade has up to ${NODES} nodes`)
  const next = [...list]
  next.splice(list.indexOf(from) + 1, 0, free)
  change((look) => {
    look.s!.nodes = next.join(',')
    each(look, (part, name) => {
      if (parts(free)(name)) delete part[name]
    })
    if (copy) each(look, (part, name) => parts(from)(name) && (part[`n${free}.` + name.slice(name.indexOf('.') + 1)] = structuredClone(part[name])))
  })
  node = free
  refresh()
}
function remove() {
  const id = at(),
    list = nodes(),
    next = list.filter((n) => n !== id)
  node = next[Math.max(0, list.indexOf(id) - 1)] ?? 1
  target().change((look) => {
    each(look, (part, name) => parts(id)(name) && delete part[name])
    ;(look.s ??= {}).nodes = next.join(',')
  })
  refresh()
}
function shift(by: number) {
  const list = nodes(),
    i = list.indexOf(at()),
    j = i + by
  if (j < 0 || j >= list.length) return
  ;[list[i], list[j]] = [list[j], list[i]]
  change((look) => (look.s!.nodes = list.join(',')))
}
const press = (label: string, title: string, click: () => unknown, cls = 'subtle') => {
  const b = el('button', label, cls)
  b.title = title
  if (label.length < 3) b.setAttribute('aria-label', title)
  b.onclick = click
  return b
}
/** A button that stays down while its setting is on. */
const held = (label: string, title: string, on: () => boolean, click: () => unknown) => {
  const b = press(label, title, click)
  syncs.push(() => b.setAttribute('aria-pressed', String(on())))
  return b
}
function chain() {
  const strip = el('div', '', 'node-chain')
  strip.setAttribute('role', 'group')
  strip.setAttribute('aria-label', 'Nodes')
  syncs.push(() => {
    const look = target().look
    strip.replaceChildren(
      ...nodes().map((id) => {
        const b = el('button', '', 'node'),
          s = look?.s ?? {},
          p = `n${id}.`
        b.title = 'Double-click to switch this node off or on'
        b.setAttribute('aria-pressed', String(id === at()))
        b.setAttribute('aria-label', 'Node ' + (nodes().indexOf(id) + 1))
        b.classList.toggle('off', !!s[p + 'off'])
        let used = false
        if (look) each(look, (_, name) => name.startsWith(p) && (used = true))
        b.classList.toggle('used', used)
        b.append(el('b', String(nodes().indexOf(id) + 1).padStart(2, '0')), el('span', s[p + 'name'] || [s[p + 'select'] && 'Color', s[p + 'window'] && 'Window'].filter(Boolean).join(' + ') || 'Grade'))
        b.onclick = () => ((node = id), refresh())
        b.ondblclick = () => ((node = id), flag('off', !mark('off')))
        return b
      }),
    )
  })
  return strip
}

// --- Small controls -----------------------------------------------------------------
const steps = (name: string) => FIELDS[name][4] ?? 1
/** Label and a number that is dragged sideways. */
function number(name: string, label = FIELDS[name][0], small = false) {
  const [title, def, min, max] = FIELDS[name],
    wrap = el('label', '', 'grade-number'),
    input = el('input')
  Object.assign(input, { type: 'number', min, max, step: 'any' })
  input.setAttribute('aria-label', title)
  input.onchange = () => {
    if (input.value && Number.isFinite(input.valueAsNumber)) set({ [name]: input.valueAsNumber })
    input.blur()
  }
  hot(input, Math.max(steps(name) / 4, (max - min) / (small ? 1200 : 500)), (v) => set({ [name]: v }))
  const text = el('span', label)
  text.title = title + '. Double-click to reset.'
  text.ondblclick = () => reset([name])
  wrap.append(text, input)
  syncs.push(() => {
    const v = get(name)
    if (document.activeElement !== input) input.value = String(Math.round(v * 100) / 100)
    wrap.classList.toggle('changed', v !== def)
    wrap.classList.toggle('keyed', target().keyed(full(name)))
  })
  return wrap
}
/** One keyframe for a whole group of settings. */
function key(names: string[], what: string) {
  const b = el('button', '', 'key'),
    has = () => names.some((n) => target().hasKey(full(n)))
  b.title = `Keyframe for ${what} here`
  b.setAttribute('aria-label', b.title)
  b.onclick = () => {
    const now = names.map((n) => [full(n), get(n)] as const),
      time = target().time
    change((look) => {
      if (now.some(([n]) => look.k?.[n]?.some((k) => Math.abs(k.t - time) <= 8)))
        for (const [n, v] of now) {
          const left = look.k?.[n]?.filter((k) => Math.abs(k.t - time) > 8)
          if (left?.length) look.k![n] = left
          else (delete look.k?.[n], ((look.v ??= {})[n] = v))
        }
      else for (const [n, v] of now) putKey(look, n, time, v)
    })
  }
  syncs.push(() => {
    b.setAttribute('aria-pressed', String(has()))
    b.parentElement?.classList.toggle('keyed', names.some((n) => target().keyed(full(n))))
  })
  return b
}
const tabs = (names: [string, string][], now: () => string, pick: (id: string) => void) => {
  const bar = el('div', '', 'grade-tabs')
  for (const [id, name] of names) bar.append(held(name, name, () => now() === id, () => (pick(id), build())))
  return bar
}
const box = (cls: string, ...children: HTMLElement[]) => {
  const d = el('section', '', 'grade-box ' + cls)
  d.append(...children)
  return d
}

// --- Wheels ----------------------------------------------------------------------------
const SIZE = 132
function wheel(name: string) {
  const wrap = el('div', '', 'grade-wheel'),
    canvas = el('canvas'),
    level = el('input'),
    names = PARTS.map((p) => `${name}.${p}`),
    colors = names.slice(1)
  canvas.width = canvas.height = SIZE * 2
  canvas.title = 'Drag towards a color. Shift is faster, Ctrl finer. Double-click to reset.'
  const read = () => {
    const [r, g, b] = colors.map(get)
    return { mean: (r + g + b) / 3, x: (r - (g + b) / 2) / 1.5 / 60, y: ((g - b) * Math.sqrt(3)) / 2 / 1.5 / 60 }
  }
  const write = (x: number, y: number) => {
    const far = Math.max(1, Math.hypot(x, y)),
      { mean } = read()
    x /= far
    y /= far
    const v = [x, -x / 2 + (y * Math.sqrt(3)) / 2, -x / 2 - (y * Math.sqrt(3)) / 2]
    set(Object.fromEntries(colors.map((n, i) => [n, Math.round((v[i] * 60 + mean) * 10) / 10])), name)
  }
  canvas.onpointerdown = (e) => {
    if (e.button) return
    canvas.setPointerCapture(e.pointerId)
    let { x, y } = read(),
      [px, py] = [e.clientX, e.clientY]
    canvas.onpointermove = (m) => {
      const k = ((m.shiftKey ? 2.5 : m.ctrlKey ? 0.2 : 0.7) * 2) / canvas.clientWidth
      x += (m.clientX - px) * k
      y -= (m.clientY - py) * k
      ;[px, py] = [m.clientX, m.clientY]
      write(x, y)
    }
    canvas.onlostpointercapture = () => (canvas.onpointermove = null)
  }
  canvas.ondblclick = () => reset(names)
  Object.assign(level, { type: 'range', min: -100, max: 100, step: 0.5 })
  level.setAttribute('aria-label', wheelTitle(name) + ' level')
  level.oninput = () => set({ [names[0]]: level.valueAsNumber })
  level.ondblclick = () => reset([names[0]])
  const values = el('div', '', 'wheel-values')
  values.append(...names.map((n, i) => number(n, 'YRGB'[i], true)))
  const head = el('header')
  head.append(el('b', wheelTitle(name)), key(names, wheelTitle(name)))
  wrap.append(head, canvas, level, values)
  const c = canvas.getContext('2d')!,
    ring = c.createConicGradient(0, SIZE, SIZE)
  for (let i = 0; i <= 24; i++) ring.addColorStop(i / 24, `hsl(${-i * 15} 62% 50%)`)
  syncs.push(() => {
    const { x, y } = read(),
      r = SIZE - 14
    if (document.activeElement !== level || target().keyed(full(names[0]))) level.value = String(get(names[0]))
    level.style.setProperty('--at', (level.valueAsNumber + 100) / 2 + '%')
    c.clearRect(0, 0, SIZE * 2, SIZE * 2)
    c.beginPath()
    c.arc(SIZE, SIZE, SIZE - 7, 0, 7)
    c.lineWidth = 9
    c.strokeStyle = ring
    c.stroke()
    c.beginPath()
    c.arc(SIZE, SIZE, r - 2, 0, 7)
    c.fillStyle = '#161616'
    c.fill()
    c.strokeStyle = '#ffffff26'
    c.lineWidth = 2
    c.beginPath()
    c.moveTo(SIZE - r, SIZE)
    c.lineTo(SIZE + r, SIZE)
    c.moveTo(SIZE, SIZE - r)
    c.lineTo(SIZE, SIZE + r)
    c.stroke()
    const far = Math.max(1, Math.hypot(x, y)),
      hx = SIZE + (x / far) * r * 0.9,
      hy = SIZE - (y / far) * r * 0.9
    c.beginPath()
    c.moveTo(SIZE, SIZE)
    c.lineTo(hx, hy)
    c.strokeStyle = '#ffffff80'
    c.stroke()
    c.beginPath()
    c.arc(hx, hy, 9, 0, 7)
    c.lineWidth = 4
    c.strokeStyle = '#fff'
    c.stroke()
  })
  return wrap
}
const SLIDERS = ['exposure', 'contrast', 'pivot', 'saturation', 'boost', 'hue', 'temperature', 'tint', 'shadows', 'highlights', 'detail', 'sharpen', 'blur', 'keep', 'mix']
/** What color space the picture comes in at this node, and which one it leaves with. */
function spaces() {
  const line = el('div', '', 'grade-spaces'), from = el('select'), to = el('select'), laid = el('select'), table = el('select')
  const fill = (list: HTMLSelectElement, first: string, now: string) => {
    const own = now && !SPACES.some((s) => s[0] === now) ? [[now, spaceName(now)] as [string, string]] : []
    if (list.dataset.own !== (own[0]?.[0] ?? '-')) {
      list.dataset.own = own[0]?.[0] ?? '-'
      list.replaceChildren(new Option(first, ''), ...[...own, ...SPACES].map(([id, name]) => new Option(name, id)))
    }
    list.value = now
  }
  from.setAttribute('aria-label', 'Color space from')
  to.setAttribute('aria-label', 'Color space to')
  from.title = 'How the colors come into this node. It is turned into the other space before the wheels.'
  to.title = 'How the colors leave this step'
  from.onchange = () => flag('from', from.value)
  to.onchange = () => flag('to', to.value)
  syncs.push(() => {
    fill(from, 'Colors as they are', mark('from'))
    fill(to, spaceName(HOME), mark('to'))
    to.disabled = !mark('from')
  })
  laid.append(...LAID.map(([id, name]) => new Option(name, id)))
  laid.setAttribute('aria-label', 'Laid over the picture as')
  laid.title = 'How what this node makes goes over the picture that came in. “Screen” over a blurred copy makes light glow.'
  laid.onchange = () => flag('laid', laid.value)
  syncs.push(() => (laid.value = mark('laid')))
  const LOAD = '+'
  table.setAttribute('aria-label', 'Color table of this node')
  table.title = 'A .cube file that the colors go through at the end of this node'
  table.onchange = () => {
    if (table.value !== LOAD) return flag('lut', table.value)
    table.value = mark('lut')
    void browse('.cube').then(async ([file]) => {
      if (!file) return
      if (file.size > 32 * 1024 * 1024) throw Error('LUT files are limited to 32 MB.')
      flag('lut', keepLut(parseCube(await file.text(), file.name)))
    }).catch((e) => emit('error', String(e?.message ?? e)))
  }
  syncs.push(() => {
    const now = [...luts.keys()].join(), own = mark('lut')
    if (table.dataset.own !== now) {
      table.dataset.own = now
      table.replaceChildren(new Option('No table', ''), ...[...luts].map(([id, l]) => new Option(l.name, id)), new Option('Open a .cube file…', LOAD))
    }
    table.value = own
  })
  line.append(el('small', 'Color space'), from, el('small', '→'), to, el('small', 'Laid over'), laid, el('small', 'Table'), table)
  return line
}
/** How much of the three colors goes into one of them. */
function mixes(name: string, names: string[]) {
  const wrap = el('div', '', 'grade-wheel grade-mix'), head = el('header'), what = `Colors that make ${name.toLowerCase()}`
  head.append(el('b', name), key(names, what))
  wrap.append(head)
  names.forEach((n, i) => {
    const level = el('input'), line = el('div')
    Object.assign(level, { type: 'range', min: -200, max: 200, step: 1, title: 'Double-click to reset' })
    level.setAttribute('aria-label', FIELDS[n][0])
    level.oninput = () => set({ [n]: level.valueAsNumber })
    level.ondblclick = () => reset([n])
    line.append(level, number(n, ['Red', 'Green', 'Blue'][i], true))
    wrap.append(line)
    syncs.push(() => {
      if (document.activeElement !== level || target().keyed(full(n))) level.value = String(get(n))
      level.style.setProperty('--at', (level.valueAsNumber + 200) / 4 + '%')
    })
  })
  return wrap
}
function wheels() {
  const list = el('div', '', 'grade-wheels'),
    row = el('div', '', 'grade-numbers')
  if (look === 'mixer') list.append(...['Red', 'Green', 'Blue'].map((name, i) => mixes(name, MIXER.slice(i * 3, i * 3 + 3))))
  else list.append(...(look === 'log' ? LOGS : WHEELS).map(wheel))
  row.append(...(look === 'log' ? ['lowEnd', 'highStart'] : []).map((n) => number(n)), ...SLIDERS.map((n) => number(n)), key(SLIDERS, 'these numbers'))
  return box('wide', tabs([['wheels', 'Primary wheels'], ['log', 'Log wheels'], ['mixer', 'RGB mixer']], () => look, (id) => (look = id)), list, row, spaces())
}

// --- Curves --------------------------------------------------------------------------------
const CURVE_NAMES: [Line, string][] = [['m', 'All'], ['r', 'Red'], ['g', 'Green'], ['b', 'Blue'], ['hh', 'Hue / hue'], ['hs', 'Hue / sat'], ['hl', 'Hue / bright'], ['ls', 'Bright / sat'], ['ss', 'Sat / sat']]
function curves() {
  const canvas = el('canvas', '', 'grade-curve'),
    c = canvas.getContext('2d')!,
    pick = el('select')
  canvas.width = 520
  canvas.height = 300
  canvas.title = 'Click to add a point, drag to move it, double-click to remove it'
  pick.setAttribute('aria-label', 'Curve')
  for (const [id, name] of CURVE_NAMES) pick.add(new Option(name, id, false, id === line))
  pick.onchange = () => ((line = pick.value as Line), refresh())
  const hue = () => line[0] === 'h',
    flat = () => line.length === 2
  const usual = (): Curve => (hue() ? [0, 1, 2, 3, 4, 5].map((i) => [i / 6, 0.5]) : flat() ? [[0, 0.5], [1, 0.5]] : [[0, 0], [1, 1]])
  const points = (): Curve => target().look?.c?.[full(line)] ?? usual()
  const save = (list: Curve) => {
    const name = full(line),
      same = list.every(([x, y]) => (flat() ? y === 0.5 : x === y))
    change((look) => {
      if (same) delete look.c?.[name]
      else (look.c ??= {})[name] = list
    }, 'curve' + line)
  }
  const spot = (e: MouseEvent): [number, number] => {
    const r = canvas.getBoundingClientRect(),
      n = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 1000) / 1000
    return [n((e.clientX - r.left) / r.width), n(1 - (e.clientY - r.top) / r.height)]
  }
  const near = (list: Curve, x: number, y: number) => list.findIndex((p) => Math.abs(p[0] - x) * canvas.clientWidth < 11 && Math.abs(p[1] - y) * canvas.clientHeight < 11)
  canvas.onpointerdown = (e) => {
    if (e.button) return
    const [x, y] = spot(e),
      list = points().map((p): [number, number] => [...p])
    let i = near(list, x, y)
    if (i < 0) {
      if (list.length >= 16) return toast('A curve has up to 16 points')
      i = list.findIndex((p) => p[0] > x)
      if (i < 0) i = list.length
      list.splice(i, 0, [x, y])
      save(list)
    }
    canvas.setPointerCapture(e.pointerId)
    canvas.onpointermove = (m) => {
      const [nx, ny] = spot(m),
        low = i ? list[i - 1][0] + 0.01 : 0,
        high = i < list.length - 1 ? list[i + 1][0] - 0.01 : 1
      list[i] = [Math.max(low, Math.min(high, nx)), Math.abs(ny - 0.5) < 0.012 && flat() ? 0.5 : ny]
      save(list)
    }
    canvas.onlostpointercapture = () => (canvas.onpointermove = null)
  }
  canvas.ondblclick = (e) => {
    const list = points().slice(),
      i = near(list, ...spot(e))
    if (i >= 0 && list.length > 2) (list.splice(i, 1), save(list))
  }
  const from = press('Pick', 'Click a color in the picture to put points around it', async () => {
    const color = await pickColor('Click the color to change', 'input')
    if (!color) return
    const [h, s, l] = hsl(color)
    const x = hue() ? h : line === 'ss' ? s : line === 'ls' || line === 'm' ? l : color['rgb'.indexOf(line)]
    const list = points().filter((p) => Math.abs(p[0] - x) > 0.09 && !(flat() && p[1] === 0.5 && Math.abs(p[0] - x) < 0.13)),
      table = floats(points(), hue())!,
      y = (v: number) => table[Math.round(Math.max(0, Math.min(1, v)) * 255)]
    const around = (hue() ? [x - 0.07, x, x + 0.07] : [x]).filter((v) => v > 0 && v < 1).map((v): [number, number] => [Math.round(v * 1000) / 1000, y(v)])
    // Straight points change nothing yet, so they are kept by a tiny step.
    if (flat()) for (const p of around) if (p[0] === Math.round(x * 1000) / 1000) p[1] = Math.min(1, p[1] + 0.03)
    save([...list, ...around].sort((a, b) => a[0] - b[0]).slice(0, 16))
  })
  syncs.push(() => {
    pick.value = line
    const { width: w, height: h } = canvas
    c.clearRect(0, 0, w, h)
    if (line !== 'm' && !'rgb'.includes(line)) {
      const back = c.createLinearGradient(0, 0, w, 0)
      for (let i = 0; i <= 24; i++) back.addColorStop(i / 24, hue() ? `hsl(${i * 15} 55% 42%)` : line === 'ls' ? `hsl(0 0% ${i * 3}%)` : `hsl(210 ${i * 4}% 38%)`)
      c.globalAlpha = 0.5
      c.fillStyle = back
      c.fillRect(0, 0, w, h)
      c.globalAlpha = 1
    }
    c.strokeStyle = '#ffffff1c'
    c.lineWidth = 1
    c.beginPath()
    for (let i = 1; i < 6; i++) (c.moveTo((i * w) / 6, 0), c.lineTo((i * w) / 6, h))
    for (let i = 1; i < 4; i++) (c.moveTo(0, (i * h) / 4), c.lineTo(w, (i * h) / 4))
    c.stroke()
    const table = floats(points(), hue())
    c.strokeStyle = { r: '#ff6b60', g: '#5fd07c', b: '#6b9bff' }[line as string] ?? '#f2f2f2'
    c.lineWidth = 3
    c.beginPath()
    for (let i = 0; i < 256; i++) c.lineTo((i / 255) * w, h - (table?.[i] ?? i / 255) * h)
    c.stroke()
    c.fillStyle = '#fff'
    for (const [x, y] of points()) (c.beginPath(), c.arc(x * w, h - y * h, 7, 0, 7), c.fill())
  })
  const bar = el('div', '', 'grade-tabs')
  bar.append(pick, from, press('Reset', 'Reset this curve', () => reset([line])), press('Reset all', 'Reset every curve of this node', () => reset([...RGB_CURVES, ...HUE_CURVES])))
  return box('', bar, canvas)
}

// --- Color selection and window -----------------------------------------------------------------
function hsl([r, g, b]: number[]) {
  const hi = Math.max(r, g, b),
    lo = Math.min(r, g, b),
    d = hi - lo,
    l = (hi + lo) / 2
  const h = !d ? 0 : hi === r ? ((g - b) / d + 6) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [h / 6, d ? d / Math.max(1e-4, 1 - Math.abs(2 * l - 1)) : 0, l]
}
const peeking = (show: Peek, id = at()) => ({ look: () => target().look, node: id, show })
/** Color of the picture at one step of this node, a small area around a click. */
async function pickColor(hint: string, show: Peek) {
  const p = await pickPoint(hint)
  if (!p) return
  const ctx = capture(480, peeking(show)),
    k = 480 / sequence().width
  const d = ctx.getImageData(Math.max(0, Math.round(p[0] * k) - 2), Math.max(0, Math.round(p[1] * k) - 2), 5, 5).data,
    sum = [0, 0, 0]
  for (let i = 0; i < d.length; i += 4) for (let j = 0; j < 3; j++) sum[j] += d[i + j]
  return sum.map((v) => v / (d.length / 4) / 255)
}
const SELECT = ['qHue', 'qWidth', 'qSoftHue', 'qSatLow', 'qSatHigh', 'qSatSoft', 'qLumLow', 'qLumHigh', 'qLumSoft', 'qBlur']
async function choosing(more: boolean) {
  const color = await pickColor(more ? 'Click a color to add to the selection' : 'Click the color to select', 'input')
  if (!color) return
  const [h, s, l] = hsl(color).map((v) => v * 100),
    on = !!mark('select') && more
  let values: Record<string, number>
  if (!on) values = { qHue: h * 3.6, qWidth: 11, qSoftHue: 5, qSatLow: Math.max(0, s - 28), qSatHigh: Math.min(100, s + 28), qSatSoft: 8, qLumLow: Math.max(0, l - 28), qLumHigh: Math.min(100, l + 28), qLumSoft: 8 }
  else {
    // Widen each range just enough to hold the new color.
    const half = get('qWidth') / 2,
      off = ((h - get('qHue') / 3.6 + 150) % 100) - 50,
      low = Math.min(-half, off - 2),
      high = Math.max(half, off + 2)
    values = {
      qHue: (get('qHue') + ((low + high) / 2) * 3.6 + 360) % 360, qWidth: Math.min(100, high - low),
      qSatLow: Math.max(0, Math.min(get('qSatLow'), s - 4)), qSatHigh: Math.min(100, Math.max(get('qSatHigh'), s + 4)),
      qLumLow: Math.max(0, Math.min(get('qLumLow'), l - 4)), qLumHigh: Math.min(100, Math.max(get('qLumHigh'), l + 4)),
    }
  }
  const own = Object.entries(values).map(([n, v]) => [full(n), Math.round(v * 10) / 10] as const),
    flagName = full('select')
  change((look) => {
    look.s![flagName] = '1'
    for (const [n, v] of own) (delete look.k?.[n], ((look.v ??= {})[n] = v))
  })
}
/** A bar with the chosen range. Drag an end to widen it, the middle to move it. */
function range(kind: 'hue' | 'sat' | 'lum') {
  const canvas = el('canvas', '', 'grade-range'),
    c = canvas.getContext('2d')!
  canvas.width = 400
  canvas.height = 26
  const read = (): [number, number, number] =>
    kind === 'hue' ? [get('qHue') / 360 - get('qWidth') / 200, get('qHue') / 360 + get('qWidth') / 200, get('qSoftHue') / 100]
    : kind === 'sat' ? [get('qSatLow') / 100, get('qSatHigh') / 100, get('qSatSoft') / 100]
    : [get('qLumLow') / 100, get('qLumHigh') / 100, get('qLumSoft') / 100]
  const write = (a: number, b: number) => {
    if (b < a) return
    const r = (v: number) => Math.round(v * 10) / 10
    if (kind === 'hue') set({ qHue: r((((a + b) / 2 + 1) % 1) * 360), qWidth: r(Math.min(1, b - a) * 100) })
    else if (kind === 'sat') set({ qSatLow: r(a * 100), qSatHigh: r(b * 100) })
    else set({ qLumLow: r(a * 100), qLumHigh: r(b * 100) })
  }
  canvas.onpointerdown = (e) => {
    const rect = canvas.getBoundingClientRect(),
      [a, b] = read()
    let x = (e.clientX - rect.left) / rect.width
    if (kind === 'hue') x += x < a ? 1 : x > b ? -1 : 0
    if (kind === 'hue' && x < a && Math.abs(x + 1 - b) < Math.abs(x - a)) x += 1
    const grip = Math.abs(x - a) < 0.04 ? 'a' : Math.abs(x - b) < 0.04 ? 'b' : 'all',
      start = e.clientX
    canvas.setPointerCapture(e.pointerId)
    canvas.onpointermove = (m) => {
      const d = (m.clientX - start) / rect.width
      if (grip === 'all') {
        const by = kind === 'hue' ? d : Math.max(-a, Math.min(1 - b, d))
        write(a + by, b + by)
      } else if (grip === 'a') write(kind === 'hue' ? a + d : Math.max(0, a + d), b)
      else write(a, kind === 'hue' ? b + d : Math.min(1, b + d))
    }
    canvas.onlostpointercapture = () => (canvas.onpointermove = null)
  }
  syncs.push(() => {
    const { width: w, height: h } = canvas,
      [a, b, soft] = read(),
      back = c.createLinearGradient(0, 0, w, 0)
    for (let i = 0; i <= 24; i++) back.addColorStop(i / 24, kind === 'hue' ? `hsl(${i * 15} 70% 48%)` : kind === 'sat' ? `hsl(210 ${i * 4.1}% 50%)` : `hsl(0 0% ${i * 4.1}%)`)
    c.globalAlpha = 1
    c.fillStyle = back
    c.fillRect(0, 0, w, h)
    for (let x = 0; x < w; x++) {
      const u = x / w
      let v = 0
      for (const p of kind === 'hue' ? [u - 1, u, u + 1] : [u]) v = Math.max(v, p >= a && p <= b ? 1 : 1 - Math.min(1, (p < a ? a - p : p - b) / (soft + 1e-4)))
      c.globalAlpha = (1 - v) * 0.82
      c.fillStyle = '#0d0d0d'
      c.fillRect(x, 0, 1, h)
    }
    c.globalAlpha = 1
    c.fillStyle = '#fff'
    if (kind !== 'hue' || b - a < 0.999) for (const p of [a, b]) c.fillRect(Math.max(0, Math.min(w - 3, ((p + 1) % 1 || (p ? 1 : 0)) * w - 1)), 0, 3, h)
  })
  return canvas
}
const group = (...children: HTMLElement[]) => {
  const row = el('div', '', 'grade-row')
  row.append(...children)
  return row
}
const WINDOW = ['wX', 'wY', 'wW', 'wH', 'wRot', 'wSoft']
function selecting() {
  const bar = tabs([['select', 'Color selection'], ['window', 'Window']], () => side, (id) => (side = id))
  if (side === 'window')
    return box('', bar,
      group(...([['', 'None'], ['ellipse', 'Circle'], ['rect', 'Box'], ['linear', 'Gradient']] as const).map(([id, name]) => held(name, 'Limit this node to a ' + name.toLowerCase(), () => mark('window') === id, () => flag('window', id))),
        held('Invert', 'Grade everything outside of the window', () => !!mark('windowInvert'), () => flag('windowInvert', !mark('windowInvert')))),
      group(...WINDOW.map((n) => number(n, FIELDS[n][0].replace('Window ', '').replace(/^./, (l) => l.toUpperCase()))), key(WINDOW, 'the window')),
      group(press('Track', 'Let the window follow what is inside it, in both directions from here', trackWindow, 'primary'), press('Forget the track', 'Remove the keyframes of the window', () => freeze(WINDOW))),
      el('small', 'Drag the window in the picture, put it around something, then track it.'))
  return box('', bar,
    group(held('On', 'Only change the selected colors', () => !!mark('select'), () => flag('select', !mark('select'))),
      press('Pick', 'Click the color in the picture', () => choosing(false)), press('Add', 'Add one more color to the selection', () => choosing(true)),
      held('Invert', 'Change everything else', () => !!mark('selectInvert'), () => flag('selectInvert', !mark('selectInvert'))),
      held('Show', 'Show what is selected, the rest turns gray', () => matte, () => showMatte(!matte)), press('Reset', 'Select everything again', () => reset([...SELECT, 'select', 'selectInvert']))),
    ...(['hue', 'sat', 'lum'] as const).map((kind) => {
      const line = el('div', '', 'grade-strip')
      line.append(el('small', { hue: 'Hue', sat: 'Saturation', lum: 'Brightness' }[kind]), range(kind), number({ hue: 'qSoftHue', sat: 'qSatSoft', lum: 'qLumSoft' }[kind], 'Soft'))
      return line
    }),
    group(number('qBlur', 'Blur the selection')))
}
/** Remove the keyframes of settings and keep the values they have now. */
function freeze(names: string[]) {
  const now = names.map((n) => [full(n), get(n)] as const)
  change((look) => {
    for (const [n, v] of now) if (look.k?.[n]) (delete look.k[n], ((look.v ??= {})[n] = v))
  })
}
async function trackWindow() {
  const t = target()
  if (!(t instanceof ClipTarget || t instanceof LayerTarget)) return emit('error', 'Select the clip to track, not the whole video.')
  if (!['ellipse', 'rect'].includes(mark('window'))) return emit('error', 'Put a circle or a box around something first.')
  const file = videoFile(t)
  if (!file) return emit('error', 'Only videos can be tracked. Use keyframes to move a window over a picture.')
  const [from, to] = t instanceof ClipTarget ? [t.clip.from, t.clip.to] : [t.layer.from, t.layer.to],
    at = Math.max(from, Math.min(to, t.time)),
    [x, y, w, h, turn] = ['wX', 'wY', 'wW', 'wH', 'wRot'].map(get),
    names = ['wX', 'wY', 'wW', 'wH', 'wRot'].map(full)
  const got = await job('Tracking the window…', (j) => follow(file, from, to, at, { x: x / 100, y: y / 100, w: (w / 100) * 0.85, h: (h / 100) * 0.85 }, j))
  if (!got || got.spots.length < 2 || target().id !== t.id) return
  const { spots, lost } = got
  change((look) => {
    const put = (i: number, slack: number, v: (s: Spot) => number) => putTrack(look, names[i], spots.map((s) => ({ t: s.t, v: clampProp(names[i], v(s)) })), slack)
    put(0, 0.12, (s) => s.x * 100)
    put(1, 0.12, (s) => s.y * 100)
    put(2, 0.5, (s) => w * s.size)
    put(3, 0.5, (s) => h * s.size)
    put(4, 0.8, (s) => turn + s.turn)
  })
  toast('The window follows the picture.' + lostNote(lost))
}
extra['grade-track'] = () => (root?.isConnected ? trackWindow() : emit('cmd', 'space-color'))
function showMatte(on: boolean) {
  matte = on
  peekAt(on ? { look: () => target().look, get node() { return at() }, show: 'matte' } : undefined)
  refresh()
}

// --- Automatic -----------------------------------------------------------------------------------
/** The picture of the item alone, as numbers. */
function pixelsOf(show: Peek, width = 240) {
  const t = target(),
    b = t instanceof MasterTarget ? undefined : boxOf(t),
    ctx = capture(width, peeking(show)),
    k = width / sequence().width,
    { width: w, height: h } = ctx.canvas
  const left = b ? Math.max(0, Math.round((b.cx - b.w / 2) * k)) : 0,
    top = b ? Math.max(0, Math.round((b.cy - b.h / 2) * k)) : 0,
    right = b ? Math.min(w, Math.round((b.cx + b.w / 2) * k)) : w,
    bottom = b ? Math.min(h, Math.round((b.cy + b.h / 2) * k)) : h
  if (right - left < 2 || bottom - top < 2) throw Error('Move the playhead onto the item first.')
  return ctx.getImageData(left, top, right - left, bottom - top).data
}
const LEVELS = [...WHEELS.flatMap((w) => PARTS.map((p) => `${w}.${p}`)), 'saturation', 'exposure', 'contrast', 'temperature', 'tint']
function use(values: Record<string, number>) {
  const own = LEVELS.map(full),
    next = Object.entries(values).map(([n, v]) => [full(n), clampProp(full(n), v)] as const)
  change((look) => {
    for (const n of own) (delete look.v?.[n], delete look.k?.[n])
    for (const [n, v] of next) (look.v ??= {})[n] = v
  })
}
const guard = (fn: () => unknown) => async () => {
  try {
    await fn()
  } catch (e) {
    emit('error', String((e as Error)?.message ?? e))
  }
}
const auto = guard(() => {
  const data = pixelsOf('input'),
    now = measure(data)
  use(solve(data, now, fit(now)))
  toast('Levels and colors balanced')
})
const white = guard(async () => {
  const color = await pickColor('Click something that should be white or gray', 'output')
  if (!color) return
  const gray = color[0] * 0.2126 + color[1] * 0.7152 + color[2] * 0.0722
  set(Object.fromEntries(['r', 'g', 'b'].map((c, i) => [`gain.${c}`, Math.round((get(`gain.${c}`) + (Math.log2(gray / Math.max(0.01, color[i])) / 1.2) * 100) * 10) / 10])), 'white')
})
/** Give this item the levels and color strength of another picture. */
export const matchTo = (data: Uint8ClampedArray) =>
  guard(() => {
    const own = pixelsOf('input')
    use(solve(own, measure(own), measure(data)))
    toast('Matched to the still')
  })()

// --- Whole grades --------------------------------------------------------------------------------
const graded = (name: string) => isNodeName(name) || name === 'nodes' || name === 'camera'
/** Only the grade of a look, for stills and other items. */
export function gradeOf(look: Look | null | undefined): Look {
  const copy = structuredClone(look ?? {}) as Look
  each(copy, (part, name) => {
    if (!graded(name)) delete part[name]
  })
  return copy
}
function putGrade(look: Look, grade: Look) {
  each(look, (part, name) => {
    if (graded(name)) delete part[name]
  })
  for (const part of ['v', 'k', 's', 'c'] as const) if (grade[part] && Object.keys(grade[part]!).length) Object.assign(((look as Record<string, unknown>)[part] ??= {}) as object, structuredClone(grade[part]))
}
export function applyGrade(grade: Look) {
  target().change((look) => putGrade(look, grade))
  refresh()
}
function toAll() {
  const t = target(),
    grade = gradeOf(t.look),
    clips = sequence().clips.filter((c) => c.id !== t.id)
  // Keyframes belong to the time of one item, so other items get the value here.
  for (const [name] of Object.entries(grade.k ?? {})) (grade.v ??= {})[name] = value(t.look, name, t.time)
  delete grade.k
  for (const c of clips) {
    const look = structuredClone(c.look ?? {}) as Look
    putGrade(look, grade)
    emit('clip', { id: c.id, look, tag: 'grade-all' + t.id })
  }
  toast(clips.length ? `Grade copied to ${clips.length} more clips` : 'There is no other clip')
}

// --- Window in the picture --------------------------------------------------------------------------
const NS = 'http://www.w3.org/2000/svg'
let overlay: SVGSVGElement | undefined
function drawWindow() {
  const stage = document.querySelector('#stage'),
    kind = root?.isConnected && side === 'window' ? mark('window') : ''
  if (!stage || !kind) return overlay?.remove()
  const seq = sequence(),
    t = target(),
    b = (t instanceof MasterTarget ? undefined : boxOf(t)) ?? (t instanceof MasterTarget ? { cx: seq.width / 2, cy: seq.height / 2, w: seq.width, h: seq.height, rotation: 0 } : undefined)
  if (!b) return overlay?.remove()
  overlay ??= document.createElementNS(NS, 'svg')
  if (overlay.parentElement !== stage) {
    overlay.setAttribute('class', 'grade-window')
    stage.append(overlay)
  }
  const v = view(),
    k = v.k,
    [x, y, w, h, soft] = ['wX', 'wY', 'wW', 'wH', 'wSoft'].map((n) => get(n) / 100),
    W = b.w * k,
    H = b.h * k,
    rx = (w * W) / 2,
    ry = (h * H) / 2,
    s = Math.max(0.004, soft)
  const shape = (f: number, cls: string) =>
    kind === 'ellipse' ? `<ellipse class="${cls}" rx="${rx * f}" ry="${ry * f}"/>`
    : kind === 'rect' ? ((e) => `<rect class="${cls}" x="${-rx - e}" y="${-ry - e}" width="${(rx + e) * 2}" height="${(ry + e) * 2}"/>`)((f - 1) * Math.min(rx, ry))
    : `<line class="${cls}" x1="${-W}" x2="${W}" y1="${(f - 1) * ry * 2}" y2="${(f - 1) * ry * 2}"/>`
  overlay.innerHTML = `<g transform="translate(${v.x + b.cx * k} ${v.y + b.cy * k}) rotate(${b.rotation}) translate(${(x - 0.5) * W} ${(y - 0.5) * H}) rotate(${get('wRot')})">
    ${shape(1 + s / 2, 'soft')}${shape(Math.max(0.02, 1 - s / 2), 'soft')}${shape(1, 'edge')}
    <circle data-grip="move" r="8"/>
    ${kind === 'linear' ? '' : `<rect data-grip="wide" x="${rx - 5}" y="-5" width="10" height="10"/><rect data-grip="wide" x="${-rx - 5}" y="-5" width="10" height="10"/>`}
    <rect data-grip="tall" x="-5" y="${ry - 5}" width="10" height="10"/>
    <circle data-grip="turn" cy="${-ry - 26}" r="6"/></g>`
  overlay.onpointerdown = (e) => {
    const grip = (e.target as SVGElement).dataset.grip
    if (!grip) return
    e.stopPropagation()
    e.preventDefault()
    const turn = ((get('wRot') + b.rotation) * Math.PI) / 180,
      own = (b.rotation * Math.PI) / 180,
      stageBox = stage.getBoundingClientRect(),
      cx = stageBox.left + v.x + b.cx * k + (x - 0.5) * W * Math.cos(own) - (y - 0.5) * H * Math.sin(own),
      cy = stageBox.top + v.y + b.cy * k + (x - 0.5) * W * Math.sin(own) + (y - 0.5) * H * Math.cos(own)
    const move = (m: PointerEvent) => {
      const dx = m.clientX - e.clientX,
        dy = m.clientY - e.clientY,
        far = [m.clientX - cx, m.clientY - cy]
      const r = (n: number) => Math.round(n * 10) / 10
      if (grip === 'move') set({ wX: r((x + (dx * Math.cos(own) + dy * Math.sin(own)) / W) * 100), wY: r((y + (dy * Math.cos(own) - dx * Math.sin(own)) / H) * 100) }, 'window')
      if (grip === 'wide') set({ wW: r((Math.abs(far[0] * Math.cos(turn) + far[1] * Math.sin(turn)) * 200) / W) }, 'window')
      if (grip === 'tall') set({ wH: r((Math.abs(far[1] * Math.cos(turn) - far[0] * Math.sin(turn)) * 200) / H) }, 'window')
      if (grip === 'turn') set({ wRot: r((Math.atan2(far[1], far[0]) * 180) / Math.PI + 90 - b.rotation) }, 'window')
    }
    const up = () => {
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', up)
      removeEventListener('pointercancel', up)
    }
    addEventListener('pointermove', move)
    addEventListener('pointerup', up)
    addEventListener('pointercancel', up)
  }
}

// --- The panel ------------------------------------------------------------------------------------------
function build() {
  if (!root) return
  syncs = []
  const bar = el('header', '', 'grade-bar'),
    camera = el('select'),
    who = el('div', '', 'grade-tabs')
  who.append(
    held('Clip', 'Grade the clip under the playhead, or the selected layer', () => !(target() instanceof MasterTarget), () => {
      const list = sequence().clips,
        clip = list[findClip(list, monitorTime())]
      if (target() instanceof MasterTarget && clip) choose('clip', clip.id)
    }),
    held('Whole video', 'Grade everything at once', () => target() instanceof MasterTarget, () => emit('select', { kind: 'none', id: '' })),
  )
  camera.setAttribute('aria-label', 'Camera')
  camera.title = 'How the camera stored its colors'
  for (const [id, name] of CAMERAS) camera.add(new Option(name, id))
  camera.onchange = () => target().setText('camera', camera.value)
  syncs.push(() => (camera.value = target().text('camera')))
  bar.append(
    who, chain(),
    press('+', 'Add a node after this one', () => add()), press('Copy', 'Copy this node', () => add(true)),
    press('‹', 'Move this node earlier', () => shift(-1)), press('›', 'Move this node later', () => shift(1)), press('Delete', 'Delete this node', remove),
    el('span', '', 'space'), camera,
    press('Auto', 'Balance levels and colors of this picture', auto), press('White', 'Click something that should be gray', white),
    press('To all clips', 'Copy this grade to every clip', toAll),
    held('Bypass', 'Show the picture without its grade', () => !!target().text('gradeOff'), () => target().setText('gradeOff', target().text('gradeOff') ? '' : '1')),
  )
  const body = el('div', '', 'grade-body')
  body.append(wheels(), curves(), selecting(), box('narrow', scope()))
  root.replaceChildren(bar, body)
  sync()
}
function sync() {
  for (const fn of syncs) fn()
  drawWindow()
}
let wanted = 0
export function refresh() {
  if (wanted || !root?.isConnected) return
  wanted = requestAnimationFrame(() => {
    wanted = 0
    sync()
  })
}
/** Called after every editor render. */
export function gradePanel() {
  const now = document.querySelector<HTMLElement>('#grade')
  stills(document.querySelector<HTMLElement>('#stills'))
  if (now !== root) {
    root = now
    if (now) build()
    else {
      overlay?.remove()
      if (matte) showMatte(false)
    }
  } else refresh()
}
onSelection.add(() => refresh())
onFrame(() => root?.isConnected && (target().look?.k ? refresh() : drawWindow()))
const only = (fn: () => unknown) => () => (root?.isConnected ? fn() : emit('cmd', 'space-color'))
extra['grade-node'] = only(() => add())
extra['grade-auto'] = only(auto)
extra['grade-white'] = only(white)
extra['grade-matte'] = only(() => showMatte(!matte))
extra['grade-off'] = () => target().setText('gradeOff', target().text('gradeOff') ? '' : '1')
extra['grade-all'] = only(toAll)
