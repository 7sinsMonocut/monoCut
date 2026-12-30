// "Set up AI tools": what a browser says, and the whole way in the desktop program, played by a small server in front of the real scripts.
import { run, assert } from './helper.mjs'
import { spawn } from 'node:child_process'
import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer, request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

await run(async (t, page) => {
  await page.locator('.shelf-tabs').getByText('Extensions').click()
  await t.click('Set up AI tools…')
  await page.getByRole('link', { name: 'Get monoCut for your computer' }).waitFor()
  await page.keyboard.press('Escape')
  // Without the tools a job says where to get them.
  await page.keyboard.press('Control+k')
  await page.locator('.palette input').fill('Set up AI')
  await page.locator('.palette button', { hasText: 'Set up AI tools' }).first().click()
  await page.getByRole('dialog', { name: 'Set up AI tools' }).waitFor()
})

// The scripts wait on their input while they serve the desktop program. On Windows a program that shares it hangs at its start,
// so each one gets an input of its own. (native.py is only started by hand.)
for (const name of (await readdir('companion')).filter((n) => n.endsWith('.py') && n !== 'native.py')) {
  const text = await readFile('companion/' + name, 'utf8')
  for (const { index } of text.matchAll(/subprocess\.(Popen|run|call|check_output|check_call)\(/g)) {
    let end = text.indexOf('(', index), open = 0
    do open += { '(': 1, ')': -1 }[text[end]] ?? 0
    while (open && ++end < text.length)
    assert.match(text.slice(index, end), /\bstdin=/, `${name}: a program without an input of its own, line ${text.slice(0, index).split('\n').length}`)
  }
}

const home = await mkdtemp(join(tmpdir(), 'monocut-home-'))
await mkdir(join(home, '.monocut'))
const scripts = spawn('python3', ['companion/start.py', '--serve'], { env: { ...process.env, HOME: home }, stdio: ['pipe', 'pipe', 'inherit'] })
const { port, token } = JSON.parse(await new Promise((ok, bad) => (scripts.stdout.once('data', (d) => ok(String(d))), scripts.once('exit', () => bad(Error('The scripts did not start'))))))
let state = { ready: false, running: false, text: '', share: null, problem: '' }, tries = 0
const asked = []
const shell = createServer((q, a) => {
  const url = new URL(q.url, 'http://localhost'), say = (o) => (a.setHeader('Content-Type', 'application/json'), a.end(JSON.stringify(o)))
  if (url.pathname === '/tools/setup') {
    // The first try fails, as without a connection.
    tries++
    state = { ...state, running: true, text: 'Downloading the installer of Python', share: 0.4, problem: '' }
    setTimeout(() => (state = { ...state, running: false, ready: tries > 1, problem: tries > 1 ? '' : 'The download did not work.' }), 700)
  }
  if (url.pathname.startsWith('/tools')) return say(state)
  if (url.pathname.startsWith('/local/')) {
    asked.push(url.pathname.slice(7))
    const pass = request({ port, host: '127.0.0.1', path: url.pathname, method: 'POST', headers: { Host: '127.0.0.1:' + port, 'X-MonoCut': token, 'X-Job': url.searchParams.get('job') ?? '', 'Content-Length': q.headers['content-length'] ?? 0 } }, (r) => (a.writeHead(r.statusCode, { 'Content-Type': r.headers['content-type'] }), r.pipe(a)))
    return void q.pipe(pass)
  }
  if (url.pathname === '/open' || url.pathname === '/video') return say([])
  if (/icon/.test(url.pathname)) return a.writeHead(204).end()
  if (url.pathname !== '/') return a.writeHead(404).end()
  a.setHeader('Content-Type', 'text/html; charset=utf-8')
  void readFile('dist/index.html', 'utf8').then((html) => a.end(html.replace('<head>', `<head><script>window.ipc={postMessage(){}};window.MonoCutDesktop={version:'1',system:'linux',tools:${state.ready}}</script>`)))
})
await new Promise((r) => shell.listen(0, 'localhost', r))
try {
  await run(async (t, page) => {
    await page.goto(`http://localhost:${shell.address().port}/`)
    await t.click('Create project')
    await page.locator('.shelf-tabs').getByText('Extensions').click()
    await t.click('Set up AI tools…')
    await t.click('Set up')
    await page.getByText('Downloading the installer of Python, 40%').waitFor()
    await page.locator('.setup .problem', { hasText: 'did not work' }).waitFor()
    await t.click('Set up')
    await page.getByText('Which of them should monoCut install?').waitFor()
    assert.equal(await page.locator('.setup-row').count(), 10)
    assert.ok(await page.getByLabel(/Captions from speech/).isChecked())
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT.replace('.png', '-choose.png') })
    assert.match(await page.locator('.setup-sum').innerText(), /to download, with the software the models need\. \d+ GB is free/)
    for (const box of (await page.locator('.setup-row input:checked').all()).reverse()) await box.uncheck()
    assert.ok(await page.getByRole('button', { name: 'Install', exact: true }).last().isDisabled())
    assert.ok(asked.includes('media-setup') && asked.includes('settings'), asked.join())
    await t.click('Later')
    // Everything works at once, without a new start: the list, the tools, and the settings are a file now.
    await page.getByRole('button', { name: 'Install Whisper small' }).waitFor()
    await page.locator('.shelf-tabs').getByText('Tools').click()
    await page.locator('.tool-row', { hasText: 'Captions from speech' }).click()
    await page.getByText('Which of them should monoCut install?').waitFor()
    await t.click('Later')
    await page.locator('.tool-row', { hasText: 'Remove the background' }).waitFor()
    await page.keyboard.press('Control+,')
    await page.getByLabel('Search settings').fill('memory')
    await page.locator('.setting').first().waitFor()
    await page.keyboard.press('Escape')
    // The next start knows it from the beginning.
    await page.reload()
    await t.click('Create project')
    await page.locator('.shelf-tabs').getByText('Extensions').click()
    await page.getByRole('button', { name: 'Install Whisper small' }).waitFor()
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })
  }, { start: false, network: true })
  // The scripts go when the program goes.
  const gone = new Promise((r) => scripts.once('exit', r))
  scripts.stdin.end()
  await Promise.race([gone, new Promise((_, bad) => setTimeout(() => bad(Error('The scripts stayed')), 5000))])
} finally {
  scripts.kill()
  shell.close()
  shell.closeAllConnections()
  await rm(home, { recursive: true, force: true })
}
console.log('AI tools: guide in a browser, setup with a failed try, choice, everything ready without a new start')
