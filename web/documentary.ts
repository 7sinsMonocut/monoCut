// Documentary window: a script, pictures for its parts, a voice and the finished timeline.
// Script and pictures are kept in the project, so the window can be closed and opened again at any step.
import { addSource, extra, save, type Context } from './actions'
import { eachBlock } from './analyze'
import { emit, toast } from './bus'
import { askFiles, button, check as tick, el, field, picker, select } from './controls'
import { Loudness, matchGain } from './dsp'
import { ready } from './extensions'
import { drawMany, openImages } from './images'
import { job, sheet } from './jobs'
import { layers, type Layer } from './layers'
import { connected } from './local'
import type { Look } from './look'
import { fileOf } from './monitor'
import { bed, clock, Narrator, sound } from './narrate'
import type { TextCue } from './project'
import { sources, type Source } from './sources'
import { captions, readingMs, speakable } from './story'
import { camera, carry, fill, isPart, MOVES, readTale, shares, talePrompt, type Card, type Kept, type Part, type Shot, type Tale } from './tale'
import { openThumbnail } from './thumbnail'
import { styled } from './titles'

const STEPS = ['Script', 'Pictures', 'Voice', 'Video', 'Finish'] as const
const prefs: { frame: string; captions: boolean; soft: boolean; list: boolean; pause: number; language: string; voice: string; minutes: number; model: string } = {
  frame: '16:9', captions: true, soft: true, list: true, pause: 600, language: 'English', voice: 'slt', minutes: 4, model: 'flux2-klein-4b', // Photographs suit most documentaries.
  ...JSON.parse(localStorage.getItem('monocut.documentary') || '{}'),
}
const keep = () => localStorage.setItem('monocut.documentary', JSON.stringify(prefs))
const BEHIND = 26
const CARD_MS = 3600, FILM_MS = 4800
const AI = 'made with AI'
const example = `[title: The light at the end of the world | A short documentary]

# The rock

[picture: a lighthouse on a cliff in a storm at night]
[place: North coast, 1901]
Every evening for thirty years, one lamp was lit on this rock. Then, one winter, it stayed dark.

[picture: an old portrait of a lighthouse keeper]
[name: Anna Berg | Keeper of the light]
[source: Harbour log, December 1901]
Anna Berg had kept the light alone since the autumn. Her last entry is only four words long.

[quote: The sea is quiet. | Anna Berg, harbour log]`
const same = (a: File, b: File) => a === b || (a.name === b.name && a.size === b.size && a.lastModified === b.lastModified)
const byId = (id: string) => [...sources.values()].find((s) => s.id === id && fileOf(s.url))

class Documentary extends Narrator {
  prefs = prefs
  keep = keep
  mark = 'Narration '
  tale: Kept = (layers.tale ??= { script: '', shots: {} })
  read_: Tale = readTale(this.tale.script)
  step = 0
  music: File[] = []
  constructor(public c: Context, public files: Map<string, File>) {
    super()
    if (this.parts.length) this.step = this.parts.some((p) => this.shots(p).length) ? 1 : 0
  }
  get parts() {
    return this.read_.items.filter(isPart)
  }
  shots(p: Part) {
    return (this.tale.shots[p.key] ?? []).filter((s) => byId(s.id))
  }
  store() {
    this.typed = false
    layers.tale = this.tale
    emit('edit')
  }
  open() {
    return sheet('Documentary', (body, close) => {
      this.body = body
      this.close = close
      body.classList.add('recap')
      this.show()
    }, true).finally(() => {
      this.urls.forEach((u) => URL.revokeObjectURL(u))
      if (this.typed) this.store()
    })
  }
  show(step = this.step) {
    const moved = step !== this.step
    this.step = step
    const nav = el('nav', '', 'steps'), main = el('div', '', 'step')
    STEPS.forEach((name, i) => {
      const b = button(name, () => this.show(i))
      b.setAttribute('aria-pressed', String(i === step))
      b.disabled = i > 0 && !this.parts.length
      nav.append(b)
    })
    const dialog = this.body.closest('dialog'), top = dialog?.scrollTop ?? 0
    this.body.replaceChildren(nav, main)
    ;[this.scriptStep, this.picturesStep, this.voiceStep, this.videoStep, this.finishStep][step].call(this, main)
    dialog?.scrollTo(0, moved ? 0 : top)
  }
  /** Shown instead of the key: the number of the part. */
  label = (p: Part) => 'Part ' + (this.parts.indexOf(p) + 1)

  // --- 1 Script ---------------------------------------------------------------
  /** Take over a changed script. Changed parts keep the pictures they had. */
  write(script: string) {
    if (script === this.tale.script) return
    const before = this.parts
    this.tale.script = script
    this.read_ = readTale(script)
    Object.assign(this.past, this.tale.shots)
    const from = carry(before, this.parts), shots: Kept['shots'] = {}
    for (const { key } of this.parts) {
      const list = this.past[key] ?? this.past[from.get(key) ?? '']
      if (list) shots[key] = structuredClone(list)
    }
    this.tale.shots = shots
    layers.tale = this.tale
    this.typed = true
  }
  /** Pictures of parts that are gone, in case a paragraph comes back while the window is open. */
  past: Kept['shots'] = {}
  typed = false
  scriptStep(main: HTMLElement) {
    main.append(el('p', 'Every paragraph is one part of the film and is read aloud. Lines in brackets are seen: pictures, names, places, sources and quotations. A line with # starts a chapter.'))
    const area = el('textarea'), told = el('div')
    area.rows = 16
    area.value = this.tale.script
    area.placeholder = example
    area.setAttribute('aria-label', 'Script')
    const tell = () => {
      const list = this.parts, chapters = this.read_.items.filter((i) => i.kind === 'card' && !i.film).length, { problems } = this.read_
      const words = list.reduce((n, p) => n + p.text.split(/\s+/).length, 0), ms = list.reduce((n, p) => n + readingMs(p.text) + prefs.pause, 0)
      told.replaceChildren(el('p', list.length ? `${list.length} ${list.length === 1 ? 'part' : 'parts'}${chapters ? `, ${chapters} ${chapters === 1 ? 'chapter' : 'chapters'}` : ''}, ${words} words, about ${clock(ms)} long.` : 'Write or paste a script, or start with the example.'))
      if (problems.length) {
        const box = el('div', '', 'issues')
        box.append(el('b', problems.length === 1 ? 'One thing to look at' : `${problems.length} things to look at`), ...problems.slice(0, 12).map((p) => el('div', p)))
        if (problems.length > 12) box.append(el('div', `and ${problems.length - 12} more`))
        told.append(box)
      }
      const go = main.querySelector<HTMLButtonElement>(':scope > .go')
      if (go) go.disabled = !list.length
    }
    const nav = () => this.body.querySelectorAll<HTMLButtonElement>('.steps button').forEach((b, i) => (b.disabled = i > 0 && !this.parts.length))
    let timer = 0
    area.oninput = () => {
      clearTimeout(timer)
      timer = window.setTimeout(() => {
        if (!area.isConnected) return
        this.write(area.value)
        tell()
        nav()
      }, 350)
    }
    area.onchange = () => {
      this.write(area.value)
      if (this.typed) this.store()
      tell()
      nav()
    }
    const line = el('div', '', 'line')
    line.append(
      picker('Open a text file', '.txt,.md,text/plain,text/markdown', (files) => void this.act(async () => {
        if (files[0].size > 2e6) throw Error('This file is too large for a script.')
        this.write(await files[0].text())
        this.store()
        this.show()
      })()),
    )
    if (!this.tale.script.trim()) line.append(button('Start with the example', () => (this.write(example), this.store(), this.show())))
    else line.append(button('Save the script', () => save(new Blob([this.tale.script], { type: 'text/plain' }), 'script.txt')))
    main.append(area, line, told, this.writer())
    this.next(main, 'Next: pictures', 1, !!this.parts.length)
    tell()
  }
  /** A prompt for the user's own AI. */
  writer() {
    const box = el('details'), about = el('input'), notes = el('textarea'), language = el('input')
    box.append(el('summary', 'Let an AI write the script'))
    about.value = this.tale.about ?? ''
    about.maxLength = 300
    about.placeholder = 'For example: how tea came to Bangladesh'
    about.onchange = () => ((this.tale.about = about.value), this.store())
    notes.value = this.tale.notes ?? ''
    notes.rows = 4
    notes.placeholder = 'Facts, links and quotations that the script may use'
    notes.setAttribute('aria-label', 'Notes for the script')
    notes.onchange = () => ((this.tale.notes = notes.value), this.store())
    language.value = prefs.language
    language.maxLength = 40
    language.onchange = () => ((prefs.language = language.value.trim() || 'English'), keep())
    const line = el('div', '', 'line')
    line.append(
      field('Language', language),
      select('Length', String(prefs.minutes), [['1', '1 minute'], ['2', '2 minutes'], ['4', '4 minutes'], ['8', '8 minutes'], ['15', '15 minutes']], (v) => ((prefs.minutes = Number(v)), keep())),
    )
    box.append(
      el('p', 'Copy the prompt into any AI you like and paste its answer above. monoCut sends nothing. Check the facts before you publish: an AI can be wrong.'),
      field('What is it about?', about), notes, line,
      button('Copy the prompt', this.act(async () => {
        const text = talePrompt({ about: about.value.trim(), minutes: prefs.minutes, language: prefs.language, notes: notes.value })
        try {
          await navigator.clipboard.writeText(text)
          toast('Prompt copied')
        } catch {
          save(new Blob([text], { type: 'text/markdown' }), 'prompt.md')
        }
      })),
    )
    return box
  }

  // --- 2 Pictures ---------------------------------------------------------------
  /** Files become media of the project. What is there already is used again. */
  async held(files: File[]) {
    const out: string[] = []
    for (const f of files) {
      const known = [...sources.values()].find((s) => { const g = fileOf(s.url); return g && same(g, f) })
      out.push(known?.id ?? ((await addSource(f, {})) as Source).id)
    }
    return out
  }
  async give(p: Part, files: File[], credit = '') {
    if (!files.length) return
    const ids = await this.held(files)
    ;(this.tale.shots[p.key] ??= []).push(...ids.map((id): Shot => ({ id, ...(credit ? { credit } : {}) })))
    this.store()
  }
  /** What the next picture of a part should show. */
  wish = (p: Part) => p.wishes[this.shots(p).length] ?? p.wishes[0] ?? p.text
  picturesStep(main: HTMLElement) {
    const list = this.parts, bare = list.filter((p) => !this.shots(p).length)
    main.append(el('p', `Pictures and videos for each part. ${bare.length ? `${bare.length} of ${list.length} have none yet: they keep the picture before them.` : 'Every part has one.'} Use only pictures that you may use, and write whom they are from.`))
    const line = el('div', '', 'line')
    line.append(button('Add many in order', this.act(async () => {
      const files = (await askFiles('Pictures and videos, in the order of the film', 'image/*,video/*', true)).sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }))
      if (!files.length) return
      const to = bare.length ? bare : list, ids = await this.held(files), n = Math.max(files.length, to.length)
      // More files than parts: neighbors share a part. Fewer: the first parts get them.
      ids.forEach((id, i) => (this.tale.shots[to[files.length > to.length ? Math.floor((i * to.length) / n) : i].key] ??= []).push({ id }))
      this.store()
      this.show()
      toast(`${files.length} added`)
    }), true))
    // One picture for each wish. A part without wishes is drawn from its words.
    const missing = bare.flatMap((p) => (p.wishes.length ? p.wishes : [p.text]).map((words) => ({ p, words })))
    if (connected && missing.length)
      line.append(button(missing.length === 1 ? 'Make the missing picture' : `Make the ${missing.length} missing pictures`, this.act(async () => {
        const [w, h] = prefs.frame.split(':').map(Number)
        let made = 0
        try {
          await job('Making pictures…', async (j) => {
            // A few at a time, so that a stop keeps most of the work.
            while (made < missing.length) {
              const now = missing.slice(made, made + 8), upTo = `Pictures ${made + 1} to ${made + now.length} of ${missing.length}, on this computer`
              j.report(made / missing.length, upTo)
              const files = await drawMany(now.map((m) => m.words), w > h ? 'wide' : w < h ? 'tall' : 'square', j.signal, (share, text) => j.report(Number.isNaN(share) ? share : (made + share * now.length) / missing.length, [upTo, text].filter(Boolean).join('\n')), prefs.model)
              for (const [i, f] of files.entries()) await this.give(now[i].p, [f], AI)
              made += files.length
            }
          })
        } finally {
          // What is finished stays, also after an error.
          this.show()
        }
      })))
    main.append(line)
    if (connected && missing.length) {
      const choice = el('div')
      main.append(choice)
      void ready('images').then((have) => {
        if (have.length < 2) return
        if (!have.some((m) => m.id === prefs.model)) prefs.model = have[0].id
        const about = el('p', '', 'wish'), tell = () => (about.textContent = have.find((m) => m.id === prefs.model)?.about ?? '')
        choice.append(select('Model for the missing pictures', prefs.model, have.map((m) => [m.id, m.name]), (v) => ((prefs.model = v), keep(), tell())), about)
        tell()
      }, () => {})
    }
    const rows = el('div', '', 'lines')
    for (const p of list) {
      const row = el('div', '', 'part-line'), head = el('div', '', 'line'), strip = el('div', '', 'shots')
      if (!this.shots(p).length) row.classList.add('bare')
      head.append(el('b', this.label(p)), button('Add pictures or videos', this.act(async () => {
        await this.give(p, await askFiles(`Pictures for ${this.label(p).toLowerCase()}`, 'image/*,video/*', true))
        this.show()
      })))
      if (connected) head.append(button('Make a picture', this.act(() => openImages(this.files, (f) => void this.give(p, [f], AI).then(() => this.show(), (e) => this.problem(e)), this.wish(p)))))
      row.append(head, el('p', p.text))
      for (const w of p.wishes) {
        const wish = el('p', w + ' ', 'wish'), a = el('a', 'Search free pictures')
        a.href = 'https://commons.wikimedia.org/w/index.php?title=Special:MediaSearch&type=image&search=' + encodeURIComponent(w)
        a.target = '_blank'
        a.rel = 'noreferrer'
        a.title = 'Opens Wikimedia Commons with these words'
        wish.append(a)
        row.append(wish)
      }
      this.shots(p).forEach((s, i, all) => strip.append(this.shot(p, s, i, all)))
      if (strip.childElementCount) row.append(strip)
      rows.append(row)
    }
    main.append(rows)
    this.next(main, 'Next: voice', 2)
  }
  shot(p: Part, s: Shot, i: number, all: Shot[]) {
    const source = byId(s.id)!, box = el('figure'), pic = el('img'), credit = el('input'), tools = el('div', '', 'line'), name = `${this.label(p)}, picture ${i + 1}`
    pic.src = source.thumb
    pic.alt = source.name
    pic.title = source.name
    credit.value = s.credit ?? ''
    credit.maxLength = 200
    credit.placeholder = 'From whom?'
    credit.setAttribute('aria-label', 'Credit for ' + name)
    credit.onchange = () => {
      if (credit.value.trim()) s.credit = credit.value.trim()
      else delete s.credit
      this.store()
    }
    const put = (list: Shot[]) => ((this.tale.shots[p.key] = list), this.store(), this.show())
    const sign = (text: string, label: string, fn: () => void) => {
      const b = button(text, fn)
      b.setAttribute('aria-label', `${label}: ${name}`)
      b.title = label
      return b
    }
    if (i) tools.append(sign('◀', 'Earlier', () => { const l = all.slice(); l.splice(i - 1, 0, ...l.splice(i, 1)); put(l) }))
    tools.append(sign('✕', 'Remove', () => put(all.filter((x) => x !== s))))
    box.append(pic, tools)
    if (source.kind === 'image') {
      const move = el('select')
      move.setAttribute('aria-label', 'Move of ' + name)
      for (const [id, label] of MOVES) move.add(new Option(label, id))
      move.value = s.move ?? ''
      move.onchange = () => {
        if (move.value) s.move = move.value as Shot['move']
        else delete s.move
        this.store()
      }
      box.append(move)
    } else box.append(el('small', `Video, ${(source.duration / 1000).toFixed(1)} s`))
    box.append(credit)
    return box
  }

  // --- 3 Voice ------------------------------------------------------------------
  voiceStep(main: HTMLElement) {
    const list = this.parts, takes = this.takes(), lines = list.map((p) => ({ code: p.key, text: speakable(p.text) }))
    main.append(el('p', 'Record each part, let this computer read it, or split one long reading. Without a voice the film uses a comfortable reading time.'))
    const line = el('div', '', 'line')
    line.append(
      picker('Add voice files', 'audio/*', (files) => void this.act(async () => {
        const sorted = files.slice().sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true })), open = list.filter((p) => !takes.has(p.key))
        const to = files.length === list.length ? list : files.length === open.length ? open : undefined
        if (!to) throw Error(`Add exactly ${list.length} files, one for each part in order${open.length && open.length < list.length ? `, or ${open.length} for the parts without a voice` : ''}.`)
        for (const [i, f] of sorted.entries()) await this.take(to[i].key, f, f.name.split('.').pop())
        this.show()
      })(), true),
      picker('Split one long reading', 'audio/*,video/*', (files) => void this.act(() => this.splitLong(files[0], lines))()),
      button('Save the text to read', () => save(new Blob([lines.map((l) => l.text).join('\n\n')], { type: 'text/plain' }), 'narration.txt')),
    )
    main.append(line, connected ? this.reader(lines, takes) : el('p', 'With monoCut Local Tools running on this computer, a built-in voice or a copy of your own voice can read every part here.'))
    this.voiceRows(main, list.map((p) => ({ code: p.key, text: p.text, name: this.label(p), picture: () => this.face(p) })))
    this.next(main, 'Next: video', 3)
  }
  /** The first picture of a part, or the one that is still seen from before. */
  face(p: Part) {
    const at = this.parts.indexOf(p), from = this.parts.slice(0, at + 1).reverse().find((q) => this.shots(q).length), shot = from && this.shots(from)[0], pic = el('img', '', 'part-face')
    if (!shot) return el('span')
    pic.src = byId(shot.id)!.thumb
    pic.alt = ''
    return pic
  }

  // --- 4 Video --------------------------------------------------------------------
  videoStep(main: HTMLElement) {
    const list = this.parts, takes = this.takes(), have = list.filter((p) => takes.has(p.key)).length, bare = list.filter((p) => !this.shots(p).length).length
    const cards = this.read_.items.filter((i): i is Card => i.kind === 'card')
    const total = list.reduce((n, p) => n + (takes.get(p.key)?.duration ?? readingMs(p.text)) + prefs.pause, 0) + cards.reduce((n, c) => n + (c.film ? FILM_MS : CARD_MS), 0)
    main.append(el('p', `${list.length} ${list.length === 1 ? 'part' : 'parts'}, about ${clock(total)}. ${have === list.length ? 'Every part has a voice.' : have ? `${list.length - have} have no voice yet.` : 'Without a voice.'} ${bare ? `${bare} without a picture.` : ''}`))
    const remember = <K extends keyof typeof prefs>(k: K) => (v: (typeof prefs)[K]) => ((prefs[k] = v), keep())
    const songs = () => this.music.map((f) => f.name).join(', ') || 'No music', music = el('span', songs()), line = el('div', '', 'line')
    line.append(picker('Choose background music', 'audio/*', (files) => ((this.music = files), (music.textContent = songs())), true), music)
    main.append(
      select('Frame shape', prefs.frame, [['16:9', '16:9 landscape'], ['9:16', '9:16 vertical'], ['1:1', '1:1 square']], remember('frame')),
      tick('Captions', prefs.captions, remember('captions')),
      tick('Soft change between pictures', prefs.soft, remember('soft')),
      tick('Sources and picture credits at the end', prefs.list, remember('list')),
      select('Pause between parts', String(prefs.pause), [['300', 'Short'], ['600', 'Natural'], ['1200', 'Long']], (v) => remember('pause')(Number(v))),
      line,
      el('p', 'Music can also be made afterwards, with its own mood for every chapter. The result is a normal timeline that you can keep editing.' + (this.c.total ? ' It replaces what is on the timeline now. Undo brings that back.' : '')),
    )
    const make = button('Build the film', this.act(() => this.build()), true)
    make.classList.add('go')
    main.append(make)
  }
  async build() {
    const { items } = this.read_, takes = this.takes(), [fw, fh] = prefs.frame.split(':').map(Number), shape = fw / fh, up = fw < fh
    // Sizes belong to the height of the frame, and a narrow frame has less room for a line.
    const fit = (size: number) => Math.round(size * (up ? 0.6 : shape < 1.3 ? 0.8 : 1))
    const made = await job('Building the film…', async (j) => {
      const used: Source[] = [], clips: { source: number; start: number; end: number; muted: boolean; speed: number; look: Look }[] = []
      const cues: TextCue[] = [], voice: Layer[] = [], markers: { id: string; atMs: number; label: string }[] = [], credits = new Set<string>(), read = new Set<string>()
      const meter = new Loudness()
      let at = 0, turn = 0, now: Shot[] = [], plain: Source | undefined
      const index = (s: Source) => (used.includes(s) ? used.indexOf(s) : used.push(s) - 1)
      const firstAfter = (i: number) => items.slice(i).filter(isPart).map((p) => this.shots(p)).find((s) => s.length)
      /** Nothing to show: a quiet dark picture. */
      const ground = async () => (plain ??= [...sources.values()].find((s) => s.name === 'Dark background.jpg' && s.width === (up ? 1080 : 1920) && fileOf(s.url)) ?? JSON.parse(await (await import('./media')).probe(await dark(fw, fh))))
      /** Show pictures for some time. Under large words they are dark and out of focus. */
      const film = async (list: Shot[], ms: number, behind: boolean, corner: string[] = []) => {
        const from = at, sides = list.length ? list : [undefined]
        // Nobody can look at a picture that flashes by.
        const plan = shares(ms, Math.max(1, Math.min(sides.length, Math.floor(ms / 1200))))
        for (const s of plan) {
          const shot = sides[s.picture], source = shot ? byId(shot.id)! : await ground(), span = s.to - s.from
          const v: Record<string, number> = behind ? { brightness: 42, blur: 7 } : {}, look: Look = { s: {}, v }
          if (prefs.soft && clips.length) (look.s!.trans = 'dissolve'), (v.transMs = s.view ? 900 : 600)
          const wide = source.width / source.height / shape
          if (source.kind === 'image') {
            const cam = camera(wide, span, turn++, s.view && shot?.move ? '' : shot?.move)
            look.s!.fit = cam.fit
            if (cam.fit === 'blur') (v.backBlur = BEHIND), (v.backLight = 42)
            v.y = cam.y
            const keys = (a: number, b: number) => [{ t: 0, v: Math.round(a * 100) / 100, e: 'linear' as const }, { t: span, v: Math.round(b * 100) / 100, e: 'linear' as const }]
            look.k = {}
            if (cam.scale[0] !== cam.scale[1]) look.k.scale = keys(...cam.scale)
            else v.scale = cam.scale[0]
            if (cam.x[0] !== cam.x[1]) look.k.x = keys(...cam.x)
            clips.push({ source: index(source), start: 0, end: span, muted: true, speed: 1, look })
          } else {
            look.s!.fit = wide < 0.6 ? 'blur' : 'cover'
            if (wide < 0.6) (v.backBlur = BEHIND), (v.backLight = 42)
            // A second view of the same film goes on where the first one stopped.
            const start = s.view * span + 1000 < source.duration && (s.view + 1) * span <= source.duration ? s.view * span : 0
            for (const [n, p] of fill(source.duration - start, span).entries()) clips.push({ source: index(source), start: start + p.from, end: start + p.to, muted: true, speed: p.speed, look: n ? structuredClone(look) : look })
          }
          at = clips.reduce((n, c) => n + Math.round((c.end - c.start) / c.speed), 0)
        }
        // One line in the corner per picture or source, never two on top of each other.
        if (!behind) {
          const each = (at - from) / Math.max(1, list.length)
          for (const [i, s] of (list.length ? list : [undefined]).entries()) {
            const words = [...(i ? [] : corner), ...(s?.credit && s.credit !== AI ? ['Picture: ' + s.credit] : s?.credit ? ['Picture ' + AI] : [])]
            if (words.length)
              cues.push({
                id: 'cue-' + crypto.randomUUID(), text: words.join('  ·  '), startMs: Math.round(from + i * each + 300), endMs: Math.round(from + Math.min((i + 1) * each, i * each + 7000) - 100), kind: 'title', fontSize: up ? 12 : 18, fontFamily: 'sans-serif',
                positionX: 97, positionY: 5, maxWidth: up ? 90 : 60, alignment: 'right', color: '#ffffff', outline: false, background: true, look: { s: { weight: '500', anim: 'fade' }, v: { boxPad: 14, boxRadius: 14, boxOpacity: 42 } },
              } as TextCue)
          }
        }
        for (const s of list) if (s.credit) credits.add(s.credit === AI ? 'Some pictures were ' + AI + '.' : s.credit)
      }
      for (const [i, item] of items.entries()) {
        j.signal.throwIfAborted()
        j.report((i / items.length) * 0.85, `Part ${i + 1} of ${items.length}`)
        const from = at
        if (item.kind === 'card') {
          const ms = item.film ? FILM_MS : CARD_MS
          if (!item.film) markers.push({ id: 'marker-' + crypto.randomUUID(), atMs: at, label: item.title })
          // A chapter opens on the first picture it will show.
          await film((firstAfter(i) ?? now).slice(0, 1).map((s) => ({ ...s, move: 'in' })), ms, true)
          const size = fit(item.film ? 72 : 54), tall = high(item.title, size, 84, shape, 1.35), y = item.sub ? 46 : 50
          cues.push(await styled(item.film ? 'Elegant' : 'Chapter', item.title, from + 350, from + ms - 250, { positionY: y, fontSize: size, maxWidth: 84 }))
          if (item.sub) cues.push(await styled('Clean title', item.sub, from + 900, from + ms - 250, { positionY: Math.round(Math.min(94, y + tall / 2 + 5)), fontSize: fit(28), maxWidth: 80 }))
          continue
        }
        const take = takes.get(item.key), spoken = take?.duration ?? readingMs(item.text), last = !items.slice(i + 1).some(isPart), own = this.shots(item), quoted = item.quote !== undefined
        if (own.length) now = own
        const span = Math.round(Math.max(1500, spoken + (last ? 1400 : quoted ? prefs.pause + 500 : prefs.pause)))
        // Without a picture of its own a part keeps the last one of the part before.
        await film(own.length ? own : now.slice(-1).map((s) => ({ id: s.id, credit: s.credit === AI ? AI : undefined })), span, quoted, item.sources.map((s) => 'Source: ' + s))
        for (const s of item.sources) read.add(s)
        if (take) {
          await eachBlock(take.file, 0, take.duration, j.signal, (L, R) => meter.push(L, R))
          voice.push(sound(take.id, from, 0, take.duration, 0))
        }
        if (quoted) {
          const size = fit(item.text.length > 160 ? 36 : 50), wide = up ? 84 : 70, tall = high(item.text, size, wide, shape, 1.4)
          cues.push(await styled('Serif quote', `“${item.text.replace(/^["“”]+|["“”]+$/g, '')}”`, from + 150, at - 150, { positionY: item.quote ? 45 : 50, fontSize: size, maxWidth: wide }))
          if (item.quote) cues.push(await styled('Wide caps', item.quote, from + 700, at - 150, { positionY: Math.round(Math.min(94, 45 + tall / 2 + 7)), fontSize: fit(20), maxWidth: 80 }))
        } else if (prefs.captions)
          for (const c of captions(item.text, from, spoken, up ? 34 : 64))
            cues.push({
              id: 'cue-' + crypto.randomUUID(), text: c.text, startMs: c.start, endMs: c.end, kind: 'subtitle', fontSize: up ? 26 : 28, fontFamily: 'sans-serif', positionX: 50, positionY: up ? 80 : 91, maxWidth: 86,
              alignment: 'center', color: '#ffffff', outline: true, background: false, look: { s: { weight: '700' }, v: { outlineW: 16 } },
            } as TextCue)
        // Names one after another, each long enough to read.
        const each = Math.min(5500, (at - from - 700) / Math.max(1, item.names.length))
        for (const [n, who] of item.names.entries()) cues.push(await styled('Name strip', who.role ? `${who.name}\n${who.role}` : who.name, from + 500 + n * each, from + 500 + (n + 1) * each - 100, { positionY: up ? 66 : 72, fontSize: fit(30), maxWidth: up ? 84 : 50 }))
        const stay = Math.min(5000, (at - from - 400) / Math.max(1, item.places.length))
        for (const [n, place] of item.places.entries()) cues.push(await styled('Place and time', place, from + 300 + n * stay, from + 300 + (n + 1) * stay - 100, { positionY: 13, fontSize: fit(36), maxWidth: 80 }))
      }
      const told = [...read, ...credits]
      if (prefs.list && told.length) {
        const pages = Array.from({ length: Math.ceil(told.length / 8) }, (_, i) => told.slice(i * 8, i * 8 + 8))
        for (const page of pages) {
          const from = at
          await film(now.slice(-1).map((s) => ({ id: s.id })), 3000 + page.length * 700, true)
          cues.push(await styled('Wide caps', 'Sources and pictures', from + 300, at - 200, { positionY: 16, fontSize: fit(26) }))
          cues.push(await styled('Clean title', page.join('\n'), from + 300, at - 200, { positionY: 54, fontSize: fit(24), maxWidth: 84 }))
        }
      }
      const gain = matchGain(meter.integrated(), meter.peakDb())
      for (const t of voice) t.gain = Math.max(0.05, Math.min(4, 10 ** (gain / 20)))
      const music = await bed(this.music, at, voice.length > 0, j, 0.87)
      layers.tracks = [...layers.tracks.filter((t) => t.panel), ...voice, ...music]
      return { sources: used, clips, cues, markers, replace: true, frame: prefs.frame, title: items.find((i): i is Card => i.kind === 'card' && i.film)?.title }
    })
    if (!made) return
    this.tale.times = made.markers.map((m, i) => `${clock(i ? m.atMs : 0)} ${m.label}`).join('\n')
    this.store()
    emit('timeline', made)
    this.show(4)
    toast('The film is on the timeline')
  }

  // --- 5 Finish ---------------------------------------------------------------------
  finishStep(main: HTMLElement) {
    main.append(el('p', 'Look through the timeline and change what you like: every picture, name and caption is a normal clip or text. Then export.'))
    const line = el('div', '', 'line'), leave = (cmd: string) => () => (this.close(), emit('cmd', cmd))
    line.append(
      button('Music for every chapter', leave('score')),
      button('Thumbnail', this.act(async () => {
        const first = this.parts.flatMap((p) => this.shots(p)).map((s) => byId(s.id)!).find((s) => s.kind === 'image')
        if (!first) throw Error('Close this window, move the playhead to a good picture and choose Create, Thumbnail.')
        const image = await createImageBitmap(fileOf(first.url)!), c = el('canvas'), k = Math.min(1, 2560 / image.width)
        c.width = Math.round(image.width * k)
        c.height = Math.round(image.height * k)
        c.getContext('2d')!.drawImage(image, 0, 0, c.width, c.height)
        image.close()
        await openThumbnail({ text: this.read_.items.find((i): i is Card => i.kind === 'card')?.title ?? '', pictures: [c], name: 'thumbnail' })
      })),
      button('Open the timeline', () => this.close()),
      button('Export the video', leave('export'), true),
    )
    main.append(line)
    const { times } = this.tale, credits = [...new Set(this.parts.flatMap((p) => [...p.sources, ...this.shots(p).flatMap((s) => (s.credit && s.credit !== AI ? [s.credit] : []))]))]
    const text = [times && times.includes('\n') ? 'Chapters\n' + times : '', credits.length ? 'Sources and pictures\n' + credits.join('\n') : ''].filter(Boolean).join('\n\n')
    if (text) main.append(el('p', 'For the description of the video:'), el('pre', text), button('Save this text', () => save(new Blob([text + '\n'], { type: 'text/plain' }), 'description.txt')))
  }
}
/** About how much of the frame's height some words take, in percent. Sizes are for a frame 540 high. */
function high(words: string, size: number, width: number, shape: number, leading: number) {
  const line = (width / 100) * 540 * shape, rows = Math.max(1, Math.ceil((words.length * size * 0.46) / line))
  return (rows * size * leading * 100) / 540
}
async function dark(fw: number, fh: number) {
  const c = el('canvas'), k = 1080 / Math.min(fw, fh)
  c.width = Math.round(fw * k)
  c.height = Math.round(fh * k)
  const ctx = c.getContext('2d')!, g = ctx.createRadialGradient(c.width / 2, c.height / 2, 0, c.width / 2, c.height / 2, Math.max(c.width, c.height) * 0.65)
  g.addColorStop(0, '#39404b')
  g.addColorStop(1, '#14171c')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, c.width, c.height)
  const blob = await new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(Error('The background could not be made.'))), 'image/jpeg', 0.95))
  return new File([blob], 'Dark background.jpg', { type: 'image/jpeg' })
}
extra.documentary = (c, files) => new Documentary(c, files).open()
