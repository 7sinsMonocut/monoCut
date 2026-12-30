// The whole way from a picture to a finished video, as a person would click it. Only with --check.
ipc.postMessage('stage:the script runs')
addEventListener('error', (e) => ipc.postMessage('stage:' + e.message))
addEventListener('load', async () => {
  ipc.postMessage('stage:the page is loaded')
  const out = { system: MonoCutDesktop.system, engine: navigator.userAgent, secure: isSecureContext }
  const wait = async (what, find, ms = 60000) => {
    ipc.postMessage('stage:waiting for ' + what)
    for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) {
      const got = find()
      if (got) return got
    }
    throw Error('No ' + what + '. ' + [...document.querySelectorAll('[role=alert]')].map((e) => e.textContent).join(' '))
  }
  const press = async (name) => (await wait('button ' + name, () => [...document.querySelectorAll('button')].find((b) => !b.disabled && b.offsetWidth && b.innerText.trim() === name))).click()
  const errors = []
  addEventListener('error', (e) => errors.push(e.message))
  try {
    out.webgl2 = !!document.createElement('canvas').getContext('webgl2')
    out.storage = !!(await navigator.storage?.getDirectory?.().catch(() => 0))
    out.indexedDB = await new Promise((r) => { const q = indexedDB.open('check'); q.onsuccess = () => r(true); q.onerror = () => r(false) })
    out.microphone = !!navigator.mediaDevices?.getUserMedia
    out.screen = !!navigator.mediaDevices?.getDisplayMedia
    out.encodes = {}
    for (const [name, codec] of Object.entries({ h264: 'avc1.640028', h265: 'hvc1.1.6.L120.B0', vp9: 'vp09.00.40.08', av1: 'av01.0.08M.08' }))
      out.encodes[name] = !!(await globalThis.VideoEncoder?.isConfigSupported({ codec, width: 1280, height: 720, framerate: 30, bitrate: 4e6 }).catch(() => 0))?.supported
    await press('Create project')
    const canvas = document.createElement('canvas')
    canvas.width = 640
    canvas.height = 360
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#d03020'
    ctx.fillRect(0, 0, 640, 360)
    const picture = await new Promise((r) => canvas.toBlob(r, 'image/png')), files = new DataTransfer()
    files.items.add(new File([picture], 'red.png', { type: 'image/png' }))
    const input = await wait('file field', () => document.querySelector('input[type=file][accept^="video/"]'))
    input.files = files.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
    await wait('clip', () => document.querySelector('.clip'))
    await new Promise((r) => setTimeout(r, 1500))
    const monitor = document.querySelector('#monitor')
    out.preview = [...monitor.getContext('2d').getImageData(monitor.width >> 1, monitor.height >> 1, 1, 1).data].slice(0, 3)
    // Every kind of video that is offered. The desktop program writes some of them itself, the others are downloads.
    const movie = async (kind) => {
      await press('Export')
      const format = await wait('format', () => [...document.querySelectorAll('[role=dialog] select')].find((s) => [...s.options].some((o) => o.value === 'mp4')))
      const kinds = [...format.options].map((o) => o.value)
      kind ??= out.encodes.h264 || kinds.includes('hevc') ? 'mp4' : 'webm'
      format.value = kind
      format.dispatchEvent(new Event('change', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 300))
      const began = Date.now()
      await press('Start export')
      const end = await wait('finished video', () => document.querySelector('[role=dialog] a[download]') ?? [...document.querySelectorAll('[role=dialog] button')].find((b) => b.innerText === 'Show in folder'), 120000)
      const got = { kind, seconds: (Date.now() - began) / 1000, native: !end.download }
      if (end.download) {
        const saved = new Promise((r) => addEventListener('monocut-written', (e) => r(e.detail), { once: true }))
        end.click()
        Object.assign(got, await Promise.race([saved, new Promise((r) => setTimeout(() => r({ name: 'not saved' }), 20000))]))
      } else {
        got.name = document.querySelector('[role=dialog] [role=status]').innerText
        got.ok = true
        document.querySelector('[role=dialog] [title=Close], [role=dialog] [aria-label=Close]').click()
      }
      out.movies.push(got)
      return kinds
    }
    out.movies = []
    for (const kind of (await movie()).filter((k) => ['hevc', 'prores', 'dnxhr'].includes(k))) await movie(kind)
    // Ctrl+S: the second time goes into the same file, without a question.
    out.project = []
    for (let i = 0; i < 2; i++) {
      const written = new Promise((r) => addEventListener('monocut-written', (e) => r(e.detail.name), { once: true }))
      await new Promise((r) => setTimeout(r, 700))
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 's', code: 'KeyS', ctrlKey: true, bubbles: true }))
      out.project.push(await Promise.race([written, new Promise((r) => setTimeout(() => r('not saved ' + document.querySelector('[role=dialog]')?.innerText), 20000))]))
    }
    // Where the AI tools are set up, a job goes through the program to the scripts and back.
    if ((await (await fetch('/tools')).json()).ready) {
      const body = new Uint8Array(3 << 20).fill(120)
      body.set(new TextEncoder().encode('{"script":"a"}\n'))
      const got = await fetch('/local/extensions-state?job=check-1', { method: 'POST', body })
      out.tools = got.ok ? (await got.json()).extensions.length : await got.text()
    }
    out.ok = !(typeof out.tools === 'string') && out.movies.every((m) => m.ok) && out.preview[0] > 180 && out.preview[1] < 90 && /\.monocut$/.test(out.project[0]) && out.project[0] === out.project[1]
  } catch (e) {
    out.error = String(e?.message ?? e)
  }
  if (errors.length) out.errors = errors
  ipc.postMessage('check:' + JSON.stringify(out))
})
