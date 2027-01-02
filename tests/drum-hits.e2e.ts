import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import * as Tone from '@tonejs/midi'
import { blank, makeTrack } from '../src/music'
import { masterWav } from '../src/mastering'
import { button, region, save } from './phraseSession'

const { Midi } = (Reflect.get(Tone, 'default') as typeof Tone | undefined) ?? Tone
const rate = 44100
const pulse = new Float32Array(rate * 2.5)
for (const [at, v] of [
  [0.04, 0.75],
  [0.25, 0.98],
  [0.5, 0.18],
  [1, 0.58],
  [1.675, 0.8],
  [2.175, 0.45],
  [2.4, 0.95],
])
  pulse[Math.round(rate * at)] = v
const wav = await masterWav(
  { length: pulse.length, sampleRate: rate, numberOfChannels: 1, getChannelData: () => pulse },
  { bits: 32 },
)
const audio = 'data:audio/wav;base64,' + Buffer.from(await wav.arrayBuffer()).toString('base64')
const source = makeTrack('audio')
source.name = 'Taps'
source.clips = [
  { id: 'take', name: 'Table rhythm', audio, notes: [], sourceBpm: 120, start: 4, duration: 4, offset: 0.25 },
]
const keys = makeTrack('piano', 1)
keys.name = 'Keys'
const song = { ...blank(), tracks: [source, keys] }
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
try {
  const one = await browser.newPage({ hasTouch: true }),
    two = await browser.newPage()
  const errors: string[] = []
  for (const p of [one, two]) {
    p.setDefaultTimeout(10000)
    p.on('pageerror', (e) => errors.push(e.message))
  }
  const open = async () => {
    await region(one, 'Table rhythm').dblclick()
    await one.locator('.tabs button').filter({ hasText: 'Audio' }).click()
    await button(one, 'Hits to MIDI').click()
    await one.getByText('5 detected').waitFor()
  }
  await one.goto((process.env.STUDIO_URL || 'http://127.0.0.1:3000') + '/?studio')
  await button(one, 'Save or share').waitFor()
  await one.locator('input[type=file][accept*=".forma"]').setInputFiles({
    name: 'Taps.forma',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(song)),
  })
  await region(one, 'Table rhythm').waitFor()
  await button(one, 'Save or share').click()
  await button(one, 'Share with people').click()
  await button(one, 'Start session').click()
  await one.getByText('Live', { exact: true }).waitFor()
  await two.goto(one.url())
  await one.getByText('2 connected').waitFor()
  await button(one, 'Close dialog').click()
  await open()
  await button(one, 'Audition drums').click()
  await button(one, 'Stop preview').waitFor()
  assert.deepEqual((await save(two)).tracks, song.tracks)
  await button(one, 'Cancel').click()
  assert.deepEqual((await save(one)).tracks, song.tracks)
  await one.setViewportSize({ width: 320, height: 660 })
  await one.getByLabel('Editor panel').selectOption('Audio')
  if (process.env.TEST_SHOTS) await one.screenshot({ path: '/tmp/forma-hit-dock.png' })
  await button(one, 'Hits to MIDI').tap()
  await one.getByText('5 detected').waitFor()
  await one.getByLabel('Drum pad').selectOption('38')
  await one.getByLabel('Threshold', { exact: true }).fill('40')
  await one.getByText('4 kept').waitFor()
  assert.ok(await one.locator('.s-modal-body').evaluate((e) => e.clientWidth + 1 >= e.scrollWidth))
  if (process.env.TEST_SHOTS) await one.screenshot({ path: '/tmp/forma-hit-panel.png' })
  await button(one, 'Add drum track').tap()
  await region(two, 'Snare hits').waitFor()
  const p = await save(two)
  assert.deepEqual(p.tracks[0], source)
  const c = p.tracks[2].clips[0]
  assert.equal(c.start, 4)
  assert.equal(c.duration, 4)
  assert.equal(c.notes.length, 4)
  assert.ok(c.notes[0].velocity > c.notes[1].velocity)
  await button(two, 'Save or share').click()
  const [file] = await Promise.all([
    two.waitForEvent('download'),
    two.getByRole('dialog').locator('button', { hasText: 'MIDI file' }).first().click(),
  ])
  const midi = new Midi(await readFile(await file.path()))
  const ns = midi.tracks.flatMap((t) => t.notes)
  assert.equal(ns.length, 4)
  const starts = [4, 5.5, 6.85, 7.85]
  for (const [j, n] of ns.entries()) {
    assert.equal(n.midi, 38)
    assert.ok(Math.abs(n.ticks - starts[j] * 480) < 6, 'Timing drift: ' + n.ticks)
  }
  await button(two, 'Mute Keys').click()
  await one.locator('[aria-label="Mute Keys"][aria-pressed=true]').first().waitFor({ state: 'attached' })
  await one.keyboard.press('Control+z')
  await region(two, 'Snare hits').waitFor({ state: 'detached' })
  await two.reload()
  await two.locator('[aria-label="Mute Keys"][aria-pressed=true]').first().waitFor()
  const restored = await save(two)
  assert.equal(restored.tracks.length, 2)
  assert.deepEqual(restored.tracks[0], source)
  // A timing edit from the second musician must invalidate the conversion.
  await one.setViewportSize({ width: 1280, height: 820 })
  await open()
  await region(two, 'Table rhythm').dblclick()
  await button(two, 'Reverse audio').click()
  await one.getByText(/source or tempo changed/).waitFor()
  assert.ok(await button(one, 'Add drum track').isDisabled())
  await button(one, 'Cancel').click()
  assert.equal((await save(two)).tracks[0].clips[0].reverse, true)
  assert.deepEqual(errors, [])
  console.log(
    'PASS · Clip-relative taps, threshold, audition and Cancel, touch, MIDI export, peer-safe Undo, reload. MIDI ticks: ' +
      ns.map((n) => n.ticks),
  )
} finally {
  await browser.close()
}
