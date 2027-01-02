import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { zipSync, strToU8, strFromU8, unzipSync } from 'fflate'
import { blank, item, nano, type Doc } from '../src/suite/model'

const url = process.env.STUDIO_URL || 'http://127.0.0.1:34678'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const page = await browser.newPage({ viewport: { width: 1280, height: 820 }, hasTouch: true })
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(15000)
const click = (name: string) => page.getByRole('button', { name, exact: true }).first().click()
async function download(name: string) {
  const [file] = await Promise.all([page.waitForEvent('download'), click(name)])
  return readFile(await file.path())
}
async function archive() {
  await click('File menu')
  const files = unzipSync(await download('Download project'))
  const doc = JSON.parse(strFromU8(files['project.json'])) as Doc
  return { doc, mask: files['media/' + doc.items[0].maskSource] }
}
// Read actual downloaded pixels in the center of each 40 px strip.
async function pixels(format = 'PNG') {
  const file = await download('Export ' + format)
  return page.evaluate(
    async (src) => {
      const image = new Image()
      image.src = src
      await image.decode()
      const c = document.createElement('canvas')
      c.width = image.width
      c.height = image.height
      const ctx = c.getContext('2d')!
      ctx.drawImage(image, 0, 0)
      return Array.from({ length: 8 }, (_, k) => [...ctx.getImageData(20 + k * 40, 80, 1, 1).data])
    },
    'data:image/' + format.toLowerCase() + ';base64,' + file.toString('base64'),
  )
}
async function png() {
  await click('Save or share')
  return pixels()
}
const coverage = (strips: number[][]) => strips.map((p) => p[3])
const transparent = page.getByRole('checkbox', { name: 'Transparent background' })
const preview = page.getByRole('img', { name: 'Export preview' })

try {
  await page.goto(url + '/?photo&new')
  await click('Create project')
  await page.locator('.s-stage').waitFor()
  // Include a 1/255 edge and half-coverage antialiasing.
  const alpha = [0, 1, 16, 64, 128, 192, 224, 255]
  const mask = Buffer.from(
    await page.evaluate((alpha) => {
      const c = document.createElement('canvas')
      c.width = 320
      c.height = 160
      const ctx = c.getContext('2d')!
      alpha.forEach((a, k) => {
        ctx.fillStyle = 'rgba(255,255,255,' + a / 255 + ')'
        ctx.fillRect(k * 40, 0, 40, 160)
      })
      return c.toDataURL().split(',')[1]
    }, alpha),
    'base64',
  )
  async function open(name: string) {
    const d = blank('photo', 320, 160)
    d.name = name
    const id = nano()
    const full = { x: 160, y: 80, w: 320, h: 160 }
    d.sources = [
      {
        id,
        name: 'Coverage.png',
        mime: 'image/png',
        bytes: mask.length,
        width: 320,
        height: 160,
        duration: 0,
        hasAudio: false,
      },
    ]
    d.items = [item('shape', 'Strip', { ...full, color: '#ff0000', maskSource: id })]
    if (name === 'Clipping') {
      d.items.unshift(item('shape', 'Backing', { ...full, h: 40, y: 80, color: '#00ff00', opacity: 0.5 }))
      d.items.push(item('shape', 'Blue', { ...full, color: '#0000ff' }))
    }
    if (name === 'Dark canvas') {
      d.background = '#000000'
      d.items.push(item('adjust', 'Local invert', { ...full, grade: { invert: 100 }, maskSource: id }))
    }
    await page.locator('.suite>input[type=file]').setInputFiles({
      name: d.name + '.forma.zip',
      mimeType: 'application/zip',
      buffer: Buffer.from(zipSync({ 'project.json': strToU8(JSON.stringify(d)), ['media/' + id]: mask })),
    })
    await page.locator('.s-title').filter({ hasText: d.name }).waitFor({ state: 'attached' })
  }

  await open('Edge coverage')
  const original = await png()
  assert.deepEqual(coverage(original), alpha)
  await click('Add adjustment layer')
  await click('Effects')
  const field = page.getByLabel('Invert', { exact: true }).first()
  await field.fill('100')
  await field.press('Enter')
  const graded = await png()
  if (process.env.PHOTO_SHOTS)
    await page.screenshot({ path: process.env.PHOTO_SHOTS + '/photo-composite.png' })
  assert.deepEqual(coverage(graded), alpha)
  assert.deepEqual(graded[4], [0, 255, 255, 128])
  await page.keyboard.press('Control+z')
  assert.deepEqual(await png(), original)
  await page.keyboard.press('Control+Shift+z')
  assert.deepEqual(await png(), graded)
  const opacity = page.getByLabel('Opacity', { exact: true }).first()
  await opacity.fill('50')
  await opacity.press('Enter')
  const half = await png()
  assert.deepEqual(coverage(half), alpha)
  assert.ok(half[4].slice(0, 3).every((v) => Math.abs(v - 128) <= 2))
  await page.getByLabel('Blend', { exact: true }).first().selectOption('subtract')
  assert.deepEqual(coverage(await png()), alpha)

  // The overlay recolors the base while keeping the edges and the art behind it.
  await open('Clipping')
  await page.locator('.s-layer').filter({ hasText: 'Blue' }).click()
  await click('Image actions')
  await click('Clip to layer below')
  const clipped = await png()
  assert.deepEqual(clipped[0], [0, 255, 0, 128])
  assert.deepEqual(clipped[4], [0, 85, 170, 192], 'No red base color should bleed through the blue overlay')
  await click('Hide Backing')
  const alone = await png()
  if (process.env.PHOTO_SHOTS) await page.screenshot({ path: process.env.PHOTO_SHOTS + '/photo-clip.png' })
  assert.deepEqual(coverage(alone), alpha)
  assert.deepEqual(alone[4], [0, 0, 255, 128])

  // A solid project keeps its canvas by default. Omit it only in this file.
  await open('Dark canvas')
  const before = await archive()
  await click('Save or share')
  assert.equal(await transparent.isChecked(), false)
  await preview.waitFor()
  const src = await preview.getAttribute('src')
  await transparent.press('Space')
  await page.waitForFunction((old) => {
    const image = document.querySelector<HTMLImageElement>('img[alt="Export preview"]')
    return image?.complete && image.src !== old
  }, src)
  if (process.env.PHOTO_SHOTS)
    await page.screenshot({ path: process.env.PHOTO_SHOTS + '/photo-transparency.png' })
  const masked = await pixels()
  assert.deepEqual(coverage(masked), alpha)
  assert.ok(masked[4].slice(0, 3).every((v) => Math.abs(v - 128) <= 2))
  assert.deepEqual(masked[7], [0, 255, 255, 255])
  await click('Save or share')
  await click('WebP')
  await transparent.tap()
  assert.deepEqual(coverage(await pixels('WebP')), alpha)
  await click('Save or share')
  await transparent.check()
  await click('JPEG')
  assert.equal(await transparent.count(), 0)
  const jpeg = await pixels('JPEG')
  assert.ok(
    jpeg[0].slice(0, 3).every((v) => v < 5),
    'JPEG must keep the black canvas',
  )
  assert.deepEqual((await png())[0], [0, 0, 0, 255])
  assert.deepEqual(await archive(), before)
  assert.deepEqual(errors, [])
  console.log(
    'PASS · Masked edges keep alpha across grading, opacity, clipping, blend, undo, redo, PNG and WebP. JPEG and project keep their canvas.',
  )
} finally {
  await browser.close()
}
