import { recipes } from './recipes'
import { speechPanel } from './local'
import {
  addFile,
  install,
  layers,
  neutralColor,
  validateLayers,
  lengthOf,
  layerEnd,
  layerSpan,
  videoTrackCount,
  audioTrackCount,
  type Layers,
  type Kind,
  type Style,
} from './layers'
import { scenesFor, setNarration, reorder, type Draft, type Views } from './composition'
import { visualNames } from './visualize'
import { el, button, row, num, check, select, picker, toggle, hint } from './controls'
import { encode } from './export'
import { clipSpan } from './sequence'
import { undisturbed } from './peaks'
import type { TextCue } from './project'

function styleOf(c: TextCue): Style {
  const { fontFamily, fontSize, alignment, color, positionX, positionY, maxWidth, background, outline } = c
  return { fontFamily, fontSize, alignment, color, positionX, positionY, maxWidth, background, outline }
}
function similarity(a: string, b: string) {
  const words = (s: string) => new Set(s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
  const left = words(a),
    right = words(b)
  return (2 * Array.from(left).filter((w) => right.has(w)).length) / Math.max(1, left.size + right.size)
}
export function studio(d: Draft, views: Views, files: Map<string, File>): Promise<string> {
  const { library, ...settings } = layers
  const data: Layers = { ...structuredClone(settings), library: new Map(library) }
  const dialog = el('dialog', '', 'studio'),
    body = el('div', '', 'studio-body'),
    tabs = el('nav')
  const status = el('p'),
    player = el('video'),
    progress = el('progress')
  status.setAttribute('role', 'status')
  player.controls = true
  player.playsInline = true
  player.hidden = true
  progress.hidden = true
  const p = d.pages,
    cues = d.textCues
  const selected = new Set<string>(),
    urls: string[] = []
  let tab = d.usePages ? 'Panels' : d.useText ? 'Captions' : 'Tracks',
    position = d.position
  let target = d.usePages,
    previewUrl = '',
    running: AbortController | undefined
  const panelList = () => (p.panels.some((s) => s.state === 'approved') ? scenesFor(p, views) : [])
  const choices = (): [string, string][] => [
    ['', 'Timeline'],
    ...panelList().map((s, i): [string, string] => [
      s.id,
      i + 1 + ' · ' + (s.narration.slice(0, 36) || 'Panel'),
    ]),
  ]
  const snap = (ms: number) =>
    Math.round((Math.round((ms * d.settings.fps) / 1000) * 1000) / d.settings.fps)
  const abort = button('Cancel job', () => running?.abort())
  abort.hidden = true
  async function job(fn: (signal: AbortSignal) => Promise<void>) {
    if (running) return
    status.textContent = 'Working…'
    running = new AbortController()
    body.inert = true
    tabs.inert = true
    abort.hidden = false
    try {
      await fn(running.signal)
      if (status.textContent === 'Working…') status.textContent = 'Ready'
    } catch (err) {
      status.textContent = running.signal.aborted ? 'Cancelled' : String(err)
    } finally {
      running = undefined
      body.inert = false
      tabs.inert = false
      abort.hidden = true
      progress.hidden = true
    }
  }
  function refresh() {
    for (const u of urls) URL.revokeObjectURL(u)
    urls.length = 0
    body.replaceChildren()
    for (const b of tabs.children) b.setAttribute('aria-pressed', String(b.textContent === tab))
    if (tab === 'Tracks') tracks()
    if (tab === 'Captions') captions()
    if (tab === 'Panels') panels()
    if (tab === 'Recipes') recipes(body, d, data, status)
    if (tab === 'Speech') speechPanel(body, d, views, data, job, status)
  }
  function importer(kind: Kind) {
    return picker(
      kind === 'audio' ? 'Add recordings' : kind === 'overlay' ? 'Add video layer' : 'Embed fonts',
      kind === 'audio' ? 'audio/*' : kind === 'overlay' ? 'video/*' : '.ttf,.otf,.woff,.woff2',
      (list) =>
        job(async (signal) => {
          let at = position
          try {
            for (const file of list) {
              signal.throwIfAborted()
              const id = kind === 'font' ? crypto.randomUUID() : undefined
              const t = await addFile(data, file, kind, at, id)
              if (t) at += layerSpan(t)
              if (kind === 'font') document.fonts.add(data.library.get(id!)!.face!)
            }
          } finally {
            refresh()
          }
        }),
      true,
    )
  }
  function tracks() {
    const color = (data.color ??= neutralColor())
    const layers = el('section', '', 'studio-section'),
      grade = el('section', '', 'studio-section')
    layers.append(
      row(el('h3', 'Timeline layers'), hint('Add sound recordings and visual overlays. Place them at the current preview time, then assign a track.')),
      row(
        importer('audio'),
        importer('overlay'),
        select(
          'Visualizer',
          data.visual,
          visualNames('Off'),
          (v) => (data.visual = v as Layers['visual']),
        ),
        num('Video blur', data.blur, 0, 64, (v) => (data.blur = v)),
      ),
    )
    grade.append(
      row(el('h3', 'Color adjustment'), hint('Adjust the complete timeline image. Neutral values leave source media unchanged.')),
      row(
        num('Brightness %', Math.round(color.brightness * 100), 10, 300, (v) => (color.brightness = v / 100)),
        num('Contrast %', Math.round(color.contrast * 100), 10, 300, (v) => (color.contrast = v / 100)),
        num('Saturation %', Math.round(color.saturation * 100), 0, 300, (v) => (color.saturation = v / 100)),
        button('Reset color', () => {
          data.color = neutralColor()
          refresh()
        }),
      ),
    )
    body.append(layers, grade)
    const list = panelList()
    if (list.length)
      body.append(
        row(
          button('Suggest panel matches', () => {
            const used = new Set(data.tracks.filter((t) => t.locked && t.panel).map((t) => t.panel))
            for (const t of data.tracks) {
              const item = data.library.get(t.assetId)
              if (t.locked || item?.kind !== 'audio') continue
              const name = item.file.name.replace(/\.[^.]+$/, '')
              const rest = list.filter((s) => !used.has(s.id))
              const best = rest.sort(
                (a, b) => similarity(name, b.narration) - similarity(name, a.narration),
              )[0]
              if (best) {
                t.panel = best.id
                used.add(best.id)
              }
            }
            status.textContent =
              'Suggestions use filenames and panel order. Review destinations before applying.'
            refresh()
          }),
          check('Show narration text', data.captions, (v) => (data.captions = v)),
        ),
      )
    const total = Math.max(
      1,
      lengthOf(data.tracks),
      d.clips.reduce((n, c) => n + clipSpan(c), 0),
    )
    body.append(
      el(
        'p',
        'Recordings start at the preview time. Panel assignments follow the approved panel order and set its duration. Times are in milliseconds.',
      ),
    )
    data.tracks.forEach((t, i) => {
      const item = data.library.get(t.assetId)
      if (!item) return // Shapes and adjustments are edited in the inspector.
      const box = el('article'),
        line = el('div', '', 'range-line'),
        bar = el('div')
      bar.style.marginLeft = (t.start / total) * 100 + '%'
      bar.style.width = (layerSpan(t) / total) * 100 + '%'
      line.append(bar)
      const controls = el('fieldset')
      controls.disabled = t.locked
      const media = el(item.kind === 'audio' ? 'audio' : 'video')
      media.hidden = !!item.image
      media.controls = true
      media.preload = 'none'
      media.src = URL.createObjectURL(item.file)
      urls.push(media.src)
      box.append(
        row(
          el('b', i + 1 + ' · ' + item.file.name),
          select(
            'Track',
            String(t.lane ?? 0),
            item.kind === 'overlay'
              ? Array.from({ length: Math.max(1, videoTrackCount(data) - 1) }, (_, idx): [string, string] => [
                  String(idx),
                  'V' + (idx + 2),
                ])
              : Array.from({ length: audioTrackCount(data) }, (_, idx): [string, string] => [
                  String(idx),
                  'A' + (idx + 1),
                ]),
            (v) => {
              t.lane = Number(v)
              refresh()
            },
          ),
          ...(item.kind === 'overlay'
            ? [
                check('Hide', !!t.hidden, (v) => {
                  t.hidden = v
                  refresh()
                }),
              ]
            : []),
          check('Mute', !!t.muted, (v) => {
            t.muted = v
            refresh()
          }),
          check('Solo', !!t.solo, (v) => {
            t.solo = v
            refresh()
          }),
          check('Lock', t.locked, (v) => {
            t.locked = v
            refresh()
          }),
        ),
        line,
        media,
      )
      controls.append(
        row(
          select('Destination', t.panel, choices(), (v) => {
            t.panel = v
            refresh()
          }),
          num('Start', t.start, 0, 86400000, (v) => {
            t.start = v
            refresh()
          }),
          num('In', t.from, 0, t.to - 1, (v) => {
            t.from = v
            refresh()
          }),
          num('Out', t.to, t.from + 1, item.duration, (v) => {
            t.to = v
            refresh()
          }),
          num('Volume %', Math.round(t.gain * 100), 0, 200, (v) => (t.gain = v / 100)),
          num('Fade', t.fade, 0, 60000, (v) => (t.fade = v)),
        ),
      )
      if (item.kind === 'overlay')
        controls.append(
          row(
            num('X %', t.x, 0, 100, (v) => (t.x = v)),
            num('Y %', t.y, 0, 100, (v) => (t.y = v)),
            num('Width %', t.width, 1, 200, (v) => (t.width = v)),
            num('Opacity %', Math.round(t.opacity * 100), 0, 100, (v) => (t.opacity = v / 100)),
          ),
        )
      controls.append(
        row(
          button('Snap to frame', () => {
            t.start = snap(t.start)
            refresh()
          }),
          button('Move up', () => {
            reorder(data.tracks, t, -1)
            refresh()
          }),
          button('Move down', () => {
            reorder(data.tracks, t, 1)
            refresh()
          }),
          button('Duplicate', () => {
            data.tracks.splice(i + 1, 0, {
              ...t,
              id: crypto.randomUUID(),
              start: layerEnd(t),
              panel: '',
            })
            refresh()
          }),
          button('Remove', () => {
            data.tracks.splice(i, 1)
            refresh()
          }),
        ),
      )
      box.append(controls)
      body.append(box)
    })
  }
  function captions() {
    const fonts: [string, string][] = [
      ['sans-serif', 'Sans'],
      ['system-ui', 'System'],
      ['serif', 'Serif'],
      ['monospace', 'Mono'],
    ]
    for (const [id, item] of data.library) if (item.face) fonts.push(['mc-' + id, item.file.name])
    const chosen = () => cues.filter((c) => selected.has(c.id) && !data.locked.includes(c.id))
    const all = button('Select all', () => {
      for (const c of cues) selected.add(c.id)
      refresh()
    })
    let shift = 0
    const name = el('input')
    name.placeholder = 'Style name'
    name.maxLength = 60
    body.append(
      row(
        importer('font'),
        check('Karaoke sweep', data.karaoke, (v) => (data.karaoke = v)),
      ),
      el('small', 'Embedded fonts travel with this project. Choose fonts you can share.'),
      row(
        all,
        button('Clear selection', () => {
          selected.clear()
          refresh()
        }),
        num('Shift ms', 0, -86400000, 86400000, (v) => (shift = v)),
        button('Shift selected', () => {
          for (const c of chosen()) {
            const by = Math.max(shift, -c.startMs)
            c.startMs += by
            c.endMs += by
          }
          refresh()
        }),
      ),
      row(
        name,
        button('Save first selected style', () => {
          const cue = chosen()[0]
          if (!cue || !name.value.trim()) {
            status.textContent = 'Select an unlocked caption and enter a style name.'
            return
          }
          data.styles.push({ name: name.value.trim(), style: styleOf(cue) })
          refresh()
        }),
      ),
    )
    for (const preset of data.styles)
      body.append(
        row(
          button('Apply ' + preset.name, () => {
            for (const c of chosen()) Object.assign(c, styleOf(preset.style as TextCue))
            refresh()
          }),
          button('Delete style', () => {
            data.styles.splice(data.styles.indexOf(preset), 1)
            refresh()
          }),
        ),
      )
    for (const c of cues) {
      const box = el('article'),
        locked = data.locked.includes(c.id)
      const sample = el('b', c.text)
      sample.style.fontFamily = c.fontFamily
      box.append(
        row(
          check('Select', selected.has(c.id), (v) => {
            if (v) selected.add(c.id)
            else selected.delete(c.id)
          }),
          check('Lock', locked, (v) => {
            toggle(data.locked, c.id, v)
            refresh()
          }),
          check('Hide', data.hidden.includes(c.id), (v) => toggle(data.hidden, c.id, v)),
          sample,
        ),
      )
      if (!locked)
        box.append(
          row(
            select('Font', c.fontFamily, fonts, (v) => {
              c.fontFamily = v
              refresh()
            }),
            num('Start', c.startMs, 0, c.endMs - 1, (v) => {
              c.startMs = v
              refresh()
            }),
            num('End', c.endMs, c.startMs + 1, 86400000, (v) => {
              c.endMs = v
              refresh()
            }),
          ),
        )
      body.append(box)
    }
  }
  function panels() {
    if (!p.pages.length) {
      body.append(el('p', 'Enable Manga Recap in Settings, then import images in Pages.'))
      return
    }
    const c = p.composition
    body.append(
      row(
        num('Panel length (ms)', c.panelDurationMs, 100, 600000, (v) => (c.panelDurationMs = v)),
        check('Shadow', c.shadow, (v) => (c.shadow = v)),
        check('Narration text', data.captions, (v) => (data.captions = v)),
        num('Gutter px', p.detection.minimumGutterPx, 1, 10000, (v) => (p.detection.minimumGutterPx = v)),
        num(
          'Brightness %',
          Math.round(p.detection.gutterBrightness * 100),
          1,
          100,
          (v) => (p.detection.gutterBrightness = v / 100),
        ),
      ),
    )
    for (const chapter of p.chapters) {
      body.append(
        row(
          el('h3', chapter.title),
          select(
            'Reading order',
            chapter.readingOrder,
            [
              ['top-to-bottom', 'Webtoon'],
              ['left-to-right', 'Left to right'],
              ['right-to-left', 'Right to left'],
            ],
            (v) => {
              chapter.readingOrder = v
              refresh()
            },
          ),
        ),
      )
      for (const id of chapter.pageIds) {
        const page = p.pages.find((pg) => pg.id === id)!
        const move = (delta: number) => {
          reorder(chapter.pageIds, id, delta)
          for (const pg of p.pages)
            if (pg.chapterId === chapter.id) pg.order = chapter.pageIds.indexOf(pg.id)
          refresh()
        }
        const list = p.panels.filter((panel) => panel.pageId === id).sort((a, b) => a.order - b.order)
        body.append(
          row(
            el('b', 'Page ' + (page.order + 1)),
            button('Earlier', () => move(-1)),
            button('Later', () => move(1)),
            button('Use whole page', () => {
              p.panels.push({
                id: crypto.randomUUID(),
                pageId: id,
                order: list.length,
                state: 'approved',
                cropShape: 'rectangle',
                polygon: [
                  { x: 0, y: 0 },
                  { x: 1, y: 0 },
                  { x: 1, y: 1 },
                  { x: 0, y: 1 },
                ],
              })
              refresh()
            }),
          ),
        )
        for (const panel of list) {
          const card = el('article'),
            text = el('textarea')
          text.value = p.narration.find((n) => n.panelIds.includes(panel.id))?.text ?? ''
          text.placeholder = 'Panel narration'
          text.maxLength = 10000
          text.oninput = () => setNarration(p, panel.id, text.value)
          const pic = el('img')
          pic.loading = 'lazy'
          pic.src = views.get(page.assetId)!.url
          const movePanel = (n: number) => {
            reorder(list, panel, n)
            list.forEach((s, i) => (s.order = i))
            refresh()
          }
          card.append(
            row(
              el('b', 'Panel ' + (panel.order + 1)),
              check(
                'Approved',
                panel.state === 'approved',
                (v) => (panel.state = v ? 'approved' : 'skipped'),
              ),
              button('Earlier', () => movePanel(-1)),
              button('Later', () => movePanel(1)),
            ),
            text,
          )
          const outline = el('div', '', 'outline')
          const overlay = el('div')
          const update = () => {
            overlay.style.clipPath =
              'polygon(' + panel.polygon.map((q) => q.x * 100 + '% ' + q.y * 100 + '%').join(',') + ')'
          }
          update()
          outline.append(pic, overlay)
          const points: typeof panel.polygon = []
          pic.onclick = (e) => {
            if (points.length >= 64) return
            const r = pic.getBoundingClientRect()
            points.push({
              x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)),
              y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)),
            })
            status.textContent = points.length + ' points. Click at least three points to replace the crop.'
            if (points.length >= 3) {
              panel.polygon = points
              panel.cropShape = 'polygon'
              update()
            }
          }
          const details = el('details')
          details.append(
            el('summary', 'Draw polygon on source page'),
            row(
              el('small', 'Click at least 3 points on the image to replace the crop.'),
              button('Reset points', () => {
                points.length = 0
                status.textContent = 'Polygon draft cleared. Click 3 or more points to set a new crop.'
              }),
            ),
            outline,
          )
          card.append(
            details,
            button('Add camera keyframe', () => {
              const mean = (axis: 'x' | 'y') =>
                panel.polygon.reduce((sum, q) => sum + q[axis], 0) / panel.polygon.length
              const count = p.keyframes.filter((k) => k.panelId === panel.id).length
              p.keyframes.push({
                panelId: panel.id,
                id: crypto.randomUUID(),
                atMs: count ? c.panelDurationMs - 1 : 0,
                centerX: mean('x'),
                centerY: mean('y'),
                scale: 1,
                holdMs: 0,
                easing: 'ease-in-out',
              })
              refresh()
            }),
          )
          for (const k of p.keyframes.filter((k) => k.panelId === panel.id))
            card.append(
              row(
                num('Time ms', k.atMs, 0, 86400000, (v) => (k.atMs = v)),
                num('Hold ms', k.holdMs, 0, 600000, (v) => (k.holdMs = v)),
                num('X %', Math.round(k.centerX * 100), 0, 100, (v) => (k.centerX = v / 100)),
                num('Y %', Math.round(k.centerY * 100), 0, 100, (v) => (k.centerY = v / 100)),
                num('Zoom', k.scale, 0.25, 8, (v) => (k.scale = v), 0.05),
                select(
                  'Motion',
                  k.easing,
                  [
                    ['linear', 'Linear'],
                    ['ease-in-out', 'Smooth'],
                    ['ease-out', 'Ease out'],
                  ],
                  (v) => (k.easing = v),
                ),
                button('Remove key', () => {
                  p.keyframes.splice(p.keyframes.indexOf(k), 1)
                  refresh()
                }),
              ),
            )
          body.append(card)
        }
      }
    }
  }
  return new Promise((resolve) => {
    function close(apply: boolean) {
      if (running) return
      if (apply) {
        try {
          validateLayers(data)
        } catch (e) {
          status.textContent = String(e)
          return
        }
        install(data)
      } else
        for (const [id, item] of data.library)
          if (item.face && !library.has(id)) document.fonts.delete(item.face)
      player.pause()
      for (const u of [...urls, previewUrl]) URL.revokeObjectURL(u)
      dialog.close()
      dialog.remove()
      resolve(apply ? JSON.stringify({ cues, pages: p }) : '')
    }
    dialog.oncancel = (e) => {
      e.preventDefault()
      close(false)
    }
    dialog.onkeydown = (e) => e.stopPropagation()
    for (const name of [
      'Tracks',
      'Captions',
      'Speech',
      'Recipes',
      ...((d.settings as { plugins?: Record<string, boolean> }).plugins?.['manga-recap'] ? ['Panels'] : []),
    ]) {
      tabs.append(
        button(name, () => {
          tab = name
          refresh()
        }),
      )
    }
    const preview = button('Preview 5 s', () =>
      job(async (signal) => {
        progress.value = 0
        progress.hidden = false
        const plan = target
          ? {
              ...d,
              clips: [],
              mangaScenes: scenesFor(p, views),
              width: d.pageSize[0],
              height: d.pageSize[1],
            }
          : d
        const result = await encode(plan, files, signal, data, position)
        URL.revokeObjectURL(previewUrl)
        player.src = previewUrl = URL.createObjectURL(result)
        player.hidden = false
        await player.play()
      }),
    )
    const save = button('Export to disk', () =>
      job(async (signal) => {
        const format = d.settings.format
        const picker = window as unknown as Window & {
          showSaveFilePicker(opts: { suggestedName: string }): Promise<FileSystemFileHandle>
        }
        const plan = target
          ? {
              ...d,
              clips: [],
              mangaScenes: scenesFor(p, views),
              width: d.pageSize[0],
              height: d.pageSize[1],
            }
          : d
        const handle = await picker.showSaveFilePicker({ suggestedName: 'monoCut.' + format })
        const stream = await handle.createWritable()
        try {
          progress.value = 0
          progress.hidden = false
          await undisturbed(() => encode(plan, files, signal, data, undefined, stream))
          signal.throwIfAborted()
          await stream.close()
          status.textContent = 'Export saved to ' + handle.name
        } catch (e) {
          await stream.abort().catch(() => {})
          throw e
        }
      }),
    )
    save.hidden = !('showSaveFilePicker' in window)
    const heading = el('div', '', 'studio-head'),
      title = el('h2', 'Studio'),
      actions = el('div', '', 'studio-actions'),
      toolbar = el('div', '', 'studio-toolbar')
    heading.append(row(title, hint('Adjust timeline layers, captions, speech tools, recipes and panel composition. Changes take effect after Apply.')), tabs)
    actions.append(
      button('Discard', () => close(false)),
      button('Apply', () => close(true), true),
    )
    toolbar.append(
      row(
        select(
          'Preview',
          target ? 'pages' : 'video',
          p.pages.length
            ? [
                ['video', 'Timeline'],
                ['pages', 'Approved panels'],
              ]
            : [['video', 'Timeline']],
          (v) => (target = v === 'pages'),
        ),
        num('From ms', position, 0, 86400000, (v) => (position = v)),
        preview,
        save,
        abort,
      ))
    dialog.append(heading, actions, toolbar,
      progress,
      player,
      status,
      body,
    )
    document.body.append(dialog)
    refresh()
    dialog.showModal()
  })
}
