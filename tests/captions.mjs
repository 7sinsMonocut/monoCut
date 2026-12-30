// Captions from speech: what the listener gets, and where the words land on the timeline, with a stand-in model.
import { run, assert } from './helper.mjs'
import { spawn } from 'node:child_process'
import { mkdtemp, mkdir, writeFile, readFile, rm, chmod } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const home = await mkdtemp(join(tmpdir(), 'monocut-home-')), base = join(home, '.monocut/listen')
await mkdir(join(base, 'env/bin'), { recursive: true })
await mkdir(join(base, 'model'))
for (const f of ['env/ready', 'model/config.json', 'model/tokenizer.json', 'model/vocabulary.txt', 'model/model.bin']) await writeFile(join(base, f), '')
// It hears one word in every 400 ms with sound, named after how loud it is: "loud" or "soft".
await writeFile(join(base, 'env/bin/python'), `#!/usr/bin/env python3
import json, math, os, struct, wave
o = json.load(open('options')); w = wave.open('input'); n, r, c = w.getnframes(), w.getframerate(), w.getnchannels()
s = struct.unpack('<%dh' % (n * c), w.readframes(n))[::c]
step = r * 2 // 5; out = []
for i in range(0, n - step // 2, step):
    part = s[i:i + step]; v = math.sqrt(sum(x * x for x in part) / len(part))
    if v > 300: out.append({'text': ' word%d%s' % (len(out), '.' if len(out) == 3 else ''), 'start': i * 1000 // r, 'end': (i + step) * 1000 // r - 40})
json.dump(out, open('result.json', 'w'))
open(os.path.expanduser('~/asked.json'), 'w').write(json.dumps({**o, 'rate': r, 'ms': n * 1000 // r}))
`)
await chmod(join(base, 'env/bin/python'), 0o755)
const server = spawn('python3', ['companion/start.py'], { env: { ...process.env, HOME: home, BROWSER: 'true' }, stdio: ['ignore', 'pipe', 'ignore'] })
try {
  await new Promise((ok, bad) => (server.stdout.once('data', ok), server.once('exit', () => bad(Error('Local Tools did not start')))))
  const { origin, token } = JSON.parse(await readFile(join(home, '.monocut/session.json'), 'utf8'))
  await run(async (t, page) => {
    await page.goto(`${origin}/#local=${token}`)
    await t.click('Create project')
    // A silent clip comes first, so that the words start in the middle.
    await t.add(t.video('quiet', '0x2040c0', { tone: 0, d: 2 }), 1)
    await t.add(t.video('voice', '0xc04020', { tone: 330, d: 4 }), 2)
    const write = async (kind) => {
      await page.locator('.shelf-tabs').getByText('Tools').click()
      await page.locator('.tool-row', { hasText: 'Captions from speech' }).click()
      await page.getByRole('dialog').getByLabel('Captions', { exact: false }).first().selectOption(kind)
      await t.click('Write captions')
      await page.getByText(/captions\. Read them once/).waitFor()
      await page.waitForTimeout(300)
    }
    const captions = async () => {
      await t.menu('Text', 'Edit all captions')
      await page.locator('.text-cue').first().waitFor()
      const list = await page.locator('.text-cue textarea').evaluateAll((l) => l.map((x) => x.value))
      const times = await page.locator('.text-cue').first().innerText()
      await page.keyboard.press('Escape')
      return { list, times }
    }
    await write('normal')
    const asked = JSON.parse(await readFile(join(home, 'asked.json'), 'utf8'))
    assert.deepEqual([asked.rate, asked.speech], [16000, true])
    assert.ok(Math.abs(asked.ms - 4000) < 120, 'only the clip with sound is heard: ' + asked.ms)
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })
    const first = await captions()
    assert.equal(first.list[0], 'word0 word1 word2 word3.', 'a sentence ends a line: ' + first.list)
    assert.match(first.times, /0?2[.:,]/, 'it starts with the second clip: ' + first.times)
    assert.ok(first.list.length >= 2 && first.list.every((l) => l.length <= 42))
    assert.equal(await page.locator('.clock').innerText().then((x) => x.split('/').pop().trim().slice(0, 5)), '00:06', 'the film is not longer than before')
    // Again, word by word: the old ones go.
    await write('word')
    const words = await captions()
    assert.ok(words.list.length >= 9 && words.list.every((l) => /^word\d+\.?$/.test(l)), words.list.join('|'))
  }, { start: false, network: true })
} finally {
  server.kill()
  await rm(home, { recursive: true, force: true })
}
console.log('Captions from speech: sound of the clips, sentences, single words, replacing')
