import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import * as Tone from '@tonejs/midi'
import { blank, makeTrack } from '../src/music'
import { defaultMap } from '../src/samplerVoice'
import { button, region, save } from './phraseSession'

const { Midi } = (Reflect.get(Tone, 'default') as typeof Tone | undefined) ?? Tone
const song = blank()
const t = makeTrack('lead')
t.name = 'Chops'
t.sampler = { name: 'Cuts', length: 2, offset: 0, audio: '/loops/drums-0.wav', peaks: [0, 0.85, 0.2, 1] }
t.mapping = { ...defaultMap(), mode: 'slice', cuts: [0.125, 0.5, 0.75], root: 48 }
t.detune = 0
const kit = makeTrack('drums', 1)
kit.name = 'Kit'
song.bpm = 120
song.tracks = [t, kit]

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const url = process.env.STUDIO_URL || 'http://127.0.0.1:3000'
try {
  const errors: string[] = []
  const one = await browser.newPage({ hasTouch: true }),
    two = await browser.newPage()
  for (const p of [one, two]) {
    p.setDefaultTimeout(12000)
    p.on('pageerror', (e) => errors.push(e.message))
  }
  await one.goto(url + '/?studio')
  await button(one, 'Save or share').waitFor()
  const input = one.locator('input[type=file][accept*=".forma"]')
  const bent = structuredClone(song)
  bent.tracks[0].name = 'Bent'
  bent.tracks[0].curves = { bend: [{ beat: 0, value: 0 }] }
  await input.setInputFiles({
    name: 'Bent.forma',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(bent)),
  })
  await button(one, 'Mute Bent').waitFor()
  await one.setViewportSize({ width: 390, height: 844 })
  await one.getByLabel('Editor panel').selectOption('Sampler')
  await button(one, 'Create MIDI from slices at playhead').click()
  await one
    .getByText(/centered pitch bend/)
    .first()
    .waitFor({ state: 'attached' })
  await one.setViewportSize({ width: 1280, height: 820 })
  assert.deepEqual((await save(one)).tracks[0], bent.tracks[0])
  await input.setInputFiles({
    name: 'Sampler.forma',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(song)),
  })
  await button(one, 'Mute Chops').waitFor()
  await button(one, 'Save or share').click()
  await button(one, 'Share with people').click()
  await button(one, 'Start session').click()
  await one.getByText('Live', { exact: true }).waitFor()
  await two.goto(one.url())
  await one.getByText('2 connected').waitFor()
  await button(one, 'Close dialog').click()
  await button(two, 'Mute Chops').waitFor()
  await one.setViewportSize({ width: 390, height: 844 })
  const editor = one.getByLabel('Editor panel')
  const sequence = button(one, 'Create MIDI from slices at playhead')
  await editor.selectOption('Sampler')
  assert.equal(await button(one, 'Slice').getAttribute('aria-pressed'), 'true')
  await sequence.tap()
  await region(two, 'Cuts · Slices').waitFor()
  await one.locator('.pr-note').nth(3).waitFor()
  const songWithCuts = await save(two)
  const [chops] = songWithCuts.tracks
  assert.deepEqual(chops.mapping, t.mapping)
  assert.deepEqual(chops.sampler, t.sampler)
  assert.equal(chops.clips.length, 1)
  assert.equal(chops.clips[0].duration, 4)
  assert.deepEqual(
    chops.clips[0].notes.map((n) => [n.pitch, n.start]),
    [
      [48, 0],
      [49, 0.5],
      [50, 2],
      [51, 3],
    ],
  )

  await editor.selectOption('Sampler')
  await sequence.tap()
  await one
    .getByText(/Move the playhead to an empty part/)
    .first()
    .waitFor({ state: 'attached' })
  assert.deepEqual((await save(one)).tracks, songWithCuts.tracks)
  await button(two, 'Save or share').click()
  const [file] = await Promise.all([
    two.waitForEvent('download'),
    two.getByRole('dialog').locator('button', { hasText: 'MIDI file' }).first().click(),
  ])
  const midi = new Midi(await readFile(await file.path()))
  assert.deepEqual(
    midi.tracks.flatMap((track) => track.notes.map((n) => [n.midi, n.ticks])),
    [
      [48, 0],
      [49, 240],
      [50, 960],
      [51, 1440],
    ],
  )
  // Render this sampler in isolation. Each slice window must contain audio,
  // including the last note, after export by the second musician.
  await button(two, 'Save or share').click()
  await two.getByLabel('WAV depth').selectOption('32')
  await two.getByLabel('Sample rate').selectOption('48000')
  const [wav] = await Promise.all([
    two.waitForEvent('download'),
    two.getByRole('dialog').locator('button', { hasText: 'Stereo WAV' }).first().click(),
  ])
  const bytes = await readFile(await wav.path())
  assert.equal(bytes.readUInt16LE(20), 3)
  assert.equal(bytes.readUInt32LE(24), 48000)
  const frames = [0, 12000, 48000, 72000, 96000]
  for (let i = 1; i < frames.length; i++) {
    let peak = 0
    for (let frame = frames[i - 1]; frame < frames[i]; frame++)
      peak = Math.max(peak, Math.abs(bytes.readFloatLE(58 + frame * 8)))
    assert.ok(peak > 0.001, 'Missing slice ' + i)
  }
  await button(two, 'Mute Kit').click()
  await one.locator('[aria-label="Mute Kit"][aria-pressed=true]').first().waitFor({ state: 'attached' })
  await one.keyboard.press('Control+z')
  await region(two, 'Cuts · Slices').waitFor({ state: 'detached' })
  await two.reload()
  await two.locator('[aria-label="Mute Kit"][aria-pressed=true]').first().waitFor()
  assert.deepEqual((await save(two)).tracks[0], t)
  assert.deepEqual(errors, [])
  console.log(
    'PASS · Phone sampler made four editable notes. Export, collision refusal and Undo with a peer survived reload.',
  )
} finally {
  await browser.close()
}
