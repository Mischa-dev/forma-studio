import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { unzipSync, zipSync, strToU8, strFromU8 } from 'fflate'
import { blank, item, type Doc } from '../src/suite/model'

const url = process.env.STUDIO_URL || 'http://127.0.0.1:34678'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const page = await browser.newPage({ viewport: { width: 1280, height: 820 }, hasTouch: true })
const errors: string[] = []
page.setDefaultTimeout(11000)
page.on('pageerror', (e) => errors.push(e.message))
const button = (name: string) => page.getByRole('button', { name, exact: true }).first()
const click = (name: string) => button(name).click()
const download = async (name: string) => {
  const [result] = await Promise.all([page.waitForEvent('download'), click(name)])
  return readFile(await result.path())
}
const archive = async () => {
  await click('File menu')
  const files = unzipSync(await download('Download project'))
  return { doc: JSON.parse(strFromU8(files['project.json'])) as Doc, files }
}
const preview = page.getByLabel('Sticker preview')
async function customize() {
  await click('Save or share')
  await click('Sticker PNG')
  await preview.waitFor()
  for (const [name, v] of [
    ['Border width', '8.2'],
    ['Clear margin', '3.5'],
    ['Border color hex', '#00ffaa'],
  ]) {
    const field = page.getByLabel(name, { exact: true })
    await field.fill(v)
    await field.press('Enter')
  }
  assert.equal(await page.getByLabel('Clear margin', { exact: true }).inputValue(), '4')
  assert.equal(await page.getByLabel('Border width', { exact: true }).inputValue(), '8')
  await page.getByText('224 × 144 px', { exact: true }).waitFor()
}
try {
  await page.goto(url + '/?photo&new')
  await click('Create project')
  await click('Save or share')
  await click('Sticker PNG')
  await page.getByText(/Show a layer with visible artwork/).waitFor()
  await click('Back')
  await page.waitForFunction(() => document.activeElement?.textContent?.includes('Sticker PNG'))
  await page.keyboard.press('Escape')
  const d = blank('photo', 2400, 1500)
  d.name = 'Golden tag'
  d.background = '#123456'
  // A tiny badge at the left edge. The sticker needs extra space to
  // add the border even where no original pixels remain to the left.
  d.items = [
    item('shape', 'Hidden', { x: 1200, y: 750, w: 2400, h: 1500, color: '#ffff00', hidden: true }),
    item('shape', 'Tag', { x: 100, y: 120, w: 200, h: 120, color: '#ff9922' }),
  ]
  await page.locator('.suite>input[type=file]').setInputFiles({
    name: 'Tag.forma.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(zipSync({ 'project.json': strToU8(JSON.stringify(d)) })),
  })
  await page.locator('.s-title').filter({ hasText: d.name }).waitFor({ state: 'attached' })
  const before = (await archive()).doc
  await customize()
  // A partial redraw must never save an old preview or a blank PNG.
  await preview.evaluate((c: HTMLCanvasElement) => {
    const ctx = c.getContext('2d')!
    const put = ctx.putImageData
    ctx.putImageData = () => {
      ctx.putImageData = put
      throw Error('Sticker redraw interrupted')
    }
  })
  const width = page.getByLabel('Border width', { exact: true })
  await width.fill('7')
  await width.press('Enter')
  await page.getByRole('alert').filter({ hasText: 'Sticker redraw interrupted' }).waitFor()
  assert.ok(await button('Add to shelf').isDisabled())
  assert.ok(await button('Save sticker').isDisabled())
  await width.fill('8')
  await width.press('Enter')
  await page.getByText('224 × 144 px', { exact: true }).waitFor()
  assert.ok(await button('Save sticker').isEnabled())
  await page.setViewportSize({ width: 320, height: 690 })
  assert.ok(await page.locator('.s-modal-body').evaluate((e) => e.scrollWidth <= e.clientWidth + 1))
  if (process.env.TEST_SHOTS) await page.screenshot({ path: '/tmp/forma-sticker.png' })
  const [result] = await Promise.all([page.waitForEvent('download'), button('Save sticker').tap()])
  assert.equal(result.suggestedFilename(), 'Golden tag sticker.png')
  const bytes = await readFile(await result.path())
  const sample = await page.evaluate(async (b) => {
    const image = await createImageBitmap(
      new Blob([Uint8Array.from(atob(b), (s) => s.charCodeAt(0))], { type: 'image/png' }),
    )
    const c = document.createElement('canvas')
    c.width = image.width
    c.height = image.height
    const ctx = c.getContext('2d')!
    ctx.drawImage(image, 0, 0)
    const result: number[][] = []
    for (const [x, y] of [
      [4, 4],
      [3, 70],
      [4, 70],
      [12, 70],
      [219, 70],
      [220, 70],
    ])
      result.push(Array.from(ctx.getImageData(x, y, 1, 1).data))
    return { size: [image.width, image.height], result }
  }, bytes.toString('base64'))
  const clear = [0, 0, 0, 0],
    border = [0, 255, 170, 255]
  assert.deepEqual(sample, {
    size: [224, 144],
    result: [clear, clear, border, [255, 153, 34, 255], border, clear],
  })
  await page.setViewportSize({ width: 1280, height: 820 })
  const after = (await archive()).doc
  assert.deepEqual(
    [after.width, after.height, after.items, after.background],
    [before.width, before.height, before.items, before.background],
  )
  await customize()
  await click('Add to shelf')
  await preview.waitFor({ state: 'detached' })
  await page.goto(url + '/?video&new')
  await click('Create project')
  await click('Media shelf')
  await page.locator('.s-sample img').waitFor()
  await click('Use in Video')
  const clip = page.locator('.vt-clip').first()
  await clip.waitFor()
  await clip.click()
  await click('Cut to beat')
  await click('Pulse clip')
  await click('Add pulses')
  await page.locator('.ve-montage').waitFor({ state: 'detached' })
  const { doc, files } = await archive()
  assert.equal(doc.items.length, 1)
  assert.ok(doc.items[0].keys?.some((k) => (k.values.scale ?? 0) > doc.items[0].scale))
  assert.equal(doc.items[0].source, doc.sources[0].id)
  assert.ok(Buffer.from(files['media/' + doc.sources[0].id]).equals(bytes))
  assert.deepEqual(errors, [])
  console.log(
    'PASS · Sticker PNG with a round border at a canvas edge. 320 px touch, exact transparent pixels and byte-identical media in a pulsing Video clip.',
  )
} finally {
  await browser.close()
}
