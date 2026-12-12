import assert from 'node:assert/strict'
import { test } from 'node:test'
import { analyzeRhythm, warpClip, warpPosition, quantizeAnchors, limitPin, nativeSeconds } from '../src/warp'
import { demo } from '../src/music'

test('Tempo detector recovers acoustic and fast electronic pulse rates, peak and transient positions', () => {
  const rate = 24000
  for (const tempo of [73, 105, 120, 143, 179, 200]) {
    const length = Math.round((60 / tempo) * rate * 12)
    const sound = Float32Array.from({ length }, (_, i) => {
      const phase = ((i / rate) * tempo) / 60
      return 0.8 * Math.sin((i * 2 * Math.PI * 212) / rate) * Math.exp(-10 * (phase % 1))
    })
    const detected = analyzeRhythm([new Float32Array(length), sound], rate)
    assert.ok(detected.bpm && Math.abs(detected.bpm - tempo) < 0.65, JSON.stringify(detected))
    assert.ok(detected.confidence > 0.8)
    assert.ok(detected.peak > 0.74 && detected.peak <= 0.81)
    assert.equal(detected.hits.length, 11)
    assert.ok(detected.hits.some((x) => Math.abs(x - 0.5) < 0.004))
  }
})

test('A sustained note and silence are not treated as a beat grid', () => {
  const silence = new Float32Array(44100 * 3)
  const flute = silence.map((_, i) => Math.sin((2 * Math.PI * 440 * i) / 44100))
  assert.equal(analyzeRhythm([silence], 44100).bpm, undefined)
  assert.equal(analyzeRhythm([flute], 44100).bpm, undefined)
})

test('Warp and inverse map agree. Marker limits and partial quantization maintain a valid tempo per slice', () => {
  const pins = [
    { from: 0.3, to: 0.31 },
    { from: 0.6, to: 0.57 },
  ]
  for (const source of [0, 0.24, 0.3, 0.53, 0.61, 0.86, 1]) {
    const target = warpPosition(source, pins)
    assert.ok(Math.abs(warpPosition(target, pins, true) - source) < 1e-8)
  }
  const quantized = quantizeAnchors(pins, 120, 8, 1, 50 / 100)
  assert.equal(quantized[0].to, (0.31 + 0.25) / 2)
  assert.equal(quantized[1].to, (0.57 + 0.625) / 2)
  const clip = demo().tracks[1].clips[0]
  for (const trial of [-1, 0, 0.2, 0.85, 1, 2]) {
    const target = limitPin(pins, 0, trial, 120)
    const warped = warpClip(clip, 144, 120, [{ ...pins[0], to: target }, pins[1]])
    assert.ok(warped.every((p) => p.sourceBpm! >= 20 && p.sourceBpm! <= 400 && p.duration > 0))
  }
  assert.throws(() => warpClip(clip, 144, 120, [{ from: 0.5, to: 0.002 }]), /markers/)
  assert.throws(() => warpClip(clip, 144, 555, []), /tempo/)
})

test('Fit and pinned edits use contiguous source intervals, including a trimmed reversed clip', () => {
  const clip = { ...demo().tracks[1].clips[0], duration: 8, offset: 0.45, sourceBpm: 120 }
  const fitted = warpClip(clip, 140, 180, [])
  assert.equal(fitted[0].duration, 12)
  assert.equal(nativeSeconds(fitted[0], 140), 4)
  for (const reverse of [false, true]) {
    const pins = [
      { from: 0.25, to: 1 / 3 },
      { from: 0.75, to: 2 / 3 },
    ]
    const result = warpClip({ ...clip, reverse }, 140, 180, pins, 1.25)
    assert.equal(result.length, 3)
    assert.equal(new Set(result.map((c) => c.id)).size, 3)
    assert.deepEqual(
      result.map((c) => c.start),
      [clip.start, clip.start + 4, clip.start + 8],
    )
    assert.ok(
      result.every((c) => Math.abs(c.duration - 4) < 1e-6 && c.audio === clip.audio && c.gain === 1.25),
    )
    assert.deepEqual(
      result.map((c) => c.offset),
      reverse ? [3.45, 1.45, 0.45] : [0.45, 1.45, 3.45],
    )
    assert.ok(Math.abs(result.reduce((s, c) => s + nativeSeconds(c, 140), 0) - 4) < 0.00001)
  }
})
