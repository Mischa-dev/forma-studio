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
  await page.goto(url + '/?video')
  await page.locator('.vt-wave').waitFor()
  await click('Cut to beat')
  await click('Detect beats')
  await page
    .getByText(/accents$/)
    .first()
    .waitFor({ timeout: 30000 })
  console.log(
    'Measured ' +
      (await page
        .getByText(/accents$/)
        .first()
        .innerText()),
  )
  await click('Accents')
  await shot('beat-accents')
  await click('Tempo')
  await fill('Tempo', '144')
  await fill('Offset', '0')
  await label('Cut every').selectOption('4')
  await label('Transition').selectOption('Dissolve')
  await label('Add markers').check()
  await click('Earlier Afterglow.png')
  await shot('beat-montage')
  await click('Create montage')
  await saved()
  const d = await archive()
  const lane = d.lanes.find((l) => l.name === 'Beat cut')!
  assert.ok(lane)
  const shots = d.items.filter((i) => i.lane === lane.id)
  assert.equal(shots.length, 8)
  for (const [k, i] of shots.entries()) {
    assert.equal(i.type, k % 2 ? 'video' : 'image')
    assert.ok(Math.abs(i.start - (k * 40) / 24) < 1e-5)
    assert.equal(i.muted, true)
    assert.equal(i.keys?.length, 2)
    if (k) assert.equal(i.transitionIn, 'fade')
  }
  assert.equal(d.items.filter((i) => i.type === 'audio').length, 1)
  assert.equal(d.markers.length, 8)
  await shot('beat-result')
  await page.keyboard.press('Control+z')
  await saved()
  assert.equal(await page.locator('.vt-clip').count(), 11)
  await page.setViewportSize({ width: 360, height: 740 })
  await click('Timeline edits')
  await click('Cut to beat…')
  await shot('beat-phone')
  await click('Markers only')
  await label('Cut every').selectOption('2')
  await shot('beat-phone2')
  await click('Add beat markers')
  await saved()
  const second = await archive()
  assert.equal(second.items.length, 11)
  assert.equal(second.markers.length, 16)
  assert.deepEqual(errors, [])
  console.log(
    'PASS · Rhythm worker, tempo / phase, media choice, 8-shot editable montage, undo and beat markers on phone.',
  )
} catch (e) {
  await page.screenshot({ path: '/tmp/beats-fail.png' })
  console.log((await page.locator('body').innerText()).slice(-800))
  throw e
} finally {
  await browser.close()
}
