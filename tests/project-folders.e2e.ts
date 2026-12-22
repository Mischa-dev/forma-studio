import { strict as assert } from 'node:assert'
import { chromium, type Page } from 'playwright-core'

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const url = process.env.STUDIO_URL || 'http://127.0.0.1:3000'
const errors: string[] = []
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true })
const p = await context.newPage()
p.setDefaultTimeout(20000)
p.on('pageerror', (e) => errors.push(e.message))
const button = (name: string | RegExp, page: Page = p) => page.getByRole('button', { name, exact: true }).first()
const shot = async (name: string) => {
  if (process.env.TEST_SHOTS) await p.screenshot({ path: '/tmp/' + name + '.png' })
}
const saved = () => p.locator('.s-title small', { hasText: 'Saved' }).waitFor()
const dialog = p.getByRole('dialog', { name: 'Project folder' })
const inside = () => dialog.getByRole('listitem').count()

// A song first. It has no folder until someone wants one.
await p.goto(url + '/?studio&new')
await p.getByLabel('Project name').fill('Night Drive')
await button('Create project').click()
await p.locator('.saved', { hasText: 'Saved' }).waitFor()
await button('Switch workspace').click()
await button('Keep in a project folder…').click()
assert.equal(await dialog.getByLabel('Folder name').inputValue(), 'Night Drive')
await button('Make folder').click()
await dialog.getByRole('listitem').first().waitFor()
assert.equal(await inside(), 1)
await shot('folder-first')

// A picture started from the folder lands in it.
await button('New picture').click()
await p.getByLabel('Save to').waitFor()
await p.getByLabel('Project name').fill('Night Drive cover')
await button('Create project').click()
await saved()
await p.locator('.s-title').waitFor()

// The workspace menu now moves between the pieces of this work.
await button('Switch workspace').click()
await p.getByText('Start one in Night Drive').first().waitFor()
await shot('folder-switcher')
await p.locator('.switch-row', { hasText: 'Music' }).click()
await p.locator('.project-name', { hasText: 'Night Drive' }).waitFor()
await button('Switch workspace').click()
await button('Open Night Drive cover in Photo').click()
await p.locator('.s-title', { hasText: 'Night Drive cover' }).waitFor()

// Work sent on stays in the folder.
await p.goto(url + '/?board&new')
await p.getByLabel('Project name').fill('Ideas')
await button('Create project').click()
await saved()
await button('File menu').click()
await button('Project folder…').click()
await dialog.getByRole('button', { name: /^Night Drive/ }).click()
await dialog.getByRole('listitem').nth(2).waitFor()
await shot('folder-panel')

// Taking something out keeps the project.
await button('Take Night Drive cover out of this folder').click()
await dialog.getByRole('listitem').nth(2).waitFor({ state: 'detached' })
await button('Add a project you have').click()
await button('Add Night Drive cover').click()
await dialog.getByRole('listitem').nth(2).waitFor()

// One download holds everything, and opens again as new projects.
const [file] = await Promise.all([p.waitForEvent('download'), button('Download everything').click()])
assert.equal(file.suggestedFilename(), 'Night Drive.forma')
const path = await file.path()
await button('Close').click()
const chooser = p.locator('input[type="file"]').last()
await chooser.setInputFiles({
  name: 'Night Drive.forma',
  mimeType: '',
  buffer: (await import('node:fs')).readFileSync(path),
})
await p.waitForURL(/#folder=/)
await button('Open “Night Drive 2”').waitFor()
assert.equal(await p.locator('.s-device-entry').count(), 3)
await shot('folder-home')

// Removing a folder never removes work.
await button('Open “Night Drive 2”').click()
await button('Remove folder').click()
await button('Remove folder, keep projects').click()
await dialog.getByLabel('Folder name').waitFor()
await button('Close').click()
await button('Everything').click()
assert.equal(await p.locator('.s-device-entry').count(), 6)
assert.deepEqual(errors, [])
await browser.close()
console.log('PASS · Project folders: make, start in, switch between, add, download, open again and remove.')
