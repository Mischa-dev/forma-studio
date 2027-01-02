import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
const url = process.env.STUDIO_URL || 'http://127.0.0.1:34678'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const page = await browser.newPage({ viewport: { width: 1330, height: 828 } })
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(15000)
const btn = (name: string) => page.getByRole('button', { name, exact: true }).first()
const click = (name: string) => btn(name).click()
const label = (name: string) => page.getByLabel(name, { exact: true }).first()
const shot = async (name: string) => {
  if (process.env.TEST_SHOTS) await page.screenshot({ path: '/tmp/' + name + '.png' })
}
async function idle() {
  await page.waitForTimeout(100)
  await page.locator('.s-busy').waitFor({ state: 'detached', timeout: 180000 })
}
const size = 480
/** Read pixels of the exported picture. */
async function exported(points: number[][]) {
  await click('Save or share')
  const [dl] = await Promise.all([page.waitForEvent('download'), click('Export PNG')])
  return page.evaluate(
    async ({ src, points }) => {
      const img = new Image()
      img.src = 'data:image/png;base64,' + src
      await img.decode()
      const c = document.createElement('canvas')
      c.width = img.width
      c.height = img.height
      const ctx = c.getContext('2d')!
      ctx.drawImage(img, 0, 0)
      return {
        width: c.width,
        height: c.height,
        at: points.map(([x, y]) => Array.from(ctx.getImageData(x, y, 1, 1).data)),
      }
    },
    { src: (await readFile(await dl.path())).toString('base64'), points },
  )
}
const near = (a: number[], b: number[], by: number) => b.every((v, i) => Math.abs(v - a[i]) <= by)
try {
  await page.goto(url + '/?photo&new')
  await label('Project name').fill('Tidy beach')
  for (const name of ['Width', 'Height']) {
    await label(name).fill(String(size))
    await label(name).press('Enter')
  }
  await click('Create project')
  await page.locator('.s-stage').waitFor()
  // Sky over sand, with a red ball in the middle.
  const png = await page.evaluate((size) => {
    const c = document.createElement('canvas')
    c.width = c.height = size
    const g = c.getContext('2d')!
    const sky = g.createLinearGradient(0, 0, 0, size)
    sky.addColorStop(0, '#5f9fd8')
    sky.addColorStop(0.55, '#cfe4f2')
    sky.addColorStop(0.56, '#d9c08c')
    sky.addColorStop(1, '#b8955c')
    g.fillStyle = sky
    g.fillRect(0, 0, size, size)
    const ball = g.createRadialGradient(225, 225, 8, 240, 240, 60)
    ball.addColorStop(0, '#ff9a80')
    ball.addColorStop(1, '#a81410')
    g.fillStyle = ball
    g.beginPath()
    g.arc(240, 240, 60, 0, Math.PI * 2)
    g.fill()
    return c.toDataURL().split(',')[1]
  }, size)
  await page
    .locator('.suite>input[type=file]')
    .setInputFiles({ name: 'Beach.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
  await btn('Beach.png').waitFor()
  await idle()
  const spots = [
    [240, 200],
    [240, 285],
    [20, 20],
  ]
  const before = await exported(spots)
  assert.ok(before.at[0][0] > before.at[0][2] + 60, 'the ball is red')

  await page.keyboard.press('l')
  await click('Object selection')
  const stage = (await page.locator('.s-stage').boundingBox())!
  const middle = { x: stage.x + stage.width / 2, y: stage.y + stage.height / 2 }
  await page.mouse.click(middle.x, middle.y)
  await idle()
  const box = (await page.locator('.p-quick > span').first().textContent())!.split('×').map(Number)
  assert.ok(
    box.every((n) => n > 105 && n < 140),
    'the whole ball is selected: ' + box,
  )
  await shot('object-selected')

  // A part that can't be loaded is reported, and works again on the next try.
  assert.deepEqual(errors, [])
  await page.route('**/picture.worker*', (route) => route.abort())
  await click('Remove and fill')
  await page.getByText('That stopped unexpectedly.').first().waitFor()
  await idle()
  await page.unroute('**/picture.worker*')
  errors.length = 0

  // Stopping leaves everything as it was, even when the shortcut was pressed twice.
  await page.keyboard.press('Shift+Delete')
  await page.keyboard.press('Shift+Delete')
  await click('Cancel')
  await idle()
  await page.locator('.p-quick').waitFor()
  assert.equal(await page.locator('.s-layer').count(), 1)

  // Stopping while the finished fill is being stored also leaves the picture alone.
  await page.evaluate(() => {
    const store = HTMLCanvasElement.prototype.toBlob
    HTMLCanvasElement.prototype.toBlob = function (done, ...rest) {
      HTMLCanvasElement.prototype.toBlob = store
      document.body.dataset.storing = 'yes'
      store.call(this, (blob) => setTimeout(() => done(blob), 1500), ...rest)
    }
  })
  await click('Remove and fill')
  await page.locator('body[data-storing]').waitFor({ timeout: 90000 })
  await click('Cancel')
  await idle()
  assert.equal(await page.locator('.s-layer').count(), 1)

  await click('Remove and fill')
  await idle()
  await btn('Filled gap').waitFor()
  await shot('object-removed')
  const after = await exported(spots)
  assert.ok(near(after.at[0], [178, 209, 233], 32), 'sky where the ball was: ' + after.at[0])
  assert.ok(near(after.at[1], [215, 189, 138], 32), 'sand where the ball was: ' + after.at[1])
  assert.deepEqual(after.at[2], before.at[2])

  await page.keyboard.press('Escape')
  await page.keyboard.press('c')
  await click('Extend picture')
  const zoom = Math.min(stage.width / size, stage.height / size) * 0.6
  await page.mouse.move(middle.x + (size / 2) * zoom, middle.y)
  await page.mouse.down()
  await page.mouse.move(middle.x + (size / 2 + 120) * zoom, middle.y, { steps: 5 })
  await page.mouse.up()
  await shot('extending')
  await page.locator('.s-action').filter({ hasText: 'Extend' }).click()
  await idle()
  await btn('Extended edges').waitFor()
  await shot('extended')
  const wide = await exported([
    [560, 60],
    [560, 420],
    [20, 20],
  ])
  assert.ok(Math.abs(wide.width - 600) <= 4 && wide.height === size, wide.width + ' × ' + wide.height)
  assert.ok(near(wide.at[0], [111, 169, 219], 32), 'sky in the new space: ' + wide.at[0])
  assert.ok(near(wide.at[1], [189, 156, 100], 36), 'sand in the new space: ' + wide.at[1])
  assert.deepEqual(wide.at[2], before.at[2])
  await page.keyboard.press('Control+z')
  assert.equal((await exported([[20, 20]])).width, size)
  assert.deepEqual(errors, [])
  console.log(
    'PASS · An object was clicked, removed and filled in, and the picture extended, in exported pixels.',
  )
} finally {
  await browser.close()
}
