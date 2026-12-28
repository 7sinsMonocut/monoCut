// Optional agent control: off by default, previewed batches, one undo.
import { run, assert } from './helper.mjs'
await run(async (t, page) => {
  await t.add(t.video('blue', 'blue', { d: 3 }), 1)
  const listed = async () => {
    await page.locator('.menu-bar').getByRole('menuitem', { name: 'Create', exact: true }).click()
    const n = await page.locator('.drop-menu button', { hasText: 'AI edit controls' }).count()
    await page.keyboard.press('Escape')
    return n
  }
  assert.equal(await listed(), 0)
  await t.click('Settings')
  await page.getByLabel(/Agent Control/).check()
  await t.click('Done')
  await t.menu('Create', 'AI edit controls')
  await t.click('Refresh edit context')
  const context = JSON.parse(await page.getByLabel('Edit context').inputValue())
  const batch = { apiVersion: 1, projectId: context.projectId, baseRevision: context.revision, requestId: 'smoke', commands: [{ op: 'setMute', clipId: context.clips[0].id, muted: true }] }
  await page.getByLabel('Agent edit batch').fill(JSON.stringify(batch))
  await t.click('Preview batch')
  assert.match(await page.locator('.agent-result').innerText(), /changedClipIds/)
  await t.click('Apply batch')
  assert.match(await page.locator('.agent-result').innerText(), /Changes applied/)
  assert.match(await page.locator('.clip').getAttribute('class'), /muted/)
  await t.click('Undo agent batch')
  assert.doesNotMatch(await page.locator('.clip').getAttribute('class'), /muted/)
  await t.click('Close')
  await t.click('Settings')
  await page.getByLabel(/Agent Control/).uncheck()
  await t.click('Done')
  assert.equal(await listed(), 0)
  console.log('Agent permission, context, preview, apply and undo')
})
