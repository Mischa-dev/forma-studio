import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { blank } from '../src/music'

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
const click = (name: string) => page.getByRole('button', { name, exact: true }).first().click()
const readout = page.locator('.transport [title="Tempo"] .held-chord')
async function check(value: string) {
  const status = page.getByRole('status', { name: 'Live chord' })
  if (value) {
    await readout.waitFor()
    assert.equal(await readout.textContent(), value)
    assert.ok(await readout.isVisible())
  } else await readout.waitFor({ state: 'detached' })
  assert.equal(await status.textContent(), value)
}
async function midi(...keys: number[]) {
  await page.evaluate((keys) => (window as any).keys(keys), keys)
}
try {
  await page.addInitScript(() => {
    ;(window as any).__name = Object
    const port = Object.assign(new EventTarget(), { id: 'input', name: 'Keys', state: 'connected' })
    const access = Object.assign(new EventTarget(), { inputs: new Map([['input', port]]) })
    Object.defineProperty(navigator, 'requestMIDIAccess', { value: async () => access })
    ;(window as any).keys = (keys: number[]) => {
      for (const key of keys)
        port.dispatchEvent(
          Object.assign(new Event('midimessage'), {
            data: new Uint8Array([0x90, Math.abs(key), key > 0 ? 90 : 0]),
          }),
        )
    }
    ;(window as any).unplug = () => {
      port.state = 'disconnected'
      access.dispatchEvent(new Event('statechange'))
    }
  })
  await page.goto((process.env.STUDIO_URL || 'http://127.0.0.1:3000') + '/?studio')
  const song = blank()
  song.chords = [{ id: 'stored', beat: 0, duration: 4, root: 5, quality: 'm' }]
  song.tracks[0].clips.push({
    id: 'clip',
    name: 'Playback',
    start: 0,
    duration: 4,
    notes: [60, 64, 67].map((pitch) => ({ id: 'n' + pitch, start: 0, pitch, duration: 3, velocity: 0.8 })),
  })
  await page.locator('input[type=file][accept*=".forma"]').setInputFiles({
    name: 'Chords.forma',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(song)),
  })
  await page.locator('.region').filter({ hasText: 'Playback' }).waitFor()
  await click('Stop and rewind')
  await click('Play (Space)')
  await page.waitForTimeout(300)
  await check('')
  await click('Stop and rewind')
  for (const key of ['a', 'd', 'g']) await page.keyboard.down(key)
  await check('C')
  await page.keyboard.up('d')
  await check('C G')
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await check('')
  await page.keyboard.up('a')
  await page.keyboard.up('g')
  await click('Connect MIDI')
  await click('Enable MIDI input')
  await page.getByText('Keys', { exact: true }).first().waitFor()
  await click('Close')
  await midi(60, 64, 67)
  await check('C')
  await midi(-60, 72)
  await check('C/E')
  await page.setViewportSize({ width: 390, height: 844 })
  await check('C/E')
  const rect = await readout.boundingBox()
  assert.ok(rect && rect.x >= 0 && rect.x + rect.width <= 390)
  await page.setViewportSize({ width: 1440, height: 900 })
  await click('Stop and rewind')
  await check('')
  await midi(-64, -67, -72, 60, 61, 62)
  await check('C C# D')
  await midi(-60, -61, -62)
  await check('')
  await page.keyboard.press('Control+,')
  await page.locator('.pref-layouts button').filter({ hasText: 'Logic Pro' }).click()
  await page.keyboard.press('Escape')
  await page.locator('.pref-dialog').waitFor({state:'hidden'})
  await midi(60)
  await check('C')
  await page.keyboard.press('Numpad0')
  await check('')
  await midi(-60, 64)
  await check('E')
  await page.evaluate(() => (window as any).unplug())
  await check('')
  await click('Save or share')
  await click('Share with people')
  await click('Start session')
  await page.getByText('Live', { exact: true }).waitFor()
  const guest = await browser.newPage()
  await guest.goto(page.url())
  await page.getByText('2 connected').waitFor()
  // Exercise actual incoming live notes even though monitoring defaults to off.
  await page.getByLabel('Share and hear live notes').check()
  await click('Close dialog')
  await guest.locator('.region').first().waitFor()
  await guest.getByRole('button', { name: 'Share', exact: true }).click()
  await guest.getByLabel('Share and hear live notes').check()
  await guest.getByRole('button', { name: 'Close dialog' }).click()
  for (const key of ['a', 'd', 'g']) await guest.keyboard.down(key)
  await guest.locator('.held-chord').waitFor()
  await page.waitForTimeout(200)
  await check('')
  assert.deepEqual(errors, [])
  console.log(
    'Live keyboard/MIDI, inversion, mobile, fallback, Stop, blur, unplug, playback and peer isolation passed',
  )
} finally {
  await browser.close()
}
