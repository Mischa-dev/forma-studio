import { chromium, type Page } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { readProject } from '../src/media'
const env = process.env
const browser = await chromium.launch({ executablePath: env.CHROMIUM_PATH || '/usr/bin/chromium' })
let page: Page
const url = env.STUDIO_URL || 'http://127.0.0.1:3000'
const errors: string[] = []
async function fresh() {
  if (page) await page.close()
  page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.on('pageerror', (e) => {
    console.log(e)
    errors.push(e.message)
  })
  page.setDefaultTimeout(15000)
}
const btn = (name: string) => page.getByRole('button', { name, exact: true }).first()
const click = (name: string) => btn(name).click()
const text = (t: string) => page.getByText(t, { exact: true }).first()
const label = (t: string) => page.getByLabel(t, { exact: true }).first()
const region = (name: string) => page.locator('.region').filter({ hasText: name }).first()
const selected = () => page.locator('.region.chosen')
async function song() {
  const [dl] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Control+Shift+s')])
  return readProject(await readFile(await dl.path(), 'utf8'))
}
async function drag(x: number, y: number, dx: number, dy: number) {
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx, y + dy, { steps: 10 })
  await page.mouse.up()
}
const shot = async (name: string) => {
  if (env.TEST_SHOTS) await page.screenshot({ path: '/tmp/' + name + '.png' })
}
async function fill(name: string, value: string) {
  const el = label(name)
  await el.fill(value)
  await el.press('Enter')
}
try {
  await fresh()
  await page.goto(url + '/?studio')
  await region('Glass Hook').waitFor()
  await page.locator('button[title="Tempo"]').click()
  await btn('Edit tempo map').waitFor()
  await shot('tempo-open')
  await click('Edit tempo map')
  await click('Add tempo')
  await fill('At bar', '5')
  await fill('Tempo BPM', '180')
  await click('Ramp')
  await click('Add tempo')
  await fill('Tempo BPM', '96')
  await click('Meter')
  await click('Add meter')
  await fill('At bar', '5')
  await fill('Beats in bar', '6')
  await label('Beat unit').selectOption('8')
  await shot('tempo-meter')
  await click('Tempo')
  await click('Next point')
  await shot('tempo-draw')
  await click('Apply map')
  await page.locator('.map-summary').waitFor()
  await shot('tempo-song')
  const p = await song()
  assert.equal(p.tempos?.[0].beat, 16)
  assert.equal(p.tempos?.[0].bpm, 180)
  assert.equal(p.tempos?.[0].ramp, true)
  assert.equal(p.tempos?.[1].beat, 20)
  assert.equal(p.tempos?.[1].bpm, 96)
  assert.equal(p.meters?.[0].beat, 16)
  assert.equal(p.meters?.[0].beats, 6)
  assert.equal(p.meters?.[0].unit, 8)
  const last = page.locator('.ruler>div')
  const value = (k: number) =>
    last
      .nth(k)
      .boundingBox()
      .then((r) => r!.width)
  const before = await value(3)
  assert.ok(Math.abs((await value(4)) / before - 0.75) < 0.01)
  await page.keyboard.press('Control+z')
  await page.locator('.map-summary').waitFor({ state: 'detached' })
  await page.keyboard.press('Control+Shift+z')
  await page.locator('.map-summary').waitFor()
  // Start reloading immediately. Chromium may have committed the edit, or
  // ask us to stay. Playwright would otherwise silently choose “Leave”.
  let stayed = false
  page.once('dialog', async (d) => {
    stayed = d.type() === 'beforeunload'
    await d.dismiss()
  })
  try {
    await page.reload()
  } catch (e) {
    if (!stayed) throw e
  }
  if (stayed) {
    await page.locator('.saved[title^="Autosaved"]').waitFor()
    await page.reload()
  }
  await page.locator('.map-summary').waitFor()
  const reopened = await song()
  assert.deepEqual(reopened.tempos, p.tempos)
  assert.deepEqual(reopened.meters, p.meters)
  await page.setViewportSize({ width: 360, height: 740 })
  await click('Edit tempo and meter')
  await click('Next point')
  await shot('tempo-phone')
  const dot = await page.locator('.tm-point').nth(1).boundingBox()
  await page.keyboard.down('Shift')
  await drag(dot!.x + dot!.width / 2, dot!.y + dot!.height / 2, 10, 25)
  await page.keyboard.up('Shift')
  const changed = Number(await label('Tempo BPM').inputValue())
  assert.ok(changed < 180 && changed > 110)
  await click('Undo map change')
  assert.equal(await label('Tempo BPM').inputValue(), '180')
  await click('Cancel')
  assert.deepEqual((await song()).tempos, p.tempos)
  assert.deepEqual(errors, [])
  console.log(
    'PASS · Draw tempo jumps and ramps, 6/8 bar grid, undo and redo, portable file, autosave and touch-width map editing.',
  )
} catch (e) {
  await page!.screenshot({ path: '/tmp/tempo-fail.png' })
  console.log((await page!.locator('body').innerText()).slice(-600))
  throw e
} finally {
  await browser.close()
}
