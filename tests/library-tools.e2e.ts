import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { unzipSync, strFromU8 } from 'fflate'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
const errors: string[] = []
page.on('pageerror', (err) => errors.push(err.message))
page.setDefaultTimeout(10000)
const click = (name: string) => page.getByRole('button', { name, exact: true }).first().click()
async function menu(name: string) {
  await click('File menu')
  await page.getByRole('group', { name: 'File menu' }).getByRole('button', { name, exact: true }).click()
}
async function zip(name: string) {
  const [file] = await Promise.all([page.waitForEvent('download'), click(name)])
  return unzipSync(await readFile(await file.path()))
}
try {
  for (const [kind, asset] of [
    ['photo', 'Signal'],
    ['video', 'Time slip'],
    ['board', 'Song map'],
  ]) {
    await page.goto((process.env.STUDIO_URL || 'http://127.0.0.1:34678') + '/?' + kind + (kind === 'photo' ? '&demo' : ''))
    await menu('Creative library')
    await page.getByLabel('Find creative assets').fill(asset)
    await page.getByLabel('Asset title').fill('Blue Hour')
    await page.locator('.cr-preview img').waitFor()
    await page.setViewportSize({ width: 375, height: 710 })
    assert.ok(await page.locator('.cr-pane').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    if (process.env.CAPTURE) await page.screenshot({ path: '/tmp/creative-' + kind + '.png' })
    await click('Place in project')
    await page.setViewportSize({ width: 1280, height: 800 })
    if (kind === 'photo') {
      await menu('Artboards')
      await click('+ Square')
      await page.getByLabel('Artboard name').fill('Cover')
      await page.getByLabel('Width', { exact: true }).last().fill('460')
      await page.locator('.cr-preview img').waitFor()
      assert.equal(Object.keys(await zip('ZIP all'))[0], '01-Cover.png')
      await click('Apply artboards')
    }
    if (kind === 'video') {
      await menu('Remove silence')
      await click('Analyze clip')
      await page.getByText('Apply selected cuts').waitFor()
      await page.keyboard.press('Escape')
    }
    await click('File menu')
    const doc = JSON.parse(strFromU8((await zip('Download project'))['project.json']))
    assert.ok(doc.items.some((i: any) => i.text?.startsWith('Blue Hour')))
    if (kind === 'photo') assert.equal(doc.artboards[0].w, 460)
    console.log('PASS', kind, asset)
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
