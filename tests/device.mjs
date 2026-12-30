// What does not work on a device is left out: a plain browser, a cheap phone, a strong phone, the Android app, no WebGL2, a slow preview.
import { devices } from 'playwright-core'
import { run, assert } from './helper.mjs'
const { defaultBrowserType, ...pixel } = devices['Pixel 7']
/** Open the editor on a device that says this about itself. */
const on = (about, context, work) => run(async (t, page, dir) => {
  await page.addInitScript((a) => {
    for (const [name, value] of Object.entries(a.navigator ?? {})) Object.defineProperty(Navigator.prototype, name, { get: () => value })
    if (a.app) window.MonoCutFiles = {}
    if (a.flat) { const real = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (kind, ...r) { return /webgl/.test(kind) ? null : real.call(this, kind, ...r) } }
    if (a.slow) { const real = window.requestAnimationFrame; window.requestAnimationFrame = (f) => real(() => setTimeout(() => f(performance.now()), a.slow)) }
  }, about)
  await page.reload()
  await page.getByRole('button', { name: 'Create project', exact: true }).first().click()
  const tabs = () => page.locator('.shelf-tabs button').allInnerTexts().then((l) => l.map((x) => x.trim())),
    tab = (n) => page.locator('.shelf-tabs').getByText(n, { exact: true }).click(),
    menus = () => page.locator('.menu-place > button').allInnerTexts(),
    items = async (n) => { await page.getByRole('menuitem', { name: n, exact: true }).click(); const l = await page.locator('.drop-menu button span').allInnerTexts(); await page.locator('.menu-back').click({ position: { x: 5, y: 400 } }); return l },
    tools = async () => (await tab('Tools'), await page.locator('.tool-row b').allInnerTexts())
  await work({ t, page, dir, tabs, tab, menus, items, tools })
}, { start: false, ...context })
const has = (list, ...names) => names.filter((n) => list.some((x) => x.includes(n)))

await Promise.all([
  // A computer without Local Tools: only the tools that need a model are gone, and can be brought back.
  on({ navigator: { deviceMemory: 8, hardwareConcurrency: 8 } }, {}, async ({ t, page, tabs, tab, items, tools }) => {
    assert.equal((await tabs()).length, 12)
    assert.deepEqual(has(await tools(), 'Remove the background', 'Make a picture', 'Lip sync', 'Manga recap', 'Voice-over'), ['Lip sync', 'Manga recap', 'Voice-over'])
    assert.deepEqual(has(await items('Create'), 'local model', 'music video', 'Fill an area'), ['music video'])
    await t.add(t.video('film', '0x2040c0'), 1)
    await page.locator('.clip').first().click()
    await page.getByRole('button', { name: 'Smooth slow motion…' }).waitFor()
    assert.equal(await page.getByRole('button', { name: /^(Remove the background|Another world|Fill an area)…$/ }).count(), 0, 'not in the clip panel')
    await page.keyboard.press('Control+k')
    await page.locator('.palette input').fill('background with a local')
    assert.equal(await page.locator('.palette button', { hasText: 'Remove the background' }).count(), 0, 'not in the search')
    await page.keyboard.press('Escape')
    await page.locator('.elsewhere summary').click()
    assert.match(await page.locator('.elsewhere').innerText(), /Local Tools on a computer: .*Remove the background/)
    await page.getByRole('button', { name: 'Show everything' }).click()
    await page.locator('.tool-row', { hasText: 'Remove the background' }).waitFor()
    assert.equal(await page.locator('.elsewhere').count(), 0)
    await page.reload()
    await page.getByRole('button', { name: 'Create project', exact: true }).first().click()
    await tab('Tools')
    await page.locator('.tool-row', { hasText: 'Remove the background' }).waitFor()
  }),
  // A cheap phone, in the Android app.
  on({ navigator: { deviceMemory: 3, hardwareConcurrency: 8 }, app: true }, pixel, async ({ t, page, tabs, tab, menus, items, tools }) => {
    assert.deepEqual(has(await tabs(), '3D', 'Extensions', 'Media', 'Effects', 'Avatar'), ['Media', 'Effects', 'Avatar'])
    assert.ok(!(await menus()).includes('3D'))
    assert.deepEqual(has(await tools(), 'Voice-over', 'Color scopes', 'Manga recap', 'Music video', 'Thumbnail'), ['Music video', 'Thumbnail'])
    assert.deepEqual(has(await items('Window'), 'Audio workspace', '3D workspace', 'Reset the panel'), ['Audio workspace'])
    await tab('Avatar')
    assert.equal(await page.getByRole('button', { name: /VRM|streaming|Live/ }).count(), 0)
    await tab('Audio')
    assert.equal(await page.getByRole('button', { name: 'Record a voice-over' }).count(), 0)
    await t.add(t.video('film', '0x2040c0'), 1)
    await page.locator('.clip').first().click()
    await page.getByRole('button', { name: 'Freeze frame' }).waitFor()
    assert.equal(await page.getByRole('button', { name: 'Smooth slow motion…' }).count(), 0, 'not in the clip panel')
    await t.add(t.image('p', '0xc02020', '1920x1080'), 2)
    await page.locator('.export').click()
    assert.ok(await page.getByLabel('Low power').isChecked())
    await page.getByLabel('Low power').uncheck()
    assert.equal(await page.getByLabel('Format').inputValue(), 'mp4')
    assert.deepEqual(await page.getByLabel('Longest side').locator('option').allInnerTexts(), ['854 px', '1280 px'])
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scrolling')
    if (process.env.SHOT) { await page.keyboard.press('Escape'); await page.locator('[role=dialog] [aria-label=Close], [role=dialog] [title=Close]').first().click().catch(() => {}); await tab('Tools'); await page.locator('.elsewhere summary').click(); await page.screenshot({ path: process.env.SHOT, fullPage: true }) }
  }),
  // A strong phone in the browser keeps 3D and the microphone.
  on({ navigator: { deviceMemory: 8, hardwareConcurrency: 8 } }, pixel, async ({ tabs, tools }) => {
    assert.deepEqual(has(await tabs(), '3D', 'Extensions'), ['3D'])
    assert.deepEqual(has(await tools(), 'Voice-over', 'Manga recap', 'Color scopes'), ['Voice-over', 'Manga recap'])
  }),
  // Without WebGL2 there are no effects, colors or 3D.
  on({ navigator: { deviceMemory: 8, hardwareConcurrency: 8 }, flat: true }, {}, async ({ tabs, menus, items }) => {
    assert.deepEqual(has(await tabs(), '3D', 'Effects', 'Transitions'), ['Transitions'])
    assert.deepEqual(has(await menus(), '3D', 'Clip'), ['Clip'])
    assert.deepEqual(await items('Color'), ['Show color scopes'])
  }),
  // A device that cannot keep up plays a smaller picture, and shows it sharp again when it stops.
  on({ navigator: { deviceMemory: 8, hardwareConcurrency: 8 }, slow: 90 }, {}, async ({ t, page }) => {
    await t.add(t.video('film', '0x2040c0', { d: 8, s: '1280x720' }), 1)
    const wide = () => page.locator('#monitor').evaluate((c) => c.width), full = await wide()
    await page.getByRole('button', { name: 'Play', exact: true }).click()
    await page.waitForFunction((w) => document.querySelector('#monitor').width < w * 0.8, full)
    await page.getByRole('button', { name: 'Pause', exact: true }).click()
    await page.waitForFunction((w) => document.querySelector('#monitor').width === w, full)
  }),
])
console.log('Plain browser, cheap phone in the app, strong phone, no WebGL2, slow preview')
