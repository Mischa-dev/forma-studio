import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const page = await browser.newPage({ viewport: { width: 1380, height: 890 } })
page.setDefaultTimeout(11000)
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
const click = (name: string) => page.getByRole('button', { name, exact: true }).first().click()
try {
  for (const kind of ['photo', 'video', 'board']) {
    await page.goto((process.env.STUDIO_URL || 'http://127.0.0.1:37646') + '/?' + kind + (kind === 'photo' ? '&demo' : ''))
    if (kind === 'photo') {
      await click('Media shelf')
      await click('Discover')
      await page.getByLabel('Discover assets').fill('Fluid Standard open')
      await page.locator('.discover-grid section button').first().click()
      await page.locator('.discover-grid audio').evaluate(async (el: HTMLAudioElement) => {
        await el.play()
        el.pause()
      })
      await click('Add to this device')
      await page
        .locator('.s-shelf-rows button')
        .filter({ hasText: /Open hi-hat/ })
        .first()
        .waitFor()
      await page.locator('.sh-credit summary').filter({hasText:'FluidR3'}).click()
      await page.getByText(/MIT · \/instruments\/LICENSE.txt/).waitFor()
      await click('Close')
    }
    await click('Version history')
    await page.getByLabel('Version name').fill('Before')
    await click('Save version')
    await click('Compare')
    await page.getByLabel('Recover item').selectOption({ index: 1 })
    await click('Recover as copy')
    await page
      .getByText(/Recovered a copy/)
      .first()
      .waitFor()
    await page.keyboard.press('Control+z')
    console.log('PASS recovery ' + kind)
  }
  assert.deepEqual(errors, [])
} catch (err) {
  console.log((await page.locator('body').innerText()).slice(-450))
  throw err
} finally {
  await browser.close()
}
