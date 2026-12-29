// Called after every editor render. Each part decides cheaply whether it changed.
import { emit } from './bus'
import { mountGizmo } from './gizmo'
import { gradePanel } from './grade'
import { flipPanel } from './flipbook'
import { graphPanel } from './graph'
import { inspector } from './inspector'
import { mixerPanel } from './mixer'
import { draw, monitorCanvas } from './monitor'
import { shelf } from './shelf'
import { select, type Kind } from './target'

let canvas: HTMLCanvasElement | null = null
let scroll: HTMLElement | null = null
export function panels(kind: string, id: string, tab: string) {
  select(kind as Kind, id)
  const now = monitorCanvas()
  if (now !== canvas) {
    canvas = now
    if (now) mountGizmo()
    draw()
  }
  const lanes = document.querySelector<HTMLElement>('#timeline-scroll')
  if (lanes && lanes !== scroll) {
    scroll = lanes
    // Browsers only allow Ctrl+wheel zooming from a non-passive listener.
    lanes.addEventListener(
      'wheel',
      (e) => {
        if (!e.ctrlKey && !e.metaKey) return
        e.preventDefault()
        emit('wheel', [e.clientX, e.deltaY * (e.deltaMode ? 24 : 1)])
      },
      { passive: false },
    )
  }
  inspector()
  shelf(tab)
  gradePanel()
  graphPanel()
  flipPanel()
  mixerPanel()
}
let resize = 0
addEventListener('resize', () => {
  clearTimeout(resize)
  resize = window.setTimeout(() => emit('refit'), 120)
})
