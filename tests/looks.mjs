// The looks liquid glass and Android 17: off at first, chosen in the settings or the menu, kept after a restart, and never in the picture.
import { run, assert } from './helper.mjs'
await run(async (t, page) => {
  const look = () => page.evaluate(() => document.documentElement.dataset.look ?? '')
  const style = (selector, name) => page.locator(selector).first().evaluate((e, name) => getComputedStyle(e)[name], name)
  await t.add([t.video('teal', '#208070', { d: 2, tone: 0 })], 1)
  await t.seek(500)
  const before = await t.color()
  assert.equal(await look(), '', 'the usual look is the default')
  assert.equal(await style('.shelf', 'borderTopLeftRadius'), '4px')

  const choose = async (id) => {
    await t.click('Settings')
    await page.getByLabel(/^Look/).selectOption(id)
    await page.waitForFunction((id) => (document.documentElement.dataset.look ?? '') === id, id)
    await t.click('Close')
  }
  await choose('android')
  assert.deepEqual(await t.color(), before, 'the picture keeps its colors in the Android look')
  await choose('glass')
  assert.equal(await style('.shelf', 'borderTopLeftRadius'), '20px')
  assert.deepEqual(await t.color(), before, 'the picture keeps its colors')

  // Floating menus blur, and Chromium bends their rim.
  await page.locator('.menu-bar').getByRole('menuitem', { name: 'Window', exact: true }).click()
  await page.waitForFunction(() => /lens\d/.test(getComputedStyle(document.querySelector('.drop-menu')).backdropFilter))
  const id = (await style('.drop-menu', 'backdropFilter')).match(/lens\d+/)[0]
  assert.equal(await page.locator('#' + id).count(), 1, 'its lens exists')
  await page.keyboard.press('Escape')

  // Nothing is cut off: every button of the header stays inside the window, in both looks.
  for (const [id, width] of [['glass', 1440], ['glass', 1366], ['glass', 1280], ['glass', 1024], ['android', 1024], ['android', 1280], ['android', 1366], ['android', 1440], ['', 1024], ['', 1280], ['', 1366], ['glass', 1440]]) {
    await page.setViewportSize({ width, height: 800 })
    if ((await look()) !== id) await choose(id)
    const out = await page.evaluate(() => [...document.querySelectorAll('.editor-header button, .tools button, .transport button')].filter((b) => b.offsetWidth && (b.getBoundingClientRect().right > innerWidth || b.getBoundingClientRect().left < 0)).map((b) => b.title || b.innerText))
    assert.deepEqual(out, [], `inside the window at ${width}, look “${id}”`)
  }

  await page.waitForTimeout(1200)
  await page.reload()
  await page.locator('.project-home').waitFor()
  assert.equal(await look(), 'glass', 'kept after a restart')
  await t.click('Create project')

  // The menu goes from one look to the next.
  await choose('tinted')
  const flip = async (to) => {
    await page.locator('.menu-bar').getByRole('menuitem', { name: 'Window', exact: true }).click()
    await page.locator('.drop-menu button', { hasText: 'Next look' }).click()
    await page.waitForFunction((to) => (document.documentElement.dataset.look ?? '') === to, to)
  }
  await flip('android')
  assert.equal(await style('.shelf', 'borderTopLeftRadius'), '24px')
  await flip('')
  assert.equal(await style('.shelf', 'borderTopLeftRadius'), '4px')
  assert.equal(await page.evaluate(() => getComputedStyle(document.body, '::before').content), 'none', 'no wallpaper left')
  await flip('glass')

  // Movement follows the system, unless the settings say otherwise. A closed menu shrinks away and leaves nothing behind.
  const motion = (want) => page.waitForFunction((want) => document.documentElement.dataset.motion === want, want)
  await motion('on')
  await page.evaluate(() => {
    window.ghosts = 0
    new MutationObserver((l) => l.forEach((m) => m.addedNodes.forEach((n) => n.className === 'ghost' && window.ghosts++))).observe(document.body, { childList: true })
  })
  const openAndClose = async () => {
    const bar = page.locator('.menu-bar').getByRole('menuitem', { name: 'Edit', exact: true })
    await bar.click()
    await page.locator('.drop-menu').waitFor()
    await page.waitForTimeout(200)
    await bar.click()
    await page.waitForFunction(() => !document.querySelector('.drop-menu, .ghost'))
    return page.evaluate(() => window.ghosts)
  }
  assert.equal(await openAndClose(), 1, 'one closing drop')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await motion('off')
  const moves = async (id) => {
    await t.click('Settings')
    await page.getByLabel(/^Animations/).selectOption(id)
    await page.waitForFunction((on) => document.documentElement.dataset.motion === on, id)
    await t.click('Close')
  }
  await moves('on')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await moves('off')
  const had = await page.evaluate(() => window.ghosts)
  assert.equal(await openAndClose(), had, 'nothing moves')
  await moves('on')

  // A phone gets a floating bar of tabs, and a tap brings the tools into view.
  await page.setViewportSize({ width: 412, height: 860 })
  assert.equal(await style('.shelf-tabs', 'position'), 'fixed')
  await page.locator('.shelf-tabs button', { hasText: 'Text' }).click()
  await page.waitForFunction(() => {
    const top = document.querySelector('.shelf-body').getBoundingClientRect().top
    return top > 0 && top < innerHeight * 0.75
  })
  // A window lies over the preview and the tabs, in every look.
  for (const id of ['glass', 'android', '']) {
    if ((await look()) !== id) await page.evaluate((id) => (id ? (document.documentElement.dataset.look = id) : delete document.documentElement.dataset.look), id)
    await page.evaluate(() => scrollTo(0, 0))
    await page.locator('.menu-bar').getByRole('menuitem', { name: 'File', exact: true }).click()
    await page.locator('.drop-menu button', { hasText: 'Export' }).first().click()
    const window = page.locator('[role=dialog]')
    await window.waitFor()
    await page.waitForTimeout(600)
    const covered = await window.evaluate((d) => {
      const b = d.getBoundingClientRect(), hidden = []
      for (let y = Math.max(0, b.top) + 12; y < Math.min(innerHeight, b.bottom) - 12; y += 40) if (!d.contains(document.elementFromPoint(b.x + b.width / 2, y))) hidden.push(Math.round(y))
      return hidden
    })
    assert.deepEqual(covered, [], `nothing lies over the window in the look “${id}”`)
    await t.click('Close')
  }
  console.log('Classic first, glass and tinted, picture unchanged, lenses, restart, menu switch, movement, phone tabs: ok')
})
