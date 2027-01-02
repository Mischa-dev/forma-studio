import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { unzipSync, strFromU8 } from 'fflate'
import { factory } from '../src/orbit/presets'
import { save, button } from './phraseSession'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const p = await browser.newPage({ viewport: { width: 1400, height: 860 } })
p.setDefaultTimeout(8500)
const errors: string[] = []
p.on('pageerror', (err) => errors.push(err.message))
const click = (label: string) => button(p, label).click()
const query = (text: string) => p.getByLabel('Search shelf').fill(text)
const url = process.env.STUDIO_URL || 'http://127.0.0.1:3000'
try {
  const patch = structuredClone(factory[0].preset)
  patch.orbit.name = 'Handmade amber'
  await p.addInitScript(
    (preset) => localStorage.setItem('local-orbit-bank-v1', JSON.stringify([preset])),
    patch,
  )
  await p.goto(url + '/?studio')
  await click('File menu')
  await click('Media shelf')
  await click('Browse sounds & patches')
  await query('Arovane')
  await p.locator('.cr-list button').first().waitFor()
  await p
    .getByText(/Uwe Zahn.*CC0/)
    .first()
    .waitFor()
  await query('Handmade amber')
  await p.getByText(/My Orbit patches/).waitFor()
  await click('Audition sound')
  await click('Stop audition')
  await click('Add new track')
  await button(p, 'Add new track').waitFor({ state: 'detached' })
  const first = await save(p)
  const added = first.tracks.at(-1)!
  assert.equal(added.name, patch.orbit.name)
  assert.deepEqual(added.orbit, patch.orbit)
  await p.keyboard.press('Control+z')
  assert.equal((await save(p)).tracks.length, first.tracks.length - 1)
  await p.goto(url + '/?photo&demo')
  await click('Media shelf')
  await click('Browse artwork & type')
  await query('Twill')
  await p.locator('.cr-preview img').waitFor()
  await query('Only-on-this-shelf.png')
  await p.getByText('No matching artwork.').waitFor()
  assert.equal(await p.locator('.cr-preview img').count(), 0)
  assert.ok(await button(p, 'Place in project').isDisabled())
  await query('Signal')
  await p.getByLabel('Asset title').fill('Cool night')
  await p.getByLabel('Title typeface', { exact: true }).click()
  await p.getByRole('option', { name: 'Bodoni Moda', exact: true }).click()
  await p.locator('.cr-preview img').waitFor()
  await p.setViewportSize({ width: 375, height: 810 })
  assert.ok(await p.locator('.cr-pane').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  await click('Place in project')
  await p.setViewportSize({ width: 1400, height: 860 })
  await click('File menu')
  const [file] = await Promise.all([p.waitForEvent('download'), click('Download project')])
  const doc = JSON.parse(strFromU8(unzipSync(await readFile(await file.path()))['project.json']))
  assert.ok(doc.items.some((i: any) => i.text === 'Cool night' && i.font === 'Bodoni Moda Variable'))
  assert.deepEqual(errors, [])
  console.log(
    'PASS · private user patch, audition, independent track, Undo, licensed sample, texture and native type via Media shelf at 375px',
  )
} catch (e) {
  console.log((await p.locator('body').innerText()).slice(-460))
  throw e
} finally {
  await browser.close()
}
