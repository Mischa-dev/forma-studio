import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { readProject } from '../src/media'

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const url = process.env.STUDIO_URL || 'http://127.0.0.1:3000'
const p = await browser.newPage({ hasTouch: true })
const errors: string[] = []
p.on('pageerror', (e) => errors.push(e.message))
p.setDefaultTimeout(9000)
const btn = (name: string) => p.getByRole('button', { name, exact: true }).first()
const saved = () => p.locator('.saved[title^=Autosaved]').waitFor({ state: 'attached' })
const name = 'Edited without storage'
try {
  await p.goto(url + '/?studio')
  await saved()
  const before = p.url()
  // Simulate a failed on-device save. Abort this tab's song transaction,
  // not a read or the independent waveform / cover caches.
  const original = await p.evaluateHandle(() => {
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...args) {
      const result = put.apply(this, args)
      if (this.name === 'index' && this.transaction.objectStoreNames.contains('docs'))
        this.transaction.abort()
      return result
    }
    return put
  })
  await btn('Project menu').click()
  await btn('Rename project').click()
  await p.getByLabel('Name', { exact: true }).fill(name)
  await btn('Rename').click()
  const warning = p.getByRole('alert').filter({ hasText: 'Autosave failed' })
  await warning.waitFor()
  const pending = p.waitForEvent('dialog')
  await p.evaluate(() => {
    setTimeout(() => location.reload(), 0)
  })
  const dialog = await pending
  assert.equal(dialog.type(), 'beforeunload')
  await dialog.dismiss()
  assert.equal(p.isClosed(), false)

  // A project switch in the app should not silently drop the draft either.
  await btn('Project menu').click()
  await btn('New project').click()
  await p.getByLabel('Name', { exact: true }).fill('Replacement')
  const next = p.waitForEvent('dialog')
  const create = btn('Create project').click()
  const confirm = await next
  assert.equal(confirm.type(), 'confirm')
  await confirm.dismiss()
  await create
  await p.keyboard.press('Escape')
  assert.ok((await p.title()).startsWith(name))
  await p.setViewportSize({ width: 320, height: 568 })
  assert.ok(await warning.evaluate((el) => el.scrollWidth <= el.clientWidth))
  const [download] = await Promise.all([p.waitForEvent('download'), btn('Download .forma').tap()])
  const recovery = readProject(await readFile(await download.path(), 'utf8'))
  assert.equal(recovery.name, name)
  assert.ok(recovery.tracks[0].clips.length > 0)
  await warning.waitFor()
  await p.evaluate((put) => {
    IDBObjectStore.prototype.put = put
  }, original)
  await btn('Retry save').tap()
  await saved()
  await warning.waitFor({ state: 'detached' })
  assert.equal(p.url(), before)
  const dialogs: string[] = []
  p.on('dialog', async (d) => {
    dialogs.push(d.type())
    await d.accept()
  })
  await p.reload()
  await saved()
  assert.deepEqual(dialogs, [], 'Saved projects should not prompt on reload')
  assert.ok((await p.title()).startsWith(name))
  assert.deepEqual(errors, [])
  console.log('PASS · Failed Music write, leave guard, compact recovery copy, retry and clean reload.')
} finally {
  await browser.close()
}
