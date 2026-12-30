// The effect maker: build an effect from blocks, see it at once, and use it like any other effect.
import { extra, save, type Context } from './actions'
import { emit, toast } from './bus'
import { button, el, field, picker, select, slide } from './controls'
import { sampleArt } from './gallery'
import { sheet } from './jobs'
import type { Look } from './look'
import { grab, sequence } from './monitor'
import { addRecipe, AREAS, BLOCKS, checkRecipe, DRIVES, formula, fresh, keepRecipe, newId, recipes, type Knob, type Part, type Recipe } from './recipe'
import { shade } from './shade'
import { shelf } from './shelf'
import { addEffect, canStack } from './stack'
import { EFFECTS, settingsOf, stackAt } from './stylize'
import { PROPS } from './look'
import { target } from './target'

const TRY = 'mypreview'
const part = (id: string, kind: string, set: Record<string, Partial<Knob>> = {}, more: Partial<Part> = {}): Part => {
  const p = { ...fresh(kind, id, false), ...more }
  for (const [k, v] of Object.entries(set)) p.set[k] = { ...p.set[k], ...v }
  return p
}
/** Finished recipes to start from. */
export const STARTS: Omit<Recipe, 'id'>[] = [
  { name: 'Beat hit', about: 'Zooms, blurs and splits the colors on every beat.', parts: [
    part('a', 'zoom', { size_: { v: 100, by: 'beat', far: 14, own: 'Size' } }), part('b', 'rush', { wide: { v: 0, by: 'beat', far: 45, own: 'Blur' } }), part('c', 'split', { wide: { v: 0, by: 'beat', far: 1.6, own: 'Colors apart' }, out_: { v: 100 } })] },
  { name: 'Eye light', about: 'A living flare that can follow an eye.', parts: [
    part('a', 'glow', { much: { v: 60 }, wide: { v: 5 } }, { area: 'near', reach: 45, colors: { ink: '#9fd0ff' } }), part('b', 'flare', { much: { v: 130, by: 'shake', far: 25, rate: 3, own: 'Brightness' }, wide: { v: 22, own: 'Size' } })] },
  { name: 'Dream', about: 'Soft light, a slow swim and warm shadows.', parts: [
    part('a', 'melt', { high: { v: 1.2, own: 'Swim' }, wide: { v: 45 }, flow: { v: 25 } }), part('b', 'glow', { much: { v: 90, own: 'Glow' }, wide: { v: 9 }, from: { v: 45 } }, { colors: { ink: '#ffd9c2' } }), part('c', 'soft', { wide: { v: 1.6, own: 'Soft edges' } }, { area: 'far', reach: 75 })] },
  { name: 'Comic print', about: 'Few colors, ink lines and dots in the dark parts.', parts: [
    part('a', 'steps', { many: { v: 5, own: 'Levels' } }), part('b', 'dots', { wide: { v: 1.1, own: 'Dot size' } }, { area: 'dark' }), part('c', 'tone', { full: { v: 140, own: 'Color strength' }, hard: { v: 120 } })] },
  { name: 'Bad signal', about: 'Strips jump and the colors tremble.', parts: [
    part('a', 'strips', { high: { v: 7, own: 'Distance' }, few: { v: 18, by: 'pulse', far: 35, rate: 0.8 } }), part('b', 'split', { wide: { v: 0.6, by: 'jump', far: 0.8, rate: 9, own: 'Colors apart' } }), part('c', 'scan', { much: { v: 22 }, wide: { v: 0.7 }, flow: { v: 60 } })] },
  { name: 'Neon lines', about: 'Only the edges shine, and the color turns.', parts: [
    part('a', 'lines', { much: { v: 220, own: 'Brightness' }, hide: { v: 85, own: 'Darken the rest' } }), part('b', 'glow', { much: { v: 160 }, wide: { v: 4 }, from: { v: 30 } }), part('c', 'hue', { way: { v: 0, by: 'grow', far: 40, rate: 1, own: 'Color' } })] },
]
const free = (parts: Part[]) => 'abcdefghijklmnopqrstuvwxyz'.split('').find((id) => !parts.some((p) => p.id === id))!
let still: HTMLCanvasElement | undefined
export function craft(start?: Recipe) {
  const now: Recipe = start ? structuredClone(start) : { id: newId(), name: 'My effect', about: '', parts: [fresh('zoom', 'a')] }
  let problem = '', live: Look = {}
  return sheet(start ? 'Change the effect' : 'Make an effect', (body, close) => {
    body.classList.add('craft')
    const view = el('div', '', 'craft-view'), list = el('div', '', 'craft-list'), screen = el('canvas'), says = el('p', '', 'problem'), test = el('div', '', 'craft-test')
    Object.assign(screen, { width: 480, height: 270 })
    screen.setAttribute('role', 'img')
    screen.setAttribute('aria-label', 'Preview of the effect')
    says.setAttribute('role', 'alert')
    const refresh = () => {
      problem = ''
      try {
        const made = addRecipe({ ...now, id: TRY, name: now.name.trim() || 'Preview' })
        recipes.delete(TRY)
        const e = EFFECTS[made.id]
        e.inner = true
        for (const i of e.passes?.keys() ?? []) if (shade().problem(`${TRY}~${i}~${e.mark}`)) throw Error(`The graphics card cannot run “${BLOCKS[now.parts.filter((p) => !p.off)[i].kind].name}”. Check its formula.`)
        live = { s: { fx: TRY } }
      } catch (e) {
        problem = (e as Error).message
      }
      says.textContent = problem
      says.hidden = !problem
      for (const b of body.querySelectorAll<HTMLButtonElement>('.needs-good')) b.disabled = !!problem
    }
    const change = (fn: () => void, again = false) => (fn(), refresh(), again && blocks())
    const name = el('input'), about = el('input')
    Object.assign(name, { value: now.name, maxLength: 60 })
    Object.assign(about, { value: now.about, maxLength: 200, placeholder: 'What it does, for the card' })
    name.oninput = () => change(() => (now.name = name.value))
    about.oninput = () => change(() => (now.about = about.value))
    const knob = (p: Part, key: string) => {
      const [label, , min, max, step = 1, unit = ''] = BLOCKS[p.kind].set[key], s = p.set[key], box = el('div', '', 'knob'),
        own = el('input'), tick = el('label', '', 'own')
      own.type = 'checkbox'
      own.checked = s.own !== undefined
      own.setAttribute('aria-label', `${label} gets a slider in the panel on the right`)
      own.onchange = () => change(() => (own.checked ? (s.own = label) : delete s.own))
      tick.title = 'Gives this value a slider with keyframes in the finished effect'
      tick.append(own, 'Slider')
      const by = select('Moves', s.by ?? '', DRIVES, (v) => change(() => {
        if (v) Object.assign(s, { by: v, far: s.far ?? Math.round((max - min) * 0.1 / step) * step, rate: s.rate ?? 1 })
        else (delete s.by, delete s.far, delete s.rate)
      }, true))
      by.classList.add('by')
      const line = el('div', '', 'knob-line')
      line.append(slide(label, s.v, min, max, step, (v) => change(() => (s.v = v)), unit), by, tick)
      box.append(line)
      if (s.by) {
        const reach = max - min, more = el('div', '', 'knob-more')
        more.append(slide('How far', s.far ?? 0, -reach, reach, step, (v) => change(() => (s.far = v)), unit))
        if (s.by !== 'beat') more.append(slide(s.by === 'grow' ? 'How fast' : 'Times a second', s.rate ?? 1, 0, 30, 0.05, (v) => change(() => (s.rate = v))))
        else more.append(el('small', 'Beats a minute and the first beat are set on the right side.'))
        box.append(more)
      }
      return box
    }
    const blocks = () => {
      const keep = body.closest('dialog')?.scrollTop ?? 0
      list.replaceChildren(...now.parts.map((p, i) => {
        const b = BLOCKS[p.kind], box = el('section', '', 'fx' + (p.off ? ' off' : '')), head = el('div', '', 'fx-head'), on = el('input'), title = el('b', `${i + 1}. ${b.name}`)
        on.type = 'checkbox'
        on.checked = !p.off
        on.setAttribute('aria-label', b.name + ' on')
        on.onchange = () => change(() => (on.checked ? delete p.off : (p.off = true)), true)
        title.title = b.about
        const small = (sign: string, label: string, fn: () => void, off = false) => {
          const x = el('button', sign, 'icon')
          Object.assign(x, { title: label, disabled: off, onclick: () => change(fn, true) })
          x.setAttribute('aria-label', label)
          return x
        }
        const swap = (to: number) => now.parts.splice(to, 0, ...now.parts.splice(i, 1))
        head.append(on, title, small('↑', b.name + ' earlier', () => swap(i - 1), !i), small('↓', b.name + ' later', () => swap(i + 1), i === now.parts.length - 1), small('×', 'Remove ' + b.name, () => now.parts.splice(i, 1), now.parts.length === 1))
        box.append(head)
        if (p.off) return box
        box.append(el('small', b.about))
        for (const key of Object.keys(b.set)) box.append(knob(p, key))
        for (const [key, [label]] of Object.entries(b.colors ?? {})) {
          const c = el('input')
          Object.assign(c, { type: 'color', value: p.colors![key], oninput: () => change(() => (p.colors![key] = c.value)) })
          box.append(field(label, c))
        }
        for (const [key, [label]] of Object.entries(b.words ?? {})) {
          const c = el('input', '', 'formula')
          Object.assign(c, { value: p.words![key], maxLength: 400, spellcheck: false })
          c.oninput = () => {
            try {
              formula(c.value)
              c.removeAttribute('aria-invalid')
            } catch {
              c.setAttribute('aria-invalid', 'true')
            }
            change(() => (p.words![key] = c.value))
          }
          box.append(field(label, c))
        }
        box.append(select('Where', p.area ?? '', AREAS, (v) => change(() => (v ? (p.area = v) : delete p.area, delete p.reach), true)))
        if (p.area === 'near' || p.area === 'far') box.append(slide('Size of the area', p.reach ?? 40, 1, 200, 1, (v) => change(() => (p.reach = v)), '%'))
        return box
      }), adder())
      body.closest('dialog')?.scrollTo(0, keep)
    }
    const adder = () => {
      const input = el('select')
      input.add(new Option('+ Add a block', '', true, true))
      for (const g of new Set(Object.values(BLOCKS).map((b) => b.group))) {
        const group = el('optgroup')
        group.label = g
        for (const [id, b] of Object.entries(BLOCKS)) if (b.group === g) group.append(new Option(`${b.name}: ${b.about.split('.')[0].toLowerCase()}`, id))
        input.append(group)
      }
      input.className = 'adder'
      input.disabled = now.parts.length >= 12
      input.setAttribute('aria-label', 'Add a block')
      input.onchange = () => change(() => now.parts.push(fresh(input.value, free(now.parts))), true)
      return input
    }
    const load = (r: Omit<Recipe, 'id'>) => {
      Object.assign(now, structuredClone({ name: r.name, about: r.about, parts: r.parts }))
      name.value = now.name
      about.value = now.about
      refresh()
      blocks()
    }
    const keep = () => {
      const made = addRecipe(now)
      keepRecipe(made)
      // Items that use it show the change at once.
      emit('edit')
      return made
    }
    const starts = select('Start from', '', [['', 'Choose…'], ...STARTS.map((s, i): [string, string] => [String(i), s.name])], (v) => v && load(STARTS[+v]))
    const good = (b: HTMLButtonElement) => (b.classList.add('needs-good'), b)
    const files = el('div', '', 'line'), end = el('div', '', 'line')
    files.append(good(button('Save as a file', () => save(new Blob([JSON.stringify({ monoCutEffect: 1, ...now }, null, 1)], { type: 'application/json' }), now.name.replace(/[^\w -]+/g, '') + '.monoeffect'))), picker('Open a file', '.monoeffect,.json', async ([f]) => {
      try {
        const { monoCutEffect: _, ...r } = JSON.parse(await f.text())
        checkRecipe(r)
        load(r)
      } catch (e) {
        says.textContent = e instanceof SyntaxError ? 'This file is not an effect.' : (e as Error).message
        says.hidden = false
      }
    }))
    end.append(good(button('Save', () => { keep(); shelf('Effects', true); toast(`${now.name} is in the Effects tab under “Made by you”`); close() }, !canStack())))
    if (canStack()) end.append(good(button('Save and add it', () => { const r = keep(); shelf('Effects', true); close(); useEffect(r.id) }, true)))
    const own = button(still ? 'Use the sample picture' : 'Use your picture', async () => {
      still = still ? undefined : await grabbed()
      own.textContent = still ? 'Use the sample picture' : 'Use your picture'
    })
    view.append(screen, says, own, field('Name', name), field('About', about), test, starts, files, end)
    body.append(view, list)
    refresh()
    blocks()
    const ctx = screen.getContext('2d')!, began = performance.now(), calm = matchMedia('(prefers-reduced-motion: reduce)').matches
    const draw = () => {
      if (body.isConnected || performance.now() - began < 500) requestAnimationFrame(draw)
      const from = still ?? sampleArt(4), base = big(from), stack = !problem && stackAt(live, (n) => PROPS[n]?.def ?? 0), seconds = calm ? 1 : (performance.now() - began) / 1000
      ctx.drawImage((stack && shade().effects(base, stack, base.height / 100, seconds)) || base, 0, 0, screen.width, screen.height)
    }
    requestAnimationFrame(draw)
  }, true)
}
const sized = document.createElement('canvas')
/** The picture at the size of the preview, so that sizes look as they do in the video. */
function big(from: HTMLCanvasElement) {
  Object.assign(sized, { width: 480, height: 270 })
  const c = sized.getContext('2d')!, k = Math.max(480 / from.width, 270 / from.height)
  c.drawImage(from, (480 - from.width * k) / 2, (270 - from.height * k) / 2, from.width * k, from.height * k)
  return sized
}
async function grabbed() {
  if (!sequence().total) return void toast('Add a clip first, then its picture can be used here.')
  const shown = await createImageBitmap(await grab()), c = el('canvas')
  Object.assign(c, { width: 960, height: Math.round((960 * shown.height) / shown.width) })
  c.getContext('2d')!.drawImage(shown, 0, 0, c.width, c.height)
  shown.close()
  return c
}
let marks: number[] = []
/** Puts an own effect on the selected item. If it follows the beat, the beat markers of the timeline set it. */
export function useEffect(id: string) {
  addEffect(id)
  const names = settingsOf(id), bpm = names.find((n) => n.endsWith('Bpm')), first = names.find((n) => n.endsWith('First'))
  if (!bpm || !first || marks.length < 3) return
  const gaps = marks.slice(1).map((m, i) => m - marks[i]).sort((a, b) => a - b), gap = gaps[gaps.length >> 1]
  if (gap > 50) target().change((look) => Object.assign((look.v ??= {}), { [bpm]: Math.round(6e6 / gap) / 100, [first]: Math.round(marks[0]) / 1000 }))
}
extra['craft'] = (c: Context) => {
  marks = [...(c.markers ?? [])].sort((a, b) => a - b)
  void craft()
}
export function removeEffect(id: string) {
  keepRecipe(id)
  recipes.delete(id)
  // Items that use it still can. It only leaves the library.
  if (EFFECTS[id]) EFFECTS[id].inner = true
  shelf('Effects', true)
}
