import { test } from 'node:test'
import assert from 'node:assert/strict'
import { crops, formats, frameScale } from '../src/suite/framing'
import { monitorTime } from '../src/video/timeline'
test('A still keeps the playhead inside a partial closing frame', () => {
  assert.equal(monitorTime(2, 2.02), 2)
  assert.equal(monitorTime(2.017, 2.02), 2.017)
  const last = monitorTime(2.02, 2.02)
  assert.ok(last > 2 && last < 2.02)
  assert.equal(monitorTime(-1, 2.02), 0)
  assert.equal(monitorTime(0, 0), 0)
})
test('Crop a single subject into exact aspect ratios, including odd frames and corners', () => {
  for (const [width, height] of [
    [1920, 1080],
    [1081, 1921],
    [17, 23],
    [1024, 1024],
    [511, 233],
  ]) {
    for (const x of [0, 0.1, 0.5, 0.99, 1])
      for (const y of [0, 0.15, 0.5, 0.9, 1]) {
        const result = crops(width, height, { x, y })
        assert.equal(result.length, 4)
        result.forEach((r, i) => {
          const [, a, b] = formats[i]
          assert.equal(r.w * b, r.h * a)
          assert.ok([r.x, r.y, r.w, r.h].every(Number.isInteger))
          assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= width && r.y + r.h <= height)
          assert.ok(r.x <= x * width && r.x + r.w >= x * width)
          assert.ok(r.y <= y * height && r.y + r.h >= y * height)
          assert.ok(r.w + a > width || r.h + b > height)
        })
      }
  }
})
test('Large sources use a bounded render, not an upscale or a stretched crop', () => {
  assert.equal(frameScale(4000, 3000), 2048 / 4000)
  assert.equal(frameScale(384, 216), 1)
  assert.equal(frameScale(1080, 7680), 2048 / 7680)
  assert.throws(() => crops(12, 160, { x: 0, y: 0 }), /too narrow/)
})
