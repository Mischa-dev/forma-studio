import { chromium, type Page } from 'playwright-core'
import { strict as assert } from 'node:assert'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const url = process.env.STUDIO_URL || 'http://127.0.0.1:3000'
const context = await browser.newContext()
context.setDefaultTimeout(15000)
const errors: string[] = []
context.on('page', (p) => p.on('pageerror', (e) => errors.push(e.message)))
const btn = (p: Page, name: string) => p.getByRole('button', { name, exact: true }).first()
const saved = (p: Page) => p.locator('.s-title small', { hasText: 'Saved' }).waitFor({ state: 'attached' })
async function checkpoint(p: Page, title: string) {
  await btn(p, 'Version history').click()
  await p.getByLabel('Version name').fill(title)
  await btn(p, 'Save version').click()
  await p.locator('.s-version', { hasText: title }).waitFor()
  await btn(p, 'Close').click()
}
async function restore(p: Page, title: string) {
  await btn(p, 'Version history').click()
  const row = p.locator('.s-version', { hasText: title })
  await row.getByRole('button', { name: 'Restore', exact: true }).click()
  await row.getByRole('button', { name: 'Confirm restore', exact: true }).click()
  await p.getByRole('dialog').waitFor({ state: 'detached' })
  await saved(p)
}
async function rename(p: Page, name: string) {
  await p.locator('.s-title').click()
  await p.getByLabel('Project name').fill(name)
  await btn(p, 'Rename').click()
  await saved(p)
}
try {
  const editor = await context.newPage(),
    library = await context.newPage()
  await editor.goto(url)
  await btn(editor, 'New Photo project').click()
  await editor.getByLabel('Project name').fill('First frame')
  await btn(editor, 'Create project').click()
  await saved(editor)
  const link = editor.url()
  // Rapid snapshots can share a millisecond, especially with reduced clock precision.
  await editor.clock.setFixedTime(new Date('2026-06-04T19:08:11Z'))
  await checkpoint(editor, 'Clean')
  await rename(editor, 'Color pass')
  await checkpoint(editor, 'Tint')
  await restore(editor, 'Clean')
  assert.equal(
    await editor.locator('.s-title span').textContent(),
    'First frame',
    'Restored the wrong version from the same clock tick',
  )
  await editor.reload()
  await saved(editor)
  assert.equal(await editor.locator('.s-title span').textContent(), 'First frame')

  // A legacy on-device library can have two existing rows with the same key.
  await editor.evaluate(async () => {
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('forma-suite-v1-local')
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const db = request.result
        const tx = db.transaction(['versions', 'index'], 'readwrite')
        const id = location.hash.split('=')[1]
        const versions = tx.objectStore('versions')
        const history = versions.get(id)
        history.onsuccess = () => {
          const rows = history.result
          rows[0].seq = rows[1].seq
          versions.put(rows, id)
        }
        const entries = tx.objectStore('index')
        const entry = entries.get(id)
        entry.onsuccess = () => {
          const { stamp, ...legacy } = entry.result
          entries.put(legacy, id)
        }
        tx.oncomplete = () => {
          db.close()
          resolve()
        }
        tx.onabort = () => reject(tx.error)
      }
    })
  })
  await restore(editor, 'Tint')
  assert.equal(await editor.locator('.s-title span').textContent(), 'Color pass')
  await restore(editor, 'Clean')
  assert.equal(await editor.locator('.s-title span').textContent(), 'First frame')
  await library.goto(url)
  const old = btn(library, 'Delete First frame')
  await old.waitFor()
  // Keep the confirmation open while another tab writes a later draft.
  const pending = library.waitForEvent('dialog')
  const click = old.click()
  const prompt = await pending
  await rename(editor, 'Final frame')
  await prompt.accept()
  await click
  await old.waitFor({ state: 'detached' })
  assert.equal(
    await btn(library, 'Delete Final frame').count(),
    1,
    'Stale confirmation deleted the newer project',
  )
  await library
    .getByRole('alert')
    .filter({ hasText: /changed/ })
    .waitFor()
  await library.reload()
  await btn(library, 'Delete Final frame').waitFor()
  await editor.reload()
  await saved(editor)
  assert.equal(await editor.locator('.s-title span').textContent(), 'Final frame')

  // The title and project timestamp stay fixed when only history changes.
  const other = await context.newPage()
  await other.goto(link)
  await saved(other)
  const hold = library.waitForEvent('dialog')
  const deleting = btn(library, 'Delete Final frame').click()
  const confirming = await hold
  await Promise.all([checkpoint(editor, 'One'), checkpoint(other, 'Two')])
  await confirming.accept()
  await deleting
  await library
    .getByRole('alert')
    .filter({ hasText: /changed/ })
    .waitFor()
  await library.reload()
  await btn(library, 'Delete Final frame').waitFor()
  await editor.reload()
  await saved(editor)
  await btn(editor, 'Version history').click()
  const versions = editor.locator('.s-version')
  for (const title of ['Clean', 'Tint', 'One', 'Two']) await versions.filter({ hasText: title }).waitFor()
  assert.equal(await versions.count(), 4)
  await btn(editor, 'Close').click()
  await rename(editor, 'Third cut')
  // Headless Chromium tabs can stay logically visible. Model a returning tab explicitly.
  await library.evaluate(() => window.dispatchEvent(new Event('focus')))
  await btn(library, 'Delete Third cut').waitFor()
  library.once('dialog', (d) => d.accept())
  await btn(library, 'Delete Third cut').click()
  await library.getByText(/Your recent projects/).waitFor()
  await library.reload()
  await library.getByText(/Your recent projects/).waitFor()
  assert.deepEqual(errors, [])
  console.log(
    'PASS · Distinct rapid versions, concurrent snapshots, stale confirmations, returning home and current delete.',
  )
} finally {
  await browser.close()
}
