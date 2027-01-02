import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
try {
  const p = await browser.newPage({ viewport: { width: 1280, height: 800 }, hasTouch: true })
  p.setDefaultTimeout(8000)
  await p.goto((process.env.STUDIO_URL || 'http://localhost:3000') + '/?studio')
  await p.waitForSelector('.assistant:visible')
  await p.setViewportSize({ width: 360, height: 740 })
  await p.waitForSelector('.assistant:visible', { state: 'hidden' })
  for (const [width, height] of [
    [320, 600],
    [375, 740],
    [667, 375],
    [812, 375],
    [820, 620],
    [1024, 768],
    [1191, 725],
  ]) {
    await p.setViewportSize({ width, height })
    await p.waitForTimeout(100)
    for (const cls of ['header', '.head-left', '.head-right', '.transport', '.tabs']) {
      const el = p.locator(cls).first()
      assert(
        await el.evaluate(
          (x) => x.scrollWidth <= x.clientWidth + 1 && x.getBoundingClientRect().bottom <= innerHeight + 1,
        ),
        cls + ' overflows at ' + width,
      )
    }
  }
  await p.setViewportSize({ width: 360, height: 740 })
  for (const panel of ['Piano Roll', 'MIDI FX', 'Mixer', 'Effects', 'Audio', 'Pitch', 'Flex', 'Takes']) {
    if (panel === 'Audio') await p.getByText('Vocal Chops', { exact: true }).first().click()
    await p.selectOption('.compact-panel', { label: panel })
    await p.waitForSelector('.dock > :last-child:not(.tabs,.empty)')
    assert.equal(await p.locator('.compact-panel').inputValue(), panel)
  }
  for (const name of ['Export', 'Share', 'Record (R)', 'Add track']) {
    await p.getByLabel(name, { exact: true }).first().click()
    await p.waitForSelector('.dialog')
    assert(await p.locator('.dialog').evaluate((e) => e.scrollWidth <= e.clientWidth + 1), name)
    await p.getByLabel('Close dialog').click()
  }
  // The first icon sits over the home shortcut at these widths. Tapping its
  // left edge must switch panels, not navigate away from the song.
  const button = (name: string) => p.getByRole('button', { name, exact: true }).first()
  const home = p.url()
  for (const width of [320, 360, 390]) {
    await p.setViewportSize({ width, height: 640 })
    await button('Show assistant').tap()
    await button('Sounds').tap({ position: { x: 3, y: 20 } })
    await p.locator('.assistant.sounds-panel').waitFor()
    await button('Sounds').tap({ position: { x: 3, y: 20 } })
    await button('Assistant').tap()
    await button('Hide assistant').tap()
    assert.equal(p.url(), home)
    await button('Switch workspace').tap()
    await p.locator('.switch-pop').waitFor()
    await p.keyboard.press('Escape')
    await p.locator('.switch-pop').waitFor({ state: 'detached' })
  }
  console.log('Compact toolbar, landscape dock, editor panels and dialogs passed')
} finally {
  await browser.close()
}
