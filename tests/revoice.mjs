// Another voice for a recording: what is missing, a try, the pitch, own voice files, keeping the music, export. The model is a stand-in.
import { run, assert, ffmpeg } from './helper.mjs'
import { execFileSync, spawn } from 'node:child_process'
import { mkdtemp, mkdir, writeFile, readFile, rm, chmod, access } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const home = await mkdtemp(join(tmpdir(), 'monocut-home-')), base = join(home, '.monocut')
const known = JSON.parse(execFileSync('python3', ['-c', 'import sys, json; sys.path.insert(0, "companion"); import ai, stems; print(json.dumps({"packages": " ".join(ai.PACKAGES), "commit": stems.COMMIT}))'], { encoding: 'utf8' }))
const put = async (name, text) => (await mkdir(join(base, name, '..'), { recursive: true }), writeFile(join(base, name), text))
await put('ai/env/ready', '')
await put('ai/env/packages', known.packages)
await put('ai/roformer/' + known.commit, '')
await put('weights.bin', '')
await put('ai/env/bin/python', `#!/usr/bin/env python3
import json, os, shutil, subprocess, sys, time
def ff(*a): subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', *a], check=True)
if os.path.exists('revoice.json'):
    o = json.load(open('revoice.json'))
    open(os.path.expanduser('~/asked.jsonl'), 'a').write(json.dumps(o) + '\\n')
    if o['do'] == 'keep':
        if open(o['file'], 'rb').read() != b'a voice': sys.exit('This is not a voice file.')
        shutil.copy(o['file'], 'voice.safetensors')
    elif o['do'] == 'learn':
        # Stopping early keeps what is there.
        os.makedirs(o['place'], exist_ok=True)
        open(o['place'] + '/voice.safetensors', 'w').write('learned')
        json.dump({'high': 150}, open(o['place'] + '/about.json', 'w'))
        if o['rounds'] > 1000: time.sleep(60)
    else:
        # A high tone as loud as what was there, silent until the changed part begins.
        ff('-f', 'lavfi', '-i', 'sine=3000:r=48000:d=%s' % subprocess.check_output(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', o['sound']], text=True).strip(), '-af', 'adelay=%d' % (o['start'] * 1000), '-sample_fmt', 's16', 'voice.flac')
        json.dump({'key': 5 + o['key'], 'usual': 150}, open('about.json', 'w'))
else:
    o = json.load(open('stems.json'))
    for name in ('voice', 'backing'): ff('-i', 'mix.wav', '-c:a', 'flac', '-sample_fmt', 's16', o['folder'] + '/' + name + '.flac')
`)
await chmod(join(base, 'ai/env/bin/python'), 0o755)
const own = (id, kind, engine, files, options) => put(`extensions/${id}.json`, JSON.stringify({ id, kind, engine, name: 'My ' + id, license: 'MIT', about: 'A stand-in.', needs: { memory: 1, processor: true }, rank: 99, files: files.map((to) => ({ to, path: join(base, 'weights.bin') })), options }))

const server = spawn('python3', ['companion/start.py'], { env: { ...process.env, HOME: home, BROWSER: 'true' }, stdio: ['ignore', 'pipe', 'ignore'] })
try {
  await new Promise((ok, bad) => (server.stdout.once('data', ok), server.once('exit', () => bad(Error('Local Tools did not start')))))
  const { origin, token } = JSON.parse(await readFile(join(base, 'session.json'), 'utf8'))
  await run(async (t, page, dir) => {
    const asked = async () => (await readFile(join(home, 'asked.jsonl'), 'utf8')).trim().split('\n').map((l) => JSON.parse(l))
    const box = page.locator('dialog', { hasText: 'Change the voice' }), bars = page.locator('.mt-sound .mt-bar')
    const open = () => t.menu('Sequence', 'Change the voice…')
    const talk = join(dir, 'talk.wav')
    ffmpeg('-f', 'lavfi', '-i', 'sine=200:d=6:r=48000', talk)
    const begin = async () => {
      await t.click('Create project')
      await page.locator('.shelf-tabs').getByText('Audio').click()
      await t.pick(() => t.click('Import music or sound'), talk)
      await bars.first().click()
      await t.set('In seconds', 3)
    }
    await page.goto(`${origin}/#local=${token}`)
    await begin()
    await open()
    await page.locator('.toast', { hasText: 'Install the model for changing voices first' }).waitFor()

    await own('singer', 'revoice', 'rvc', ['ear.bin', 'pitch.bin', 'studio.bin', 'judge.bin'], { ear: 'ear.bin', pitch: 'pitch.bin', weights: 'studio.bin', judge: 'judge.bin', voices: [{ name: 'Low one', who: 4, high: 110 }, { name: 'High one', who: 9, high: 205 }] })
    await page.reload()
    await begin()
    await open()
    await box.getByText('For songs, first install').waitFor()
    // A try takes only a part, and leaves the project alone.
    await box.getByLabel('New voice').selectOption({ label: 'High one' })
    await box.getByRole('button', { name: 'Listen to 8 seconds' }).click()
    await box.getByText('The pitch went up by 5 half tones').waitFor({ timeout: 20000 })
    assert.equal(await bars.count(), 1)
    let last = (await asked()).at(-1)
    assert.deepEqual([last.who, last.high, last.key, last.start, last.backing], [9, 205, 0, 1, ''])

    // An own voice: only with permission, and a file that is no voice says so.
    const wrong = join(dir, 'wrong.pth'), right = join(dir, 'My_Singer.pth')
    await writeFile(wrong, 'something else')
    await writeFile(right, 'a voice')
    await box.getByRole('button', { name: 'Add a voice file…' }).click()
    await t.pick(() => box.getByRole('button', { name: 'Choose a voice file' }).click(), wrong)
    const save = box.getByRole('button', { name: 'Save the voice' })
    await save.click()
    await box.getByText('Confirm that you may use this voice').waitFor()
    await box.getByLabel(/This is my voice/).check()
    await save.click()
    await box.getByText('This is not a voice file').waitFor()
    await t.pick(() => box.getByRole('button', { name: 'Choose a voice file' }).click(), right)
    await box.getByLabel('Name of the voice').fill('My Singer')
    await box.getByLabel('How high is this voice?').selectOption('210')
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })
    await save.click()
    await box.getByRole('button', { name: 'Remove this voice' }).waitFor()
    assert.equal(await box.getByLabel('New voice').inputValue(), 'My Singer')
    await box.getByLabel(/Higher or lower/).fill('-3')
    await box.getByRole('button', { name: 'Change the voice', exact: true }).click()
    await page.locator('.toast', { hasText: 'The pitch went up by 2 half tones' }).waitFor({ timeout: 20000 })
    last = (await asked()).at(-1)
    assert.deepEqual([last.high, last.key, last.start], [210, -3, 1])
    assert.match(last.voice, /voices\/My Singer\/voice\.safetensors$/)
    // It takes the place and trim of the original, which is silent now.
    assert.equal(await bars.count(), 2)
    await page.locator('.mt-bar', { hasText: 'My Singer' }).click()
    assert.equal(await page.getByLabel('In seconds').inputValue(), '3.000')
    const band = (wav, hz) => {
      const pcm = ffmpeg('-i', wav, '-ss', '0.5', '-t', '1', '-ac', '1', '-af', `bandpass=f=${hz}:width_type=q:w=4`, '-f', 's16le', '-')
      let e = 0
      for (let i = 0; i < pcm.length; i += 2) e += pcm.readInt16LE(i) ** 2
      return 10 * Math.log10(e / (pcm.length / 2) + 1e-9)
    }
    const wav = await t.export('wav')
    assert.ok(band(wav, 3000) > band(wav, 200) + 25, 'only the new voice is heard')

    // With a separation model the music can stay. Then a voice is removed.
    await own('splitter', 'stems', 'roformer', ['model.bin'], { weights: 'model.bin', parts: ['voice'] })
    await page.reload()
    await begin()
    await open()
    await box.getByLabel(/There is music with the voice/).check()
    await box.getByRole('button', { name: 'Listen to 8 seconds' }).click()
    await box.getByText(/The pitch went up/).waitFor({ timeout: 20000 })
    assert.match((await asked()).at(-1).backing, /backing\.flac$/)
    await box.getByLabel('New voice').selectOption('My Singer')
    page.once('dialog', (d) => d.accept())
    await box.getByRole('button', { name: 'Remove this voice' }).click()
    await box.getByRole('button', { name: 'Remove this voice' }).waitFor({ state: 'detached' })
    await assert.rejects(access(join(base, 'voices', 'My Singer')))

    // A voice is learned from the selected recording. Stopping early keeps it.
    for (const [name, practice] of [['Me', '300'], ['Me later', '1750']]) {
      await box.getByRole('button', { name: 'Learn a voice…' }).click()
      await box.getByText('talk.wav', { exact: true }).waitFor()
      await box.getByLabel('Name of the voice').fill(name)
      await box.getByLabel('Practice').selectOption(practice)
      const start = box.getByRole('button', { name: 'Learn this voice' })
      await start.click()
      await box.getByText('Confirm that this is your voice').waitFor()
      await box.getByLabel(/This is my voice/).check()
      await start.click()
      if (practice === '1750') {
        await page.waitForFunction(() => document.querySelector('dialog.small[open]'))
        for (;;) if (await access(join(base, 'voices', name, 'about.json')).then(() => true, () => false)) break
        await page.locator('dialog.small').getByRole('button', { name: 'Cancel' }).click()
      }
      await box.getByRole('button', { name: 'Remove this voice' }).waitFor({ timeout: 20000 })
      assert.equal(await box.getByLabel('New voice').inputValue(), name)
      last = (await asked()).at(-1)
      assert.deepEqual([last.do, last.rounds], ['learn', Number(practice)])
    }
    assert.equal(await page.getByText('could not be autosaved').count(), 0)
  }, { start: false, network: true, expected: /status of 400/ })
  console.log('Missing model, a try, own voice files, permission, pitch, place and trim, music, removing, learning')
} finally {
  server.kill()
  await rm(home, { recursive: true, force: true })
}
