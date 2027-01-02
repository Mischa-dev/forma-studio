import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { unzipSync, zipSync, strToU8, strFromU8 } from 'fflate'
import { blank, item, nano, type Doc } from '../src/suite/model'

const url = process.env.STUDIO_URL || 'http://127.0.0.1:34678'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const page = await browser.newPage({ viewport: { width: 1280, height: 820 }, hasTouch: true })
const errors: string[] = []
page.setDefaultTimeout(8000)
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
async function png() {
  await click('Save or share')
  return (await download('Export PNG')).toString('base64')
}
const trim = 'Trim transparent edges'
const dims = page.locator('.s-context').getByText('211 × 102', { exact: true })
try {
  const d = blank('photo', 320, 180)
  d.name = 'Sticker test'
  const id = nano()
  await page.goto(url + '/?photo&new')
  await click('Transparent')
  await click('Create project')
  await button('Image actions').waitFor()
  await page.keyboard.press('c')
  await click(trim)
  await page.getByText(/Show a layer with visible pixels/).waitFor()
  await page.keyboard.press('Escape')

  // A single soft pixel determines two edges. The full-size source and
  // hidden layer make a geometric "fit to layers" a no-op.
  const input = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 320
    c.height = 180
    const ctx = c.getContext('2d')!
    ctx.fillStyle = '#24caee'
    ctx.fillRect(73, 84, 169, 71)
    ctx.fillStyle = 'rgba(255,0,0,0.004)'
    ctx.fillRect(31, 53, 1, 1)
    return c.toDataURL().split(',')[1]
  })
  const media = Buffer.from(input, 'base64')
  d.sources = [
    {
      id,
      name: 'Badge.png',
      mime: 'image/png',
      bytes: media.length,
      width: 320,
      height: 180,
      duration: 0,
      hasAudio: false,
    },
  ]
  const full = { x: 160, y: 90, w: 320, h: 180 }
  d.items = [
    item('shape', 'Spare', { ...full, hidden: true, color: '#ff0000' }),
    item('image', 'Badge', { ...full, source: id }),
  ]
  await page.locator('.suite>input[type=file]').setInputFiles({
    name: 'Sticker.forma.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(zipSync({ 'project.json': strToU8(JSON.stringify(d)), ['media/' + id]: media })),
  })
  await page.locator('.s-title').filter({ hasText: d.name }).waitFor({ state: 'attached' })
  const before = await archive()
  const original = await png()
  await click('Image actions')
  await click(trim)
  await dims.waitFor()
  await page.keyboard.press('Escape')
  assert.deepEqual((await archive()).doc.items, before.doc.items)

  await page.setViewportSize({ width: 360, height: 740 })
  await page.keyboard.press('c')
  await button(trim).tap()
  await dims.waitFor()
  for (const width of [320, 360]) {
    await page.setViewportSize({ width, height: 740 })
    const [available, content] = await page
      .locator('.s-context-scroll')
      .evaluate((el) => [el.clientWidth, el.scrollWidth])
    assert.ok(content <= available + 1, 'Crop controls: ' + content + ' px in ' + available + ' px')
  }
  if (process.env.TEST_SHOTS) await page.screenshot({ path: '/tmp/forma-trim.png' })
  await page.locator('.s-context .s-action').tap()
  await page.setViewportSize({ width: 1280, height: 820 })
  const { doc, files } = await archive()
  assert.deepEqual([doc.width, doc.height], [211, 102])
  assert.deepEqual(
    doc.items,
    before.doc.items.map((i) => ({ ...i, x: i.x - 31, y: i.y - 53 })),
  )
  assert.deepEqual(doc.sources, before.doc.sources)
  assert.ok(Buffer.from(files['media/' + doc.sources[0].id]).equals(media))
  const cropped = await png()
  const pixels = await page.evaluate(
    async ([a, b]) => {
      const results: Uint8ClampedArray[] = []
      for (const [j, base64] of [a, b].entries()) {
        const image = await createImageBitmap(
          new Blob([Uint8Array.from(atob(base64), (q) => q.charCodeAt(0))], { type: 'image/png' }),
        )
        const c = document.createElement('canvas')
        c.width = image.width
        c.height = image.height
        const ctx = c.getContext('2d')!
        ctx.drawImage(image, 0, 0)
        results.push(ctx.getImageData(j ? 0 : 31, j ? 0 : 53, 211, 102).data)
      }
      const [orig, out] = results
      return [out[3], out.at(-1), orig.every((v, j) => v === out[j])]
    },
    [original, cropped],
  )
  assert.deepEqual(pixels, [1, 255, true])
  await page.keyboard.press('c')
  await click(trim)
  await page.getByText(/no transparent edges/).waitFor()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+z')
  const undone = (await archive()).doc
  assert.deepEqual([undone.width, undone.height, undone.items], [320, 180, before.doc.items])
  await page.keyboard.press('c')
  await click(trim)
  await dims.waitFor()
  await page.locator('.s-title').click()
  await page.getByLabel('Project name').fill('Changed after preview')
  await click('Rename')
  await page.locator('.s-context .s-action').click()
  await page.getByText('The image changed. Try Trim again.').waitFor()
  assert.equal((await archive()).doc.width, 320)
  await button(trim).press('Enter')
  await page.locator('.s-context .s-action:focus').waitFor()
  await button(trim).press('Enter')
  await page.locator('.s-context .s-action:focus').waitFor({ timeout: 2200 })
  await page.keyboard.press('Enter')
  await dims.waitFor({ state: 'hidden' })
  assert.equal((await archive()).doc.width, 211)
  assert.deepEqual(errors, [])
  console.log(
    'PASS · Transparent trim: exact 211 × 102 PNG, 1/255 edge, source, hidden layer, touch, cancel, empty and full-canvas guards and Undo.',
  )
} finally {
  await browser.close()
}
