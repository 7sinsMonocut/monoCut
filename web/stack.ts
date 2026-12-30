// The stack of added effects on the right side: order, on and off, and every setting with keyframes.
import { emit, toast } from './bus'
import { el } from './controls'
import { colored, pickOne, prop, section, type SectionPart } from './inspector'
import { colorsOf, EFFECTS, settingsOf, stackOf } from './stylize'
import { PROPS, type Look } from './look'
import { craft } from './craft'
import { recipes } from './recipe'
import { canFollow, followButton } from './point'
import { ClipTarget, CueTarget, LayerTarget, MasterTarget, target } from './target'

type Item = ReturnType<typeof stackOf>[number]
const write = (list: Item[]) => target().change((look) => {
  ;(look.s ??= {}).fx = list.map((i) => (i.on ? '' : '!') + i.id).join(',')
})
export const canStack = () => {
  const t = target()
  return t instanceof ClipTarget || t instanceof CueTarget || t instanceof MasterTarget || (t instanceof LayerTarget && !['null', 'camera', 'light'].includes(t.layer.gen ?? ''))
}
/** Put an effect at the end of the stack of the selected item, or of the whole video. */
export function addEffect(id: string) {
  const t = target()
  if (!canStack()) return toast('This item has no picture. Select a clip, a layer or text.')
  if (t.locked) return emit('error', 'This item is locked. Unlock it to edit.')
  const list = stackOf(t.look)
  if (list.some((i) => i.id === id)) return toast(EFFECTS[id].name + ' is already there. Change it on the right.')
  if (list.length >= 24) return emit('error', 'More than 24 effects on one item are not possible.')
  localStorage.setItem('monocut.effect', id)
  write([...list, { id, on: true }])
  // The panel is built in the next frame.
  setTimeout(() => [...document.querySelectorAll('#inspector .fx')].at(-1)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 120)
  toast(EFFECTS[id].name + (t instanceof MasterTarget ? ' added to the whole video' : ' added'))
}
/** Put ready-made effects on the selected item. Those that are there already only get the new settings. */
export function useStack(ready: Look, name: string) {
  const t = target(), ids = stackOf(ready).map((i) => i.id)
  if (!canStack()) return toast('This item has no picture. Select a clip, a layer or text.')
  if (t.locked) return emit('error', 'This item is locked. Unlock it to edit.')
  const list = stackOf(t.look)
  if (new Set([...list.map((i) => i.id), ...ids]).size > 24) return emit('error', 'More than 24 effects on one item are not possible.')
  t.change((look) => {
    for (const n of ids.flatMap((id) => [...settingsOf(id), ...colorsOf(id).map(([n]) => n)])) {
      delete look.v?.[n]
      delete look.k?.[n]
      delete look.s?.[n]
    }
    Object.assign((look.v ??= {}), ready.v)
    Object.assign((look.s ??= {}), ready.s, { fx: [...list.map((i) => (i.on || ids.includes(i.id) ? '' : '!') + i.id), ...ids.filter((id) => !list.some((i) => i.id === id))].join(',') })
  })
  toast(name + (t instanceof MasterTarget ? ' added to the whole video' : ' added'))
}
/** Every setting of an effect, or of a transition from a plug-in. */
export const settingRows = (id: string) => {
  const e = EFFECTS[id], keys = Object.keys(e.set)
  return [
    ...settingsOf(id).map((n, i) => {
      const names = e.pick?.[keys[i]]
      return names ? pickOne(PROPS[n].label, names.map((name, v) => [String(v), name]), () => String(Math.round(target().get(n))), (v) => target().set(n, Number(v))) : prop(n, PROPS[n].label)
    }),
    ...colorsOf(id).map(([n, label, def]) => colored(label, n, def)),
  ]
}
function drop(id: string) {
  const names = [...settingsOf(id), ...colorsOf(id).map(([n]) => n)]
  target().change((look) => {
    for (const n of names) {
      delete look.v?.[n]
      delete look.k?.[n]
      delete look.s?.[n]
    }
    ;(look.s ??= {}).fx = stackOf(look).filter((i) => i.id !== id).map((i) => (i.on ? '' : '!') + i.id).join(',')
  })
}
export function stackPanel() {
  const list = stackOf(target().look),
    parts: SectionPart[] = []
  list.forEach((item, i) => {
    const e = EFFECTS[item.id],
      box = el('div', '', 'fx' + (item.on ? '' : ' off')),
      head = el('div', '', 'fx-head'),
      on = el('input')
    on.type = 'checkbox'
    on.checked = item.on
    on.setAttribute('aria-label', e.name + ' on')
    on.onchange = () => write(list.map((x) => (x === item ? { ...x, on: on.checked } : x)))
    const small = (sign: string, label: string, click: () => void, off = false) => {
      const b = el('button', sign, 'icon')
      b.title = label
      b.setAttribute('aria-label', label)
      b.disabled = off
      b.onclick = click
      return b
    }
    const swap = (to: number) => {
      const next = [...list]
      next.splice(to, 0, ...next.splice(i, 1))
      write(next)
    }
    const name = el('b', e.name)
    name.title = e.about
    head.append(
      on, name,
      small('↑', e.name + ' earlier', () => swap(i - 1), !i), small('↓', e.name + ' later', () => swap(i + 1), i === list.length - 1),
      ...(recipes.has(item.id) && !recipes.get(item.id)!.plug ? [small('✎', 'Change how ' + e.name + ' is built', () => void craft(recipes.get(item.id)))] : []),
      small('↺', 'Reset ' + e.name, () => target().reset([...settingsOf(item.id), ...colorsOf(item.id).map(([n]) => n)])), small('×', 'Remove ' + e.name, () => drop(item.id)),
    )
    box.append(head)
    if (item.on) {
      box.append(...settingRows(item.id))
      const has = (key: string) => key in e.set, own = (key: string) => settingsOf(item.id)[Object.keys(e.set).indexOf(key)]
      if (canFollow() && has('x') && has('y')) box.append(followButton('Follow something in the picture…', own('x'), own('y'), `Click what “${e.name}” should stay on`))
      if (canFollow() && has('x2') && has('y2')) box.append(followButton('Second point follows…', own('x2'), own('y2'), 'Click the second thing to follow'))
    }
    parts.push(box)
  })
  if (list.length) section('Added effects', [], ...parts)
}
