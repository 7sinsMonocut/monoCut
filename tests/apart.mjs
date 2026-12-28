// Settings file, extensions, background removal and movement with the music, through Local Tools with a stand-in model.
import { run, assert, ffmpeg, probe } from './helper.mjs'
import { execFileSync, spawn } from 'node:child_process'
import { mkdtemp, mkdir, writeFile, readFile, rm, chmod } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const home = await mkdtemp(join(tmpdir(), 'monocut-home-')), base = join(home, '.monocut')
const known = JSON.parse(execFileSync('python3', ['-c', 'import sys, json; sys.path.insert(0, "companion"); import ai, cutout; print(json.dumps({"packages": " ".join(ai.PACKAGES), "code": list(cutout.CODE)}))'], { encoding: 'utf8' }))
const put = async (name, text) => (await mkdir(join(base, name, '..'), { recursive: true }), writeFile(join(base, name), text))
await put('ai/env/ready', '')
await put('ai/env/packages', known.packages)
for (const name of known.code) await put('ai/birefnet/' + name, '')
// The left half is background, the right half is the subject.
await put('ai/env/bin/python', `#!/usr/bin/env python3
import json, os, subprocess, time
o = json.load(open('cutout.json'))
def ff(*a): subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', *a], check=True)
json.dump({'text': 'Finding the subject', 'share': 0.5}, open(os.environ['MONOCUT_PROGRESS'], 'w'))
time.sleep(1.2)
half = "geq=lum='if(lt(X,W/2),16,235)':cb=128:cr=128"
if o['video']:
    ff('-f', 'lavfi', '-i', 'color=black:s=320x180:r=24:d=%f' % o['length'], '-vf', half, '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuv420p', 'mask.webm')
else:
    ff('-i', 'input', '-vf', "format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='if(lt(X,W/2),0,255)'", '-frames:v', '1', 'subject.png')
    ff('-i', 'input', '-vf', 'drawbox=c=blue:t=fill', '-frames:v', '1', 'background.png')
`)
await chmod(join(base, 'ai/env/bin/python'), 0o755)
await put('weights.bin', '')
await put('extensions/mine.json', JSON.stringify({ id: 'my-cutter', kind: 'cutout', engine: 'birefnet', name: 'My cutter', license: 'MIT', about: 'A stand-in.', needs: { memory: 1, processor: true }, rank: 99, files: [{ to: 'model.bin', path: join(base, 'weights.bin') }], options: { weights: 'model.bin' } }))
await put('extensions/broken.json', '{"id": "Broken!"}')
await put('settings.json', '{\n  // I like it gray\n  "interface.colors": "mono",\n}\n')
const file = () => readFile(join(base, 'settings.json'), 'utf8')

const server = spawn('python3', ['companion/start.py'], { env: { ...process.env, HOME: home, BROWSER: 'true' }, stdio: ['ignore', 'pipe', 'ignore'] })
try {
  await new Promise((ok, bad) => (server.stdout.once('data', ok), server.once('exit', () => bad(Error('Local Tools did not start')))))
  const { origin, token } = JSON.parse(await readFile(join(base, 'session.json'), 'utf8'))
  await run(async (t, page, dir) => {
    const accent = () => page.evaluate(() => getComputedStyle(document.querySelector('main')).getPropertyValue('--accent').trim())
    const near = (a, b, d = 40) => a.every((v, i) => Math.abs(v - b[i]) <= d)
    await page.goto(`${origin}/#local=${token}`)
    await t.click('Create project')
    await page.waitForFunction(() => getComputedStyle(document.querySelector('main')).getPropertyValue('--accent').trim() === '#e7e7e7')
    // The editor and the file stay the same, and the comment survives.
    await t.click('Loop playback')
    await page.waitForTimeout(400)
    assert.match(await file(), /I like it gray\n\s+"interface.colors": "mono",\n\s+"playback.loop": true/)
    await t.click('Settings')
    await page.locator('.setting', { hasText: 'interface.colors' }).getByRole('button', { name: 'Reset' }).click()
    await page.waitForFunction(() => getComputedStyle(document.querySelector('main')).getPropertyValue('--accent').trim() !== '#e7e7e7')
    assert.doesNotMatch(await file(), /mono"/)
    await t.click('Edit as JSON')
    const text = page.getByLabel('Settings as JSON')
    await text.fill('{ "playback.loop": tru }')
    await t.click('Save the settings')
    assert.match(await page.locator('dialog .problem').innerText(), /not valid JSON/)
    await text.fill('{ "playback.loop": false, /* mine */ "models.cutout": "my-cutter", "no.such": 1 }')
    await t.click('Save the settings')
    assert.match(await page.locator('dialog .warning').innerText(), /do nothing: no\.such/)
    assert.equal(await page.locator('main button[aria-label="Loop playback"]').getAttribute('aria-pressed'), 'false')
    await page.keyboard.press('Escape')

    await t.click('Extensions')
    const mine = page.locator('.ext', { hasText: 'My cutter' })
    await mine.waitFor()
    assert.match(await mine.innerText(), /In use/)
    assert.match(await page.locator('.ext-list').innerText(), /broken\.json/)
    await page.getByLabel('Search extensions').fill('polar')
    assert.equal(await mine.count(), 0)
    assert.ok(await page.locator('.ext', { hasText: 'PolarFormer' }).count())

    // A picture: the subject becomes a layer in the same place, the background stays below it.
    await t.add(t.image('red', '0xc02020'), 1)
    await t.click('Tools')
    const tool = (name) => page.locator('.tool-row', { hasText: name }).click()
    await page.locator('.clip').click()
    await tool('Remove the background')
    await t.click('Remove it')
    await page.getByText('Finding the subject').waitFor()
    await page.locator('dialog').first().waitFor({ state: 'detached' })
    // The layer follows once its pictures are read.
    await page.locator('.mt-bar', { hasText: 'Subject' }).first().waitFor()
    assert.equal(await page.locator('.mt-bar', { hasText: 'Subject' }).count(), 1)
    await t.seek(1000)
    await page.waitForTimeout(500)
    assert.ok(near(await t.color(0.2), [0, 0, 254]), 'background: ' + (await t.color(0.2)))
    assert.ok(near(await t.color(0.8), [192, 32, 32]), 'subject: ' + (await t.color(0.8)))
    assert.equal(await page.getByLabel('Start seconds').inputValue(), '0.000')
    // It can be moved apart from its background.
    await t.set('Position X value', 90)
    assert.ok(near(await t.color(0.7), [0, 0, 254]), 'moved away: ' + (await t.color(0.7)))
    await t.set('Position X value', 50)

    // A video gets a mask that plays along, in the preview and in the finished file.
    await page.locator('.mt-bar', { hasText: 'Subject' }).click()
    await page.keyboard.press('Delete')
    await t.add(t.video('green', '0x20a020', { d: 3 }), 2)
    await page.locator('.clip').nth(1).click()
    await tool('Remove the background')
    await page.locator('dialog').getByLabel(/Keep the whole video/).uncheck()
    await t.click('Remove it')
    await page.locator('dialog').first().waitFor({ state: 'detached' })
    await t.seek(6500)
    await page.waitForTimeout(900)
    assert.ok(near(await t.color(0.2), [0, 0, 0]), 'cut away: ' + (await t.color(0.2)))
    assert.ok(near(await t.color(0.8), [32, 160, 32]), 'kept: ' + (await t.color(0.8)))
    assert.equal(await page.getByText('could not be autosaved').count(), 0)

    // Movement with the bass: keys for size and position, stronger on the beat than before the song.
    const song = join(dir, 'kick.wav')
    ffmpeg('-f', 'lavfi', '-i', "aevalsrc='0.8*sin(2*PI*60*t)*exp(-12*mod(t,0.5))':d=5:s=48000", song)
    await t.click('Audio')
    const [pick] = await Promise.all([page.waitForEvent('filechooser'), t.click('Import music or sound')])
    await t.seek(0)
    await pick.setFiles(song)
    await page.locator('.mt-sound .mt-bar').first().waitFor()
    await page.locator('.clip').first().click()
    await t.click('Move with the music…')
    await page.getByLabel('3D glasses colors').fill('100')
    await t.click('Make it move')
    await page.getByText('It now moves with the music').waitFor()
    const seen = new Set()
    for (const ms of [1005, 1060, 1120, 1200, 1300, 1450]) {
      await t.seek(ms)
      await page.waitForTimeout(80)
      seen.add(await page.getByLabel('Scale value').inputValue())
    }
    const sizes = [...seen].map(Number)
    assert.ok(Math.max(...sizes) - Math.min(...sizes) > 0.5 && Math.max(...sizes) <= 100, 'shrinks with the beat: ' + sizes)

    const movie = await t.export('webm')
    assert.ok(Math.abs(Number(probe(movie).format.duration) - 8) < 0.2)
    assert.ok(near(t.pixel(movie, 6.5, '20:20:40:80'), [0, 0, 0]) && near(t.pixel(movie, 6.5, 'iw/8:ih/4:iw*0.8:ih/2'), [32, 160, 32]), 'the mask is in the file')
    // Kept after a restart.
    await page.waitForTimeout(1500)
    await page.reload()
    await page.getByText('Untitled project').first().click()
    await page.locator('.clip').first().waitFor()
    await t.seek(6500)
    await page.waitForTimeout(1200)
    assert.ok(near(await t.color(0.2), [0, 0, 0]) && near(await t.color(0.8), [32, 160, 32]), 'reopened')

    // The song builder with the character on its own layer.
    await t.click('Tools')
    await tool('Music video')
    const choose = async (label, f) => {
      const [c] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: label }).click()])
      await c.setFiles(f)
    }
    await choose(/Choose a song/, song)
    await choose(/Choose a picture/, join(dir, 'red.png'))
    await page.locator('dialog label', { hasText: 'Layout' }).locator('select').selectOption('skyline')
    await page.getByLabel('Character and background apart').check()
    await t.click('Build the music video')
    await page.locator('dialog').first().waitFor({ state: 'detached', timeout: 25000 })
    assert.equal(await page.locator('.mt-bar', { hasText: 'Character' }).count(), 1)
    await t.seek(1500)
    await page.waitForTimeout(700)
    assert.ok(near(await t.color(0.2, 0.35), [0, 0, 254]) && near(await t.color(0.8, 0.35), [192, 32, 32]), 'two layers: ' + (await t.color(0.2, 0.35)) + ' ' + (await t.color(0.8, 0.35)))
    assert.equal(await page.getByText('could not be autosaved').count(), 0)
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })
    console.log('Settings file with comments, extensions, cut-out picture and video, movement with the bass, character layer')
  }, { start: false, network: true })
} finally {
  server.kill('SIGTERM')
  await rm(home, { recursive: true, force: true })
}
