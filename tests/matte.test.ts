import { test } from 'node:test'
import assert from 'node:assert/strict'
import { matteBox, backdrop, repairPixels, expandAlpha } from '../src/photo/matte'
test('Grow and contract preserve exact greyscale coverage on thin and non-square areas', () => {
  for (const [w, h] of [
    [19, 12],
    [1, 11],
    [8, 1],
    [1, 1],
  ]) {
    const values = Uint8Array.from({ length: w * h }, (_, k) => (k * 37) % 255)
    for (const q of [1, 4, 8, 27, -1, -3, -25]) {
      const result = expandAlpha(values, w, h, q)
      const k = Math.abs(q)
      for (let j = 0; j < w * h; j++) {
        const x = j % w,
          y = Math.floor(j / w),
          patch = []
        for (let sy = Math.max(0, y - k); sy <= Math.min(h - 1, y + k); sy++)
          for (let sx = Math.max(0, x - k); sx <= Math.min(w - 1, x + k); sx++)
            patch.push(values[sy * w + sx])
        assert.equal(result[j], q > 0 ? Math.max(...patch) : Math.min(...patch))
      }
    }
  }
})
test('Backdrop removal retains isolated matching colors inside the object', () => {
  const w = 25,
    h = 17,
    rgba = new Uint8ClampedArray(w * h * 4).fill(255)
  for (let y = 3; y < 14; y++)
    for (let x = 5; x < 19; x++) if (x !== 10 || y !== 11) rgba[(y * w + x) * 4] = 60
  const { alpha, quality } = backdrop(rgba, w, h, 12)
  assert.equal(quality, 1)
  assert.equal(alpha[w * 11 + 10], 255)
  assert.deepEqual(matteBox(alpha, w, h), { x: 5, y: 3, w: 14, h: 11 })
})
test('A branch touching a transparent edge is foreground, including its soft pixels', () => {
  const w = 17,
    h = 13
  const rgba = new Uint8ClampedArray(w * h * 4)
  for (let y = 2; y < h; y++) rgba.set([34, 71, 46, 255], (y * w + 8) * 4)
  for (let x = 2; x < 16; x++) rgba.set([34, 71, 46, x === 2 ? 61 : 255], (4 * w + x) * 4)
  const { alpha } = backdrop(rgba, w, h, 18)
  assert.deepEqual([...alpha], [...rgba.filter((_, i) => i % 4 === 3)])
})
test('An opaque backdrop does not fill holes or raise the opacity of translucent details', () => {
  const w = 9,
    h = 7
  const rgba = new Uint8ClampedArray(w * h * 4).fill(255)
  for (let y = 1; y < 6; y++) for (let x = 1; x < 8; x++) rgba.set([70, 40, 22, 255], (y * w + x) * 4)
  const hole = 3 * w + 4
  rgba[hole * 4 + 3] = 0
  rgba[(hole + 1) * 4 + 3] = 91
  const { alpha } = backdrop(rgba, w, h, 18)
  assert.equal(alpha[0], 0)
  assert.deepEqual([...alpha.slice(hole - 1, hole + 2)], [255, 0, 91])
})
test('Patch repair reproduces linear gradients, restricts alpha to the correction and rejects blank boundaries', () => {
  const w = 52,
    h = 40,
    rgba = new Uint8ClampedArray(w * h * 4),
    mask = new Uint8Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const k = y * w + x
      rgba.set([40 + x * 2, 12 + 3 * y, 90, 255], k * 4)
      if (Math.hypot(x - 24, y - 20) < 9) {
        mask[k] = 255
        rgba.set([0, 0, 0, 255], k * 4)
      }
    }
  const patch = repairPixels(rgba, mask, w, h)
  for (let j = 0; j < mask.length; j++) {
    assert.equal(patch[j * 4 + 3], mask[j])
    if (mask[j]) {
      assert.ok(Math.abs(patch[j * 4] - (40 + 2 * (j % w))) <= 3)
      assert.ok(Math.abs(patch[j * 4 + 1] - (12 + 3 * Math.floor(j / w))) <= 3)
      assert.equal(patch[j * 4 + 2], 90)
    }
  }
  assert.throws(() => repairPixels(rgba, mask.fill(255), w, h), /smaller spot/)
})
