import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { readFile } from 'node:fs/promises'
import { zipSync, strToU8 } from 'fflate'
import { blank, item, nano, type Item } from '../src/suite/model'

// A 1000 Hz tone on clips at different speeds. New ones keep it at 1000 Hz, live
// and in the exported movie. One from before still drops to 500 Hz at half speed.
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
  args: ['--autoplay-policy=no-user-gesture-required'],
})
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(15000)
const click = (name: string) => page.getByRole('button', { name, exact: true }).first().click()
/** Cycles a second and the quietest 20 ms, in seconds from `from` to `to`. */
function measure(d: Float32Array | number[], rate: number, from: number, to: number) {
  let n = 0,
    low = 9
  for (let i = Math.round(from * rate); i < to * rate; i++) if (d[i] < 0 && d[i + 1] >= 0) n++
  for (let t = from; t < to - 0.02; t += 0.02) {
    let top = 0
    for (let i = Math.round(t * rate); i < (t + 0.02) * rate; i++) top = Math.max(top, Math.abs(d[i]))
    low = Math.min(low, top)
  }
  return { hz: n / (to - from), low }
}
try {
  const rate = 48000,
    seconds = 20
  const wav = Buffer.alloc(44 + seconds * rate * 2)
  wav.write('RIFF', 0)
  wav.writeUInt32LE(wav.length - 8, 4)
  wav.write('WAVEfmt ', 8)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(rate, 24)
  wav.writeUInt32LE(rate * 2, 28)
  wav.writeUInt16LE(2, 32)
  wav.writeUInt16LE(16, 34)
  wav.write('data', 36)
  wav.writeUInt32LE(seconds * rate * 2, 40)
  for (let i = 0; i < seconds * rate; i++) wav.writeInt16LE(Math.round(12000 * Math.sin((2 * Math.PI * 1000 * i) / rate)), 44 + i * 2)
  const d = blank('video', 160, 90)
  d.name = 'Pitch'
  d.fps = 24
  const id = nano(),
    lane = d.lanes.find((l) => l.type === 'audio')!.id
  d.sources = [{ id, name: 'Tone.wav', mime: 'audio/wav', bytes: wav.length, width: 0, height: 0, duration: seconds, hasAudio: true }]
  const clip = (name: string, start: number, more: Partial<Item>) => item('audio', name, { source: id, lane, start, duration: 2, ...more })
  // The long one crosses the three-second pieces that movies are mixed in.
  d.items = [
    clip('Older', 0, { speed: 0.5 }),
    clip('Half', 2, { speed: 0.5, duration: 8, holdPitch: true }),
    clip('Double', 10, { speed: 2, holdPitch: true }),
    clip('Ramp', 12, { holdPitch: true, ramp: [{ id: nano(), at: 0, speed: 0.5, ease: 'smooth' }, { id: nano(), at: 3, speed: 2, ease: 'smooth' }] }),
  ]
  await page.addInitScript(() => {
    const connect = AudioNode.prototype.connect
    AudioNode.prototype.connect = function (this: AudioNode, to: AudioNode, ...rest: number[]) {
      if (to === this.context.destination && this.context instanceof AudioContext) Object.assign(window, { heard: this })
      return Reflect.apply(connect, this, [to, ...rest])
    } as typeof connect
  })
  await page.goto((process.env.STUDIO_URL || 'http://127.0.0.1:34678') + '/?video&new')
  await click('Create project')
  await page.locator('.suite>input[type=file]').setInputFiles({
    name: 'Pitch.forma.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(zipSync({ 'project.json': strToU8(JSON.stringify(d)), ['media/' + id]: wav }, { level: 0 })),
  })
  const on = (name: string) => page.locator('.vt-clip').filter({ hasText: name }).first()
  await on('Half').waitFor()

  // Played live: the older clip first, then the one that keeps its pitch.
  await page.keyboard.press('Space')
  const live = await page.evaluate(async () => {
    for (let i = 0; i < 100 && !('heard' in window); i++) await new Promise((r) => setTimeout(r, 50))
    const node = (window as unknown as { heard: AudioNode }).heard,
      ctx = node.context
    const meter = new AnalyserNode(ctx, { fftSize: 16384 })
    node.connect(meter)
    const list: { at: number; hz: number }[] = []
    const d = new Float32Array(16384)
    for (let k = 0; k < 22; k++) {
      await new Promise((r) => setTimeout(r, 250))
      meter.getFloatTimeDomainData(d)
      let n = 0
      for (let i = 1; i < d.length; i++) if (d[i - 1] < 0 && d[i] >= 0) n++
      list.push({ at: k / 4, hz: (n * ctx.sampleRate) / d.length })
    }
    return list.map((v) => Math.round(v.hz))
  })
  await page.keyboard.press('Space')
  const near = (v: number, want: number) => Math.abs(v - want) < 12
  const turn = live.findIndex((v) => near(v, 1000))
  assert.ok(live.slice(0, turn).some((v) => near(v, 500)), 'the older clip: ' + live)
  assert.ok(turn > 0 && live.slice(turn, -1).every((v) => near(v, 1000)), 'the newer clip: ' + live)

  // The choice shows on retimed clips, and can be changed either way.
  const keep = page.getByRole('button', { name: 'Keep pitch', exact: true })
  await on('Half').click()
  // A clip of sound opens on its Sound tab.
  await page.getByText('Clip', { exact: true }).first().click()
  await keep.waitFor()
  assert.equal(await keep.getAttribute('aria-pressed'), 'true')
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '.png' })
  await on('Older').click()
  await page.waitForFunction(() => document.querySelector('.s-chip[aria-pressed=false]')?.textContent === 'Keep pitch' || [...document.querySelectorAll('button')].some((b) => b.textContent === 'Keep pitch' && b.getAttribute('aria-pressed') === 'false'))

  await click('Export')
  await click('WebM')
  await page.getByLabel('Frame size', { exact: true }).first().selectOption('Source')
  const [file] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), click('Export WebM')])
  const movie = await readFile(await file.path())
  const out = await page.evaluate(async (s) => {
    const bytes = Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
    const b = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(bytes.buffer)
    return Array.from(b.getChannelData(0), (v) => Math.round(v * 1e5) / 1e5)
  }, movie.toString('base64'))
  const rows = { older: measure(out, rate, 0.2, 1.8), half: measure(out, rate, 2.2, 9.8), double: measure(out, rate, 10.2, 11.8), ramp: measure(out, rate, 12.2, 13.8) }
  console.log(JSON.stringify({ live, rows }))
  assert.ok(near(rows.older.hz, 500))
  for (const k of ['half', 'double', 'ramp'] as const) {
    assert.ok(near(rows[k].hz, 1000), k)
    assert.ok(rows[k].low > rows.older.low * 0.9, k + ' dips')
  }
  assert.deepEqual(errors, [])
  console.log('PASS · speed changes keep pitch live and in movies, and older clips keep their sound')
} catch (e) {
  console.log((await page.locator('body').innerText()).slice(-860))
  throw e
} finally {
  await browser.close()
}
