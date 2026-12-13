import { test } from 'node:test'
import assert from 'node:assert/strict'
import { distanceField, outlinePixels } from '../src/photo/stickerMask'

test('Uneven and disconnected cutout edges follow round distance, including beyond the canvas', () => {
  const w = 19,
    h = 13,
    pad = 6
  const image = new Uint8ClampedArray(w * h * 4)
  const points = [
    [0, 0],
    [2, 9],
    [10, 8],
    [18, 9],
    [18, 10],
    [8, 12],
    [8, 11],
    [9, 11],
    [8, 10],
    [9, 10],
  ]
  for (const [x, y] of points) image[4 * (y * w + x) + 3] = 180
  image[4 * (5 * w + 13) + 3] = 15
  const { width, height, field } = distanceField(image, w, h, pad)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const expected = Math.min(...points.map(([i, j]) => Math.hypot(x - pad - i, y - pad - j)))
      assert.ok(Math.abs(field[y * width + x] - expected) < 1e-5)
    }
})
test('A soft sticker gets an opaque interior, anti-aliased diagonal and transparent corners', () => {
  const map = distanceField(new Uint8ClampedArray([255, 0, 0, 40]), 1, 1, 3)
  const image = new Uint8ClampedArray(4 * map.field.length)
  outlinePixels(image, map, 2, [130, 33, 12])
  const at = (x: number, y: number) => image[(y * map.width + x) * 4 + 3]
  assert.deepEqual(Array.from(image.slice(4 * (3 * 7 + 1), 4 * (3 * 7 + 2))), [130, 33, 12, 255])
  assert.equal(at(0, 3), 0)
  assert.equal(at(1, 3), 255)
  assert.ok(at(1, 1) > 0 && at(1, 1) < 255)
  assert.equal(at(0, 0), 0)
  assert.throws(() => distanceField(new Uint8ClampedArray(4), 1, 1), /No visible artwork/)
})
