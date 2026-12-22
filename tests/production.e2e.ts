import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const page = await browser.newPage({ viewport: { width: 1280, height: 820 } })
const errors: string[] = []
page.setDefaultTimeout(7000)
page.on('pageerror', (e) => errors.push(e.message))
const press = (key: string) => page.keyboard.press(key)
const panel = page.locator('.pref-dialog')
const heads = page.locator('.track-head')
const layout = (name: string) => panel.locator('.pref-layouts button').filter({ hasText: name })
try {
  await page.goto((process.env.STUDIO_URL || 'http://127.0.0.1:37646') + '/?studio')
  await heads.first().waitFor()
  const count = await heads.count()
  await press('Control+,')
  await layout('Logic Pro').click()
  const query = page.getByLabel('Search commands or shortcuts')
  await query.pressSequentially('mixer')
  assert.equal(await query.inputValue(), 'mixer')
  await page.getByLabel('Change binding for Mixer', { exact: true }).click()
  await press('K')
  await panel.getByText('Reassign', { exact: true }).click()
  await query.fill('')
  assert.equal(await page.getByLabel('Change binding for Metronome').innerText(), 'Assign')
  for (const [width, height] of [
    [1280, 820],
    [1280, 640],
    [360, 650],
  ]) {
    await page.setViewportSize({ width, height })
    if (process.env.CAPTURE) await page.screenshot({ path: '/tmp/prefs' + width + 'x' + height + '.png' })
    assert.ok(
      await panel.evaluate(
        (el) => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1,
      ),
    )
  }
  await page.setViewportSize({ width: 1280, height: 820 })
  await press('Escape')
  await panel.waitFor({ state: 'hidden' })
  await press('Control+d')
  await heads.nth(count).waitFor()
  await press('Control+z')
  await heads.nth(count).waitFor({ state: 'detached' })
  await page.reload()
  await heads.first().waitFor()
  await press('Alt+k')
  assert.equal(await layout('Logic Pro').getAttribute('aria-pressed'), 'true')
  assert.equal(await page.getByLabel('Change binding for Mixer', { exact: true }).innerText(), 'K')
  await panel.getByText('Reset layout').click()
  await panel.getByText('Confirm reset').click()
  await layout('FL Studio').click()
  await press('Escape')
  await press('p')
  await press('Control+,')
  await panel.getByText('Playback & editing').click()
  await panel.getByLabel('Typing octave').selectOption('5')
  const [backup] = await Promise.all([
    page.waitForEvent('download'),
    panel.getByText('Export settings').click(),
  ])
  await panel.getByText('Restore playback defaults').click()
  await page.getByLabel('Import Forma settings').setInputFiles(await backup.path())
  await panel.getByText('Apply profile').click()
  assert.equal(await panel.getByLabel('Typing octave').inputValue(), '5')
  await press('Escape')
  await page.getByRole('button', { name: 'Piano Roll', exact: true }).first().click()
  const editor = page.locator('.pr-editor')
  const notes = editor.locator('.pr-note')
  await notes.first().waitFor()
  const regions = await page.locator('.region').count()
  const totalNotes = await notes.count()
  await editor.press('Control+a')
  await editor.press('Control+x')
  assert.equal(await notes.count(), 0)
  await editor.press('Control+v')
  assert.equal(await notes.count(), totalNotes)
  assert.equal(await page.locator('.region').count(), regions)
  await editor.press('Alt+x')
  await page.getByRole('dialog', { name: 'Shape velocities' }).waitFor()
  await press('Escape')
  await page.locator('.pr-editor').evaluate((el) => (el as HTMLElement).blur())
  await press('Control+a')
  await press('Alt+g')
  // Grouping puts the tracks in a folder that shares one mixer channel.
  await page.locator('.track.folder', { hasText: 'Folder 1' }).waitFor()
  await page.getByRole('button', { name: 'Folder 1 folder options' }).click()
  await page.getByRole('button', { name: 'Stop mixing together' }).waitFor()
  assert.deepEqual(errors, [])
  console.log('Music layouts, capture conflicts, text focus, undo, mobile fit and persistence passed')
} finally {
  await browser.close()
}
