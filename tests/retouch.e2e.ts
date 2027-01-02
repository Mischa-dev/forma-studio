import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { unzipSync, strFromU8 } from 'fflate'
import type { Doc } from '../src/suite/model'
const url = process.env.STUDIO_URL || 'http://127.0.0.1:34678'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const page = await browser.newPage({ viewport: { width: 1330, height: 828 } })
const errors: string[] = []
page.on('pageerror', (e) => {
  errors.push(e.message)
  console.log(e.message)
})
page.setDefaultTimeout(12000)
const btn = (name: string) => page.getByRole('button', { name, exact: true }).first()
const click = (name: string) => btn(name).click()
const shot = async (name: string) => {
  if (process.env.TEST_SHOTS) await page.screenshot({ path: '/tmp/' + name + '.png' })
}
const label = (name: string) => page.getByLabel(name, { exact: true }).first()
const saved = async () => {
  await page.locator('.s-busy').waitFor({ state: 'detached' })
  await page.locator('.s-title small').filter({ hasText: 'Saved' }).waitFor({ state: 'attached' })
}
const input = page.locator('.suite>input[type=file]')
async function fill(name: string, value: string) {
  const el = label(name)
  await el.fill(value)
  await el.press('Enter')
}
async function pixels() {
  await click('Save or share')
  const [dl] = await Promise.all([page.waitForEvent('download'), click('Export PNG')])
  return await page.evaluate(
    async (src) => {
      const img = new Image()
      img.src = 'data:image/png;base64,' + src
      await img.decode()
      const c = document.createElement('canvas')
      c.width = img.width
      c.height = img.height
      const ctx = c.getContext('2d')!
      ctx.drawImage(img, 0, 0)
      return [
        [15, 15],
        [160, 160],
        [120, 135],
        [40, 160],
      ].map(([x, y]) => Array.from(ctx.getImageData(x, y, 1, 1).data))
    },
    (await readFile(await dl.path())).toString('base64'),
  )
}
async function archive() {
  await click('File menu')
  const [dl] = await Promise.all([page.waitForEvent('download'), click('Download project')])
  const buffer = await readFile(await dl.path())
  const doc = JSON.parse(strFromU8(unzipSync(buffer)['project.json'])) as Doc
  return { buffer, doc }
}
async function center() {
  const r = (await page.locator('.s-stage').boundingBox())!
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
}
async function drag(points: number[][]) {
  await page.mouse.move(points[0][0], points[0][1])
  await page.mouse.down()
  for (const [x, y] of points.slice(1)) await page.mouse.move(x, y, { steps: 8 })
  await page.mouse.up()
}
try {
  await page.goto(url + '/?photo&new')
  await label('Project name').fill('Photo test')
  await fill('Width', '320')
  await fill('Height', '320')
  await click('Create project')
  await page.locator('.s-stage').waitFor()
  await saved()
  const png = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 320
    c.height = 320
    const ctx = c.getContext('2d')!
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, 320, 320)
    ctx.fillStyle = '#145b96'
    ctx.fillRect(80, 80, 160, 160)
    ctx.fillStyle = '#ff0000'
    ctx.fillRect(154, 154, 12, 12)
    return c.toDataURL().split(',')[1]
  })
  await input.setInputFiles({
    name: 'Postcard.png',
    mimeType: 'image/png',
    buffer: Buffer.from(png, 'base64'),
  })
  await btn('Postcard.png').waitFor()
  await saved()
  const before = await pixels()
  assert.deepEqual(before[0], [255, 255, 255, 255])
  assert.deepEqual(before[1], [255, 0, 0, 255])
  await page.keyboard.press('l')
  await click('Refine selection')
  await page.locator('.s-popup, .s-menu').getByText('Select plain backdrop subject').click()
  await page.locator('.p-quick').waitFor()
  await shot('select-subject')
  await click('Apply layer mask')
  await saved()
  const after = await pixels()
  assert.deepEqual(after[0], [0, 0, 0, 0])
  assert.deepEqual(after[1], before[1])
  assert.deepEqual(after[2], before[2])
  await fill('Mask density', '50')
  await saved()
  const faded = await pixels()
  assert.ok(Math.abs(faded[0][3] - 127) <= 2)
  await fill('Mask density', '100')
  await fill('Feather', '2')
  await saved()
  const savedFile = await archive()
  assert.ok(savedFile.doc.items[0].maskSource)
  assert.equal(savedFile.doc.items[0].maskFeather, 2)
  const old = page.url()
  await input.setInputFiles({
    name: 'restore.forma.zip',
    mimeType: 'application/zip',
    buffer: savedFile.buffer,
  })
  await page.waitForURL((u) => u.href !== old)
  await btn('Postcard.png').waitFor()
  await saved()
  const recovered = await pixels()
  assert.deepEqual(recovered, after)
  await page.keyboard.press('r')
  const { x, y } = await center()
  await label('Repair method').selectOption('Quick blend')
  await page.mouse.click(x, y)
  await btn('Spot repair').waitFor()
  await saved()
  const repaired = await pixels()
  assert.deepEqual(repaired[0], after[0])
  assert.ok(
    repaired[1].every((v, k) => Math.abs(v - after[2][k]) < 3),
    JSON.stringify(repaired),
  )
  await page.keyboard.press('Control+z')
  await saved()
  assert.deepEqual((await pixels())[1], before[1])
  console.log(
    'PASS · Background extraction, mask density, feather, archive relink and spot repair verified in exported PNG pixels.',
  )
  await page.keyboard.press('l')
  await click('Ellipse selection')
  await drag([
    [x - 149, y - 126],
    [x + 137, y + 122],
  ])
  await click('Lasso selection')
  await label('Selection mode').selectOption('Subtract')
  await drag([
    [x - 80, y - 35],
    [x + 85, y - 21],
    [x + 26, y + 49],
    [x - 80, y - 35],
  ])
  await click('Expand')
  await click('Feather')
  await shot('lasso-edit')
  await click('Add masked adjustment')
  await saved()
  const adjusted = await archive()
  assert.equal(adjusted.doc.items.at(-1)?.type, 'adjust')
  assert.ok(adjusted.doc.items.at(-1)?.maskSource)
  await page.setViewportSize({ width: 375, height: 720 })
  await page.keyboard.press('l')
  await click('Wand selection')
  const mobile = await center()
  await page.mouse.click(mobile.x, mobile.y)
  await page.locator('.p-quick').waitFor()
  await shot('wand-mobile')
  await click('Lift visible pixels')
  await saved()
  assert.equal((await archive()).doc.items.at(-1)?.name, 'Composite selection')
  assert.deepEqual(errors, [])
  console.log('PASS · Ellipse, lasso subtraction, expansion, feathering, masked adjustments and phone wand.')
} catch (e) {
  await page.screenshot({ path: '/tmp/retouch-fail.png' })
  console.log((await page.locator('body').innerText()).slice(-420))
  throw e
} finally {
  await browser.close()
}
