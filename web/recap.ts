// Manga recap workspace: pages, panels, script, voice, video, publish.
// Everything is kept in the project's manga data, so it can be closed and reopened at any step.
import { extra, save, type Context } from './actions'
import { eachBlock, HOP, levels } from './analyze'
import { emit, toast } from './bus'
import { pageFiles } from './chapters'
import { button, check as tick, el, field, picker, select } from './controls'
import { Loudness, matchGain, silences } from './dsp'
import { job, sheet, type Job } from './jobs'
import { addFile, layers, type Layer } from './layers'
import { connected, local } from './local'
import { framePanel, SOFT } from './framing'
import type { Look } from './look'
import { pdf, type PdfPage } from './pdf'
import type { TextCue } from './project'
import {
  autofix, captions, check, codeOf, fixRequest, foldMemory, groups, merge, prompt, readingMs, readReply, SKIPS, speakable, splitTakes,
  type Issue, type Memory, type Reply, type Upload,
} from './story'
import { findPanels, pageCuts, readingOrder, type Box, type Gray } from './strip'
import { openThumbnail } from './thumbnail'
import { enlarge, ENLARGERS, enlargers, install, type Enlarger } from './upscale'
import { addVoice, getReader, READS, removeVoice, speak, voices, type Voices } from './voices'

type Point = { x: number; y: number }
interface Panel { id: string; pageId: string; order: number; polygon: Point[]; cropShape: string; state: string; confidence?: number }
interface Page { id: string; assetId: string; chapterId: string; order: number; width: number; height: number }
type Notes = Memory & { skips?: Record<string, string>; upload?: Upload }
interface Chapter { id: string; title: string; readingOrder: string; pageIds: string[]; memory?: Notes | null; [k: string]: unknown }
interface Manga {
  chapters: Chapter[]
  pages: Page[]
  panels: Panel[]
  narration: { id: string; panelIds: string[]; text: string; [k: string]: unknown }[]
  /** Where each chapter begins in the last video of all chapters. */
  times?: string
  [k: string]: unknown
}
interface View extends Page { name: string; url: string; thumb: string }
interface RecapContext extends Context { title: string; manga: Manga; pages: View[]; chapter: string }

const STEPS = ['Pages', 'Panels', 'Script', 'Voice', 'Video', 'Publish'] as const
const TAKE = 'Voice '
const made = new Map<string, unknown>()
const prefs: { frame: string; captions: boolean; moving: boolean; scroll: boolean; sharpen: '' | Enlarger; soft: boolean; pause: number; language: string; upload: boolean; voice: string } = {
  frame: '16:9', captions: true, moving: false, scroll: false, sharpen: '', soft: false, pause: 420, language: 'English', upload: true, voice: 'slt',
  ...JSON.parse(localStorage.getItem('monocut.recap') || '{}'),
}
/** Blur of the copy behind a panel: soft enough to stay in the back, clear enough to still be a picture. */
const BEHIND = 26
const keep = () => localStorage.setItem('monocut.recap', JSON.stringify(prefs))

async function gray(file: File, most = 480): Promise<{ g: Gray; w: number; h: number }> {
  const image = await createImageBitmap(file)
  const k = Math.min(1, most / image.width, 16000 / image.height)
  const canvas = el('canvas')
  canvas.width = Math.max(1, Math.round(image.width * k))
  canvas.height = Math.max(1, Math.round(image.height * k))
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
  const px = ctx.getImageData(0, 0, canvas.width, canvas.height).data,
    d = new Uint8Array(canvas.width * canvas.height)
  for (let i = 0; i < d.length; i++) d[i] = px[i * 4] * 0.299 + px[i * 4 + 1] * 0.587 + px[i * 4 + 2] * 0.114
  const { width: w, height: h } = image
  image.close()
  return { g: { w: canvas.width, h: canvas.height, d }, w, h }
}
const jpeg = (canvas: HTMLCanvasElement, quality = 0.92) =>
  new Promise<Blob>((ok, bad) => canvas.toBlob((b) => (b ? ok(b) : bad(Error('This picture is too large for the browser.'))), 'image/jpeg', quality))
const png = (canvas: HTMLCanvasElement) =>
  new Promise<Blob>((ok, bad) => canvas.toBlob((b) => (b ? ok(b) : bad(Error('This picture is too large for the browser.'))), 'image/png'))

/** Webtoons are sliced at random heights. Join the slices and cut again between panels. */
async function restitch(files: File[], j: Job) {
  const out: File[] = []
  const widths: number[] = []
  for (const f of files) {
    const b = await createImageBitmap(f)
    widths.push(b.width)
    b.close()
  }
  const width = Math.min(1600, widths.sort((a, b) => a - b)[widths.length >> 1])
  let canvas = el('canvas')
  canvas.width = width
  canvas.height = 1
  const flushTo = async (y: number) => {
    const page = el('canvas')
    page.width = width
    page.height = y
    page.getContext('2d')!.drawImage(canvas, 0, 0)
    out.push(new File([await jpeg(page)], `page ${String(out.length + 1).padStart(3, '0')}.jpg`, { type: 'image/jpeg' }))
    const rest = el('canvas')
    rest.width = width
    rest.height = Math.max(1, canvas.height - y)
    if (canvas.height > y) rest.getContext('2d')!.drawImage(canvas, 0, -y)
    else rest.dataset.empty = '1'
    canvas = rest
  }
  canvas.dataset.empty = '1'
  for (const [i, f] of files.entries()) {
    j.signal.throwIfAborted()
    j.report(i / files.length, `Joining slice ${i + 1} of ${files.length}`)
    const b = await createImageBitmap(f),
      h = Math.round((b.height * width) / b.width),
      old = canvas.dataset.empty ? 0 : canvas.height
    const next = el('canvas')
    next.width = width
    next.height = old + h
    const ctx = next.getContext('2d')!
    if (old) ctx.drawImage(canvas, 0, 0)
    ctx.drawImage(b, 0, old, width, h)
    b.close()
    canvas = next
    const small = el('canvas'),
      k = Math.min(1, 320 / width)
    small.width = Math.round(width * k)
    small.height = Math.round(canvas.height * k)
    const s = small.getContext('2d', { willReadFrequently: true })!
    s.drawImage(canvas, 0, 0, small.width, small.height)
    const px = s.getImageData(0, 0, small.width, small.height).data,
      d = new Uint8Array(small.width * small.height)
    for (let n = 0; n < d.length; n++) d[n] = px[n * 4 + 1]
    const cuts = pageCuts({ w: small.width, h: small.height, d }, small.width * 3).map((y) => Math.round(y / k))
    let done = 0
    for (const y of cuts) {
      await flushTo(y - done)
      done = y
    }
    // No gutter for a very long time: cut anyway before the browser's size limit.
    while (canvas.height > 12000) await flushTo(9000)
  }
  if (!canvas.dataset.empty && canvas.height > 8) await flushTo(canvas.height)
  return out
}

class Recap {
  manga: Manga
  views: View[]
  chapterId: string
  step = 0
  issues: Issue[] = []
  wasCut = false
  body!: HTMLElement
  close!: () => void
  urls: string[] = []
  constructor(public c: RecapContext, public files: Map<string, File>) {
    this.manga = c.manga
    this.views = c.pages
    this.chapterId = c.chapter || c.manga.chapters[0]?.id || ''
    if (this.codes().length) this.step = this.reply().lines.size ? 3 : 1
  }
  get chapter() {
    return this.manga.chapters.find((c) => c.id === this.chapterId)
  }
  get number() {
    return chapterNumber(this.chapter?.title ?? '', this.manga.chapters.indexOf(this.chapter!))
  }
  /** Do something as if another chapter was open. */
  within<T>(id: string, fn: () => T): T {
    const now = this.chapterId
    this.chapterId = id
    try {
      return fn()
    } finally {
      this.chapterId = now
    }
  }
  /** What a video is made of: this chapter, or every chapter that has a script. */
  parts(all: boolean) {
    return (all ? this.manga.chapters : [this.chapter!]).map((c) => this.within(c.id, () => {
      const codes = this.codes(), reply = this.reply()
      return { title: c.title, codes, reply, list: groups(codes.map((x) => x.code), reply) }
    })).filter((p) => p.list.length)
  }
  store(pages = false) {
    emit('manga', { manga: this.manga, ...(pages ? { pages: this.views } : {}) })
  }
  chapterPages() {
    const all = new Map(this.manga.pages.map((p) => [p.id, p]))
    return (this.chapter?.pageIds ?? []).map((id) => all.get(id)!).filter(Boolean)
  }
  panelsOf(page: string) {
    return this.manga.panels.filter((p) => p.pageId === page).sort((a, b) => a.order - b.order)
  }
  codes() {
    return this.chapterPages().flatMap((page, i) => this.panelsOf(page.id).map((panel, k) => ({ code: codeOf(this.number, i + 1, k + 1), panel, page })))
  }
  view(page: Page) {
    return this.views.find((v) => v.id === page.id)!
  }
  file(page: Page) {
    const f = this.files.get(this.view(page)?.url)
    if (!f) throw Error('A page picture is missing. Add the pages again.')
    return f
  }
  box(p: Panel): Box {
    const xs = p.polygon.map((q) => q.x), ys = p.polygon.map((q) => q.y)
    const x = Math.min(...xs), y = Math.min(...ys)
    return [x, y, Math.max(...xs) - x, Math.max(...ys) - y]
  }
  reply(): Reply {
    const lines = new Map<string, string>(), skips = new Map<string, string>()
    const told = new Map(this.manga.narration.flatMap((n) => n.panelIds.map((id) => [id, n.text] as const)))
    const reasons = this.chapter?.memory?.skips ?? {}
    for (const { code, panel } of this.codes()) {
      if (told.has(panel.id)) lines.set(code, told.get(panel.id)!)
      else if (reasons[panel.id]) skips.set(code, reasons[panel.id])
    }
    const { skips: _s, upload, ...memory } = this.chapter?.memory ?? {}
    return { lines, skips, memory, upload }
  }
  write(r: Reply) {
    const codes = this.codes(),
      ids = new Set(codes.map((c) => c.panel.id))
    this.manga.narration = this.manga.narration.filter((n) => !n.panelIds.some((id) => ids.has(id)))
    const skips: Record<string, string> = {}
    for (const { code, panel } of codes) {
      const text = r.lines.get(code)?.slice(0, 10000)
      if (text?.trim()) this.manga.narration.push({ id: crypto.randomUUID(), panelIds: [panel.id], text })
      const skip = r.skips.get(code)
      if (skip) skips[panel.id] = skip
      panel.state = skip && !skip.startsWith('merged') ? 'skipped' : text || skip ? 'approved' : 'suggested'
    }
    this.chapter!.memory = { ...(r.memory ?? {}), ...(r.upload ? { upload: r.upload } : {}), skips }
    this.store()
  }
  takes() {
    const out = new Map<string, { id: string; duration: number; file: File }>()
    for (const [id, item] of layers.library)
      if (item.kind === 'audio' && item.file.name.startsWith(TAKE)) out.set(item.file.name.slice(TAKE.length).replace(/\.\w+$/, ''), { id, duration: item.duration, file: item.file })
    return out
  }
  async take(code: string, sound: Blob, ext = 'wav') {
    const old = this.takes().get(code)
    // Keep a take that the timeline still uses, but under another name.
    if (old) {
      if (layers.tracks.some((t) => t.assetId === old.id)) layers.library.get(old.id)!.file = new File([old.file], 'Earlier ' + old.file.name, { type: old.file.type })
      else layers.library.delete(old.id)
    }
    await addFile(layers, new File([sound], `${TAKE}${code}.${ext}`, { type: sound.type || 'audio/' + ext }), 'audio', 0, crypto.randomUUID(), true)
    emit('edit')
  }

  // --- Layout ---------------------------------------------------------------
  open() {
    return sheet('Manga recap', (body, close) => {
      this.body = body
      this.close = close
      body.classList.add('recap')
      this.show()
    }, true).finally(() => this.urls.forEach((u) => URL.revokeObjectURL(u)))
  }
  show(step = this.step) {
    this.step = step
    const nav = el('nav', '', 'steps'),
      main = el('div', '', 'step')
    const reached = !this.chapterPages().length ? 0 : !this.codes().length ? 1 : !groups(this.codes().map((c) => c.code), this.reply()).length ? 2 : 5
    STEPS.forEach((name, i) => {
      const b = el('button', name)
      b.setAttribute('aria-pressed', String(i === step))
      b.disabled = i > reached
      b.onclick = () => this.show(i)
      nav.append(b)
    })
    this.body.replaceChildren(nav, main)
    const views = [this.pagesStep, this.panelsStep, this.scriptStep, this.voiceStep, this.videoStep, this.publishStep]
    views[step].call(this, main)
    this.body.closest('dialog')?.scrollTo(0, 0)
  }
  problem(error: unknown) {
    emit('error', String((error as Error)?.message ?? error))
    toast(String((error as Error)?.message ?? error))
    const bar = this.body.querySelector('.problem') ?? el('p', '', 'problem')
    bar.textContent = String((error as Error)?.message ?? error)
    bar.setAttribute('role', 'alert')
    this.body.firstElementChild!.after(bar)
  }
  act(fn: () => unknown) {
    return async () => {
      this.body.querySelector('.problem')?.remove()
      try {
        await fn()
      } catch (e) {
        this.problem(e)
      }
    }
  }
  next(main: HTMLElement, label: string, step: number, ready = true) {
    const b = button(label, () => this.show(step), true)
    b.disabled = !ready
    b.classList.add('go')
    main.append(b)
  }

  // --- 1 Pages ----------------------------------------------------------------
  pagesStep(main: HTMLElement) {
    main.append(el('p', 'Add the pages of one chapter. Long strips are joined and cut between panels for you. Use only pages you have the right to use.'))
    const row = el('div', '', 'line')
    for (const c of this.manga.chapters) {
      const b = el('button', c.title, 'chip')
      b.setAttribute('aria-pressed', String(c.id === this.chapterId))
      b.onclick = () => ((this.chapterId = c.id), this.show())
      row.append(b)
    }
    row.append(button('+ New chapter', () => {
      const last = Math.max(0, ...this.manga.chapters.map((c) => Number(/\d+/.exec(c.title)?.[0] ?? 0)))
      this.newChapter(`Chapter ${last + 1}`)
      this.show()
    }))
    main.append(row)
    if (this.chapter) {
      const name = el('input')
      name.value = this.chapter.title
      name.maxLength = 200
      name.onchange = () => {
        if (name.value.trim()) this.chapter!.title = name.value.trim()
        this.store()
        this.show()
      }
      const l = el('label', 'Chapter name')
      l.append(name)
      main.append(l)
    }
    const line = el('div', '', 'line')
    line.append(
      picker('Add pages or a CBZ', '.png,.jpg,.jpeg,.webp,.cbz,.zip,image/png,image/jpeg,image/webp', (files) => void this.act(() => this.addPages(files))(), true),
      button('Find a chapter online', () => (this.close(), emit('cmd', 'pages'))),
    )
    main.append(line)
    const pages = this.chapterPages()
    const grid = el('div', '', 'page-grid')
    pages.forEach((p, i) => {
      const card = el('figure'),
        img = el('img'),
        x = el('button', '×', 'icon')
      img.src = this.view(p)?.thumb ?? ''
      img.alt = 'Page ' + (i + 1)
      x.title = 'Remove page ' + (i + 1)
      x.setAttribute('aria-label', x.title)
      x.onclick = () => {
        this.removePage(p)
        this.show()
      }
      card.append(img, el('figcaption', String(i + 1)), x)
      grid.append(card)
    })
    main.append(grid)
    this.next(main, 'Next: panels', 1, !!pages.length)
  }
  newChapter(title: string) {
    this.chapterId = 'chapter-' + crypto.randomUUID()
    this.manga.chapters.push({ id: this.chapterId, title, provider: 'local', sourceUrl: '', language: '', readingOrder: 'top-to-bottom', pageIds: [] })
    this.store()
  }
  removePage(p: Page) {
    const gone = new Set(this.panelsOf(p.id).map((x) => x.id))
    this.chapter!.pageIds = this.chapter!.pageIds.filter((id) => id !== p.id)
    this.manga.pages = this.manga.pages.filter((x) => x !== p)
    this.manga.panels = this.manga.panels.filter((x) => x.pageId !== p.id)
    this.manga.narration = this.manga.narration.filter((n) => !n.panelIds.some((id) => gone.has(id)))
    this.manga.keyframes = ((this.manga.keyframes as { panelId: string }[]) ?? []).filter((k) => !gone.has(k.panelId))
    this.views = this.views.filter((v) => v.id !== p.id)
    this.store(true)
  }
  async addPages(chosen: File[]) {
    if (!chosen.length) return
    const { media } = await import('./media')
    const ok = await job('Opening pages…', async (j) => {
      let list: File[] = []
      for await (const f of pageFiles(chosen)) {
        j.signal.throwIfAborted()
        if (/^image\/(png|jpeg|webp)$/i.test(f.type) || /\.(png|jpe?g|webp)$/i.test(f.name)) list.push(f)
      }
      if (!list.length) throw Error('Choose PNG, JPEG or WebP pages, or a CBZ.')
      if (chosen.length > 1) list.sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }))
      let tall = 0
      for (const f of list.slice(0, 12)) {
        const b = await createImageBitmap(f)
        if (b.height > b.width * 2.1) tall++
        b.close()
      }
      const strip = tall > Math.min(12, list.length) / 2
      if (strip) list = await restitch(list, j)
      if (!this.chapter) this.newChapter('Chapter 1')
      this.chapter!.readingOrder = strip ? 'top-to-bottom' : this.chapter!.pageIds.length ? this.chapter!.readingOrder : 'right-to-left'
      const pages = JSON.parse(await media.importManga(list)) as { assetId: string; name: string; url: string; thumb: string; width: number; height: number }[]
      const order = Math.max(-1, ...this.chapterPages().map((p) => p.order)) + 1
      for (const [i, p] of pages.entries()) {
        const page: Page = { id: 'page-' + crypto.randomUUID(), assetId: p.assetId, chapterId: this.chapterId, order: order + i, width: p.width, height: p.height }
        this.manga.pages.push(page)
        this.chapter!.pageIds.push(page.id)
        this.views.push({ ...page, name: p.name, url: p.url, thumb: p.thumb })
        j.signal.throwIfAborted()
        j.report(i / pages.length, `Finding panels on page ${i + 1} of ${pages.length}`)
        await this.detect(page)
      }
      return true
    })
    this.store(true)
    this.show(ok ? 1 : 0)
  }
  async detect(page: Page) {
    const { g } = await gray(this.file(page))
    const found = findPanels(g, { rightToLeft: this.chapter!.readingOrder === 'right-to-left' })
    this.setBoxes(page, (found.length ? found : [[0, 0, g.w, g.h] as Box]).map(([x, y, w, h]) => [x / g.w, y / g.h, w / g.w, h / g.h]))
  }
  setBoxes(page: Page, boxes: Box[]) {
    const gone = new Set(this.panelsOf(page.id).map((p) => p.id))
    this.manga.panels = this.manga.panels.filter((p) => p.pageId !== page.id)
    this.manga.narration = this.manga.narration.filter((n) => !n.panelIds.some((id) => gone.has(id)))
    boxes.forEach((b, order) => this.manga.panels.push(this.panel(page, b, order)))
  }
  panel(page: Page, [x, y, w, h]: Box, order: number): Panel {
    const c = (n: number) => Math.max(0, Math.min(1, n))
    return {
      id: 'panel-' + crypto.randomUUID(), pageId: page.id, order, cropShape: 'rectangle', state: 'suggested',
      polygon: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map(([a, b]) => ({ x: c(a), y: c(b) })),
    }
  }

  // --- 2 Panels ---------------------------------------------------------------
  panelsStep(main: HTMLElement) {
    main.append(el('p', 'Drag on a page to add a panel. Click a panel to select it, then drag its corners, or press Delete. The numbers show the reading order.'))
    const line = el('div', '', 'line')
    line.append(
      select('Reading order', this.chapter!.readingOrder, [['right-to-left', 'Right to left (manga)'], ['left-to-right', 'Left to right'], ['top-to-bottom', 'Top to bottom (strip)']], (v) => {
        this.chapter!.readingOrder = v
        for (const p of this.chapterPages()) this.sort(p)
        this.store()
        this.show()
      }),
      button('Find panels again', this.act(async () => {
        await job('Finding panels…', async (j) => {
          const pages = this.chapterPages()
          for (const [i, p] of pages.entries()) {
            j.signal.throwIfAborted()
            j.report(i / pages.length)
            await this.detect(p)
          }
        })
        this.store()
        this.show()
      })),
      el('span', `${this.codes().length} panels on ${this.chapterPages().length} pages`),
    )
    main.append(line)
    const grid = el('div', '', 'panel-pages')
    for (const [i, page] of this.chapterPages().entries()) grid.append(this.pageEditor(page, i))
    main.append(grid)
    this.next(main, 'Next: script', 2, !!this.codes().length)
  }
  sort(page: Page) {
    readingOrder(this.panelsOf(page.id), (p) => this.box(p), this.chapter!.readingOrder === 'right-to-left').forEach((p, i) => (p.order = i))
  }
  pageEditor(page: Page, index: number) {
    const wrap = el('div', '', 'page-edit'),
      img = el('img')
    wrap.tabIndex = 0
    wrap.setAttribute('aria-label', 'Panels on page ' + (index + 1))
    img.src = this.view(page).url
    img.loading = 'lazy'
    img.draggable = false
    img.style.aspectRatio = `${page.width} / ${page.height}`
    let chosen = ''
    const paint = () => {
      wrap.querySelectorAll('.box').forEach((n) => n.remove())
      for (const [k, p] of this.panelsOf(page.id).entries()) {
        const [x, y, w, h] = this.box(p),
          b = el('div', '', 'box' + (p.id === chosen ? ' chosen' : ''))
        b.dataset.id = p.id
        b.style.cssText = `left:${x * 100}%;top:${y * 100}%;width:${w * 100}%;height:${h * 100}%`
        b.append(el('b', String(k + 1)))
        if (p.id === chosen) {
          const x = el('button', '×')
          x.setAttribute('aria-label', 'Remove panel')
          x.onpointerdown = (e) => (e.stopPropagation(), remove())
          b.append(x, ...['nw', 'ne', 'sw', 'se'].map((c) => el('i', '', c)))
        }
        wrap.append(b)
      }
    }
    const remove = () => {
      this.manga.panels = this.manga.panels.filter((p) => p.id !== chosen)
      this.manga.narration = this.manga.narration.filter((n) => !n.panelIds.includes(chosen))
      chosen = ''
      this.sort(page)
      this.store()
      paint()
    }
    wrap.onkeydown = (e) => {
      if ((e.key === 'Delete' || e.key === 'Backspace') && chosen) (e.preventDefault(), remove())
    }
    wrap.onpointerdown = (e) => {
      if (e.button) return
      const r = img.getBoundingClientRect(),
        at = (ev: PointerEvent): [number, number] => [Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)), Math.max(0, Math.min(1, (ev.clientY - r.top) / r.height))]
      const start = at(e),
        t = e.target as HTMLElement,
        id = t.closest<HTMLElement>('.box')?.dataset.id
      const corner = t.tagName === 'I' ? t.className : ''
      if (id && id !== chosen) {
        chosen = id
        wrap.focus()
        return paint()
      }
      let panel = this.manga.panels.find((p) => p.id === id)
      const before = panel ? this.box(panel) : ([...start, 0, 0] as Box)
      // Touch without a selected panel should scroll the page.
      if (!panel && e.pointerType === 'touch' && !chosen) return
      wrap.setPointerCapture(e.pointerId)
      wrap.onpointermove = (ev) => {
        const [x, y] = at(ev)
        let [x0, y0, x1, y1] = [before[0], before[1], before[0] + before[2], before[1] + before[3]]
        if (!panel) {
          if (Math.hypot(x - start[0], y - start[1]) < 0.02) return
          panel = this.panel(page, before, 999)
          this.manga.panels.push(panel)
          chosen = panel.id
        }
        if (!id) [x0, y0, x1, y1] = [Math.min(start[0], x), Math.min(start[1], y), Math.max(start[0], x), Math.max(start[1], y)]
        else if (corner) {
          if (corner.includes('w')) x0 = Math.min(x, x1 - 0.02)
          else x1 = Math.max(x, x0 + 0.02)
          if (corner.includes('n')) y0 = Math.min(y, y1 - 0.01)
          else y1 = Math.max(y, y0 + 0.01)
        } else {
          const dx = Math.max(-x0, Math.min(1 - x1, x - start[0])), dy = Math.max(-y0, Math.min(1 - y1, y - start[1]))
          ;[x0, x1, y0, y1] = [x0 + dx, x1 + dx, y0 + dy, y1 + dy]
        }
        panel.polygon = this.panel(page, [x0, y0, x1 - x0, y1 - y0], 0).polygon
        paint()
      }
      wrap.onpointerup = wrap.onpointercancel = () => {
        wrap.onpointermove = wrap.onpointerup = wrap.onpointercancel = null
        if (panel && this.box(panel)[2] * this.box(panel)[3] < 0.001) this.manga.panels = this.manga.panels.filter((p) => p !== panel)
        if (!panel) chosen = ''
        this.sort(page)
        this.store()
        paint()
      }
    }
    wrap.append(img)
    paint()
    return wrap
  }
  /** Cut one panel out of its page. */
  async crop(p: Panel, page: Page, most = 3000) {
    const image = await createImageBitmap(this.file(page)),
      [x, y, w, h] = this.box(p)
    const sw = Math.max(1, Math.round(w * image.width)), sh = Math.max(1, Math.round(h * image.height))
    const k = Math.min(1, most / Math.max(sw, sh)),
      canvas = el('canvas')
    canvas.width = Math.max(2, Math.round(sw * k))
    canvas.height = Math.max(2, Math.round(sh * k))
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(image, x * image.width, y * image.height, sw, sh, 0, 0, canvas.width, canvas.height)
    image.close()
    return canvas
  }
  picture(p: Panel, page: Page) {
    const box = el('div', '', 'crop'),
      img = el('img'),
      [x, y, w, h] = this.box(p)
    // Show the crop with CSS, so hundreds of rows cost no extra pictures.
    const ratio = (w * page.width) / (h * page.height),
      width = Math.min(110, 120 * ratio)
    box.style.cssText = `width:${width}px;height:${width / ratio}px`
    img.src = this.view(page).url
    img.loading = 'lazy'
    img.style.cssText = `width:${100 / w}%;left:${(-x / w) * 100}%;top:${(-y / h) * 100}%`
    box.append(img)
    return box
  }

  // --- 3 Script ---------------------------------------------------------------
  promptText() {
    const at = this.manga.chapters.indexOf(this.chapter!)
    return prompt({
      series: this.c.title, chapter: this.chapter!.title, codes: this.codes().map((c) => c.code), language: prefs.language, upload: prefs.upload,
      earlier: this.manga.chapters.slice(0, at).map((c) => ({ title: c.title, memory: c.memory ?? undefined })),
    })
  }
  names() {
    return Object.keys(foldMemory(this.manga.chapters.map((c) => c.memory)).characters)
  }
  scriptStep(main: HTMLElement) {
    main.append(el('p', 'Give the PDF and the prompt to any AI you like, then paste its answer here. Or write the lines yourself below. Nothing is sent anywhere by monoCut.'))
    const language = el('input')
    language.value = prefs.language
    language.maxLength = 40
    language.onchange = () => ((prefs.language = language.value.trim() || 'English'), keep())
    const l = el('label', 'Language')
    l.append(language)
    const line = el('div', '', 'line')
    line.append(l, tick('Ask for titles and a description', prefs.upload, (v) => ((prefs.upload = v), keep())))
    const out = el('div', '', 'line')
    out.append(
      button('1. Save the PDF', this.act(() => this.handoff()), true),
      button('2. Copy the prompt', this.act(async () => {
        const text = this.promptText()
        try {
          await navigator.clipboard.writeText(text)
          toast('Prompt copied')
        } catch {
          save(new Blob([text], { type: 'text/markdown' }), 'prompt.md')
        }
      })),
      button('Save the prompt', () => save(new Blob([this.promptText()], { type: 'text/markdown' }), 'prompt.md')),
    )
    const area = el('textarea')
    area.rows = 5
    area.placeholder = '3. Paste the answer here'
    area.setAttribute('aria-label', 'Answer from the AI')
    const use = button('Check the answer', this.act(() => {
      const got = readReply(area.value)
      const names = [...this.names(), ...Object.keys(got.memory?.characters ?? {})]
      const fixed = autofix(got, names)
      const now = got.patch || this.wasCut ? merge(this.reply(), got) : got
      this.wasCut = got.cut
      this.issues = check(now, this.codes().map((c) => c.code), got.cut)
      this.write(now)
      this.show()
      const found = this.issues.filter((i) => !i.note).length
      toast(found ? `${found} ${found === 1 ? 'thing needs' : 'things need'} another look` : `Everything checks out${fixed ? `. ${fixed} small slips fixed` : ''}`)
      if (got.problems.length) this.problem('The writer was unsure about: ' + got.problems.join(' · '))
    }))
    main.append(line, out, area, use)
    const codes = this.codes(),
      reply = this.reply()
    if (reply.lines.size || reply.skips.size) this.issues = check(reply, codes.map((c) => c.code), this.wasCut)
    const real = this.issues.filter((i) => !i.note)
    if (real.length) {
      const box = el('div', '', 'issues')
      box.append(el('b', real.length === 1 ? 'One problem' : `${real.length} problems`), ...real.slice(0, 12).map((i) => el('div', (i.code ? i.code + ' · ' : '') + i.text)))
      if (real.length > 12) box.append(el('div', `and ${real.length - 12} more`))
      box.append(button('Copy a request to fix these', this.act(async () => {
        await navigator.clipboard.writeText(fixRequest(this.issues, codes.map((c) => c.code), this.chapter!.title))
        toast('Copied. Send it in the same chat and paste the new answer above.')
      })))
      main.append(box)
    }
    const list = el('div', '', 'lines')
    for (const { code, panel, page } of codes) {
      const row = el('div', '', 'panel-line'),
        text = el('textarea'),
        why = el('select'),
        side = el('div')
      const bad = this.issues.filter((i) => i.code === code)
      if (bad.some((i) => !i.note)) row.classList.add('bad')
      text.value = reply.lines.get(code) ?? ''
      text.rows = 3
      text.setAttribute('aria-label', 'Narration for ' + code)
      text.placeholder = reply.skips.has(code) ? '' : 'What happens here?'
      why.setAttribute('aria-label', 'Use of ' + code)
      why.add(new Option('Narrated', ''))
      for (const [id, name] of Object.entries(SKIPS)) why.add(new Option(name, id))
      why.value = reply.skips.get(code) ?? ''
      text.disabled = !!why.value
      const change = () => {
        const now = this.reply()
        if (why.value) (now.skips.set(code, why.value), now.lines.delete(code))
        else (now.skips.delete(code), text.value.trim() ? now.lines.set(code, text.value.trim()) : now.lines.delete(code))
        text.disabled = !!why.value
        this.write(now)
        go.disabled = !groups(codes.map((c) => c.code), now).length
      }
      text.onchange = why.onchange = change
      side.append(el('b', code), why, ...bad.map((i) => el('small', i.text)))
      row.append(this.picture(panel, page), side, text)
      list.append(row)
    }
    main.append(list)
    this.next(main, 'Next: voice', 3, !!groups(codes.map((c) => c.code), reply).length)
    const go = main.lastElementChild as HTMLButtonElement
  }
  async handoff() {
    const blob = await job('Making the PDF…', async (j) => {
      const pages: PdfPage[] = []
      const all = this.chapterPages(), codes = this.codes()
      for (const [i, page] of all.entries()) {
        j.signal.throwIfAborted()
        j.report(i / all.length, `Page ${i + 1} of ${all.length}`)
        const image = await createImageBitmap(this.file(page)),
          k = Math.min(1, 1100 / image.width, 9000 / image.height)
        const canvas = el('canvas')
        canvas.width = Math.round(image.width * k)
        canvas.height = Math.round(image.height * k)
        const ctx = canvas.getContext('2d')!
        ctx.fillStyle = '#fff'
        ctx.fillRect(0, 0, canvas.width, canvas.height)
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
        image.close()
        const size = Math.max(16, canvas.width / 42)
        ctx.font = `700 ${size}px sans-serif`
        ctx.lineWidth = Math.max(3, canvas.width / 260)
        for (const { code, panel } of codes.filter((c) => c.page === page)) {
          const [x, y, w, h] = this.box(panel).map((v, n) => v * (n % 2 ? canvas.height : canvas.width))
          ctx.strokeStyle = '#e4002b'
          ctx.strokeRect(x, y, w, h)
          ctx.fillStyle = '#e4002b'
          ctx.fillRect(x, y, ctx.measureText(code).width + size, size * 1.5)
          ctx.fillStyle = '#fff'
          ctx.fillText(code, x + size / 2, y + size * 1.1)
        }
        pages.push({
          jpeg: new Uint8Array(await (await jpeg(canvas, 0.8)).arrayBuffer()), w: canvas.width, h: canvas.height,
          title: `Page ${i + 1}: ` + codes.filter((c) => c.page === page).map((c) => c.code).join('  '),
        })
      }
      return pdf(pages)
    })
    if (blob) save(blob, `${this.c.title} - ${this.chapter!.title}.pdf`.replace(/[\\/:*?"<>|]/g, '_'))
  }

  // --- 4 Voice ----------------------------------------------------------------
  voiceStep(main: HTMLElement) {
    main.append(el('p', 'Record or add one sound per line, split one long reading, or continue without a voice: the video then uses a comfortable reading time.'))
    const codes = this.codes(), reply = this.reply(), list = groups(codes.map((c) => c.code), reply), takes = this.takes()
    const line = el('div', '', 'line')
    line.append(
      picker('Add voice files', 'audio/*', (files) => void this.act(async () => {
        const named = new Map(files.map((f) => [/\d{3}_\d{3}_\d{2}/.exec(f.name)?.[0], f]))
        const sorted = files.slice().sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }))
        let used = 0
        for (const [i, g] of list.entries()) {
          const f = named.get(g.code) ?? (files.length === list.length && !named.has(g.code) && named.size === 1 ? sorted[i] : undefined)
          if (f) (await this.take(g.code, f, f.name.split('.').pop()), used++)
        }
        if (!used) throw Error(`Name the files with the panel codes, such as ${list[0].code}.wav, or add exactly ${list.length} files in order.`)
        toast(`${used} of ${list.length} lines have a voice`)
        this.show()
      })(), true),
      picker('Split one long reading', 'audio/*,video/*', (files) => void this.act(() => this.splitLong(files[0], list.map((g) => ({ code: g.code, text: reply.lines.get(g.code)! }))))()),
      button('Save the script', () => save(new Blob([list.map((g) => `${g.code}\n${speakable(reply.lines.get(g.code)!)}`).join('\n\n')], { type: 'text/plain' }), 'script.txt')),
    )
    main.append(line)
    if (connected) {
      main.append(this.reader(list.map((g) => ({ code: g.code, text: speakable(reply.lines.get(g.code)!) })), takes))
    } else main.append(el('p', 'With monoCut Local Tools running on this computer, a built-in voice or a copy of your own voice can read every line here.'))
    const rows = el('div', '', 'lines')
    for (const g of list) {
      const { panel, page } = codes.find((c) => c.code === g.code)!,
        text = reply.lines.get(g.code)!,
        take = takes.get(g.code)
      const row = el('div', '', 'panel-line voice'),
        side = el('div')
      const record = button(take ? 'Record again' : 'Record', this.act(() => this.record(g.code, record)))
      side.append(el('b', g.code), el('small', take ? `${(take.duration / 1000).toFixed(1)} s${this.unsure.has(g.code) ? ' · listen to this one' : ''}` : `about ${(readingMs(text) / 1000).toFixed(0)} s without a voice`), record)
      if (connected) side.append(button(take ? 'Read again' : 'Read', this.act(() => this.read([{ code: g.code, text: speakable(text) }]))))
      if (take) {
        const url = URL.createObjectURL(take.file)
        this.urls.push(url)
        const play = el('audio')
        play.controls = true
        play.preload = 'none'
        play.src = url
        side.append(play)
      }
      row.append(this.picture(panel, page), side, el('p', text))
      rows.append(row)
    }
    main.append(rows)
    this.next(main, 'Next: video', 4)
  }
  /** Lines the voice may have misread. */
  unsure = new Set<string>()
  /** Read lines aloud with the chosen voice. */
  async read(todo: { code: string; text: string }[]) {
    if (!todo.length) throw Error('Every line has a voice already.')
    const doubtful = await job('Reading aloud…', async (j) => {
      const report = (i: number) => j.report(i / todo.length, `${i} of ${todo.length} lines`)
      if (prefs.voice.startsWith('my:'))
        return speak(prefs.voice.slice(3), READS.includes(prefs.language) ? prefs.language : 'Auto', todo.map((l) => l.text), j.signal, (i, sound) => this.take(todo[i].code, sound), report)
      for (const [i, l] of todo.entries()) {
        j.signal.throwIfAborted()
        report(i)
        await this.take(l.code, await local('voice', { voice: prefs.voice }, j.signal, l.text))
      }
      return []
    })
    if (doubtful) for (const l of todo) this.unsure.delete(l.code)
    for (const i of doubtful ?? []) this.unsure.add(todo[i].code)
    this.show()
    if (doubtful) toast(doubtful.length ? `${doubtful.length} lines are marked for a listen` : 'Every line has a voice')
  }
  /** Lines read by this computer: a built-in voice, or one cloned from a recording. */
  reader(lines: { code: string; text: string }[], takes: Map<string, unknown>) {
    const box = el('div'), mine = 'my:'
    const paint = (have: Voices, adding = false) => {
      box.replaceChildren()
      if (prefs.voice.startsWith(mine) && !(have.ready && have.voices.includes(prefs.voice.slice(3)))) prefs.voice = 'slt'
      const marked = lines.filter((l) => this.unsure.has(l.code))
      const line = el('div', '', 'line')
      line.append(
        select('Voice', prefs.voice, [...(have.ready ? have.voices.map((v): [string, string] => [mine + v, v]) : []), ...['slt', 'awb', 'rms', 'kal', 'kal16'].map((v): [string, string] => [v, 'Built-in ' + v])], (v) => ((prefs.voice = v), keep(), paint(have))),
        button('Read missing lines', this.act(() => this.read(lines.filter((l) => !takes.has(l.code)))), true),
        button('Read every line again', this.act(() => this.read(lines))),
      )
      if (marked.length) line.append(button('Read marked lines again', this.act(() => this.read(marked))))
      box.append(line)
      const more = el('div', '', 'line')
      if (!have.ready)
        more.append(
          button('Get voice cloning', this.act(async () => {
            const now = await job('Getting Qwen3-TTS…', (j) => (j.report(0, 'This happens once and can take a while.'), getReader(j.signal)))
            if (now) paint(now, true)
          })),
          el('span', 'Reads in your own voice, copied from a short recording. Qwen3-TTS runs on this computer and is free for any use. Downloads about 5 GB, plus up to 6 GB of shared software. A graphics card with 8 GB is recommended.'),
        )
      else if (!adding) more.append(button('Add a voice', () => paint(have, true)))
      if (have.ready && prefs.voice.startsWith(mine))
        more.append(button('Remove this voice', this.act(async () => {
          if (confirm(`Remove the voice "${prefs.voice.slice(3)}" from this computer?`)) paint(await removeVoice(prefs.voice.slice(3)))
        })))
      box.append(more)
      if (have.ready && adding) box.append(this.voiceForm((now, name) => ((prefs.voice = mine + name), keep(), paint(now))))
    }
    box.append(el('p', 'Looking for voices…'))
    void voices().then(paint, (e) => box.replaceChildren(el('p', 'The voices could not be checked: ' + (e?.message ?? e))))
    return box
  }
  voiceForm(done: (now: Voices, name: string) => void) {
    const form = el('div'), name = el('input'), text = el('textarea'), chosen = el('span', 'No recording')
    let file: File | undefined, allowed = false
    name.maxLength = 40
    name.placeholder = 'My voice'
    text.rows = 2
    text.placeholder = 'Optional. With the exact words the copy is closer, and the recording can be 30 seconds at most.'
    const pick = el('div', '', 'line')
    pick.append(picker('Choose a recording', 'audio/*,video/*', ([f]) => ((file = f ?? file), (chosen.textContent = file?.name ?? 'No recording'))), chosen)
    form.append(
      el('p', 'Use 10 to 30 seconds of one person talking, without music or noise.'),
      pick, field('Name of the voice', name), field('Words in the recording', text),
      tick('This is my voice, or its owner agreed to this copy', false, (v) => (allowed = v)),
      button('Save the voice', this.act(async () => {
        if (!file) throw Error('Choose a recording first.')
        if (!allowed) throw Error('Confirm that this is your voice, or that its owner agreed.')
        const title = name.value.trim() || 'My voice', now = await job('Saving the voice…', (j) => addVoice(file!, { name: title, text: text.value, allowed }, j.signal))
        if (now) done(now, title)
      }), true),
    )
    return form
  }
  recorder?: MediaRecorder
  async record(code: string, b: HTMLElement) {
    if (this.recorder) return this.recorder.stop()
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true } })
    } catch {
      throw Error('Allow the microphone to record.')
    }
    const parts: Blob[] = [],
      r = (this.recorder = new MediaRecorder(stream))
    b.textContent = 'Stop'
    r.ondataavailable = (e) => parts.push(e.data)
    r.onstop = this.act(async () => {
      this.recorder = undefined
      for (const t of stream.getTracks()) t.stop()
      await this.take(code, new Blob(parts, { type: r.mimeType }), r.mimeType.includes('mp4') ? 'm4a' : 'webm')
      this.show()
    })
    r.start()
  }
  async splitLong(file: File | undefined, lines: { code: string; text: string }[]) {
    if (!file) return
    const done = await job('Finding the pauses…', async (j) => {
      const list = await levels(file, 0, await soundLength(file), j.signal)
      const sorted = list.slice().sort((a, b) => a - b),
        quiet = sorted[Math.floor(sorted.length * 0.1)],
        loud = sorted[Math.floor(sorted.length * 0.85)]
      const pauses = silences(list, HOP, { threshold: Math.max(-60, Math.min(-20, quiet + (loud - quiet) * 0.4)), min: 260, pad: 40 })
      const total = list.length * HOP
      const spans = splitTakes(pauses.filter(([a, b]) => a > 0 && b < total), total, lines.map((l) => l.text.length + 12))
      for (const [i, [a, b]] of spans.entries()) {
        j.report(i / spans.length, `Line ${i + 1} of ${spans.length}`)
        await this.take(lines[i].code, await wav(file, a, b, j.signal))
      }
      return true
    })
    if (done) (toast('Split into ' + lines.length + ' lines. Listen to a few before going on.'), this.show())
  }

  // --- 5 Video ----------------------------------------------------------------
  /** Songs that play one after another. */
  music: File[] = []
  /** Every chapter in one video. */
  whole = false
  videoStep(main: HTMLElement) {
    const told = this.parts(true).length
    this.whole &&= told > 1
    const parts = this.parts(this.whole), takes = this.takes()
    const list = parts.flatMap((p) => p.list.map((g) => ({ ...g, text: p.reply.lines.get(g.code)! })))
    const have = list.filter((g) => takes.has(g.code)).length
    const total = list.reduce((n, g) => n + (takes.get(g.code)?.duration ?? readingMs(g.text)) + prefs.pause, 0)
    main.append(el('p', `${list.length} lines over ${list.reduce((n, g) => n + g.pictures.length, 0)} panels, about ${Math.floor(total / 60000)} min ${Math.round((total % 60000) / 1000)} s. ${have === list.length ? 'Every line has a voice.' : have ? `${list.length - have} lines have no voice yet.` : 'Without a voice.'}`))
    const remember = <K extends keyof typeof prefs>(k: K) => (v: (typeof prefs)[K]) => ((prefs[k] = v), keep())
    const songs = () => this.music.map((f) => f.name).join(', ') || 'No music', music = el('span', songs())
    const line = el('div', '', 'line')
    line.append(picker('Choose background music', 'audio/*', (files) => ((this.music = files), (music.textContent = songs())), true), music)
    if (told > 1) main.append(select('Chapters', this.whole ? 'all' : '', [['', 'Only ' + this.chapter!.title], ['all', `All ${told} chapters in one video`]], (v) => ((this.whole = v === 'all'), this.show())))
    main.append(
      select('Frame shape', prefs.frame, [['16:9', '16:9 landscape'], ['9:16', '9:16 vertical'], ['1:1', '1:1 square']], remember('frame')),
      tick('Captions', prefs.captions, remember('captions')),
      select('Panels', !prefs.moving ? 'still' : prefs.scroll ? 'scroll' : 'move', [['still', 'Whole panel, still'], ['move', 'Whole panel, slow zoom'], ['scroll', 'Slow zoom, tall panels scroll']], (v) => (remember('moving')(v !== 'still'), remember('scroll')(v === 'scroll'))),
      this.sharpening(),
      tick('Soft change between panels', prefs.soft, remember('soft')),
      select('Pause between lines', String(prefs.pause), [['200', 'Short'], ['420', 'Natural'], ['800', 'Long']], (v) => remember('pause')(Number(v))),
      line,
      el('p', 'The result is a normal, fully editable timeline.' + (this.c.total ? ' It replaces what is on the timeline now. Undo brings that back.' : '')),
    )
    const make = button('Build the video', this.act(() => this.build()), true)
    make.classList.add('go')
    main.append(make)
  }
  /** The choice of enlarger, or how to get one. */
  sharpening() {
    const box = el('div')
    const note = (text: string) => el('p', text)
    if (!connected) {
      box.append(note('Small panels can be redrawn sharp at twice the size by a manga model on your computer. Open monoCut through Local Tools to use it.'))
      return box
    }
    const paint = (have: Record<Enlarger, boolean>) => {
      const ready = ENLARGERS.filter((e) => have[e.id]),
        info = note('')
      const tell = () => (info.textContent = ENLARGERS.find((e) => e.id === prefs.sharpen)?.note ?? 'Panels that would look soft are redrawn at twice the size on this computer.')
      if (prefs.sharpen && !have[prefs.sharpen]) prefs.sharpen = ''
      box.replaceChildren()
      if (ready.length)
        box.append(select('Sharpen small panels', prefs.sharpen, [['', 'Off'], ...ready.map((e): [string, string] => [e.id, e.name])], (v) => ((prefs.sharpen = v as '' | Enlarger), keep(), tell())), info)
      tell()
      for (const e of ENLARGERS.filter((e) => !have[e.id])) {
        const get = button(`Get ${e.name}`, this.act(async () => {
          const now = await job(`Getting ${e.name}…`, (j) => {
            j.report(0, 'This happens once and can take several minutes.')
            return install(e.id, j.signal)
          })
          if (!now) return
          prefs.sharpen = e.id
          keep()
          paint(now)
          toast(e.name + ' is ready')
        }))
        const line = el('div', '', 'line')
        line.append(get, el('span', `${e.note} Downloads ${e.size}${ready.length ? '' : ', plus up to 6 GB of shared software the first time'}.`))
        box.append(line)
      }
    }
    box.append(note('Looking for the panel enlarger…'))
    void enlargers().then(paint, (e) => box.replaceChildren(note('The panel enlarger could not be checked: ' + (e?.message ?? e))))
    return box
  }
  async build() {
    const parts = this.parts(this.whole), codes = parts.flatMap((p) => p.codes), lines = new Map(parts.flatMap((p) => [...p.reply.lines])),
      list = parts.flatMap((p) => p.list.map((g, i) => ({ ...g, opens: i ? '' : p.title }))), takes = this.takes()
    const { probe } = await import('./media')
    const [fw, fh] = prefs.frame.split(':').map(Number)
    const result = await job('Building the video…', async (j) => {
      const sources: unknown[] = [], clips: { source: number; start: number; end: number; muted: boolean; speed: number; look: Look }[] = []
      const cues: TextCue[] = [], tracks: Layer[] = [], markers: { id: string; atMs: number; label: string }[] = []
      let at = 0, n = 0
      const count = list.reduce((s, g) => s + g.pictures.length, 0)
      const meter = new Loudness()
      const cut = await this.cut(list.flatMap((g) => g.pictures).map((code) => codes.find((c) => c.code === code)!), fw, fh, probe, j)
      for (const [gi, g] of list.entries()) {
        if (g.opens && parts.length > 1) markers.push({ id: 'marker-' + crypto.randomUUID(), atMs: at, label: g.opens })
        const text = lines.get(g.code)!, take = takes.get(g.code), last = gi === list.length - 1
        const spoken = take?.duration ?? readingMs(text)
        // Nobody can read a picture that flashes by.
        const span = Math.max(spoken + (last ? 1200 : prefs.pause), g.pictures.length * 1000)
        let used = 0
        for (const [i, code] of g.pictures.entries()) {
          j.signal.throwIfAborted()
          j.report(0.6 + (n / count) * 0.2, `Panel ${++n} of ${count}`)
          const source = cut.get(code)!
          let index = sources.indexOf(source)
          if (index < 0) index = sources.push(source) - 1
          const end = i === g.pictures.length - 1 ? span : Math.round((span * (i + 1)) / g.pictures.length)
          clips.push({ source: index, start: 0, end: end - used, muted: false, speed: 1, look: this.camera(source.width, source.height, fw, fh, end - used, clips.length) })
          used = end
        }
        if (take) {
          await eachBlock(take.file, 0, take.duration, j.signal, (L, R) => meter.push(L, R))
          tracks.push(sound(take.id, at, 0, take.duration, 0))
        }
        if (prefs.captions)
          for (const c of captions(text, at, spoken, fw < fh ? 34 : 64))
            cues.push({
              id: 'cue-' + crypto.randomUUID(), text: c.text, startMs: c.start, endMs: c.end, kind: 'subtitle', fontSize: fw < fh ? 26 : 28, fontFamily: 'sans-serif', positionX: 50,
              positionY: fw < fh ? 80 : 90, maxWidth: 86, alignment: 'center', color: '#ffffff', outline: true, background: false, look: { s: { weight: '700' }, v: { outlineW: 16 } },
            } as TextCue)
        at += span
      }
      // Bring the voice to the level online video uses.
      const gain = matchGain(meter.integrated(), meter.peakDb())
      for (const t of tracks) t.gain = Math.max(0.05, Math.min(4, 10 ** (gain / 20)))
      const old = layers.tracks.filter((t) => t.panel)
      const songs: { id: string; length: number; gain: number }[] = []
      for (const [i, file] of this.music.entries()) {
        j.report(0.85 + (i / this.music.length) * 0.1, 'Adding music')
        const id = crypto.randomUUID()
        await addFile(layers, file, 'audio', 0, id, true)
        const { duration } = layers.library.get(id)!, m = new Loudness()
        await eachBlock(file, 0, Math.min(duration, 180000), j.signal, (L, R) => m.push(L, R))
        const parts = m.shortTerm().sort((a, b) => a - b),
          loud = parts[Math.floor(parts.length * 0.95)] ?? m.integrated()
        // The loud parts of the music sit well under the voice.
        const level = Number.isFinite(loud) ? 10 ** (((tracks.some((t) => t.lane === 0) ? -14 - 23.5 : -20) - loud) / 20) : 0.1
        songs.push({ id, length: duration, gain: Math.max(0.005, Math.min(2, level)) })
      }
      // From the first song again when the video is longer than all of them.
      for (let i = 0, from = 0; songs.length && from < at; i++) {
        const { id, length, gain } = songs[i % songs.length], t = sound(id, from, 0, Math.min(length, at - from), 1)
        t.gain = gain
        t.look = { v: { fadeIn: from ? 600 : 0, fadeOut: 1500 } }
        tracks.push(t)
        from += length + 2000
      }
      layers.tracks = [...old, ...tracks]
      return { sources, clips, cues, markers, replace: true, frame: prefs.frame }
    })
    if (!result) return
    this.manga.times = result.markers.map((m) => `${clock(m.atMs)} ${m.label}`).join('\n')
    this.store()
    emit('timeline', result)
    this.show(5)
    toast('The video is on the timeline')
  }
  /** Cut out every panel that is used, and redraw the ones that would look soft. */
  async cut(used: { code: string; panel: Panel; page: Page }[], fw: number, fh: number, probe: (f: File) => Promise<string>, j: Job) {
    type Source = { url: string; width: number; height: number }
    const out = new Map<string, Source>(), soft: { code: string; key: string; image: Blob; height: number }[] = []
    const add = async (key: string, code: string, image: Blob) => made.set(key, JSON.parse(await probe(new File([image], code + '.jpg', { type: 'image/jpeg' }))))
    const keys = new Map<string, string>(), model = connected ? prefs.sharpen : ''
    for (const [i, { code, panel, page }] of used.entries()) {
      j.signal.throwIfAborted()
      j.report((i / used.length) * 0.2, `Cutting out panel ${i + 1} of ${used.length}`)
      const [, , w, h] = this.box(panel),
        small = !!model && framePanel(w * page.width, h * page.height, fw, fh).stretch > SOFT
      const key = page.assetId + JSON.stringify(this.box(panel).map((v) => Math.round(v * 1e4))) + (small ? model : '')
      keys.set(code, key)
      if (made.has(key) && this.files.has((made.get(key) as Source).url)) continue
      const canvas = await this.crop(panel, page)
      if (small) soft.push({ code, key, height: page.height, image: await png(canvas) })
      else await add(key, code, await jpeg(canvas))
    }
    if (soft.length) {
      const big = await enlarge(model as Enlarger, soft, j.signal, (n) => j.report(0.2 + (n / soft.length) * 0.4, `Sharpening ${soft.length} small panels, ${n} done`))
      for (const [i, s] of soft.entries()) await add(s.key, s.code, big[i])
    }
    for (const [code, key] of keys) out.set(code, made.get(key) as Source)
    return out
  }
  camera(w: number, h: number, fw: number, fh: number, length: number, i: number): Look {
    const s: Look['s'] = { fit: 'blur' }, ratio = w / h / (fw / fh)
    if (prefs.soft && i) s.trans = 'dissolve'
    const v: Look['v'] = prefs.soft && i ? { transMs: 250 } : {}
    if (!prefs.moving) return { s, v: { ...v, scale: Math.round(framePanel(w, h, fw, fh).scale * 100) / 100, backLight: 42, backBlur: BEHIND } }
    v.backBlur = BEHIND
    if (prefs.scroll && ratio < 0.5) {
      // A tall panel fills more of the width and is read from top to bottom.
      const scale = Math.min(300, (55 / ratio)), half = scale / 2
      return { s, v: { ...v, scale }, k: { y: [{ t: Math.round(length * 0.08), v: half + 3, e: 'smooth' }, { t: Math.round(length * 0.92), v: 97 - half, e: 'smooth' }] } }
    }
    const [a, b] = i % 2 ? [97, 91] : [91, 97]
    return { s, v, k: { scale: [{ t: 0, v: a, e: 'linear' }, { t: length, v: b, e: 'linear' }] } }
  }

  // --- 6 Publish ----------------------------------------------------------------
  publishStep(main: HTMLElement) {
    main.append(el('p', 'Look through the timeline, then export. These texts and pictures are for the upload page.'))
    const upload = (this.chapter!.memory?.upload ?? {}) as Upload
    const put = (u: Upload) => {
      this.chapter!.memory = { ...(this.chapter!.memory ?? {}), upload: u }
      this.store()
    }
    const titles = upload.titles?.length ? upload.titles : [`${this.c.title} ${this.chapter!.title} | Manga Recap`]
    titles.slice(0, 3).forEach((t, i) => {
      const input = el('input'),
        l = el('label', 'Title ' + 'ABC'[i]),
        size = el('small')
      const count = () => (size.textContent = `${input.value.length} of 100` + (input.value.length > 100 ? ', too long' : input.value.length < 20 ? ', rather short' : ''))
      input.value = t
      input.maxLength = 140
      input.oninput = count
      input.onchange = () => {
        titles[i] = input.value
        put({ ...upload, titles })
      }
      count()
      l.append(input, size)
      l.className = 'wide-field'
      const make = button('Thumbnail ' + 'ABC'[i], this.act(async () => {
        const codes = this.codes(),
          found = codes.find((c) => c.code === upload.panels?.[i]) ?? codes.find((c) => this.reply().lines.has(c.code))!
        await openThumbnail({ text: upload.labels?.[i] ?? this.c.title, pictures: [await this.crop(found.panel, found.page)], name: `thumbnail ${'ABC'[i]}`, more: () => this.choose() })
      }))
      main.append(l, make)
    })
    const area = el('textarea')
    area.rows = 6
    area.value = upload.description ?? ''
    area.placeholder = 'Description'
    area.setAttribute('aria-label', 'Description')
    area.onchange = () => put({ ...upload, titles, description: area.value })
    const line = el('div', '', 'line')
    line.append(
      button('Save titles and description', () => save(new Blob([[titles.map((t, i) => `Title ${'ABC'[i]}: ${t}`).join('\n'), area.value, this.manga.times].filter(Boolean).join('\n\n') + '\n'], { type: 'text/plain' }), 'upload.txt')),
      button('Open the timeline', () => this.close()),
      button('Export the video', () => (this.close(), emit('cmd', 'export')), true),
    )
    main.append(area)
    if (this.manga.times) main.append(el('p', 'These times are saved with the description. YouTube turns them into chapters.'), el('pre', this.manga.times))
    main.append(line)
  }
  /** Let someone pick another panel for a thumbnail. */
  choose() {
    return new Promise<HTMLCanvasElement | undefined>((resolve) => {
      let picked: Promise<HTMLCanvasElement> | undefined
      void sheet('Choose a panel', (body, close) => {
        const grid = el('div', '', 'line')
        for (const { code, panel, page } of this.codes()) {
          const b = el('button', '', 'pick')
          b.append(this.picture(panel, page))
          b.setAttribute('aria-label', code)
          b.onclick = () => ((picked = this.crop(panel, page)), close())
          grid.append(b)
        }
        body.append(grid)
      }, true).then(() => resolve(picked))
    })
  }
}
/** The number in the codes of a chapter. 2.1 and 2.2 are two chapters. */
export function chapterNumber(title: string, index: number) {
  const named = /(\d+)(?:\.(\d+))?/.exec(title)
  return !named ? index + 1 : (named[2] ? Number(named[1]) * 100 + Number(named[2]) : Number(named[1])) % 1000
}
/** 1:02:03, the way YouTube reads times in a description. */
function clock(ms: number) {
  const s = Math.floor(ms / 1000), two = (n: number) => String(n).padStart(2, '0'), h = Math.floor(s / 3600)
  return (h ? h + ':' + two(Math.floor(s / 60) % 60) : Math.floor(s / 60)) + ':' + two(s % 60)
}
const sound = (assetId: string, start: number, from: number, to: number, lane: number): Layer => ({
  id: crypto.randomUUID(), assetId, start, from, to, gain: 1, panel: '', locked: false, muted: false, solo: false, hidden: false, lane, x: 50, y: 50, width: 50, opacity: 1, fade: 0,
})
export async function soundLength(file: File) {
  const { openInput } = await import('./layers')
  const input = openInput(file)
  try {
    const t = await input.getPrimaryAudioTrack()
    if (!t) throw Error('There is no sound in ' + file.name)
    return Math.round((await t.computeDuration()) * 1000)
  } finally {
    input.dispose()
  }
}
/** Part of a file as 16-bit mono WAV. */
export async function wav(file: File, from: number, to: number, signal: AbortSignal) {
  const n = Math.round(((to - from) / 1000) * 48000),
    data = new DataView(new ArrayBuffer(44 + n * 2))
  const text = (at: number, s: string) => [...s].forEach((c, i) => data.setUint8(at + i, c.charCodeAt(0)))
  text(0, 'RIFF'), data.setUint32(4, 36 + n * 2, true), text(8, 'WAVEfmt '), data.setUint32(16, 16, true), data.setUint16(20, 1, true), data.setUint16(22, 1, true)
  data.setUint32(24, 48000, true), data.setUint32(28, 96000, true), data.setUint16(32, 2, true), data.setUint16(34, 16, true), text(36, 'data'), data.setUint32(40, n * 2, true)
  let at = 0
  await eachBlock(file, from, to, signal, (L, R) => {
    for (let i = 0; i < L.length && at < n; i++, at++) data.setInt16(44 + at * 2, Math.max(-1, Math.min(1, (L[i] + R[i]) / 2)) * 32767, true)
  })
  return new Blob([data], { type: 'audio/wav' })
}
extra.recap = (c, files) => new Recap(c as RecapContext, files).open()
