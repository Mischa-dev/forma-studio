import { strict as assert } from 'node:assert'
import { chromium } from 'playwright-core'

// One button for finishing: a file, people, another workspace, or a copy to keep. A picture can join a movie that exists.
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const url = process.env.STUDIO_URL || 'http://127.0.0.1:3000'
const shots = process.env.TEST_SHOTS
const errors: string[] = []
const p = await browser.newPage({ viewport: { width: 1440, height: 900 } })
p.setDefaultTimeout(15000)
p.on('pageerror', (e) => errors.push(e.message))
const btn = (name: string) => p.getByRole('button', { name, exact: true })
const saved = () => p.locator('.s-title small', { hasText: 'Saved' }).waitFor()
const clips = () =>
  p.evaluate(async () => {
    const id = location.hash.split('=')[1]
    const open = indexedDB.open((await indexedDB.databases()).find((d) => d.name?.includes('suite'))!.name!)
    await new Promise((done) => (open.onsuccess = done))
    const row = open.result.transaction('docs').objectStore('docs').get(id)
    await new Promise((done) => (row.onsuccess = done))
    open.result.close()
    return row.result.doc.items.length as number
  })
try {
  await p.goto(url + '/?video&new')
  await p.locator('input[name=name]').fill('Road trip')
  await btn('Create project').click()
  await p.locator('.suite-video').waitFor()
  await saved()
  await p.locator('.suite>input[type=file]').setInputFiles('tests/fixtures/numbered-frames.webm')
  await p.waitForFunction(() => document.querySelector('.s-title small')?.textContent?.includes('Saved'))
  const movie = p.url()
  for (let n = 0; n < 50 && (await clips()) < 1; n++) await p.waitForTimeout(100)
  assert.equal(await clips(), 1)

  await p.goto(url + '/?photo&demo')
  await btn('Save or share').click()
  const dialog = p.getByRole('dialog', { name: 'Save or share' })
  await dialog.getByRole('button', { name: 'Editable copy' }).waitFor()
  if (shots) await p.waitForTimeout(600), await p.screenshot({ path: '/tmp/save-photo.png' })
  await dialog.getByRole('button', { name: 'Share with people' }).click()
  await p.getByRole('dialog', { name: 'Share project' }).waitFor()
  await btn('Close').first().click()
  await btn('Save or share').click()
  await btn('Send to workspace').click()
  if (shots) await p.waitForTimeout(600), await p.screenshot({ path: '/tmp/send-photo.png' })
  await p.getByRole('group', { name: 'Add to a project you have' }).getByRole('button', { name: 'Road trip' }).click()
  await p.waitForURL(movie)
  await p.getByText('to Road trip').first().waitFor()
  for (let n = 0; n < 50 && (await clips()) < 2; n++) await p.waitForTimeout(100)
  assert.equal(await clips(), 2)
  // Reloading doesn't add it twice.
  await p.reload()
  await p.locator('.s-title', { hasText: 'Road trip' }).waitFor()
  await p.waitForTimeout(800)
  assert.equal(await clips(), 2)
  console.log('PASS · A picture joins a movie that already exists, once.')

  // A new shape leaves the picture's own proportions alone.
  await p.goto(url + '/?photo&demo')
  await btn('File menu').click()
  await p.getByRole('button', { name: /^Project settings/ }).click()
  assert.equal(await p.getByLabel('Resize method').inputValue(), 'contain')
  await btn('Close').first().click()

  await p.goto(url + '/?studio&new')
  await btn('Create project').click()
  await btn('Save or share').focus()
  await p.keyboard.press('Enter')
  await p.getByRole('dialog', { name: 'Save or share' }).getByText('MP3').waitFor()
  // The keyboard stays in the window, and goes back to the button afterwards.
  const inside = () => p.evaluate(() => !!document.activeElement?.closest('[role=dialog]'))
  assert.ok(await inside())
  for (const key of ['Tab', 'Shift+Tab'])
    for (let n = 0; n < 16; n++) {
      await p.keyboard.press(key)
      assert.ok(await inside(), key + ' ' + n)
    }
  await p.keyboard.press('Escape')
  await p.getByRole('dialog', { name: 'Save or share' }).waitFor({ state: 'detached' })
  assert.equal(await p.evaluate(() => document.activeElement?.textContent?.trim()), 'Save or share')
  await p.keyboard.press('Enter')
  if (shots) await p.waitForTimeout(600), await p.screenshot({ path: '/tmp/save-music.png' })
  const [file] = await Promise.all([p.waitForEvent('download'), p.locator('.option', { hasText: 'Forma project' }).click()])
  assert.match(file.suggestedFilename(), /\.forma$/)
  assert.deepEqual(errors, [])
  console.log('PASS · One button saves a file, a copy to keep, or leads to people and workspaces.')
} finally {
  await browser.close()
}
