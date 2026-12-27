import { chromium, webkit, devices } from 'playwright-core'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

const server = createServer(async (req,res) => {
  const file = req.url === '/' ? 'index.html' : req.url.slice(1)
  if (!/^(index.html|sw.js|manifest.webmanifest|icon-(192|512).png)$/.test(file)) {
    res.writeHead(404).end()
    return
  }
  res.setHeader('Content-Type', file.endsWith('.js') ? 'application/javascript'
    : file.endsWith('.png') ? 'image/png' : file.endsWith('.webmanifest') ? 'application/manifest+json' : 'text/html')
  res.end(await readFile('dist/site/'+file))
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
try {
  const apple = process.argv.includes('--webkit')
  const b = apple ? await webkit.launch() : await chromium.launch({channel:'chrome'})
  try {
    const page = await b.newPage(devices[apple?'iPhone 15':'Pixel 7'])
    page.setDefaultTimeout(15000)
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    await page.goto('http://127.0.0.1:'+server.address().port+'/')
    await page.locator('.sample').waitFor()
    if (!apple) {
      await page.evaluate(()=>navigator.serviceWorker.ready.then(()=>true))
      await page.context().setOffline(true)
      await page.reload()
    }
    await page.locator('.sample').tap()
    await page.locator('.clip').waitFor()
    await page.getByLabel('Play',{exact:true}).tap()
    await page.waitForFunction(()=>document.querySelector('video').currentTime>0.3)
    await page.getByLabel('Pause',{exact:true}).tap()
    await page.getByText('Split',{exact:true}).tap()
    assert.equal(await page.locator('.clip').count(),2)
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    await page.locator('.export').tap()
    if (apple) assert.equal(await page.getByLabel('Format').inputValue(),'mp4')
    await page.getByLabel('Low power').check()
    assert.ok((await page.innerText('body')).includes('854 × 480'))
    if (!apple) {
      await page.getByText('Start export').tap()
      await page.getByText('Download video').waitFor()
    }
    assert.deepEqual(errors,[])
    console.log(apple?'WebKit: inline playback, touch split, layout, Apple defaults passed':'Chrome: offline reload, touch split, playback, low-power export passed')
  } finally {await b.close()}
} finally {server.close()}
