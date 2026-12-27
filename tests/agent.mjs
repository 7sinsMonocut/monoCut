import {chromium} from 'playwright-core'
import {execFileSync} from 'node:child_process'
import {mkdtemp, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import assert from 'node:assert/strict'
const dir=await mkdtemp(join(tmpdir(),'monocut-agent-'))
const clip=join(dir,'clip.mp4')
execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i','color=c=blue:s=320x180:r=24:d=3','-f','lavfi','-i','sine=frequency=440:duration=3:sample_rate=48000','-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac',clip])
const browser=await chromium.launch({channel:'chrome'})
try {
 const page=await browser.newPage(); page.setDefaultTimeout(15000)
 const errors=[]; page.on('pageerror',e=>errors.push(e.message))
 await page.goto('file://'+resolve('dist/monoCut.html'))
 await page.locator('input[type=file][accept^="video/"]').setInputFiles(clip)
 await page.locator('.clip').waitFor()
 assert.equal(await page.getByRole('button',{name:'Agent Control'}).isDisabled(),true)
 await page.getByRole('button',{name:'Settings'}).click()
 await page.getByLabel('Agent Control · v0.2.0').check()
 await page.getByRole('button',{name:'Done'}).click()
 await page.getByRole('button',{name:'Agent Control'}).click()
 await page.getByRole('button',{name:'Refresh edit context'}).click()
 const context=JSON.parse(await page.getByLabel('Edit context').inputValue())
 const batch={apiVersion:1,projectId:context.projectId,baseRevision:context.revision,requestId:'browser-agent-smoke',commands:[{op:'setMute',clipId:context.clips[0].id,muted:true}]}
 await page.getByLabel('Agent edit batch').fill(JSON.stringify(batch))
 await page.getByRole('button',{name:'Preview batch'}).click()
 assert.match(await page.locator('.agent-result').innerText(),/changedClipIds/)
 await page.getByRole('button',{name:'Apply batch'}).click()
 if(!(await page.locator('.agent-result').innerText()).includes('Changes applied')) throw Error('Batch did not apply')
 if(!(await page.locator('.clip').innerText()).includes('[Muted]')) throw Error('Timeline did not update')
 await page.getByRole('button',{name:'Undo agent batch'}).click()
 assert.ok(!(await page.locator('.clip').innerText()).includes('[Muted]'),'Undo did not restore timeline')
 await page.getByRole('button',{name:'Close',exact:true}).click()
 await page.getByRole('button',{name:'Settings'}).click()
 await page.getByLabel('Agent Control · v0.2.0').uncheck()
 await page.getByRole('button',{name:'Done'}).click()
 assert.equal(await page.getByRole('button',{name:'Agent Control'}).isDisabled(),true)
 assert.equal(errors.length,0,errors.join('; '))
 console.log('Agent permission, context, preview, apply and undo passed')
} finally {await browser.close(); await rm(dir,{recursive:true,force:true})}
