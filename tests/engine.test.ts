import assert from 'node:assert/strict'
import test from 'node:test'
import { existsSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { Bank, Bus, maxVoices, type VoiceData } from '../src/engine/dsp'
import { waveNames, waveTable } from '../src/engine/waves'
import { chip, sameSound, toFreeze } from '../src/freeze'
import { blank, makeTrack } from '../src/music'

const executablePath = process.env.CHROMIUM_PATH || '/usr/bin/chromium'
const rate = 48000
const hold = Float64Array.from([0, 0, 1, 0])
function tone(id: number, at: number, end = rate, level = 0.1): VoiceData {
  return {
    id,
    bus: 1,
    at,
    end,
    bend: true,
    env: hold,
    parts: [
      {
        kind: 'tone',
        wave: 0,
        freq: 440,
        glide: 0,
        glideFrames: 1,
        gain: level,
        decay: 0,
        pan: 0,
        vibrato: 0,
        frames: Infinity,
      },
    ],
  }
}
function bench() {
  const bank = new Bank()
  bank.tables = waveNames.map(waveTable)
  const fleet = new Set<Bus>()
  return { bank, fleet, bus: new Bus(bank, rate, fleet) }
}
function play(bus: Bus, frames: number, from = 0, bend = 0) {
  const out = new Float32Array(frames)
  for (let at = 0; at < frames; at += 128) {
    const block = [new Float32Array(128), new Float32Array(128)]
    bus.render(block, from + at, bend)
    out.set(block[0].subarray(0, Math.min(128, frames - at)), at)
  }
  return out
}
const crossings = (x: Float32Array) => x.reduce((n, v, i) => n + (i && v > 0 && x[i - 1] <= 0 ? 1 : 0), 0)

test('Voices start and stop on their exact sample, bend, and leave nothing behind', () => {
  const { bus } = bench()
  bus.add(tone(1, 1000, 24000))
  const out = play(bus, 48000)
  assert.equal(
    out.findIndex((v) => v !== 0),
    1001,
  ) // A sine's first sample is zero.
  assert.ok(out.subarray(25000).every((v) => v === 0))
  assert.ok(bus.idle)
  bus.add(tone(2, 48000, 48000))
  const hz = crossings(play(bus, 48000, 48000, 1200))
  assert.ok(Math.abs(hz - 880) <= 1, 'Bent to ' + hz)
})
test('Releasing a key glides from the level it had reached', () => {
  const { bus } = bench()
  bus.add(tone(1, 0, rate * 90))
  play(bus, 12800)
  bus.release(1, Float64Array.from([0, 0, 1, 0, 1, 12000, 0.2, 0, 3, 12000, 0, 500]), 16000, 12800)
  const out = play(bus, 6400, 12800)
  let jump = 0
  for (let i = 1; i < out.length; i++) jump = Math.max(jump, Math.abs(out[i] - out[i - 1]))
  assert.ok(jump < 0.1 * ((2 * Math.PI * 440) / rate) * 1.4, 'Jumped by ' + jump)
  assert.ok(bus.idle)
})
test('Replacing waiting notes leaves sounding ones alone', () => {
  const { bus } = bench()
  bus.add(tone(1, 0))
  bus.add(tone(2, 9000))
  bus.add(tone(3, 20000))
  play(bus, 1280)
  bus.drop(9000)
  assert.equal(bus.voices.length, 1)
  play(bus, 30720, 1280)
  assert.equal(bus.voices.length, 1)
})
test('A flood of notes stays within the voice limit by fading the quietest', () => {
  const { bus } = bench()
  for (let i = 0; i < maxVoices * 2; i++) bus.add(tone(i, i * 16, rate * 10))
  play(bus, maxVoices * 2 * 16 + 12800)
  assert.ok(bus.voices.length <= maxVoices + 1, bus.voices.length + ' voices')
})
test('A recording survives mixer moves and is remade after changes to its sound', () => {
  const t = { ...makeTrack('lead', 0), clips: [], frozen: true, curves: { pan: [], cutoff: [] } }
  assert.ok(
    sameSound(t, {
      ...t,
      volume: 0.1,
      pan: 1,
      reverb: 1,
      name: 'New',
      curves: { ...t.curves, pan: [{ beat: 0, value: 1 }] },
    }),
  )
  assert.ok(!sameSound(t, { ...t, cutoff: 500 }))
  assert.ok(!sameSound(t, { ...t, clips: [] }))
  assert.ok(!sameSound(t, { ...t, curves: { ...t.curves, cutoff: [{ beat: 0, value: 1 }] } }))
  const alone = toFreeze({ ...blank(), fx: [], master: 0.2 }, { ...t, mute: true, sends: [] })
  assert.equal(alone.tracks.length, 1)
  assert.equal(alone.tracks[0].mute, false)
  assert.equal(alone.tracks[0].curves?.pan, undefined)
})
test('Recordings drop silence and keep identical channels once', () => {
  const left = new Float32Array(rate * 6),
    right = new Float32Array(rate * 6)
  left.fill(0.1, rate, rate * 2)
  right.fill(0.1, rate, rate * 2)
  left.fill(0.2, rate * 5, rate * 5.5)
  const source = { sampleRate: rate, getChannelData: (ch: number) => [left, right][ch] } as AudioBuffer
  const kept: number[][] = []
  const pieces = chip(source, (channels) => {
    kept.push([channels.length, channels[0].length / rate])
    return {} as AudioBuffer
  })
  assert.deepEqual(kept, [
    [1, 1],
    [2, 0.5],
  ])
  assert.deepEqual(
    pieces.map((p) => p.at),
    [1, 5],
  )
})

test(
  'The voice engine sounds the same as Web Audio nodes for every built-in instrument',
  { skip: !existsSync(executablePath) && 'Set CHROMIUM_PATH for Web Audio tests' },
  async (t) => {
    const vite = await createServer({
      configFile: false,
      logLevel: 'error',
      optimizeDeps: { noDiscovery: true },
      server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
    })
    t.after(() => vite.close())
    await vite.listen()
    const browser = await chromium.launch({ executablePath })
    t.after(() => browser.close())
    const page = await browser.newPage()
    await page.goto(new URL('src/model.ts', vite.resolvedUrls!.local[0]).href)
    await page.addScriptTag({ content: 'globalThis.__name=v=>v' })
    const result = await page.evaluate(async () => {
      const { voice } = await import('/src/synthesis.ts')
      const { prepareVoices, openVoices } = await import('/src/engine/output.ts')
      const { makeTrack } = await import('/src/music.ts')
      const { defaultPad } = await import('/src/drumVoice.ts')
      const { loadInstrument } = await import('/src/instruments.ts')
      const rate = 48000
      type Hit = [pitch: number, velocity: number, at: number, gate: number, elapsed?: number]
      let native = 0
      async function render(engine: boolean, track: any, hits: Hit[]) {
        const ctx = new OfflineAudioContext(2, rate * 2, rate)
        if (track.program !== undefined) await loadInstrument(ctx, track.program)
        const out = ctx.createGain()
        out.connect(ctx.createStereoPanner()).connect(ctx.destination)
        if (engine) {
          await prepareVoices(ctx, true)
          openVoices(out)
          for (const make of ['createOscillator', 'createBufferSource'] as const) {
            const original = ctx[make] as () => any
            Object.assign(ctx, { [make]: () => (native++, original.call(ctx)) })
          }
        }
        for (const [pitch, velocity, at, gate, elapsed] of hits)
          voice(out, track, pitch, velocity, at, gate, elapsed)
        // Let the notes reach the audio thread before it starts.
        await new Promise((r) => setTimeout(r, 50))
        const buffer = await ctx.startRendering()
        return [buffer.getChannelData(0), buffer.getChannelData(1)]
      }
      const phrase: Hit[] = [
        [60, 0.8, 0.1, 0.4],
        [43, 0.5, 0.25, 0.6],
        [84, 1, 0.5, 0.3, 0.2],
      ]
      const hit = (pitch: number): Hit[] => [[pitch, 0.9, 0.1, 0.2]]
      const drums = { ...makeTrack('drums', 0), pads: undefined }
      const cases: [string, any, Hit[]][] = (
        ['lead', 'bass', 'pad', 'pluck', 'piano', 'guitar'] as const
      ).map((kind) => [kind, makeTrack(kind, 0), phrase])
      for (const pitch of [36, 38, 39, 42, 45, 46, 49, 56]) cases.push(['drum ' + pitch, drums, hit(pitch)])
      cases.push([
        'pads',
        { ...drums, pads: [{ ...defaultPad(0), tune: 2, level: 0.8, pan: 0.3, decay: 0.5, choke: 1 }] },
        [...hit(36), [38, 0.9, 0.3, 0.2]],
      ])
      for (const program of [0, 46])
        cases.push(['program ' + program, { ...makeTrack('lead', 0), program }, phrase])
      const differences: [string, number, number][] = []
      for (const [name, track, hits] of cases) {
        const [a, b] = [await render(false, track, hits), await render(true, track, hits)]
        let error = 0,
          power = 0
        for (const ch of [0, 1])
          a[ch].forEach((v, i) => {
            error += (v - b[ch][i]) ** 2
            power += v * v
          })
        differences.push([name, 10 * Math.log10(error / power), 10 * Math.log10(power)])
      }
      return { differences, native }
    })
    assert.equal(result.native, 0, 'The engine must play these without nodes')
    for (const [name, db, power] of result.differences) {
      assert.ok(power > -20, name + ' was silent')
      // A pitch sweep's phase depends on where in a block Web Audio starts it.
      assert.ok(db < -30, name + ' differs by ' + db.toFixed(1) + ' dB')
    }
  },
)
