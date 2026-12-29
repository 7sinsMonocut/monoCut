// The recorder with Local Tools: sound of the computer, a broadcast to an RTMP server, shortcuts from outside.
import { execFileSync, spawn } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { join, resolve } from 'node:path'
import { probe, run, assert } from './helper.mjs'
await run(async (t, page, dir) => {
  const home = join(dir, 'home'), bin = join(dir, 'bin'), kids = []
  await mkdir(home)
  await mkdir(bin)
  // A stand-in for the sound system: an even tone, sent as slowly as real sound.
  await writeFile(join(bin, 'pw-record'), `#!/bin/sh\nexec ffmpeg -loglevel error -re -f lavfi -i sine=frequency=700:sample_rate=48000 -af volume=8 -ac 2 -f s16le -flush_packets 1 -\n`, { mode: 0o755 })
  const env = { ...process.env, HOME: home, BROWSER: 'true', PATH: bin + ':' + process.env.PATH }
  const start = (cmd, ...args) => (kids.push(spawn(cmd, args, { env, stdio: ['ignore', 'ignore', 'pipe'] })), kids.at(-1))
  const port = await new Promise((ok) => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)) }) })
  try {
    start('python3', resolve('companion/start.py'))
    let session
    for (let i = 0; i < 100 && !session; i++) (await page.waitForTimeout(100), (session = await readFile(join(home, '.monocut/session.json'), 'utf8').then(JSON.parse).catch(() => undefined)))
    const got = join(dir, 'got.flv'), service = start('ffmpeg', '-y', '-loglevel', 'error', '-listen', '1', '-i', `rtmp://127.0.0.1:${port}/live/secret-key`, '-c', 'copy', got)
    const over = new Promise((ok) => service.on('exit', ok))
    await page.goto(`${session.origin}/#local=${session.token}`)
    await page.locator('.home-card', { hasText: 'Record' }).getByRole('button').click()
    await page.locator('dialog .rec-start', { hasText: 'Build my own' }).click()
    await page.getByRole('button', { name: 'Add a source' }).first().click()
    await page.locator('dialog .rec-start', { hasText: 'Color' }).click()
    await page.getByRole('button', { name: 'Add the sound of the whole computer' }).click()
    await page.waitForFunction(() => Number(document.querySelector('.rec-meter')?.dataset.db) > -20)

    const live = async (address, key) => {
      await page.getByRole('button', { name: 'Go live…' }).click()
      const box = page.locator('dialog')
      await box.getByLabel('Service').selectOption('own')
      await box.getByLabel('Server address').fill(address)
      await box.getByLabel('Stream key').fill(key)
      await box.getByLabel('Mbit/s').fill('3')
      await box.getByRole('button', { name: 'Go live', exact: true }).click()
    }
    const note = (text) => page.waitForFunction((text) => new RegExp(text).test(document.querySelector('.rec-note').textContent), text, { timeout: 15000 })
    // A wrong address is refused, and a dead service is told without the private key.
    await live('file:///etc/passwd', '')
    await note('has to begin with rtmp')
    await live('rtmp://127.0.0.1:1/app', 'do-not-tell')
    await note('ended the broadcast')
    assert.ok(!(await page.locator('.rec-note').textContent()).includes('do-not-tell'))
    await page.getByRole('button', { name: 'Go live…' }).waitFor()

    await live(`rtmp://127.0.0.1:${port}/live`, 'secret-key')
    await note('You are live')
    assert.ok(!(await page.evaluate(() => JSON.stringify({ ...localStorage }))).includes('secret-key'), 'the key is not kept')
    await page.waitForTimeout(2500)
    // A recording beside the broadcast, started and stopped by a shortcut of the desktop.
    const press = (what) => new Promise((ok) => start('python3', resolve('companion/start.py'), 'press', what).on('exit', ok))
    assert.equal(await press('record'), 0)
    await page.waitForFunction(() => document.querySelector('.rec').dataset.state === 'recording', null, { timeout: 9000 })
    await page.waitForTimeout(2000)
    assert.equal(await press('record'), 0)
    await page.locator('.rec-take.fresh').waitFor()
    assert.notEqual(await press('nonsense'), 0)
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'End the broadcast' }).click()
    await Promise.race([over, page.waitForTimeout(12000)])
    const film = probe(got), [video, sound] = film.streams
    assert.deepEqual([video.codec_name, video.height, sound.codec_name, Number(sound.sample_rate)], ['h264', 1080, 'aac', 48000])
    assert.ok(Number(film.format.duration) > 6, 'broadcast of ' + film.format.duration)
    const raw = execFileSync('ffmpeg', ['-v', 'error', '-ss', '2', '-t', '3', '-i', got, '-ac', '1', '-ar', '48000', '-f', 'f32le', '-'], { maxBuffer: 1 << 28 }), wave = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + (raw.length & ~3)))
    let turns = 0, quiet = 0
    for (let i = 1; i < wave.length; i++) turns += wave[i - 1] < 0 && wave[i] >= 0
    for (let i = 0; i + 480 < wave.length; i += 480) quiet += wave.subarray(i, i + 480).every((v) => Math.abs(v) < 0.05)
    assert.ok(Math.abs(turns / (wave.length / 48000) - 700) < 6, 'the tone of the computer: ' + turns / (wave.length / 48000))
    assert.ok(quiet <= 3, quiet + ' gaps in the sound')
  } finally {
    for (const k of kids) k.kill('SIGINT')
  }
}, { start: false, network: true, expected: /status of 400|ERR_EMPTY_RESPONSE|ERR_CONNECTION/ })
