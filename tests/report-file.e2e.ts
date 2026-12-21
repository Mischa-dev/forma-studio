import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { unzipSync, strFromU8 } from 'fflate'

// Without accounts there is no inbox. The report becomes one file to send.
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
try {
  const page = await browser.newPage()
  page.setDefaultTimeout(15000)
  const url = process.env.STUDIO_URL || 'http://127.0.0.1:3000'
  await page.goto(url)
  await page.getByRole('button', { name: 'Report a problem' }).click()
  const panel = page.getByRole('dialog', { name: 'Report a problem' })
  const save = panel.getByRole('button', { name: 'Save report file' })
  assert.ok(await save.isDisabled())
  await panel.getByLabel('What went wrong?').fill('My project vanished')
  await panel.getByText('Nothing leaves this device by itself.').waitFor()
  const waiting = page.waitForEvent('download')
  await save.click()
  const files = unzipSync(await readFile(await (await waiting).path()))
  assert.match(strFromU8(files['report.txt']), /My project vanished[^]*Where: Studio home[^]*Browser: /)
  await panel.getByText('Report saved').waitFor()
  assert.equal((await page.request.get(url + '/api/reports')).status(), 404)
  await panel.getByRole('button', { name: 'Done' }).click()

  // A workspace that fails to load leads straight to a report naming the error.
  await page.route('**/assets/MusicStudio-*.js', (route) => route.abort())
  await page.goto(url + '/?studio')
  await page.getByText('Forma ran into a problem').waitFor()
  await page.getByRole('button', { name: 'Report a problem' }).click()
  await panel.getByText(/dynamically imported module/).waitFor({ state: 'attached' })
} finally {
  await browser.close()
}
