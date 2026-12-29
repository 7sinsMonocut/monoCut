// A 3D character from one picture: what the window asks for, the job on Local Tools with stand-in models, the avatar on the timeline, saving it.
import { run, assert, ffmpeg } from './helper.mjs'
import { doll } from './made.mjs'
import { execFileSync, spawn } from 'node:child_process'
import { mkdtemp, mkdir, writeFile, readFile, rm, chmod } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const home = await mkdtemp(join(tmpdir(), 'monocut-home-')), base = join(home, '.monocut')
const known = JSON.parse(execFileSync('python3', ['-c', 'import sys, json; sys.path.insert(0, "companion"); import ai; print(json.dumps(" ".join(ai.PACKAGES)))'], { encoding: 'utf8' }))
const put = async (name, text) => (await mkdir(join(base, name, '..'), { recursive: true }), writeFile(join(base, name), text))
await put('ai/env/ready', '')
await put('ai/env/packages', known)
await put('doll.vrm', doll())
await put('weights.bin', '')
await put('ai/env/bin/python', `#!/usr/bin/env python3
import json, os, shutil, time
want = json.load(open('character.json'))
json.dump({'text': 'Thinking about the shape', 'share': 0.5}, open(os.environ['MONOCUT_PROGRESS'], 'w'))
json.dump({'name': want['name'], 'seed': want['seed'], 'painter': want['painter']['folder'], 'size': os.path.getsize('input')}, open(${JSON.stringify(join(base, 'asked.json'))}, 'w'))
time.sleep(1.5)
shutil.copy(${JSON.stringify(join(base, 'doll.vrm'))}, 'avatar.vrm')
for name in ('front.png', 'back.png'): shutil.copy('input', name)
`)
await chmod(join(base, 'ai/env/bin/python'), 0o755)
const model = (id, kind, engine, options) => put(`extensions/${id}.json`, JSON.stringify({ id, kind, engine, name: 'My ' + id, license: 'MIT', about: 'A stand-in.', needs: { memory: 1, processor: true }, rank: 99, files: [{ to: 'model.bin', path: join(base, 'weights.bin') }], options }))
await model('sculptor', 'avatar', 'triposg', {})

const server = spawn('python3', ['companion/start.py'], { env: { ...process.env, HOME: home, BROWSER: 'true' }, stdio: ['ignore', 'pipe', 'ignore'] })
try {
  await new Promise((ok, bad) => (server.stdout.once('data', ok), server.once('exit', () => bad(Error('Local Tools did not start')))))
  const { origin, token } = JSON.parse(await readFile(join(base, 'session.json'), 'utf8'))
  await run(async (t, page, dir) => {
    await page.goto(`${origin}/#local=${token}`)
    await t.click('Create project')
    const tab = () => page.locator('.shelf-tabs').getByText('Avatar', { exact: true }).click()
    await tab()
    // Without a model that can change pictures it says what is missing.
    await t.click('Make one from a picture…')
    await page.getByText('It also needs a model that can change pictures').waitFor()
    await model('painter', 'images', 'diffusers', { change: true, pipeline: 'P', painter: 'M', steps: 1, guidance: 1 })
    await page.reload()
    const create = page.getByRole('button', { name: 'Create project' })
    if (await create.isVisible().catch(() => false)) await create.click()
    await tab()
    await t.click('Make one from a picture…')
    const start = page.locator('dialog').getByRole('button', { name: 'Make the character' })
    assert.ok(await start.isDisabled(), 'nothing can start without a picture')
    const picture = join(dir, 'Mira.png')
    ffmpeg('-f', 'lavfi', '-i', 'color=0x4080c0:s=300x400', '-frames:v', '1', picture)
    const chooser = page.waitForEvent('filechooser')
    await t.click('Choose a picture…')
    await (await chooser).setFiles(picture)
    await page.locator('dialog img.from').waitFor()
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })
    await start.click()
    await page.getByText('Thinking about the shape').waitFor()
    await page.getByText('Your character is on the timeline').waitFor({ timeout: 20000 })
    const asked = async () => JSON.parse(await readFile(join(base, 'asked.json'), 'utf8')), first = await asked()
    assert.equal(first.name, 'Mira')
    assert.match(first.painter, /painter$/)
    assert.equal(first.size, (await readFile(picture)).length)
    // It is an avatar like any other, and its file can be kept.
    const panel = page.locator('#inspector')
    await panel.getByText('Doll by monoCut test').first().waitFor()
    const wait = page.waitForEvent('download')
    await panel.getByRole('button', { name: 'Save the character as a file' }).first().click()
    const kept = join(dir, 'kept.vrm'), file = await wait
    await file.saveAs(kept)
    assert.equal(file.suggestedFilename(), 'Doll.vrm')
    assert.ok((await readFile(kept)).equals(doll()))
    // The same picture again is another try.
    await tab()
    await t.click('Make one from a picture…')
    await start.click()
    await page.getByText('Thinking about the shape').waitFor()
    await page.getByText('Thinking about the shape').waitFor({ state: 'hidden', timeout: 20000 })
    assert.notEqual((await asked()).seed, first.seed)
  }, { start: false, network: true })
  console.log('What is missing, choosing a picture, progress, the avatar and its file, a second try')
} finally {
  server.kill()
  await rm(home, { recursive: true, force: true })
}
