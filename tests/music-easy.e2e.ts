import { strict as assert } from 'node:assert'
import { chromium } from 'playwright-core'

// The first things someone new does in Music: add a track, fill a beat, and look for a sound in their own words.
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const url = process.env.STUDIO_URL || 'http://127.0.0.1:3000'
const errors: string[] = []
const p = await browser.newPage({ viewport: { width: 1440, height: 900 } })
p.setDefaultTimeout(15000)
p.on('pageerror', (e) => errors.push(e.message))
const btn = (name: string) => p.getByRole('button', { name, exact: true })
try {
  await p.goto(url + '/?studio&new')
  await btn('Create project').click()
  await btn('Save or share').waitFor()

  // Six choices, and the rest behind one button. All of it fits without scrolling.
  await btn('Add track').first().click()
  const dialog = p.getByRole('dialog', { name: 'Add track' })
  const options = dialog.locator('.option')
  await options.first().waitFor()
  assert.equal(await options.count(), 6)
  assert.ok(await dialog.evaluate((d) => d.scrollHeight <= d.clientHeight + 1))
  if (process.env.TEST_SHOTS) await p.screenshot({ path: '/tmp/add-track.png' })
  await btn('More instruments').click()
  await options.nth(14).waitFor()
  await btn('Fewer instruments').click()
  await options.filter({ hasText: 'Drum Kit' }).click()

  // A new drum track has no beat yet. "Edit beat" makes one to fill instead of an empty screen.
  await btn('Edit beat').click()
  await p.locator('.pr-sequencer').waitFor()
  assert.equal(await p.locator('.region').count(), 1)

  const search = p.getByLabel('Search sounds')
  if (!(await search.isVisible())) await p.getByRole('button', { name: /^Sound library/ }).first().click()
  await search.fill('sad guitar')
  await p.locator('.sound-row', { hasText: 'Guitar' }).first().waitFor()
  assert.equal(await p.locator('.sound-near').count(), 0)
  if (process.env.TEST_SHOTS) await p.screenshot({ path: '/tmp/search.png' })
  await search.fill('banjo solo')
  await p.getByText('These are the closest.').waitFor()
  assert.match(await p.locator('.sound-row').first().innerText(), /Banjo/)
  await search.fill('zzzz')
  await btn('Chill beat').click()
  await p.locator('.sound-row').first().waitFor()
  assert.equal(await search.inputValue(), 'Chill beat')
  assert.deepEqual(errors, [])
  console.log('PASS · A short track list, a beat to fill, and sounds found by feeling.')
} finally {
  await browser.close()
}
