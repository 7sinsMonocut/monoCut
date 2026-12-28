// Find any command by typing part of its name.
import { emit } from './bus'
import { el } from './controls'

type Command = [id: string, label: string, keys: string]
/** The list comes from the editor, which also owns menus and shortcuts. */
export function palette(commands: Command[]) {
  if (document.querySelector('.palette')) return
  const dialog = el('dialog', '', 'palette'),
    input = el('input'),
    list = el('div')
  input.placeholder = 'Type what you want to do'
  input.setAttribute('aria-label', 'Find a command')
  list.setAttribute('role', 'listbox')
  let found: Command[] = [],
    at = 0
  const run = (name: string) => {
    dialog.close()
    emit('cmd', name)
  }
  const draw = () => {
    const words = input.value.toLowerCase().split(/\s+/).filter(Boolean)
    found = commands.filter(([, label]) => words.every((w) => label.toLowerCase().includes(w)))
    at = Math.max(0, Math.min(found.length - 1, at))
    list.replaceChildren(
      ...found.map(([name, label, key], i) => {
        const b = el('button')
        b.setAttribute('role', 'option')
        b.setAttribute('aria-selected', String(i === at))
        b.append(el('span', label), el('kbd', key ?? ''))
        b.onclick = () => run(name)
        return b
      }),
    )
    list.children[at]?.scrollIntoView({ block: 'nearest' })
  }
  input.oninput = () => {
    at = 0
    draw()
  }
  dialog.onkeydown = (e) => {
    e.stopPropagation()
    if (e.key === 'ArrowDown') at++
    else if (e.key === 'ArrowUp') at--
    else if (e.key === 'Enter') {
      e.preventDefault()
      if (found[at]) run(found[at][0])
      return
    } else return
    e.preventDefault()
    draw()
  }
  dialog.onclick = (e) => e.target === dialog && dialog.close()
  dialog.onclose = () => dialog.remove()
  dialog.append(input, list)
  document.body.append(dialog)
  draw()
  dialog.showModal()
}
