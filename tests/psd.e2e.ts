import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { unzipSync, strFromU8 } from 'fflate'
import { readPsd, writePsd, initializeCanvas, type PixelData } from 'ag-psd'
import type { Doc } from '../src/suite/model'

const url = process.env.STUDIO_URL || 'http://127.0.0.1:34678'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const page = await browser.newPage({ viewport: { width: 1400, height: 890 } })
const errors: string[] = []
page.on('pageerror', (e) => {
  errors.push(e.message)
  console.log(e.message)
})
page.setDefaultTimeout(14000)
const btn = (name: string) => page.getByRole('button', { name, exact: true }).first()
const click = (name: string) => btn(name).click()
const shot = async (name: string) => {
  if (process.env.TEST_SHOTS) await page.screenshot({ path: '/tmp/' + name + '.png' })
}
const label = (name: string) => page.getByLabel(name, { exact: true }).first()
function pixels(width: number, height: number, color = [0, 0, 0, 0]) {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let j = 0; j < data.length; j += 4) data.set(color, j)
  return { width, height, data } as ImageData
}
initializeCanvas(() => {
  throw Error('Unexpected canvas')
}, pixels)
const incoming = Buffer.from(
  writePsd({
    width: 128,
    height: 80,
    imageData: pixels(128, 80),
    children: [
      {
        name: 'Print',
        blendMode: 'pass through',
        children: [
          {
            name: 'Ribbon',
            imageData: pixels(80, 32, [255, 25, 45, 255]),
            left: 20,
            top: 26,
            mask: { imageData: pixels(42, 32, [255, 255, 255, 255]), left: 58, top: 26, defaultColor: 0 },
          },
          {
            name: 'Label',
            text: {
              text: 'Midnight',
              transform: [1, 0, 0, 1, 12, 16],
              style: { font: { name: 'ArialMT' }, fontSize: 12, fillColor: { r: 229, g: 235, b: 242 } },
            },
            imageData: pixels(64, 12, [45, 10, 10, 255]),
            left: 12,
            top: 6,
          },
        ],
      },
    ],
  }),
)
const open = async (buffer: Buffer, name = 'Test.psd') => {
  await page.goto(url + '/?photo&new')
  await label('Project name').fill('Test')
  await click('Create project')
  await page.locator('.s-stage').waitFor()
  await page
    .locator('.suite>input[type=file]')
    .setInputFiles({ name, mimeType: /psd$/.test(name) ? 'image/vnd.adobe.photoshop' : '', buffer })
  await page.locator('.s-layer').nth(1).waitFor()
  await page.locator('.s-title small').filter({ hasText: 'Saved' }).waitFor()
}
async function download(f: () => Promise<void>) {
  const [dl] = await Promise.all([page.waitForEvent('download'), f()])
  return readFile(await dl.path())
}
async function bundle() {
  const bytes = await download(async () => {
    await click('File menu')
    await click('Download project')
  })
  const files = unzipSync(bytes)
  return JSON.parse(strFromU8(files['project.json'])) as Doc
}
async function png() {
  const data = await download(async () => {
    await click('Save or share')
    await click('PNG')
    await click('Export PNG')
  })
  return page.evaluate(async (encoded) => {
    const layer = await createImageBitmap(new Blob([Uint8Array.from(atob(encoded), (x) => x.charCodeAt(0))]))
    const c = document.createElement('canvas')
    c.width = layer.width
    c.height = layer.height
    const x = c.getContext('2d')!
    x.drawImage(layer, 0, 0)
    return [30, 57, 58, 60, 80, 105].map((p) => [...x.getImageData(p, 42, 1, 1).data])
  }, data.toString('base64'))
}
try {
  await open(incoming)
  await click('Collapse Print')
  assert.equal(await page.locator('.s-layer').count(), 0)
  await click('Expand Print')
  await btn('Select group Print').dblclick()
  await label('Group name').fill('Logotype')
  await label('Group name').press('Enter')
  await click('Label')
  assert.equal(await label('Edit text').inputValue(), 'Midnight')
  await label('Edit text').fill('Sunrise')
  await label('Edit text').press('Tab')
  await shot('psd-edit')
  const first = await bundle()
  assert.equal(first.items[0].groupName, 'Logotype')
  assert.equal(first.items[1].type, 'text')
  assert.equal(first.items[1].text, 'Sunrise')
  assert.ok(first.items[0].maskSource)
  const rendered = await png()
  console.log(
    'Input mask alphas',
    rendered.map((p) => p[3]),
  )
  assert.deepEqual(
    rendered.map((p) => p[3]),
    [0, 0, 255, 255, 255, 0],
  )
  await click('Ribbon')
  await click('Toggle mask')
  const off = await png()
  assert.deepEqual(
    off.map((p) => p[3]),
    [255, 255, 255, 255, 255, 0],
  )
  await click('Toggle mask')
  await click('Save or share')
  await click('PSD')
  await page.getByText('1 text layer · 1 mask').waitFor()
  await shot('psd-summary')
  const data = await download(() => click('Export PSD'))
  const decoded = readPsd(data, { useImageData: true, skipThumbnail: true })
  const folder = decoded.children![0]
  const [layer, text] = folder.children!
  assert.equal(folder.name, 'Logotype')
  assert.equal(text.text?.text, 'Sunrise')
  assert.ok(layer.mask?.imageData)
  assert.equal(layer.imageData!.data[3], 255)
  const mask = layer.mask!,
    m = mask.imageData!
  const at = (x: number) => m.data[4 * ((42 - mask.top!) * m.width + x - mask.left!)]
  assert.equal(at(30), 0)
  assert.equal(at(80), 255)
  // Some browsers and chat apps drop the name, and the picture must still open with its layers.
  await open(data, 'download')
  const second = await bundle()
  const after = await png()
  console.log(
    'Output mask alphas',
    after.map((p) => p[3]),
  )
  assert.deepEqual(after, rendered)
  assert.equal(second.items[1].text, 'Sunrise')
  assert.ok(second.items[0].maskSource)
  assert.ok(Math.abs(first.items[1].x - second.items[1].x) < 0.01)
  await click('Select group Logotype')
  await shot('psd-group')
  const field = label('Selection width')
  const width = +(await field.inputValue())
  await field.fill(String(width * 1.5))
  await field.press('Enter')
  await click('Rotate selection right')
  const scaled = await bundle()
  assert.ok(scaled.items.every((i) => Math.abs(i.scale - 1.5) < 0.01 && i.rotation === 90))
  assert.equal(scaled.items[1].text, 'Sunrise')
  assert.equal(scaled.items[0].maskSource, second.items[0].maskSource)
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Control+z')
  const original = await bundle()
  assert.ok(original.items.every((i) => i.scale === 1 && i.rotation === 0))
  await click('Sunrise')
  await page.keyboard.press('Control+Shift+g')
  assert.ok((await bundle()).items.every((i) => !i.group && !i.groupName))
  assert.deepEqual(errors, [])
  console.log(
    'PASS · PSD name, group, live type edits, raster content, independent mask, reveal and pixel-for-pixel round trip.',
  )
} catch (e) {
  await page.screenshot({ path: process.env.TEST_SHOTS || '/tmp/psd-fail.png' })
  console.log((await page.locator('body').innerText()).slice(-570))
  throw e
} finally {
  await browser.close()
}
