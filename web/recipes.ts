// Declarative third-party plugins have no access to media bytes or network APIs.
import type { Draft } from './composition'
import type { Layers } from './layers'
import { button, el, picker, row } from './controls'
import { VISUALS } from './visualize'

type Recipe = {
  api: 1
  id: string
  name: string
  version: string
  steps: { op: string; value: string | number | boolean }[]
}
const key = 'monocut.recipes.v1'
const choices: Record<string, (value: unknown) => boolean> = {
  visual: (v) => typeof v === 'string' && VISUALS.includes(v),
  blur: (v) => typeof v === 'number' && v >= 0 && v <= 64,
  karaoke: (v) => typeof v === 'boolean',
  panelLayout: (v) => typeof v === 'string' && ['scroll', 'focus-card', 'free'].includes(v),
  panelShadow: (v) => typeof v === 'boolean',
  captionSize: (v) => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 512,
  captionColor: (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v),
  volume: (v) => typeof v === 'number' && v >= 0 && v <= 2,
}
function validate(r: Recipe) {
  if (
    !r ||
    r.api !== 1 ||
    typeof r.id !== 'string' ||
    !/^[a-z0-9.-]{2,80}$/.test(r.id) ||
    typeof r.name !== 'string' ||
    !r.name.trim() ||
    r.name.length > 64 ||
    typeof r.version !== 'string' ||
    !/^\d+\.\d+\.\d+$/.test(r.version) ||
    !Array.isArray(r.steps) ||
    !r.steps.length ||
    r.steps.length > 32 ||
    r.steps.some((s) => !s || !Object.hasOwn(choices, s.op) || !choices[s.op](s.value))
  )
    throw Error('Invalid Studio recipe or unsupported API.')
  return r
}
function run(r: Recipe, d: Draft, data: Layers) {
  for (const { op, value } of validate(r).steps) {
    switch (op) {
      case 'visual':
        data.visual = value as Layers['visual']
        break
      case 'blur':
        data.blur = Number(value)
        break
      case 'karaoke':
        data.karaoke = Boolean(value)
        break
      case 'panelLayout':
        d.pages.composition.layout = String(value)
        break
      case 'panelShadow':
        d.pages.composition.shadow = Boolean(value)
        break
      case 'volume':
        for (const t of data.tracks)
          if (!t.locked && data.library.get(t.assetId)?.kind === 'audio') t.gain = Number(value)
        break
      case 'captionSize':
        for (const c of d.textCues) if (!data.locked.includes(c.id)) c.fontSize = Number(value)
        break
      case 'captionColor':
        for (const c of d.textCues) if (!data.locked.includes(c.id)) c.color = String(value)
        break
    }
  }
}
export function recipes(body: HTMLElement, d: Draft, data: Layers, status: HTMLElement) {
  let list: Recipe[] = []
  try {
    list = JSON.parse(localStorage.getItem(key) || '[]').map(validate)
  } catch {}
  const save = () => {
    try {
      localStorage.setItem(key, JSON.stringify(list))
    } catch {
      status.textContent = 'Storage unavailable. Changes last only in this window.'
    }
    draw()
  }
  const draw = () => {
    body.replaceChildren(
      el(
        'p',
        'Install JSON recipes on this device. Review the operations and run a recipe on the current draft. Apply saves the edit.',
      ),
      picker('Install recipe', '.json', async (files) => {
        try {
          for (const file of files) {
            if (file.size > 65536 || list.length >= 100) throw Error('Limit of 100 recipes, 64 KiB each.')
            const r = validate(JSON.parse(await file.text()))
            if (list.some((x) => x.id === r.id)) throw Error('Remove the installed version first.')
            list.push(r)
            save()
          }
        } catch (e) {
          status.textContent = String(e)
        }
      }, true),
    )
    for (const r of list) {
      const card = el('article')
      card.append(
        el('b', r.name + ' · ' + r.version),
        el('p', r.steps.map((s) => s.op + ' → ' + s.value).join(' · ')),
        row(
          button('Run on draft', () => {
            run(r, d, data)
            status.textContent = 'Applied ' + r.name + ' to the Studio draft.'
          }),
          button('Uninstall', () => {
            list = list.filter((x) => x !== r)
            save()
          }),
        ),
      )
      body.append(card)
    }
  }
  draw()
}
