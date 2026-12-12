import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { chromium } from 'playwright-core'
import { existsSync } from 'node:fs'
import { createServer } from 'vite'
import { type Project } from '../src/model'
import { blank, makeTrack } from '../src/music'
import { validateProject } from '../src/validate'
import { applyDelta, projectDelta } from '../src/delta'
import {
  createBus,
  removeBus,
  sendLevel,
  routing,
  defaultBands,
  bandPreset,
  duckSettings,
} from '../src/routing'

function example() {
  const p = blank(),
    a = makeTrack('bass'),
    b = makeTrack('drums', 1)
  p.tracks = [a, b]
  const group = createBus(p, 'group')
  p.buses = [group]
  const aux = createBus(p, 'aux')
  p.buses.push(aux)
  a.output = group.id
  a.sends = sendLevel(a, aux.id, 0.62)
  a.duck = duckSettings(b.id)
  p.eq = defaultBands()
  return { p, a, b, group, aux }
}
test('Group, track and return solos are independent. Removing a bus leaves unassigned tracks playable.', () => {
  const { p, a, b, group, aux } = example()
  assert.deepEqual(validateProject(p), p)
  group.solo = true
  let result = routing(p)
  assert.equal(result.get(a.id)?.dry, true)
  assert.equal(result.get(b.id)?.dry, false)
  assert.ok(result.get(a.id)?.returns.has(aux.id))
  group.solo = false
  aux.solo = true
  result = routing(p)
  assert.equal(result.get(a.id)?.dry, false)
  assert.ok(result.get(a.id)?.returns.has(aux.id))
  group.mute = true
  assert.equal(routing(p).get(a.id)?.returns.size, 0)
  const cleaned = removeBus(removeBus(p, group.id), aux.id)
  assert.equal(cleaned.tracks[0].output, undefined)
  assert.equal(cleaned.tracks[0].sends?.length, 0)
  assert.equal(routing(cleaned).get(a.id)?.dry, true)
  assert.equal(validateProject({ ...p, tracks: [a] }).tracks[0].duck, undefined)
  for (const k of ['Vocal presence', 'Warm bass', 'Telephone'] as const)
    validateProject({ ...p, eq: bandPreset(k) })
})
test('Co-editing preserves separate bus faders, EQ bands, send levels and insert moves', () => {
  const { p } = example()
  const a = structuredClone(p),
    b = structuredClone(p)
  a.buses![1].volume = 0.5
  a.buses![1].fx![0].mix = 0.4
  a.eq![1].gain = 6
  a.tracks[0].sends![0].level = 0.35
  b.buses![1].pan = -0.25
  b.eq![3].q = 3.5
  b.buses![1].fx![0].bypass = true
  b.tracks[0].sends![0].pre = true
  const merged = validateProject(applyDelta(b, projectDelta(p, a)))
  assert.equal(merged.buses![1].fx![0].bypass, true)
  assert.equal(merged.buses![1].fx![0].mix, 0.4)
  assert.equal(merged.buses![1].volume, 0.5)
  assert.equal(merged.buses![1].pan, -0.25)
  assert.equal(merged.eq![3].q, 3.5)
  assert.equal(merged.eq![1].gain, 6)
  assert.equal(merged.tracks[0].sends![0].level, 0.35)
  assert.equal(merged.tracks[0].sends![0].pre, true)
})
const executablePath = process.env.CHROMIUM_PATH || '/usr/bin/chromium'
test(
  'Web Audio prints bus gain, wet-only sends, channel EQ, panning curves and sidechain ducking into stereo PCM',
  { skip: existsSync(executablePath) ? false : 'Set CHROMIUM_PATH to run audio tests' },
  async (t) => {
    const server = await createServer({
      configFile: false,
      logLevel: 'error',
      optimizeDeps: { noDiscovery: true },
      server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
    })
    t.after(() => server.close())
    await server.listen()
    const browser = await chromium.launch({ executablePath })
    t.after(() => browser.close())
    const page = await browser.newPage()
    await page.goto(new URL('src/model.ts', server.resolvedUrls!.local[0]).href)
    await page.addScriptTag({ content: 'globalThis.__name=(v)=>v' })
    const data = await page.evaluate(async () => {
      const { engine } = await import('/src/audio.ts')
      const { blank, makeTrack } = await import('/src/music.ts')
      const { createBus, sendLevel, duckSettings } = await import('/src/routing.ts')
      const p = blank()
      p.loopStart = 0
      p.loopEnd = 3
      p.bpm = 120
      p.master = 1
      const tone = makeTrack('lead')
      const override = {
        wave: 'sine',
        detune: 0,
        sustain: 1,
        reverb: 0,
        delay: 0,
        drive: 0,
        volume: 0.35,
        pan: 0,
        attack: 0.001,
      }
      tone.clips = [
        {
          id: 'tone',
          name: 'Test',
          notes: [{ id: 'a', start: 0, pitch: 69, velocity: 0.7, duration: 3 }],
          start: 0,
          duration: 3,
        },
      ]
      Object.assign(tone, override)
      p.tracks = [tone]
      async function measure(project) {
        const wav = await engine.render(project, { fixed: true, bits: 32 })
        const buffer = new Float32Array(await wav.slice(58).arrayBuffer())
        const level = (time, ch = 0) => {
          let sum = 0
          for (let i = 0; i < 4410; i++) sum += buffer[(Math.round(time * 44100) + i) * 2 + ch] ** 2
          return Math.sqrt(sum / 4410)
        }
        return [level(0.17), level(0.64), level(1.27), level(0.17, 1), level(1.27, 1)]
      }
      const base = await measure(p)
      const group = createBus(p, 'group')
      group.volume = 0.3
      tone.output = group.id
      p.buses = [group]
      const quiet = await measure(p)
      group.volume = 1
      group.eq = [{ type: 'peaking', freq: 440, gain: -18, q: 1, off: false, id: 'peak' }]
      const dipped = await measure(p)
      group.eq = []
      const aux = createBus(p, 'aux', 'compressor')
      aux.solo = true
      tone.sends = sendLevel(tone, aux.id, 0.5, true)
      tone.volume = 0
      p.buses.push(aux)
      const send = await measure(p)
      tone.sends[0].pre = false
      const after = await measure(p)
      p.buses = [group]
      tone.volume = 0.35
      tone.curves = {
        pan: [
          { beat: 0, value: 0 },
          { beat: 0.8, value: 0 },
          { beat: 2, value: 1 },
          { beat: 3, value: 1 },
        ],
      }
      const pan = await measure(p)
      tone.curves = undefined
      const key = {
        ...tone,
        id: 'key',
        output: undefined,
        volume: 0,
        clips: [{ ...tone.clips[0], start: 0.8, duration: 1 }],
      }
      p.tracks.push(key)
      tone.duck = { ...duckSettings(key.id), threshold: -48, attack: 1, release: 40, ratio: 14, depth: 1 }
      const duck = await measure(p)
      const { stems } = await import('/src/stems.ts')
      const { unzipSync } = await import('/node_modules/fflate/esm/browser.js')
      const unzip = async (options) =>
        Object.values(unzipSync(new Uint8Array(await (await stems(p, () => {}, options)).arrayBuffer())))
      p.masterMode = 'clean'
      key.mute = true
      key.sends = []
      tone.delay = 0.1
      tone.reverb = 0.16
      group.volume = 0.71
      aux.solo = false
      p.buses.push(aux)
      const opts = { mode: 'groups', rate: 48000, bits: 32, fixed: true }
      const groupPrints = await unzip(opts)
      const master = new Float32Array(await (await engine.render(p, opts)).slice(58).arrayBuffer())
      const aligned = groupPrints.map((w) => new Float32Array(w.slice(58).buffer))
      let difference = 0
      for (let i = 0; i < master.length; i++) {
        const sum = aligned.reduce((out, channel) => out + channel[i], 0)
        difference = Math.max(difference, Math.abs(master[i] - sum))
      }
      const files = await unzip({ bits: 32, rate: 48000 })
      const padding = files.map((w) => {
        const h = new DataView(w.buffer, w.byteOffset, w.byteLength)
        return [
          w.length,
          h.getUint32(4, true) + 8,
          h.getUint32(46, true) * 8 + 58,
          h.getUint32(54, true) + 58,
          h.getUint32(24, true),
        ]
      })
      const tracks = new Float32Array(files[0].slice(58).buffer)
      const sources = await unzip({ bits: 32, include: [tone.id], mode: 'sources', fixed: true, rate: 48000 })
      const raw = new Float32Array(sources[0].slice(58).buffer)
      function rms(buf, t) {
        let power = 0
        for (let k = 0; k < 4800; k++) power += buf[(Math.round(48000 * t) + k) * 2] ** 2
        return Math.sqrt(power / 4800)
      }
      return {
        base,
        quiet,
        dipped,
        send,
        after,
        pan,
        duck,
        stems: {
          count: groupPrints.length,
          frames: master.length / 2,
          padding,
          difference,
          keyed: rms(tracks, 0.62) / rms(tracks, 0.12),
          neutral: rms(raw, 0.62) / rms(raw, 0.12),
        },
      }
    })
    const { base, quiet, dipped, send, after, pan, duck } = data
    const parts = data.stems
    assert.equal(parts.count, 3)
    assert.equal(parts.frames, 72000)
    assert.ok(
      parts.difference < 1e-5,
      'Group and return prints should recombine to the clean master: ' + JSON.stringify(parts),
    )
    assert.ok(parts.keyed < 0.35 && parts.neutral > 0.9)
    for (const padding of parts.padding) {
      assert.equal(padding.at(-1), 48000)
      for (const size of padding.slice(0, 4)) assert.equal(size, parts.padding[0][0])
    }
    assert.ok(base[0] > 0.001)
    assert.ok(quiet[0] > 0.24 * base[0] && quiet[0] < 0.36 * base[0])
    assert.ok(dipped[0] < base[0] * 0.19)
    assert.ok(send[0] > 0.001 && after[0] < 0.000001)
    assert.ok(pan[3] < pan[0] * 0.04 && pan[2] < pan[4] * 0.04)
    assert.ok(
      duck[0] > 0.95 * base[0] && duck[1] < base[1] * 0.25 && duck[2] > base[2] * 0.7,
      JSON.stringify(data),
    )
  },
)
