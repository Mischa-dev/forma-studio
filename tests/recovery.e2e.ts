import { chromium } from 'playwright-core'
import { mkdtemp } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'

// Only a brand-new disposable profile and loopback production build. Never
// interrupt a user's browser or target a remote Studio for a crash drill.
const url = process.env.STUDIO_URL || 'http://127.0.0.1:37646'
assert.ok(['127.0.0.1', 'localhost'].includes(new URL(url).hostname))
const profile = await mkdtemp(join(tmpdir(), 'forma-recovery-'))
const start = () =>
  chromium.launchPersistentContext(profile, {
    executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
    viewport: { width: 1440, height: 900 },
  })
let ctx = await start()
let page = ctx.pages()[0]
const saved = () => page.locator('.s-title small', { hasText: 'Saved' }).waitFor({ state: 'attached' })
const click = (name: string) => page.getByRole('button', { name, exact: true }).first().click()
async function title(name: string) {
  await page.locator('.s-title').click()
  await page.getByLabel('Project name').fill(name)
  await click('Rename')
  await saved()
}
try {
  page.setDefaultTimeout(8000)
  await page.goto(url + '/?photo&demo')
  await click('Noir')
  await saved()
  const link = page.url()
  await title('After autosave')
  await page.keyboard.press('t')
  await page.locator('.s-stage').click()
  await page.getByLabel('Edit text').fill('Blue hour')
  await page.getByLabel('Edit text').press('Tab')
  await saved()
  const cdp = await ctx.newCDPSession(page)
  const crashed = page.waitForEvent('crash')
  void cdp.send('Page.crash').catch(() => {})
  await crashed
  await ctx.close()
  ctx = await start()
  page = ctx.pages()[0]
  page.setDefaultTimeout(9000)
  await page.clock.install()
  await page.goto(link)
  await saved()
  assert.equal(await page.locator('.s-title span').textContent(), 'After autosave')
  await click('Blue hour')
  assert.equal(await page.getByLabel('Edit text').inputValue(), 'Blue hour')
  console.log('PASS renderer crash and fresh browser process reopened the autosaved text and title')
  await click('Version history')
  await page.getByLabel('Version name').fill('First light')
  await click('Save version')
  await page.locator('.s-version', { hasText: 'First light' }).waitFor()
  await click('Close')
  await click('Blue hour')
  await page.getByLabel('Edit text').fill('Golden hour')
  await page.getByLabel('Edit text').press('Tab')
  await click('Transform')
  await page.getByLabel('Position X', { exact: true }).fill('457')
  await page.getByLabel('Position X', { exact: true }).press('Enter')
  await saved()
  await click('Version history')
  await click('Compare')
  const select = page.getByLabel('Recover item')
  const value = await select.locator('option', { hasText: 'Blue hour' }).first().getAttribute('value')
  assert.ok(value)
  await select.selectOption(value)
  await click('Restore Text only')
  await saved()
  await click('Blue hour')
  assert.equal(await page.getByLabel('Edit text').inputValue(), 'Blue hour')
  if (!(await page.getByLabel('Position X', { exact: true }).isVisible())) await click('Transform')
  assert.equal(await page.getByLabel('Position X', { exact: true }).inputValue(), '457')
  await page.keyboard.press('Control+z')
  await saved()
  await click('Golden hour')
  assert.equal(await page.getByLabel('Edit text').inputValue(), 'Golden hour')
  console.log('PASS restored older text without reverting the newer position, then undid just that merge')
  for (let n = 1; n <= 7; n++) {
    await title('Color pass ' + n)
    await page.clock.fastForward(11 * 60000)
    await page.waitForFunction(async (n) => {
      const db = await new Promise<IDBDatabase>((resolve) => {
        const r = indexedDB.open('forma-suite-v1-local')
        r.onsuccess = () => resolve(r.result)
      })
      const range = db
        .transaction('versions')
        .objectStore('versions')
        .get(location.hash.split('=')[1] + ':automatic')
      return new Promise<boolean>((resolve) => {
        range.onsuccess = () => {
          db.close()
          resolve(range.result?.[0]?.doc.name === 'Color pass ' + n)
        }
      })
    }, n)
  }
  await click('Version history')
  const rows = page.locator('.s-version')
  await rows.filter({ hasText: 'First light' }).waitFor()
  assert.equal(await rows.count(), 6)
  assert.equal(await rows.filter({ hasText: 'Automatic' }).count(), 5)
  assert.equal(await rows.filter({ hasText: 'Color pass 2' }).count(), 0)
  const row = rows.filter({ hasText: 'Color pass 4' })
  await row.getByRole('button', { name: 'Restore', exact: true }).click()
  await row.getByRole('button', { name: 'Confirm restore' }).click()
  await page.getByRole('dialog').waitFor({ state: 'detached' })
  await saved()
  assert.equal(await page.locator('.s-title span').textContent(), 'Color pass 4')
  console.log(
    'PASS seven timed saves retained five autos plus the named version and reopened the right checkpoint',
  )
} catch (err) {
  console.error(
    await page
      .locator('body')
      .innerText({ timeout: 800 })
      .then((x) => x.slice(-530))
      .catch(() => ''),
  )
  throw err
} finally {
  await ctx.close()
}
