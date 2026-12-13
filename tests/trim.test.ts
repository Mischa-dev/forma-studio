import { test } from 'node:test'
import assert from 'node:assert/strict'
import { visibleBounds } from '../src/photo/trim'

test('Trim includes a single faint pixel but ignores transparent RGB', () => {
  const pixels = new Uint8ClampedArray(6 * 4 * 4)
  pixels[0] = 255
  assert.equal(
    visibleBounds(6, 4, () => pixels),
    undefined,
  )
  pixels[4 * (6 * 3 + 5) + 3] = 1
  assert.deepEqual(
    visibleBounds(6, 4, () => pixels),
    { x: 5, y: 3, w: 1, h: 1 },
  )
})
test('Trim combines disjoint rows and columns across bounded pixel reads', () => {
  const reads: number[][] = []
  const width = 4096
  const box = visibleBounds(width, 130, (y, n) => {
    reads.push([y, n])
    const values = new Uint8ClampedArray(width * n * 4)
    assert.ok(values.byteLength <= 1024 * 1024)
    for (const [col, row] of [
      [160, 63],
      [27, 64],
      [555, 65],
      [29, 129],
    ]) {
      if (row >= y && row < y + n) values[4 * ((row - y) * width + col) + 3] = 255
    }
    return values
  })
  assert.deepEqual(reads, [
    [0, 64],
    [64, 64],
    [128, 2],
  ])
  assert.deepEqual(box, { x: 27, y: 63, w: 529, h: 67 })
})
test('An opaque canvas already spans all edges', () => {
  assert.deepEqual(
    visibleBounds(8, 6, () => new Uint8ClampedArray(8 * 6 * 4).fill(255)),
    { x: 0, y: 0, w: 8, h: 6 },
  )
})
