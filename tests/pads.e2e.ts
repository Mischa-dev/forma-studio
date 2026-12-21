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
  await page.locator('.options button').filter({ hasText: 'Drum Kit' }).click()
  await page.locator('.dm-root').waitFor()
  await click('Load drum kit')
  await page.locator('.menu button').filter({ hasText: 'Studio 808' }).click()
  await page.locator('.dm-wave').waitFor()
  await shot('dm-kit')
  await click('Play pad Closed hat')
  await click('Reverse pad')
  await label('Pad tune').press('ArrowUp')
  await label('Pad choke group').selectOption('4')
  await page.getByRole('slider', { name: 'Sample start', exact: true }).press('ArrowRight')
  await click('Play pad Open hat')
  await click('Solo pad')
  await click('Solo pad')
  await click('Play pad Kick')
  await page.getByLabel('Search sounds').fill('fugue snare')
  const source = page.locator('.sound-row').first()
  const sound = await source.locator('.sound-name').first().innerText()
  await source.dragTo(btn('Play pad Snare'))
  await page
    .locator('.dm-sample')
    .filter({ hasText: sound.split('\n')[0] })
    .waitFor()
  await click('Next pad sample')
  await page.waitForFunction(() => !document.querySelector('.dm-bank')?.textContent?.includes('Loading'))
  await click('Load drum kit')
  const [dl] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('.menu button').filter({ hasText: 'Save kit only' }).click(),
  ])
  const bytes = await readFile(await dl.path())
  const data = readProject(bytes.toString())
  assert.equal(data.tracks.length, 1)
  assert.equal(data.tracks[0].clips.length, 0)
  const pads = data.tracks[0].pads!
  assert.ok(pads.filter((p) => p.sample).length > 10)
  const hat = pads.find((p) => p.id === '42')!
  assert.equal(hat.reverse, true)
  assert.equal(hat.tune, 0.1)
  assert.equal(hat.choke, 4)
  assert.equal(hat.from, 0.001)
  assert.equal(
    pads.find((p) => p.id === '38')!.sample!.name,
    await page.locator('.dm-sample span').innerText(),
  )
  await click('Reset pad to synth')
  await page.locator('.dm-empty').waitFor()
  await label('Load kit file').setInputFiles({
    name: 'test.forma',
    mimeType: 'application/json',
    buffer: bytes,
  })
  await page.locator('.dm-wave').waitFor()
  await click('Play pad Closed hat')
  await shot('dm-edit')
  await page.setViewportSize({ width: 360, height: 780 })
  await shot('dm-phone')
  await click('Edit selected pad')
  await click('Audition selected pad')
  await shot('dm-phone-edit')
  await click('Back to drum pads')
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 360))
  await page.setViewportSize({ width: 1280, height: 800 })
  await click('Edit beat')
  await click('New MIDI clip')
  await click('Replace bar with beat')
  await page.locator('.menu button').filter({ hasText: 'Trap' }).click()
  await click('Play (Space)')
  await btn('Pause (Space)').waitFor()
  await click('Stop and rewind')
  assert.deepEqual((await song()).tracks.at(-1)!.pads, pads)
  assert.deepEqual(errors, [])
  console.log(
    'PASS · Sample kit, drag and drop, trim, per-pad controls, kit-only export and import, mobile, sequencing and project round trip.',
  )
} catch (e) {
  if (env.TEST_SHOTS && page!) await page.screenshot({ path: env.TEST_SHOTS })
  throw e
} finally {
  await browser.close()
}
