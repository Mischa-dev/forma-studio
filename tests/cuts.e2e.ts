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
  const clips = page.locator('.vt-clip')
  const menu = () => click('Timeline edits')
  await page.keyboard.press('Shift+r')
  await fill('In', '2')
  await fill('Out', '3')
  await shot('video-range')
  await click('Extract selection')
  await saved()
  const reduced = await archive()
  assert.equal(reduced.markers[0].at, 4)
  const v = reduced.items.filter((i) => i.name === 'Drift 01')
  assert.deepEqual(
    v.map((i) => [i.start, i.offset]),
    [
      [0, 0],
      [2, 3],
    ],
  )
  assert.equal(reduced.items.find((i) => i.type === 'audio' && i.start > 0)?.offset, 3)
  await page.keyboard.press('Control+z')
  await saved()
  assert.equal(await clips.count(), 11)
  await clips.filter({ hasText: 'Drift 01' }).first().click()
  await page.keyboard.press('x')
  await page.locator('.vt-loop').waitFor()
  await menu()
  await click('New adjustment clip')
  await click('Noir')
  await saved()
  const layer = (await archive()).items.at(-1)!
  assert.equal(layer.type, 'adjust')
  assert.equal(layer.duration, 160 / 24)
  assert.equal(layer.grade?.mono, 100)
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Alt+x')
  await saved()
  await page.keyboard.press('Home')
  await page.keyboard.press('Shift+ArrowRight')
  await clips.filter({ hasText: 'Drift 01' }).first().click()
  await menu()
  await click('Freeze frame…')
  await fill('Hold length', '1')
  await click('Freeze frame')
  await clips.filter({ hasText: 'Freeze · Drift 01' }).waitFor({ timeout: 30000 })
  await saved()
  await shot('video-freeze')
  const d = await archive()
  const hold = d.items.find((v) => v.name === 'Freeze · Drift 01')!
  assert.equal(hold.duration, 1)
  assert.equal(hold.type, 'image')
  const src = d.sources.find((v) => v.id === hold.source)!
  assert.equal(src.width, 1280)
  assert.equal(src.height, 720)
  assert.equal(src.mime, 'image/png')
  assert.ok(src.bytes > 20000)
  assert.equal(d.items.find((v) => v.type === 'audio')?.duration, 320 / 24)
  await page.keyboard.press('Control+z')
  await saved()
  assert.equal(await clips.count(), 11)
  await page.setViewportSize({ width: 360, height: 740 })
  await menu()
  await click('Edit range…')
  await shot('video-range-phone')
  assert.equal(
    await page
      .locator('.ve-edit')
      .evaluateAll((list) =>
        list.every((el) => el.clientWidth >= el.scrollWidth && el.clientHeight >= el.scrollHeight),
      ),
    true,
  )
  await fill('In', '1')
  await fill('Out', '2')
  await click('Repeat selection')
  await saved()
  const longer = await archive()
  assert.equal(longer.markers[0].at, 6)
  assert.deepEqual(errors, [])
  console.log(
    'PASS · Extract video and music, mark clip spans, apply adjustment clips, render freeze frames at source resolution, repeat sections on mobile.',
  )
} catch (e) {
  await page.screenshot({ path: '/tmp/cuts-fail.png' })
  console.log((await page.locator('body').innerText()).slice(-500))
  throw e
} finally {
  await browser.close()
}
