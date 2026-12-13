import { test } from 'node:test'
import assert from 'node:assert/strict'
import { repairInPlace } from '../src/repair/processor'
import { processPreset } from '../src/repair/tools'
import { stepSchema } from '../src/repair/model'
for (const rate of [24000, 44100, 96000])
  test(
    'Local tonal and transient passes reconstruct a tone with an isolated click at ' + rate + ' Hz',
    () => {
      const samples = Float32Array.from(
        { length: rate },
        (_, k) => 0.24 * Math.sin((k * Math.PI * 2 * 440) / rate),
      )
      samples[rate / 2] += 0.6
      const run = (kind: 'Tonal' | 'Transients') => {
        const step = stepSchema.parse(
          processPreset(kind, { from: 0, to: 1, low: 0, high: rate / 2 }, 'Stereo', rate / 2),
        )
        const out = samples.slice()
        repairInPlace([out], rate, [step])
        return out
      }
      const tonal = run('Tonal'),
        hits = run('Transients')
      let peak = 0,
        energy = 0
      for (let k = 0; k < samples.length; k++) {
        peak = Math.max(peak, Math.abs(tonal[k] + hits[k] - samples[k]))
        if (k > rate * 0.2 && k < rate * 0.35) energy += hits[k] ** 2
      }
      assert.ok(peak < 2e-7)
      assert.ok(Math.abs(hits[rate / 2]) > 0.45)
      assert.ok(energy / rate < 0.00001)
      const right = samples.slice(),
        left = samples.slice()
      repairInPlace([left, right], rate, [
        processPreset('Tonal', { from: 0.1, to: 0.65, low: 0, high: rate / 2 }, 'Left', rate / 2),
      ])
      assert.deepEqual(right, samples)
      assert.deepEqual(left.subarray(0, rate / 10), samples.subarray(0, rate / 10))
      assert.ok(Math.abs(left[rate / 2]) < 0.12)
    },
  )
