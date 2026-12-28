// Menus, workspaces, timeline tools, key sets, own keys, label colors and panel sizes.
import { run, assert } from './helper.mjs'
await run(async (t, page) => {
  await t.add([t.video('one', 'red', { d: 4 }), t.video('two', 'blue', { d: 4 })], 2)
  const clips = page.locator('.clip')
  const width = async (n) => (await clips.nth(n).boundingBox()).width
  const count = (n) => page.waitForFunction((n) => document.querySelectorAll('.clip').length === n, n)
  const key = (k) => page.keyboard.press(k)
  const tool = (id) => page.waitForFunction((id) => document.querySelector('.timeline').dataset.tool === id, id)
  const drag = async (x, y, dx) => {
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + dx / 2, y)
    await page.mouse.move(x + dx, y)
    await page.mouse.up()
  }
  const middle = async (item, part = 0.5) => { const b = await item.boundingBox(); return [b.x + b.width * part, b.y + b.height * 0.5, b] }

  // Razor: cuts where it is clicked, the playhead stays.
  await t.seek(1000)
  const before = await t.clock()
  await key('c')
  await tool('razor')
  await page.mouse.click(...(await middle(clips.nth(1))).slice(0, 2))
  await count(3)
  assert.equal(await t.clock(), before)
  await key('Control+z')
  await count(2)

  // Rate stretch: a shorter clip plays faster, with the same footage.
  await key('r')
  await tool('stretch')
  let [, y, b] = await middle(clips.nth(1))
  const first = await width(1)
  await drag(b.x + b.width - 3, y, -b.width / 2)
  await page.locator('.clip').nth(1).locator('em', { hasText: '×' }).waitFor()
  const speed = parseFloat(await clips.nth(1).locator('em').innerText())
  assert.ok(speed > 1.85 && speed < 2.15, 'about twice as fast: ' + speed)
  await key('Control+z')
  await page.waitForFunction(() => !document.querySelector('.clip em'))
  assert.ok(Math.abs((await width(1)) - first) < 3)

  // Track select: text moves together from the pressed one on.
  await key('v')
  for (const at of [500, 5000]) { await t.seek(at); await key('t') }
  const bars = page.locator('.mt-bar-text')
  await bars.nth(1).waitFor()
  const starts = async () => [(await bars.nth(0).boundingBox()).x, (await bars.nth(1).boundingBox()).x]
  const old = await starts()
  await key('a')
  await tool('push')
  await drag(old[0] + 40, (await middle(bars.nth(0)))[1], 60)
  const now = await starts()
  assert.ok(Math.abs(now[0] - old[0] - (now[1] - old[1])) < 2 && now[0] - old[0] > 40, `both moved: ${old} to ${now}`)
  await key('Escape')
  await tool('select')

  // Label colors.
  await clips.first().click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Mango' }).click()
  await page.locator('.clip.label-mango').waitFor()

  // Menus come from the same list and show the keys in use.
  const menu = (name) => page.getByRole('menuitem', { name, exact: true }).click()
  await menu('Clip')
  const split = page.locator('.drop-menu button', { hasText: 'Split at playhead' })
  assert.equal(await split.locator('kbd').innerText(), 'S')
  await key('Escape')
  await page.locator('.drop-menu').waitFor({ state: 'detached' })

  // Premiere keys: S snaps, Ctrl+K cuts.
  await key('?')
  await page.locator('[role=dialog] select').selectOption('premiere')
  await key('Escape')
  await page.locator('[role=dialog]').waitFor({ state: 'detached' })
  const snap = page.getByRole('button', { name: 'Snap', exact: true })
  await key('s')
  await page.waitForFunction(() => document.querySelector('.tools [aria-pressed=false][title^=Snap]'))
  assert.match(await snap.getAttribute('title'), /\(S\)/)
  await t.seek(2000)
  await clips.first().click()
  await t.seek(2000)
  await key('Control+k')
  await count(3)
  // Own keys win over the set.
  await t.click('Settings')
  await t.click('Edit as JSON')
  const area = page.getByLabel('Settings as JSON')
  assert.match(await area.inputValue(), /"keyboard.set": "premiere"/)
  await area.fill('{ "keyboard.set": "premiere", "keyboard.custom": { "split": "shift+x" } }')
  await t.click('Save the settings')
  await t.click('Close')
  await t.seek(1000)
  await key('Shift+X')
  await count(4)

  // Workspaces, and panels that keep their size.
  const shelf = async () => (await page.locator('.shelf').boundingBox()).width
  const usual = await shelf()
  const bar = await page.locator('.splitter[data-size=left]').boundingBox()
  await drag(bar.x + 2, bar.y + 100, 80)
  assert.ok(Math.abs((await shelf()) - usual - 80) < 3, 'wider shelf')
  await key('Alt+6')
  await page.locator('.shelf').waitFor({ state: 'hidden' })
  await key('Alt+1')
  await page.locator('.shelf').waitFor()
  assert.ok(Math.abs((await shelf()) - usual - 80) < 3, 'kept for this workspace')
  await menu('Window')
  await page.getByRole('menuitem', { name: 'Reset the panel sizes' }).click()
  await page.waitForFunction((w) => Math.abs(document.querySelector('.shelf').getBoundingClientRect().width - w) < 2, usual)
  await page.locator('.monitor').hover()
  await key('`')
  await page.locator('.timeline').waitFor({ state: 'hidden' })
  await key('`')
  await page.locator('.timeline').waitFor()
  console.log('Razor, rate stretch, track select, labels, menus, Premiere keys, own keys, workspaces and panel sizes')
})
