import { layers } from './layers'

type Player = { element: HTMLMediaElement; file: File; url: string }
const active = new Map<string, Player>()
let frame = 0
let position = 0
export function monitorTime() {
  return position
}
function release(id: string, player: Player) {
  const el = player.element
  el.pause()
  el.removeAttribute('src')
  el.load()
  el.remove()
  URL.revokeObjectURL(player.url)
  active.delete(id)
}
export function resetMonitor() {
  cancelAnimationFrame(frame)
  for (const [id, player] of active) release(id, player)
}
function layersAt(box: HTMLElement, ms: number, play: boolean, force: boolean) {
  if (!layers.tracks.length && !active.size) return
  const keep = new Set<string>()
  for (const [i, t] of layers.tracks.entries()) {
    const local = ms - t.start,
      duration = t.to - t.from
    if (t.panel || local < 0 || local >= duration) continue
    const item = layers.library.get(t.assetId)
    if (!item || item.kind === 'font' || (item.kind === 'audio' && !t.gain)) continue
    keep.add(t.id)
    let player = active.get(t.id)
    if (player && player.file !== item.file) {
      release(t.id, player)
      player = undefined
    }
    if (!player) {
      const element = document.createElement(item.kind === 'audio' ? 'audio' : 'video')
      const url = URL.createObjectURL(item.file)
      element.src = url
      if (element instanceof HTMLVideoElement) {
        element.playsInline = true
        box.append(element)
      }
      player = { element, file: item.file, url }
      active.set(t.id, player)
    }
    const el = player.element
    const fade = t.fade ? Math.min(1, local / t.fade, (duration - local) / t.fade) : 1
    if (el instanceof HTMLVideoElement) {
      Object.assign(el.style, {
        left: t.x + '%',
        top: t.y + '%',
        width: t.width + '%',
        opacity: String(fade * t.opacity),
        zIndex: String(i + 1),
      })
    }
    el.volume = Math.min(1, t.gain * fade)
    el.muted = t.gain === 0
    const second = (t.from + local) / 1000
    if (force || (!el.seeking && Math.abs(el.currentTime - second) > 0.14)) el.currentTime = second
    if (play && el.paused && !el.error) void el.play().catch(() => {})
    if (!play && !el.paused) el.pause()
  }
  for (const [id, player] of active) if (!keep.has(id)) release(id, player)
}

// The primary video supplies the source clock. For sound-only projects use
// monotonic time and notify the same Rust transport through its video node.
export function preview(
  v: HTMLVideoElement,
  url: string,
  at: number,
  end: number,
  muted: boolean,
  play: boolean,
  eco: boolean,
  timeline: number,
) {
  cancelAnimationFrame(frame)
  v.pause()
  position = timeline
  const box = v.parentElement!.querySelector<HTMLElement>('.mix-monitor')!
  const source = Math.max(0, Math.min(at, end - 1))
  v.style.filter = layers.blur ? 'blur(' + (layers.blur * v.clientHeight) / 540 + 'px)' : ''
  if (url) {
    if (v.src !== url) v.src = url
    v.muted = muted
    v.currentTime = source / 1000
  } else if (v.hasAttribute('src')) {
    v.removeAttribute('src')
    v.load()
  }
  layersAt(box, position, play, true)
  if (!play) return
  const origin = performance.now()
  let last = 0,
    lastMix = 0
  function tick(now: number) {
    if (url && v.paused) {
      layersAt(box, position, false, false)
      return
    }
    const clock = url ? v.currentTime * 1000 : source + now - origin
    position = timeline + clock - source
    if (!v.seeking && clock >= end) {
      v.pause()
      layersAt(box, position, false, false)
      v.dispatchEvent(new Event('ended'))
      return
    }
    if (now - lastMix > (eco ? 80 : 32)) {
      layersAt(box, position, !url || (!v.seeking && v.readyState >= 2), false)
      lastMix = now
    }
    if (now - last > (eco ? 200 : 80)) {
      v.dispatchEvent(new Event('timeupdate'))
      last = now
    }
    frame = requestAnimationFrame(tick)
  }
  if (url)
    void v.play().catch((e) => {
      if (e.name !== 'AbortError') v.dispatchEvent(new Event('error'))
    })
  frame = requestAnimationFrame(tick)
}
