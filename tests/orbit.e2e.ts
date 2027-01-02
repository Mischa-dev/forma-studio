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

  await click('Add track')
  await page.getByText('Start with a four-bar MIDI pattern').click()
  await click('More instruments')
  await page.locator('.option', { hasText: 'Orbit' }).click()
  const dialog = page.getByRole('dialog', { name: 'Orbit', exact: true })
  await dialog.waitFor()
  const press = (name: string) => dialog.getByRole('button', { name, exact: true }).click()
  const field = (name: string) => dialog.getByLabel(name, { exact: true })
  const layout = async (name: string, w: number, h: number) => {
    await page.setViewportSize({ width: w, height: h })
    await shot('orbit-' + name)
    const dims = await dialog.evaluate((el) =>
      [...el.querySelectorAll('.or-body,.or-unit,.or-header,.or-nav,.or-keyboard')]
        .filter((e) => e.scrollWidth > e.clientWidth + 2)
        .map((e) => [e.className, e.scrollWidth, e.clientWidth]),
    )
    assert.deepEqual(dims, [], name + ' overflow ' + JSON.stringify(dims))
  }
  await layout('main', 1440, 900)
  await layout('laptop', 1280, 720)
  await layout('small', 768, 900)
  await layout('phone', 360, 747)
  await press('Modulation')
  await field('LFO 1 shape').selectOption('Steps')
  await layout('mod-phone', 360, 747)
  await layout('mod', 1310, 805)
  await field('LFO 1 cycle').selectOption('1/2')
  await press('Add route')
  await field('Source 6').selectOption('LFO 1')
  await field('Target 6').selectOption('Pan')
  await fill('Depth 6', '61.4')
  await press('Wavetable')
  await layout('wave', 1310, 805)
  await layout('wave-phone', 360, 747)
  await page.setViewportSize({ width: 1300, height: 847 })
  const surface = await label('Draw waveform').boundingBox()
  assert.ok(surface)
  await drag(surface.x + 3, surface.y + 30, surface.width * 0.8, surface.height * 0.58)
  await press('Normalize')
  await press('Copy to other oscillator')
  await field('Audio for wave').setInputFiles('public/art/signal.ogg')
  await field('First sample').waitFor()
  await layout('sample', 1310, 805)
  await press('Use cycle')
  await press('Synth')
  assert.equal(await field('Oscillator A').inputValue(), 'Custom')
  assert.equal(await field('Oscillator B').inputValue(), 'Custom')
  await press('Enter Tune A')
  await field('Tune A value').fill('12')
  await field('Tune A value').press('Enter')
  await press('Compare A and B')
  assert.equal(await field('Oscillator A').inputValue(), 'Saw')
  await press('Compare A and B')
  assert.equal(await field('Oscillator A').inputValue(), 'Custom')
  await press('Hold')
  await press('Play C4')
  await press('Play E4')
  await page.waitForFunction(() => document.querySelectorAll('.or-keys [aria-pressed=true]').length === 2)
  await press('Release')
  await page.keyboard.down('a')
  await page.waitForFunction(() => document.querySelector('.or-keys [aria-pressed=true]'))
  await page.keyboard.up('a')
  await press('Learn')
  await press('Learn X')
  await dialog.getByText(/Move one knob/).waitFor()
  await emit([0xb0, 12, 15], [0xb0, 12, 127])
  await page.waitForFunction(
    () => document.querySelector<HTMLInputElement>('[aria-label="Macro X"]')?.value === '100',
  )
  await press('Learn')
  await press('Write XY')
  await press('Play song')
  await btn('Stop song').waitFor()
  const xy = await field('XY pad').boundingBox()
  assert.ok(xy)
  await drag(xy.x + 16, xy.y + 8, xy.width * 0.77, xy.height * 0.82)
  await dialog.getByText(/Recorded Orbit/).waitFor()
  await press('Stop song')
  await press('Save Orbit patch')
  await field('Patch name').fill('Tin rose')
  await press('Save patch')
  await btn('Load Tin rose').waitFor()
  const [dl] = await Promise.all([page.waitForEvent('download'), press('Download patch')])
  const exported = await readFile(await dl.path(), 'utf8')
  assert.equal(JSON.parse(exported).orbit.name, 'Tin rose')
  assert.ok(exported.length < 15000 && !exported.includes('signal.ogg'))
  await layout('presets', 1440, 833)
  await layout('patch-phone', 360, 740)
  await page.setViewportSize({ width: 1350, height: 810 })
  await press('Close')
  const saved = await song()
  const t = saved.tracks.at(-1)!
  assert.ok(t.clips.length && t.orbit && t.orbit.a.cycle?.length === 128)
  assert.notDeepEqual(t.orbit.a.cycle, t.orbit.b.cycle)
  assert.equal(t.orbit.a.tune, 12)
  assert.equal(t.orbit.lfo1.cycle, '1/2')
  assert.ok(Math.abs(t.orbit.mods[5].amount - 0.614) < 0.000001)
  assert.ok((t.curves?.macroX?.length ?? 0) > 2 && (t.curves?.macroY?.length ?? 0) > 2)
  await page.reload()
  await page
    .locator('.track-name strong')
    .filter({ hasText: /^Orbit$/ })
    .last()
    .click()
  await click('Instrument')
  await click('Open Orbit')
  await page.waitForFunction(
    () =>
      document.querySelector<HTMLSelectElement>('[aria-label="Orbit patch"]')?.selectedOptions[0]?.text ===
      'Tin rose',
  )
  await press('Next Orbit patch')
  await press('Presets')
  await press('Saved')
  await press('Load Tin rose')
  await press('Close')
  const duplicate = (await song()).tracks.at(-1)!
  assert.deepEqual(duplicate.orbit, t.orbit)
  assert.deepEqual(duplicate.curves, t.curves)
  assert.deepEqual(errors, [])
  console.log(
    'PASS · Orbit voices, gesture automation, MIDI learn, wave drawing, sample import, library, A/B, phone and project recall.',
  )
} catch (e) {
  await page!.screenshot({ path: '/tmp/orbit-fail.png' })
  console.log((await page!.locator('body').innerText()).slice(-890))
  throw e
} finally {
  await browser.close()
}
