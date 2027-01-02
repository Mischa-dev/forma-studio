import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'

const url = process.env.STUDIO_URL || 'http://127.0.0.1:34678'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const desktop = { width: 1360, height: 840 }
const page = await browser.newPage({ viewport: desktop, hasTouch: true })
page.setDefaultTimeout(15000)
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
const button = (name: string) => page.getByRole('button', { name, exact: true }).first()
const label = (name: string) => page.getByLabel(name, { exact: true }).first()
const bar = page.locator('.p-quick')
const bounds = (size: string) => bar.locator('span').filter({ hasText: size }).waitFor({ state: 'attached' })
const tree = '245 × 265',
  expanded = '255 × 270'

async function alpha() {
  await button('Save or share').click()
  const [file] = await Promise.all([page.waitForEvent('download'), button('Export PNG').click()])
  return page.evaluate(
    async (png) => {
      const img = new Image()
      img.src = 'data:image/png;base64,' + png
      await img.decode()
      const c = document.createElement('canvas')
      c.width = img.width
      c.height = img.height
      const ctx = c.getContext('2d')!
      ctx.drawImage(img, 0, 0)
      const data = ctx.getImageData(0, 0, c.width, c.height).data
      return [
        [20, 20],
        [160, 319],
        [100, 65],
        [100, 60],
        [100, 59],
      ].map(([x, y]) => data[(y * c.width + x) * 4 + 3])
    },
    (await readFile(await file.path())).toString('base64'),
  )
}

try {
  await page.goto(url + '/?photo&new')
  await label('Project name').fill('Paper tree')
  for (const name of ['Width', 'Height']) {
    await label(name).fill('320')
    await label(name).press('Enter')
  }
  // The tree needs a clear page. A blank picture is white.
  await button('Transparent').click()
  await button('Create project').click()
  await page.locator('.s-stage').waitFor()
  // Only the trunk touches the frame. The thinnest branches are two pixels wide.
  const png = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = c.height = 320
    const ctx = c.getContext('2d')!
    ctx.fillStyle = '#244831'
    ctx.fillRect(150, 55, 20, 265)
    ctx.fillRect(60, 100, 200, 4)
    ctx.fillRect(90, 65, 140, 2)
    ctx.fillRect(37, 190, 245, 12)
    ctx.fillRect(40, 135, 2, 60)
    ctx.fillRect(253, 127, 2, 70)
    return c.toDataURL().split(',')[1]
  })
  await page.locator('.suite>input[type=file]').setInputFiles({
    name: 'Tree.png',
    mimeType: 'image/png',
    buffer: Buffer.from(png, 'base64'),
  })
  await button('Tree.png').waitFor()
  await page.locator('.s-busy').waitFor({ state: 'detached' })
  await page.keyboard.press('l')
  await button('Refine selection').click()
  await button('Select plain backdrop subject').click()
  await bounds(tree)
  assert.equal(await label('Selection bounds').textContent(), tree + ' px')
  await button('Hair brush').click()
  const diameter = label('Diameter slider')
  const original = Number(await diameter.inputValue())
  await page.keyboard.press(']')
  assert.ok(Number(await diameter.inputValue()) > original)
  await button('Wand selection').click()
  await button('Expand').click()
  await bounds(expanded)
  await page.keyboard.press('Control+z')
  await bounds(tree)
  await page.keyboard.press('Control+Shift+z')
  await bounds(expanded)
  await page.keyboard.press('Escape')
  await bar.waitFor({ state: 'detached' })
  await page.keyboard.press('Control+z')
  await bounds(expanded)
  await button('Tree.png').waitFor()

  await page.setViewportSize({ width: 320, height: 700 })
  await bar.waitFor()
  const fits = await bar.evaluate((el) => {
    const rect = el.getBoundingClientRect()
    return Array.from(el.querySelectorAll('button')).every((button) => {
      const r = button.getBoundingClientRect()
      return !r.width || (r.left >= rect.left && r.right <= rect.right && r.width >= 36 && r.height >= 36)
    })
  })
  assert.ok(fits, 'the quick actions fit on a phone with full-size touch targets')
  await button('Clear pixel selection').tap()
  await bar.waitFor({ state: 'detached' })
  await button('Undo selection step').tap()
  await bounds(expanded)
  await button('Redo selection step').tap()
  await bar.waitFor({ state: 'detached' })
  const cdp = await page.context().newCDPSession(page)
  const stage = (await page.locator('.s-stage').boundingBox())!
  async function tap(n: number) {
    const touchPoints = Array.from({ length: n }, (_, id) => ({
      x: stage.x + 60 + 50 * id,
      y: stage.y + stage.height / 2,
      id,
    }))
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  }
  // In Wand mode, the first finger of a gesture must not sample a color.
  await tap(2)
  await bounds(expanded)
  await tap(3)
  await bar.waitFor({ state: 'detached' })
  await tap(2)
  await bounds(expanded)

  await page.setViewportSize(desktop)
  // A document change has priority, but the selected area remains available.
  await label('Opacity').fill('80')
  await label('Opacity').press('Enter')
  await button('Undo Opacity').click()
  await bounds(expanded)
  await button('Use selection').click()
  await button('Fill on new layer').click()
  await button('Color fill').waitFor()
  const grown = [0, 255, 255, 255, 0]
  assert.deepEqual(await alpha(), grown)
  // Applying a selection hands history back to the document.
  await page.keyboard.press('Control+z')
  assert.deepEqual(await alpha(), [0, 255, 255, 0, 0])
  await page.keyboard.press('Control+y')
  assert.deepEqual(await alpha(), grown)
  assert.deepEqual(errors, [])
  console.log(
    'PASS · Edge-touching transparency, hair diameter, keyboard, toolbar and touch selection history, PNG alpha and document undo.',
  )
} finally {
  await browser.close()
}
