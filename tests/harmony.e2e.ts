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

async function openChords() {
  await click('Arrange regions')
  await page.locator('.menu button').filter({ hasText: 'Chord track' }).click()
  await page.locator('.hm-editor').waitFor()
}
try {
  await fresh()
  await page.goto(url + '/?studio')
  await region('Glass Hook').waitFor()
  await openChords()
  await label('Chord symbols').fill('F#m7 Dmaj7 A E/G#')
  await click('Place chords')
  await label('Part style').selectOption('Picked')
  await click('Preview part')
  await page.locator('.hm-strip [data-playing=true]').waitFor()
  await shot('harmony')
  await click('Stop preview')
  await click('Move chord later')
  await btn('Chord 2 F#m7').waitFor()
  await click('Undo chord edit')
  await btn('Chord 1 F#m7').waitFor()
  await click('Write MIDI')
  await page.locator('.chord-strip').waitFor()
  await shot('harmony-song')
  const result = await song()
  assert.equal(result.chords?.[0].root, 6)
  assert.equal(result.chords?.[3].bass, 8)
  assert.equal(result.tracks.at(-1)?.instrument, 'guitar')
  assert.ok((result.tracks.at(-1)?.clips[0]?.notes.length || 0) > 16)
  await page.setViewportSize({ width: 360, height: 780 })
  await click('Edit chord track')
  await btn('Detect from clip').waitFor()
  await shot('harmony-phone')
  const check = () => page.locator('.hm-editor').evaluate((d) => d.scrollWidth <= d.clientWidth + 2)
  assert.ok(await check())
  await click('Detect from clip')
  await click('Undo chord edit')
  await label('Quality').selectOption('m9')
  await btn('Chord 1 F#m9').waitFor()
  await shot('harmony-phone-detail')
  await click('Apply chords')
  await page.setViewportSize({ width: 1400, height: 840 })
  await region('Glass Hook').click()
  await openChords()
  await click('Fit clip')
  await page.locator('.hm-editor').waitFor({ state: 'detached' })
  const updated = await song()
  assert.equal(updated.chords?.[0].quality, 'm9')
  assert.equal(updated.tracks.length, result.tracks.length)
  await page.reload()
  await btn('Edit chord track').waitFor()
  assert.deepEqual(errors, [])
  console.log(
    'PASS · Harmony audition, order, undo, new guitar, pitch fitting, pencil edits, phone layout, reload',
  )
} catch (e) {
  await shot('harmony-fail')
  console.log((await page.locator('body').innerText()).slice(-690))
  throw e
} finally {
  await browser.close()
}
