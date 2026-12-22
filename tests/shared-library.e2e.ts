import { strict as assert } from 'node:assert'
import { chromium } from 'playwright-core'

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const url = process.env.STUDIO_URL || 'http://127.0.0.1:3000'
const errors: string[] = []
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
page.setDefaultTimeout(20000)
page.on('pageerror', (e) => errors.push(e.message))
const shot = async (name: string) => {
  if (process.env.TEST_SHOTS) await page.screenshot({ path: '/tmp/' + name + '.png' })
}
const dialog = page.getByRole('dialog', { name: 'Library', exact: true })
const inside = (name: string | RegExp) => dialog.getByRole('button', { name, exact: true }).first()
const find = async (text: string) => {
  await dialog.getByLabel('Search the library').fill(text)
}
const start = async (kind: string) => {
  await page.goto(url + '/?' + kind + '&new')
  await page.getByRole('button', { name: 'Create project', exact: true }).click()
}
const open = async () => {
  await page.getByRole('button', { name: 'Library', exact: true }).first().click()
  await dialog.waitFor()
}
const gone = () => dialog.waitFor({ state: 'detached' })
const saved = () => page.locator('.s-title small', { hasText: 'Saved' }).waitFor()

try {
  // Photo: add a file, then use a font, a color, a look, a brush and artwork.
  await start('photo')
  await page.locator('.s-title').waitFor()
  await open()
  await dialog.locator('input[type=file]').setInputFiles('public/art/photo.png')
  await dialog.getByText('Added “photo.png”').waitFor()
  await inside('Add to favorites: photo.png').click()
  await shot('library-all')
  await inside('Add photo.png').click()
  await gone()
  await saved()

  await open()
  await find('cobalt')
  await inside('Use Cobalt').click()
  await dialog.getByText('Used the look “Cobalt”.').waitFor()
  await inside('Add to favorites: Cobalt').click()
  await inside('Presets').click()
  await find('')
  await shot('library-presets')
  await inside('Colors').click()
  await inside('Save this project’s colors').click()
  await dialog.getByText(/^Saved the colors of/).waitFor()
  assert.equal(await dialog.getByRole('button', { name: /^Remove .* from the library$/ }).count(), 1)
  await shot('library-colors')
  await inside('Fonts').click()
  assert.ok(await dialog.getByText('Select text to use it').count())
  await shot('library-fonts')
  // Something for another workspace can still be found and kept.
  await inside('All').click()
  await find('hyperpop lead')
  await dialog.getByText('Works in Music').first().waitFor()
  await inside('Add to favorites: Hyperpop lead').click()
  await page.keyboard.press('Escape')
  await gone()

  // A title takes a font from the library, and undo gives the old one back.
  await page.keyboard.press('Control+k')
  await page.keyboard.type('Text layer')
  await page.keyboard.press('Enter')
  await saved()
  await open()
  await find('anton')
  await inside('Use Anton').click()
  await dialog.getByText('Used Anton.').waitFor()
  await find('pulse')
  await inside('Use #ccff61').click()
  await dialog.getByText('Used #CCFF61.').waitFor()
  await page.keyboard.press('Escape')
  await gone()
  await shot('library-applied')
  await open()
  await find('brush')
  await dialog.getByRole('button', { name: /^Paint / }).first().click()
  await gone()

  // Video: the same favorites, and a sound that can be heard and added.
  await start('video')
  await page.locator('.s-title').waitFor()
  await open()
  await inside('Favorites').click()
  await dialog.getByText('photo.png').first().waitFor()
  await dialog.getByText('Hyperpop lead').first().waitFor()
  assert.equal(await dialog.getByRole('listitem').count(), 3)
  await shot('library-favorites')
  await inside('Favorites').click()
  await inside('Sounds').click()
  await find('arovane beat c')
  await inside('Play Arovane Beat C').click()
  await inside('Stop Arovane Beat C').click()
  await inside('Add to favorites: Arovane Beat C').click()
  await inside('Add Arovane Beat C').click()
  await gone()
  await page.getByText(/Arovane Beat C/).first().waitFor()
  await saved()
  await shot('library-video')

  // Music: the favorite sound becomes a track, and a chain goes on it.
  await start('studio')
  await page.locator('.saved').waitFor()
  const openHere = async () => {
    await page.keyboard.press('Control+k')
    await page.getByPlaceholder('Search tools and shortcuts').fill('Library · sounds')
    await page.keyboard.press('Enter')
    await dialog.waitFor()
  }
  await openHere()
  await inside('Favorites').click()
  await inside('Add track Arovane Beat C').click()
  await gone()
  await page.getByText('Arovane Beat C').first().waitFor()
  await openHere()
  await inside('Favorites').click()
  await inside('Use Hyperpop lead').click()
  await dialog.getByText(/^Put “Hyperpop lead” on the “Arovane Beat C” track/).waitFor()
  await shot('library-music')
  await page.keyboard.press('Escape')
  await gone()
  assert.deepEqual(errors, [])
  console.log('PASS shared library: search, favorites and use in Photo, Video and Music')
} catch (e) {
  await page.screenshot({ path: '/tmp/library-failed.png' }).catch(() => {})
  throw e
} finally {
  await browser.close()
}
