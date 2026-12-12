import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { repairs, type Repair } from '../src/repair/model'
import { spectrum, plotY } from '../src/repair/spectrum'
import { repairInPlace } from '../src/repair/processor'
import { Transform } from '../src/repair/fft'
const rate = 48000
function patch(change: Partial<Repair> = {}): Repair {
  return {
    id: Math.random().toString(36),
    kind: 'Gain',
    from: 0,
    to: 1,
    channel: 'Stereo',
    low: 0,
    high: 24000,
    amount: -24,
    sensitivity: 0,
    edge: 0,
    ...change,
  }
}
const tone = (n: number, hz: number, amp = 0.15) => amp * Math.sin((n * 2 * Math.PI * hz) / rate)
const samples = (fn: (n: number) => number) => Float32Array.from({ length: rate }, (_, n) => fn(n))
const db = (a: number, b: number) => 20 * Math.log10(a / b)
function level(pcm: Float32Array, hz: number, from = 0.25, to = 0.75) {
  let re = 0,
    im = 0
  const a = Math.round(from * rate),
    b = Math.round(to * rate)
  for (let j = a; j < b; j++) {
    const u = (j * hz * 2 * Math.PI) / rate
    re += pcm[j] * Math.sin(u)
    im += pcm[j] * Math.cos(u)
  }
  return (2 * Math.hypot(re, im)) / (b - a)
}
function peak(x: Float32Array) {
  let p = 0
  for (const v of x) p = Math.max(p, Math.abs(v))
  return p
}
test('FFT inversion and log plot locate the same 1.5 kHz tone', () => {
  const x = samples((k) => tone(k, 1500)),
    f = new Transform(2048)
  f.real.set(x.slice(0, 2048))
  f.fft()
  f.fft(true)
  for (let n = 0; n < 2048; n++) assert.ok(Math.abs(f.real[n] - x[n]) < 1e-10)
  const plot = spectrum([x], rate, 64, 240)
  const column = Array.from({ length: 240 }, (_, k) => plot.power[32 + k * 64])
  const top = column.indexOf(Math.max(...column))
  assert.ok(Math.abs(1 - top / 240 - plotY(1500, 24000)) < 0.01)
})
test('Band gain changes selected frequency and time only. Untouched right channel is bit-identical.', () => {
  const a = samples((k) => tone(k, 400) + tone(k, 1780))
  const b = a.slice()
  const [left, right] = repairInPlace([a.slice(), b.slice()], rate, [
    patch({ from: 0.1, to: 0.9, low: 235, high: 595, channel: 'Left', edge: 10 }),
  ])
  assert.deepEqual(b, right)
  assert.deepEqual(left.slice(0, 4800), a.slice(0, 4800))
  assert.deepEqual(left.slice(43200), a.slice(43200))
  assert.ok(Math.abs(db(level(left, 400), level(a, 400)) + 24) < 0.04)
  assert.ok(Math.abs(db(level(left, 1780), level(a, 1780))) < 0.001)
  const [equal] = repairInPlace([a.slice()], rate, [patch({ kind: 'Gain', low: 35, high: 18000, amount: 0 })])
  assert.ok(peak(equal.map((v, k) => v - a[k])) < 1e-6, 'Hann overlap must be transparent at unity gain')
})
test('Mid and side processing remain complementary, normalization keeps channel ratios', () => {
  const mid = samples((k) => tone(k, 500)),
    side = samples((k) => tone(k, 800))
  const raw = [mid.map((v, k) => v + side[k]), mid.map((v, k) => v - side[k])]
  const result = repairInPlace(raw, rate, [patch({ channel: 'Mid', amount: -96 })])
  assert.ok(level(result[0], 500) < 0.00001)
  assert.ok(Math.abs(level(result[0], 800) - 0.15) < 0.00001)
  assert.ok(
    level(
      result[0].map((v, k) => v + result[1][k]),
      800,
    ) < 1e-7,
  )
  const [l, r] = repairInPlace([mid, mid.map((v) => v * 0.5)], rate, [
    patch({ kind: 'Normalize', amount: -1 }),
  ])
  assert.ok(Math.abs(db(peak(l), 1) + 1) < 0.0001)
  assert.ok(Math.abs(peak(l) / peak(r) - 2) < 0.0001)
})
test('Reduce harmonic mains buzz and repair a click without damaging the continuous signal', () => {
  const a = samples((k) => tone(k, 60) + tone(k, 120) + tone(k, 840))
  const [result] = repairInPlace([a.slice()], rate, [patch({ kind: 'De-hum', sensitivity: 60, amount: 45 })])
  assert.ok(db(level(result, 60, 0.5, 1), 0.15) < -33)
  assert.ok(db(level(result, 120, 0.5, 1), 0.15) < -36)
  assert.ok(db(level(result, 840), 0.15) > -0.1)
  const original = samples((k) => tone(k, 240)),
    clicks = original.slice()
  clicks[20000] = 0.98
  clicks[32000] = -0.97
  const [clean] = repairInPlace([clicks], rate, [patch({ kind: 'De-click', amount: 100, sensitivity: 64 })])
  assert.ok(peak(clean.map((v, n) => v - original[n])) < 0.0002)
})
test('Learned noise print and isolated spectral healing reduce the target while leaving speech-band tone', () => {
  const a = samples((k) => tone(k, 5720, 0.035) + (k > 12000 ? tone(k, 640) : 0))
  const [result] = repairInPlace([a.slice()], rate, [
    patch({ kind: 'Denoise', amount: 19, sensitivity: 7, profile: [0.02, 0.18] }),
  ])
  assert.ok(db(level(result, 5720), 0.035) < -18)
  assert.ok(db(level(result, 640), 0.15) > -0.1)
  const b = samples((k) => tone(k, 800) + (k >= 18000 && k < 30000 ? tone(k, 3150) : 0))
  const [healed] = repairInPlace([b], rate, [
    patch({ kind: 'Heal', amount: 100, from: 0.375, to: 0.625, low: 2640, high: 3650 }),
  ])
  assert.ok(level(healed, 3150, 0.4, 0.6) < 0.001)
  assert.ok(Math.abs(level(healed, 800) - 0.15) < 0.0001)
  assert.equal(repairs.safeParse([patch({ to: -1 })]).success, false)
  assert.equal(repairs.safeParse([patch({ profile: [0.9, 0.2] })]).success, false)
})
