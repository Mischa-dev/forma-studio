import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { chromium, type Page } from 'playwright-core'

// A tall clip from a phone: the movie takes its shape, a caption takes the typing, and Export leads with TikTok.
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const url = process.env.STUDIO_URL || 'http://127.0.0.1:3000'
const errors: string[] = []
const p = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
const shot = async (name: string) => {
  if (process.env.TEST_SHOTS) await p.screenshot({ path: '/tmp/phone-' + name + '.png' })
}
const btn = (name: string) => p.getByRole('button', { name, exact: true }).first()
/** Record a short clip of any shape in the browser itself. */
async function film(p: Page, width: number, height: number) {
  const data = await p.evaluate(
    async ([width, height]) => {
      const c = document.createElement('canvas')
      c.width = width
      c.height = height
      const ctx = c.getContext('2d')!
      const rec = new MediaRecorder(c.captureStream(30), { mimeType: 'video/webm;codecs=vp8' })
      const parts: Blob[] = []
      rec.ondataavailable = (e) => parts.push(e.data)
      const ended = new Promise((done) => (rec.onstop = done))
      rec.start()
      for (let k = 0; k < 30; k++) {
        ctx.fillStyle = `hsl(${k * 9} 60% 50%)`
        ctx.fillRect(0, 0, width, height)
        await new Promise((done) => setTimeout(done, 33))
      }
      rec.stop()
      await ended
      const bytes = new Uint8Array(await new Blob(parts).arrayBuffer())
      return btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(''))
    },
    [width, height],
  )
  return Buffer.from(data, 'base64')
}
try {
  p.setDefaultTimeout(15000)
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto(url + '/?video&new')
  await p.getByRole('checkbox', { name: /Show me around/ }).uncheck()
  const tall = process.env.TEST_CLIP
    ? { name: 'phone.mp4', mimeType: 'video/mp4', buffer: await readFile(process.env.TEST_CLIP) }
    : { name: 'phone.webm', mimeType: 'video/webm', buffer: await film(p, 360, 640) }
  const wide = { name: 'wide.webm', mimeType: 'video/webm', buffer: await film(p, 640, 360) }
  const canvas = () =>
    p.evaluate(() => {
      const c = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0]
      return c.width / c.height
    })
  const shape = async (ratio: number) => {
    for (let n = 0; n < 60 && Math.abs((await canvas()) - ratio) > 0.02; n++) await p.waitForTimeout(100)
    assert.ok(Math.abs((await canvas()) - ratio) < 0.02)
  }
  const [chooser] = await Promise.all([p.waitForEvent('filechooser'), btn('Open clips').click()])
  await chooser.setFiles(tall)
  await p.waitForURL(/\?video#video=/)
  await shape(9 / 16)
  console.log('PASS · A tall clip opens in a tall movie.')

  // Typing goes into the caption. Before, S split the clip and the space bar played it.
  await btn('Add caption').click()
  const field = p.getByLabel('Edit text')
  await p.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Edit text')
  await p.keyboard.type('so this just happened')
  assert.equal(await field.inputValue(), 'so this just happened')
  await shot('caption')
  await p.keyboard.press('Escape')
  console.log('PASS · A new caption is ready to type in.')

  await btn('Save or share').click()
  assert.equal(await p.getByRole('button', { name: 'TikTok', exact: true }).getAttribute('aria-pressed'), 'true')
  await p.getByText('1080 × 1920, 30 fps').waitFor()
  await shot('export')
  console.log('PASS · Export of a tall movie starts at TikTok.')

  // Bringing a tall clip into an untouched blank movie does the same, and says so.
  await p.goto(url + '/?video&new')
  await btn('Create project').click()
  await p.locator('.suite>input[type=file]').setInputFiles(tall)
  await p.getByText('The movie is now 1080 × 1920').waitFor()
  // The next clip doesn't change it again.
  await p.locator('.suite>input[type=file]').setInputFiles(wide)
  await p.getByText('wide.webm').first().waitFor()
  await shape(9 / 16)
  // A clip of the same shape as the movie leaves its size alone.
  await p.goto(url + '/?video&new')
  await btn('Create project').click()
  await p.locator('.suite>input[type=file]').setInputFiles(wide)
  await p.getByText('wide.webm').first().waitFor()
  await shape(16 / 9)
  await btn('Save or share').click()
  assert.equal(await p.getByRole('button', { name: 'Custom', exact: true }).getAttribute('aria-pressed'), 'true')
  console.log('PASS · The first clip shapes an untouched movie, and later ones don’t.')
  assert.deepEqual(errors, [])
} catch (e) {
  await shot('failed')
  throw e
} finally {
  await browser.close()
}
