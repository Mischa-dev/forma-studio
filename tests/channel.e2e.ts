import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const page = await browser.newPage({ viewport: { width: 1280, height: 820 } })
page.setDefaultTimeout(15000)
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (m) => {
  if (m.text().includes('NaN')) errors.push(m.text())
})
const click = (name: string) => page.getByRole('button', { name, exact: true }).first().click()
try {
  await page.goto((process.env.STUDIO_URL || 'http://127.0.0.1:37646') + '/?studio')
  await page.locator('.strip-trigger').first().click()
  const q = page.getByLabel('Search plug-ins')
  await q.fill('diode')
  await q.press('Enter')
  await click('Play mix')
  await click('Solo channel')
  await click('Solo channel')
  await click('Pause mix')
  await click('Save A')
  await page.locator('.ci-plugin [role=slider]').first().press('ArrowUp')
  await click('Swap A/B')
  await q.fill('rotary')
  await q.press('Enter')
  await click('Move up slot 2')
  await click('Bypass slot 1')
  await q.fill('')
  if (process.env.CAPTURE) await page.screenshot({ path: '/tmp/channel-screen.png' })
  await page.setViewportSize({ width: 360, height: 700 })
  await click('Replace')
  await q.fill('air shelf')
  await q.press('Enter')
  assert.equal(await page.locator('.ci-slot').count(), 2)
  await page.locator('.ci-slot').filter({ hasText: 'Air shelf' }).waitFor()
  assert.ok(await page.locator('.channel-inspector').evaluate((el) => el.scrollWidth <= el.clientWidth))
  if (process.env.CAPTURE) await page.screenshot({ path: '/tmp/channel-mobile.png' })
  await page.getByLabel('Plug-in family').selectOption('Chains')
  await q.fill('hyperpop')
  await q.press('Enter')
  assert.ok((await page.locator('.ci-slot').count()) > 2)
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 1280, height: 820 })
  await click('Add track')
  await page.locator('.options button').filter({ hasText: 'Drum Kit' }).click()
  await page.locator('.dm-bank').filter({ hasText: 'Fluid Standard' }).waitFor()
  for (const [name, sample] of [
    ['Open hat', 'Open hi-hat'],
    ['Closed hat', 'Closed hi-hat'],
    ['Pedal hat', 'Pedal hi-hat'],
    ['Ride bell', 'Ride bell'],
  ]) {
    await click('Play pad ' + name)
    assert.ok((await page.locator('.dm-sample').innerText()).includes(sample))
  }
  await click('Project menu')
  await click('Project versions')
  await page.getByPlaceholder('Version name').fill('Drum comparison')
  await click('Save version')
  await click('Recover part')
  for (const [button, label] of [
    ['Hear current mix', 'Current'],
    ['Hear saved mix', 'Saved'],
  ]) {
    await click(button)
    await page.locator('.recover-track small', { hasText: label + ' · Mix from beat' }).waitFor()
    assert.ok(
      await page
        .locator('.recover-track audio')
        .evaluate((audio: HTMLAudioElement) => audio.src.length > 200000),
    )
  }
  await page.getByLabel('Version region').selectOption({ index: 1 })
  await click('Copy as muted track')
  await page
    .getByText(/Recovered ·/)
    .first()
    .waitFor()
  assert.deepEqual(errors, [])
  console.log('PASS track inserts, A/B, ordering, mobile, sampled default and articulations')
} finally {
  await browser.close()
}
