// End-to-end check of the actual offline distribution with synthetic inputs.
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import { pathToFileURL } from 'node:url'

const dir = await mkdtemp(join(tmpdir(), 'monocut-'))
const browser = await chromium.launch(process.env.CHROME_PATH
  ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' })
const ffmpeg = (...args) => execFileSync('ffmpeg', ['-loglevel', 'error', ...args])
const source = (color, tone, rate) => {
  const path = join(dir, color + '.mp4')
  ffmpeg('-f','lavfi','-i', `color=c=${color}:s=320x180:r=24:d=2`,
    '-f','lavfi','-i',`sine=frequency=${tone}:duration=2:sample_rate=${rate}`,
    '-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac',path)
  return path
}

try {
  const page = await browser.newPage({ viewport: {width: 1280, height: 760} })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('request', r => { if (r.url().startsWith('http')) errors.push('Unexpected network request') })
  page.setDefaultTimeout(15000)
  const click = name => page.getByRole('button', {name, exact:true}).click()
  const track = page.locator('.clip')
  const seek = ms => page.locator('.scrub').evaluate((r, ms) => {
    r.value = String(ms)
    r.dispatchEvent(new Event('input', {bubbles:true}))
  },ms)
  const trim = async (label, value) => {
    const field = page.getByLabel(label)
    await field.fill(String(value))
    await field.press('Tab')
  }
  const save = async format => {
    await click('Export')
    await page.getByLabel('Format').selectOption(format)
    await click('Start export')
    await page.locator('[role=dialog] a,[role=alert]').first().waitFor()
    assert.equal(await page.locator('[role=alert]').allTextContents().then(a=>a.join()), '')
    const wait = page.waitForEvent('download')
    await page.getByText('Download video').click()
    const output = join(dir,'output.' + format)
    await (await wait).saveAs(output)
    await click('Close')
    return output
  }

  await page.goto(pathToFileURL(resolve('dist/monoCut.html')).href)
  await page.locator('input[type=file][accept^="video/"]').setInputFiles([source('red',440,44100), source('blue',880,48000)])
  await track.nth(1).waitFor()
  await trim('In seconds',0.25)
  await trim('Out seconds',1.25)
  await click('Mute')
  await click('Move left')
  await track.nth(1).click()
  await trim('Out seconds',1)
  await seek(1500)
  await page.getByTitle('Split at playhead (S)').click()
  assert.equal(await track.count(),3)
  await click('Delete')
  await click('Undo')
  assert.equal(await track.count(),3)
  await click('Go to start')
  await click('Play')
  await page.waitForFunction(()=>document.querySelectorAll('.clip')[1].ariaPressed === 'true')
  await page.getByRole('button',{name:'Play',exact:true}).waitFor()
  assert.equal(await page.locator('.scrub').inputValue(),'2000')
  const result = await save('webm')
  const meta = JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-show_format','-of','json',result]))
  assert.equal(meta.streams.length,2)
  assert.ok(Math.abs(Number(meta.format.duration) - 2) < 0.06)
  const pixel = at => ffmpeg('-i',result,'-ss',String(at),'-frames:v','1','-vf','scale=1:1','-pix_fmt','rgb24','-f','rawvideo','-')
  assert.ok(pixel(0.5)[2] > 220, 'blue clip first')
  assert.ok(pixel(1.75)[0] > 220, 'red clip last')
  const volume = at => {
    const pcm = ffmpeg('-i',result,'-ss',String(at),'-t','0.5','-ac','1','-f','s16le','-')
    assert.ok(pcm.length > 40000)
    let peak = 0
    for (let i=0;i<pcm.length;i+=2) peak = Math.max(peak,Math.abs(pcm.readInt16LE(i)))
    return peak
  }
  assert.ok(volume(0.2)<10, 'muted first clip')
  assert.ok(volume(1.2)>1000, 'audible second clip')
  console.log('Playback, trim, split, move, delete, undo, WebM color, duration and sound passed')

  await page.setViewportSize({width:390,height:844})
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth))
  await click('New project')
  await click('Close project')
  await page.locator('input[type=file][accept^="video/"]').setInputFiles(source('green',660,48000))
  await track.first().waitFor()
  await trim('Out seconds',0.5)
  const h264 = await page.evaluate(async()=>
    (await VideoEncoder.isConfigSupported({
      codec:'avc1.42001f', width:960, height:540, bitrate:3000000, framerate:30
    })).supported &&
    (await AudioEncoder.isConfigSupported({
      codec:'mp4a.40.2', numberOfChannels:2, sampleRate:48000, bitrate:128000
    })).supported)
  const sample = await save(h264?'mp4':'webm')
  ffmpeg('-i',sample,'-f','null','-')
  assert.deepEqual(errors,[])
  console.log('Phone layout, reset, sample and ' + (h264?'MP4':'WebM') + ' export passed')
} finally {
  await browser.close()
  await rm(dir,{recursive:true,force:true})
}
