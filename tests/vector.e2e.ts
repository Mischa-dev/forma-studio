import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { unzipSync, strFromU8 } from 'fflate'
import { docSchema } from '../src/suite/model'
const url = process.env.STUDIO_URL || 'http://127.0.0.1:34678'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const page = await browser.newPage({ viewport: { width: 1390, height: 880 } })
const errors: string[] = []
page.on('pageerror', (e) => {
  errors.push(e.message)
  console.log(e.message)
})
page.on('console', (msg) => {
  if (msg.type() === 'error') console.log(msg.text().slice(0, 200))
})
page.setDefaultTimeout(8500)
const btn = (name: string) => page.getByRole('button', { name, exact: true }).first()
const label = (name: string) => page.getByLabel(name, { exact: true }).first()
const click = (name: string) => btn(name).click()
const keys = (s: string) => page.keyboard.press(s)
const shot = async (name: string) => {
  if (process.env.TEST_SHOTS) await page.screenshot({ path: '/tmp/vector-' + name + '.png' })
}
const stage = page.locator('.s-stage').first()
async function fill(name: string, value: number | string) {
  const target = label(name)
  await target.fill(String(value))
  await target.press('Enter')
}
async function archive() {
  await click('File menu')
  const [dl] = await Promise.all([page.waitForEvent('download'), click('Download project')])
  const bytes = await readFile(await dl.path())
  return docSchema.parse(JSON.parse(strFromU8(unzipSync(bytes)['project.json'])))
}
async function create() {
  await page.goto(url + '/?photo&new')
  await label('Project name').fill('Orbit · Mark')
  await click('Create project')
  await stage.waitFor()
  await page.waitForFunction(() => document.querySelector<HTMLCanvasElement>('.s-surface')!.width > 350)
}
async function picture(format: string, editable = false) {
  await click('Save or share')
  await click(format)
  if (editable) await label('Convert text to paths').uncheck()
  const [file] = await Promise.all([page.waitForEvent('download'), click('Export ' + format)])
  return readFile(await file.path())
}
async function readSvg(buffer: Buffer) {
  await create()
  await page
    .locator('.suite>input[type=file]')
    .setInputFiles({ name: 'Art.svg', mimeType: 'image/svg+xml', buffer })
  await page.locator('.s-layer').first().waitFor()
  await page.locator('.s-title small', { hasText: 'Saved' }).waitFor({ state: 'attached' })
  return archive()
}
async function difference(a: Buffer, b: Buffer, mime = 'image/png') {
  return page.evaluate(
    async (images) => {
      const pixels = await Promise.all(
        images.map(async (src) => {
          const img = new Image()
          img.src = src
          await img.decode()
          const c = document.createElement('canvas')
          c.width = 800
          c.height = 800
          const g = c.getContext('2d')!
          g.fillStyle = '#141414'
          g.fillRect(0, 0, c.width, c.height)
          g.drawImage(img, 0, 0, 800, 800)
          return g.getImageData(0, 0, 800, 800).data
        }),
      )
      let sum = 0
      for (let k = 0; k < pixels[0].length; k++) sum += Math.abs(pixels[0][k] - pixels[1][k])
      return sum / (800 * 800 * 3)
    },
    ['data:image/png;base64,' + a.toString('base64'), 'data:' + mime + ';base64,' + b.toString('base64')],
  )
}
async function svg() {
  const png = await picture('PNG')
  const svg = await picture('SVG')
  const live = await picture('SVG', true)
  assert.ok(svg.toString().includes('linearGradient'))
  assert.doesNotMatch(svg.toString(), /image\/png|<text\b/)
  assert.match(live.toString(), /<textPath/)
  const exported = await difference(png, svg, 'image/svg+xml')
  const outlined = await readSvg(svg)
  assert.equal(outlined.items.length, 2)
  assert.ok(outlined.items[0].ink)
  assert.ok(outlined.items[1].contours!.length > 18)
  const paths = await difference(png, await picture('PNG'))
  const editable = await readSvg(live)
  assert.equal(editable.items[1].lettering?.offset, 0.2)
  assert.equal(editable.items[1].font, 'Space Grotesk Variable')
  const kept = await difference(png, await picture('PNG'))
  console.log('Mean channel error, out of 255', { exported, paths, kept })
  assert.ok(exported < 2 && paths < 2 && kept < 0.4)
  const external: string[] = []
  page.on('request', (r) => {
    if (r.url().includes('remote.invalid')) external.push(r.url())
  })
  const other = await readSvg(
    Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="960" height="620" viewBox="0 0 480 310"><style>.plate {fill:#201e39} .line { stroke-width:5; stroke:#ff9055; fill:none }</style><defs><linearGradient id="g"><stop offset="0%" stop-color="#eeeefa"/><stop offset="100%" stop-color="#b3acfa"/></linearGradient><path id="p" d="M0 0q20 -40 80 0t80 0" /></defs><rect width="480" height="310" class="plate"/><g transform="translate(80,30)"><circle cx="144" cy="112" r="76" fill="url(#g)"/><use href="#p" x="62" y="130" class="line"/><path class="line" d="M17 130a86 86 0 1 1 255 0"/></g><text font-size="27" font-weight="620" fill="#eeeeee" font-family="Inter" text-anchor="middle" x="240" y="279">AFTER DARK</text><image href="https://remote.invalid/picture.png"/></svg>',
    ),
  )
  assert.equal(other.width, 960)
  assert.equal(other.items.length, 5)
  assert.equal(other.items[2].outline, 10)
  assert.ok(other.items[2].contours![0].nodes[1].in)
  assert.ok(other.items[3].contours![0].nodes[0].out)
  assert.equal(other.items[4].text, 'AFTER DARK')
  assert.deepEqual(external, [])
  await shot('imported')
  console.log('SVG import and export passed.')
}
async function draw() {
  await create()
  const b = (await stage.boundingBox())!
  const x = b.x + b.width / 2,
    y = b.y + b.height / 2
  const point = (a: number, b: number) => page.mouse.click(x + a, y + b)
  async function drag(a: number, b: number, c: number, d: number) {
    await page.mouse.move(x + a, y + b)
    await page.mouse.down()
    await page.mouse.move(x + c, y + d, { steps: 12 })
    await page.mouse.up()
  }
  await keys('p')
  await drag(-215, 0, -192, -144)
  await drag(0, -162, 123, -164)
  await drag(215, 0, 210, 117)
  await point(0, 166)
  await keys('Control+z')
  await keys('Control+Shift+z')
  await click('Close path')
  await click('Edit points')
  await point(215, 0)
  await label('Anchor X').waitFor()
  await click('Midpoint')
  const n = +(await label('Anchor Y').inputValue())
  await keys('Shift+ArrowDown')
  assert.ok(Math.abs(+(await label('Anchor Y').inputValue()) - n - 10) < 0.01)
  await click('Smooth')
  await shot('pen')
  await click('Done')
  await click('Linear')
  await click('Electric gradient')
  await click('Add gradient stop')
  await fill('Stop opacity', 72)
  await click('Draw gradient')
  await drag(-102, 100, 65, -120)
  await click('Finish gradient')
  await fill('Line width', 12)
  await click('Stroke options')
  await fill('Dash', 28)
  await fill('Gap', 17)
  await shot('gradient')
  const first = (await archive()).items[0]
  assert.equal(first.ink?.stops.length, 4)
  assert.ok(first.ink?.stops.some((s) => s.alpha === 0.72))
  assert.ok(first.contours?.[0].closed)
  assert.equal(first.contours?.[0].nodes.length, 5)
  assert.equal(first.contours?.[0].nodes[1].smooth, true)
  assert.deepEqual(first.dash, [28, 17])
  await keys('u')
  await label('Shape').selectOption('ellipse')
  await drag(-90, -99, 90, 81)
  await keys('Control+a')
  await shot('combine')
  await click('Subtract paths')
  await page.waitForTimeout(650)
  console.log(await page.locator('.s-toast').allTextContents())
  await page.locator('.s-layer', { hasText: 'Subtract' }).first().waitFor()
  const cut = (await archive()).items
  assert.equal(cut.length, 1)
  assert.equal(cut[0].contours!.length, 2)
  // Going straight to another field must not send its keys to the new text.
  const kept = await btn('Type on path').evaluate(async (add: HTMLElement) => {
    add.click()
    await new Promise((done) => setTimeout(done))
    const size = document.querySelector<HTMLElement>('[aria-label="Font size"]')!
    size.focus()
    await new Promise((done) => setTimeout(done, 150))
    return document.activeElement === size
  })
  assert.ok(kept, 'New text must not take focus from the field in use')
  await label('Edit text').fill('ORBIT   ·   FORMA   ·   ORBIT   ·   FORMA   ·   ')
  await fill('Font size', 62)
  await click('Fit to path')
  await fill('Path offset', 20)
  await fill('Baseline', 25)
  await click('Edit baseline')
  await page.waitForTimeout(240)
  await shot('curved')
  await click('Done')
  const final = await archive()
  assert.ok(final.items.at(-1)?.lettering?.fit)
  assert.equal(final.items.at(-1)?.lettering?.offset, 0.2)
  await click('Convert type to outlines')
  await page.locator('textarea[aria-label="Edit text"]').waitFor({ state: 'detached' })
  const outlined = (await archive()).items.at(-1)!
  assert.ok(outlined.type === 'path' && outlined.contours!.length > 18)
  await shot('outlined')
  await keys('Control+z')
  await page.locator('textarea[aria-label="Edit text"]').waitFor()
  await page.locator('.s-title small', { hasText: 'Saved' }).waitFor({ state: 'attached' })
  await page.reload()
  await page.locator('.s-layer', { hasText: 'ORBIT' }).first().waitFor()
  await page.setViewportSize({ width: 375, height: 780 })
  await page.locator('.s-stage').first().click()
  await shot('phone')
  await page.setViewportSize({ width: 1390, height: 880 })
  console.log('Bézier pen, anchor editing, gradients, Skia subtraction and live type passed.')
}
try {
  await draw()
  await svg()
  assert.deepEqual(errors, [])
} catch (e) {
  await page.screenshot({ path: process.env.TEST_SHOTS || '/tmp/vector-fail.png' })
  console.log((await page.locator('body').innerText()).slice(-850))
  throw e
} finally {
  await browser.close()
}
