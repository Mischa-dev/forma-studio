import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
page.setDefaultTimeout(7000)
const click = (name: string) => page.getByRole('button', { name, exact: true }).first().click()
const versions = async () => {
  await click('Project menu')
  await click('Project versions')
}
try {
  await page.goto((process.env.STUDIO_URL || 'http://127.0.0.1:37646') + '/?studio')
  const level = page.locator('.track-controls input[type=range]').first()
  const old = await level.inputValue()
  await versions()
  await page.getByPlaceholder('Version name').fill('Soft opening')
  await click('Save version')
  await page
    .getByText(/Soft opening/)
    .first()
    .waitFor()
  await click('Close dialog')
  await level.press(Number(old) > 0.5 ? 'ArrowLeft' : 'ArrowRight')
  const next = await level.inputValue()
  assert.notEqual(old, next)
  const mute = page.locator('.track-controls [aria-label^="Mute "]').nth(1)
  await mute.click()
  const state = await mute.getAttribute('aria-pressed')
  await versions()
  await click('Recover part')
  await click('Restore Level only')
  await page.locator('.recover-track').waitFor({ state: 'detached' })
  assert.equal(await level.inputValue(), old)
  assert.equal(await mute.getAttribute('aria-pressed'), state)
  await page.keyboard.press('Control+z')
  assert.equal(await level.inputValue(), next)
  assert.equal(await mute.getAttribute('aria-pressed'), state)
  console.log('PASS recovered one fader from a named mix and undid it without touching another channel')
} finally {
  await browser.close()
}
