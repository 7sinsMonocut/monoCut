// Pictures from words, songs taken apart and frames in between, through Local Tools with stand-in models.
import { run, assert, ffmpeg, probe } from './helper.mjs'
import { execFileSync, spawn } from 'node:child_process'
import { mkdtemp, mkdir, writeFile, readFile, rm, chmod } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const home = await mkdtemp(join(tmpdir(), 'monocut-home-')), base = join(home, '.monocut')
const known = JSON.parse(execFileSync('python3', ['-c', 'import sys, json; sys.path.insert(0, "companion"); import ai, stems; print(json.dumps({"packages": " ".join(ai.PACKAGES), "commit": stems.COMMIT}))'], { encoding: 'utf8' }))
const put = async (name, text) => (await mkdir(join(base, name, '..'), { recursive: true }), writeFile(join(base, name), text))
await put('ai/env/ready', '')
await put('ai/env/packages', known.packages)
await put('ai/roformer/' + known.commit, '')
await put('ai/env/bin/python', `#!/usr/bin/env python3
import json, os, subprocess
def ff(*a): subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', *a], check=True)
if os.path.exists('images.json'):
    o = json.load(open('images.json'))
    open(os.path.expanduser('~/asked.jsonl'), 'a').write(json.dumps({k: o[k] for k in ('prompt', 'width', 'height', 'count', 'change', 'graphics')}) + '\\n')
    for i in range(o['count']):
        if o['change']: ff('-i', 'input', '-vf', 'negate', '-frames:v', '1', 'picture%d.png' % i)
        else: ff('-f', 'lavfi', '-i', 'color=%s:s=%dx%d' % (['0xc02020', '0x2020c0'][i], o['width'], o['height']), '-frames:v', '1', 'picture%d.png' % i)
elif os.path.exists('smooth.json'):
    o = json.load(open('smooth.json'))
    open(os.path.expanduser('~/smooth.jsonl'), 'a').write(json.dumps(o) + '\\n')
    # Turned to blue, so the test can tell that this file is shown.
    ff('-ss', str(o['start']), '-t', str(o['length']), '-i', 'input', '-vf', 'fps=%d,lutrgb=r=0:b=255' % (10 * o['times']), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-an', 'smooth.mp4')
else:
    o = json.load(open('stems.json'))
    for name, wave in (('voice', 'highpass=f=1000'), ('backing', 'lowpass=f=300'), ('drums', 'volume=0.1'), ('bass', 'lowpass=f=300'), ('other', 'volume=0.1')):
        ff('-i', 'mix.wav', '-af', ','.join([wave] * 4), '-c:a', 'flac', '-sample_fmt', 's16', o['folder'] + '/' + name + '.flac')
`)
await chmod(join(base, 'ai/env/bin/python'), 0o755)
await put('weights.bin', '')
const own = (id, kind, engine, name, options) => put(`extensions/${id}.json`, JSON.stringify({ id, kind, engine, name, license: 'MIT', about: 'A stand-in.', needs: { memory: 1, processor: true }, rank: 99, files: [{ to: 'model.bin', path: join(base, 'weights.bin') }], options: { weights: 'model.bin', ...options } }))
await own('painter', 'images', 'diffusers', 'Painter', { change: true })
await own('between', 'motion', 'rife', 'Between', {})
await own('splitter', 'stems', 'roformer', 'Splitter', { parts: ['voice', 'drums', 'bass', 'other'] })

const server = spawn('python3', ['companion/start.py'], { env: { ...process.env, HOME: home, BROWSER: 'true' }, stdio: ['ignore', 'pipe', 'ignore'] })
try {
  await new Promise((ok, bad) => (server.stdout.once('data', ok), server.once('exit', () => bad(Error('Local Tools did not start')))))
  const { origin, token } = JSON.parse(await readFile(join(base, 'session.json'), 'utf8'))
  await run(async (t, page, dir) => {
    const near = (a, b, d = 12) => a.every((v, i) => Math.abs(v - b[i]) <= d)
    const tool = async (name) => (await page.locator('.shelf-tabs').getByText('Tools').click(), page.locator('.tool-row', { hasText: name }).first().click())
    const asked = async () => (await readFile(join(home, 'asked.jsonl'), 'utf8')).trim().split('\n').map((l) => JSON.parse(l))
    await page.goto(`${origin}/#local=${token}`)
    await t.click('Create project')
    await tool('Make a picture')
    await t.click('Make the picture')
    assert.match(await page.locator('.problem').innerText(), /Describe the picture/)
    await page.getByLabel('Describe the picture').fill('A lamp in a window.')
    await t.click('Anime')
    await page.getByLabel('Pictures').fill('2')
    await page.getByLabel('Pictures').press('Tab')
    await t.click('Make the picture')
    await page.locator('.made img').nth(1).waitFor()
    const [first] = await asked()
    assert.match(first.prompt, /^A lamp in a window, anime illustration/)
    assert.deepEqual([first.width, first.height, first.count, first.change], [1344, 768, 2, false])
    await t.click('Add to the timeline')
    await page.locator('.clip').first().waitFor({ state: 'attached' })
    await page.keyboard.press('Escape')
    assert.ok(near(await t.color(), [192, 32, 32]), 'the first picture is on the timeline: ' + (await t.color()))

    // Changing the picture on the timeline keeps its shape and sends it along.
    await page.locator('.clip').first().click()
    await tool('Make a picture')
    await t.click('Change the selected picture')
    await page.getByLabel('Describe the picture').fill('Make it night')
    await page.getByLabel('Pictures').fill('1')
    await page.getByLabel('Pictures').press('Tab')
    await t.click('Change the picture')
    await page.locator('.made img').nth(2).waitFor()
    const last = (await asked()).at(-1)
    assert.deepEqual([last.change, last.width, last.height], [true, 1344, 768])
    await t.click('Add as a layer')
    await page.locator('.mt-bar', { hasText: 'Make it night' }).waitFor({ state: 'attached' })
    await page.keyboard.press('Escape')
    await t.set('Width value', 50)
    assert.ok(near(await t.color(), [63, 223, 223], 16), 'the changed picture lies on top: ' + (await t.color()))

    // A song: the parts take the place, trim and speed of the original.
    const song = join(dir, 'song.wav')
    ffmpeg('-f', 'lavfi', '-i', "aevalsrc='0.4*sin(2*PI*100*t)+0.4*sin(2*PI*4000*t)':d=4:s=48000", song)
    await page.locator('.shelf-tabs').getByText('Audio').click()
    const [pick] = await Promise.all([page.waitForEvent('filechooser'), t.click('Import music or sound')])
    await pick.setFiles(song)
    await page.locator('.mt-sound .mt-bar').first().click()
    await t.set('In seconds', 1)
    await t.click('Separate voice and instruments')
    await t.click('Separate')
    await page.locator('.mt-bar', { hasText: 'Voice' }).waitFor()
    assert.equal(await page.locator('.mt-sound .mt-bar').count(), 3)
    await page.locator('.mt-bar', { hasText: 'Voice' }).click()
    assert.equal(await page.getByLabel('In seconds').inputValue(), '1.000')
    const band = (wav, hz) => {
      const pcm = ffmpeg('-i', wav, '-ss', '0.5', '-t', '1', '-ac', '1', '-af', `bandpass=f=${hz}:width_type=q:w=4`, '-f', 's16le', '-')
      let e = 0
      for (let i = 0; i < pcm.length; i += 2) e += pcm.readInt16LE(i) ** 2
      return 10 * Math.log10(e / (pcm.length / 2) + 1e-9)
    }
    await page.getByRole('checkbox', { name: 'Mute' }).check()
    const quiet = await t.export('wav')
    assert.ok(band(quiet, 100) > band(quiet, 4000) + 25, 'only the instruments are left')
    await page.locator('.mt-bar', { hasText: 'Voice' }).click()
    await t.click('Separate voice and instruments')
    await page.getByLabel(/Drums, bass and the rest/).check()
    await t.click('Separate')
    await page.locator('.mt-bar', { hasText: 'Everything else' }).waitFor()
    assert.equal(await page.locator('.mt-sound .mt-bar').count(), 7)
    assert.equal(await page.getByText('could not be autosaved').count(), 0)

    // The song builder can ask for a picture.
    await tool('Music video')
    const [c] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: /Choose a song/ }).click()])
    await c.setFiles(song)
    await t.click('Make one with AI')
    await page.locator('.made').getByRole('button', { name: 'Use this one' }).first().click()
    await page.locator('dialog').getByText('Make it night.png').waitFor()
    await page.keyboard.press('Escape')

    // Slow motion: the model gets the part that is used, and its file takes the place of the clip.
    const clip = join(dir, 'red.mp4')
    ffmpeg('-f', 'lavfi', '-i', 'color=c=red:s=320x180:r=10:d=3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', clip)
    await page.reload()
    await t.click('Create project')
    await t.add([clip], 1)
    await page.locator('.clip').first().click()
    await t.set('In seconds', 1)
    await t.menu('Clip', 'Smooth slow motion')
    await t.click('50 %')
    await page.getByLabel('Made by').selectOption({ label: 'Between (follows the movement)' })
    await t.click('Apply')
    await page.locator('.toast', { hasText: 'Slow motion is smooth now' }).waitFor({ timeout: 40000 })
    const frames = JSON.parse(await readFile(join(home, 'smooth.jsonl'), 'utf8'))
    assert.deepEqual([frames.start, frames.length, frames.times, frames.drawn], [1, 2, 6, true])
    assert.match(await t.clock(), /00:04\.00$/)
    await t.seek(3000)
    assert.ok(near(await t.color(), [0, 0, 255], 16), 'the new frames are shown: ' + (await t.color()))
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })
    console.log('Pictures from words, changed pictures, voice and instruments apart, frames in between')
  }, { start: false, network: true })
} finally {
  server.kill('SIGTERM')
  await rm(home, { recursive: true, force: true })
}
