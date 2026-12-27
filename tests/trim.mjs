import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtemp, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
const dir=await mkdtemp(join(tmpdir(),'monocut-trim-'))
const clipFile=join(dir,'clip.mp4')
execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i','color=c=blue:s=320x180:r=24:d=6','-c:v','libx264','-pix_fmt','yuv420p',clipFile])
const browser=await chromium.launch({channel:'chrome'})
try {
 const page=await browser.newPage({viewport:{width:1280,height:760}}); page.setDefaultTimeout(15000)
 const errors=[];page.on('pageerror',e=>errors.push(e.message))
 await page.goto('file://'+resolve('dist/monoCut.html'))
 await page.locator('input[type=file][accept^="video/"]').setInputFiles(clipFile)
 const clip=page.locator('.clip').first();await clip.waitFor()
 const out=page.getByLabel('Out seconds');await out.fill('4');await out.press('Tab')
 const before=await page.locator('.clock').innerText()
 const handle=page.locator('.trim-out').first()
 const box=await handle.boundingBox();if(!box)throw Error('Missing trim handle')
 await page.mouse.move(box.x+box.width/2,box.y+box.height/2)
 await page.mouse.down();await page.mouse.move(box.x+box.width/2+70,box.y+box.height/2,{steps:6});await page.mouse.up()
 const after=await page.locator('.clock').innerText()
 assert.notEqual(after,before,'extending the out edge did not change duration')
 await page.getByRole('button',{name:'Undo'}).click()
 assert.equal(await page.locator('.clock').innerText(),before,'drag should undo as one edit')
 const inside=page.getByLabel('In seconds');await inside.fill('1');await inside.press('Tab')
 const trimmed=await page.locator('.clock').innerText()
 const left=page.locator('.trim-in').first();const leftBox=await left.boundingBox();if(!leftBox)throw Error('Missing in handle')
 await page.mouse.move(leftBox.x+leftBox.width/2,leftBox.y+leftBox.height/2)
 await page.mouse.down();await page.mouse.move(leftBox.x+leftBox.width/2+60,leftBox.y+leftBox.height/2,{steps:5});await page.mouse.up()
 assert.notEqual(await page.locator('.clock').innerText(),trimmed,'dragging the in edge did not shorten the clip')
 await page.getByRole('button',{name:'Undo'}).click()
 assert.equal(await page.locator('.clock').innerText(),trimmed,'in edge drag should undo as one edit')
 assert.equal(errors.length,0,errors.join('; '))
 console.log('Direct edge extension, ripple duration and single-step undo passed')
}finally{await browser.close(); await rm(dir,{recursive:true,force:true})}
