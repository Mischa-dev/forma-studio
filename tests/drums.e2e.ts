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
  await click('Add track')
  await page.getByText('Start with a four-bar MIDI pattern').click()
  await page.locator('.options button').filter({ hasText: 'Drum Kit' }).click()
  await page.locator('.pr-sequencer').waitFor()
  await click('Replace bar with beat')
  await page.locator('.menu button').filter({ hasText: 'Hyperpop' }).click()
  await click('Edit drum row')
  await click('Open hat step 4')
  await click('Fill 5 / 16')
  await click('Rotate row right')
  await click('Swing')
  await shot('drum-row')
  await click('Edit step detail')
  await click('Closed hat step 8')
  await label('Drum roll').press('Home')
  for (let i = 0; i < 3; i++) await label('Drum roll').press('ArrowRight')
  await label('Drum end velocity').press('Home')
  await label('Drum shift').press('ArrowLeft')
  assert.equal(await btn('Closed hat step 8').textContent(), '4')
  await shot('drum-step')
  await click('Copy over next bar')
  assert.equal(await btn('Closed hat step 8').textContent(), '4')
  await click('Close drum tools')
  await click('Kick step 2')
  await page.setViewportSize({ width: 360, height: 780 })
  await click('Edit step detail')
  await click('Kick step 2')
  await label('Drum roll').press('ArrowRight')
  await shot('drum-phone')
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 360))
  await page.setViewportSize({ width: 1440, height: 900 })
  await click('Close drum tools')
  await click('Piano editor')
  const track = (await song()).tracks.at(-1)!
  const notes = track.clips[0].notes
  assert.equal(notes.filter((n) => n.start < 4 && n.pitch === 46).length, 5)
  for (const start of [0, 4]) {
    const roll = notes
      .filter((n) => n.pitch === 42 && n.start >= start + 1.7 && n.start < start + 1.97)
      .sort((a, b) => a.start - b.start)
    assert.equal(roll.length, 4)
    assert.ok(roll[0].start < start + 1.75)
    assert.equal(roll.at(-1)!.velocity, 1 / 127)
  }
  assert.equal(notes.filter((n) => n.pitch === 36 && n.start >= 4.25 && n.start < 4.5).length, 2)
  assert.deepEqual(errors, [])
  console.log(
    'PASS · Drum templates, Euclidean pulses, rotation, swing, roll dynamics, bar copy, mobile and MIDI handoff.',
  )
} catch (e) {
  if (env.TEST_SHOTS && page!) await page.screenshot({ path: env.TEST_SHOTS })
  throw e
} finally {
  await browser.close()
}
