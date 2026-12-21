import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { existsSync, readFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { blank } from '../src/music'
import { applyDelta, projectDelta } from '../src/delta'
import { validateProject } from '../src/validate'
import { laneName } from '../src/automation'
import { channelsFor } from '../src/rides/moves'
import { loadSound } from '../src/assistant'
import { presets } from '../src/packs'
import { designSynth } from '../src/sdk/design'
import { Singer, type Note } from '../src/monk/dsp'
import { monkPatch, settings, singing, voiceSchema, vowelAt, type Config } from '../src/monk/schema'
import { voices } from '../src/monk/presets'
import { engineFor } from '../src/orbit/output'
import { init } from '../src/orbit/presets'
import { active, synthPatch } from '../src/orbit/schema'

const rate = 48000
function track(name = 'Jamyang') {
  const t = blank().tracks[0]
  return { ...t, ...monkPatch(t, voices.find((v) => v.preset.monk.name === name)!.preset) }
}
const note = (id: number, pitch: number, at: number, gate: number, velocity = 0.8): Note => ({
  id,
  pitch,
  at,
  gate,
  velocity,
  elapsed: 0,
})
type Setup = { vowel?: number; vibrato?: number; block?: number; sr?: number; from?: number }
function render(s: Singer, frames: number, { vowel = 0.5, vibrato = 0, block = 128, from = 0 }: Setup = {}) {
  const out = [new Float32Array(frames), new Float32Array(frames)]
  const c = { macroX: Float32Array.of(vowel), macroY: Float32Array.of(vibrato), bend: Float32Array.of(0) }
  for (let i = 0; i < frames; i += block)
    s.render(
      out.map((ch) => ch.subarray(i, i + block)),
      from + i,
      c,
    )
  return out
}
const rms = (x: Float32Array, a = 0, b = x.length) =>
  Math.sqrt(x.subarray(a, b).reduce((sum, n) => sum + n * n, 0) / (b - a))
/** Written pitch, an octave above the sound, from the spacing of the voice's pulses. Their energy is used, as
 * the vowel resonances are often stronger than the fundamental itself. */
function pitchOf(input: Float32Array, at: number) {
  const x = input.slice(at, at + 7700)
  let env = 0
  x.forEach((v, i) => (x[i] = env += 0.03 * (v * v - env)))
  const mean = x.reduce((sum, v) => sum + v, 0) / x.length
  x.forEach((v, i) => (x[i] = v - mean))
  const match = Array.from({ length: 700 }, (_, k) => {
    let sum = 0
    if (k >= 90) for (let i = 100; i < 7000; i++) sum += x[i] * x[i + k]
    return sum
  })
  const best = Math.max(...match)
  const first = match.findIndex((v, k) => v > best * 0.85 && v >= match[k - 1] && v >= match[k + 1])
  const near = match.slice(0, Math.round(first * 1.12))
  const lag = near.indexOf(Math.max(...near))
  return 81 + 12 * Math.log2(rate / lag / 440)
}

test('the ported voice matches the original C engine', () => {
  const raw = readFileSync(new URL('./fixtures/monk-reference.i16', import.meta.url))
  const expected = new Int16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length))
  const config: Config = {
    monk: {
      name: 'Reference',
      octave: 0,
      size: 0.6,
      glide: 0.3,
      breath: 0.7,
      vibratoRate: 0.6,
      voices: 4,
      detune: 15,
      variety: 0.3,
      width: 0,
      echo: 0.5,
      echoTime: 0.5,
      level: 1,
    },
    attack: 0.1,
    decay: 0,
    sustain: 1,
    release: 0.3,
    detune: 0,
  }
  const s = new Singer(22050, { config }, [note(1, 48, 0, 7000, 1), note(2, 55, 6000, 8000, 1)])
  const out = render(s, expected.length / 2, { vowel: 0.7, vibrato: 0.5 })
  let error = 0,
    power = 0
  for (let i = 0; i < expected.length; i++) {
    const y = expected[i] / 32767
    error += (out[i % 2][i >> 1] - y) ** 2
    power += y * y
  }
  assert.ok(power > 10)
  const db = 10 * Math.log10(error / power)
  assert.ok(db < -45, 'difference ' + db.toFixed(1) + ' dB')
})

test('every voice sings, fades out completely and does not clip', () => {
  const heard = new Set<string>()
  for (const { preset } of voices) {
    const t = { ...track(), ...voiceSchema.parse(preset) }
    const s = new Singer(rate, { config: settings(t) }, [note(1, 57, 100, 48000)])
    const [l, r] = render(s, rate * 14, { vowel: preset.macroX, vibrato: preset.macroY })
    const name = preset.monk.name,
      level = rms(l, 24000, 48000)
    assert.ok(l.subarray(0, 100).every((x) => x === 0))
    assert.ok(level > 0.015 && level < 0.3, name + ' ' + level)
    assert.ok(Math.max(...[l, r].map((x) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0))) < 1, name)
    assert.equal(rms(l, rate * 13), 0, name + ' never went quiet')
    heard.add(level.toFixed(6))
  }
  assert.equal(heard.size, voices.length)
})

test('notes land on their sample and pitch whatever the block size', () => {
  const t = track('Little Sopranos')
  const make = () =>
    new Singer(rate, { config: settings(t) }, [
      note(1, 60, 777, 9001),
      note(2, 64, 9778, 9000),
      note(3, 64, 18778, 9000),
    ])
  const a = render(make(), 40000)
  const b = render(make(), 40000, { block: 1000 })
  assert.ok(a.every((ch, i) => ch.every((x, j) => Math.abs(x - b[i][j]) < 0.005)))
  const solo = track()
  solo.monk = { ...solo.monk!, glide: 0 }
  for (const pitch of [52, 57, 69]) {
    const [x] = render(new Singer(rate, { config: settings(solo) }, [note(1, pitch, 0, 48000)]), 48000)
    assert.ok(Math.abs(pitchOf(x, 20000) - pitch) < 0.35, pitch + ' sang ' + pitchOf(x, 20000))
  }
})

test('touching notes slide, separate notes start fresh and repeats take a breath', () => {
  const t = track()
  const config = settings({ ...t, monk: { ...t.monk!, glide: 1 } })
  const sing = (...notes: Note[]) => render(new Singer(rate, { config }, notes), 72000)[0]
  const joined = sing(note(1, 52, 0, 24000), note(2, 64, 24000, 40000))
  const middle = pitchOf(joined, 40000)
  assert.ok(middle > 53.5 && middle < 62, 'slides through ' + middle)
  const apart = sing(note(1, 52, 0, 20000), note(2, 64, 24000, 40000))
  assert.ok(Math.abs(pitchOf(apart, 30000) - 64) < 0.4, 'sang ' + pitchOf(apart, 30000))
  const repeat = sing(note(1, 60, 0, 24000), note(2, 60, 24000, 40000))
  assert.ok(rms(repeat, 23700, 23950) < rms(repeat, 12000, 20000) * 0.25)
})

test('releasing the newest key returns to the one still held', () => {
  const t = track()
  const s = new Singer(rate, { config: settings({ ...t, monk: { ...t.monk!, glide: 0 } }) })
  s.note(note(1, 53, 0, 1e7))
  s.note(note(2, 62, 4800, 1e7))
  assert.ok(Math.abs(pitchOf(render(s, 24000)[0], 12000) - 62) < 0.4)
  s.release(2, 24000)
  assert.ok(Math.abs(pitchOf(render(s, 24000, { from: 24000 })[0], 12000) - 53) < 0.4)
  s.release(1, 48000)
  assert.equal(rms(render(s, 48000, { from: 48000 })[0], 24000), 0)
  assert.equal(s.playing, 0)
})

test('velocity changes the level, silent notes are ignored and a live loop stays bounded', () => {
  const config = settings(track())
  const level = (velocity: number) =>
    rms(render(new Singer(rate, { config }, [note(1, 57, 0, 24000, velocity)]), 24000)[0])
  assert.ok(level(0.4) < level(0.8) * 0.6)
  assert.equal(level(0), 0)
  const s = new Singer(rate, { config })
  let most = 0
  for (let i = 0; i < 1000; i++) {
    s.note(note(i, 50 + (i % 12), i * 256 + 512, 200))
    render(s, 256, { from: i * 256 })
    most = Math.max(most, s.queued)
  }
  assert.ok(most <= 140, 'kept ' + most)
  assert.ok(s.playing <= 2)
})

test('resuming inside a held note keeps its envelope and pitch', () => {
  const config = settings(track('Monastery'))
  const s = new Singer(rate, { config }, [{ ...note(1, 45, 0, 48000), elapsed: 48000 }])
  const [x] = render(s, 24000, { vowel: 0.445 })
  assert.ok(rms(x, 1000, 5000) > rms(x, 15000, 24000) * 0.5)
})

test('songs keep the voice, merge knob edits and never play two synths at once', () => {
  const p = blank(),
    t = (p.tracks[0] = track('Stone Chapel'))
  assert.deepEqual(validateProject(p), p)
  assert.equal(engineFor(t), 'monk')
  assert.equal(laneName('macroX', t), 'Vowel')
  assert.ok(channelsFor(t).includes('macroX'))
  const a = structuredClone(p),
    b = structuredClone(p)
  a.tracks[0].monk!.breath = 0.91
  b.tracks[0].monk!.voices = 3
  const next = validateProject(applyDelta(b, projectDelta(p, a)))
  assert.equal(next.tracks[0].monk!.breath, 0.91)
  assert.equal(next.tracks[0].monk!.voices, 3)
  assert.throws(() => validateProject({ ...p, tracks: [{ ...t, monk: { ...t.monk!, voices: 40 } }] }))

  const orbit = { ...t, ...synthPatch(t, init) }
  assert.ok(active(orbit) && !singing(orbit))
  const back = { ...orbit, ...monkPatch(orbit, voices[0].preset) }
  assert.ok(singing(back) && !back.orbit)
  assert.equal(engineFor({ ...t, ...designSynth(t, { name: 'New' }) }), 'orbit')
  const others = presets.filter((x) => x.pack !== 'MonkSynth')
  const id = { trackId: t.id }
  for (const sound of [others[0], others.find((x) => x.pack === 'Orbit')!]) {
    const changed = loadSound(p, id, 0, 'preset', sound.id).project!.tracks[0]
    assert.equal(singing(changed), undefined, sound.name)
  }
  const monk = presets.find((x) => x.name === 'Rabten')!
  assert.ok(singing(loadSound(p, id, 0, 'preset', monk.id).project!.tracks[0]))
  assert.deepEqual([0, 0.25, 0.5, 0.75, 1].map(vowelAt), ['Oo', 'Oh', 'Ah', 'Ay', 'Ee'])
})

const executablePath = process.env.CHROMIUM_PATH || '/usr/bin/chromium'
test(
  'a real AudioWorklet sings live and exports vowel automation',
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
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto(new URL('src/model.ts', server.resolvedUrls!.local[0]).href)
    const result = await page.evaluate(async () => {
      const { engine } = await import('/src/audio.ts')
      const { blank } = await import('/src/music.ts')
      const { voices } = await import('/src/monk/presets.ts')
      const { monkPatch } = await import('/src/monk/schema.ts')
      const { synthPatch } = await import('/src/orbit/schema.ts')
      const { init } = await import('/src/orbit/presets.ts')
      const p = blank(),
        t = p.tracks[0]
      Object.assign(t, monkPatch(t, voices[3].preset), { reverb: 0, delay: 0 })
      t.monk = { ...t.monk!, breath: 0 }
      p.masterMode = 'clean'
      t.clips = [
        {
          id: 'c',
          name: 'Song',
          start: 0,
          duration: 8,
          notes: [{ id: 'n', pitch: 50, start: 0, duration: 6, velocity: 0.8 }],
        },
      ]
      t.curves = {
        macroX: [
          { beat: 0, value: 0 },
          { beat: 2.9, value: 0 },
          { beat: 3, value: 1 },
        ],
      }
      const blob = await engine.render(p, { rate: 48000 })
      const pcm = new Int16Array(await blob.arrayBuffer(), 44).filter((_, k) => !(k % 2))
      const beat = (48000 * 60) / p.bpm
      // Opening from "oo" to "ee" moves energy from below 1 kHz to above it.
      const [oo, ee] = [1, 4].map((at) => {
        const from = Math.round(beat * at)
        let low = 0,
          high = 0,
          sum = 0
        for (let i = from; i < from + 24000; i++) {
          low += 0.12 * (pcm[i] - low)
          high += (pcm[i] - low) ** 2
          sum += pcm[i] ** 2
        }
        return { ratio: high / sum, sum }
      })
      const tail = Math.max(...pcm.slice(Math.round(beat * 6.6), Math.round(beat * 7)).map(Math.abs))
      engine.update(p, false, false)
      await engine.ready(p)
      engine.noteOn(t, 57, 0.9)
      await new Promise((r) => setTimeout(r, 250))
      const live = engine.level(t.id)
      engine.control(t, 'macroX', 0.7)
      engine.noteOff(t.id, 57)
      // Swapping synths on a sounding track replaces the processor.
      const swapped = { ...t, ...synthPatch(t, init) }
      const q = { ...p, tracks: [swapped] }
      await engine.load(q)
      engine.update(q, false, false)
      await new Promise((r) => setTimeout(r, 900))
      engine.noteOn(swapped, 57, 0.9)
      await new Promise((r) => setTimeout(r, 250))
      const orbit = engine.level(t.id)
      engine.noteOff(t.id, 57)
      return { oo, ee, tail, live, orbit }
    })
    assert.deepEqual(errors, [])
    assert.ok(result.oo.sum > 1e8 && result.ee.sum > 1e8, JSON.stringify(result))
    assert.ok(result.ee.ratio > result.oo.ratio * 1.25, JSON.stringify(result))
    assert.ok(result.tail <= 2 && result.live > 0.01 && result.orbit > 0.01, JSON.stringify(result))
  },
)
