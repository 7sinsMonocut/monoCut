import type { Scene, Key, Point } from './scenes'
import type { Plan } from './export'

export type Pages = {
  chapters: { id: string; pageIds: string[]; title: string; readingOrder: string }[]
  pages: { id: string; assetId: string; chapterId: string; order: number }[]
  panels: {
    id: string
    pageId: string
    order: number
    polygon: Point[]
    cropShape: string
    state: string
  }[]
  narration: { id: string; panelIds: string[]; text: string }[]
  keyframes: Key[]
  detection: { minimumGutterPx: number; gutterBrightness: number }
  composition: {
    layout: string
    panelDurationMs: number
    blurBackground: boolean
    blurRadius: number
    shadow: boolean
  }
}
export type Draft = Plan & {
  pages: Pages
  pageSize: [number, number]
  position: number
  usePages: boolean
  useText: boolean
}
export type Views = Map<string, { url: string }>
export function scenesFor(p: Pages, views: Views) {
  const order = new Map(p.chapters.flatMap((c) => c.pageIds).map((id, i) => [id, i]))
  const urls = new Map(p.pages.map((page) => [page.id, views.get(page.assetId)?.url]))
  const lines = new Map(p.narration.flatMap((n) => n.panelIds.map((id) => [id, n.text] as const)))
  const keys = new Map<string, Key[]>()
  for (const k of p.keyframes) {
    if (!keys.has(k.panelId)) keys.set(k.panelId, [])
    keys.get(k.panelId)!.push(k)
  }
  const scenes: Scene[] = p.panels
    .filter((panel) => panel.state === 'approved')
    .sort((a, b) => order.get(a.pageId)! - order.get(b.pageId)! || a.order - b.order)
    .map((panel) => ({
      ...p.composition,
      ...panel,
      url: urls.get(panel.pageId)!,
      keys: keys.get(panel.id) ?? [],
      durationMs: p.composition.panelDurationMs,
      narration: lines.get(panel.id) ?? '',
    }))
  if (!scenes.length) throw Error('Approve a panel first.')
  return scenes
}
export function setNarration(p: Pages, id: string, text: string) {
  const cue = p.narration.find((n) => n.panelIds.includes(id))
  if (!text.trim()) p.narration = p.narration.filter((n) => n !== cue)
  else if (cue) cue.text = text
  else p.narration.push({ id: crypto.randomUUID(), panelIds: [id], text })
}
export function reorder<T>(list: T[], item: T, delta: number) {
  const index = list.indexOf(item),
    dest = index + delta
  if (index >= 0 && dest >= 0 && dest < list.length) list.splice(dest, 0, ...list.splice(index, 1))
}
