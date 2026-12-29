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
    lines = json.load(open('input'))
    for i, text in enumerate(lines):
        subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=f=300:r=24000:d=' + str(len(text.split()) / 2), 'line.wav'], check=True)
        out.write('line.wav', str(i))
    out.writestr('doubtful.json', '[1]' if len(lines) > 1 else '[]')
`)
await chmod(join(home, '.monocut/voice/env/bin/python'), 0o755)
// A stand-in composer: each take is a tone, and what it was asked is written beside it.
const parts = JSON.parse(execFileSync('python3', ['-c', 'import sys, json; sys.path.insert(0, "companion"); import compose; print(json.dumps({"files": compose.names(), "commit": compose.COMMIT}))'], { encoding: 'utf8' }))
for (const name of [...parts.files.map((f) => 'models/' + f), 'source/' + parts.commit, 'env/ready', 'env/bin/python']) {
  const file = join(home, '.monocut/song', name)
  await mkdir(join(file, '..'), { recursive: true })
  await writeFile(file, name !== 'env/bin/python' ? '' : `#!/usr/bin/env python3
import json, os, subprocess, zipfile
o = json.load(open('options'))
if o['mode'] == 'score': o['count'] = len(o['scenes']) - (len(o['scenes']) > 1)
open(os.path.expanduser('~/asked.jsonl'), 'a').write(json.dumps({**o, 'heard': os.path.exists('original.wav')}) + '\\n')
if o['mode'] == 'read':
    json.dump({'words': [{'text': w, 'start': 1000 + 400 * i, 'end': 1300 + 400 * i} for i, w in enumerate('A lamp in every window'.split())], 'language': 'en'}, open('result.json', 'w'))
elif o['mode'] == 'idea':
    json.dump({'style': 'warm keys', 'lyrics': '[Verse 1]\\nA lamp in every window', 'tempo': 84, 'key': 'G major', 'seconds': 6, 'language': 'en', 'instrumental': False}, open('result.json', 'w'))
else:
    with zipfile.ZipFile('result.zip', 'w') as out:
        for i in range(o['count']):
            subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=f=%d:r=48000:d=6' % (300 + 100 * i), 'take.flac'], check=True)
            out.write('take.flac', '%d.flac' % i)
        out.writestr('song.json', json.dumps([{'seed': i, 'tempo': 84, 'key': 'G major', 'timed': '[00:01.00][Verse 1]\\n[00:02.00]A lamp in every window\\n[00:04.00]A star', 'words': [{'text': w, 'start': 1500 + 300 * k, 'end': 1750 + 300 * k} for k, w in enumerate('A lamp in every window A star'.split())]} for i in range(o['count'])]))
`)
}
await chmod(join(home, '.monocut/song/env/bin/python'), 0o755)
// A job ends, with a reason, when the computer is nearly out of memory. Here every amount counts as too little.
if (process.platform === 'linux') assert.match(execFileSync('python3', ['-c', `import subprocess, sys, time
sys.path.insert(0, "companion")
import start
start.least_memory = lambda: 2
job = subprocess.Popen(["sleep", "30"], start_new_session=True)
try: start.watch(job, 20)
except ValueError as e: print(e, "| ended", job.wait(timeout=5) != 0)`], { encoding: 'utf8' }), /almost out of memory.*ended True/)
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
    await t.pick(() => t.click('Add pages or a CBZ'), file)
    await page.waitForFunction(() => document.querySelectorAll('.page-edit .box').length === 2)
    await t.click('Next: script')
    await page.getByLabel('Answer from the AI').fill(JSON.stringify({ narration: { chapter: 'One', problems: [], panels: { '001_001_01': 'A small thing happens first.', '001_001_02': 'Then a large thing follows it.' } } }))
    await t.click('Check the answer')
    await t.click('Next: voice')
    // A cloned voice: saved only with consent, then it reads both lines.
    const recording = join(dir, 'me.wav')
    ffmpeg('-f', 'lavfi', '-i', 'sine=f=200:d=8', recording)
    await t.click('Add a voice')
    await t.pick(() => t.click('Choose a recording'), recording)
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
    // Only the marked line is read again, and its mark goes away.
    await t.click('Read marked lines again')
    await page.waitForFunction(() => document.querySelectorAll('.panel-line audio').length === 2 && !document.querySelector('.recap')?.innerText.includes('listen to this one'))
    assert.equal(await page.getByRole('button', { name: 'Read marked lines again' }).count(), 0)
    assert.equal(await page.getByRole('button', { name: 'Read again', exact: true }).count(), 2)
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
    // Song maker: an idea fills the form, two takes come back, and one goes to the music video builder with its times.
    const asked = async () => (await readFile(join(home, 'asked.jsonl'), 'utf8')).trim().split('\n').map((l) => JSON.parse(l))
    await page.locator('.shelf-tabs').getByText('Tools').click()
    await page.locator('.tool-row', { hasText: 'Song maker' }).click()
    await page.getByLabel('What is the song about?').fill('Lanterns')
    await t.click('Write it for me')
    await page.waitForFunction(() => /A lamp/.test([...document.querySelectorAll('label.tall')].find((l) => /^Lyrics/.test(l.textContent)).querySelector('textarea').value))
    // Another AI can answer instead, with words around the JSON.
    await page.getByLabel('Answer from the AI').fill('Here you go: {"title": "Lamps", "style": "soft piano", "lyrics": "[Verse 1]\\nA lamp in every window\\nA star", "tempo": 90}  Enjoy!')
    assert.equal(await page.getByLabel('Tempo in BPM (0 is free)').inputValue(), '90')
    assert.equal(await page.getByLabel('Takes').inputValue(), '2')
    await page.getByLabel('Takes').fill('2')
    await page.getByLabel('Takes').press('Tab')
    await t.click('Make the song')
    await page.locator('.take').nth(1).waitFor()
    const [, song] = await asked()
    assert.deepEqual([song.mode, song.style, song.count, song.tempo], ['song', 'soft piano', 2, 90])
    // The remake is told the calm words only, and keeps as much of the melody as asked.
    await t.click('Remake a song')
    await t.pick(() => t.click('1. Choose a song'), recording)
    await t.click('Listen for the words')
    await page.waitForFunction(() => /A lamp/.test([...document.querySelectorAll('label.tall')].find((l) => /^2\./.test(l.textContent)).querySelector('textarea').value))
    // The short version needs a chorus. It is sent as parts of the original, with words for each time.
    const words2 = page.getByLabel('2. Words of the song')
    await words2.fill('[Verse 1 - Screamed]\nA lamp in every window')
    await t.click('Remake the song')
    assert.match(await page.locator('.problem').innerText(), /No chorus was found/)
    await words2.fill('[Chorus - Screamed]\nA lamp in every window')
    await t.click('Remake the song')
    await page.locator('.take').nth(3).waitFor()
    const short = (await asked()).at(-1)
    assert.deepEqual([short.soft, short.parts.length, short.pace], [true, 17, 0.97])
    // Bare, full, a break without the singer, and low at the end.
    assert.deepEqual([0, 4, 12, 16].map((i) => short.parts[i]), [{ start: 800, end: 5400, band: false }, { start: 800, end: 5400 }, { start: 800, end: 5400, voice: false }, { start: 800, end: 5400, band: false, low: true }])
    assert.equal(short.lyrics.match(/A lamp in every window/g).length, 16)
    await page.getByLabel('Short version: only the chorus').uncheck()
    await words2.fill('[Verse 1 - Screamed]\nA lamp in every window')
    if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/remake.png' })
    await t.click('Remake the song')
    await page.locator('.take').nth(5).waitFor()
    const last2 = (await asked()).at(-1)
    assert.equal(last2.parts, undefined)
    assert.deepEqual([last2.mode, last2.keep, last2.heard, last2.lyrics], ['remake', 0.9, true, '[Verse 1]\nA lamp in every window'])
    assert.match(last2.style, /singing softly/)
    assert.match(await page.locator('.take').first().innerText(), /100 % of the words are clear/)
    if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/takes.png' })
    await page.locator('.take').first().getByRole('button', { name: 'Make a music video' }).click()
    // The remake has one line, timed by what was heard in the take rather than by the model.
    await page.getByText('1 line is timed.').waitFor()
    assert.equal(await page.getByLabel('Lyrics').inputValue(), 'A lamp in every window')
    assert.equal(await page.locator('dialog label', { hasText: 'Sound' }).first().locator('select').inputValue(), 'tape')
    await t.click('Build the music video')
    await page.locator('dialog').first().waitFor({ state: 'hidden', timeout: 25000 })
    assert.match(await t.clock(), /00:06\.0\d$/)
    assert.match((await page.locator('.mt-bar-text').allInnerTexts()).join('|'), /A lamp in every window/)
    console.log('Song idea, pasted answer, takes, calm remake and its music video')
    // Every scene of the video gets a piece of its own from the song model, all made in one go.
    await page.locator('.shelf-tabs').getByText('Tools').click()
    await page.locator('.tool-row', { hasText: 'Music for every scene' }).click()
    await page.getByLabel('Answer from the AI').fill('{"scenes": [{"at": 0, "name": "Lamps", "mood": "sad", "style": "lonely harp", "tempo": 60, "join": "soft"}]}')
    await page.getByLabel('Music of scene 1').waitFor()
    await page.waitForTimeout(400)
    await t.click('Add the music')
    await page.getByText('Music for 1 scene added').waitFor({ timeout: 25000 })
    const score = (await asked()).at(-1)
    assert.deepEqual([score.mode, score.scenes.length, score.scenes[0].tempo, score.scenes[0].seconds], ['score', 1, 60, 10])
    assert.match(score.scenes[0].style, /^lonely harp, instrumental/)
    // When the card runs out of memory, the finished pieces stay and only the others are made again.
    // Scenes begin with a caption, and this video has only one.
    const said = page.locator('.mt-bar-text', { hasText: 'A lamp in every window' })
    while (await said.count()) {
      await said.first().click()
      await page.keyboard.press('Delete')
      await page.waitForTimeout(200)
    }
    await page.locator('.tool-row', { hasText: 'Music for every scene' }).click()
    await page.getByLabel('Answer from the AI').fill('{"scenes": [{"at": 0, "name": "One", "mood": "sad", "style": "slow cello", "tempo": 60}, {"at": 3, "name": "Two", "mood": "happy", "style": "quick banjo", "tempo": 120}]}')
    await page.getByLabel('Music of scene 2').waitFor()
    await page.waitForTimeout(400)
    await t.click('Add the music')
    await page.getByText('1 of 2 pieces are ready').first().waitFor({ timeout: 25000 })
    await t.click('Add the music')
    await page.getByText('Music for 2 scenes added').waitFor({ timeout: 25000 })
    const rest = (await asked()).at(-1)
    assert.deepEqual(rest.scenes.map((s) => s.style.split(',')[0]), ['quick banjo'])
    console.log('Music for a scene from the song model')
    console.log('Page, token, cloned voice, enlarged panel, still framing without captions')
  }, { start: false, network: true })
} finally {
  // SIGINT is ignored by programs started from a background shell.
  server.kill('SIGTERM')
  await rm(home, { recursive: true, force: true })
}
