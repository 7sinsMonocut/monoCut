export function el<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', cls = '') {
  const node = document.createElement(tag)
  node.className = cls
  node.textContent = text
  return node
}
export function row(...children: HTMLElement[]) {
  const line = el('div', '', 'studio-row')
  line.append(...children)
  return line
}
export function hint(text: string) {
  const wrap = el('span', '', 'hint-wrap'),
    trigger = el('button', '?', 'hint-button'),
    popup = el('span', text, 'hint-popup')
  trigger.type = 'button'
  trigger.title = text
  trigger.setAttribute('aria-label', 'Hint: ' + text)
  trigger.setAttribute('aria-expanded', 'false')
  popup.hidden = true
  trigger.onclick = () => {
    const open = trigger.getAttribute('aria-expanded') !== 'true'
    trigger.setAttribute('aria-expanded', String(open))
    popup.hidden = !open
  }
  wrap.append(trigger, popup)
  return wrap
}
export function button(label: string, click: () => unknown, primary = false) {
  const b = el('button', label, primary ? 'primary' : 'subtle')
  b.onclick = click
  return b
}
export function field(label: string, input: HTMLElement) {
  const l = el('label', label)
  l.append(input)
  return l
}
export function num(
  label: string,
  value: number,
  min: number,
  max: number,
  set: (v: number) => void,
  step = 1,
) {
  const input = el('input')
  Object.assign(input, { type: 'number', min, max, step, value })
  input.onchange = () => {
    if (!input.value || !input.checkValidity()) {
      input.value = String(value)
      return
    }
    value = input.valueAsNumber
    set(value)
  }
  return field(label, input)
}
export function check(label: string, value: boolean, set: (v: boolean) => void) {
  const input = el('input')
  input.type = 'checkbox'
  input.checked = value
  input.onchange = () => set(input.checked)
  return field(label, input)
}
export function select(
  label: string,
  value: string,
  options: [string, string][],
  set: (v: string) => void,
) {
  const input = el('select')
  for (const [id, title] of options) input.add(new Option(title, id, false, id === value))
  input.onchange = () => set(input.value)
  return field(label, input)
}
export function picker(label: string, accept: string, onFiles: (files: File[]) => void) {
  const input = el('input')
  Object.assign(input, { type: 'file', multiple: true, accept })
  input.onchange = () => {
    onFiles(Array.from(input.files ?? []))
    input.value = ''
  }
  return button(label, () => input.click())
}
export function toggle(list: string[], id: string, on: boolean) {
  if (on && !list.includes(id)) list.push(id)
  if (!on && list.includes(id)) list.splice(list.indexOf(id), 1)
}
