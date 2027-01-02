import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { makeTrack } from '../src/music'
import { instrument, sample } from './performanceFixture'

// Left: retriggered sampler. Right: consecutive audio regions. Both must keep
// sounding when the UI thread is busy, including across a repeat boundary.
const song = instrument(false)
const sampler = song.tracks[0]
const clips = makeTrack('audio', 1)
clips.name = 'Regions'
clips.pan = 1
const tone = sample(440)
const steps = Array.from({ length: 16 }, (_, i) => i / 4)
song.loopEnd = sampler.clips[0].duration = 4
sampler.clips[0].notes = steps.map((start, i) => ({
  id: 'note' + i,
  start,
  duration: 0.25,
  velocity: 0.8,
  pitch: 60,
}))
clips.clips = steps.map((start, i) => ({
  id: 'audio' + i,
  start,
  duration: 0.25,
  audio: tone.audio,
  name: 'Tone',
  notes: [],
}))
song.tracks.push(clips)

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
try {
  const page = await browser.newPage()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(10000)
  const button = (name: string) => page.getByRole('button', { name, exact: true }).first()
  await page.goto((process.env.STUDIO_URL || 'http://127.0.0.1:3000') + '/?studio')
  await button('Save or share').waitFor()
  await page.locator('input[type=file][accept*=".forma"]').setInputFiles({
    name: 'Continuity.forma',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(song)),
  })
  await button('Mute Regions').waitFor()
  assert.equal(await button('Loop playback').getAttribute('aria-pressed'), 'true')
  const output = await page.evaluateHandle(() => {
    const tap = { node: undefined as AudioNode | undefined }
    const connect = AudioNode.prototype.connect
    AudioNode.prototype.connect = function (this: AudioNode, dest: AudioNode, ...args: number[]) {
      if (dest === this.context.destination && this.context instanceof AudioContext) {
        tap.node = this
        AudioNode.prototype.connect = connect
      }
      return Reflect.apply(connect, this, [dest, ...args])
    } as typeof connect
    return tap
  })
  await button('Play (Space)').click()
  await button('Pause (Space)').waitFor()
  const meter = await output.evaluateHandle(async ({ node }) => {
    if (!node || document.hidden) throw Error('Expected live foreground playback')
    const ctx = node.context
    // Observe the actual master output in parallel. A page timer or analyser
    // polled by the UI would also be stalled during the interval under test.
    const code = `registerProcessor('continuity', class extends AudioWorkletProcessor {
      process([input]) {
        const peaks = [0, 0]
        for (let c = 0; c < 2; c++)
          for (const v of input[c] || []) peaks[c] = Math.max(peaks[c], Math.abs(v))
        this.port.postMessage([currentTime, ...peaks])
        return true
      }
    })`
    const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }))
    await ctx.audioWorklet.addModule(url)
    URL.revokeObjectURL(url)
    const probe = new AudioWorkletNode(ctx, 'continuity')
    const levels: number[][] = []
    probe.port.onmessage = (e) => levels.push(e.data)
    node.connect(probe).connect(ctx.destination)
    return { levels, ctx }
  })
  // A 2s loop starts with Play. First measure the unblocked control,
  // then stall the UI through its first wrap. Keep the audio thread free.
  await page.waitForTimeout(1400)
  const stats = await meter.evaluate(async ({ levels, ctx }) => {
    const before = ctx.currentTime
    const end = performance.now() + 1050
    while (performance.now() < end) {}
    const after = ctx.currentTime
    await new Promise((resolve) => setTimeout(resolve, 450))
    const quantum = levels[1][0] - levels[0][0]
    return [1, 2].map((c) => {
      let first = 0,
        last = 0,
        control = 0,
        maxGap = 0
      for (const row of levels) {
        if (row[c] < 0.005) continue
        first ||= row[0]
        // Exclude one normal render quantum from the silent interval.
        const gap = last ? Math.round((row[0] - last - quantum) * 1000) : 0
        if (row[0] < before) control = Math.max(control, gap)
        else maxGap = Math.max(maxGap, gap)
        last = row[0]
      }
      return {
        channel: c === 1 ? 'sampler' : 'regions',
        controlMs: control,
        gapMs: maxGap,
        first,
        last,
        before,
        after,
      }
    })
  })
  console.table(stats)
  await button('Stop and rewind').click()
  await button('Play (Space)').waitFor()
  const stop = await meter.evaluate(({ ctx }) => ctx.currentTime)
  await page.waitForTimeout(1450)
  const stopped = await meter.evaluate(
    ({ levels }, stop) =>
      levels.at(-1)![0] > stop + 1.25 &&
      levels.every(([t, l, r]) => t < stop + 0.1 || (l < 0.005 && r < 0.005)),
    stop,
  )
  assert.ok(stopped, 'Stop must silence queued voices across the whole reserve')
  for (const s of stats) {
    assert.ok(s.after - s.before > 0.9 && s.before - s.first > 1 && s.last > s.after + 0.2)
    assert.ok(s.controlMs < 30 && s.gapMs < 30, s.channel + ' gap in ms: ' + s.gapMs)
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
