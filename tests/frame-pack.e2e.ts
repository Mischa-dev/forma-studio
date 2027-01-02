import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { unzipSync, zipSync, strToU8 } from 'fflate'
import { blank, item } from '../src/suite/model'

const url = process.env.STUDIO_URL || 'http://127.0.0.1:34678'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const page = await browser.newPage({ viewport: { width: 1280, height: 820 }, hasTouch: true })
const errors: string[] = []
page.setDefaultTimeout(8000)
page.on('pageerror', (e) => errors.push(e.message))
const button = (name: string) => page.getByRole('button', { name, exact: true }).first()
const click = (name: string) => button(name).click()
const contents = async (name: string) => {
  const [result] = await Promise.all([page.waitForEvent('download'), click(name)])
  return { bytes: await readFile(await result.path()), name: result.suggestedFilename() }
}
async function verify(kind: 'photo' | 'video') {
  const movie = kind === 'video'
  const d = blank(kind, 640, 360)
  d.name = 'Export study ' + kind
  const lane = d.lanes[0]?.id
  d.items = [
    item('shape', 'Subject', {
      lane,
      x: 570,
      y: 180,
      w: 44,
      h: 80,
      color: '#f33057',
      // The last partial frame is shorter than the 30 fps frame grid.
      start: movie ? 2 : 0,
      duration: movie ? 0.02 : 1,
    }),
  ]
  if (movie)
    d.items.push(
      item('shape', 'First frame', { lane, x: 60, y: 180, w: 48, h: 67, color: '#03c7ff', duration: 2 }),
    )
  await page.setViewportSize({ width: 1280, height: 820 })
  await page.goto(url + '/?' + kind + '&new')
  await click('Create project')
  await page.locator('.suite>input[type=file]').setInputFiles({
    name: 'Frames.forma.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(zipSync({ 'project.json': strToU8(JSON.stringify(d)) })),
  })
  await page.locator('.s-title').filter({ hasText: d.name }).waitFor({ state: 'attached' })
  if (movie) await page.keyboard.press('End')
  await click('Save or share')
  if (movie) await click('Frame')
  const regular = await contents(movie ? 'Export Frame' : 'Export PNG')
  await click('Save or share')
  if (!movie) await click('JPEG')
  const open = 'Frame pack · 4 PNG crops'
  await click(open)
  const guide = button('Place subject')
  await guide.waitFor()
  assert.ok(await guide.evaluate((el) => document.activeElement === el))
  const status = page.locator('#fp-position')
  await guide.press('Shift+ArrowRight')
  assert.match(await status.innerText(), /^60%/)
  await guide.press('ArrowLeft')
  assert.match(await status.innerText(), /^59%/)
  await click('Center')
  assert.match(await status.innerText(), /^50%/)
  await click('Back')
  if (!movie) assert.ok(await button('Export JPEG').isVisible())
  await page.waitForFunction(() => document.activeElement?.textContent?.includes('4 PNG crops'))
  await click(open)
  if (movie) await page.setViewportSize({ width: 320, height: 568 })
  await guide.waitFor()
  await guide.scrollIntoViewIfNeeded()
  const body = page.locator('.s-modal-body')
  assert.ok(await body.evaluate((e) => e.scrollWidth <= e.clientWidth + 1))
  const r = (await guide.locator('canvas').boundingBox())!
  assert.ok(Math.abs(r.width / r.height - 640 / 360) < 0.025, 'Full frame stays in proportion')
  await page.touchscreen.tap(r.x + r.width * 0.9, r.y + r.height * 0.5)
  assert.match(await status.innerText(), /^90%/)
  if (process.env.TEST_SHOTS) await page.screenshot({ path: '/tmp/frame-pack-' + kind + '.png' })
  const result = await contents('Download 4 PNGs (.zip)')
  assert.match(result.name, /frames\.zip$/)
  const zip = unzipSync(result.bytes)
  // Derive expected rectangles independently of the app's crop helper.
  const expected: Record<string, [number, number]> = {
    'Square 360x360.png': [360, 360],
    'Portrait 288x360.png': [288, 360],
    'Vertical 198x352.png': [198, 352],
    'Wide 640x360.png': [640, 360],
  }
  assert.deepEqual(Object.keys(zip).sort(), Object.keys(expected).sort())
  const pixels = await page.evaluate(
    async ({ png, files, movie }) => {
      const images: CanvasRenderingContext2D[] = []
      for (const data of [png, ...files.map((f) => f.data)]) {
        const image = await createImageBitmap(
          new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: 'image/png' }),
        )
        const c = document.createElement('canvas')
        c.width = image.width
        c.height = image.height
        const ctx = c.getContext('2d', { willReadFrequently: true })!
        ctx.drawImage(image, 0, 0)
        image.close()
        images.push(ctx)
      }
      const src = images[0]
      if (src.getImageData(570, 180, 1, 1).data[0] < 210) return 'Subject missing from frame'
      if (!movie && src.getImageData(612, 20, 1, 1).data[3] !== 0) return 'Lost alpha'
      for (const [i, f] of files.entries()) {
        const ctx = images[i + 1]
        if (ctx.canvas.width !== f.w || ctx.canvas.height !== f.h) return 'Unexpected dimensions'
        const original = src.getImageData(640 - f.w, (360 - f.h) / 2, f.w, f.h).data
        const actual = ctx.getImageData(0, 0, f.w, f.h).data
        if (!actual.every((byte, i) => byte === original[i])) return 'Pixels differ: ' + f.name
      }
      return 'match'
    },
    {
      png: regular.bytes.toString('base64'),
      files: Object.entries(zip).map(([name, bytes]) => ({
        name,
        data: Buffer.from(bytes).toString('base64'),
        w: expected[name][0],
        h: expected[name][1],
      })),
      movie,
    },
  )
  assert.equal(pixels, 'match')
  await page.setViewportSize({ width: 1280, height: 820 })
  await click('Save or share')
  if (movie) await click('Frame')
  const original = await contents(movie ? 'Export Frame' : 'Export PNG')
  assert.deepEqual(original.bytes, regular.bytes)
}
async function portrait() {
  const d = blank('photo', 1440, 2560)
  d.name = 'Tall sample'
  d.items = [item('shape', 'Sky', { x: 720, y: 440, w: 470, h: 380, color: '#4565ff' })]
  await page.locator('.suite>input[type=file]').setInputFiles({
    name: 'Tall.forma.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(zipSync({ 'project.json': strToU8(JSON.stringify(d)) })),
  })
  await page.locator('.s-title').filter({ hasText: d.name }).waitFor({ state: 'attached' })
  await click('Save or share')
  await click('Frame pack · 4 PNG crops')
  await page.locator('.fp-info').filter({ hasText: '1152 × 2048' }).waitFor()
  const buttonBox = button('Place subject')
  const box = (await buttonBox.boundingBox())!
  const src = (await buttonBox.locator('canvas').boundingBox())!
  assert.ok(Math.abs(src.width / src.height - 9 / 16) < 0.01)
  assert.ok(
    Math.abs(src.width - box.width) < 2 && Math.abs(src.x - box.x) < 2,
    'Subject must follow the picture, not letterboxing',
  )
  await page.mouse.move(src.x + src.width / 2, src.y + src.height / 2)
  await page.mouse.down()
  await page.mouse.move(src.x + src.width / 2, src.y - 12, { steps: 4 })
  await page.mouse.up()
  assert.match(await page.locator('#fp-position').innerText(), /0% down$/)
  const result = await contents('Download 4 PNGs (.zip)')
  const files = unzipSync(result.bytes)
  assert.ok(files['Vertical 1152x2048.png'])
  assert.ok(files['Wide 1152x648.png'])
}
try {
  await verify('photo')
  await portrait()
  await verify('video')
  assert.deepEqual(errors, [])
  console.log(
    'PASS · Four exact PNG crops each from Photo and a later Video frame, alpha preserved, keyboard, touch, Back and unchanged originals.',
  )
} finally {
  await browser.close()
}
