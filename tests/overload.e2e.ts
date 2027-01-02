import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { chromium } from 'playwright-core'

// Report dropouts on cue. Music must answer with lighter voices for the rest of
// the pass, unplug finished ones, and start the next pass at full quality.
// This covers playback through Web Audio nodes, for browsers where the voice
// engine can't start.
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
try {
  const page = await browser.newPage()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(10000)
  // tsx wraps named functions in a helper that the page doesn't have.
  await page.addInitScript('globalThis.__name ??= (fn) => fn')
  await page.addInitScript(() => {
    Object.defineProperty(BaseAudioContext.prototype, 'audioWorklet', { get: () => undefined })
    const probe = { underruns: 0, layers: 0, plugged: 0, oversample: [] as WaveShaperNode[] }
    Object.assign(window, { probe })
    Object.defineProperty(AudioContext.prototype, 'playbackStats', {
      get: () => ({ underrunEvents: probe.underruns }),
    })
    const base = BaseAudioContext.prototype
    const osc = base.createOscillator
    base.createOscillator = function () {
      probe.layers++
      return osc.call(this)
    }
    const shaper = base.createWaveShaper
    base.createWaveShaper = function () {
      const node = shaper.call(this)
      probe.oversample.push(node)
      return node
    }
    // Every synth voice ends in one envelope that is unplugged once.
    const off = AudioNode.prototype.disconnect
    AudioNode.prototype.disconnect = function (this: AudioNode, ...args: []) {
      if (this instanceof GainNode && !args.length) probe.plugged++
      return off.apply(this, args)
    }
  })
  const button = (name: string) => page.getByRole('button', { name, exact: true }).first()
  await page.goto((process.env.STUDIO_URL || 'http://127.0.0.1:3000') + '/?studio')
  await button('Save or share').waitFor()
  const song = JSON.parse(readFileSync('Candy-Circuit.forma', 'utf8'))
  const chords = song.tracks.find((t: { name: string }) => t.name === 'Chords')
  chords.clips = [
    {
      id: 'steady',
      name: 'Steady',
      start: 0,
      duration: 64,
      notes: Array.from({ length: 128 }, (_, i) => ({
        id: 'n' + i,
        start: i / 2,
        duration: 0.25,
        pitch: 60,
        velocity: 0.8,
      })),
    },
  ]
  song.tracks = [{ ...chords, fx: undefined, drive: 0.3 }]
  song.loopStart = 0
  song.loopEnd = 64
  await page.locator('input[type=file][accept*=".forma"]').setInputFiles({
    name: 'Overload.forma',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(song)),
  })
  await button('Mute Chords').waitFor()
  type Probe = { underruns: number; layers: number; plugged: number; oversample: WaveShaperNode[] }
  const read = () =>
    page.evaluate(() => {
      const { layers, plugged, oversample } = (window as unknown as { probe: Probe }).probe
      return { layers, plugged, drive: oversample.filter((s) => s.oversample === '2x').length }
    })
  const over = async (ms: number) => {
    const a = await read()
    await page.waitForTimeout(ms)
    const b = await read()
    return { layers: b.layers - a.layers, plugged: b.plugged - a.plugged, drive: b.drive }
  }
  await button('Play (Space)').click()
  await button('Pause (Space)').waitFor()
  await page.waitForTimeout(2000)
  const full = await over(2000)
  await page.evaluate(() => ((window as unknown as { probe: Probe }).probe.underruns += 40))
  await page.waitForTimeout(1500)
  const lean = await over(2000)
  await button('Stop and rewind').click()
  await button('Play (Space)').click()
  await page.waitForTimeout(2000)
  const again = await over(2000)
  await button('Stop and rewind').click()
  console.table({ full, lean, again })
  assert.ok(full.layers > 20 && full.plugged >= 7, 'Finished voices must leave the graph')
  assert.ok(lean.layers < full.layers * 0.6, 'Voices must get lighter after dropouts')
  assert.ok(lean.layers > 5 && lean.plugged >= 7, 'Every note must still play')
  assert.ok(lean.drive < full.drive, 'Drive must stop oversampling')
  assert.ok(again.layers > full.layers * 0.8 && again.drive === full.drive, 'The next pass is full quality')
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
