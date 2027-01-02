import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Compressor, Limiter, lookahead, reduction } from '../src/dynamicsDsp'
import { adjustFx, fxLatency, fxTypes, hasExact, insertDelay, makeFx, makeFxPreset, fxPresets } from '../src/fx'
import { fxSchema } from '../src/fxSchema'
import { editEffect } from '../src/assistant'

const rate = 48000
const db = (v: number) => 20 * Math.log10(v)
const amp = (v: number) => 10 ** (v / 20)
type Unit = { process(i: Float32Array[], o: Float32Array[], set: never): void }
function through(unit: Unit, set: object, input: Float32Array[]) {
  const out = input.map((c) => new Float32Array(c.length))
  for (let i = 0; i + 128 <= input[0].length; i += 128)
    unit.process(
      input.map((c) => c.subarray(i, i + 128)),
      out.map((c) => c.subarray(i, i + 128)),
      set as never,
    )
  return out
}
const wave = (seconds: number, fn: (t: number, i: number) => number) =>
  Float32Array.from({ length: Math.floor((seconds * rate) / 128) * 128 }, (_, i) => fn(i / rate, i))
const top = (d: Float32Array, from = 0, to = d.length) => {
  let v = 0
  for (let i = from; i < to; i++) v = Math.max(v, Math.abs(d[i]))
  return v
}
/** The highest point of the wave itself, found sixteen times between each pair of samples. */
function truePeak(d: Float32Array) {
  const half = 32
  let best = top(d)
  for (let p = 1; p < 16; p++) {
    const row = Array.from({ length: half * 2 }, (_, i) => {
      const x = i - half + 1 - p / 16
      return (Math.sin(Math.PI * x) / (Math.PI * x)) * (0.5 + 0.5 * Math.cos((Math.PI * x) / half))
    })
    for (let n = 0; n + row.length <= d.length; n++) {
      let v = 0
      for (let i = 0; i < row.length; i++) v += row[i] * d[n + i]
      best = Math.max(best, Math.abs(v))
    }
  }
  return best
}

test('The compressor takes off what its threshold and ratio say', () => {
  for (const freq of [50, 200, 1000, 7000])
    for (const [threshold, ratio] of [[-18, 4], [-30, 2], [-12, 20], [-40, 8]])
      for (const level of [-50, -24, -12, -3, 0]) {
        const set = { threshold, ratio, attack: 0.012, release: 0.17 }
        const [out] = through(new Compressor(rate), set, [wave(1.5, (t) => amp(level) * Math.sin(2 * Math.PI * freq * t))])
        const got = db(top(out, rate)) - level,
          want = level > threshold ? (threshold - level) * (1 - 1 / ratio) : 0
        // The curve is rounded off for 2 dB each side of the threshold.
        const near = Math.abs(level - threshold) < 2 ? 0.51 : 0.15
        assert.ok(Math.abs(got - want) < near, [freq, threshold, ratio, level, got, want].join(' '))
      }
  assert.equal(reduction(-30, -18, 4), 0)
})

test('The compressor leaves quiet sound untouched, and takes the time it says', () => {
  const quiet = wave(0.5, (t) => 0.05 * Math.sin(2 * Math.PI * 331 * t))
  const set = { threshold: -20, ratio: 4, attack: 0.03, release: 0.2 }
  assert.deepEqual(through(new Compressor(rate), set, [quiet])[0], quiet)
  // A steady level, so the gain can be read from every sample.
  const step = wave(2, (t) => (t < 0.5 || t >= 1 ? 0.01 : 1))
  const [out] = through(new Compressor(rate), set, [step])
  const taken = (t: number) => -db(out[Math.round(t * rate)] / step[Math.round(t * rate)])
  const most = 15
  assert.ok(Math.abs(taken(0.53) / most - 0.632) < 0.01, 'attack ' + taken(0.53))
  assert.ok(Math.abs(taken(0.999) - most) < 0.05)
  const back = taken(1.2 + 0.0125)
  assert.ok(Math.abs(back / most - 0.368) < 0.01, 'release ' + back)
})

test('Both sides are turned down together', () => {
  const loud = wave(0.5, (t) => Math.sin(2 * Math.PI * 200 * t)),
    soft = loud.map((v) => v * 0.1)
  for (const [unit, set] of [
    [new Compressor(rate), { threshold: -20, ratio: 8, attack: 0.001, release: 0.1 }],
    [new Limiter(rate), { ceiling: -12, release: 0.1 }],
  ] as const) {
    const [l, r] = through(unit, set, [loud, soft])
    for (let i = 9000; i < l.length; i += 97) assert.ok(Math.abs(r[i] - l[i] * 0.1) < 1e-5)
  }
})

test('The limiter never passes its ceiling, even between samples', () => {
  let seed = 5
  const noise = () => (seed = (Math.imul(seed, 1664525) + 1013904223) | 0) / 2147483648
  const sounds: Record<string, Float32Array> = {
    // Every sample of this lands either side of a peak 3 dB higher.
    between: wave(0.3, (_, i) => 1.4 * Math.sin((Math.PI / 2) * i + Math.PI / 4)),
    high: wave(0.3, (t) => 2 * Math.sin(2 * Math.PI * 15001 * t)),
    higher: wave(0.3, (t) => 2 * Math.sin(2 * Math.PI * 19993 * t)),
    noise: wave(0.3, () => 2 * noise()),
    clicks: wave(0.3, (_, i) => (i % 3111 < 2 ? 4 : 0.2 * noise())),
    drums: wave(0.5, (t) => 3 * Math.exp(-(t % 0.12) * 40) * Math.sin(2 * Math.PI * 60 * (t % 0.12)) + 0.5 * noise() * Math.exp(-(t % 0.06) * 90)),
    bass: wave(0.5, (t) => 2 * Math.sin(2 * Math.PI * 41 * t)),
  }
  for (const [name, sound] of Object.entries(sounds))
    for (const ceiling of [-1, -9])
      for (const release of [0.008, 0.17]) {
        const [out] = through(new Limiter(rate), { ceiling, release }, [sound])
        const peak = db(truePeak(out))
        assert.ok(peak <= ceiling, name + ' reached ' + peak.toFixed(2) + ' of ' + ceiling)
        assert.ok(peak > ceiling - 1, name + ' was held too low: ' + peak.toFixed(2))
      }
})

test('One broken sample does not silence what follows', () => {
  for (const bad of [NaN, Infinity, -Infinity])
    for (const [unit, set, late] of [
      [new Compressor(rate), { threshold: -20, ratio: 4, attack: 0.01, release: 0.05 }, 0],
      [new Limiter(rate), { ceiling: -1, release: 0.05 }, lookahead(rate)],
    ] as const) {
      const input = wave(1, (t, i) => (i === 5000 ? bad : 0.05 * Math.sin(2 * Math.PI * 300 * t)))
      const [out] = through(unit, set, [input])
      assert.ok(out.every(Number.isFinite))
      assert.deepEqual(out.subarray(40000 + late), input.subarray(40000, input.length - late))
    }
})

test('The limiter is exact and only late below its ceiling', () => {
  for (const r of [44100, 48000, 96000]) {
    const sound = wave(0.2, (t) => 0.2 * Math.sin(2 * Math.PI * 500 * t))
    const [out] = through(new Limiter(r), { ceiling: -1, release: 0.1 }, [sound])
    const late = lookahead(r)
    assert.equal(late, insertDelay(makeFx('limiter'), r))
    assert.deepEqual(out.subarray(late), sound.subarray(0, sound.length - late))
  }
})

test('New compressors and limiters follow their settings. Earlier ones keep their sound', () => {
  for (const type of fxTypes) {
    assert.equal(makeFx(type).exact, hasExact(type) ? true : undefined, type)
    const made = makeFx(type)
    assert.deepEqual(fxSchema.parse(made), made)
  }
  for (const p of fxPresets) for (const f of makeFxPreset(p.id)) assert.equal(!!f.exact, hasExact(f.type))
  const { exact: _, ...old } = makeFx('compressor')
  assert.deepEqual(fxSchema.parse(old), old, 'a saved effect gains nothing when it opens')
  assert.ok(!('exact' in adjustFx(old, { ratio: 8 })))
  const [changed] = editEffect([old], 'set', { id: old.id, params: { ratio: 8 }, mix: 0.5 })
  assert.deepEqual(changed, { ...old, mix: 0.5, params: { ...old.params, ratio: 8 } })
  assert.equal(editEffect([old], 'insert', { type: 'limiter' })[1].exact, true)
  assert.throws(() => fxSchema.parse({ ...old, exact: false }))
  // The corrected compressor no longer holds a track back.
  assert.equal(fxLatency([makeFx('compressor')], 44100), 0)
  assert.equal(fxLatency([old], 44100), 264)
  assert.equal(fxLatency([makeFx('limiter')], 44100), 264)
})
