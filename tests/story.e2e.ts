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
async function archive() {
  await click('File menu')
  const [dl] = await Promise.all([page.waitForEvent('download'), click('Download project')])
  const buffer = await readFile(await dl.path())
  return JSON.parse(strFromU8(unzipSync(buffer)['project.json'])) as Doc
}
import { writeFile } from 'node:fs/promises'
import { story } from '../src/suite/shotPlan'
async function download(name: string) {
  const [file] = await Promise.all([page.waitForEvent('download'), click(name)])
  return readFile(await file.path())
}
async function noOverflow(cls: string) {
  const q = await page.locator(cls).evaluate((el) => [el.scrollWidth, el.clientWidth])
  assert.ok(q[0] <= q[1] + 1, cls + ' overflows ' + q)
}
try {
  await page.goto(url + '/?board')
  await click('Storyboard templates')
  await page.getByRole('button', { name: /Song teaser/ }).click()
  await saved()
  await shot('story-new')
  const first = await archive()
  assert.equal(story(first).length, 6)
  const im = first.items.filter((i) => i.type === 'image')[1]
  await page.keyboard.press('Shift+ArrowRight')
  await saved()
  const a = await archive()
  assert.equal(a.items.find((i) => i.id === im.id)?.x, im.x + 10)
  assert.equal(story(a)[0].x, story(first)[0].x + 10)
  assert.equal(story(a)[1].x, story(first)[1].x)
  await page.keyboard.press('Control+z')
  await click('Duplicate shot')
  await saved()
  const b = await archive()
  assert.equal(story(b).length, 7)
  assert.equal(b.items.length, first.items.length + 8)
  await page.keyboard.press('Control+z')
  await click('Shot list')
  const popup = page.getByRole('dialog', { name: 'Shot list' })
  await popup.waitFor()
  const field = (name: string) => popup.getByLabel(name, { exact: true })
  await field('Storyboard frame rate').selectOption('24')
  await field('Shot title').fill('Open / Ocean')
  await field('Shot duration').fill('1.25')
  await field('Shot duration').press('Enter')
  await field('Shot status').selectOption('Filmed')
  await field('Shot dialogue').fill('Slow down, look around.')
  await popup.getByText('Production notes', { exact: true }).click()
  await field('Location').fill('North pier')
  await field('Assigned to').fill('=Team')
  await field('Search shots').fill('pier')
  assert.equal(await popup.locator('.bd-shot').count(), 1)
  await field('Search shots').fill('')
  await popup.locator('.bd-log-detail').evaluate((el) => (el.scrollTop = 0))
  await shot('story-table')
  const csv = String(await download('Shot list CSV'))
  assert.ok(
    csv.includes('North pier') && csv.includes('"\u0027=Team"') && csv.includes('1.250'),
    csv.slice(0, 300),
  )
  const pdf = await download('Storyboard PDF')
  assert.equal(pdf.slice(0, 8).toString(), '%PDF-1.4')
  assert.ok(pdf.toString('binary').includes('/Count 2'))
  if (process.env.TEST_SHOTS) await writeFile('/tmp/story.pdf', pdf)
  await page.setViewportSize({ width: 360, height: 750 })
  await noOverflow('.bd-log')
  await shot('story-table-mobile')
  await field('Filter status').selectOption('Filmed')
  assert.equal(await popup.locator('.bd-shot').count(), 1)
  await click('Play from here')
  await page.waitForFunction(
    () => document.querySelector<HTMLCanvasElement>('.bd-display canvas')?.width === 1920,
  )
  await click('Pause storyboard')
  await shot('story-player-mobile')
  await click('Next frame')
  await page.getByRole('button', { name: 'Jump to shot 2' }).waitFor()
  await click('Previous frame')
  await click('Resume storyboard')
  await page.waitForFunction(
    () => document.querySelector('[aria-current=step]')?.getAttribute('aria-label') === 'Jump to shot 2',
  )
  await page.setViewportSize({ width: 1366, height: 840 })
  await click('Shot information')
  await shot('story-player')
  await click('Stop presenting')
  await click('Save or share')
  await click('Send to workspace')
  await label('Frames per second').selectOption('24')
  await shot('story-transfer')
  await click('Build animatic in Video')
  await page.waitForURL(/\?video/, { timeout: 45000 })
  await page.locator('.vm-frame').waitFor({ timeout: 45000 })
  await saved()
  await shot('story-cut')
  const doc = await archive()
  const clips = doc.items.filter((i) => i.type === 'image')
  assert.equal(clips.length, 6)
  assert.equal(doc.fps, 24)
  assert.equal(clips[0].name, 'Open / Ocean')
  assert.equal(clips[0].shot?.location, 'North pier')
  assert.equal(doc.markers[1].at, 1.25)
  assert.equal(doc.markers.at(-1)?.at, 11.25)
  assert.equal(doc.items.find((i) => i.type === 'caption')?.text, 'Slow down, look around.')
  assert.equal(clips[0].keys?.at(-1)?.values.scale, 1.18)
  assert.deepEqual(errors, [])
  console.log(
    'PASS · timed board, moving content, duplicate, search, PDF, CSV, mobile preview, transfer to editable shot keyframes and subtitles.',
  )
} catch (e) {
  await page.screenshot({ path: '/tmp/story-fail.png' })
  console.log((await page.locator('body').innerText()).slice(-800))
  throw e
} finally {
  await browser.close()
}
