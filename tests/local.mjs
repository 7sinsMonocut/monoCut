// The editor opened through Local Tools: the page loads, jobs need the token, and the recap uses enlarged panels.
import { run, assert, ffmpeg, probe } from './helper.mjs'
import { execFileSync, spawn } from 'node:child_process'
import { mkdtemp, mkdir, writeFile, readFile, rm, chmod } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import http from 'node:http'

const home = await mkdtemp(join(tmpdir(), 'monocut-home-'))
// A stand-in enlarger: no model and no download, it only doubles each picture.
const env = join(home, '.monocut/upscale/env'), models = join(home, '.monocut/upscale/models')
await mkdir(join(env, 'bin'), { recursive: true })
await mkdir(models, { recursive: true })
await writeFile(join(env, 'ready'), '')
await writeFile(join(models, 'realesr-animevideov3.pth'), '')
await writeFile(join(env, 'bin/python'), `#!/usr/bin/env python3
import json, subprocess, zipfile
todo = json.load(open('options'))
with zipfile.ZipFile('input') as src, zipfile.ZipFile('result.zip', 'w') as out:
    for p in todo['pictures']:
        done = subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', '-', '-vf', 'scale=iw*2:-1,negate', '-f', 'image2pipe', '-c:v', 'mjpeg', '-q:v', '2', '-'], input=src.read(p['name']), capture_output=True, check=True)
        out.writestr(p['name'], done.stdout)
`)
await chmod(join(env, 'bin/python'), 0o755)
// A stand-in voice: it hums the length of each line at the pitch of the saved recording's presence.
const { files } = JSON.parse(execFileSync('python3', ['-c', 'import sys, json; sys.path.insert(0, "companion"); import clone; print(json.dumps({"files": list(clone.FILES)}))'], { encoding: 'utf8' }))
for (const name of files) {
  const file = join(home, '.monocut/voice/model', name)
  await mkdir(join(file, '..'), { recursive: true })
  await writeFile(file, '')
}
await mkdir(join(home, '.monocut/voice/env/bin'), { recursive: true })
await writeFile(join(home, '.monocut/voice/env/ready'), '')
await writeFile(join(home, '.monocut/voice/env/bin/python'), `#!/usr/bin/env python3
import json, os, subprocess, zipfile
name = json.load(open('options'))['name']
assert os.path.getsize(os.path.expanduser('~/.monocut/voice/voices/' + name + '/voice.wav')) > 100000
with zipfile.ZipFile('result.zip', 'w') as out:
    for i, text in enumerate(json.load(open('input'))):
        subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=f=300:r=24000:d=' + str(len(text.split()) / 2), 'line.wav'], check=True)
        out.write('line.wav', str(i))
    out.writestr('doubtful.json', '[1]')
`)
await chmod(join(home, '.monocut/voice/env/bin/python'), 0o755)
const server = spawn('python3', ['companion/start.py'], { env: { ...process.env, HOME: home, BROWSER: 'true' }, stdio: ['ignore', 'pipe', 'ignore'] })
try {
  await new Promise((ok, bad) => (server.stdout.once('data', ok), server.once('exit', () => bad(Error('Local Tools did not start')))))
  const { origin, token } = JSON.parse(await readFile(join(home, '.monocut/session.json'), 'utf8'))
  const status = (path, options) => fetch(origin + path, options).then((r) => r.status)
  assert.equal(await status('/'), 200, 'the page opens in a browser')
  assert.equal(await status('/session.json'), 404)
  assert.equal(await status('/local/upscale-state', { method: 'POST', body: '{}\n' }), 403, 'jobs need the token')
  // Another site's name for this address is refused.
  const other = await new Promise((ok) => http.get(origin, { headers: { Host: 'example.com' } }, (r) => (r.resume(), ok(r.statusCode))))
  assert.equal(other, 404)

  await run(async (t, page, dir) => {
    await page.goto(`${origin}/#local=${token}`)
    assert.equal(new URL(page.url()).hash, '', 'the token leaves the address bar')
    await t.click('Create project')
    await t.click('Manga recap')
    const file = join(dir, 'page.png')
    // One small red panel over one large green panel.
    ffmpeg('-f', 'lavfi', '-i', 'color=white:s=1000x1500', '-f', 'lavfi', '-i', 'color=0xc02020:s=300x220', '-f', 'lavfi', '-i', 'color=0x20a020:s=940x1150', '-filter_complex', '[0][1]overlay=350:30[a];[a][2]overlay=30:300', '-frames:v', '1', file)
    const [pick] = await Promise.all([page.waitForEvent('filechooser'), t.click('Add pages or a CBZ')])
    await pick.setFiles(file)
    await page.waitForFunction(() => document.querySelectorAll('.page-edit .box').length === 2)
    await t.click('Next: script')
    await page.getByLabel('Answer from the AI').fill(JSON.stringify({ narration: { chapter: 'One', problems: [], panels: { '001_001_01': 'A small thing happens first.', '001_001_02': 'Then a large thing follows it.' } } }))
    await t.click('Check the answer')
    await t.click('Next: voice')
    // A cloned voice: saved only with consent, then it reads both lines.
    const recording = join(dir, 'me.wav')
    ffmpeg('-f', 'lavfi', '-i', 'sine=f=200:d=8', recording)
    await t.click('Add a voice')
    const [sound] = await Promise.all([page.waitForEvent('filechooser'), t.click('Choose a recording')])
    await sound.setFiles(recording)
    await page.getByLabel('Name of the voice').fill('Test voice')
    await t.click('Save the voice')
    assert.match(await page.locator('.problem').innerText(), /Confirm/)
    await page.getByRole('checkbox', { name: /This is my voice/ }).check()
    await t.click('Save the voice')
    await page.waitForFunction(() => [...document.querySelectorAll('.recap select')].some((s) => s.value === 'my:Test voice'))
    await t.click('Read missing lines')
    await page.locator('.panel-line audio').nth(1).waitFor()
    assert.deepEqual((await page.locator('.panel-line small').allInnerTexts()).map(parseFloat), [2.5, 3])
    assert.match(await page.locator('.panel-line').nth(1).innerText(), /listen to this one/)
    await t.click('Next: video')
    await page.getByRole('button', { name: 'Get MangaJaNai' }).waitFor()
    await page.getByLabel('Sharpen small panels').selectOption('anime')
    await page.getByRole('checkbox', { name: 'Captions', exact: true }).uncheck()
    assert.equal(await page.locator('label', { hasText: /^Panels/ }).locator('select').inputValue(), 'still')
    await t.click('Build the video')
    await t.click('Open the timeline')
    assert.equal(await page.locator('.clip').count(), 2)
    assert.equal(await page.locator('.mt-bar-text').count(), 0, 'no captions')
    const movie = await t.export('webm'), total = Number(probe(movie).format.duration)
    // The stand-in also inverts, so an enlarged panel is easy to tell: red came back cyan, green stayed.
    const first = t.pixel(movie, 0.5), again = t.pixel(movie, 2.2), last = t.pixel(movie, total - 0.5)
    assert.ok(first[1] > first[0] + 80 && first[2] > first[0] + 80, 'the small panel is the enlarged one: ' + first)
    assert.ok(last[1] > last[0] + 80 && last[1] > last[2] + 80, 'the large panel is untouched: ' + last)
    assert.ok(first.every((v, i) => Math.abs(v - again[i]) < 4))
    assert.ok(t.peak(movie, 1) > 1000, 'the voice is in the video')
    console.log('Page, token, cloned voice, enlarged panel, still framing without captions')
  }, { start: false, network: true })
} finally {
  server.kill('SIGINT')
  await rm(home, { recursive: true, force: true })
}
