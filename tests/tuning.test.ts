import { strict as assert } from 'node:assert'
import { existsSync } from 'node:fs'
import { test } from 'node:test'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import {
  analyzePitch,
  defaultTuning,
  frequency,
  midiPitch,
  nearestPitch,
  retune,
  tuningPlan,
} from '../src/tuning'
import { tuningSchema } from '../src/tuningSchema'

const rate = 44100
const hard = defaultTuning('C major', true)
const natural = defaultTuning('C major')

// Estimate frequency independently of the processor, using interpolated
// rising zero crossings in the steady portions of each vowel.
function measure(wave: Float32Array, begin: number, end: number) {
  const crossings: number[] = []
  for (let i = Math.ceil(begin * rate); i < end * rate; i++) {
    if (wave[i] > 0 && wave[i - 1] <= 0) crossings.push(i - wave[i] / (wave[i] - wave[i - 1]))
  }
  return midiPitch((rate * (crossings.length - 1)) / (crossings.at(-1)! - crossings[0]))
}

function performance(pitches: number[], vibrato = 0) {
  let phase = 0
  return Float32Array.from({ length: rate * pitches.length }, (_, i) => {
    const t = i / rate
    const pitch = pitches[Math.floor(t)] + Math.sin(2 * Math.PI * t * 5) * vibrato
    phase += (2 * Math.PI * frequency(pitch)) / rate
    const volume = 0.6 - 0.22 * Math.cos(2 * Math.PI * t)
    return volume * (Math.sin(phase) + 0.23 * Math.sin(2 * phase) + 0.11 * Math.sin(3 * phase))
  })
}

test('Scale and tuning data work for sharp, flat, minor and chromatic material', () => {
  assert.equal(defaultTuning('B♭ minor').root, 10)
  assert.equal(defaultTuning('F# major').scale, 'major')
  assert.equal(defaultTuning('C#m').scale, 'minor')
  assert.equal(nearestPitch(63.28, hard), 64)
  assert.equal(nearestPitch(63.28, defaultTuning('C minor')), 63)
  assert.equal(nearestPitch(61.08, { ...hard, scale: 'chromatic' }), 61)
  assert.equal(tuningSchema.safeParse(hard).success, true)
  assert.equal(tuningSchema.safeParse({ ...hard, speed: -1 }).success, false)
  assert.equal(
    tuningSchema.safeParse({ ...hard, overrides: [{ start: 0.3, end: 0.1, pitch: 63 }] }).success,
    false,
  )
})

test('Hard correction removes pitch drift on three joined notes and keeps both channels in sync', () => {
  const input = performance([52.35, 55.58, 59.37])
  const source = input.slice()
  const analysis = analyzePitch(input, rate)
  assert.ok(analysis.confidence[50] > 0.95)
  const [left, right] = retune([input, input.map((v) => -v)], rate, analysis, hard)
  assert.equal(left.length, input.length)
  assert.deepEqual(input, source)
  assert.ok(left.every((x, i) => Math.abs(x + right[i]) < 0.0001))
  for (const [i, pitch] of [52, 55, 59].entries()) {
    const before = measure(input, i + 0.15, i + 0.85),
      after = measure(left, i + 0.15, i + 0.85)
    assert.ok(Math.abs(before - pitch) > 0.3)
    assert.ok(Math.abs(after - pitch) < 0.025, `expected ${pitch}, got ${after}`)
  }
})

test('Natural correction keeps expressive pitch motion. Manual targets apply only to the specified time range', () => {
  const input = performance([60.35, 60.35], 0.22)
  const a = analyzePitch(input, rate)
  const [soft] = retune([input], rate, a, natural)
  const tuned = analyzePitch(soft, rate)
  const tail = tuned.pitch.slice(20, 80)
  assert.ok(Math.max(...tail) - Math.min(...tail) > 0.25)
  assert.ok(Math.abs(measure(soft, 0.2, 0.8) - 60) < 0.14)
  const override = { ...hard, overrides: [{ start: 1, end: 2, pitch: 62 }] }
  const plan = tuningPlan(a, override)
  assert.equal(plan.notes.at(-1)?.manual, true)
  const [manual] = retune([input], rate, a, override)
  assert.ok(Math.abs(measure(manual, 0.2, 0.8) - 60) < 0.035)
  assert.ok(Math.abs(measure(manual, 1.2, 1.8) - 62) < 0.035)
  assert.deepEqual(retune([input], rate, a, { ...hard, enabled: false })[0], input)
  assert.deepEqual(retune([input], rate, a, { ...hard, strength: 0 })[0], input)
})

test('Silence, consonant-like noise and an unvoiced break stay unprocessed', () => {
  const audio = performance([70.7, 65.69])
  audio.fill(0, rate * 0.7, rate * 1.1)
  let x = 123
  for (let i = (rate * 1.1) | 0; i < rate * 1.35; i++) {
    x = (Math.imul(1664525, x) + 1013904223) >>> 0
    audio[i] = 0.15 * (x / 2 ** 32 - 0.5)
  }
  const a = analyzePitch(audio, rate)
  assert.equal(a.pitch.slice(75, 130).some(Boolean), false)
  const [result] = retune([audio], rate, a, hard)
  assert.deepEqual(result.slice(rate * 0.74, rate * 1.31), audio.slice(rate * 0.74, rate * 1.31))
  assert.ok(Math.abs(measure(result, 1.45, 1.85) - 65) < 0.05)
})

const executablePath = process.env.CHROMIUM_PATH || '/usr/bin/chromium'
test(
  'Chromium uses actual tuned PCM for playback, WAV bounce and live AudioWorklet',
  {
    skip: existsSync(executablePath) ? false : 'Set CHROMIUM_PATH for Web Audio tests',
  },
  async (t) => {
    const server = await createServer({
      configFile: false,
      logLevel: 'error',
      optimizeDeps: { noDiscovery: true },
      server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
    })
    t.after(() => server.close())
    await server.listen()
    const browser = await chromium.launch({
      executablePath,
      headless: true,
      args: ['--autoplay-policy=no-user-gesture-required'],
    })
    t.after(() => browser.close())
    const page = await browser.newPage()
    await page.goto(new URL('src/model.ts', server.resolvedUrls!.local[0]).href)
    const result = await page.evaluate(async () => {
      const { defaultTuning } = await import('/src/tuning.ts')
      const { loadClips, lookup } = await import('/src/audioBuffers.ts')
      const { engine } = await import('/src/audio.ts')
      const { blank, makeTrack } = await import('/src/music.ts')
      const rate = 44100
      const toneHz = 449
      const settings = defaultTuning('A major', true)
      const wav = new ArrayBuffer(rate * 2 + 44)
      const data = new DataView(wav)
      for (const [offset, text] of [
        [0, 'RIFF'],
        [8, 'WAVEfmt '],
        [36, 'data'],
      ] as const) {
        for (let i = 0; i < text.length; i++) data.setUint8(offset + i, text.charCodeAt(i))
      }
      data.setUint32(4, wav.byteLength - 8, true)
      data.setUint32(16, 16, true)
      data.setUint16(20, 1, true)
      data.setUint16(22, 1, true)
      data.setUint32(24, rate, true)
      data.setUint32(28, 2 * rate, true)
      data.setUint16(32, 2, true)
      data.setUint16(34, 16, true)
      data.setUint32(40, rate * 2, true)
      const samples = new Int16Array(wav, 44)
      for (let i = 0; i < samples.length; i++)
        samples[i] = Math.sin((i * 2 * Math.PI * toneHz) / rate) * 12000
      const url = await new Promise<string>((resolve) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.readAsDataURL(new Blob([wav], { type: 'audio/wav' }))
      })
      const clip = { id: 'v', name: 'Take 1', audio: url, notes: [], start: 0, duration: 2, tuning: settings }
      const original = { ...clip, start: 2, id: 'bypass', tuning: { ...settings, enabled: false } }
      const project = { ...blank(), tracks: [{ ...makeTrack('audio'), clips: [clip, original] }] }
      const context = new OfflineAudioContext(1, 1, rate)
      const pool = await loadClips(context, project)
      const corrected = lookup(pool, clip, 120).buffer
      const dry = lookup(pool, original, 120).buffer
      const next = await loadClips(context, project)
      const reused = lookup(next, clip, 120).buffer === corrected
      const file = await engine.render(project)
      const mix = await context.decodeAudioData(await file.arrayBuffer())

      // Drive the same worklet as microphone monitoring with a known input.
      const live = new OfflineAudioContext(1, rate, rate)
      const { default: urlWorklet } = await import('/src/pitch.worklet.ts?worker&url')
      await live.audioWorklet.addModule(urlWorklet)
      const processor = new AudioWorkletNode(live, 'forma-pitch')
      processor.port.postMessage(settings)
      const oscillator = live.createOscillator()
      oscillator.frequency.value = toneHz
      oscillator.connect(processor).connect(live.destination)
      oscillator.start(0)
      const feed = await live.startRendering()

      const pitches = [dry, corrected, mix, mix, feed].map((buffer: AudioBuffer, index) => {
        const start = index === 3 ? 1 : 0
        const signal = buffer.getChannelData(0)
        const points = []
        for (let i = (start + 0.25) * rate; i < (start + 0.75) * rate; i++) {
          if (signal[i] > 0 && signal[i - 1] <= 0) points.push(i)
        }
        return (rate * (points.length - 1)) / (points.at(-1)! - points[0])
      })
      return {
        dry: pitches[0],
        wet: pitches[1],
        exported: pitches[2],
        bypassed: pitches[3],
        live: pitches[4],
        reused,
      }
    })
    assert.ok(result.reused)
    for (const hz of [result.dry, result.bypassed])
      assert.ok(Math.abs(hz - 449) < 0.4, JSON.stringify(result))
    for (const hz of [result.wet, result.exported, result.live])
      assert.ok(Math.abs(hz - 440) < 0.4, JSON.stringify(result))
  },
)
