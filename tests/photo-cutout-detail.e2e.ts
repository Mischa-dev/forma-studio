import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { strFromU8, unzipSync } from 'fflate'
import type { Doc } from '../src/suite/model'

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const page = await browser.newPage({ viewport: { width: 1360, height: 870 }, hasTouch: true })
page.setDefaultTimeout(15000)
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
const button = (name: string) => page.getByRole('button', { name, exact: true }).first()
const click = (name: string) => button(name).click()
const capture = async (name: string) => {
  if (process.env.PHOTO_SHOTS) await page.screenshot({ path: process.env.PHOTO_SHOTS + '/' + name + '.png' })
}
const image = page.locator('.ct-image')
async function ready() {
  await page.locator('.ct-hud small').filter({ hasText: 'kept' }).waitFor()
  await page.getByText('Tracing edges…').waitFor({ state: 'detached' })
}
async function line(x: number, y: number, x1: number, y1: number) {
  const r = (await image.boundingBox())!
  await page.mouse.move(r.x + x * r.width, r.y + y * r.height)
  await page.mouse.down()
  await page.mouse.move(r.x + x1 * r.width, r.y + y1 * r.height, { steps: 10 })
  await page.mouse.up()
  await ready()
}
async function archive() {
  await click('File menu')
  const [download] = await Promise.all([page.waitForEvent('download'), click('Download project')])
  const files = unzipSync(await readFile(await download.path()))
  const doc = JSON.parse(strFromU8(files['project.json'])) as Doc
  const layer = doc.items[0]
  return { layer, source: files['media/' + layer.source], mask: files['media/' + layer.maskSource] }
}
try {
  await page.addInitScript('globalThis.__name = (f) => f')
  await page.goto((process.env.STUDIO_URL || 'http://127.0.0.1:34678') + '/?photo&new')
  await click('Create project')
  await page.locator('.s-stage').waitFor()
  // Keep each fork connected to the trunk, with 1–3 px tips well below the worker's guide resolution.
  const tree = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 1600
    c.height = 1000
    const g = c.getContext('2d')!
    g.fillStyle = 'white'
    g.fillRect(0, 0, c.width, c.height)
    g.lineCap = 'round'
    g.strokeStyle = '#453226'
    function branch(x: number, y: number, a: number, b: number, width: number) {
      g.lineWidth = width
      g.beginPath()
      g.moveTo(x, y)
      g.lineTo(a, b)
      g.stroke()
    }
    branch(800, 940, 800, 460, 90)
    branch(800, 460, 802, 170, 12)
    for (const side of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        const y = 695 - i * 165
        const end = 800 + side * (300 - i * 50)
        branch(800, y, end, y - 130, 24 - i * 6)
        for (let j = 0; j < 4; j++) {
          branch(end, y - 130, end + side * (310 - j * 46), y - 100 - j * 46, 1 + (j % 3))
        }
      }
    }
    return c.toDataURL().split(',')[1]
  })
  await page.locator('.suite>input[type=file]').setInputFiles({
    name: 'Forks.png',
    mimeType: 'image/png',
    buffer: Buffer.from(tree, 'base64'),
  })
  await page.locator('.s-layer').waitFor()
  const before = await archive()
  await click('Cut out subject')
  await ready()
  await capture('tree-auto')
  await click('Keep')
  await line(0.5, 0.84, 0.5, 0.55)
  await click('Remove')
  await line(0.11, 0.12, 0.14, 0.3)
  await capture('tree-strokes')
  await click('Mask')
  await capture('tree-mask')
  await click('Cutout')
  await capture('tree-result')
  await click('Apply mask')
  await page.locator('dialog').waitFor({ state: 'detached' })
  const after = await archive()
  assert.deepEqual(after.source, before.source)
  assert.equal(after.layer.source, before.layer.source)
  assert.equal(after.layer.cutout?.marks.length, 2)
  if (process.env.PHOTO_SHOTS) await writeFile(process.env.PHOTO_SHOTS + '/tree-alpha.png', after.mask)
  const stats = await page.evaluate(
    async ([source, mask]) => {
      const c = document.createElement('canvas')
      const g = c.getContext('2d', { willReadFrequently: true })!
      const read = async (png: string) => {
        const img = new Image()
        img.src = 'data:image/png;base64,' + png
        await img.decode()
        c.width = img.width
        c.height = img.height
        g.drawImage(img, 0, 0)
        return g.getImageData(0, 0, c.width, c.height).data
      }
      const data = await read(source),
        alpha = await read(mask)
      let twigs = 0,
        kept = 0,
        white = 0,
        lostTrunk = 0
      for (let i = 0; i < c.width * c.height; i++) {
        const x = i % c.width,
          red = data[4 * i],
          a = alpha[4 * i + 3]
        if (red === 255 && a >= 128) white++
        if (red < 154 && (x < 550 || x > 1050)) {
          twigs++
          if (a >= 128) kept++
        }
        if (red < 80 && Math.abs(x - 800) < 35 && i / c.width > 500 && a < 128) lostTrunk++
      }
      return { width: c.width, height: c.height, twigs, kept, white, lostTrunk }
    },
    [tree, Buffer.from(after.mask).toString('base64')],
  )
  console.log('Guided cutout', stats)
  assert.deepEqual([stats.width, stats.height], [1600, 1000])
  assert.ok(stats.twigs > 6000 && stats.kept / stats.twigs > 0.98, 'Missing thin branches')
  assert.ok(stats.white < 100, 'White background remained')
  assert.equal(stats.lostTrunk, 0)
  await page.keyboard.press('Control+z')
  assert.deepEqual((await archive()).layer, before.layer)
  await page.keyboard.press('Control+Shift+z')
  assert.deepEqual((await archive()).layer, after.layer)
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
