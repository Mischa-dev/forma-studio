import assert from 'node:assert/strict'
import { test } from 'node:test'
import { SoundKernel, gain, inDb, soundPresets, type ProcessorConfig } from '../src/video/sound'
import { blank, docSchema } from '../src/suite/model'

const rate = 48000
const sample = (f: number, level = 1, n = rate) =>
  Float32Array.from({ length: n }, (_, j) => Math.sin((j * 2 * Math.PI * f) / rate) * level)
function render(cfg: ProcessorConfig, x: Float32Array, y = x, key?: Float32Array) {
  const k = new SoundKernel(rate, cfg)
  const left = new Float32Array(x.length),
    right = left.slice()
  for (let j = 0; j < x.length; j += 128) {
    const block = (v: Float32Array) => v.subarray(j, j + 128)
    k.run([block(x), block(y)], key ? [block(key)] : [], [block(left), block(right)])
  }
  return { left, right, k }
}
const peak = (x: Float32Array, a = 0.8, b = 1) =>
  x.subarray(Math.floor(a * rate), Math.floor(b * rate)).reduce((p, n) => Math.max(p, Math.abs(n)), 0)

test('Presets validate, remain finite in the audio thread and bypass is exact', () => {
  const d = blank('video')
  const x = sample(55),
    y = sample(12000)
  for (const sound of Object.values(soundPresets)) {
    d.lanes[3].sound = sound
    assert.ok(docSchema.safeParse(d).success)
    const { left, right } = render({ sound }, x, y)
    assert.ok([left, right].every((a) => a.every((n) => Number.isFinite(n) && Math.abs(n) < 6)))
  }
  assert.deepEqual(render({ sound: { ...soundPresets['Clean voice'], bypass: true } }, x).left, x)
})
test('Frequency shaping, expansion and hiss control affect the right part of a signal', () => {
  const bass = sample(45),
    body = sample(1200),
    s = sample(12500)
  const shape = (x: Float32Array, sound: ProcessorConfig['sound']) => inDb(peak(render({ sound }, x).left))
  assert.ok(shape(bass, { highPass: 180 }) < -22)
  assert.ok(Math.abs(shape(body, { highPass: 180 })) < 0.1)
  assert.ok(Math.abs(shape(body, { frequency: 1200, presence: 6 }) - 6) < 0.01)
  assert.ok(shape(bass, { low: 6 }) > 5.6)
  assert.ok(shape(s, { air: -12 }) < -10)
  assert.ok(shape(s, { deEss: 1 }) < -5)
  assert.ok(shape(sample(120, 0.001), { expander: -32 }) < -78)
  assert.ok(Math.abs(shape(body, { expander: -32 })) < 0.01)
})
test('Voice sidechain attenuates the bed only during audible speech', () => {
  const key = sample(220, 0.4)
  key.fill(0, 0, rate * 0.3)
  key.fill(0, rate * 0.67)
  const { left } = render(
    { sound: { duckBy: 'speech', duck: 15, recovery: 120, onset: 8, trigger: -34 } },
    sample(440),
    undefined,
    key,
  )
  const levels = [
    [0.1, 0.28],
    [0.4, 0.58],
    [0.92, 0.99],
  ].map(([a, b]) => inDb(peak(left, a, b)))
  console.log('Bed gain before, during, after (dB)', levels)
  assert.ok(Math.abs(levels[0]) < 0.001)
  assert.ok(Math.abs(levels[1] + 15) < 0.001)
  assert.ok(Math.abs(levels[2]) < 0.05)
})
test('Stereo compressor, width control and linked peak ceiling preserve stereo balance', () => {
  const l = sample(440, 2),
    r = sample(440, 0.5)
  const { left, right } = render({ ceiling: -2 }, l, r)
  assert.ok(Math.abs(peak(left) - gain(-2)) < 1e-6)
  assert.ok(Math.abs(peak(right) / peak(left) - 0.25) < 1e-6)
  const compressed = render({ sound: { ratio: 5, threshold: -24 } }, l, r)
  assert.ok(compressed.k.reduction > 20)
  assert.ok(peak(compressed.left) < 0.2)
  const mono = render({ sound: { width: 0 } }, l, r)
  assert.deepEqual(mono.left, mono.right)
})
