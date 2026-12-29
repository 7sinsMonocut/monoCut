// The sound effects library: adding, listening, changing, cutting, undo, copies, export and reopening.
import { run, assert, ffmpeg } from './helper.mjs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'

await run(async (t, page, dir) => {
  const tab = (name) => page.locator('.shelf-tabs').getByText(name, { exact: true }).click(),
    add = (name) => page.locator('.sound-card .add').filter({ has: page.getByText(name, { exact: true }) }).click(),
    slide = async (label, value) => {
      await page.locator('#inspector').getByLabel(label, { exact: true }).evaluate((r, v) => { r.value = String(v); r.dispatchEvent(new Event('input', { bubbles: true })) }, value)
      await page.waitForTimeout(500)
    },
    length = async () => Number(await page.getByLabel('Length seconds').inputValue()),
    /** How often the sound crosses zero in a second: a rough pitch. */
    pitch = (file, at, d) => {
      const pcm = ffmpeg('-i', file, '-ss', String(at), '-t', String(d), '-ac', '1', '-f', 's16le', '-')
      let n = 0
      for (let i = 2; i + 1 < pcm.length; i += 2) if (pcm.readInt16LE(i) >= 0 !== pcm.readInt16LE(i - 2) >= 0) n++
      return n / d / 2
    }
  await t.add([t.image('gray', '0x808080')], 1)
  await tab('Audio')
  await page.getByLabel('Search sound effects').fill('censor')
  assert.equal(await page.locator('.sound-card:visible').count(), 1)
  await page.getByLabel('Listen to Censor beep').click()
  await page.locator('.hear[aria-pressed=true]').waitFor()
  await page.locator('.hear[aria-pressed=true]').waitFor({ state: 'detached' })
  await t.seek(1000)
  await add('Censor beep')
  await page.getByText('Censor beep added').first().waitFor()
  assert.equal(await page.getByLabel('Search sound effects').inputValue(), 'censor', 'the list stays as it was')
  assert.equal(await length(), 0.6)

  // Changing it makes it again; undo and redo bring back the right file.
  await slide('Pitch of the sound', 12)
  await page.locator('#inspector').getByLabel('Length of the sound', { exact: true }).evaluate((r) => { r.value = String((Math.log(1000 / 50) / Math.log(1200)) * 1000); r.dispatchEvent(new Event('input', { bubbles: true })) })
  await page.waitForTimeout(500)
  assert.ok(Math.abs(await length() - 1) < 0.03, 'one second: ' + await length())
  const first = await t.export('mp4')
  assert.ok(Math.abs(pitch(first, 1.2, 0.5) - 2000) < 40, 'an octave higher: ' + pitch(first, 1.2, 0.5))
  assert.ok(t.peak(first, 1.2) > 3000, 'heard')
  assert.ok(t.peak(first, 0.3) < 60, 'quiet before')
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Control+z')
  assert.equal(await length(), 0.6)
  const second = await t.export('mp4')
  assert.ok(Math.abs(pitch(second, 1.1, 0.4) - 1000) < 30, 'undone: ' + pitch(second, 1.1, 0.4))
  await page.keyboard.press('Control+Shift+z')
  assert.equal(await length(), 0.6)

  // A cut stays a cut when the sound changes.
  await t.set('Length seconds', 0.3)
  await slide('Dark to bright', -40)
  assert.equal(await length(), 0.3)

  // Another kind takes its own length, copies share one file, and a changed copy leaves the other alone.
  await page.locator('.mt-bar', { hasText: 'Censor' }).click()
  await page.keyboard.press('Delete')
  await page.getByLabel('Search sound effects').fill('')
  await t.seek(0)
  await add('Coin')
  await page.locator('#inspector').getByLabel('Kind', { exact: true }).selectOption({ label: 'Pop' })
  await page.locator('#inspector h2, #inspector header', { hasText: 'Pop' }).first().waitFor()
  assert.equal(await length(), 0.14)
  await page.locator('#inspector').getByLabel('Kind', { exact: true }).selectOption({ label: 'Footsteps' })
  await page.getByText('Another variation').click()
  await page.locator('.mt-bar').first().click()
  await page.keyboard.press('Control+c')
  await t.seek(4000)
  await page.keyboard.press('Control+v')
  assert.equal(await page.locator('.mt-bar', { hasText: 'Footsteps' }).count(), 2)
  await page.getByText('Another variation').click()
  await page.locator('.sound-card .hear').first().scrollIntoViewIfNeeded()
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })
  const steps = await t.export('mp4')
  assert.ok(t.peak(steps, 0, 0.5) > 2000 && t.peak(steps, 4, 0.5) > 2000, 'both are heard')

  // Still adjustable after reopening.
  await page.keyboard.press('Control+s')
  const [save] = await Promise.all([page.waitForEvent('download'), page.getByText('Download project').click()])
  const project = join(dir, 'p.monocut')
  await save.saveAs(project)
  await page.reload()
  await page.locator('input[type=file][accept*="monocut"]').first().setInputFiles(project)
  await page.locator('.mt-bar', { hasText: 'Footsteps' }).first().click()
  await slide('Pitch of the sound', -5)
  const again = await t.export('mp4')
  assert.ok(t.peak(again, 0, 0.5) > 2000, 'heard after reopening')

  // A project without the files of its sound effects makes them again from their settings.
  const bare = join(dir, 'bare.monocut')
  const names = execFileSync('python3', ['-c', `
import json, sys, zipfile
a = zipfile.ZipFile(sys.argv[1]); p = json.loads(a.read('project.json')); gone = [x for x in p['assets'] if x['id'].startswith('sfx-')]
p['assets'] = [x for x in p['assets'] if x not in gone]
with zipfile.ZipFile(sys.argv[2], 'w') as out:
    for n in a.namelist():
        if n not in [x['path'] for x in gone]: out.writestr(n, json.dumps(p) if n == 'project.json' else a.read(n))
print(len(gone))`, project, bare]).toString()
  assert.ok(Number(names) > 0, 'files were left out')
  await page.reload()
  await page.locator('input[type=file][accept*="monocut"]').first().setInputFiles(bare)
  await page.locator('.mt-bar', { hasText: 'Footsteps' }).first().waitFor()
  const whole = await t.export('mp4')
  assert.ok(t.peak(whole, 0, 0.5) > 2000 && t.peak(whole, 4, 0.5) > 2000, 'heard without the files')
  console.log('Search, listening, pitch and length, undo, cuts, kinds, copies, export and reopening')
})
