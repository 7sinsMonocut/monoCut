import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFile, mkdtemp, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
const dir=await mkdtemp(join(tmpdir(),'monocut-text-'))
const clip=join(dir,'clip.mp4')
execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i','color=c=blue:s=320x180:r=24:d=4','-c:v','libx264','-pix_fmt','yuv420p',clip])
const browser=await chromium.launch({channel:'chrome'})
try {
 const page=await browser.newPage(); page.setDefaultTimeout(15000)
 const errors=[]; page.on('pageerror',e=>errors.push(e.message))
 await page.goto('file://'+resolve('dist/monoCut.html'))
 await page.locator('input[type=file][accept^="video/"]').setInputFiles(clip)
 await page.locator('.clip').waitFor()
 await page.getByRole('button',{name:'Text',exact:true}).click()
 await page.getByLabel('Type').selectOption('title')
 await page.getByLabel('Font').selectOption('serif')
 await page.getByLabel('Text content').fill('Chapter One')
 await page.getByRole('button',{name:'Add 4 second cue at playhead'}).click()
 assert.equal(await page.locator('.text-overlay').innerText(),'Chapter One')
 await page.locator('input[accept*=".srt"]').setInputFiles({name:'captions.srt',mimeType:'application/x-subrip',buffer:Buffer.from('1\n00:00:00,000 --> 00:00:02,500\nFirst line\nSecond line\n\n2\n00:00:02,500 --> 00:00:04,000\nNext line\n')})
 await page.locator('.text-cue').nth(2).waitFor()
 await page.getByRole('button',{name:'Export SRT'}).click()
 await page.getByRole('dialog',{name:'Subtitles ready'}).waitFor()
 let download=page.waitForEvent('download')
 await page.getByRole('link',{name:'Download subtitles'}).click()
 let file=await download
 assert.match(file.suggestedFilename(),/\.srt$/)
 const srt=join(dir,'captions.srt'); await file.saveAs(srt)
 assert.match(await readFile(srt,'utf8'),/First line\nSecond line/)
 await page.getByRole('button',{name:'Close',exact:true}).click()
 await page.getByRole('button',{name:'Save project'}).click()
 await page.getByText('Download project').waitFor()
 download=page.waitForEvent('download')
 await page.getByText('Download project').click()
 file=await download
 const project=join(dir,'project.monocut'); await file.saveAs(project)
 await page.getByRole('button',{name:'Close',exact:true}).click()
 await page.getByRole('button',{name:'New project'}).click()
 await page.getByRole('button',{name:'Close project'}).click()
 await page.locator('input[accept*=".monocut"]').setInputFiles(project)
 await page.getByRole('button',{name:'Text',exact:true}).click()
 await page.locator('.text-cue').nth(2).waitFor()
 assert.equal(await page.locator('.text-cue').count(),3)
 assert.equal(await page.locator('.text-overlay.title').innerText(),'Chapter One')
 assert.equal(errors.length,0,errors.join('; '))
 console.log('Text layers, SRT import/export, project round-trip and preview passed')
} finally {await browser.close();await rm(dir,{recursive:true,force:true})}
