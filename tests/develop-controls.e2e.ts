import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { unzipSync, strFromU8 } from 'fflate'
import type { Doc } from '../src/suite/model'

const url = process.env.STUDIO_URL || 'http://127.0.0.1:34678'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const page = await browser.newPage({ viewport: { width: 1330, height: 828 }, hasTouch: true })
const panel = page.getByRole('dialog', { name: 'Develop', exact: true })
const button = (name: string) => panel.getByRole('button', { name, exact: true })
const field = (name: string) => panel.getByLabel(name, { exact: true })
const exposure = field('Exposure slider')
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(15000)

async function archive() {
  await page.locator('.s-busy').waitFor({ state: 'detached' })
  await page.locator('.s-title small').filter({ hasText: 'Saved' }).waitFor({ state: 'attached' })
  await page.getByRole('button', { name: 'File menu' }).click()
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download project' }).click(),
  ])
  const files = unzipSync(await readFile(await download.path()))
  const doc = JSON.parse(strFromU8(files['project.json'])) as Doc
  return { files, layer: doc.items[0] }
}
try {
  await page.goto(url + '/?photo&new')
  await page.getByLabel('Project name', { exact: true }).fill('Develop gestures')
  await page.getByRole('button', { name: 'Create project' }).click()
  await page.locator('.s-stage').waitFor()
  const pixels = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 600
    canvas.height = 400
    const ctx = canvas.getContext('2d')!
    const sky = ctx.createLinearGradient(0, 0, 600, 0)
    sky.addColorStop(0, '#132f53')
    sky.addColorStop(0.5, '#756486')
    sky.addColorStop(1, '#efd99e')
    ctx.fillStyle = sky
    ctx.fillRect(10, 0, 590, 400)
    ctx.fillStyle = '#ffb94b'
    ctx.beginPath()
    ctx.arc(430, 115, 46, 0, Math.PI * 2)
    ctx.fill()
    return canvas.toDataURL().split(',')[1]
  })
  const original = Buffer.from(pixels, 'base64')
  await page.locator('.suite>input[type=file]').setInputFiles({
    name: 'Dusk.png',
    mimeType: 'image/png',
    buffer: original,
  })
  await page.locator('.s-layer').waitFor()
  await page.locator('.s-title small').filter({ hasText: 'Saved' }).waitFor({ state: 'attached' })
  await page.keyboard.press('Shift+d')
  await button('Before').click()
  await exposure.press('ArrowRight')
  assert.equal(await button('After').getAttribute('aria-pressed'), 'true')
  assert.equal(await exposure.inputValue(), '0.05')
  assert.notEqual(await exposure.evaluate((el) => getComputedStyle(el).outlineStyle), 'none')
  await exposure.press('Control+z')
  assert.equal(await exposure.inputValue(), '0')
  await exposure.press('Control+Shift+z')
  assert.equal(await exposure.inputValue(), '0.05')
  await button('Reset light').click()

  // A pause to check the preview must not split a single scrub in the undo history.
  const box = (await exposure.boundingBox())!
  const move = (u: number) => page.mouse.move(box.x + u * box.width, box.y + box.height / 2)
  await move(0.5)
  await page.mouse.down()
  await move(0.6)
  await page.waitForTimeout(600)
  await move(0.7)
  await page.mouse.up()
  assert.ok(Number(await exposure.inputValue()) > 1.5)
  await button('Undo adjustment').click()
  assert.equal(await exposure.inputValue(), '0')
  await button('Redo adjustment').click()
  await button('Split').click()
  await button('Color').click()
  await field('Temperature slider').press('ArrowRight')
  assert.equal(await button('Split').getAttribute('aria-pressed'), 'true')
  await button('Light').click()
  await button('Reset light').click()
  assert.equal(await exposure.inputValue(), '0')
  await button('Color').click()
  assert.equal(await field('Temperature').inputValue(), '1')

  await button('Masks').click()
  await button('Add linear mask').click()
  const pin = button('Move Linear 1')
  const extent = button('Mask extent')
  const start = (await pin.boundingBox())!
  const end = (await extent.boundingBox())!
  await pin.press('Shift+ArrowRight')
  assert.ok((await pin.boundingBox())!.x > start.x + 50)
  assert.ok((await extent.boundingBox())!.x > end.x + 50)
  await extent.press('ArrowUp')
  assert.ok((await extent.boundingBox())!.y < end.y - 2)
  await page.setViewportSize({ width: 360, height: 750 })
  await button('Add brush mask').tap()
  const preview = (await field('Develop preview').boundingBox())!
  for (const u of [0.25, 0.75])
    await page.touchscreen.tap(preview.x + u * preview.width, preview.y + preview.height / 2)
  await button('Undo adjustment').tap()
  assert.ok(await button('Clear strokes').isEnabled())
  await field('Local exposure slider').press('ArrowRight')
  assert.equal(await button('Show mask').getAttribute('aria-pressed'), 'false')
  await button('Apply changes').tap()
  await panel.waitFor({ state: 'detached' })
  await page.setViewportSize({ width: 1330, height: 828 })
  const { files, layer } = await archive()
  const { settings, negative } = layer.develop!
  assert.ok(original.equals(files['media/' + negative]))
  assert.notEqual(layer.source, negative)
  assert.equal(settings.warmth, 1)
  assert.equal(settings.pins[0].a[0], 0.6)
  const brush = settings.pins[1]
  assert.equal(brush.brush.length, 1)
  assert.ok(Math.abs(brush.brush[0].points[0][0] - 0.25) < 0.01)
  assert.equal(brush.exposure, 0.05)
  await page.locator('.s-busy').waitFor({ state: 'detached' })
  await page.keyboard.press('Control+z')
  await page.getByRole('button', { name: 'Redo Develop image' }).waitFor()
  const reverted = await archive()
  assert.equal(reverted.layer.source, negative)
  assert.equal(reverted.layer.develop, undefined)
  assert.deepEqual(errors, [])
  console.log(
    'PASS · Develop slider feedback, undo per gesture, mask keyboard and touch controls, preserved original.',
  )
} finally {
  await browser.close()
}
