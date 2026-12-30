import { addFile, type Layers, type Layer } from './layers'
import type { TextCue } from './project'
import { scenesFor, setNarration, type Draft, type Views } from './composition'
import { emit } from './bus'
import { el, button, row, select, check, field } from './controls'
import { unzip } from './unzip'

const loopback = location.hostname === '127.0.0.1'
const fragment = new URLSearchParams(location.hash.slice(1))
if (loopback && fragment.has('local')) {
  sessionStorage.setItem('monocut-local', fragment.get('local')!)
  history.replaceState({}, '', location.pathname)
}
const token = loopback ? sessionStorage.getItem('monocut-local') : null
/** The desktop program runs the tools itself and passes the jobs on (desktop/src/tools.rs), so its page needs no token. */
const program = (window as unknown as { MonoCutDesktop?: { tools?: boolean } }).MonoCutDesktop,
  inside = !!program && /^(monocut\.)?localhost$/.test(location.hostname)
export let connected = !!token || (inside && !!program!.tools)
const joining: (() => unknown)[] = []
/** Runs when the tools become ready while the editor is open. */
export const onConnect = (run: () => unknown) => joining.push(run)
export async function connect() {
  if (connected) return
  connected = true
  for (const run of joining) await run()
}
/** Not every web engine hands headers and Blobs to a program, so the job is part of the address and the body plain bytes. */
const send = async (task: string, job: string, body: Blob | string = '', signal?: AbortSignal) =>
  fetch('/local/' + task + (inside && job ? '?job=' + job : ''), {
    method: 'POST', signal, body: inside && body instanceof Blob ? await body.arrayBuffer() : body,
    headers: inside ? {} : { 'X-MonoCut': token!, ...(job ? { 'X-Job': job } : {}) },
  })
const missing = () => Error('This runs on your own computer. Choose Set up AI tools under Extensions first.')
/** Local Tools send their messages as JSON. */
const plain = (text: string) => {
  try {
    return String(JSON.parse(text))
  } catch {
    return text
  }
}
/** `report` gets the share that is done, or NaN when it is unknown, and a line about what happens. */
export async function local(task: string, options: object, signal: AbortSignal, bytes: Blob | string = '', report?: (done: number, text?: string) => void) {
  if (!token && !inside) throw missing()
  const id = crypto.randomUUID()
  const cancel = () => {
    void send('cancel', id).catch(() => {})
  }
  signal.addEventListener('abort', cancel, { once: true })
  let over = false
  const follow = async () => {
    while (!over) {
      await new Promise((r) => setTimeout(r, 700))
      if (over) return
      try {
        const now = (await (await send('status', id)).json()) as { text?: string; share?: number | null; warning?: string }
        if (!over && (now.text || now.warning)) report!(now.share ?? NaN, [now.text, now.warning].filter(Boolean).join('\n'))
      } catch {
        // The job itself reports real problems.
      }
    }
  }
  if (report) void follow()
  try {
    const response = await send(task, id, new Blob([JSON.stringify(options) + '\n', bytes]), signal)
    const result = await response.blob()
    if (!response.ok) throw Error(plain(await result.text()).slice(0, 600))
    return result
  } finally {
    over = true
    signal.removeEventListener('abort', cancel)
  }
}
/** A short question to Local Tools, or a stream from them. */
export async function post(task: string, body: Blob | string = '{}', how: { headers?: Record<string, string>; signal?: AbortSignal } = {}) {
  if (!connected) throw missing()
  const r = await send(task, how.headers?.['X-Job'] ?? '', body, how.signal)
  if (!r.ok) throw Error(String(await r.json().catch(() => 'Local Tools do not answer.')))
  return r
}
/** Read the settings file, or write it when `text` is given. */
export async function settingsFile(text?: string): Promise<{ text: string; problem: string }> {
  const r = await send('settings', '', JSON.stringify(text === undefined ? {} : { text }))
  const got = await r.json()
  if (!r.ok) throw Error(String(got))
  return got
}
export async function agent(task: string, json: string) {
  if (!connected) throw missing().message
  const r = await send('agent/' + task, '', json || '{}')
  const data = await r.text()
  if (!r.ok) throw data
  return data
}
type ModelConfig={selected:string;choices:[string,string][]}
type ModelSet=Record<'voice'|'ocr'|'transcribe'|'align'|'separate',ModelConfig>
export async function modelProfiles(task?:string,id?:string):Promise<ModelSet>{
  if(!connected)throw missing()
  const response=await send('models','',JSON.stringify(task?{task,id}:{}))
  const result=await response.json()
  if(!response.ok)throw Error(result)
  return result as ModelSet
}
type Word = { text: string; start: number; end: number }
function caption(text: string, startMs: number, endMs: number): TextCue {
  return {
    id: crypto.randomUUID(),
    text,
    startMs,
    endMs,
    kind: 'subtitle',
    alignment: 'center',
    outline: true,
    background: false,
    fontFamily: 'system-ui',
    fontSize: 32,
    positionX: 50,
    positionY: 84,
    maxWidth: 90,
    color: '#ffffff',
  }
}
async function crop(url: string, polygon: { x: number; y: number }[]) {
  const image = new Image()
  image.src = url
  await image.decode()
  const xs = polygon.map((p) => p.x * image.width),
    ys = polygon.map((p) => p.y * image.height)
  const x = Math.min(...xs),
    y = Math.min(...ys),
    w = Math.max(...xs) - x,
    h = Math.max(...ys) - y
  const canvas = el('canvas'),
    scale = Math.min(1, 2048 / Math.max(w, h))
  canvas.width = Math.ceil(w * scale)
  canvas.height = Math.ceil(h * scale)
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(image, x, y, w, h, 0, 0, canvas.width, canvas.height)
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(Error('Could not crop this panel.')))),
  )
}
export function speechPanel(
  body: HTMLElement,
  d: Draft,
  views: Views,
  data: Layers,
  job: (fn: (signal: AbortSignal) => Promise<void>) => void,
  status: HTMLElement,
) {
  if (!connected) {
    body.append(
      el('p', 'Reading text in pictures, speaking, writing down speech and separating voices run on your own computer. No sound or picture is sent anywhere.'),
      button('Set up AI tools…', () => emit('cmd', 'ai-setup')),
    )
    return
  }
  const script = el('textarea'),
    lang = el('input'),
    ocrLang = el('input')
  script.maxLength = 10000
  script.placeholder = 'Write or paste narration, dialogue or lyrics'
  lang.placeholder = 'Auto'
  lang.maxLength = 8
  ocrLang.value = 'eng'
  const panels = d.pages.panels.some((p) => p.state === 'approved') ? scenesFor(d.pages, views) : []
  const profiles=modelProfiles()
  const tracks = data.tracks.filter((t) => data.library.get(t.assetId)?.kind === 'audio')
  let chosen = panels[0],
    recording = tracks[0],
    voice = 'slt',
    words = false,
    separation = 'stems'
  script.value = chosen?.narration ?? ''
  const selection = select(
    'Panel',
    chosen?.id ?? '',
    [
      ['', 'Independent'],
      ...panels.map((p, i): [string, string] => [p.id, i + 1 + ' · ' + p.narration.slice(0, 25)]),
    ],
    (id) => {
      chosen = panels.find((p) => p.id === id)!
      script.value = chosen?.narration ?? ''
    },
  )
  const requirePanel = () => {
    if (!chosen) throw Error('Choose an approved panel.')
    return chosen
  }
  const requireAudio = () => {
    if (!recording) throw Error('Add a recording in Tracks first.')
    return recording
  }
  const read = async (t: Layer, signal: AbortSignal, align = false): Promise<Word[]> => {
    const result = await local(
      align ? 'align' : 'transcribe',
      { language: lang.value.trim(), from: t.from, to: t.to, script: align ? script.value : '' },
      signal,
      data.library.get(t.assetId)!.file,
    )
    return JSON.parse(await result.text())
  }
  function timing(align: boolean) {
    return job(async (signal) => {
      const t = requireAudio(),
        result = await read(t, signal, align)
      if (!result.length) throw Error('No words detected.')
      let offset = t.start
      if (t.panel) {
        const pos = panels.findIndex((p) => p.id === t.panel)
        if (pos < 0) throw Error('Approve the linked panel first.')
        offset = panels
          .slice(0, pos)
          .reduce(
            (ms, p) =>
              ms +
              Math.max(
                100,
                ...data.tracks.filter((t) => t.panel === p.id).map((t) => t.to - t.from),
                data.tracks.some((t) => t.panel === p.id) ? 0 : p.durationMs,
              ),
            0,
          )
      }
      const before = d.textCues.length
      for (let i = 0; i < result.length; ) {
        let j = i
        while (
          !words &&
          j + 1 < result.length &&
          j - i < 7 &&
          result[j + 1].start - result[j].end < 650 &&
          !/[.!?。]$/.test(result[j].text)
        )
          j++
        d.textCues.push(
          caption(
            result
              .slice(i, j + 1)
              .map((w) => w.text)
              .join(' '),
            offset + result[i].start,
            offset + result[j].end,
          ),
        )
        i = j + 1
      }
      status.textContent = d.textCues.length - before + ' cues created. Review them in Captions.'
    })
  }
  const modelControls=el('div')
  body.append(modelControls)
  void profiles.then(config=>{
    for(const task of ['ocr','voice','transcribe','align','separate'] as const){
      const profile=config[task]
      const choices=profile.choices
      const selector=select(task==='ocr'?'OCR engine':task==='voice'?'TTS engine':task==='transcribe'?'Speech-to-text':task==='align'?'Forced alignment':'Voice separation',
        profile.selected,choices, value=>{
          void modelProfiles(task,value).then(()=>status.textContent=task+' profile saved locally.')
            .catch(error=>status.textContent=String(error))
        })
      modelControls.append(selector)
    }
  }).catch(error=>{modelControls.append(el('p',String(error)))})
  body.append(
    el(
      'p',
      'All media processing runs on this computer. Whisper small uses about 0.5 GB of model files plus working memory. Alignment accepts passages up to 30 seconds.',
    ),
    row(
      selection,
      field('OCR language', ocrLang),
      button('Read panel', () =>
        job(async (signal) => {
          const scene = requirePanel()
          const b = await local(
            'ocr',
            { lang: ocrLang.value },
            signal,
            await crop(scene.url, scene.polygon),
          )
          script.value = JSON.parse(await b.text()).text
          status.textContent = 'Review OCR text before applying.'
        }),
      ),
    ),
    script,
    row(
      button('Save narration', () =>
        job(async () => {
          const scene = requirePanel()
          setNarration(d.pages, scene.id, script.value)
          scene.narration = script.value
        }),
      ),
      select(
        'English voice',
        voice,
        ['slt', 'awb', 'rms', 'kal', 'kal16'].map((v) => [v, v]),
        (v) => (voice = v),
      ),
      button('Generate voice', () =>
        job(async (signal) => {
          if (!script.value.trim()) throw Error('Write a script first.')
          const audio = await local('voice', { voice }, signal, script.value)
          const t = await addFile(
            data,
            new File([audio], 'Narration ' + (data.tracks.length + 1) + '.wav', { type: 'audio/wav' }),
            'audio',
            d.position,
          )
          if (t && chosen) {
            t.panel = chosen.id
            setNarration(d.pages, chosen.id, script.value)
            chosen.narration = script.value
          }
          status.textContent = 'Voice added. Review it in Tracks.'
        }),
      ),
    ),
    el('h3', 'Speech and lyrics'),
    row(
      select(
        'Recording',
        recording?.id ?? '',
        tracks.map((t) => [t.id, data.library.get(t.assetId)!.file.name]),
        (id) => (recording = tracks.find((t) => t.id === id)!),
      ),
      field('Language', lang),
      check('Word cues', words, (v) => (words = v)),
    ),
    row(
      button('Transcribe', () => timing(false)),
      button('Align script', () => timing(true)),
      button('Match voices to panels', () =>
        job(async (signal) => {
          const pool = panels.filter(
            (p) => p.narration && !tracks.some((t) => t.locked && t.panel === p.id),
          )
          let count = 0
          for (const t of tracks.filter((t) => !t.locked)) {
            if (!pool.length) break
            status.textContent = 'Listening to ' + data.library.get(t.assetId)!.file.name
            const spoken = new Set(
              (await read(t, signal))
                .map((w) => w.text)
                .join(' ')
                .toLowerCase()
                .match(/[\p{L}\p{N}]+/gu) ?? [],
            )
            const scores = pool.map((p) => {
              const set = new Set(p.narration.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
              return (
                (2 * [...set].filter((w) => spoken.has(w)).length) / Math.max(1, set.size + spoken.size)
              )
            })
            const best = Math.max(...scores)
            if (best >= 0.35 && scores.filter((n) => n === best).length === 1) {
              t.panel = pool.splice(scores.indexOf(best), 1)[0].id
              count++
            }
          }
          status.textContent = count + ' speech matches suggested. Review destinations in Tracks.'
        }),
      ),
    ),
    el(
      'p',
      'Stereo split approximates vocals from the center and backing from the sides. It also keeps centered instruments. The model from Extensions is much cleaner. All of them process the original recording.',
    ),
    select(
      'Method',
      separation,
      [
        ['stems', 'Model from Extensions'],
        ['stereo', 'Stereo mid/side'],
        ['separate', 'Your own Demucs folder'],
      ],
      (v) => (separation = v),
    ),
    row(
      ...[true, false].map((vocals) =>
        button(vocals ? 'Extract vocals' : 'Extract backing', () =>
          job(async (signal) => {
            const t = requireAudio(),
              file = data.library.get(t.assetId)!.file
            let bytes = await local(separation, { vocals }, signal, file)
            const flac = separation === 'stems'
            if (flac) bytes = (await unzip(bytes)).get(vocals ? 'voice.flac' : 'backing.flac') ?? new Blob()
            const stem = await addFile(
              data,
              new File([bytes], (vocals ? 'Vocals' : 'Backing') + (flac ? '.flac' : '.wav'), { type: flac ? 'audio/flac' : 'audio/wav' }),
              'audio',
              t.start,
            )
            if (stem) stem.gain = 0
            status.textContent = 'Muted stem added. Adjust the mix in Tracks.'
          }),
        ),
      ),
    ),
  )
}
