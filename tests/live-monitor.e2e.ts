import assert from 'node:assert/strict'
import { chromium, type Page } from 'playwright-core'
import { blank } from '../src/music'

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const click = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).first().click()
const setting = (page: Page) => page.getByLabel('Share and hear live notes')
async function toggle(page: Page, value: boolean) {
  await click(page, 'Save or share')
  await click(page, 'Share with people')
  await setting(page).setChecked(value)
  await click(page, 'Close dialog')
}
async function audible(page: Page, expected: boolean) {
  if (!expected) await page.waitForTimeout(500)
  await page.waitForFunction((sound) => (window as any).hasSound() === sound, expected, { timeout: 5000 })
}
const errors: string[] = []
try {
  const a = await browser.newPage(),
    b = await browser.newPage()
  for (const page of [a, b]) {
    page.on('pageerror', (e) => errors.push(e.message))
    await page.addInitScript(() => {
      ;(window as any).__name = Object
      // Tap the real mixer output, leaving the speakers and synth graph connected.
      let meter: AnalyserNode | undefined
      const connect = AudioNode.prototype.connect
      AudioNode.prototype.connect = function (...args: any[]) {
        if (args[0] === this.context.destination && this.context instanceof AudioContext) {
          meter = this.context.createAnalyser()
          Reflect.apply(connect, this, [meter])
        }
        return Reflect.apply(connect, this, args)
      } as typeof connect
      ;(window as any).hasSound = () => {
        if (!meter) return false
        const pcm = new Float32Array(meter.fftSize)
        meter.getFloatTimeDomainData(pcm)
        return pcm.some((x) => Math.abs(x) > 0.001)
      }
      const send = WebSocket.prototype.send
      WebSocket.prototype.send = function (data) {
        ;(window as any).sessionSocket = this
        send.call(this, data)
      }
    })
  }
  await a.goto((process.env.STUDIO_URL || 'http://127.0.0.1:3000') + '/?studio')
  const song = blank()
  song.tracks[0].name = 'Local synth'
  song.tracks[0].clips.push({
    id: 'test',
    name: 'Saved',
    start: 0,
    duration: 4,
    notes: [{ id: 'n', start: 0, duration: 3, pitch: 65, velocity: 0.8 }],
  })
  await a.locator('input[type=file][accept*=".forma"]').setInputFiles({
    name: 'Monitor.forma',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(song)),
  })
  await a.locator('.region').filter({ hasText: 'Saved' }).waitFor()
  await click(a, 'Save or share')
  await click(a, 'Share with people')
  await click(a, 'Start session')
  await a.getByText('Live', { exact: true }).waitFor()
  await b.goto(a.url())
  await a.getByText('2 connected').waitFor()
  assert.equal(await setting(a).isChecked(), false)
  await click(a, 'Close dialog')
  await click(b, 'Save or share')
  await click(b, 'Share with people')
  assert.equal(await setting(b).isChecked(), false)
  await b.getByLabel('Follow playback').check()
  await click(b, 'Close dialog')
  await click(a, 'Stop and rewind')
  await click(a, 'Play (Space)')
  await audible(b, true)
  await click(a, 'Stop and rewind')
  await audible(b, false)
  await a.keyboard.down('a')
  await audible(a, true)
  await audible(b, false)
  await a.keyboard.up('a')
  await toggle(a, true)
  await b.keyboard.down('d')
  await audible(b, true)
  await audible(a, false)
  await b.keyboard.up('d')
  await toggle(b, true)
  await a.keyboard.down('a')
  await audible(b, true)
  await b.keyboard.down('a')
  await toggle(a, false)
  await audible(b, true)
  await audible(a, true)
  await b.keyboard.up('a')
  await audible(b, false)
  await a.keyboard.up('a')
  await audible(a, false)
  await toggle(a, true)
  await b.keyboard.down('g')
  await audible(a, true)
  await a.evaluate(() => (window as any).sessionSocket.close())
  await audible(a, false)
  await b.keyboard.up('g')
  await click(a, 'Save or share')
  await click(a, 'Share with people')
  await a.getByText('2 connected').waitFor()
  assert.equal(await setting(a).isChecked(), true)
  await click(a, 'Close dialog')
  await b.keyboard.down('d')
  await audible(a, true)
  await b.reload()
  await audible(a, false)
  await click(b, 'Save or share')
  await click(b, 'Share with people')
  assert.equal(await setting(b).isChecked(), false)
  await click(b, 'Close dialog')
  await click(b, 'Mute Local synth')
  await a.locator('[aria-label="Mute Local synth"][aria-pressed=true]').first().waitFor()
  assert.deepEqual(errors, [])
  console.log('Local and shared audio, unison, toggle, reconnect, reload, edits and transport passed')
} finally {
  await browser.close()
}
