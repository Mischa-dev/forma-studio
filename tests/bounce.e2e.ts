import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { unzipSync } from 'fflate'
import * as Tone from '@tonejs/midi'
import { readProject } from '../src/media'
import { blank, makeTrack } from '../src/music'
import { masterWav } from '../src/mastering'

const { Midi } = (Reflect.get(Tone, 'default') as typeof Tone | undefined) ?? Tone

const song = blank()
song.name = 'Session check'
const click = makeTrack('audio'),
  melody = makeTrack('piano', 1)
click.name = 'Pulse'
melody.name = 'Keys'
click.volume = 1
melody.delay = melody.reverb = 0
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
click.clips = [{ id: 'pulse', name: 'Pulse', start: 7.5, duration: 1, audio, notes: [] }]
melody.clips = [
  {
    id: 'keys',
    name: 'Keys',
    start: 8,
    duration: 4,
    notes: [{ id: 'bar-three', start: 0, pitch: 60, velocity: 0.75, duration: 1 }],
  },
]
song.tracks = [click, melody]
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const url = process.env.STUDIO_URL || 'http://127.0.0.1:3000'
const page = await browser.newPage()
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
const btn = (name: string) => page.getByRole('button', { name, exact: true }).first()
page.setDefaultTimeout(11000)

const input = page.locator('input[type=file][accept*=".forma"]')
async function open(project: typeof song) {
  await input.setInputFiles({
    name: 'Check.forma',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(project)),
  })
  await page.locator('.region', { hasText: project.tracks[0].clips[0].name }).first().waitFor()
}
async function dump(name: string, rate = 48000, fixed = false, target = '0') {
  await btn('Save or share').click()
  const panel = page.getByRole('dialog')
  await page.getByLabel('WAV depth').selectOption('32')
  await page.getByLabel('Sample rate').selectOption(String(rate))
  await page.getByLabel('Range', { exact: true }).selectOption(fixed ? '1' : '0')
  await page.getByLabel('Loudness', { exact: true }).selectOption(target)
  let save = panel.locator('button', { hasText: name }).first()
  if (name === 'WAV stems') {
    await save.click()
    await panel.getByText(/before master effects/).waitFor()
    save = btn('Export 2 stems · ZIP')
  }
  const [file] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), save.click()])
  return readFile(await file.path())
}

function stats(bytes: Uint8Array, rate = 48000) {
  const wave = Buffer.from(bytes)
  assert.equal(wave.toString('ascii', 0, 4), 'RIFF')
  assert.equal(wave.readUInt16LE(20), 3)
  assert.equal(wave.readUInt32LE(24), rate)
  assert.equal(wave.readUInt16LE(22), 2)
  assert.equal(wave.readUInt16LE(34), 32)
  const n = wave.readUInt32LE(46)
  assert.equal(n * 8, wave.length - 58)
  let peak = 0,
    first = -1
  for (let i = 0; i < n; i++) {
    const level = Math.max(Math.abs(wave.readFloatLE(58 + i * 8)), Math.abs(wave.readFloatLE(62 + i * 8)))
    peak = Math.max(peak, level)
    if (level > 0 && first === -1) first = i
  }
  return { first, peak, n }
}

try {
  await page.goto(url + '/?studio')
  await btn('Save or share').waitFor()
  await open(song)
  const portable = readProject((await dump('Forma project')).toString('utf8'))
  assert.equal(portable.tracks[0].clips[0].audio, audio)
  assert.deepEqual(portable.tracks[1].clips[0].notes, melody.clips[0].notes)
  const midifile = await dump('MIDI file')
  const mid = new Midi(midifile)
  const notes = mid.tracks.flatMap((t) => t.notes)
  assert.equal(notes.length, 1)
  assert.equal(notes[0].ticks, 8 * mid.header.ppq)
  assert.equal(notes[0].time, 4)
  assert.equal(mid.header.tempos[0].bpm, 120)
  assert.deepEqual(mid.header.timeSignatures[0].timeSignature, [4, 4])
  const ref = stats(await dump('Stereo WAV'))
  const stems = unzipSync(await dump('WAV stems'))
  const pulse = stats(stems['01 Pulse.wav'])
  const keys = stats(stems['02 Keys.wav'])
  assert.equal(keys.n, pulse.n)
  assert.equal(pulse.first, 192000)
  assert.ok(keys.first >= 192000 && keys.first <= 192002, 'Piano envelope must begin on the same beat')
  assert.equal(ref.first, pulse.first, 'Studio master moved the first pulse away from bar three')
  // A stereo loudness target must not rescale the pre-master files.
  const normalized = unzipSync(await dump('WAV stems', 48000, false, '-14'))
  assert.deepEqual(normalized['01 Pulse.wav'], stems['01 Pulse.wav'])
  assert.ok(Math.abs(stats(normalized['02 Keys.wav']).peak - keys.peak) < 1e-5)
  await btn('File menu').click()
  await btn('New project').click()
  await page.getByLabel('Name', { exact: true }).fill('Reopen')
  await btn('Create project').click()
  await page.locator('.region').first().waitFor({ state: 'detached' })
  await input.setInputFiles({ name: 'Reopened.mid', mimeType: 'audio/midi', buffer: midifile })
  await page.locator('.pr-note').first().click()
  await page.keyboard.press('ArrowUp')
  const changed = readProject((await dump('Forma project')).toString('utf8'))
  const cue = changed.tracks.flatMap((t) => t.clips).find((c) => c.notes.length)!
  assert.equal(cue.notes[0].pitch, 61)
  assert.equal(cue.start + cue.notes[0].start, 8)
  // The final three milliseconds previously vanished in a fixed-length print.
  for (const rate of [44100, 48000]) {
    const left = Math.round(rate * 0.003)
    const last = await signal(rate, rate / 2 - left)
    for (const masterMode of ['clean', 'studio'] as const) {
      const name = masterMode + ' ' + rate
      const tail = { ...click.clips[0], name, start: 7, audio: last }
      await open({ ...song, masterMode, loopEnd: 8, tracks: [{ ...click, clips: [tail] }] })
      const statsOut = stats(await dump('Stereo WAV', rate, true), rate)
      assert.equal(statsOut.n, 4 * rate, name + ' length')
      assert.equal(statsOut.first, 4 * rate - left, name + ' lost or moved the final pulse')
    }
  }
  assert.deepEqual(errors, [])
  console.log('PASS · Editable MIDI, aligned 48 kHz stems and mix, preserved 44.1 and 48 kHz loop ends.')
} finally {
  await browser.close()
}
