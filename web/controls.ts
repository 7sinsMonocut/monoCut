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
/** Slider with its value beside it. */
export function slide(label: string, value: number, min: number, max: number, step: number, set: (v: number) => void, unit = '') {
  const input = el('input'),
    out = el('output')
  Object.assign(input, { type: 'range', min, max, step, value })
  const show = () => {
    out.textContent = input.value + unit
    input.style.setProperty('--at', ((input.valueAsNumber - min) / (max - min)) * 100 + '%')
  }
  input.oninput = () => (show(), set(input.valueAsNumber))
  show()
  const line = field(label, input)
  line.classList.add('slide')
  line.append(out)
  return line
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
type Offer = (title: string, accept: string, many: boolean, browse: () => Promise<File[]>) => Promise<File[]> | undefined
let offer: Offer = () => undefined
/** The project shows its own media first, see bin.ts. */
export const useOffer = (fn: Offer) => (offer = fn)
/** Files from the computer. */
export const browse = (accept: string, many = false) =>
  new Promise<File[]>((done) => {
    const input = el('input')
    Object.assign(input, { type: 'file', multiple: many, accept })
    input.onchange = () => done([...(input.files ?? [])])
    input.oncancel = () => done([])
    input.click()
  })
/** Files of this project or from the computer. Empty when nothing was chosen. */
export function askFiles(title: string, accept: string, many = false): Promise<File[]> {
  const ask = () => browse(accept, many)
  return offer(title, accept, many, ask) ?? ask()
}
export function picker(label: string, accept: string, onFiles: (files: File[]) => void, many = false) {
  return button(label, async () => {
    const files = await askFiles(label.replace(/^\d+\. /, ''), accept, many)
    if (files.length) onFiles(files)
  })
}
export function toggle(list: string[], id: string, on: boolean) {
  if (on && !list.includes(id)) list.push(id)
  if (!on && list.includes(id)) list.splice(list.indexOf(id), 1)
}

/**
 * Adobe-style number: drag it sideways to change it, click it to type.
 * Shift is ten times faster and Ctrl ten times finer. `perPixel` is the change for one pixel.
 */
export function hot(input: HTMLInputElement, perPixel: number, set: (v: number) => void) {
  input.classList.add('hot')
  input.title = 'Drag sideways to change, or click to type'
  input.addEventListener('pointerdown', (e) => {
    if (e.button || document.activeElement === input || input.disabled) return
    e.preventDefault()
    const from = input.valueAsNumber || 0
    let moved = 0,
      last = e.clientX
    const move = (m: PointerEvent) => {
      const dx = m.clientX - last
      last = m.clientX
      moved += dx * (m.shiftKey ? 10 : m.ctrlKey || m.metaKey ? 0.1 : 1)
      if (!input.dataset.drag && Math.abs(moved) < 3) return
      input.dataset.drag = '1'
      const step = perPixel >= 1 ? 1 : perPixel >= 0.1 ? 0.1 : 0.01
      const v = Math.round((from + moved * perPixel) / step) * step
      const low = input.min === '' ? -Infinity : Number(input.min),
        high = input.max === '' ? Infinity : Number(input.max)
      set(Math.max(low, Math.min(high, Number(v.toFixed(3)))))
    }
    const up = () => {
      input.removeEventListener('pointermove', move)
      input.removeEventListener('pointerup', up)
      input.removeEventListener('pointercancel', up)
      if (input.dataset.drag) delete input.dataset.drag
      else {
        input.focus()
        input.select()
      }
    }
    input.setPointerCapture(e.pointerId)
    input.addEventListener('pointermove', move)
    input.addEventListener('pointerup', up)
    input.addEventListener('pointercancel', up)
  })
  return input
}
