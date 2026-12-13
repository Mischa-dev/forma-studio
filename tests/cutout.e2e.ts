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
async function archive() {
  await click('File menu')
  const [dl] = await Promise.all([page.waitForEvent('download'), click('Download project')])
  const buffer = await readFile(await dl.path())
  const doc = JSON.parse(strFromU8(unzipSync(buffer)['project.json'])) as Doc
  return { buffer, doc }
}
const brush = page.locator('.ct-image')
async function mark(u: number, v: number, x = u, y = v) {
  const r = (await brush.boundingBox())!
  await page.mouse.move(r.x + u * r.width, r.y + v * r.height)
  await page.mouse.down()
  await page.mouse.move(r.x + x * r.width, r.y + y * r.height, { steps: 10 })
  await page.mouse.up()
  await ready()
}
async function ready() {
  await page.getByText('Tracing edges…').waitFor({ state: 'detached' })
  await page.waitForFunction(
    () => !!document.querySelector<HTMLDialogElement>('dialog .ct-hud small')?.textContent,
  )
}
try {
  await page.goto(url + '/?photo&new')
  await label('Project name').fill('Stencil')
  await click('Create project')
  await page.locator('.s-stage').waitFor()
  await input.setInputFiles('public/art/afterglow.png')
  await page.locator('.s-layer').waitFor()
  await saved()
  await click('Cut out subject')
  await ready()
  await shot('ct-before')
  await click('Remove')
  await mark(0.495, 0.444, 0.52, 0.574)
  await shot('ct-after')
  await click('Undo mark')
  await ready()
  await click('Redo mark')
  await ready()
  await label('Retain subjects').selectOption('largest')
  await ready()
  await click('Cutout')
  await ready()
  await fill('Feather', '1.4')
  await shot('ct-check')
  await click('Mask')
  await page.setViewportSize({ width: 360, height: 770 })
  await page.waitForFunction(() => document.querySelector('.wr-stage')!.clientWidth < 360)
  await shot('ct-phone')
  assert.ok(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth === window.innerWidth &&
        document.querySelector('dialog')!.scrollWidth <= document.querySelector('dialog')!.clientWidth + 1,
    ),
  )
  await click('Apply mask')
  await page.locator('dialog').waitFor({ state: 'detached' })
  await saved()
  await page.setViewportSize({ width: 1330, height: 828 })
  const { doc, buffer } = await archive()
  assert.equal(doc.items[0].cutout?.subjects, 'largest')
  assert.equal(doc.items[0].maskFeather, 1.4)
  assert.equal(doc.sources.length, 2)
  const bytes = unzipSync(buffer)['media/' + doc.items[0].maskSource]
  const values = await page.evaluate(async (s) => {
    const img = new Image()
    img.src = 'data:image/png;base64,' + s
    await img.decode()
    const c = document.createElement('canvas')
    c.width = img.width
    c.height = img.height
    const g = c.getContext('2d')!
    g.drawImage(img, 0, 0)
    return [
      c.width,
      c.height,
      ...[
        [0.314, 0.41],
        [0.54, 0.49],
        [0.04, 0.13],
        [0.452, 0.38],
        [0.495, 0.2],
      ].map(([u, v]) => g.getImageData(u * c.width, v * c.height, 1, 1).data[3]),
    ]
  }, Buffer.from(bytes).toString('base64'))
  assert.ok(values[0] >= 1536 && values[1] >= 1024)
  assert.deepEqual(values.slice(2), [255, 0, 0, 255, 0])
  await page.keyboard.press('Control+z')
  await saved()
  assert.equal((await archive()).doc.items[0].maskSource, undefined)
  await page.keyboard.press('Control+Shift+z')
  await saved()
  await page.reload()
  await click('afterglow.png')
  await page.keyboard.press('Shift+m')
  await ready()
  await btn('Replace mask').waitFor()
  assert.ok(await btn('Undo mark').isEnabled())
  assert.equal(await label('Feather').inputValue(), '1.4')
  assert.equal(await label('Retain subjects').inputValue(), 'largest')
  await click('Cancel')
  await click('Toggle mask')
  await saved()
  assert.equal((await archive()).doc.items[0].maskDisabled, true)
  assert.deepEqual(errors, [])
  console.log(
    'PASS · editable guided mask, photo worker, visible alpha in high-resolution project, undo, phone and reload.',
  )
} catch (e) {
  await page.screenshot({ path: process.env.TEST_SHOTS || '/tmp/cutout-fail.png' })
  console.log((await page.locator('body').innerText()).slice(-480))
  throw e
} finally {
  await browser.close()
}
