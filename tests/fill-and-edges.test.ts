import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fillHole, surroundings, view } from '../src/vision/fill'
import { certainty, ownColors, refineEdges } from '../src/vision/matte'

const picture = (width: number, height: number, at: (x: number, y: number) => number[]) => {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) data.set([...at(x, y), 255], (y * width + x) * 4)
  return { width, height, data }
}
const disc = (w: number, h: number, r: number) =>
  Uint8Array.from({ length: w * h }, (_, i) =>
    Math.hypot((i % w) - w / 2, Math.floor(i / w) - h / 2) < r ? 255 : 0,
  )

test('the area around a hole stays inside the picture', () => {
  assert.deepEqual(surroundings({ x: 0, y: 0, w: 40, h: 60 }, 4000, 3000), { x: 0, y: 0, w: 512, h: 512 })
  assert.deepEqual(surroundings({ x: 90, y: 90, w: 10, h: 10 }, 100, 100), { x: 0, y: 0, w: 100, h: 100 })
  const near = surroundings({ x: 3500, y: 1000, w: 480, h: 300 }, 4000, 3000)
  assert.equal(near.x + near.w, 4000)
  assert.ok(near.w > 480 * 2)
})

test('filling a hole never shows the network the object, and touches nothing outside', async () => {
  // Sizes that don't divide evenly are where the object used to leak through.
  const w = 1227,
    h = 1066,
    hole = disc(w, h, 170)
  const scene = picture(w, h, (x, y) => (hole[y * w + x] ? [0, 0, 0] : [200, 180, 160]))
  let leaks = 0
  const { data } = await fillHole(scene, hole, async (colors, mask) => {
    const n = view * view
    for (let i = 0; i < n; i++) if (!mask[i] && Math.abs(colors[i] * 255 - 200) > 1) leaks++
    return Float32Array.from({ length: 3 * n }, (_, i) => [200, 180, 160][Math.floor(i / n)])
  })
  assert.equal(leaks, 0)
  for (let i = 0; i < hole.length; i++) {
    assert.equal(data[i * 4 + 3], hole[i])
    if (hole[i]) assert.ok(Math.abs(data[i * 4] - 200) <= 2, 'pixel ' + i + ' is ' + data[i * 4])
  }
})

test('a hole with too little around it to copy from keeps the sketch', async () => {
  const w = 600,
    h = 600,
    hole = Uint8Array.from({ length: w * h }, (_, i) => {
      const x = i % w,
        y = Math.floor(i / w)
      return x >= 4 && x < 596 && y >= 4 && y < 596 ? 255 : 0
    })
  const scene = picture(w, h, () => [255, 255, 255])
  const { data } = await fillHole(scene, hole, async () => new Float32Array(3 * view * view).fill(200))
  const middle = (300 * w + 300) * 4
  assert.ok(Math.abs(data[middle] - 200) <= 2, 'the middle is ' + data[middle])
})

test('a filled hole takes on the texture around it', async () => {
  const w = 1200,
    h = 1200,
    hole = disc(w, h, 90)
  const scene = picture(w, h, (x, y) => [((x >> 1) + (y >> 1)) % 2 ? 150 : 90, 120, 120])
  const { data } = await fillHole(scene, hole, async () => new Float32Array(3 * view * view).fill(120))
  let sum = 0,
    square = 0,
    n = 0
  for (let i = 0; i < hole.length; i++)
    if (hole[i]) {
      sum += data[i * 4]
      square += data[i * 4] ** 2
      n++
    }
  const spread = Math.sqrt(square / n - (sum / n) ** 2)
  assert.ok(spread > 12, 'the fill is flat: ' + spread)
})

test('a picture that is all hole is refused in plain words', async () => {
  const scene = picture(64, 64, () => [1, 2, 3])
  await assert.rejects(
    fillHole(scene, new Uint8Array(64 * 64).fill(255), async () => new Float32Array(0)),
    /enough of the picture/,
  )
})

test('only the edge of a selection is in question, not the edge of the picture', () => {
  const w = 100,
    h = 80
  const mask = Uint8Array.from({ length: w * h }, (_, i) => (i % w < 50 ? 255 : 0))
  const sure = certainty(mask, w, h, 5)
  for (const y of [0, 40, 79]) {
    assert.equal(sure[y * w], 255)
    assert.equal(sure[y * w + 50], 128)
    assert.equal(sure[y * w + 99], 0)
  }
  const loose = new Uint8Array(w * h)
  loose[40 * w + 90] = 255
  assert.equal(certainty(mask, w, h, 5, loose)[40 * w + 90], 128)
})

test('refining large pictures works in overlapping parts and leaves what is certain alone', async () => {
  const w = 1700,
    h = 900,
    mask = disc(w, h, 380)
  const scene = picture(w, h, (x, y) => (mask[y * w + x] ? [220, 60, 40] : [30, 90, 200]))
  const shapes = new Set<string>()
  const out = await refineEdges(scene, mask, 12, async (planes, a, b) => {
    shapes.add(a + 'x' + b)
    assert.equal(a % 32, 0)
    assert.equal(b % 32, 0)
    // Stand in for the network: red is subject.
    return Float32Array.from({ length: a * b }, (_, i) => (planes[i] > 0 ? 1 : 0))
  })
  assert.equal(shapes.size, 1)
  let wrong = 0
  for (let i = 0; i < mask.length; i++) if (Math.abs(out[i] - mask[i]) > 128) wrong++
  assert.ok(wrong < mask.length * 0.001, wrong + ' pixels changed sides')
  assert.equal(out[0], 0)
  assert.equal(out[450 * w + 850], 255)
})

test('soft edges lose the color of the old background', () => {
  const w = 64,
    h = 64
  const share = (x: number) => Math.min(1, Math.max(0, (40 - x) / 16))
  const front = [180, 40, 30],
    back = [240, 250, 255]
  const scene = picture(w, h, (x) => front.map((v, c) => v * share(x) + back[c] * (1 - share(x))))
  const alpha = Uint8Array.from({ length: w * h }, (_, i) => Math.round(share(i % w) * 255))
  const out = ownColors(scene, alpha)
  const at = (32 * w + 32) * 4
  assert.equal(out[at + 3], 128)
  front.forEach((v, c) => assert.ok(Math.abs(out[at + c] - v) < 25, [...out.subarray(at, at + 4)].join()))
})
