import test from 'node:test'
import assert from 'node:assert/strict'
import { smallRaster, segment, refineCutout, type Scribble, type Raster } from '../src/photo/cutout'
function image(width: number, height: number, pixel: (x: number, y: number) => number[]) {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let j = 0; j < width * height; j++)
    data.set(pixel(((j % width) + 0.5) / width, (((j / width) | 0) + 0.5) / height), 4 * j)
  return { width, height, data }
}
const sample = (keep: boolean, ...path: [number, number][]): Scribble => ({ keep, radius: 0.025, path })
function mask(img: Raster, marks: Scribble[], grow = 0, bias = 0) {
  const low = smallRaster(img)
  const guide = segment(low, marks, bias)
  return refineCutout(img, low, guide, 68, grow)
}
const green = [32, 180, 95, 255],
  orange = [228, 150, 50, 255],
  blue = [52, 80, 155, 255]
test('auto cut follows object boundaries even across two unlike backdrops', () => {
  const inside = (x: number, y: number) => Math.hypot((x - 0.5) * 0.84, y - 0.5) < 0.29
  const input = image(1210, 870, (x, y) => (inside(x, y) ? green : y < 0.55 ? blue : orange))
  const result = mask(input, [])
  let missed = 0
  for (let i = 0; i < result.length; i++) if (result[i] > 127 !== (input.data[i * 4] === green[0])) missed++
  assert.ok(missed < result.length * 0.002, 'Incorrect pixels ' + missed)
})
test('brushes disambiguate two similar objects and can mark holes', () => {
  const input = image(820, 600, (x, y) =>
    Math.abs(y - 0.5) < 0.3 &&
    ((x > 0.1 && x < 0.4 && Math.hypot(y - 0.45, x - 0.25) > 0.08) || (x > 0.6 && x < 0.92))
      ? green
      : blue,
  )
  const picks = [
    sample(true, [0.19, 0.56], [0.32, 0.56]),
    sample(false, [0.25, 0.45]),
    sample(false, [0.7, 0.3], [0.8, 0.5]),
    sample(false, [0.5, 0.85]),
  ]
  const result = mask(input, picks)
  function get(x: number, y: number) {
    return result[Math.floor(x * 820) + Math.floor(y * 600) * 820]
  }
  assert.ok(get(0.2, 0.3) > 247)
  assert.equal(get(0.25, 0.45), 0)
  assert.equal(get(0.41, 0.3), 0)
  assert.ok(get(0.25, 0.7) > 247)
  assert.equal(get(0.74, 0.4), 0)
})
test('most recent stroke wins, grow, shrink, alpha and single-pixel images', () => {
  const im = image(188, 170, (x, y) =>
    x < 0.05 ? [0, 0, 0, 0] : Math.hypot(x - 0.5, y - 0.5) < 0.32 ? orange : blue,
  )
  const picks = [sample(false, [0.5, 0.5]), sample(true, [0.5, 0.5]), sample(false, [0.11, 0.11])]
  const normal = mask(im, picks),
    large = mask(im, picks, 4),
    small = mask(im, picks, -2)
  assert.equal(normal[85 * 188 + 94], 255)
  assert.equal(normal[85 * 188], 0)
  assert.ok(large.reduce((a, n) => a + n, 0) > normal.reduce((a, n) => a + n, 0))
  assert.ok(small.reduce((a, n) => a + n, 0) < normal.reduce((a, n) => a + n, 0))
  assert.deepEqual(
    [
      ...mask(
        image(1, 1, () => green),
        [sample(true, [0.5, 0.5])],
      ),
    ],
    [255],
  )
  assert.deepEqual(
    [
      ...mask(
        image(1, 1, () => [0, 0, 0, 0]),
        [sample(true, [0.5, 0.5])],
      ),
    ],
    [0],
  )
})
test('broadening the kept region cannot reduce the number of included pixels', () => {
  const im = image(250, 250, (x, y) => [x * 160, y * 189, 110 + x * 20, 255])
  const picks = [sample(true, [0.5, 0.5]), sample(false, [0.11, 0.11])]
  const sum = (bias: number) => mask(im, picks, 0, bias).reduce((s, n) => s + n, 0)
  assert.ok(sum(-30) < sum(0) && sum(0) < sum(30))
})
