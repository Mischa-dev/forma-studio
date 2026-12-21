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
  const before = await song()
  await region('Glass Hook').click()
  await page.keyboard.press('Alt+a')
  const sheet = page.getByRole('dialog', { name: 'Write automation' })
  const phase = (name: string) => page.locator('.ar-clock[data-run="' + name + '"]').waitFor()
  const swipe = async (row: number, from: number, to: number) => {
    const box = await page.locator('.ar-slide input').nth(row).boundingBox()
    assert.ok(box)
    await drag(box.x + box.width * from, box.y + box.height / 2, box.width * (to - from), 0)
  }
  await sheet.waitFor()
  await fill('End bar', '2')
  await label('Parameter for lane 2').selectOption('pan')
  await label('Mode for lane 2').selectOption('Latch')
  await label('Parameter for lane 3').selectOption('bend')
  await label('Mode for lane 3').selectOption('Latch')
  await click('Enable MIDI')
  await btn('1 MIDI inputs').waitFor()
  await click('Learn MIDI for 808 Bass Pitch bend')
  await emit([0xe0, 0, 64])
  await btn('Unlink MIDI for 808 Bass Pitch bend').waitFor()
  await click('Record pass')
  await phase('Record')
  await page.waitForTimeout(180)
  await swipe(1, 0.45, 0.87)
  await emit([0xe0, 80, 98])
  await swipe(0, 0.5, 0.21)
  await page.waitForFunction(() => document.querySelectorAll('.ar-writing').length === 2)
  await page.waitForFunction(
    () => !document.querySelector('.ar-clock small')?.textContent?.includes('Cycle 1'),
  )
  await shot('rides-live')
  await click('Punch out')
  await page.locator('.ar-writing').first().waitFor({ state: 'detached' })
  await click('Stop pass')
  await phase('Stopped')
  await text('1 pass').waitFor()
  await click('Original')
  await phase('Original')
  await page.waitForTimeout(100)
  await click('Stop pass')
  await click('Preview')
  await phase('Preview')
  await page.waitForTimeout(100)
  await click('Stop pass')
  await click('Undo pass')
  assert.equal(await btn('Keep automation').isDisabled(), true)
  await click('Redo pass')
  await click('Add lane')
  await label('Parameter for lane 6').waitFor()
  await click('Remove lane 6')
  await click('Cancel')
  await text('Discard these automation passes?').waitFor()
  await click('Go back')
  for (const width of [815, 390, 320]) {
    await page.setViewportSize({ width, height: 718 })
    await click('Pass settings')
    const fit = await sheet.evaluate((el) => [el.scrollWidth, el.clientWidth])
    assert.ok(fit[0] <= fit[1] + 1, 'Sheet ' + width + ' ' + fit.join(','))
    const row = await page
      .locator('.ar-lane')
      .first()
      .evaluate((el) => [el.scrollWidth, el.clientWidth])
    assert.ok(row[0] <= row[1] + 1, 'Fader ' + row)
    await shot('rides-' + width)
    await click('Pass settings')
  }
  await click('Keep automation')
  await sheet.waitFor({ state: 'detached' })
  await page.setViewportSize({ width: 1380, height: 820 })
  const after = await song()
  assert.ok(after.tracks[0].automation!.length >= 3)
  assert.ok(after.tracks[1].curves!.pan!.some((k) => k.value > 0.7))
  assert.ok(after.tracks[2].curves!.bend!.some((k) => k.value > 0.73))
  for (let j = 0; j < before.tracks.length; j++) {
    const { curves, automation, ...prior } = before.tracks[j]
    const { curves: q, automation: p, ...actual } = after.tracks[j]
    assert.deepEqual(actual, prior)
  }
  await page.keyboard.press('Control+z')
  assert.deepEqual((await song()).tracks, before.tracks)
  await click('Write automation pass')
  await click('Record pass')
  await phase('Record')
  await page.waitForTimeout(150)
  await swipe(0, 0.4, 0.75)
  await click('Stop pass')
  await click('Cancel')
  await click('Discard passes')
  assert.deepEqual((await song()).tracks, before.tracks)
  assert.deepEqual(errors, [])
  console.log(
    'PASS · mixer passes, multi-lane MIDI and pointer capture, loop, punch-out, A/B, mobile, undo and discard.',
  )
} catch (e) {
  await shot('rides-fail')
  console.log((await page.locator('body').innerText()).slice(-680))
  throw e
} finally {
  await browser.close()
}
