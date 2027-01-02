import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { chromium, type JSHandle } from 'playwright-core'

// Notes play on the audio thread: no nodes per note, and no gap when the page
// freezes for longer than the old queue. A frozen track plays its recording at
// the same level, follows an edit, and goes back to live playing.
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
  args: ['--autoplay-policy=no-user-gesture-required'],
})
try {
  const page = await browser.newPage()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(15000)
  await page.addInitScript('globalThis.__name ??= (fn) => fn')
  await page.addInitScript(() => {
    const probe = { live: 0, recordings: 0 }
    Object.assign(window, { probe })
    const live = AudioContext.prototype as BaseAudioContext
    const { createOscillator, createBufferSource } = BaseAudioContext.prototype
    live.createOscillator = function () {
      probe.live++
      return createOscillator.call(this)
    }
    live.createBufferSource = function () {
      probe.recordings++
      return createBufferSource.call(this)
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
        duration: 0.5,
        pitch: 60,
        velocity: 0.8,
      })),
    },
  ]
  Object.assign(chords, { reverb: 0, delay: 0, sustain: 0.8 })
  song.tracks = [chords]
  song.loopStart = 0
  song.loopEnd = 64
  await page.locator('input[type=file][accept*=".forma"]').setInputFiles({
    name: 'Engine.forma',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(song)),
  })
  await button('Mute Chords').waitFor()
  const output = await page.evaluateHandle(() => {
    const tap = { node: undefined as AudioNode | undefined }
    const connect = AudioNode.prototype.connect
    AudioNode.prototype.connect = function (this: AudioNode, dest: AudioNode, ...args: number[]) {
      if (dest === this.context.destination && this.context instanceof AudioContext) tap.node = this
      return Reflect.apply(connect, this, [dest, ...args])
    } as typeof connect
    return tap
  })
  type Meter = { blocks: number[][]; ctx: BaseAudioContext }
  await button('Play (Space)').click()
  await button('Pause (Space)').waitFor()
  const meter: JSHandle<Meter> = await output.evaluateHandle(async ({ node }) => {
    const ctx = node!.context
    const code = `registerProcessor('meter', class extends AudioWorkletProcessor {
      process([input]) {
        let sum = 0
        for (const v of input[0] || []) sum += v * v
        this.port.postMessage([currentTime, sum / 128])
        return true
      }
    })`
    const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }))
    await ctx.audioWorklet.addModule(url)
    const probe = new AudioWorkletNode(ctx, 'meter')
    const blocks: number[][] = []
    probe.port.onmessage = (e) => blocks.push(e.data)
    node!.connect(probe).connect(ctx.destination)
    return { blocks, ctx }
  })
  const nodes = () =>
    page.evaluate(() => ({ ...(window as unknown as { probe: { live: number; recordings: number } }).probe }))
  /** Level in dB, and the longest quiet stretch, over the next few seconds. */
  const listen = (ms: number, block = false) =>
    meter.evaluate(
      async ({ blocks, ctx }, { ms, block }) => {
        const from = ctx.currentTime
        if (block) {
          const until = performance.now() + ms
          while (performance.now() < until);
        } else await new Promise((r) => setTimeout(r, ms))
        const to = ctx.currentTime
        await new Promise((r) => setTimeout(r, 200))
        const heard = blocks.filter(([t]) => t >= from && t < to)
        let quiet = 0,
          last = from
        for (const [t, power] of heard)
          if (power > 1e-6) {
            quiet = Math.max(quiet, t - last)
            last = t
          }
        const power = heard.reduce((s, [, p]) => s + p, 0) / heard.length
        return { db: 10 * Math.log10(power), quiet: Math.max(quiet, to - last) }
      },
      { ms, block },
    )

  await page.waitForTimeout(3500)
  const before = await nodes()
  const live = await listen(2500)
  const after = await nodes()
  assert.deepEqual(after, before, 'Notes must not create audio nodes')
  const stalled = await listen(3000, true)
  assert.ok(stalled.quiet < 0.15, 'Music must outlast a three-second stall')

  const freeze = async (name: string) => {
    await button('Chords options').click()
    await page.getByRole('menuitem', { name }).or(page.getByRole('button', { name })).first().click()
  }
  await freeze('Freeze track')
  const badge = button('Unfreeze Chords')
  await badge.waitFor()
  await page.waitForFunction(() => {
    const { probe } = window as unknown as { probe: { recordings: number } }
    return probe.recordings > 0
  })
  await page.waitForTimeout(400)
  const frozen = await listen(2500)
  assert.equal(await badge.getAttribute('data-busy'), 'false')
  const recordings = (await nodes()).recordings
  await page.waitForTimeout(500)

  await badge.click()
  await badge.waitFor({ state: 'detached' })
  await page.waitForTimeout(400)
  const thawed = await listen(2500)
  await button('Stop and rewind').click()
  console.table({ live, stalled, frozen, thawed })
  assert.ok(Math.abs(frozen.db - live.db) < 0.6, 'A frozen track must keep its level')
  assert.ok(Math.abs(thawed.db - live.db) < 0.6, 'Unfreezing must restore the live sound')
  assert.ok(frozen.quiet < 0.15 && recordings >= 1)
  assert.deepEqual(errors, [])
  console.log('PASS · Voice engine, page stall, freeze and unfreeze.')
} finally {
  await browser.close()
}
