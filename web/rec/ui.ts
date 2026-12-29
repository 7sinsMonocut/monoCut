// The window of the recorder: stage, scenes, sources, mixer, settings, recordings and small floating controls.
import './rec.css'
import { addSource, extra, save } from '../actions'
import { emit, toast } from '../bus'
import { browse, button, check, el, field, num, row, select, slide } from '../controls'
import { sheet } from '../jobs'
import { addFile, layers } from '../layers'
import { bitrate, clock, CODECS, codecString, corner, holds, KEYS, KINDS, lookOf, place, QUALITY, readSetup, snap, TRANSITIONS, type Channel, type Codec, type Item, type Kind, type Source } from './model'
import { ready } from './host'
import { canCamera, canScreen, Recorder, voice } from './recorder'
import { collect, native, phoneScreen } from './phone'
import { shelf, type Take } from './shelf'
import { soundOf, wrap } from './take'
import { COMPUTER, presses, tools } from './tools'
import { connected } from '../local'

const ICONS: Record<string, string> = {
  screen: 'M3 5h18v11H3zM9 20h6M12 16v4', camera: 'M4 7h11v10H4zM15 11l5-3v8l-5-3', picture: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4', video: 'M5 4l14 8-14 8z', text: 'M5 6V4h14v2M12 4v16M9 20h6', color: 'M12 3a9 9 0 1 0 0 18c2 0 1-3 3-3h3a3 3 0 0 0 3-3c0-7-4-12-9-12z',
  hide: 'M3 12s3-6 9-6 9 6 9 6-3 6-9 6-9-6-9-6zM4 4l16 16', pen: 'M4 20l4-1L20 7l-3-3L5 16z', eye: 'M3 12s3-6 9-6 9 6 9 6-3 6-9 6-9-6-9-6zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z', off: 'M3 12s3-6 9-6 9 6 9 6M4 4l16 16', lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3', open: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0',
  up: 'M12 19V5M6 11l6-6 6 6', down: 'M12 5v14M6 13l6 6 6-6', bin: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13', add: 'M12 5v14M5 12h14', copy: 'M8 8h11v12H8zM5 16V4h11', gear: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1', mic: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM6 11a6 6 0 0 0 12 0M12 17v4', mute: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM4 4l16 16M12 17v4', ear: 'M4 14v-2a8 8 0 0 1 16 0v2M4 14h3v6H4zM17 14h3v6h-3z', back: 'M14 5l-7 7 7 7', edit: 'M4 20l4-1L20 7l-3-3L5 16z', again: 'M20 12a8 8 0 1 1-2.5-5.8M20 4v5h-5',
}
function icon(name: string) {
  const span = el('span', '', 'rec-icon')
  span.innerHTML = `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICONS[name] ?? ''}"/></svg>`
  return span
}
/** A small button that is only a picture, with its words for everyone who cannot see it. */
function tool(name: string, label: string, click: () => unknown, on?: boolean) {
  const b = el('button', '', 'rec-tool')
  b.append(icon(name))
  b.type = 'button'
  b.title = label
  b.setAttribute('aria-label', label)
  if (on !== undefined) b.setAttribute('aria-pressed', String(on))
  b.onclick = (e) => {
    e.stopPropagation()
    click()
  }
  return b
}
const MB = (n: number) => (n >= 1e9 ? (n / 1e9).toFixed(2) + ' GB' : (n / 1e6).toFixed(n < 1e7 ? 1 : 0) + ' MB')
const SIZES: [string, string, number, number][] = [
  ['720', '1280 × 720 (HD)', 1280, 720], ['1080', '1920 × 1080 (Full HD)', 1920, 1080], ['1440', '2560 × 1440 (2K)', 2560, 1440], ['2160', '3840 × 2160 (4K)', 3840, 2160], ['wide', '3440 × 1440 (ultrawide)', 3440, 1440], ['tall', '1080 × 1920 (vertical)', 1080, 1920], ['square', '1080 × 1080 (square)', 1080, 1080],
]
type PiP = { requestWindow(o: { width: number; height: number }): Promise<Window> }

let opened: Studio | undefined
class Studio {
  private root = el('div', '', 'rec')
  private stage = el('div', '', 'rec-stage')
  private program = el('canvas')
  private preview = el('canvas')
  private frame = el('div', '', 'rec-frame')
  private lines = el('div', '', 'rec-lines')
  private docks = { scenes: el('section', '', 'rec-dock'), sources: el('section', '', 'rec-dock'), mixer: el('section', '', 'rec-dock wide'), control: el('section', '', 'rec-dock') }
  private side = el('aside', '', 'rec-side')
  private timer = el('strong', '00:00', 'rec-time')
  private info = el('span', '', 'rec-info')
  private count = el('div', '', 'rec-count')
  private note = el('div', '', 'rec-note')
  private r: Recorder
  private picked = ''
  private pen?: { shape: 'pen' | 'arrow' | 'box'; color: string; width: number }
  private meters: [string | undefined, HTMLElement][] = []
  private floats?: Window
  private mouse = { x: 0.5, y: 0.5 }
  private frameId = 0
  private noteOut = 0
  private cancelCount?: () => void
  private tab = 'sources'
  constructor() {
    voice.say = (text) => this.say(text)
    this.r = new Recorder(this.program, this.preview, (what) => (what === 'takes' || !this.r ? undefined : what === 'state' ? this.state() : this.draw()))
    this.r.ended = () => void this.stop()
    this.root.setAttribute('role', 'dialog')
    this.root.setAttribute('aria-label', 'Recorder')
    const head = el('header', '', 'rec-head'), back = button('Close', () => this.close())
    back.prepend(icon('back'))
    head.append(back, el('h1', 'Recorder'), this.timer, this.info, el('span', '', 'rec-space'), ...(native ? [button('Phone screen', () => this.phone())] : []), button('Recordings', () => void this.takes()), ...('documentPictureInPicture' in window ? [Object.assign(button('Small controls', () => void this.float()), { className: 'subtle rec-wide' })] : []), button('Settings', () => void this.settings()))
    this.program.setAttribute('aria-label', 'Picture that is recorded')
    this.preview.setAttribute('aria-label', 'Scene in preparation')
    this.stage.append(this.wrapOf(this.preview, 'Preview'), this.wrapOf(this.program, 'On air'))
    this.frame.hidden = true
    this.note.setAttribute('role', 'status')
    this.count.hidden = true
    const middle = el('div', '', 'rec-middle')
    middle.append(this.stage, this.side)
    const tabs = el('nav', '', 'rec-tabs')
    for (const [k, name] of [['scenes', 'Scenes'], ['sources', 'Sources'], ['mixer', 'Sound'], ['side', 'Adjust']]) {
      const b = button(name, () => ((this.tab = k), this.tabs()))
      b.dataset.tab = k
      tabs.append(b)
    }
    const under = el('div', '', 'rec-docks')
    under.append(this.docks.scenes, this.docks.sources, this.docks.mixer, this.docks.control)
    this.root.append(head, middle, tabs, under, this.count, this.note)
    document.body.append(this.root)
    this.hands()
    addEventListener('keydown', this.key, true)
    addEventListener('beforeunload', this.leaving)
    addEventListener('resize', this.fit)
    this.draw()
    this.tabs()
    const loop = () => {
      this.level()
      this.frameId = requestAnimationFrame(loop)
    }
    this.frameId = requestAnimationFrame(loop)
    void this.rescue()
    if (connected) this.unpress = presses((what) => (what.startsWith('scene') ? this.r.setup.scenes[Number(what[5]) - 1] && this.r.go(this.r.setup.scenes[Number(what[5]) - 1].id) : this.does(what)))
    void tools().then((can) => ((this.can = can), this.draw()))
    if (!this.r.setup.sources.length && !this.r.setup.channels.length) void this.first()
  }
  private can = { sound: false, stream: false }
  private unpress?: () => void
  private wrapOf(canvas: HTMLCanvasElement, name: string) {
    const w = el('div', '', 'rec-screen')
    w.append(canvas, el('span', name, 'rec-tag'))
    return w
  }
  private say(text: string) {
    this.note.textContent = text
    clearTimeout(this.noteOut)
    this.noteOut = window.setTimeout(() => (this.note.textContent = ''), 5000)
  }
  private try = (work: Promise<unknown> | undefined) => void work?.catch((e) => this.say((e as Error).message))
  private leaving = (e: BeforeUnloadEvent) => {
    if (this.r.busy) e.preventDefault()
  }
  close() {
    if (this.r.busy) return this.say(this.r.air ? 'End the broadcast first.' : 'Stop the recording first.')
    this.unpress?.()
    cancelAnimationFrame(this.frameId)
    removeEventListener('keydown', this.key, true)
    removeEventListener('beforeunload', this.leaving)
    removeEventListener('resize', this.fit)
    this.floats?.close()
    this.r.close()
    this.root.remove()
    voice.say = toast
    opened = undefined
  }

  // Beginning
  private first() {
    const { r } = this
    return sheet('What do you want to record?', (body, close) => {
      const pick = (title: string, about: string, icons: string[], go: () => Promise<unknown>) => {
        const b = el('button', '', 'rec-start')
        b.append(...icons.map(icon), el('b', title), el('small', about))
        b.onclick = () => (close(), this.try(go()))
        return b
      }
      const mic = () => r.addMic().catch((e) => this.say(e.message)), grid = el('div', '', 'rec-starts')
      if (canScreen()) {
        grid.append(
          pick('My screen', 'The whole screen, one window or one tab, with sound', ['screen'], async () => (await r.add('screen'), mic())),
          pick('Screen and camera', 'You in a round picture in the corner', ['screen', 'camera'], async () => {
            await r.add('screen')
            r.scene.name = 'Screen and me'
            await r.add('camera')
            const both = r.scene, cam = both.items[1].source, only = r.addScene()
            only.name = 'Only me'
            r.reuse(cam)
            Object.assign(only.items[0], { x: 0, y: 0, w: 1, h: 1, fit: 'fill', look: {} })
            const plain = r.addScene()
            plain.name = 'Only the screen'
            r.reuse(both.items[0].source)
            r.go(both.id, 'cut')
            if (r.setup.settings.studio) r.go(r.next, 'cut')
            await mic()
          }),
        )
      }
      if (native) grid.append(pick('The screen of this phone', 'Games, apps and videos, with your voice', ['screen'], async () => this.phone()))
      if (canCamera()) {
        grid.append(
          pick('Camera', 'A talk, a lesson or a vlog', ['camera'], async () => (await r.add('camera', {}, undefined, { fit: 'fill' }), mic())),
          pick('Vertical video', 'For Shorts, Reels and TikTok', ['camera', 'text'], async () => {
            Object.assign(r.setup.settings, { width: 1080, height: 1920 })
            r.size()
            await r.add('camera', {}, undefined, { fit: 'fill' })
            await mic()
          }),
          pick('Only my voice', 'A clean microphone recording with a plain picture', ['mic'], async () => (await r.add('color', { a: '#101418', b: '#26313d' }), mic())),
        )
      }
      grid.append(pick('Build my own', 'Begin with an empty scene', ['add'], async () => {}))
      body.append(grid)
      if (!canScreen() && !native) body.append(el('p', 'Browsers on phones and tablets cannot record the screen. On an iPhone or iPad, use Screen Recording in the Control Center and import the video.'))
      body.append(el('small', 'Everything stays on this device. You can change all of it later.'))
    })
  }
  private phone() {
    void phoneScreen((t) => void this.takes(t.id), (text) => this.say(text))
  }
  private async rescue() {
    // What the phone recorded while the editor was closed.
    const late = await collect().catch((e) => void this.say((e as Error).message))
    if (late) return void this.takes(late.id)
    const lost = (await shelf.takes().catch(() => [])).filter((t) => !t.done)
    if (!lost.length || this.r.busy) return
    await sheet('A recording was cut off', (body, close) => {
      body.append(el('p', lost.length === 1 ? 'monoCut was closed while it was recording. The pieces are still here.' : `${lost.length} recordings were cut off. The pieces are still here.`), button('Rescue', async () => {
        close()
        let good = 0
        for (const t of lost)
          await wrap(t).then(() => good++, () => shelf.remove(t.id))
        this.say(good ? 'Rescued. You find it under Recordings.' : 'Nothing was left to rescue.')
        if (good) void this.takes()
      }, true), button('Delete', async () => {
        for (const t of lost) await shelf.remove(t.id)
        close()
      }))
    })
  }

  // Drawing the window
  private draw() {
    this.root.classList.toggle('studio', this.r.setup.settings.studio)
    if (!this.r.editing.items.some((i) => i.id === this.picked)) this.picked = ''
    this.scenes()
    this.sources()
    this.mixer()
    this.control()
    this.adjust()
    this.fit()
    this.state()
    this.floatDraw()
  }
  private tabs() {
    this.root.dataset.tab = this.tab
    for (const b of this.root.querySelectorAll<HTMLElement>('.rec-tabs button')) b.setAttribute('aria-pressed', String(b.dataset.tab === this.tab))
  }
  private get item() {
    return this.r.editing.items.find((i) => i.id === this.picked)
  }
  private title(dock: HTMLElement, name: string, ...tools: HTMLElement[]) {
    const h = el('div', '', 'rec-title'), space = el('span', '', 'rec-space')
    h.append(el('h2', name), space, ...tools)
    dock.replaceChildren(h)
  }
  private rename(thing: { name: string }, what: string) {
    return sheet('Rename ' + what, (body, close) => {
      const input = el('input')
      input.value = thing.name
      input.maxLength = 80
      const done = () => {
        thing.name = input.value.trim() || thing.name
        const c = this.r.setup.channels.find((x) => x.id === (thing as Source).id)
        if (c) c.name = thing.name
        this.r.sync()
        close()
      }
      input.onkeydown = (e) => e.key === 'Enter' && done()
      body.append(field('Name', input), button('Rename', done, true))
      setTimeout(() => input.select())
    })
  }
  private scenes() {
    const { r } = this, d = this.docks.scenes
    this.title(d, 'Scenes', tool('copy', 'Copy this scene', () => r.addScene(r.editing)), tool('add', 'Add a scene', () => r.addScene()))
    const list = el('ul', '', 'rec-list')
    for (const [n, s] of r.setup.scenes.entries()) {
      const li = el('li'), b = el('button', '', 'rec-name')
      b.append(el('kbd', n < 9 ? String(n + 1) : ''), s.name)
      b.setAttribute('aria-pressed', String(s === r.editing))
      if (s === r.scene) li.className = 'on'
      b.onclick = () => r.go(s.id)
      b.ondblclick = () => void this.rename(s, 'scene')
      li.append(b, tool('edit', 'Rename ' + s.name, () => void this.rename(s, 'scene')), ...(r.setup.scenes.length > 1 ? [tool('bin', 'Delete ' + s.name, () => r.removeScene(s.id))] : []))
      li.draggable = true
      li.ondragstart = (e) => e.dataTransfer?.setData('text/rec-scene', s.id)
      li.ondragover = (e) => e.preventDefault()
      li.ondrop = (e) => {
        const from = r.setup.scenes.findIndex((x) => x.id === e.dataTransfer?.getData('text/rec-scene'))
        if (from < 0) return
        r.setup.scenes.splice(n, 0, r.setup.scenes.splice(from, 1)[0])
        r.sync()
      }
      list.append(li)
    }
    d.append(list)
  }
  private sources() {
    const { r } = this, d = this.docks.sources, scene = r.editing
    this.title(d, 'Sources', tool('add', 'Add a source', () => void this.addSheet()))
    const list = el('ul', '', 'rec-list')
    // What lies on top stands on top.
    for (const i of [...scene.items].reverse()) {
      const s = r.source(i.source)
      if (!s) continue
      const live = r.live.get(s.id), li = el('li'), b = el('button', '', 'rec-name')
      b.append(icon(s.kind), s.name)
      b.setAttribute('aria-pressed', String(i.id === this.picked))
      b.onclick = () => ((this.picked = i.id), this.draw())
      b.ondblclick = () => void this.rename(s, 'source')
      li.append(b)
      if (live?.state !== 'on' && live?.state !== 'asking') {
        const again = button(live?.state === 'ended' ? 'Open again' : 'Open', () => this.try(r.open(s)), true)
        again.classList.add('tiny')
        if (live?.why) again.title = live.why
        li.append(again)
      }
      li.append(tool(i.shown ? 'eye' : 'off', (i.shown ? 'Hide ' : 'Show ') + s.name, () => ((i.shown = !i.shown), r.sync()), i.shown), tool(i.locked ? 'lock' : 'open', (i.locked ? 'Unlock ' : 'Lock ') + s.name, () => ((i.locked = !i.locked), r.sync()), i.locked))
      if (i.id === this.picked) li.append(tool('up', 'Move up', () => r.move(i, 1)), tool('down', 'Move down', () => r.move(i, -1)), tool('bin', 'Remove ' + s.name, () => r.removeItem(i)))
      list.append(li)
    }
    if (!scene.items.length) {
      const b = button('Add a source', () => void this.addSheet(), true)
      d.append(el('p', 'This scene is empty.', 'rec-empty'), b)
    } else d.append(list)
  }
  private addSheet() {
    const { r } = this
    return sheet('Add a source', (body, close) => {
      const grid = el('div', '', 'rec-starts')
      for (const [kind, k] of Object.entries(KINDS) as [Kind, (typeof KINDS)[Kind]][]) {
        if ((kind === 'screen' && !canScreen()) || (kind === 'camera' && !canCamera())) continue
        const b = el('button', '', 'rec-start')
        b.append(icon(kind), el('b', k.name), el('small', k.about))
        b.onclick = async () => {
          close()
          const put = async (file?: File) => {
            const i = await r.add(kind, kind === 'text' ? { text: 'Your text', size: 64, backOn: true } : {}, file)
            this.picked = i?.id ?? ''
            if (kind === 'pen') this.pen = { shape: 'pen', color: '#ff3b30', width: 8 }
            this.draw()
          }
          if (kind === 'picture' || kind === 'video') {
            const [file] = await browse(kind === 'picture' ? 'image/*' : 'video/*,audio/*')
            if (file) this.try(put(file))
          } else this.try(put())
        }
        grid.append(b)
      }
      body.append(grid)
      const here = new Set(r.editing.items.map((i) => i.source)), others = r.setup.sources.filter((s) => !here.has(s.id))
      if (others.length) body.append(el('h3', 'Already open in another scene'), row(...others.map((s) => button(s.name, () => ((this.picked = r.reuse(s.id).id), close(), this.draw())))))
    })
  }
  private mixer() {
    const { r } = this, d = this.docks.mixer
    this.meters = []
    this.title(d, 'Sound', ...(this.can.sound && !r.setup.channels.some((c) => c.device === COMPUTER) ? [tool('screen', 'Add the sound of the whole computer', () => this.try(r.addComputer()))] : []), tool('add', 'Add a microphone', () => this.try(r.addMic())))
    const list = el('div', '', 'rec-mix')
    const strip = (name: string, idOf: string | undefined, ...parts: HTMLElement[]) => {
      const line = el('div', '', 'rec-strip'), bar = el('i', '', 'rec-meter'), top = el('div', '', 'rec-title')
      top.append(el('span', name, 'rec-label'), el('span', '', 'rec-space'), ...parts.slice(1))
      bar.append(el('b'), el('u'))
      this.meters.push([idOf, bar])
      line.append(top, bar, ...parts.slice(0, 1))
      list.append(line)
    }
    for (const c of r.setup.channels) {
      const on = r.micOn(c), level = slide('', c.gain, -60, 24, 0.5, (v) => ((c.gain = v), r.desk?.set(c), r.sync(false)), ' dB')
      level.querySelector('input')!.setAttribute('aria-label', 'Volume of ' + c.name)
      const again = button('Open', () => this.try(c.mic ? r.openMic(c) : r.source(c.id) && r.open(r.source(c.id)!)), true)
      again.classList.add('tiny')
      strip(c.name, c.id, level, ...(on ? [] : [again]), tool(c.muted ? 'mute' : 'mic', (c.muted ? 'Unmute ' : 'Mute ') + c.name, () => ((c.muted = !c.muted), r.desk?.set(c), r.sync()), !c.muted), ...(c.device === COMPUTER ? [] : [tool('ear', 'Listen to ' + c.name, () => ((c.listen = !c.listen), r.desk?.set(c), r.sync()), c.listen)]), tool('gear', 'Settings of ' + c.name, () => void this.channelSheet(c)))
    }
    if (r.setup.channels.length > 1) strip('Mix', undefined)
    if (!r.setup.channels.length) list.append(el('p', 'No sound yet. A screen or tab brings its own sound when you allow it.', 'rec-empty'), button('Add a microphone', () => this.try(r.addMic()), true))
    d.append(list)
  }
  private async channelSheet(c: Channel) {
    const { r } = this, devices = c.mic ? (await navigator.mediaDevices.enumerateDevices().catch(() => [])).filter((x) => x.kind === 'audioinput') : []
    return sheet(c.name, (body, close) => {
      const set = () => (r.desk?.set(c), r.sync()), anew = () => (r.sync(false), this.try(r.openMic(c)))
      if (c.mic && c.device !== COMPUTER) {
        body.append(
          select('Microphone', c.device, devices.map((x, i): [string, string] => [x.deviceId, x.label || 'Microphone ' + (i + 1)]), (v) => ((c.device = v), anew())),
          check('Remove background noise', c.noise, (v) => ((c.noise = v), anew())),
          check('Remove the echo of loudspeakers', c.echo, (v) => ((c.echo = v), anew())),
          check('Set the level by itself', c.auto, (v) => ((c.auto = v), anew())),
        )
      }
      body.append(
        slide('Volume', c.gain, -60, 24, 0.5, (v) => ((c.gain = v), set()), ' dB'),
        slide('Steady volume: loud parts down, quiet ones up', c.even, 0, 100, 1, (v) => ((c.even = v), set()), ' %'),
        slide('Silence below (0 is off)', c.gate, -80, 0, 1, (v) => ((c.gate = v), set()), ' dB'),
        check('Cut rumble and desk bumps', c.low, (v) => ((c.low = v), set())),
        slide('Sound comes too early: delay it by', c.delay, 0, 1000, 5, (v) => ((c.delay = v), set()), ' ms'),
        ...(c.device === COMPUTER ? [] : [check('Hear it in my headphones', c.listen, (v) => ((c.listen = v), set()))]),
        row(button('Rename', () => (close(), void this.rename(c, 'channel'))), ...(c.mic ? [button('Remove', () => (r.removeChannel(c), close()))] : [])),
      )
    })
  }
  private control() {
    const { r } = this, d = this.docks.control, s = r.setup.settings
    this.title(d, 'Recording')
    const go = button('', () => void this.toggle(), true)
    go.classList.add('rec-go')
    const line = el('div', '', 'rec-buttons')
    line.append(go, button('Pause', () => r.pause()), button('Marker', () => r.mark()))
    d.append(line)
    if (this.can.stream || r.air) d.append(button(r.air ? 'End the broadcast' : 'Go live…', () => (r.air ? this.try(r.offAir()) : void this.live())))
    if (s.replay) d.append(button(`Save the last ${s.replay} s`, () => this.try(r.saveReplay())))
    d.append(
      select('Change of scene', s.transition, TRANSITIONS, (v) => ((s.transition = v), r.sync(false))),
      slide('Time', s.transitionMs, 0, 2000, 50, (v) => ((s.transitionMs = v), r.sync(false)), ' ms'),
      check('Studio mode: prepare a scene first', s.studio, (v) => {
        s.studio = v
        r.next = r.setup.scenes.find((x) => x !== r.scene)?.id ?? r.setup.scene
        r.sync()
      }),
    )
    if (s.studio) d.append(button('Bring on air', () => this.onAir(), true))
  }
  /** Asks where to and starts. The private key is only kept when the person wants that. */
  private live() {
    const { r } = this, STORE = 'monocut-recorder-live'
    const at: [string, string, string][] = [['twitch', 'Twitch', 'rtmp://live.twitch.tv/app/'], ['youtube', 'YouTube', 'rtmps://a.rtmps.youtube.com:443/live2/'], ['facebook', 'Facebook', 'rtmps://live-api-s.facebook.com:443/rtmp/'], ['own', 'Another service or server', '']]
    let s = { to: 'youtube', address: '', mbps: 6, key: '', keep: false }
    try {
      s = { ...s, ...JSON.parse(localStorage.getItem(STORE) ?? '{}') }
    } catch {
      // Nothing was kept.
    }
    return sheet('Go live', (body, close) => {
      const text = (label: string, value: string, set: (v: string) => void, secret = false) => {
        const i = el('input')
        i.type = secret ? 'password' : 'text'
        i.autocomplete = 'off'
        i.value = value
        i.oninput = () => set(i.value.trim())
        return field(label, i)
      }
      const fill = () =>
        body.replaceChildren(
          select('Service', s.to, at.map(([k, n]): [string, string] => [k, n]), (v) => ((s.to = v), fill())),
          ...(s.to === 'own' ? [text('Server address (rtmp, rtmps or srt)', s.address, (v) => (s.address = v))] : []),
          text('Stream key', s.key, (v) => (s.key = v), true),
          check('Keep the key in this browser', s.keep, (v) => (s.keep = v)),
          num('Mbit/s', s.mbps, 0.5, 50, (v) => (s.mbps = v), 0.5),
          el('small', `${r.setup.settings.width} × ${r.setup.settings.height} with ${r.setup.settings.fps} fps. 6 Mbit/s suit Full HD with 60 fps, 4 suit 720p. Your key is on the page of the service where you set up a broadcast. Whoever has it can broadcast on your channel. Everything in the scene is public once you are live.`),
          row(button('Go live', () => {
            const base = s.to === 'own' ? s.address : at.find(([k]) => k === s.to)![2]
            if (!base || (!s.key && s.to !== 'own')) return this.say('The stream key is missing.')
            localStorage.setItem(STORE, JSON.stringify({ ...s, key: s.keep ? s.key : '' }))
            close()
            this.try(r.goLive(s.key ? base.replace(/\/?$/, '/') + s.key : base, s.mbps).then(() => this.say('You are live.')))
          }, true)),
        )
      fill()
    })
  }
  private onAir() {
    const { r } = this, s = r.setup.settings
    if (!s.studio || r.next === r.setup.scene) return
    // Two scenes change places, so the last one is ready to come back.
    const to = r.next
    s.studio = false
    r.go(to)
    s.studio = true
    r.sync()
  }
  private state() {
    const { r } = this, live = r.state === 'recording' || r.state === 'paused'
    this.root.dataset.state = r.state
    const go = this.docks.control.querySelector<HTMLButtonElement>('.rec-go'), [, pause, mark] = [...this.docks.control.querySelectorAll<HTMLButtonElement>('.rec-buttons button')]
    if (go) {
      go.textContent = live ? 'Stop' : r.state === 'saving' ? 'Saving…' : r.state === 'countdown' ? 'Cancel' : 'Record'
      go.disabled = r.state === 'saving'
    }
    if (pause) ((pause.disabled = !live), (pause.textContent = r.state === 'paused' ? 'Go on' : 'Pause'))
    if (mark) mark.disabled = r.state !== 'recording'
    this.floatState()
  }
  private lastInfo = 0
  private level() {
    const { r } = this
    for (const [idOf, bar] of this.meters) {
      const db = r.desk ? r.desk.peak(idOf) : -90, old = Number(bar.dataset.db ?? -90), v = Math.max(db, old - 1.2)
      bar.dataset.db = String(v)
      const part = Math.max(0, Math.min(1, (v + 60) / 60))
      ;(bar.firstElementChild as HTMLElement).style.clipPath = `inset(0 ${(100 - part * 100).toFixed(1)}% 0 0)`
      bar.classList.toggle('hot', v > -1)
    }
    this.root.classList.toggle('air', !!r.air)
    const now = performance.now()
    if (now - this.lastInfo < 200) return
    this.lastInfo = now
    this.timer.textContent = clock(r.ms)
    const s = r.stats
    this.info.textContent = r.state === 'recording' || r.state === 'paused' || r.air ? [...(r.air ? ['LIVE ' + clock(r.air.reel.ms), MB(r.air.feed.size) + (r.air.feed.behind > 3e6 ? ', ' + MB(r.air.feed.behind) + ' behind' : '')] : []), `${Math.round(s.fps)} fps`, MB(r.bytes), ...(s.lost ? [`${s.lost} skipped`] : []), s.hardware ? 'graphics card' : 'processor'].join(' · ') : `${r.setup.settings.width} × ${r.setup.settings.height}, ${r.setup.settings.fps} fps`
    this.info.classList.toggle('bad', s.lost > 30 && r.busy || (r.air?.feed.behind ?? 0) > 3e6)
    this.floatState()
  }

  // Stage
  private canvas() {
    return this.r.setup.settings.studio ? this.preview : this.program
  }
  private fit = () => {
    const { width, height } = this.r.setup.settings
    this.root.style.setProperty('--shape', String(width / height))
    this.canvas().parentElement!.append(this.lines, this.frame)
    this.outline()
  }
  /** The visible place of an item in parts of the picture. */
  private boxOf(i: Item) {
    const { width: W, height: H } = this.r.setup.settings, kind = this.r.source(i.source)?.kind, { box } = place(i, kind === 'color' || kind === 'hide' ? undefined : this.r.sizes.get(i.source), W, H)
    return { x: box.x / W, y: box.y / H, w: box.w / W, h: box.h / H }
  }
  private outline() {
    const i = this.item, f = this.frame
    f.hidden = !i || !i.shown || !!this.pen
    if (!i || f.hidden) return
    const b = this.boxOf(i)
    Object.assign(f.style, { left: b.x * 100 + '%', top: b.y * 100 + '%', width: b.w * 100 + '%', height: b.h * 100 + '%', transform: `rotate(${i.turn}deg)` })
    f.classList.toggle('locked', i.locked)
    if (!f.childElementCount) for (const h of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w', 'turn']) ((f.appendChild(el('i')).dataset.h = h))
  }
  private hands() {
    const spot = (e: PointerEvent) => {
      const b = this.canvas().getBoundingClientRect()
      return { x: (e.clientX - b.left) / b.width, y: (e.clientY - b.top) / b.height, near: 8 / b.width }
    }
    let drag: { i: Item; at: { x: number; y: number }; box: { x: number; y: number; w: number; h: number }; h: string; crop: Item['crop']; turn: number } | undefined, stroke: { points: [number, number][] } | undefined
    this.stage.addEventListener('pointermove', (e) => {
      const p = spot(e)
      this.mouse = { x: Math.max(0, Math.min(1, p.x)), y: Math.max(0, Math.min(1, p.y)) }
      if (stroke) {
        const [last] = stroke.points.slice(-1)
        if (Math.hypot(p.x - last[0], p.y - last[1]) < 0.002) return
        if (this.pen!.shape === 'pen') stroke.points.push([p.x, p.y])
        else stroke.points[1] = [p.x, p.y]
        this.r.paintPen(this.penSource()!)
        return
      }
      if (!drag) return
      const { i, box, h } = drag, { width: W, height: H } = this.r.setup.settings, dx = p.x - drag.at.x, dy = p.y - drag.at.y
      let { x, y, w, h: high } = box
      const guides: string[] = [], xs = [0, 0.5, 1], ys = [0, 0.5, 1]
      for (const o of this.r.editing.items) if (o !== i && o.shown) { const b = this.boxOf(o); xs.push(b.x, b.x + b.w); ys.push(b.y, b.y + b.h) }
      const nearY = (p.near * W) / H, free = e.ctrlKey || e.metaKey
      if (h === 'move') {
        x += dx
        y += dy
        if (!free) {
          for (const part of [0, 0.5, 1]) { const to = snap(x + w * part, xs, p.near); if (to !== x + w * part) { x = to - w * part; guides.push(`left:${to * 100}%;top:0;bottom:0`); break } }
          for (const part of [0, 0.5, 1]) { const to = snap(y + high * part, ys, nearY); if (to !== y + high * part) { y = to - high * part; guides.push(`top:${to * 100}%;left:0;right:0`); break } }
        }
      } else if (h === 'turn') {
        const cx = (box.x + box.w / 2) * W, cy = (box.y + box.h / 2) * H, a = (Math.atan2(p.y * H - cy, p.x * W - cx) * 180) / Math.PI + 90
        i.turn = Math.round(free ? a : snap(a, [-90, 0, 90, 180, 270], 4))
      } else {
        const left = h.includes('w'), right = h.includes('e'), top = h.includes('n'), low = h.includes('s'), corner_ = h.length === 2, kind = this.r.source(i.source)?.kind
        let x2 = x + w, y2 = y + high
        if (left) x = Math.min(x2 - 0.01, free ? x + dx : snap(x + dx, xs, p.near))
        if (right) x2 = Math.max(x + 0.01, free ? x2 + dx : snap(x2 + dx, xs, p.near))
        if (top) y = Math.min(y2 - 0.01, free ? y + dy : snap(y + dy, ys, nearY))
        if (low) y2 = Math.max(y + 0.01, free ? y2 + dy : snap(y2 + dy, ys, nearY))
        if (corner_ && !e.shiftKey && kind !== 'hide' && kind !== 'color') {
          const k = Math.max((x2 - x) / box.w, (y2 - y) / box.h)
          if (left) x = x2 - box.w * k
          else x2 = x + box.w * k
          if (top) y = y2 - box.h * k
          else y2 = y + box.h * k
        } else if (!corner_ && !['hide', 'color', 'pen'].includes(kind ?? '') && i.fit !== 'stretch') {
          // The middle of an edge cuts the picture off instead of squeezing it.
          const [a, b, c, d] = drag.crop, wide = (1 - a - c) / box.w, tall = (1 - b - d) / box.h, cut = (v: number, other: number) => Math.max(0, Math.min(0.95 - other, v))
          i.crop = [left ? cut(a + (x - box.x) * wide, c) : a, top ? cut(b + (y - box.y) * tall, d) : b, right ? cut(c - (x2 - box.x - box.w) * wide, a) : c, low ? cut(d - (y2 - box.y - box.h) * tall, b) : d]
          if (left) x = box.x + (i.crop[0] - a) / wide
          if (right) x2 = box.x + box.w - (i.crop[2] - c) / wide
          if (top) y = box.y + (i.crop[1] - b) / tall
          if (low) y2 = box.y + box.h - (i.crop[3] - d) / tall
        }
        w = x2 - x
        high = y2 - y
      }
      if (h !== 'turn') Object.assign(i, { x, y, w, h: high })
      this.lines.replaceChildren(...guides.map((g) => Object.assign(el('i'), { style: g })))
      this.r.sync(false)
      this.outline()
    })
    this.stage.addEventListener('pointerdown', (e) => {
      if (e.button) return
      const p = spot(e), handle = (e.target as HTMLElement).dataset.h
      if (!this.canvas().parentElement!.contains(e.target as Node)) return
      if (this.pen) {
        const s = this.penSource()
        if (!s) return
        stroke = { points: [[p.x, p.y]] }
        const all = this.r.strokes.get(s.id) ?? []
        this.r.strokes.set(s.id, [...all, { ...this.pen, points: stroke.points }])
        this.stage.setPointerCapture(e.pointerId)
        return
      }
      const over = handle ? this.item : [...this.r.editing.items].reverse().find((i) => {
        if (!i.shown || i.locked) return false
        const b = this.boxOf(i), { width: W, height: H } = this.r.setup.settings, a = (-i.turn * Math.PI) / 180, x = (p.x - b.x - b.w / 2) * W, y = (p.y - b.y - b.h / 2) * H
        return Math.abs(x * Math.cos(a) - y * Math.sin(a)) <= (b.w * W) / 2 && Math.abs(x * Math.sin(a) + y * Math.cos(a)) <= (b.h * H) / 2
      })
      if (this.picked !== (over?.id ?? '')) ((this.picked = over?.id ?? ''), this.draw())
      if (!over || over.locked) return
      drag = { i: over, at: p, box: this.boxOf(over), h: handle ?? 'move', crop: [...over.crop], turn: over.turn }
      this.stage.setPointerCapture(e.pointerId)
      e.preventDefault()
    })
    const end = () => {
      if (drag) this.adjust()
      drag = stroke = undefined
      this.lines.replaceChildren()
    }
    this.stage.addEventListener('pointerup', end)
    this.stage.addEventListener('pointercancel', end)
    this.stage.addEventListener('dblclick', () => {
      const i = this.item
      if (i && !i.locked && !this.pen) (Object.assign(i, { x: 0, y: 0, w: 1, h: 1, turn: 0 }), this.r.sync())
    })
  }
  private penSource() {
    return this.r.editing.items.map((i) => this.r.source(i.source)).find((s) => s?.kind === 'pen')
  }
  private async draws() {
    if (this.pen) this.pen = undefined
    else {
      if (!this.penSource()) await this.r.add('pen')
      this.pen = { shape: 'pen', color: '#ff3b30', width: 8 }
    }
    this.draw()
  }

  // The settings of one item
  private adjust() {
    const { r } = this, i = this.item, out: HTMLElement[] = [], part = (name: string, open: boolean, ...fields: HTMLElement[]) => {
      const d = el('details')
      d.open = this.folded.get(name) ?? open
      d.ontoggle = () => this.folded.set(name, d.open)
      d.append(el('summary', name), ...fields)
      out.push(d)
    }
    this.stage.classList.toggle('drawing', !!this.pen)
    const pens = this.penSource()
    if (this.pen && pens) {
      const p = this.pen, color = this.colorOf('Color', p.color, (v) => (p.color = v))
      part('Drawing', true, select('Tool', p.shape, [['pen', 'Pen'], ['arrow', 'Arrow'], ['box', 'Box']], (v) => (p.shape = v as 'pen')), color, slide('Thickness', p.width, 2, 60, 1, (v) => (p.width = v)), row(button('Undo', () => (r.strokes.get(pens.id)?.pop(), r.paintPen(pens))), button('Clear', () => (r.strokes.set(pens.id, []), r.paintPen(pens))), button('Done', () => void this.draws(), true)))
    }
    const s = i && r.source(i.source)
    if (!i || !s) {
      const z = r.setup.settings
      part('This scene', true, this.colorOf('Background', r.editing.color, (v) => ((r.editing.color = v), r.sync(false))))
      part('While recording', true, button(this.pen ? 'Stop drawing' : 'Draw on the picture', () => void this.draws()), button(r.zoomed ? 'Zoom out' : 'Zoom in', () => (r.zoom(this.mouse.x, this.mouse.y), this.adjust())), slide('Zoom', z.zoom, 1.2, 5, 0.1, (v) => ((z.zoom = v), r.sync(false)), '×'), el('small', `Point at the picture and press ${r.setup.keys.zoom} to zoom in there.`))
      this.side.replaceChildren(...out)
      return
    }
    const live = () => (r.sync(false), this.outline()), look = (name: string, label: string, lo: number, hi: number, step: number, unit = '') => slide(label, lookOf<number>(i, name), lo, hi, step, (v) => ((i.look[name] = v), live()), unit)
    this.kindFields(s, part)
    const { width: W, height: H } = r.setup.settings, size = r.sizes.get(s.id), put = (box: Partial<Item>) => (Object.assign(i, box), r.sync())
    const full = select('Fits its frame', i.fit, [['fit', 'All of it is seen'], ['fill', 'Fills the frame'], ['stretch', 'Stretched']], (v) => put({ fit: v as Item['fit'] })), spots = el('div', '', 'rec-spots')
    for (const [n, name] of ['top left', 'top', 'top right', 'left', 'middle', 'right', 'bottom left', 'bottom', 'bottom right'].entries()) {
      const b = el('button')
      b.title = b.ariaLabel = 'Put it: ' + name
      b.onclick = () => {
        const box = this.boxOf(i), c = corner(name, box.w, (box.w * W) / (box.h * H), W, H)
        put({ ...c, w: box.w, h: box.h })
      }
      b.dataset.n = String(n)
      spots.append(b)
    }
    part('Place', true, row(button('Whole picture', () => put({ x: 0, y: 0, w: 1, h: 1, turn: 0 })), button('Fill', () => put({ x: 0, y: 0, w: 1, h: 1, turn: 0, fit: 'fill' }))), spots, full,
      num('Left', Math.round(i.x * W), -W * 4, W * 4, (v) => put({ x: v / W })), num('Top', Math.round(i.y * H), -H * 4, H * 4, (v) => put({ y: v / H })), num('Width', Math.round(i.w * W), 8, W * 8, (v) => put({ w: v / W })), num('Height', Math.round(i.h * H), 8, H * 8, (v) => put({ h: v / H })),
      slide('Turn', i.turn, -180, 180, 1, (v) => ((i.turn = v), live()), '°'))
    if (s.kind === 'hide') part('Hiding', true, look('strength', 'Strength', 10, 100, 1, ' %'), check('Blocks instead of blur', lookOf<boolean>(i, 'pixels'), (v) => ((i.look.pixels = v), live())))
    part('Shape', s.kind === 'camera', look('round', 'Round corners', 0, 100, 1, ' %'), ...(s.kind === 'camera' ? [button('Round picture', () => put({ fit: 'fill', h: (i.w * W) / H, look: { ...i.look, round: 100 } }))] : []), look('border', 'Border', 0, 40, 1), this.colorOf('Border color', lookOf<string>(i, 'borderColor'), (v) => ((i.look.borderColor = v), live())), look('shadow', 'Shadow', 0, 100, 1), look('opacity', 'Opacity', 0, 100, 1, ' %'))
    if (!['hide', 'color'].includes(s.kind)) {
      part('Crop', false, ...['Left', 'Top', 'Right', 'Bottom'].map((n, k) => slide('Crop: ' + n.toLowerCase(), Math.round(i.crop[k] * 100), 0, 95, 1, (v) => ((i.crop[k] = Math.min(v / 100, 0.97 - i.crop[(k + 2) % 4])), live()), ' %')), check('Mirror', lookOf<boolean>(i, 'flipX'), (v) => ((i.look.flipX = v), live())), check('Upside down', lookOf<boolean>(i, 'flipY'), (v) => ((i.look.flipY = v), live())))
      part('Color', false, look('bright', 'Brightness', -100, 100, 1), look('contrast', 'Contrast', -100, 100, 1), look('color', 'Saturation', 0, 200, 1, ' %'), look('gamma', 'Gamma', 0.4, 2.5, 0.05), look('warm', 'Warmth', -100, 100, 1))
      if (s.kind !== 'text' && s.kind !== 'pen') part('Green screen', false, check('Remove one color', lookOf<boolean>(i, 'key'), (v) => ((i.look.key = v), live())), this.colorOf('Color to remove', lookOf<string>(i, 'keyColor'), (v) => ((i.look.keyColor = v), live())), look('keyNear', 'How similar', 1, 100, 1), look('keySoft', 'Soft edge', 0, 100, 1), look('keySpill', 'Less color on hair and edges', 0, 100, 1))
    }
    out.push(button('Reset the look', () => put({ look: {}, crop: [0, 0, 0, 0] })))
    const name = el('h2', s.name)
    this.side.replaceChildren(name, ...out)
  }
  private folded = new Map<string, boolean>()
  private colorOf(label: string, value: string, set: (v: string) => void) {
    const c = el('input')
    c.type = 'color'
    c.value = value
    c.oninput = () => set(c.value)
    return field(label, c)
  }
  private kindFields(s: Source, part: (name: string, open: boolean, ...f: HTMLElement[]) => void) {
    const { r } = this, o = s.opts, live = r.live.get(s.id), style = () => (r.restyle(s), this.outline()), words = (key: string, label: string, lo: number, hi: number, or: number) => slide(label, Number(o[key] ?? or), lo, hi, 1, (v) => ((o[key] = v), style()))
    if (s.kind === 'text') {
      const area = el('textarea')
      area.rows = 3
      area.value = String(o.text ?? '')
      area.setAttribute('aria-label', 'Text')
      area.oninput = () => ((o.text = area.value), style())
      part('Text', true, area, el('small', KINDS.text.about + '.'), words('size', 'Size', 16, 300, 64), this.colorOf('Text color', String(o.color ?? '#ffffff'), (v) => ((o.color = v), style())), select('Weight', String(o.weight ?? 700), [['400', 'Normal'], ['700', 'Bold'], ['900', 'Heavy']], (v) => ((o.weight = Number(v)), style())),
        select('Letters', String(o.font ?? ''), [['', 'monoCut'], ['system-ui', 'System'], ['Georgia, serif', 'With serifs'], ['ui-monospace, monospace', 'Typewriter']], (v) => ((o.font = v), style())), select('Lines', String(o.align ?? 'left'), [['left', 'Left'], ['center', 'Middle'], ['right', 'Right']], (v) => ((o.align = v), style())),
        check('Box behind it', !!o.backOn, (v) => ((o.backOn = v), style())), this.colorOf('Box color', String(o.back ?? '#000000'), (v) => ((o.back = v), style())), words('backAlpha', 'Box opacity', 0, 100, 70), words('outline', 'Outline', 0, 20, 0))
    } else if (s.kind === 'color') {
      part('Color', true, this.colorOf('From', String(o.a ?? '#1d2b53'), (v) => ((o.a = v), r.sync(false))), this.colorOf('To', String(o.b ?? o.a ?? '#1d2b53'), (v) => ((o.b = v), r.sync(false))), slide('Direction', Number(o.turn ?? 180), 0, 360, 5, (v) => ((o.turn = v), r.sync(false)), '°'))
    } else if (s.kind === 'camera') {
      const list = el('div')
      part('Camera', true, list)
      void navigator.mediaDevices?.enumerateDevices().then((all) => {
        const cams = all.filter((d) => d.kind === 'videoinput'), anew = () => this.try(r.open(s))
        list.append(select('Camera', String(o.device ?? ''), cams.map((d, i): [string, string] => [d.deviceId, d.label || 'Camera ' + (i + 1)]), (v) => ((o.device = v), anew())), select('Detail', String(o.size ?? 1080), [['480', '480p'], ['720', '720p'], ['1080', '1080p'], ['1440', '1440p'], ['2160', '4K']], (v) => ((o.size = Number(v)), anew())))
      })
    } else if (s.kind === 'screen') {
      const size = r.sizes.get(s.id)
      part('Screen', true, el('p', live?.state === 'on' ? `${size ? `${size.w} × ${size.h}` : ''} ${live.stream?.getAudioTracks().length ? 'with sound' : 'without sound'}` : (live?.why ?? 'Not open'), 'rec-empty'), button('Choose another screen or window', () => this.try(r.open(s))), select('Mouse pointer', String(o.cursor ?? r.setup.settings.cursor), [['always', 'Always'], ['motion', 'While it moves'], ['never', 'Never']], (v) => ((o.cursor = v), this.say('Choose the screen again to use this.'), r.sync(false))),
        ...(size && (size.w !== r.setup.settings.width || size.h !== r.setup.settings.height) && !r.busy ? [button(`Record in its own size (${size.w} × ${size.h})`, () => (Object.assign(r.setup.settings, { width: Math.floor(size.w / 2) * 2, height: Math.floor(size.h / 2) * 2 }), r.size(), r.sync()))] : []))
    } else if (s.kind === 'video' && live?.video) {
      const v = live.video
      part('File', true, row(button(v.paused ? 'Play' : 'Pause', () => (v.paused ? void v.play() : v.pause(), setTimeout(() => this.adjust(), 60))), button('From the start', () => ((v.currentTime = 0), void v.play()))), check('Again and again', o.once !== true, (x) => ((o.once = !x), (v.loop = x), r.sync(false))))
    }
  }

  // Recording
  private async toggle() {
    const { r } = this, s = r.setup.settings
    if (this.cancelCount) return this.cancelCount()
    if (r.state === 'recording' || r.state === 'paused') return this.stop()
    if (r.state !== 'idle') return
    await r.tuned
    if (r.state !== 'idle') return
    if (!r.setup.scenes.some((x) => x.items.length)) return void this.first()
    const off = r.scene.items.find((i) => i.shown && r.live.get(i.source)?.state !== 'on'), src = off && r.source(off.source)
    if (src) {
      try {
        await r.open(src)
      } catch (e) {
        return this.say((e as Error).message)
      }
    }
    for (const c of r.setup.channels) if (c.mic && !r.micOn(c)) await r.openMic(c).catch((e) => this.say(e.message))
    const folder = (await shelf.folder()) as (FileSystemDirectoryHandle & { requestPermission?(o: object): Promise<string> }) | undefined
    await folder?.requestPermission?.({ mode: 'readwrite' }).catch(() => '')
    if (s.countdown && !(await this.wait(s.countdown))) return
    this.try(r.record())
  }
  private wait(seconds: number) {
    return new Promise<boolean>((done) => {
      let left = Math.ceil(seconds), out = 0
      const end = (ok: boolean) => {
        clearTimeout(out)
        this.count.hidden = true
        this.cancelCount = undefined
        if (!ok) this.r.state = 'idle'
        this.state()
        done(ok)
      }, step = () => {
        if (!left) return end(true)
        this.count.textContent = String(left--)
        out = window.setTimeout(step, 1000)
      }
      this.r.state = 'countdown'
      this.count.hidden = false
      this.cancelCount = () => end(false)
      this.state()
      step()
    })
  }
  private async stop() {
    const take = await this.r.stop().catch((e) => void this.say((e as Error).message))
    this.draw()
    if (take) await this.takes(take.id)
  }
  private takes(fresh?: string) {
    return sheet(fresh ? 'Your recording is ready' : 'Recordings', (body, close) => {
      body.classList.add('rec-takes')
      const fill = async () => {
        const all = (await shelf.takes()).filter((t) => t.done), left = await navigator.storage?.estimate?.().catch(() => undefined)
        body.replaceChildren(...all.map((t) => this.takeCard(t, t.id === fresh, () => void fill(), close)))
        if (!all.length) body.append(el('p', 'Nothing recorded yet.'))
        else body.append(el('small', `Kept in this browser until you delete them.${left?.quota ? ` Room for about ${MB(left.quota - (left.usage ?? 0))} more.` : ''} Save the ones you need as files.`))
      }
      void fill().catch((e) => body.append(el('p', String(e?.message ?? e))))
    }, true)
  }
  private takeCard(t: Take, open: boolean, changed: () => void, close: () => void) {
    const card = el('article', '', 'rec-take'), pic = el('div', '', 'rec-thumb'), text = el('div', '', 'rec-about'), tools = el('div', '', 'studio-row')
    const file = async () => {
      const blob = await shelf.file(t.id)
      if (!blob) throw Error('This recording is not here any more.')
      return new File([blob], `${t.name}.${t.ext}`, { type: t.mime })
    }
    const play = async () => {
      const v = el('video')
      v.controls = true
      v.playsInline = true
      v.src = URL.createObjectURL(await file())
      pic.replaceChildren(v)
      if (!open) void v.play()
    }
    if (t.thumb) pic.append(Object.assign(el('img'), { src: t.thumb, alt: '' }))
    pic.onclick = () => pic.querySelector('video') || this.try(play())
    if (open) ((card.className += ' fresh'), this.try(play()))
    text.append(el('b', t.name), el('small', [clock(t.ms), `${t.width} × ${t.height}`, MB(t.size), t.ext.toUpperCase(), ...(t.sounds.length > 1 ? [`${t.sounds.length} sound tracks`] : []), ...(t.marks.length ? [t.marks.length === 1 ? '1 marker' : `${t.marks.length} markers`] : [])].join(' · ')))
    const gone = button('Delete', () => {
      if (gone.dataset.sure) return void shelf.remove(t.id).then(changed)
      gone.dataset.sure = '1'
      gone.textContent = 'Really delete?'
      setTimeout(() => ((gone.textContent = 'Delete'), delete gone.dataset.sure), 3000)
    })
    tools.append(button('Edit in monoCut', () => this.try(file().then((f) => (close(), this.edit(t, f)))), true), button('Save file', () => this.try(file().then((f) => save(f, f.name)))), button('Rename', () => void this.rename(t, 'recording').then(() => shelf.put(t)).then(changed)), gone)
    card.append(pic, text, tools)
    return card
  }
  /** Brings a recording into the timeline: the picture as a clip, single sound tracks below it. */
  private async edit(t: Take, file: File) {
    this.close()
    const home = document.querySelector('.project-home')
    if (home) {
      home.querySelector<HTMLButtonElement>('.home-new .home-button')?.click()
      for (let n = 0; n < 100 && !document.querySelector('.scrub'); n++) await new Promise((r) => setTimeout(r, 50))
    }
    // An empty timeline shows five seconds, but the recording begins at its start.
    const start = document.querySelector('.clip') ? Number(document.querySelector<HTMLInputElement>('.scrub')?.max ?? 0) : 0
    await addSource(file, { append: true })
    if (t.sounds.length > 1) {
      for (const [n, name] of t.sounds.entries()) {
        if (!n) continue
        const sound = await soundOf(file, n, name)
        const l = sound && (await addFile(layers, sound, 'audio', Math.max(0, start)))
        if (l) ((l.muted = true), (l as { name?: string }).name = name)
      }
      emit('edit')
      toast('Every sound track is below the clip, muted. Mute the clip and unmute them to mix them anew.')
    }
    if (t.marks.length) emit('markers', { markers: t.marks.map((m, i) => ({ id: 'marker-' + crypto.randomUUID(), atMs: Math.round(start + m), label: 'Mark ' + (i + 1) })), prefix: '' })
  }

  // Settings
  private settings() {
    const { r } = this, s = r.setup.settings
    if (r.busy) return this.say('Stop the recording to change settings.')
    return sheet('Settings of the recorder', (body, close) => {
      const fill = () => {
        const size = SIZES.find(([, , w, h]) => w === s.width && h === s.height)?.[0] ?? 'own', put = (o: Partial<typeof s>, how: 'size' | 'restart' | '' = '') => {
          Object.assign(s, o)
          if (how === 'size') r.size()
          if (how === 'restart') void r.restart()
          r.sync()
          fill()
        }
        const part = (name: string, ...f: HTMLElement[]) => {
          const d = el('section')
          d.append(el('h3', name), ...f)
          return d
        }
        const codecs = select('Format', s.codec, holds(s.container).map((c): [string, string] => [c, CODECS[c]]), (v) => put({ codec: v as Codec }, 'restart')), note = el('small', '')
        // Only what this device can really do stays in the list.
        void Promise.all(holds(s.container).map(async (c) => {
          const can = await VideoEncoder.isConfigSupported({ codec: codecString(c, s.width, s.height, s.fps, bitrate({ ...s, codec: c })), width: s.width, height: s.height, framerate: s.fps, bitrate: bitrate({ ...s, codec: c }) }).then((x) => !!x.supported, () => false)
          const o = codecs.querySelector<HTMLOptionElement>(`option[value=${c}]`)
          if (o && !can) ((o.disabled = true), (o.textContent += ' (not on this device)'))
          if (!can && c === s.codec) note.textContent = 'This device cannot encode this format at this size. Choose another one.'
        }))
        const bits = bitrate(s), folder = el('p', '', 'rec-empty'), dir = (window as { showDirectoryPicker?: (o: object) => Promise<FileSystemDirectoryHandle> }).showDirectoryPicker
        void shelf.folder().then((h) => (folder.textContent = h ? `Every recording is also saved in “${h.name}”.` : 'Recordings stay in the browser until you save them.'))
        const name = el('input')
        name.value = s.name
        name.onchange = () => put({ name: name.value.trim() || 'Recording {date} {time}' })
        body.replaceChildren(
          part('Picture', select('Size', size, [...SIZES.map(([k, n]): [string, string] => [k, n]), ['own', 'Own size']], (v) => { const o = SIZES.find(([k]) => k === v); if (o) put({ width: o[2], height: o[3] }, 'size') }), num('Width', s.width, 128, 7680, (v) => put({ width: Math.round(v / 2) * 2 }, 'size'), 2), num('Height', s.height, 128, 7680, (v) => put({ height: Math.round(v / 2) * 2 }, 'size'), 2), select('Pictures a second', String(s.fps), [...new Set([24, 25, 30, 48, 50, 60, 90, 120, 144, s.fps])].sort((a, b) => a - b).map((n): [string, string] => [String(n), n + ' fps']), (v) => put({ fps: Number(v) }, 'size'))),
          part('File', select('File type', s.container, [['mp4', 'MP4, plays everywhere'], ['mkv', 'MKV'], ['webm', 'WebM']], (v) => put({ container: v as 'mp4', codec: holds(v as 'mp4').includes(s.codec) ? s.codec : holds(v as 'mp4')[0] }, 'restart')), codecs, note, select('Quality', s.quality, [...Object.entries(QUALITY).map(([k, [n]]): [string, string] => [k, n]), ['own', 'Own bitrate']], (v) => put({ quality: v, mbps: v === 'own' ? Math.round(bits / 1e5) / 10 : s.mbps }, 'restart')), ...(s.quality === 'own' ? [num('Bitrate in Mbit/s', s.mbps, 0.3, 300, (v) => put({ mbps: v }, 'restart'), 0.1)] : []), el('small', `Up to ${(bits / 1e6).toFixed(1)} Mbit/s, about ${MB((bits / 8) * 3600)} an hour. A still screen needs much less.`), select('Encode with', s.hardware, [['auto', 'Graphics card when possible'], ['on', 'Only the graphics card'], ['off', 'Processor']], (v) => put({ hardware: v as 'auto' }, 'restart')), num('Full picture every (seconds)', s.keys, 0.25, 20, (v) => put({ keys: v }, 'restart'), 0.25)),
          part('Sound', select('Quality', String(s.audioKbps), [96, 128, 160, 192, 256, 320].map((n): [string, string] => [String(n), n + ' kbit/s']), (v) => put({ audioKbps: Number(v) })), check('Every channel also gets its own track, to mix it later', s.tracks, (v) => put({ tracks: v }))),
          part('Recording', field('Name of the file', name), select('Countdown', String(s.countdown), [0, 3, 5, 10].map((n): [string, string] => [String(n), n ? n + ' seconds' : 'Off']), (v) => put({ countdown: Number(v) })), select('Instant replay: always keep the last', String(s.replay), [0, 15, 30, 60, 120, 300].map((n): [string, string] => [String(n), n ? (n < 60 ? n + ' seconds' : n / 60 + ' min') : 'Off']), (v) => { Object.assign(s, { replay: Number(v) }); void r.restart(); put({}) }), num('New file every (minutes, 0 is never)', s.split, 0, 600, (v) => put({ split: v })), num('Stop by itself after (minutes, 0 is never)', s.stopAfter, 0, 1440, (v) => put({ stopAfter: v })), folder, ...(dir ? [row(button('Choose a folder', async () => { const h = await dir({ mode: 'readwrite', id: 'recordings' }).catch(() => undefined); if (h) (await shelf.setFolder(h), fill()) }), button('No folder', () => void shelf.setFolder().then(fill)))] : [])),
          part('Shortcuts', ...Object.entries(KEYS).map(([k, [label]]) => {
            const b = button(r.setup.keys[k] || 'None', () => {
              b.textContent = 'Press keys…'
              const take = (e: KeyboardEvent) => {
                e.preventDefault()
                e.stopImmediatePropagation()
                if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return
                removeEventListener('keydown', take, true)
                r.setup.keys[k] = e.key === 'Escape' ? '' : nameOf(e)
                put({})
              }
              addEventListener('keydown', take, true)
            })
            return field(label, b)
          }), el('small', 'Digits change the scene. Shortcuts work while the recorder or its small controls are in front.')),
          part('This setup', row(button('Save as a file', () => save(new Blob([JSON.stringify(r.setup, null, 1)], { type: 'application/json' }), 'monoCut recorder.json')), button('Load', async () => {
            const [f] = await browse('.json,application/json')
            if (!f) return
            try {
              const made = readSetup(JSON.parse(await f.text()))
              localStorage.setItem('monocut-recorder', JSON.stringify(made))
              close()
              this.close()
              void open()
            } catch {
              this.say('This is not a setup of the recorder.')
            }
          }), button('Start over', () => (localStorage.removeItem('monocut-recorder'), close(), this.close(), open())))),
        )
      }
      body.classList.add('rec-settings')
      fill()
    }, true)
  }

  // Small controls that stay in front of other windows
  private async float() {
    if (this.floats) return this.floats.close()
    const win = await (window as unknown as { documentPictureInPicture: PiP }).documentPictureInPicture.requestWindow({ width: 380, height: 128 }).catch(() => undefined)
    if (!win) return this.say('The small window could not open.')
    this.floats = win
    for (const s of document.querySelectorAll('style')) win.document.head.append(s.cloneNode(true))
    win.document.title = 'monoCut'
    win.document.body.className = 'rec-float'
    win.addEventListener('keydown', this.key, true)
    win.addEventListener('pagehide', () => (this.floats = undefined))
    this.floatDraw()
  }
  private floatDraw() {
    const body = this.floats?.document.body, { r } = this
    if (!body) return
    const top = el('div', '', 'rec-buttons'), scenes = el('div', '', 'rec-buttons scenes'), mic = r.setup.channels.find((c) => c.mic)
    top.append(el('strong', '', 'rec-time'), button('Record', () => void this.toggle(), true), button('Pause', () => r.pause()), button('Marker', () => r.mark()))
    if (mic) top.append(tool(mic.muted ? 'mute' : 'mic', 'Microphone on or off', () => this.does('mute'), !mic.muted))
    for (const s of r.setup.scenes) {
      const b = button(s.name, () => r.go(s.id))
      b.setAttribute('aria-pressed', String(s === r.editing))
      scenes.append(b)
    }
    body.replaceChildren(top, scenes)
    this.floatState()
  }
  private floatState() {
    const body = this.floats?.document.body, { r } = this, live = r.state === 'recording' || r.state === 'paused'
    if (!body) return
    body.dataset.state = r.state
    const time = body.querySelector('.rec-time'), [go, pause] = [...body.querySelectorAll<HTMLButtonElement>('.rec-buttons:first-child > button')]
    if (time) time.textContent = r.state === 'countdown' ? this.count.textContent : clock(r.ms)
    if (go) go.textContent = live ? 'Stop' : r.state === 'countdown' ? 'Cancel' : 'Record'
    if (pause) pause.textContent = r.state === 'paused' ? 'Go on' : 'Pause'
  }

  // Keys
  private does(what: string) {
    const { r } = this
    if (what === 'record') void this.toggle()
    else if (what === 'pause') r.pause()
    else if (what === 'mark') r.mark()
    else if (what === 'replay') this.try(r.saveReplay())
    else if (what === 'zoom') r.zoom(this.mouse.x, this.mouse.y)
    else if (what === 'pen') void this.draws()
    else if (what === 'swap') this.onAir()
    else if (what === 'mute') {
      const mics = r.setup.channels.filter((c) => c.mic), on = mics.some((c) => !c.muted)
      for (const c of mics) ((c.muted = on), r.desk?.set(c))
      r.sync()
      this.say(on ? 'Microphone off' : 'Microphone on')
    }
  }
  private key = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement
    // A question in front keeps its own keys.
    if (document.querySelector('dialog[open]') && !this.floats?.document.contains(t)) return
    e.stopPropagation()
    if (t.matches?.('textarea, select, input:not([type=range]):not([type=checkbox])')) return
    const name = nameOf(e), what = Object.entries(this.r.setup.keys).find(([, k]) => k && k === name)?.[0], i = this.item
    if (name === 'Enter' && t.matches?.('button, summary')) return
    if (what) (e.preventDefault(), e.repeat || this.does(what))
    else if (/^[1-9]$/.test(name) && this.r.setup.scenes[Number(name) - 1]) this.r.go(this.r.setup.scenes[Number(name) - 1].id)
    else if (name === 'Escape' && this.pen) void this.draws()
    else if (i && !i.locked && (name === 'Delete' || name === 'Backspace')) this.r.removeItem(i)
    else if (i && !i.locked && /^(Shift )?Arrow/.test(name) && !t.matches?.('input')) {
      const step = (e.shiftKey ? 10 : 1) / this.r.setup.settings.width, by = (e.shiftKey ? 10 : 1) / this.r.setup.settings.height
      if (e.key === 'ArrowLeft') i.x -= step
      if (e.key === 'ArrowRight') i.x += step
      if (e.key === 'ArrowUp') i.y -= by
      if (e.key === 'ArrowDown') i.y += by
      e.preventDefault()
      this.r.sync(false)
      this.outline()
    }
  }
}
export function nameOf(e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>) {
  const key = e.key.length === 1 ? e.key.toUpperCase() : e.key
  return `${e.ctrlKey || e.metaKey ? 'Ctrl ' : ''}${e.altKey ? 'Alt ' : ''}${e.shiftKey && e.key.length > 1 ? 'Shift ' : ''}${key === ' ' ? 'Space' : key}`
}
async function open() {
  await ready()
  opened ??= new Studio()
}
extra.recorder = () => open()
