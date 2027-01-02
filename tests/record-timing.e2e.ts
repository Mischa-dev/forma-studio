import { strict as assert } from 'node:assert'
import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { readProject } from '../src/media'
import { blank, makeTrack } from '../src/music'
import { masterWav } from '../src/mastering'

// The microphone here hears the computer's own speakers 90 ms late, as a real one
// does. A take has to land on the beat it was played to all the same.
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
})
const url = process.env.STUDIO_URL || 'http://127.0.0.1:3000'
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
page.setDefaultTimeout(15000)
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
await page.addInitScript(() => {
  const tees = new WeakMap<BaseAudioContext, GainNode>()
  const connect = AudioNode.prototype.connect as (...a: unknown[]) => unknown
  let heard: MediaStream | undefined
  Reflect.set(AudioNode.prototype, 'connect', function (this: AudioNode, to: AudioNode, ...rest: unknown[]) {
    if (to === this.context.destination && this.context instanceof AudioContext) {
      let tee = tees.get(this.context)
      if (!tee) {
        const ctx = this.context
        tee = ctx.createGain()
        const room = ctx.createDelay(1),
          out = ctx.createMediaStreamDestination()
        room.delayTime.value = 0.09
        connect.call(tee, room)
        // Only the first input of this interface has a microphone in it.
        const split = ctx.createChannelMerger(2)
        room.channelCount = 1
        room.channelCountMode = 'explicit'
        connect.call(room, split, 0, 0)
        connect.call(split, out)
        tees.set(ctx, tee)
        heard = out.stream
      }
      connect.call(this, tee)
    }
    return connect.call(this, to, ...rest)
  })
  navigator.mediaDevices.getUserMedia = async () => heard!.clone()
})
const btn = (name: string) => page.getByRole('button', { name, exact: true }).first()
const save = async () => {
  const [file] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Control+Shift+s')])
  return readProject(await readFile(await file.path(), 'utf8'))
}
try {
  const rate = 48000,
    pulse = new Float32Array(rate * 4)
  // One tick on every beat at 120 BPM, a little inside the clip.
  const ticks = [0.5, 1, 1.5, 2, 2.5, 3, 3.5]
  for (const t of ticks) for (let i = 0; i < 24; i++) pulse[t * rate + i] = 0.6 * Math.cos(i * 0.6) * (1 - i / 24)
  const wav = await masterWav(
    { length: pulse.length, sampleRate: rate, numberOfChannels: 1, getChannelData: () => pulse },
    { bits: 32 },
  )
  const song = blank()
  const click = makeTrack('audio'),
    voice = makeTrack('audio', 1)
  click.name = 'Pulse'
  voice.name = 'Lead Vocal'
  click.clips = [
    {
      id: 'pulse',
      name: 'Pulse',
      start: 0,
      duration: 8,
      audio: 'data:audio/wav;base64,' + Buffer.from(await wav.arrayBuffer()).toString('base64'),
      notes: [],
    },
  ]
  song.tracks = [click, voice]
  song.masterMode = 'clean'
  await page.goto(url + '/?studio')
  await btn('Save or share').waitFor()
  await page.locator('input[type=file][accept*=".forma"]').setInputFiles({
    name: 'Timing.forma',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(song)),
  })
  await page.locator('.region', { hasText: 'Pulse' }).first().waitFor()
  await btn('Record (R)').click()
  const choose = page.getByRole('button', { name: 'Choose and test an input' })
  await choose.or(page.getByRole('button', { name: 'Measure' })).first().waitFor()
  if (await choose.isVisible()) await choose.click()
  await page.getByRole('button', { name: 'Measure' }).click()
  await page.getByText(/^Measured/).waitFor({ timeout: 20000 })
  const delay = +(await page.getByLabel('Delay').inputValue())
  console.log('measured', delay, 'ms')
  assert.ok(delay >= 90 && delay < 250, 'Measured ' + delay)
  await page.keyboard.press('Escape')

  // Chrome can hand over a microphone up to one 10 ms block apart each time it opens.
  // An armed track records at once, with no window in between.
  await page.getByRole('button', { name: 'Arm Lead Vocal for recording' }).click()
  for (const take of [1, 2]) {
    await btn('Record (R)').click()
    await btn('Stop recording').waitFor()
    assert.equal(await page.getByRole('dialog').count(), 0)
    await page.waitForTimeout(3200)
    await btn('Stop recording').click()
    await page.locator('.region', { hasText: 'Lead Vocal take ' + take }).first().waitFor()
    await btn('Stop and rewind').click()
  }
  const made = await save()
  const takes = made.tracks.flatMap((t) => t.clips).filter((c) => c.name.startsWith('Lead Vocal take'))
  assert.deepEqual(takes.map((c) => [c.name, c.start]), [
    ['Lead Vocal take 1', 0],
    ['Lead Vocal take 2', 0],
  ])
  for (const c of takes) {
    assert.match(c.audio!, /^data:audio\/flac;/)
    const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', '-', '-ar', '48000', '-f', 'f32le', '-'], {
      input: Buffer.from(c.audio!.split(',')[1], 'base64'),
      maxBuffer: 1e8,
    })
    const side = (k: number) => Float32Array.from({ length: raw.length / 8 }, (_, i) => raw.readFloatLE(i * 8 + k * 4))
    const left = side(0)
    // The side with nothing in it is left out.
    assert.deepEqual(left, side(1))
    for (const t of ticks.slice(0, 5)) {
      let at = 0,
        most = 0
      for (let i = Math.round((t - 0.2) * 48000); i < (t + 0.2) * 48000; i++)
        if (Math.abs(left[i]) > most) {
          most = Math.abs(left[i])
          at = i
        }
      const off = (at / 48000 - t) * 1000
      if (t === 1) console.log(c.name, 'is', off.toFixed(2), 'ms from the beat')
      assert.ok(most > 0.05, 'Nothing was heard at ' + t + ' s')
      assert.ok(Math.abs(off) < 12, 'The beat at ' + t + ' s is ' + off.toFixed(1) + ' ms off')
    }
  }
  assert.deepEqual(errors, [])
  console.log('PASS · Armed recording, names, input sides and measured timing')
} catch (e) {
  await page.screenshot({ path: '/tmp/record-timing-fail.png' })
  throw e
} finally {
  await browser.close()
}
