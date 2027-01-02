import { strict as assert } from 'node:assert'
import { chromium, type Page } from 'playwright-core'

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const url = process.env.STUDIO_URL || 'http://127.0.0.1:3000'
const errors: string[] = []
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
async function tab() {
  const p = await context.newPage()
  p.setDefaultTimeout(15000)
  p.on('pageerror', (e) => errors.push(e.message))
  return p
}
const button = (p: Page, name: string | RegExp) => p.getByRole('button', { name, exact: true }).first()
const saved = (p: Page) => p.locator('.s-title small', { hasText: 'Saved' }).waitFor()
const idOf = (p: Page) => p.evaluate(() => [...new URLSearchParams(location.hash.slice(1)).values()][0])
type Doc = {
  items: { source?: string; w: number; h: number }[]
  sources: { id: string; bytes: number; project?: { id: string; version: number; live?: boolean } }[]
}
const doc = (p: Page, id: string) =>
  p.evaluate(
    (id) =>
      new Promise<Doc>((resolve, reject) => {
        const open = indexedDB.open('forma-suite-v1-local')
        open.onsuccess = () => {
          const get = open.result.transaction('docs').objectStore('docs').get(id)
          get.onsuccess = () => {
            open.result.close()
            resolve(get.result.doc)
          }
          get.onerror = () => reject(get.error)
        }
      }),
    id,
  )
const until = async (check: () => Promise<boolean>, what: string) => {
  for (let i = 0; i < 120; i++) {
    if (await check()) return
    await new Promise((r) => setTimeout(r, 250))
  }
  throw Error('Timed out: ' + what)
}

// Send a picture to Video. It arrives as a link that follows the original.
const photo = await tab()
await photo.goto(url + '/?photo&demo')
await photo.locator('.s-hist').waitFor()
await photo.keyboard.press('Control+s')
await saved(photo)
const cover = await idOf(photo),
  address = photo.url()
await button(photo, 'Save or share').click()
await button(photo, 'Send to workspace').click()
await button(photo, 'Use in Video').click()
await photo.waitForURL(/video/)
await photo.locator('.vt-clip').first().waitFor()
await saved(photo)
const film = photo,
  id = await idOf(film)
const first = await doc(film, id)
assert.equal(first.sources.length, 1)
assert.equal(first.sources[0].project?.id, cover)
assert.equal(first.sources[0].project?.live, true)
await film.locator('.vt-clip').first().click()
await film.getByText('Updates when you change it in Photo').waitFor()
if (process.env.TEST_SHOTS) await film.screenshot({ path: '/tmp/live-note.png' })

// An edit made in Video before the update must survive it, and stay undoable.
await film.keyboard.press('m')
await saved(film)

// Change the original in another tab. Nobody presses Refresh.
const source = await tab()
await source.goto(address)
await source.getByText('Warm film', { exact: true }).first().click()
await source.locator('.s-hist').waitFor()
await button(source, 'Noir').click()
await saved(source)
await film.bringToFront()
await film.getByText('Updated “', { exact: false }).first().waitFor()
await saved(film)
await until(async () => (await doc(film, id)).sources[0].id !== first.sources[0].id, 'the new picture is saved')
const second = await doc(film, id)
assert.equal(second.sources.length, 1)
assert.equal(second.items[0].source, second.sources[0].id)
assert.ok(second.sources[0].project!.version > first.sources[0].project!.version)
if (process.env.TEST_SHOTS) await film.screenshot({ path: '/tmp/live-updated.png' })

// Undo steps back through the edit in Video, never to the old picture.
await film.keyboard.press('Control+z')
await saved(film)
await film.waitForTimeout(700)
assert.equal((await doc(film, id)).sources[0].id, second.sources[0].id)

// A save that changes nothing visible doesn't replace the picture.
await source.bringToFront()
await source.locator('.s-title').click()
await source.locator('dialog[open] input').first().fill('Afterglow, final')
await source.keyboard.press('Enter')
await saved(source)
await film.bringToFront()
await until(
  async () => (await doc(film, id)).sources[0].project!.version > second.sources[0].project!.version,
  'the link notices the save',
)
assert.equal((await doc(film, id)).sources[0].id, second.sources[0].id)

// Two projects that show each other would never settle, so the second link stays manual.
await source.bringToFront()
await button(source, 'Project links').click()
await source.locator('.lr-row', { hasText: 'Video' }).first().click()
await button(source, 'Link still').click()
await source.locator('dialog[open]').waitFor({ state: 'detached', timeout: 60000 })
await saved(source)
await until(async () => (await doc(source, cover)).sources.some((s) => s.project), 'the still is linked')
assert.equal((await doc(source, cover)).sources.find((s) => s.project)!.project!.live, false)

// Turned off, a link waits until it is asked.
await film.bringToFront()
await button(film, 'Project links').click()
await film.getByLabel('Keep up to date').uncheck()
await button(film, 'Close').click()
await saved(film)
await until(async () => !(await doc(film, id)).sources[0].project!.live, 'the link is manual')

assert.deepEqual(errors, [])
await browser.close()
console.log('PASS · Live links: sent picture follows its original, keeps edits and undo, ignores empty saves, avoids loops.')
