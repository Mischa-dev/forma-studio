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
const label = (name: string) => page.getByLabel(name, { exact: true }).first()
const size = 400
try {
  await page.goto(url + '/?photo&new')
  await label('Project name').fill('Fluffy')
  for (const name of ['Width', 'Height']) {
    await label(name).fill(String(size))
    await label(name).press('Enter')
  }
  await btn('Create project').click()
  await page.locator('.s-stage').waitFor()
  // A dark, hairy creature in front of a pale wall.
  const png = await page.evaluate((size) => {
    const c = document.createElement('canvas')
    c.width = c.height = size
    const g = c.getContext('2d')!
    g.fillStyle = '#e8efe9'
    g.fillRect(0, 0, size, size)
    g.fillStyle = g.strokeStyle = '#3a2418'
    g.beginPath()
    g.ellipse(200, 230, 85, 105, 0, 0, Math.PI * 2)
    g.fill()
    g.lineWidth = 1.2
    for (let i = 0; i < 260; i++) {
      const a = (i / 260) * Math.PI * 2,
        r = 1.16 + 0.08 * Math.sin(i * 7)
      g.beginPath()
      g.moveTo(200 + 80 * Math.cos(a), 230 + 100 * Math.sin(a))
      g.lineTo(200 + 85 * r * Math.cos(a + 0.05), 230 + 105 * r * Math.sin(a + 0.05))
      g.stroke()
    }
    for (const x of [170, 230]) {
      g.fillStyle = '#fff'
      g.beginPath()
      g.arc(x, 195, 15, 0, Math.PI * 2)
      g.fill()
      g.fillStyle = '#111'
      g.beginPath()
      g.arc(x, 197, 7, 0, Math.PI * 2)
      g.fill()
    }
    return c.toDataURL().split(',')[1]
  }, size)
  await page
    .locator('.suite>input[type=file]')
    .setInputFiles({ name: 'Fluff.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
  await btn('Fluff.png').waitFor()
  await page.locator('.s-busy').waitFor({ state: 'detached' })
  await page.keyboard.press('Control+k')
  await page.keyboard.type('Remove background')
  await page.keyboard.press('Enter')
  await btn('Cutout').waitFor({ timeout: 180000 })
  await page.locator('.s-busy').waitFor({ state: 'detached' })
  await btn('Save or share').click()
  const [dl] = await Promise.all([page.waitForEvent('download'), btn('Export PNG').click()])
  const seen = await page.evaluate(
    async (src) => {
      const img = new Image()
      img.src = 'data:image/png;base64,' + src
      await img.decode()
      const c = document.createElement('canvas')
      c.width = img.width
      c.height = img.height
      const ctx = c.getContext('2d')!
      ctx.drawImage(img, 0, 0)
      const { data } = ctx.getImageData(0, 0, c.width, c.height)
      let soft = 0,
        pale = 0
      for (let i = 0; i < data.length; i += 4) {
        const a = data[i + 3]
        // Between a third and nine tenths there. Its eyes are solid, so they don't count.
        if (a < 85 || a > 230) continue
        soft++
        if (data[i] > 150) pale++
      }
      const [corner, beside, body] = [
        [10, 10],
        [30, 230],
        [200, 280],
      ].map(([x, y]) => data[(y * c.width + x) * 4 + 3])
      return { corner, beside, body, soft, pale }
    },
    (await readFile(await dl.path())).toString('base64'),
  )
  assert.equal(seen.corner, 0)
  assert.equal(seen.beside, 0)
  assert.equal(seen.body, 255)
  assert.ok(seen.soft > 300, 'the fur has soft edges: ' + seen.soft)
  assert.ok(
    seen.pale < seen.soft * 0.25,
    'the wall no longer shows in the fur: ' + seen.pale + ' of ' + seen.soft,
  )
  await page.keyboard.press('Control+z')
  assert.equal(await page.locator('.s-layer').count(), 1)
  assert.deepEqual(errors, [])
  console.log('PASS · One command cut out a hairy subject without a rim of the old background.')
} finally {
  await browser.close()
}
