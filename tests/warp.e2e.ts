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
        [315, 460],
        [860, 580],
        [900, 835],
        [780, 710],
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
try {
  await page.goto(url + '/?photo&new')
  await label('Project name').fill('Perspective study')
  await click('Create project')
  await page.locator('.s-stage').waitFor()
  await input.setInputFiles('public/art/afterglow.png')
  await page.locator('.s-layer').waitFor()
  await saved()
  const old = await pixels()
  await page.keyboard.press('w')
  await btn('Apply warp').waitFor()
  await page.waitForFunction(
    () => document.querySelector<HTMLCanvasElement>('.wr-work canvas')?.width === 930,
  )
  await fill('Corner X', '14')
  await fill('Corner Y', '18')
  await click('Top right')
  await fill('Corner Y', '5')
  await shot('warp-pin')
  await click('Straighten')
  await shot('warp-result')
  await click('Pin')
  await click('Lens')
  await fill('Distortion', '22')
  await fill('Zoom', '104')
  await click('Liquify')
  await click('Warp grid')
  const el = page.locator('.wr-work')
  const r = (await el.boundingBox())!
  await page.mouse.move(r.x + r.width * 0.39, r.y + r.height * 0.51)
  await page.mouse.down()
  await page.mouse.move(r.x + r.width * 0.45, r.y + r.height * 0.48, { steps: 6 })
  // Pausing longer than the keyboard coalescing window must not split a stroke.
  await page.waitForTimeout(750)
  await page.mouse.move(r.x + r.width * 0.54, r.y + r.height * 0.46, { steps: 9 })
  await page.mouse.up()
  await click('Undo warp edit')
  assert.ok(await btn('Reset brush strokes').isDisabled())
  await click('Redo warp edit')
  await shot('warp-brush')
  await click('Apply warp')
  await saved()
  const { doc, buffer } = await archive()
  const after = await pixels()
  assert.notDeepEqual(after, old)
  assert.ok(doc.items[0].warp?.field)
  assert.equal(doc.items[0].warp?.lens, 0.22)
  assert.deepEqual(doc.items[0].warp?.corners?.[0], [0.14, 0.18])
  assert.equal(doc.sources.length, 1)
  const src = doc.sources[0]
  assert.ok(
    Buffer.from(unzipSync(buffer)['media/' + src.id]).equals(await readFile('public/art/afterglow.png')),
  )
  await page.keyboard.press('Control+z')
  await saved()
  assert.deepEqual(await pixels(), old)
  await page.keyboard.press('Control+Shift+z')
  await saved()
  await page.reload()
  await page.locator('.s-stage').waitFor()
  await click('afterglow.png')
  assert.deepEqual(await pixels(), after)
  await click('Edit warp')
  await page.setViewportSize({ width: 360, height: 760 })
  await click('Straighten')
  assert.ok(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth === window.innerWidth &&
        document.querySelector('dialog')!.scrollWidth <= document.querySelector('dialog')!.clientWidth + 1,
    ),
  )
  await shot('warp-phone')
  await click('Cancel')
  await page.setViewportSize({ width: 1330, height: 828 })
  assert.deepEqual((await archive()).doc.items[0].warp, doc.items[0].warp)
  assert.deepEqual(errors, [])
  console.log(
    'PASS · Warp panel, local history, lens and mesh persistence, single global undo, reloaded PNG, intact original, phone.',
  )
} catch (e) {
  await page.screenshot({ path: process.env.TEST_SHOTS || '/tmp/warp-fail.png' })
  console.log((await page.locator('body').innerText()).slice(-540))
  throw e
} finally {
  await browser.close()
}
