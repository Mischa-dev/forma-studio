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
  const [dl] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Control+s')])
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

async function emit(...rows: number[][]) {
  await page.evaluate((list) => {
    for (const bytes of list) (window as any).playMidi(bytes)
  }, rows)
}
try {
  await fresh()
  await page.addInitScript(() => {
    ;(window as any).__name = (window as any).Object
    const port = Object.assign(new EventTarget(), { id: 'device-A', name: 'Studio Keys', state: 'connected' })
    const controls = Object.assign(new EventTarget(), { inputs: new Map([['device-A', port]]) })
    Object.defineProperty(navigator, 'requestMIDIAccess', { value: async () => controls })
    ;(window as any).playMidi = (bytes: number[]) =>
      port.dispatchEvent(Object.assign(new Event('midimessage'), { data: new Uint8Array(bytes) }))
  })
  await page.goto(url + '/?studio')
  await region('Glass Hook').waitFor()
  await click('Connect MIDI')
  await click('Enable MIDI input')
  await text('Studio Keys').waitFor()
  await label('Channel').selectOption('2')
  await label('Control').selectOption('pan')
  await click('Learn CC')
  await emit([0xb0, 10, 90], [0xb1, 10, 64])
  await btn('Relearn CC 10').waitFor()
  await emit([0xb1, 10, 127], [0xb0, 10, 10])
  await label('Control').selectOption('play')
  await click('Learn CC')
  await emit([0xb1, 18, 127], [0xb1, 18, 0])
  await btn('Relearn CC 18').waitFor()
  await page.getByLabel('Record mapped controls with MIDI takes').check()
  await shot('midi-learn')
  await page.setViewportSize({ width: 360, height: 775 })
  const fits = await page.locator('.md-panel').evaluate((d) => d.scrollWidth <= d.clientWidth + 2)
  assert.ok(fits)
  await shot('midi-phone')
  await click('Close')
  await page.setViewportSize({ width: 1440, height: 900 })
  const song1 = await song()
  assert.ok(song1.tracks.some((t) => t.pan === 1))
  assert.ok(!JSON.stringify(song1).includes('Studio Keys') && !JSON.stringify(song1).includes('device-A'))
  await emit([0xb1, 18, 127])
  await btn('Pause (Space)').waitFor()
  await emit([0xb1, 18, 0], [0xb1, 18, 127])
  await btn('Play (Space)').waitFor()
  await click('Stop and rewind')
  await click('Record (R)')
  await page.getByText('MIDI or computer keyboard', { exact: true }).click()
  await btn('Stop recording').waitFor()
  await emit([0x91, 69, 100], [0xe1, 0, 64], [0xb1, 10, 64])
  await page.waitForTimeout(240)
  await emit([0xb1, 10, 0], [0xe1, 127, 127])
  await page.waitForTimeout(240)
  await emit([0xe1, 0, 64], [0x81, 69, 0])
  await click('Stop recording')
  await page.locator('.pr-note').first().waitFor()
  const result = await song()
  const perf = result.tracks.find((t) => t.curves?.bend)
  assert.ok(perf, JSON.stringify(result.tracks.map((t) => [t.name, t.curves])))
  assert.equal(perf.clips.at(-1)?.notes[0].pitch, 69)
  assert.ok(perf.curves?.pan?.some((p) => p.value === 0))
  assert.ok(perf.curves?.bend?.some((p) => p.value > 0.99))
  await click('Arrange regions')
  await page.locator('.menu button').filter({ hasText: 'Chord track' }).click()
  await page.locator('.hm-editor').waitFor()
  await emit([0x91, 60, 85], [0x91, 64, 85], [0x91, 67, 85])
  await click('Capture C')
  await emit([0x81, 60, 0], [0x81, 64, 0], [0x81, 67, 0])
  await click('Apply chords')
  const result2 = await song()
  assert.equal(result2.chords?.at(-1)?.root, 0)
  await page.reload()
  await click('Connect MIDI')
  await btn('Remove CC 10').waitFor()
  await click('Remove CC 10')
  assert.equal(await btn('Remove CC 10').count(), 0)
  assert.deepEqual(errors, [])
  console.log(
    'PASS · simulated MIDI port, device filter, CC learn, track pan, hardware transport, recorded pitch + knobs, chord capture, device-local storage and phone layout.',
  )
} catch (e) {
  await shot('controller-fail')
  console.log((await page.locator('body').innerText()).slice(-700))
  throw e
} finally {
  await browser.close()
}
