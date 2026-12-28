// Fast cuts to music: the newer transitions and effects, 48 fps film, and export settings that stay with their project.
import { run, assert, ffmpeg } from './helper.mjs'
import { join } from 'node:path'

await run(async (t, page, dir) => {
  const tab = (name) => page.locator('.shelf-tabs').getByText(name, { exact: true }).click(),
    card = (name) => page.locator('#shelf .card:visible').filter({ has: page.getByText(name, { exact: true }) }).first().click(),
    /** The preview as 16 × 9 averaged colors. */
    grid = async () => {
      await page.waitForTimeout(250)
      return page.locator('#monitor').evaluate((c) => {
        const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, sum = new Float64Array(16 * 9 * 3), many = new Float64Array(16 * 9)
        for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
          const cell = Math.floor((y * 9) / c.height) * 16 + Math.floor((x * 16) / c.width)
          many[cell]++
          for (let k = 0; k < 3; k++) sum[cell * 3 + k] += d[(y * c.width + x) * 4 + k]
        }
        return [...sum].map((v, i) => v / many[Math.floor(i / 3)])
      })
    },
    apart = (a, b) => a.reduce((n, v, i) => n + Math.abs(v - b[i]), 0) / a.length
  const pictures = [['chart', 'testsrc2=s=640x360'], ['bars', 'smptehdbars=s=640x360']].map(([name, from]) => {
    ffmpeg('-f', 'lavfi', '-i', from, '-frames:v', '1', join(dir, name + '.png'))
    return join(dir, name + '.png')
  })
  await t.add(pictures, 2)
  await page.waitForTimeout(300)
  const start = await page.locator('.scrub').evaluate((r) => Number(r.max)) / 2

  await t.seek(start - 200)
  const first = await grid()
  await page.locator('.clip').nth(1).click()
  await tab('Transitions')
  await page.getByLabel('Search transitions').fill('whip')
  assert.equal(await page.locator('#shelf .card:visible').count(), 2)
  await page.getByLabel('Search transitions').fill('')
  await t.seek(start + 2500)
  const second = await grid()
  for (const name of ['Flash hit', 'Whip left', 'Whip right', 'Pull back', 'Spin blur', 'Shifted strips', 'Glitch', 'Burn through', 'Ink in water']) {
    await card(name)
    await t.seek(start + 250)
    const mid = await grid()
    assert.ok(apart(mid, first) > 2 && apart(mid, second) > 2, `${name} mixes both: ${apart(mid, first)} ${apart(mid, second)}`)
    await t.seek(start + 2500)
    assert.ok(apart(await grid(), second) < 1, name + ' leaves nothing behind')
  }
  await t.seek(start + 250)
  const mid = await grid()

  // The effects, each alone on the first clip.
  await page.locator('.clip').first().click()
  await tab('Effects')
  await t.seek(1000)
  for (const name of ['Beat zoom', 'Shifted strips', 'Prism', 'Ghost copies', 'Lens fringe', 'Dream glow', 'Star glints', 'Light sweep', 'Window in its own blur', 'Moonlight', 'Silver film', 'Ink in water']) {
    await card(name)
    await page.locator('.fx').waitFor()
    let far = 0
    for (const at of [710, 1100, 1450]) {
      await t.seek(at)
      far = Math.max(far, apart(await grid(), first))
    }
    assert.ok(far > 0.4, name + ' changes the picture: ' + far)
    await page.getByLabel('Remove ' + name).click()
  }

  // 48 pictures a second, the same as the preview.
  const film = await t.export('mp4', { 'Frame rate': '48', 'Video bitrate': '12' })
  const frame = [...ffmpeg('-i', film, '-ss', String((start + 250) / 1000), '-frames:v', '1', '-vf', 'format=gbrp,scale=16:9:flags=area', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-')]
  assert.ok(apart(frame, mid) < 3, 'export matches the preview: ' + apart(frame, mid))
  const info = ffmpeg('-i', film, '-map', '0:v', '-t', '1', '-c', 'copy', '-f', 'framecrc', '-').toString().split('\n').filter((l) => /^0,/.test(l)).length
  assert.ok(Math.abs(info - 48) <= 1, 'frames in a second: ' + info)

  // A project keeps its own export settings when one of them is changed on a device with other habits.
  await page.keyboard.press('Control+s')
  const [save] = await Promise.all([page.waitForEvent('download'), page.getByText('Download project').click()])
  const project = join(dir, 'p.monocut')
  await save.saveAs(project)
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await page.locator('input[type=file][accept*="monocut"]').first().setInputFiles(project)
  await page.locator('.clip').nth(1).waitFor({ state: 'attached' })
  await t.click('Export')
  const now = () => page.locator('[role=dialog] select').evaluateAll((s) => s.map((x) => x.value).join())
  assert.equal(await now(), 'mp4,source,1280,48,12')
  await page.getByLabel('Longest side').selectOption('1920')
  await page.waitForTimeout(400)
  assert.equal(await now(), 'mp4,source,1920,48,12', 'only the size changed')
  console.log('Nine transitions, twelve effects, 48 fps, export settings stay with the project')
})
