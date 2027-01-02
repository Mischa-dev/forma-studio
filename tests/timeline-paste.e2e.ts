import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { blank, makeTrack } from '../src/music'
import { readProject } from '../src/media'
import { type Clip } from '../src/model'
import { sample } from './performanceFixture'

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const hit = (id: string, hz: number, start = 0): Clip => ({
  id: id.replaceAll(' ', '-'),
  name: id,
  start,
  duration: 2,
  notes: [],
  audio: sample(hz).audio,
  sourceBpm: 120,
})
const tune = blank()
tune.name = 'Paste fixtures'
tune.bpm = 120
tune.beats = 4
tune.loopEnd = 16
const lane = (name: string, parts: Clip[], silence = false) => ({
  ...makeTrack('audio'),
  name,
  clips: parts,
  mute: silence,
})
tune.tracks = [
  lane('Hits', [hit('Long hit', 220)]),
  lane('Source', [hit('New hit', 660, 4), hit('Follow hit', 660, 8)], true),
  { ...makeTrack('lead'), name: 'Instrument' },
]
const saved = hit('Long hit', 220)
const sourceData = hit('New hit', 660, 4).audio

function strength(wav: Buffer, hz: number) {
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF')
  const rate = wav.readUInt32LE(24)
  const stride = wav.readUInt16LE(32)
  assert.equal(wav.readUInt16LE(34), 16)
  assert.equal(wav.toString('ascii', 36, 40), 'data')
  let real = 0
  let imag = 0
  const from = Math.round(rate * 0.6)
  const to = Math.round(rate * 0.82)
  for (let i = from; i < to; i++) {
    const value = wav.readInt16LE(44 + i * stride) / 32768
    const phase = (2 * Math.PI * hz * i) / rate
    real += value * Math.cos(phase)
    imag += value * Math.sin(phase)
  }
  return (2 * Math.hypot(real, imag)) / (to - from)
}
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 820 } })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(8000)
  await page.addInitScript(() => {
    const connect = AudioNode.prototype.connect
    AudioNode.prototype.connect = function (this: AudioNode, ...args: unknown[]) {
      if (args[0] instanceof AudioDestinationNode && this.context instanceof AudioContext) {
        const analyzer = this.context.createAnalyser()
        analyzer.fftSize = 4096
        analyzer.smoothingTimeConstant = 0
        Reflect.apply(connect, this, [analyzer])
        Object.assign(window, { pastePlayback: analyzer })
      }
      return Reflect.apply(connect, this, args)
    } as typeof connect
  })
  const button = (name: string) => page.getByRole('button', { name, exact: true }).first()
  const click = (name: string) => button(name).click()
  const region = (name: string) => page.getByRole('button', { name, exact: true })
  const save = async () => {
    const [dl] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Control+Shift+s')])
    return readProject(await readFile(await dl.path(), 'utf8'))
  }
  async function exportMix() {
    await click('Save or share')
    await page.getByLabel('WAV depth').selectOption('16')
    const [dl] = await Promise.all([
      page.waitForEvent('download', { timeout: 60000 }),
      page.locator('button').filter({ hasText: 'Stereo WAV' }).first().click(),
    ])
    return await readFile(await dl.path())
  }
  async function seek(beat: number) {
    const bar = page.locator('.ruler > div').first()
    const rect = (await bar.boundingBox())!
    await page.mouse.click(rect.x + (rect.width * beat) / 4, rect.y + rect.height / 2)
  }
  async function assertPlayback(both: boolean) {
    // Start inside the two-hit window. Sample the real master Web Audio
    // graph in the first quarter-second, before the untrimmed hit would end.
    await seek(1.25)
    await click('Play (Space)')
    await button('Pause (Space)').waitFor()
    await page.waitForFunction((both) => {
      const analyzer = (window as Window & { pastePlayback?: AnalyserNode }).pastePlayback
      if (!analyzer) return false
      const spectrum = new Float32Array(analyzer.frequencyBinCount)
      analyzer.getFloatFrequencyData(spectrum)
      const hzToBin = analyzer.fftSize / analyzer.context.sampleRate
      const first = spectrum[Math.round(220 * hzToBin)]
      const second = spectrum[Math.round(660 * hzToBin)]
      return second > -38 && (both ? first > -38 : first < -65)
    }, both)
    await click('Stop and rewind')
    await seek(1.04)
  }
  await page.goto((process.env.STUDIO_URL || 'http://127.0.0.1:3000') + '/?studio')
  await click('Stop and rewind')
  if ((await button('Metronome').getAttribute('aria-pressed')) === 'true') await click('Metronome')
  assert.equal(readProject(JSON.stringify(tune)).tracks[0].clips[0].name, 'Long hit')
  await page.locator('input[type=file][accept*=".forma"]').setInputFiles({
    name: 'Paste fixtures.forma',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(tune)),
  })
  await region('Hits · Long hit').waitFor()
  await region('Source · New hit').click()
  await page.keyboard.press('Control+c')
  await region('Hits · Long hit').click()
  await seek(1.04)
  await page.keyboard.press('Control+v')
  await region('Hits · New hit').waitFor()
  let p = await save()
  assert.deepEqual(
    p.tracks[0].clips.map((c) => [c.start, c.duration]),
    [
      [0, 1],
      [1, 2],
    ],
  )
  assert.equal(p.tracks[0].clips[0].audio, saved.audio)
  assert.equal(p.tracks[0].clips[1].audio, sourceData)
  const trimMix = await exportMix()
  assert.ok(strength(trimMix, 220) < 0.005, 'the first hit stops at the new hit')
  assert.ok(strength(trimMix, 660) > 0.04, 'the pasted hit is audible')
  await assertPlayback(false)

  await click('Undo (Ctrl / ⌘ Z)')
  p = await save()
  assert.deepEqual(
    p.tracks[0].clips.map((c) => [c.start, c.duration]),
    [[0, 2]],
  )
  await click('Redo (Ctrl / ⌘ Shift Z)')
  await region('Hits · New hit').waitFor()
  await click('Undo (Ctrl / ⌘ Z)')
  await click('Arrange regions')
  await click('Paste with audio overlap')
  p = await save()
  assert.deepEqual(
    p.tracks[0].clips.map((c) => [c.start, c.duration]),
    [
      [0, 2],
      [1, 2],
    ],
  )
  const mix = await exportMix()
  assert.ok(strength(mix, 220) > 0.04 && strength(mix, 660) > 0.04, 'both source tones ring out')
  await assertPlayback(true)
  assert.deepEqual(
    p.tracks[1].clips.map((c) => [c.start, c.duration]),
    [
      [4, 2],
      [8, 2],
    ],
  )

  await region('Source · New hit').click()
  await region('Source · Follow hit').click({ modifiers: ['Shift'] })
  await page.keyboard.press('Control+c')
  await click('Open instrument for Instrument')
  await page.keyboard.press('Control+v')
  await page.getByText('Select an audio track first.', { exact: true }).waitFor()
  assert.deepEqual((await save()).tracks, p.tracks, 'a failed paste does not alter the arrangement')
  await region('Hits · Long hit').click()
  await click('Stop and rewind')
  await page.keyboard.press('Control+v')
  p = await save()
  assert.deepEqual(
    p.tracks[0].clips.map((c) => [c.start, c.duration]).sort((a, b) => a[0] - b[0]),
    [
      [0, 2],
      [1, 2],
      [3, 2],
      [7, 2],
    ],
    'one paste moves both regions to the next common gap',
  )
  await page.waitForTimeout(550)
  await page.reload()
  await region('Hits · Follow hit').waitFor()
  const reopened = await save()
  assert.deepEqual(reopened.tracks[0].clips, p.tracks[0].clips)
  assert.deepEqual(reopened.tracks[1].clips, p.tracks[1].clips)

  const group = {
    ...tune,
    name: 'Group over an authored fade',
    tracks: [
      lane('Hits', [{ ...hit('Authored tail', 220, 1), duration: 8, fadeOut: 3 }]),
      lane(
        'Source',
        [
          { ...hit('First copied hit', 660), duration: 0.5 },
          { ...hit('Second copied hit', 660, 2.5), duration: 0.5 },
        ],
        true,
      ),
    ],
  }
  await page.locator('input[type=file][accept*=".forma"]').setInputFiles({
    name: 'Group over an authored fade.forma',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(group)),
  })
  await region('Source · First copied hit').click()
  await region('Source · Second copied hit').click({ modifiers: ['Shift'] })
  await page.keyboard.press('Control+c')
  await region('Hits · Authored tail').click()
  await seek(4)
  await page.keyboard.press('Control+v')
  await region('Hits · Second copied hit').waitFor()
  const grouped = await save()
  assert.deepEqual(
    grouped.tracks[0].clips.map((c) => [c.start, c.duration]).sort((a, b) => a[0] - b[0]),
    [
      [1, 3],
      [4, 0.5],
      [6.5, 0.5],
    ],
    'the first safe cut removes the later hit’s obstacle without shifting the group',
  )
  assert.equal(grouped.tracks[0].clips[0].audio, group.tracks[0].clips[0].audio)
  assert.deepEqual(grouped.tracks[1].clips, group.tracks[1].clips)
  await click('Undo (Ctrl / ⌘ Z)')
  assert.deepEqual((await save()).tracks[0].clips, group.tracks[0].clips)
  assert.deepEqual(errors, [])
  console.log('timeline paste grid, two-tone live playback and WAV, safe trim, mix, undo and reopen passed')
} finally {
  await browser.close()
}
