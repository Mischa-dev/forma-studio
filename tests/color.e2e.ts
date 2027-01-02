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

async function fill(name: string, value: string) {
  const field = label(name)
  await field.fill(value)
  await field.press('Enter')
}
async function scope(mode: string, height: number) {
  await label('Color scope').selectOption(mode)
  await page.waitForFunction((h) => {
    const c = document.querySelector<HTMLCanvasElement>('.s-scopes canvas')
    if (!c || c.height !== h) return false
    const p = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data
    return p.some((v, k) => k % 4 === 1 && v > 125)
  }, height)
}
async function archive() {
  await click('File menu')
  const [dl] = await Promise.all([page.waitForEvent('download'), click('Download project')])
  const buffer = await readFile(await dl.path())
  return JSON.parse(strFromU8(unzipSync(buffer)['project.json'])) as Doc
}
try {
  await page.goto(url + '/?photo&demo')
  await scope('Histogram', 110)
  await scope('Waveform', 238)
  await scope('RGB parade', 238)
  await scope('Vectorscope', 340)
  await shot('scopes')
  await click('LUT')
  const css = 'TITLE "Lilac"\nLUT_1D_SIZE 2\n0.04 0 0.15\n1 .87 1\n'
  await label('Import LUT').setInputFiles({
    name: 'Lilac.cube',
    mimeType: 'text/plain',
    buffer: Buffer.from(css),
  })
  await fill('LUT strength', '42')
  await click('Color wheels')
  await click('Midtones')
  const wheel = label('Midtones wheel')
  await wheel.scrollIntoViewIfNeeded()
  await wheel.click({ position: { x: 72, y: 50 } })
  await fill('Midtones level', '8')
  await click('Color mixer')
  await click('Mix orange')
  await fill('Hue shift', '13')
  await shot('wheels')
  await saved()
  const d = await archive()
  const g = d.items[1].grade!
  assert.equal(g.lutMix, 42)
  assert.equal(g.lut?.name, 'Lilac')
  assert.equal(g.midTone?.[2], 8)
  assert.equal(g.hues?.orange?.[0], 13)
  const [cube] = await Promise.all([page.waitForEvent('download'), click('Export LUT')])
  assert.match(cube.suggestedFilename(), /\.cube$/)
  assert.match((await readFile(await cube.path())).toString(), /LUT_3D_SIZE 33/)
  await click('My looks')
  await click('Save current look')
  await label('Look name').fill('Red hour')
  await click('Save look')
  await page.locator('dialog[open]').waitFor({ state: 'detached' })
  await page.goto(url + '/?video')
  await page.locator('.vt-wave').waitFor()
  await click('Color')
  await scope('RGB parade', 238)
  await click('My looks')
  await click('Red hour')
  await saved()
  await shot('parade')
  const d2 = await archive()
  assert.deepEqual(d2.items[0].grade, g)
  await page.reload()
  await page.locator('.vt-wave').waitFor()
  await page.locator('.vt-clip').filter({ hasText: 'Drift 01' }).first().click()
  await click('Color')
  assert.equal(await label('LUT strength').inputValue(), '42')
  await click('My looks')
  await click('Manage my looks')
  page.once('dialog', (d) => d.accept())
  await click('Delete Red hour')
  await page.getByText('No saved looks.').waitFor()
  await click('Close')
  assert.equal(await label('LUT strength').inputValue(), '42')
  assert.deepEqual(errors, [])
  console.log(
    'PASS · Scopes, 1D load and 3D export, hue and wheel controls, personal looks from Photo to Video, saved project independent of look deletion.',
  )
} catch (e) {
  await page.screenshot({ path: '/tmp/color-fail.png' })
  console.log((await page.locator('body').innerText()).slice(-550))
  throw e
} finally {
  await browser.close()
}
