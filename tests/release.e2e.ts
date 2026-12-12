import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import type { Saved } from '../src/suite/storage'
import { docSchema } from '../src/suite/model'
const url = process.env.STUDIO_URL || 'http://127.0.0.1:34678'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const page = await browser.newPage({ viewport: { width: 1360, height: 834 } })
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(14000)
const btn = (name: string) => page.getByRole('button', { name, exact: true }).first()
const click = (name: string) => btn(name).click()
const label = (name: string) => page.getByLabel(name, { exact: true }).first()
const shot = async (name: string) => {
  if (process.env.TEST_SHOTS) await page.screenshot({ path: '/tmp/' + name + '.png' })
}
async function records() {
  const result = await page.evaluate(
    async () =>
      new Promise<Saved[]>((resolve, reject) => {
        const r = indexedDB.open('forma-suite-v1-local')
        r.onerror = () => reject(r.error)
        r.onsuccess = () => {
          const docs = r.result.transaction('docs', 'readonly').objectStore('docs').getAll()
          docs.onsuccess = () => resolve(docs.result.filter((row) => row.doc))
          docs.onerror = () => reject(docs.error)
        }
      }),
  )
  for (const row of result) docSchema.parse(row.doc)
  return result
}
async function within() {
  assert.ok(await page.locator('dialog').evaluate((d) => d.scrollWidth <= d.clientWidth + 1))
}
try {
  await page.goto(url)
  await click('Release kit')
  await click('Play preview')
  await btn('Stop preview').waitFor()
  await page.waitForFunction(() =>
    document.querySelector('.rel-caption span:nth-child(2)')?.textContent?.includes('00:01'),
  )
  await click('Stop preview')
  await label('Upload music').setInputFiles('public/art/signal.ogg')
  await page.locator('select[aria-label="Music"] option[value="upload"]').waitFor({ state: 'attached' })
  await label('Upload artwork').setInputFiles('public/art/afterglow.png')
  await page.locator('button[aria-label=Horizon][aria-pressed=true]').waitFor()
  await label('Artist').fill('The Once and Future Celestial Orchestra with Afterimage & Friends')
  await label('Release title').fill(
    'When the Sun Tries to Disappear Behind These Mountains (12-inch Version)',
  )
  await label('Catalog').fill('FMA-0607-SIDE-A')
  await click('Choose style')
  await click('Iris')
  await page.locator('.style-selector summary').click()
  await label('Accent hex').fill('#e29778')
  await label('Style name').fill('Winter')
  await click('Review projects')
  await click('1:1')
  await label('Cover size').selectOption('1024')
  await page.setViewportSize({ width: 330, height: 606 })
  await within()
  await click('Create 3 projects')
  await btn('Done').waitFor({ timeout: 35000 })
  await click('Done')
  assert.equal(await page.locator('#recent').count(), 1)
  let rows = await records()
  assert.equal(rows.length, 3)
  const image = rows.find((r) => r.doc.kind === 'photo')!
  const movie = rows.find((r) => r.doc.kind === 'video')!
  assert.equal(image.doc.style?.name, 'Winter')
  assert.equal(movie.doc.style?.accent, '#e29778')
  assert.equal(movie.doc.width, movie.doc.height)
  assert.ok(movie.doc.sources.some((s) => s.project?.version === image.updated && s.project?.id === image.id))
  await page.setViewportSize({ width: 1120, height: 720 })
  for (const design of ['Orbit', 'Sleeve', 'Echo']) {
    await click('Release kit')
    await label('Release title').fill(
      'When the Sun Tries to Disappear Behind These Mountains (12-inch Version)',
    )
    await label('Artist').fill('The Once and Future Celestial Orchestra with Afterimage & Friends')
    await click(design)
    await click('Style')
    await click(design === 'Orbit' ? 'Current' : design === 'Sleeve' ? 'Press' : 'Signal')
    await click('Projects')
    await label('Cover size').selectOption('1024')
    await label('Video · Visualizer').uncheck()
    await label('Boards · Release plan').uncheck()
    await within()
    await page.waitForTimeout(120)
    await shot('release-text-' + design)
    await click('Create cover')
    await click('Done')
  }
  rows = await records()
  assert.equal(rows.length, 6)
  const miss = await page.evaluate(async (rows) => {
    const ctx = document.createElement('canvas').getContext('2d')!
    const errors: string[] = []
    for (const { doc } of rows)
      for (const i of doc.items) {
        if (i.type !== 'text' || !i.text) continue
        const font = (i.weight || 400) + ' ' + (i.size || 48) + 'px "' + i.font + '"'
        await document.fonts.load(font)
        ctx.font = font
        ctx.letterSpacing = (i.tracking || 0) + 'px'
        const width = ctx.measureText(i.text).width
        if (width > i.w + 0.5)
          errors.push([doc.kind, doc.style?.name, i.name, width + 'px in ' + i.w + 'px', i.text].join(' '))
      }
    return errors
  }, rows)
  assert.deepEqual(miss, [])
  await page.goto(url + '/?video#video=' + movie.id)
  await click('Project links')
  await page.locator('.lr-attached').waitFor()
  assert.ok(!/Update available/.test(await page.locator('dialog').innerText()))
  await click('Close')
  assert.deepEqual(errors, [])
  console.log(
    'PASS · Local release preview, uploads, user palette, long type in all layouts, device index and link revision.',
  )
} catch (e) {
  await page.screenshot({ path: '/tmp/release-local-fail.png' })
  console.log((await page.locator('body').innerText()).slice(-480))
  throw e
} finally {
  await browser.close()
}
