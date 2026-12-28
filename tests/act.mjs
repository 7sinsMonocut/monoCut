// Acting: rules and an AI's answer turn captions into moods and gestures, and the avatar shows them.
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { run, assert } from './helper.mjs'
import { direct, readActing, rehearse } from '../web/actor.ts'

const G = Object.fromEntries(['wave', 'think', 'jump', 'cheer', 'shrug', 'sigh', 'nod', 'no', 'tilt'].map((id) => [id, { name: id, about: id }]))
const script = ['Hello everyone, welcome back!', 'Today I want to show you something.', 'I wonder why nobody talks about it.', 'Then suddenly the door opened!', 'Sadly, he lost everything.', 'He sat there for a long time.', 'But in the end we won!']
const lines = script.map((text, i) => ({ from: 1000 + i * 4000, to: 4000 + i * 4000, text }))
{
  const acts = rehearse(lines, 'usual'), near = (g) => acts.find((a) => a.gesture === g)?.at, mood = (ms) => acts.filter((a) => a.mood !== undefined && a.at <= ms).pop()?.mood
  assert.ok(near('wave') >= 700 && near('wave') < 1500, 'waves at hello: ' + near('wave'))
  assert.ok(near('think') > 8700 && near('think') < 12000 && near('jump') > 12900 && near('jump') < 15000 && near('cheer') > 25000, JSON.stringify(acts))
  assert.deepEqual([mood(1500), mood(14000), mood(18000), mood(22000), mood(26000)], ['joy', 'surprise', 'sorrow', 'sorrow', 'joy'])
  assert.deepEqual(rehearse(lines, 'usual'), acts, 'the same every time')
  const count = (m) => rehearse(lines, m).filter((a) => a.gesture).length
  assert.ok(count('calm') < count('usual') && count('usual') < count('lively'), 'more or less')
  assert.ok(direct(lines, G, 'a robot').includes('4. [13.0 +3.0] Then suddenly') && direct(lines, G, 'a robot').includes('a robot'))
  const read = readActing('Sure!\n```json\n{"acting":[{"line":1,"mood":"Happy","gesture":"wave","at":0.5},{"line":1,"gesture":"nod","at":0.9},{"line":3,"look":"left","at":2},{"line":99,"mood":"sad"},{"line":2,"mood":"purple"},]}\n```', lines, G)
  assert.deepEqual(read, { acts: [{ at: 2500, mood: 'joy', gesture: 'wave' }, { at: 12000, look: -1 }], dropped: 3 })
  assert.throws(() => readActing('no idea', lines, G), /JSON/)
}
await run(async (t, page, dir) => {
  const srt = join(dir, 'script.srt'), clock = (ms) => new Date(ms).toISOString().slice(11, 23).replace('.', ',')
  const at = (i) => [i * 1500, i * 1500 + 1300], five = [script[0], script[1], script[4]]
  await writeFile(srt, five.map((text, i) => `${i + 1}\n${at(i).map(clock).join(' --> ')}\n${text}\n`).join('\n'))
  await page.locator('.shelf-tabs').getByText('Avatar', { exact: true }).click()
  await page.locator('#shelf .card', { hasText: 'Yuki' }).click()
  await page.locator('.mt-bar', { hasText: 'Yuki' }).waitFor()
  await t.click('Act out the captions…')
  await page.locator('[role=alert]', { hasText: 'no captions' }).waitFor()
  await page.locator('[role=alert] button').first().click().catch(() => {})
  await page.getByText('Captions', { exact: true }).first().click()
  await page.locator('input[type=file][accept*=".srt"]').first().setInputFiles(srt)
  await page.locator('[role=dialog]').getByRole('button', { name: /close|done/i }).first().click().catch(() => {})
  await page.keyboard.press('Escape')
  await page.locator('.mt-bar', { hasText: 'Yuki' }).click()
  const open = (name) => page.locator('#inspector details', { has: page.locator('summary', { hasText: name }) }).first().evaluate((d) => (d.open = true))
  await open('Face'); await open('Left arm'); await open('Right arm')
  const read = async (ms, name, n = 0) => (await t.seek(ms), await page.waitForTimeout(120), Number(await page.locator('#inspector').getByLabel(name + ' value', { exact: true }).nth(n).inputValue()))
  await t.menu('Clip', 'act out the captions')
  await t.click('Act')
  await page.locator('.toast', { hasText: 'gestures and' }).waitFor()
  await open('Face'); await open('Right arm')
  assert.ok((await read(1100, 'Happy')) > 60 && (await read(3900, 'Sad')) > 60 && (await read(3900, 'Happy')) < 20, 'moods follow the text')
  assert.ok((await read(700, 'Up', 1)) > 60, 'the arm waves at hello')
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })
  await page.keyboard.press('Control+z')
  assert.equal(await read(1100, 'Happy'), 0, 'one undo step')
  // Directed by an answer that somebody pastes.
  await t.menu('Clip', 'act out the captions')
  await page.getByLabel('Directed by').selectOption('ai')
  await page.getByLabel('Answer of the AI').fill('{"acting":[{"line":2,"mood":"angry","at":0},{"line":2,"gesture":"think","at":0.2}]}')
  await t.click('Act')
  await page.locator('.toast', { hasText: '1 gestures and 1 moods' }).waitFor()
  await open('Face')
  assert.ok((await read(2500, 'Angry')) > 60 && (await read(500, 'Angry')) === 0, 'the answer is played')
  const file = await t.export('mp4')
  assert.ok(t.pixel(file, 1).some((v) => v > 30))
  console.log('Rules, amounts, instructions, answers, keyframes on an avatar, undo, export')
})
