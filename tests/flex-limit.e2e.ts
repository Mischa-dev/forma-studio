import { strict as assert } from 'node:assert'
import { chromium } from 'playwright-core'
import { blank, makeTrack } from '../src/music'
import { masterWav } from '../src/mastering'

const song = blank()
const click = makeTrack('audio')
// Put the pulse inside the clip, away from its short automatic edge fades.
async function signal(rate: number, at: number) {
  const pulse = new Float32Array(rate / 2)
  pulse[at] = 0.25
  pulse[at + 1] = -0.125
  const source = await masterWav(
    { length: pulse.length, sampleRate: rate, numberOfChannels: 1, getChannelData: () => pulse },
    { bits: 32 },
  )
  return 'data:audio/wav;base64,' + Buffer.from(await source.arrayBuffer()).toString('base64')
}
const audio = await signal(48000, 12000)
click.clips = [{ id: 'pulse', name: 'Pulse', start: 0, duration: 1, audio, notes: [] }]

// One audio clip + 16,383 empty MIDI regions = exactly the current limit.
song.tracks = [
  click,
  ...Array.from({ length: 8 }, (_, i) => ({
    ...makeTrack('piano', i + 1),
    clips: Array.from({ length: i === 7 ? 2047 : 2048 }, (_, j) => ({
      id: 'z' + i + '-' + j,
      name: 'B',
      start: j * 0.25,
      duration: 0.25,
      notes: [],
    })),
  })),
]
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const page = await browser.newPage({ viewport: { width: 1460, height: 910 } })
page.setDefaultTimeout(60000)
try {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto((process.env.STUDIO_URL || 'http://127.0.0.1:3000') + '/?studio')
  const btn = (name: string) => page.getByRole('button', { name, exact: true }).first()
  await btn('Save or share').waitFor()
  await page
    .locator('input[type=file][accept*=".forma"]')
    .setInputFiles({
      name: 'Clips.forma',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(song)),
    })
  const region = page.locator('.region').first()
  // The starter song has a "Pulse" region of its own, so wait for the opened song's tracks.
  await page.locator('.track').nth(song.tracks.length - 1).waitFor()
  await page.locator('.region', { hasText: 'Pulse' }).first().waitFor()
  assert.equal(await page.locator('.region').count(), 16384)
  await region.dblclick()
  await page.getByRole('button', { name: 'More editors' }).click()
  await page.getByRole('button', { name: 'Flex', exact: true }).click()
  const wave = page.locator('.flex-wave')
  await wave.waitFor()
  await page
    .locator('.flex-setup label')
    .filter({ hasText: 'Normalize' })
    .locator('input:enabled')
    .waitFor({ state: 'attached' })
  await wave.click({ modifiers: ['Shift'] })
  const marker = page.locator('.flex-pin')
  await marker.waitFor()
  const at = await marker.getAttribute('style')
  await btn('Apply timing').click({ timeout: 7000 })
  await page.locator('.toast', { hasText: '16,384 clips' }).waitFor()
  assert.equal(await marker.count(), 1)
  assert.equal(await marker.getAttribute('style'), at)
  assert.ok(await btn('Apply timing').isEnabled())
  assert.equal(await page.locator('.region').count(), 16384)
  assert.deepEqual(errors, [])
  console.log('PASS · Applying Flex in a full arrangement keeps the timing marker editable.')
} finally {
  await browser.close()
}
