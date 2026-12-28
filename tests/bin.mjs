// Media that is already in the project: in the Media tab, in every window that asks for a file, and for tools without a selection.
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { run, assert, ffmpeg } from './helper.mjs'
await run(async (t, page, dir) => {
  const tab = (n) => page.locator('.shelf-tabs').getByText(n, { exact: true }).click(),
    tool = async (n) => (await tab('Tools'), page.locator('.tool-row', { hasText: n }).click()),
    window = (n) => page.getByRole('dialog', { name: n }),
    names = async (box) => (await box.locator('.source b').allInnerTexts()).sort(),
    clear = async () => {
      for (let n = await page.locator('.clip, .mt-bar').count(); n; n--) {
        await page.locator('.clip, .mt-bar').first().click()
        await page.locator('[aria-pressed=true]:is(.clip, .mt-bar)').first().waitFor()
        await page.keyboard.press('Delete')
        await page.waitForFunction((n) => document.querySelectorAll('.clip, .mt-bar').length < n, n)
      }
    }
  const laid = () => page.locator('.mt-bar').evaluateAll((l) => l.map((b) => b.getBoundingClientRect()).map((r) => [r.left, r.top].map(Math.round).join()))
  const song = join(dir, 'song.wav')
  ffmpeg('-f', 'lavfi', '-i', "aevalsrc='if(lt(mod(t,1),0.6),0.4*sin(2*PI*330*t),0)':d=4:s=48000", song)
  const film = join(dir, 'film.mp4')
  ffmpeg('-f', 'lavfi', '-i', 'color=c=0x2040c0:s=320x180:r=24:d=5', '-f', 'lavfi', '-i', "aevalsrc='if(between(t,1.5,3.5),0,0.4*sin(2*PI*330*t))':d=5:s=48000", '-c:a', 'aac', '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', film)

  // An empty project goes straight to the computer.
  await tab('Audio')
  const [first] = await Promise.all([page.waitForEvent('filechooser'), t.click('Import music or sound')])
  await first.setFiles(song)
  await page.locator('.mt-bar', { hasText: 'song' }).waitFor()
  await t.add([film, t.image('photo', '0xc02020')], 2)

  // The Media tab knows the sound as well.
  await tab('Media')
  assert.deepEqual(await names(page.locator('.shelf-body')), ['film.mp4', 'photo.png', 'song.wav'])
  await page.locator('#bin .source', { hasText: 'song' }).click()
  await page.waitForFunction(() => document.querySelectorAll('.mt-bar').length === 2)
  // Taking the clips away moves the second sound to the first one, but never on top of it.
  for (const n of [1, 0]) { await page.locator('.clip').first().click(); await page.keyboard.press('Delete'); await page.waitForFunction((n) => document.querySelectorAll('.clip').length === n, n) }
  assert.equal(new Set(await laid()).size, 2, 'both sounds are seen: ' + (await laid()))
  await clear()
  assert.equal(await page.locator('.clip, .mt-bar').count(), 0)

  // A window that asks for a file offers what fits, and the computer.
  await tool('Music video')
  await t.click('1. Choose a song')
  const ask = window('Choose a song')
  assert.deepEqual(await names(ask), ['film.mp4', 'song.wav'])
  const [other] = await Promise.all([page.waitForEvent('filechooser'), ask.getByRole('button', { name: 'From your computer…' }).click()])
  await other.setFiles([])
  await t.click('1. Choose a song')
  await ask.locator('.source', { hasText: 'song' }).click()
  await page.getByText('song.wav, 0:04').waitFor()
  await t.click('2. Choose a picture or video')
  assert.deepEqual(await names(window('Choose a picture or video')), ['film.mp4', 'photo.png'])
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape')
  await page.locator('dialog').first().waitFor({ state: 'detached' })

  // A tool with nothing to work on asks, puts the choice on the timeline and starts.
  await tool('Remove silent parts')
  const which = window('Remove silent parts from…')
  assert.deepEqual(await names(which), ['film.mp4'], 'pictures and sounds do not fit')
  await which.locator('.source').click()
  await page.getByText('1 pauses').waitFor()
  assert.equal(await page.locator('.clip').count(), 1)
  await t.click('Remove them')
  await page.waitForFunction(() => document.querySelectorAll('.clip').length === 2)

  // Without a selection it takes what is under the playhead and does not ask.
  await page.keyboard.press('Escape')
  await t.seek(500)
  await tool('Speed and length')
  await page.locator('dialog', { hasText: 'Speed' }).first().waitFor()
  assert.equal(await page.locator('dialog .source').count(), 0)
  await page.keyboard.press('Escape')

  // A second use of a file on a layer does not store it twice.
  await tab('Shapes')
  for (const n of [1, 2]) {
    await page.getByText('Add a picture or video on top').click()
    await window('Add a picture or video on top').locator('.source', { hasText: 'photo' }).click()
    await t.click('Use it')
    await page.waitForFunction((n) => document.querySelectorAll('.mt-bar').length === n, n)
  }
  // Closing the window changes nothing.
  await page.getByText('Add a picture or video on top').click()
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('.mt-bar').count(), 2)

  // The same after saving and opening, where files are new objects.
  await page.keyboard.press('Control+s')
  const wait = page.waitForEvent('download')
  await page.getByText('Download project').click()
  const saved = join(dir, 'bin.monocut')
  await (await wait).saveAs(saved)
  const entries = execFileSync('unzip', ['-Z1', saved]).toString().trim().split('\n').filter((n) => n !== 'project.json')
  assert.equal(entries.length, 4, 'film, song, and the picture once for the main track and once for all layers')
  await page.reload()
  await page.locator('input[type=file][accept^=".monocut"]').first().setInputFiles(saved)
  await page.locator('.clip').first().waitFor()
  await tab('Media')
  assert.deepEqual(await names(page.locator('.shelf-body')), ['film.mp4', 'photo.png', 'song.wav'])
  await tool('Thumbnail')
  await t.click('Add a second picture')
  assert.deepEqual(await names(window('Add a second picture')), ['photo.png'])
  console.log('Media tab, file windows, tools without a selection, one copy per file, saving')
})
