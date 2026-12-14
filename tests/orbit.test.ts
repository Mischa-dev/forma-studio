import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { existsSync } from 'node:fs'
import { blank } from '../src/music'
import { applyDelta, projectDelta } from '../src/delta'
import { validateProject } from '../src/validate'
import { active, preset, presetPatch, presetSchema, synthPatch } from '../src/orbit/schema'
import { init, factory, oscillator } from '../src/orbit/presets'
import { analyze, cycleOf, sample, synthesize, tableFor, tables } from '../src/orbit/tables'
import { program } from '../src/orbit/output'
import { Synth, type Control, level, lfoAt } from '../src/orbit/dsp'

function track() {
  const t = blank().tracks[0]
  return { ...t, ...synthPatch(t, init), detune: 0, drive: 0 }
}
function power(x: Float32Array) {
  return Math.sqrt(x.reduce((sum, n) => sum + n * n, 0) / x.length)
}
function freq(x: Float32Array, start = 0, end = x.length, rate = 48000) {
  let count = 0
  for (let n = start + 1; n < end; n++) if (x[n - 1] < 0 && x[n] >= 0) count++
  return (count * rate) / (end - start)
}
const params: Control = {
  macroX: Float32Array.of(0),
  macroY: Float32Array.of(0),
  bend: Float32Array.of(0),
  tempo: Float32Array.of(120),
}
test('Orbit cycles remove DC, preserve phase, and omit octaves above Nyquist', () => {
  const samples = cycleOf(oscillator('Square')),
    data = analyze(samples, 63)
  assert.ok(Math.abs(samples.reduce((s, x) => s + x, 0)) < 0.001)
  assert.ok(Math.abs(data[1].sin) < 0.0001)
  const restored = synthesize(data, 128)
  assert.ok(restored.every((x, i) => Math.abs(x - samples[i]) < 0.09))
  const bank = tables(oscillator('Saw'))
  const tone = tableFor(bank, 12000, 48000)
  const differences = Array.from({ length: 128 }, (_, i) =>
    Math.abs(sample(tone, i / 128) - Math.sin((i * 2 * Math.PI) / 128)),
  )
  assert.ok(Math.max(...differences) < 0.0001)
  assert.ok(tableFor(bank, 110, 48000) !== tone)
})
test('every factory patch produces finite, audible PCM with its own modulation and tone', () => {
  const unique = new Set<string>()
  for (const { preset: p } of factory) {
    const t = { ...track(), ...presetPatch(presetSchema.parse(p)) }
    const o = program(t)
    const a = new Synth(48000, o)
    a.note({ pitch: 60, velocity: 0.9, at: 23, elapsed: 0, gate: 30000, id: 1 })
    const channels = [new Float32Array(30720), new Float32Array(30720)]
    a.render(channels, 0, { ...params, macroX: Float32Array.of(p.macroX), macroY: Float32Array.of(p.macroY) })
    const rms = power(channels[0])
    assert.ok(rms > 0.002 && rms < 0.92, p.orbit.name + ' · ' + rms)
    assert.ok(channels[1].every(Number.isFinite))
    assert.ok(channels[0].slice(0, 23).every((x) => x === 0))
    unique.add(rms.toFixed(6))
  }
  assert.equal(unique.size, factory.length)
  assert.ok(unique.size >= 24)
})
test('Silent attacks cannot trigger an Orbit layer or steal a voice, even at minimum velocity sensitivity', () => {
  const t = track()
  t.orbit = { ...t.orbit!, poly: 1, velocity: 0 }
  const preset = program(t)
  const tone = { pitch: 60, velocity: 0.8, at: 0, elapsed: 0, gate: 20000, id: 1 }
  const silent = { ...tone, pitch: 48, velocity: 0, at: 1024, id: 2 }
  function render(synth: Synth) {
    const out = [new Float32Array(4096), new Float32Array(4096)]
    synth.render(out, 0, params)
    return out
  }
  const expected = render(new Synth(48000, preset, [{ ...tone }]))
  assert.ok(power(expected[0]) > 0.002)
  for (const offline of [false, true]) {
    const notes = [{ ...tone }, { ...silent }]
    const synth = new Synth(48000, preset, offline ? notes : [])
    if (!offline) for (const n of notes) synth.note(n)
    const actual = render(synth)
    assert.ok(
      actual.every((ch, i) => ch.every((sample, j) => sample === expected[i][j])),
      offline ? 'offline' : 'live',
    )
    assert.equal(synth.playing, 1)
  }
})

test('Orbit reclaims played notes even when the next repeat is already queued', () => {
  const patch = program({ ...track(), attack: 0.002, release: 0.01 })
  const step = 512
  const note = (id: number) => ({
    id,
    at: id * step,
    pitch: 60 + (id % 5),
    velocity: 0.8,
    elapsed: 0,
    gate: 48000,
  })
  const queue = [note(0), note(1)]
  const ahead = new Synth(48000, patch, queue)
  const direct = new Synth(48000, patch)
  const render = (s: Synth, frame: number) => {
    const out = [new Float32Array(step), new Float32Array(step)]
    s.render(out, frame, params)
    return out
  }
  let peak = 0
  for (let i = 0; i < 256; i++) {
    const frame = i * step
    ahead.note(note(i + 2))
    peak = Math.max(peak, queue.length)
    direct.note(note(i))
    // Compare both pending and already sounding releases against a queue
    // which drains on every block.
    for (const s of [ahead, direct]) {
      if (i % 2 === 0) {
        s.release(i, frame + step / 2)
        if (i) s.release(i - 1, frame)
      }
    }
    const expected = render(direct, frame)
    assert.ok(power(expected[0]) > 0)
    assert.deepEqual(render(ahead, frame), expected)
  }
  assert.ok(peak <= 64 + 2, 'retained ' + peak + ' entries for three queued notes')
})

test('all notes release, pitch bend moves the oscillator, and voice stealing is bounded', () => {
  const t = track()
  t.orbit = { ...t.orbit!, poly: 4 }
  const a = new Synth(48000, program(t))
  a.note({ pitch: 69, velocity: 1, at: 0, elapsed: 0, gate: 120000, id: 1 })
  const play = (at: number, bend = 0, span = 24000) => {
    const signal = [new Float32Array(span), new Float32Array(span)]
    a.render(signal, at, { ...params, bend: Float32Array.of(bend) })
    return signal[0]
  }
  assert.ok(Math.abs(freq(play(0)) - 440) < 3)
  assert.ok(Math.abs(freq(play(24000, 200)) - 493.88) < 3)
  for (let i = 2; i < 200; i++)
    a.note({ pitch: 49 + (i % 24), velocity: 0.73, at: 48000, elapsed: 0, gate: 240000, id: i })
  assert.ok(power(play(48000, 0, 12)) > 0)
  assert.ok(a.playing <= 12)
  play(48012, 0, 320)
  assert.ok(a.playing <= 4)
  for (let i = 1; i < 200; i++) a.release(i, 48332)
  assert.equal(power(play(48332).slice(-4000)), 0)
  assert.equal(a.playing, 0)
})
test('wavetables travel in projects and knob changes merge independently', () => {
  const p = blank()
  const t = (p.tracks[0] = track())
  t.orbit = { ...t.orbit!, a: { ...oscillator('Custom'), cycle: cycleOf(oscillator('Wire')) } }
  assert.deepEqual(validateProject(p), p)
  const a = structuredClone(p),
    b = structuredClone(p)
  a.tracks[0].orbit!.hz = 3421
  b.tracks[0].orbit!.a.tune = 12
  const change = projectDelta(p, a)
  assert.ok(!JSON.stringify(change).includes('cycle'))
  const next = validateProject(applyDelta(b, change))
  assert.equal(next.tracks[0].orbit!.hz, 3421)
  assert.equal(next.tracks[0].orbit!.a.tune, 12)
  const q = presetSchema.parse(preset(t))
  assert.equal(q.orbit.a.cycle?.length, 128)
  t.orbit.a.cycle!.push(1)
  assert.throws(() => validateProject(p), /orbit/)
  assert.equal(active({ ...t, program: 24 }), undefined)
})
test('ADSR and step modulation observe real gates, release time and phase', () => {
  assert.equal(level(init, init.attack, 1), 1)
  assert.equal(level(init, 2, 1), 0)
  assert.ok(level(init, 0.005, 0.004) < 0.41)
  const l = { ...init.orbit.lfo2, shape: 'Steps' as const }
  for (let i = 0; i < 16; i++) assert.equal(lfoAt(l, 1 + i / 16, 0, 15), l.steps[i])
})
const executablePath = process.env.CHROMIUM_PATH || '/usr/bin/chromium'
test(
  'real AudioWorklet renders changing macro, live controls, pitch and release across offline suspends',
  { skip: !existsSync(executablePath) },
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
      args: ['--autoplay-policy=no-user-gesture-required'],
    })
    t.after(() => browser.close())
    const page = await browser.newPage()
    page.on('pageerror', (e) => console.log(e.message))
    page.on('console', (e) => {
      if (e.type() === 'error') console.log(e.text())
    })
    await page.goto(new URL('src/model.ts', server.resolvedUrls!.local[0]).href)
    const result = await page.evaluate(async () => {
      const { engine } = await import('/src/audio.ts')
      const { blank } = await import('/src/music.ts')
      const { init, oscillator } = await import('/src/orbit/presets.ts')
      const { synthPatch } = await import('/src/orbit/schema.ts')
      const p = blank(),
        t = p.tracks[0]
      Object.assign(t, synthPatch(t, init), {
        sustain: 1,
        detune: 0,
        reverb: 0,
        delay: 0,
        drive: 0,
        release: 0.08,
      })
      Object.assign(t.orbit, { b: oscillator('Sine', 12), filter: 'Bypass' })
      p.masterMode = 'clean'
      t.clips = [
        {
          id: 'single',
          start: 0,
          duration: 9,
          name: 'A4',
          notes: [
            { id: 'note', pitch: 69, start: 0, duration: 4, velocity: 0.8 },
            { id: 'next', pitch: 69, start: 7, duration: 2, velocity: 0.8 },
          ],
        },
      ]
      t.curves = {
        macroX: [
          { beat: 0, value: 0 },
          { beat: 1, value: 0 },
          { beat: 1.1, value: 1 },
          { beat: 2, value: 1 },
          { beat: 2.1, value: 0 },
        ],
        bend: [
          { beat: 0, value: 0.5 },
          { beat: 2, value: 0.5 },
          { beat: 2.2, value: 1 },
          { beat: 3.9, value: 1 },
          { beat: 4, value: 0.5 },
        ],
      }
      // The offline worklet prequeues rather than streaming MIDI messages.
      // Exercise the rack at that entry point, including a filtered note
      // which would otherwise fill the silent gap below.
      t.midiFx = { enabled: true, low: 52, high: 96, transpose: 12, curve: 1.5, floor: 1, ceiling: 127 }
      for (const n of t.clips[0].notes) n.pitch = 57
      t.clips[0].notes.push({ id: 'filtered', pitch: 40, start: 4.5, duration: 2, velocity: 0.9 })
      const blob = await engine.render(p, { rate: 48000 })
      const buffer = new Int16Array(await blob.arrayBuffer(), 44)
      const samples = buffer.filter((_, k) => !(k % 2))
      const [aa, b, c, d] = [0.08, 0.6, 1.33, 3.65].map((from) => {
        const a = Math.round(from * 48000),
          b = a + 16800
        let count = 0
        for (let j = a; j < b; j++) if (samples[j] < 0 && samples[j + 1] >= 0) count++
        return count / 0.35
      })
      const silence = Math.max(...samples.slice(123000, 130000).map(Math.abs))
      engine.update(p, false, false)
      await engine.ready(p)
      engine.noteOn(t, 69, 0.91)
      await new Promise((r) => setTimeout(r, 220))
      const live = engine.level(t.id)
      engine.control(t, 'macroX', 0.4)
      engine.noteOff(t.id, 69)
      return { a: aa, b, c, d, silence, live }
    })
    assert.ok(
      Math.abs(result.a - 440) < 4 &&
        Math.abs(result.b - 880) < 4 &&
        Math.abs(result.c - 493.88) < 4 &&
        Math.abs(result.d - 440) < 4,
      JSON.stringify(result),
    )
    assert.ok(result.silence <= 2 && result.live > 0.01, JSON.stringify(result))
  },
)
