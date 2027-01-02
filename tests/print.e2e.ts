import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { strFromU8, unzipSync } from 'fflate'
import type { Doc } from '../src/suite/model'

const url = process.env.STUDIO_URL || 'http://127.0.0.1:34678'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const page = await browser.newPage({
  viewport: { width: 1440, height: 1000 },
  deviceScaleFactor: process.env.TEST_SHOTS ? 2 : 1,
})
const errors: string[] = []
page.on('pageerror', (e) => {
  errors.push(e.message)
  console.log(e.message)
})
page.setDefaultTimeout(14000)
await page.addInitScript('globalThis.__name = (f) => f')
const btn = (name: string) => page.getByRole('button', { name, exact: true }).first()
const click = (name: string) => btn(name).click()
const label = (name: string) => page.getByLabel(name, { exact: true }).first()
const shot = async (name: string) => {
  if (process.env.TEST_SHOTS) await page.screenshot({ path: '/tmp/' + name + '.png' })
}
const save = async (run: () => Promise<unknown>) => {
  const [file] = await Promise.all([page.waitForEvent('download'), run()])
  return { name: file.suggestedFilename(), bytes: await readFile(await file.path()) }
}
async function project() {
  const { bytes } = await save(async () => {
    await click('File menu')
    await page
      .getByRole('button', { name: /^Download project/ })
      .first()
      .click()
  })
  return JSON.parse(strFromU8(unzipSync(bytes)['project.json'])) as Doc
}
/** The color of the canvas on screen. */
const middle = async () => {
  const box = (await page.locator('.s-stage canvas').first().boundingBox())!
  const png = await page.screenshot({
    clip: { x: box.x + box.width / 4 - 4, y: box.y + box.height / 4 - 4, width: 8, height: 8 },
  })
  return page.evaluate(async (code) => {
    const image = new Image()
    image.src = 'data:image/png;base64,' + code
    await image.decode()
    const c = document.createElement('canvas')
    c.width = c.height = 1
    c.getContext('2d')!.drawImage(image, 0, 0, 1, 1)
    return Array.from(c.getContext('2d')!.getImageData(0, 0, 1, 1).data)
  }, png.toString('base64'))
}
try {
  await page.goto(url + '/?photo&new')
  await page.getByRole('checkbox', { name: /Show me around/ }).uncheck()
  await click('Create project')
  await btn('Save or share').waitFor()
  await shot('print-0')
  // A vivid blue is the classic color that ink can't reach.
  await label('Background').fill('#0000ff')
  await page.waitForTimeout(400)
  const before = await middle()
  assert.ok(before[2] > 240 && before[0] < 20, String(before))
  await click('Colors')
  await click('Print colors')
  await click('Preview print colors')
  await page.getByText('Print preview').first().waitFor()
  await page.waitForFunction(() => document.querySelector('[aria-label="Printer and paper"]'))
  let after = before
  for (let n = 0; n < 40 && after[2] > 220; n++) {
    await page.waitForTimeout(150)
    after = await middle()
  }
  console.log('Blue on screen', before, 'in print', after)
  assert.ok(after[2] < 200 && after[0] > 20)
  await shot('print-1')
  await click('Preview print colors')
  await page.waitForTimeout(400)
  assert.deepEqual(await middle(), before)

  await click('Save or share')
  await page.getByRole('tab', { name: 'Print' }).or(btn('Print')).first().click()
  await page.waitForTimeout(800)
  await shot('print-2')
  const pdf = await save(() => click('Export PDF'))
  assert.match(pdf.name, /\.pdf$/)
  const text = pdf.bytes.toString('latin1')
  assert.match(text, /^%PDF-1\.4/)
  assert.match(text, /\/N 4/)
  await click('Save or share')
  await page.getByRole('tab', { name: 'Print' }).or(btn('Print')).first().click()
  await label('File').selectOption('TIFF')
  const tiff = await save(() => click('Export TIFF'))
  assert.match(tiff.name, /\.tif$/)
  assert.equal(tiff.bytes.subarray(0, 4).toString('latin1'), 'II*\0')

  // More colors, saved with the project and in the file that comes out.
  await click('Wide color · Display P3')
  await page.getByText('P3').first().waitFor()
  await page.waitForTimeout(400)
  await shot('print-3')
  let d = await project()
  assert.deepEqual([d.depth, d.gamut, d.background], [16, 'display-p3', '#0000ff'])
  await click('Save or share')
  const png = await save(() => click('Export PNG'))
  assert.equal(png.bytes[24], 16)
  await label('Color depth').selectOption('8')
  await page.waitForTimeout(300)
  d = await project()
  assert.deepEqual([d.depth, d.gamut], [undefined, undefined])
  assert.deepEqual(await middle(), before)
  assert.deepEqual(errors, [])
  console.log('PASS · print preview, CMYK files and wide color work in the app.')
} catch (e) {
  await shot('print-fail')
  throw e
} finally {
  await browser.close()
}
