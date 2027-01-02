import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { unzipSync, strFromU8 } from 'fflate'
import type { Doc } from '../src/suite/model'
const url = process.env.STUDIO_URL || 'http://127.0.0.1:34678'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const page = await browser.newPage({ viewport: { width: 1330, height: 828 } })
const errors: string[] = []
page.on('pageerror', (e) => {
  errors.push(e.message)
  console.log(e.message)
})
page.setDefaultTimeout(12000)
const btn = (name: string) => page.getByRole('button', { name, exact: true }).first()
const click = (name: string) => btn(name).click()
const shot = async (name: string) => {
  if (process.env.TEST_SHOTS) await page.screenshot({ path: '/tmp/' + name + '.png' })
}
const label = (name: string) => page.getByLabel(name, { exact: true }).first()
const saved = async () => {
  await page.locator('.s-busy').waitFor({ state: 'detached' })
  await page.locator('.s-title small').filter({ hasText: 'Saved' }).waitFor({ state: 'attached' })
}
const input = page.locator('.suite>input[type=file]')
async function fill(name: string, value: string) {
  const el = label(name)
  await el.fill(value)
  await el.press('Enter')
}
async function archive() {
  await click('File menu')
  const [dl] = await Promise.all([page.waitForEvent('download'), click('Download project')])
  const buffer = await readFile(await dl.path())
  const doc = JSON.parse(strFromU8(unzipSync(buffer)['project.json'])) as Doc
  return { buffer, doc }
}
async function drag(points: number[][]) {
  await page.mouse.move(points[0][0], points[0][1])
  await page.mouse.down()
  for (const [x, y] of points.slice(1)) await page.mouse.move(x, y, { steps: 8 })
  await page.mouse.up()
}
import { rawFixture } from './dng.mjs'
import { camera } from '../src/photo/develop/raw'
import { loadNegative } from '../src/photo/develop/negative'
const panel = page.locator('.pd-modal')
async function print() {
  const [dl] = await Promise.all([page.waitForEvent('download'), click('Download 16-bit PNG')])
  const bytes = await readFile(await dl.path())
  assert.equal(bytes[24], 16)
  return bytes
}
async function change(name: string, value: string) {
  const field = panel.getByLabel(name, { exact: true })
  await field.fill(value)
  await field.press('Enter')
}
async function area() {
  return (await label('Develop preview').boundingBox())!
}
const pixels = async () =>
  page.locator('[aria-label="Developed image"]').evaluate((node: HTMLCanvasElement) => {
    const c = node.getContext('2d')!
    return [
      [0.12, 0.3],
      [0.8, 0.3],
      [0.5, 0.5],
    ].map(([u, v]) =>
      Array.from(c.getImageData(Math.floor(node.width * u), Math.floor(node.height * v), 1, 1).data),
    )
  })
async function viewport(width: number, height: number) {
  await page.setViewportSize({ width, height })
  await page.waitForTimeout(170)
  assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  assert.ok(await page.locator('.pd-foot-tools').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
}
try {
  await page.goto(url + '/?photo&new')
  await label('Project name').fill('Develop test')
  await click('Create project')
  await saved()
  const src = rawFixture()
  await input.setInputFiles(src)
  await btn('Auto light').waitFor()
  await panel.getByText(/Studio CFA/).waitFor()
  assert.ok(await label('Keep editable master').isChecked())
  assert.ok(await label('Match canvas').isChecked())
  const plain = await print()
  assert.equal(plain.readUInt32BE(16), 384)
  const start = await pixels()
  await change('Exposure', '-1')
  await click('Split')
  await page.waitForFunction(() => {
    const c = document.querySelector('[aria-label="Developed image"]') as HTMLCanvasElement
    return c?.getContext('2d')!.getImageData(307, 77, 1, 1).data[0] < 165
  })
  assert.ok((await pixels())[1][0] < start[1][0] - 40)
  await shot('develop-raw')
  await click('Undo adjustment')
  assert.equal(await panel.getByLabel('Exposure', { exact: true }).inputValue(), '0')
  await click('Redo adjustment')
  await click('Masks')
  await click('Add linear mask')
  let box = await area()
  await drag([
    [box.x + 0.15 * box.width, box.y + 0.2 * box.height],
    [box.x + 0.78 * box.width, box.y + 0.2 * box.height],
  ])
  await change('Local exposure', '1.25')
  await click('Add brush mask')
  box = await area()
  await drag([
    [box.x + 0.1 * box.width, box.y + 0.3 * box.height],
    [box.x + 0.9 * box.width, box.y + 0.8 * box.height],
  ])
  await change('Local contrast', '28')
  await click('Clipping warnings')
  await click('Clipping warnings')
  await viewport(360, 750)
  await shot('develop-phone')
  await viewport(320, 650)
  await viewport(920, 655)
  await viewport(1330, 828)
  await click('Color')
  await change('Temperature', '14')
  await click('Detail')
  await change('Sharpen', '15')
  await click('Save develop profile')
  await label('Profile name').fill('Late show')
  await panel.getByRole('button', { name: 'Save', exact: true }).click()
  const adjusted = await print()
  assert.ok(!plain.equals(adjusted))
  await click('Add print')
  await btn('Lumen').waitFor()
  await saved()
  const { doc, buffer } = await archive()
  assert.deepEqual([doc.width, doc.height], [384, 256])
  assert.equal(doc.sources.length, 2)
  const bundle = unzipSync(buffer)
  const layer = doc.items[0],
    dev = layer.develop!
  const ns = bundle['media/' + dev.negative]
  assert.ok(Buffer.from(bundle['media/' + layer.source]).equals(adjusted))
  assert.deepEqual(await loadNegative(new Blob([ns])), (await camera(new Blob([src.buffer]))).image)
  assert.ok(!buffer.includes(src.buffer))
  assert.ok(!buffer.includes('Studio CFA'))
  assert.equal(dev.settings.pins.length, 2)
  assert.ok(dev.settings.pins[1].brush[0].points.length > 4)
  assert.equal(dev.settings.pins[0].exposure, 1.25)
  assert.equal(dev.settings.sharpen, 15)
  const old = page.url()
  await input.setInputFiles({ name: 'Travel.forma.zip', mimeType: 'application/zip', buffer })
  await page.waitForURL((u) => u.href !== old)
  await btn('Lumen').waitFor()
  await saved()
  await page.keyboard.press('Shift+d')
  await btn('Auto light').waitFor()
  await panel.getByText(/16-bit linear master/).waitFor()
  assert.equal(await label('Develop profile').inputValue(), 'Late show')
  assert.ok((await print()).equals(adjusted))
  await click('Reset development')
  assert.ok((await print()).equals(plain))
  await click('Apply changes')
  await panel.waitFor({ state: 'detached' })
  await saved()
  const reopened = await archive()
  assert.equal(reopened.doc.sources.length, 2)
  assert.notEqual(reopened.doc.items[0].develop?.negative, dev.negative)
  assert.equal(reopened.doc.items[0].develop?.settings.pins.length, 0)
  await page.keyboard.press('Control+z')
  await saved()
  assert.equal((await archive()).doc.items[0].develop?.settings.pins.length, 2)
  await page.goto(url + '/?photo&demo')
  await click('Develop photo')
  await btn('Auto light').waitFor()
  assert.equal(await label('New layer').isDisabled(), true)
  await label('Develop profile').selectOption({ label: 'Alpine' })
  await click('Split')
  await page.waitForTimeout(650)
  await shot('develop-split')
  await click('Add print')
  await panel.waitFor({ state: 'detached' })
  await saved()
  const cover = (await archive()).doc
  assert.equal(cover.items[0].locked, true)
  assert.equal(cover.items[1].develop?.negative, cover.items[0].source)
  assert.equal(cover.items[1].develop?.linear, false)
  assert.equal(cover.items[1].grade?.contrast, 6)
  assert.deepEqual(errors, [])
  console.log(
    'PASS · RAW, local adjustments, 16-bit print, private profile, exact reprint from archive, undo and locked originals.',
  )
} catch (e) {
  await shot('develop-fail')
  console.log((await page.locator('body').innerText()).slice(-850))
  throw e
} finally {
  await browser.close()
}
