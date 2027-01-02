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
// Start in Video with no Music drafts. Fail the first Music write when
// importing its soundtrack, decline replacement, then retry the same transfer.
async function cancelTransfer() {
  const handoff = await browser.newPage()
  handoff.on('pageerror', (e) => errors.push(e.message))
  handoff.setDefaultTimeout(15000)
  await handoff.addInitScript(() => {
    if (new URLSearchParams(location.search).has('transfer')) {
      const put = IDBObjectStore.prototype.put
      let fail = true
      IDBObjectStore.prototype.put = function (...args) {
        const result = put.apply(this, args)
        if (this.name === 'titles') performance.mark('checkpoint')
        if (fail && this.name === 'index' && this.transaction.objectStoreNames.contains('docs')) {
          fail = false
          this.transaction.abort()
        }
        return result
      }
    }
  })
  await handoff.goto(url + '/?video')
  await handoff.locator('.vt-clip').first().waitFor()
  const click = (name: string) => handoff.getByRole('button', { name, exact: true }).click()
  await click('Save or share')
  await click('Send to workspace')
  await click('Open soundtrack in Music')
  const createSong = handoff.getByRole('button', { name: 'Create new song', exact: true })
  await createSong.waitFor({ timeout: 60000 })
  await handoff.locator('[role=alert]').filter({ hasText: 'Autosave failed' }).waitFor({ state: 'attached' })
  const transfer = handoff.url()
  assert.match(transfer, /transfer=/)
  const request = handoff.waitForEvent('dialog')
  const create = createSong.click()
  const confirm = await request
  assert.equal(confirm.type(), 'confirm')
  await confirm.dismiss()
  await create
  await createSong.waitFor()
  assert.equal(handoff.url(), transfer)
  assert.equal(await handoff.locator('.pic-view').count(), 0)
  const checkpoints = () => handoff.evaluate(() => performance.getEntriesByName('checkpoint').length)
  assert.equal(await checkpoints(), 0)
  await handoff.setViewportSize({ width: 320, height: 568 })
  const actions = handoff.getByRole('dialog').locator('.save-recovery')
  assert.ok(await actions.evaluate((el) => el.scrollWidth <= el.clientWidth))
  const [copy] = await Promise.all([handoff.waitForEvent('download'), click('Download .forma')])
  assert.ok(readProject(await readFile(await copy.path(), 'utf8')).tracks[0].clips.length > 0)
  assert.equal(handoff.url(), transfer)
  await click('Retry save')
  await handoff.locator('.saved[title^=Autosaved]').waitFor({ state: 'attached' })
  assert.equal(handoff.url(), transfer)
  await createSong.click()
  await createSong.waitFor({ state: 'detached' })
  assert.equal(await checkpoints(), 1)
  await handoff.locator('.saved[title^=Autosaved]').waitFor({ state: 'attached' })
  assert.doesNotMatch(handoff.url(), /transfer=/)
  assert.equal(await handoff.locator('.region').count(), 1)
  assert.deepEqual(errors, [])
}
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
  await btn('File menu').click()
  await btn('Rename…').click()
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
  await btn('File menu').click()
  await btn('New project').click()
  await p.getByLabel('Name', { exact: true }).fill('Replacement')
  const next = p.waitForEvent('dialog')
  const create = btn('Create project').click()
  const confirm = await next
  assert.equal(confirm.type(), 'confirm')
  await confirm.dismiss()
  await create
  assert.equal(await p.getByLabel('Name', { exact: true }).inputValue(), 'Replacement')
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
  await cancelTransfer()
  console.log('PASS · Failed write, reload guard, recovery, retry and cancelable Video-to-Music transfer.')
} finally {
  await browser.close()
}
