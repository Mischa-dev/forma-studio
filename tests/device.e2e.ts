import { chromium, type Page } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { unzipSync } from 'fflate'
import { blank } from '../src/music'
const env = process.env
const browser = await chromium.launch({ executablePath: env.CHROMIUM_PATH || '/usr/bin/chromium' })
const context = await browser.newContext({ viewport: { width: 1250, height: 800 } })
const url = env.STUDIO_URL || 'http://127.0.0.1:3000'
const errors: string[] = []
const page = await context.newPage()
function setup(page: Page) {
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(14000)
}
setup(page)
const btn = (name: string, p = page) => p.getByRole('button', { name, exact: true }).first()
const click = (name: string, p = page) => btn(name, p).click()
const saved = (p = page) => p.locator('.saved[title^="Autosaved"]').waitFor()
async function rename(name: string, p = page) {
  await click('File menu', p)
  await click('Rename…', p)
  await p.getByLabel('Name', { exact: true }).fill(name)
  await click('Rename', p)
  await saved(p)
}
const entry = (name: string) => page.locator('.s-device-entry button:first-child', { hasText: name })
try {
  await page.goto(url + '/api/home')
  await page.evaluate(
    async (music) => {
      await new Promise<void>((resolve, reject) => {
        const r = indexedDB.open('forma', 1)
        r.onupgradeneeded = () => r.result.createObjectStore('sessions')
        r.onsuccess = () => {
          const tx = r.result.transaction('sessions', 'readwrite')
          tx.objectStore('sessions').put(music, 'local')
          tx.oncomplete = () => {
            r.result.close()
            resolve()
          }
          tx.onabort = () => reject(tx.error)
        }
      })
    },
    { ...blank(), name: 'Old recording' },
  )
  await page.goto(url + '/')
  await entry('Old recording').click()
  await saved()
  assert.match(page.url(), /studio#song=[0-9a-f]{32}$/)
  const old = page.url()
  await click('File menu')
  await click('New project')
  await page.getByLabel('Name', { exact: true }).fill('Song two')
  await click('Create project')
  await saved()
  const second = page.url()
  assert.notEqual(second, old)
  const b = await context.newPage()
  setup(b)
  await b.goto(second)
  await saved(b)
  await rename('First tab')
  await rename('Second tab', b)
  assert.notEqual(b.url(), page.url())
  await b.close()
  await click('Forma home')
  for (const name of ['First tab', 'Second tab', 'Old recording']) await entry(name).waitFor()
  page.once('dialog', (d) => d.accept())
  await click('Delete Old recording')
  await entry('Old recording').waitFor({ state: 'detached' })
  await page.goto(old)
  await page.getByRole('heading', { name: 'Unable to open song' }).waitFor()
  await click('Studio home')
  await entry('Second tab').waitFor()
  assert.equal(await entry('Old recording').count(), 0)
  console.log('PASS · Music → draft migration, separate projects, competing local edits, reopening, delete.')
  await page.goto(url + '/?studio&demo')
  await page.getByRole('dialog').getByRole('button', { name: 'Open demo' }).click()
  await saved()
  await click('Save or share')
  await page.getByLabel('WAV depth').selectOption('32')
  await page.getByLabel('Sample rate').selectOption('48000')
  await page.getByLabel('Range', { exact: true }).selectOption('1')
  await page.getByRole('button', { name: /WAV stems/ }).click()
  await page.getByLabel('Stem type').selectOption('groups')
  await page.getByLabel('Stem type').selectOption('tracks')
  await click('Clear all')
  await page.locator('.stem-row').first().click()
  await page.locator('.stem-row').nth(2).click()
  if (env.TEST_SHOTS) await page.screenshot({ path: '/tmp/printstems.png' })
  const [dl] = await Promise.all([
    page.waitForEvent('download', { timeout: 35000 }),
    click('Export 2 stems · ZIP'),
  ])
  const wavs = unzipSync(await readFile(await dl.path()))
  assert.equal(Object.keys(wavs).length, 2)
  for (const bytes of Object.values(wavs)) {
    const wav = Buffer.from(bytes)
    assert.equal(wav.readUInt32LE(24), 48000)
    assert.equal(wav.readUInt16LE(34), 32)
    assert.equal(wav.readUInt32LE(46), Math.ceil(((64 * 60) / 144) * 48000))
  }
  assert.deepEqual(errors, [])
  console.log('PASS · Stems → WAV range, 32-bit float, channel selection and ZIP.')
} catch (e) {
  await page.screenshot({ path: '/tmp/device-error.png' })
  console.log((await page.locator('body').innerText()).slice(0, 610))
  throw e
} finally {
  await browser.close()
}
