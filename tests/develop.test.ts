import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { rawFixture } from './dng.mjs'
import { camera } from '../src/photo/develop/raw'
import { saveNegative, loadNegative, Png16 } from '../src/photo/develop/negative'
import { neutral, type Pin, settingsSchema } from '../src/photo/develop/profile'
import { field } from '../src/photo/develop/mask'
import { strip, proof, scale, linearize, autoBalance, neutralPoint, gamma } from '../src/photo/develop/dsp'
import { blank, docSchema, nano, item, type Source } from '../src/suite/model'
import { layerPlan } from '../src/suite/layerTransfer'
import { replaceMedia } from '../src/suite/replace'
import { mergeDoc } from '../src/suite/merge'

const input = () => new Blob([rawFixture().buffer])
const makeMask = (patch: Partial<Pin> = {}): Pin => ({
  id: nano(),
  name: 'Radial 1',
  a: [0.5, 0.5],
  b: [0.8, 0.5],
  shape: 'Radial',
  off: false,
  invert: false,
  contrast: 0,
  exposure: 1,
  warmth: 0,
  tint: 0,
  saturation: 0,
  feather: 0.5,
  ratio: 0.8,
  brush: [],
  ...patch,
})

test('LibRaw demosaics a 12-bit CFA in linear RGB at full and half resolution', async () => {
  const { image, info } = await camera(input())
  const { width, height, rgb } = image
  assert.deepEqual([width, height, rgb.length], [384, 256, 384 * 256 * 3])
  assert.ok(info.includes('Studio CFA'))
  for (const fraction of [0.1, 0.2, 0.5, 0.8, 0.98]) {
    const k = (30 * width + Math.floor(width * fraction)) * 3
    const v = (Math.floor(width * fraction) / width) ** 2
    for (let j = 0; j < 3; j++) assert.ok(Math.abs(rgb[k + j] / 65535 - v) < 0.01)
  }
  const small = await camera(input(), true)
  assert.equal(small.image.width, width / 2)
  assert.equal(small.image.height, height / 2)
  await assert.rejects(camera(new Blob(['no image'])))
})
test('16-bit RGB negative round-trips without camera metadata, preserves all 65536 levels', async () => {
  const image = { width: 256, height: 256, rgb: Uint16Array.from({ length: 65536 * 3 }, (_, i) => i) }
  const blob = await saveNegative(image)
  const bytes = Buffer.from(await blob.arrayBuffer())
  assert.equal(bytes[24], 16)
  assert.equal(bytes[25], 2)
  assert.equal(bytes.includes('eXIf'), false)
  assert.deepEqual(await loadNegative(blob), image)
  await assert.rejects(loadNegative(blob.slice(0, 100)))
  const bad = Buffer.from(bytes)
  bad.writeUInt32BE(50000, 16)
  await assert.rejects(loadNegative(new Blob([bad])))
  const print = new Png16(1, 1, false, true)
  await print.rows(new Uint16Array([0, 65535, 0]), new Uint8ClampedArray([222]))
  const png = await print.finish()
  assert.equal(Buffer.from(await png.arrayBuffer())[25], 6)
  await assert.rejects(loadNegative(png))
})
test('Print strips match the single-pass filter exactly, including local adjustments and brush erasing', async () => {
  const { image } = await camera(input())
  assert.deepEqual(strip(image, neutral), image.rgb)
  const pins = [
    makeMask(),
    makeMask({ shape: 'Linear', warmth: 20, contrast: -6, invert: true }),
    makeMask({
      shape: 'Brush',
      brush: [
        {
          radius: 0.14,
          erase: false,
          points: [
            [0.25, 0.25],
            [0.7, 0.88],
          ],
        },
        {
          radius: 0.07,
          erase: true,
          points: [
            [0.4, 0.4],
            [0.6, 0.6],
          ],
        },
      ],
    }),
  ]
  const s = settingsSchema.parse({
    ...neutral,
    clarity: 43,
    sharpen: 15,
    denoise: 58,
    saturation: -12,
    vibrance: 17,
    tint: -13,
    shadows: 11,
    highlights: -19,
    contrast: 11,
    dehaze: 26,
    pins,
  })
  const graded = strip(image, s)
  for (let j = 0; j < image.height; j += 21) {
    const chunk = strip(image, s, j, Math.min(21, image.height - j))
    assert.deepEqual(chunk, graded.subarray(j * image.width * 3, (j + 21) * image.width * 3))
  }
  const small = scale(image, 120)
  assert.deepEqual([small.width, small.height], [120, 80])
  const sample = proof(small, s)
  assert.equal(sample.pixels.length, 120 * 80 * 4)
  assert.equal(
    sample.hist.channels[0].reduce((a, b) => a + b),
    120 * 80,
  )
  const gray = strip(image, { ...neutral, mono: true })
  assert.ok(gray.every((v, j) => v === gray[j - (j % 3)]))
})
test('Neutral output matches input bytes, auto exposure and neutral picker correct a dim tungsten cast', () => {
  const data = new Uint8ClampedArray(16 * 16 * 4)
  for (let n = 0; n < data.length; n += 4) data.set([82, 71, 47, 236], n)
  const image = linearize({ data, width: 16, height: 16 } as ImageData)
  const sample = proof(image, neutral)
  assert.deepEqual(sample.pixels, data)
  const auto = autoBalance(image)
  assert.ok(auto.exposure! > 0)
  const wb = neutralPoint(sample, [0.5, 0.5])
  assert.ok(wb.warmth < 0)
  const pixels = proof(image, { ...neutral, ...wb }).pixels
  assert.ok(Math.abs(pixels[0] - pixels[1]) < 2 && Math.abs(pixels[1] - pixels[2]) < 2)
  assert.equal(pixels[3], 236)
  const rgb = gamma(new Uint16Array([0, 65535, 32768]))
  assert.equal(rgb[0], 0)
  assert.equal(rgb[1], 65535)
  assert.ok(rgb[2] > 48000)
})
test('Gradients, strokes and local inversions stay within a mask', () => {
  const pin = makeMask({ shape: 'Linear', a: [0, 0], b: [1, 0], feather: 1 })
  const ramp = field(pin, 100, 50)
  assert.ok(ramp[0] > 0.99 && ramp[50] > 0.48 && ramp[99] < 0.01)
  const other = field({ ...pin, invert: true }, 100, 50)
  assert.ok(ramp.every((w, k) => Math.abs(w + other[k] - 1) < 0.00001))
  const painted = makeMask({
    shape: 'Brush',
    brush: [
      {
        radius: 0.1,
        erase: false,
        points: [
          [0.25, 0.5],
          [0.75, 0.5],
        ],
      },
      { radius: 0.05, erase: true, points: [[0.5, 0.5]] },
    ],
  })
  const sample = field(painted, 100, 100)
  assert.equal(sample[5050], 0)
  assert.equal(sample[5030], 1)
  assert.equal(sample[5010], 0)
})
test('Editable masters follow project saves and merges, but a layer copy includes only the visible print by default', () => {
  const source: Source = {
    id: nano(),
    name: 'Sample',
    bytes: 1048576,
    width: 1024,
    height: 1024,
    mime: 'image/png',
    duration: 0,
  }
  const asset = { ...source, id: nano() },
    other = { ...source, id: nano() }
  const layer = item('image', 'Print', {
    source: asset.id,
    develop: { negative: source.id, linear: true, settings: neutral },
  })
  const d = { ...blank('photo'), items: [layer], sources: [source, asset] }
  assert.ok(docSchema.safeParse(d).success)
  assert.ok(!docSchema.safeParse({ ...d, sources: [asset] }).success)
  const options = { mode: 'Original size' as const, group: false, seconds: 3, markers: false, at: 0 }
  const result = layerPlan(blank('photo'), d, [layer.id], options)
  assert.deepEqual(
    result.sources.map((q) => q.id),
    [asset.id],
  )
  assert.equal(result.items[0].develop, undefined)
  const both = layerPlan(blank('photo'), d, [layer.id], { ...options, masters: true })
  assert.equal(both.items[0].develop?.negative, source.id)
  assert.equal(both.sources.length, 2)
  const movie = layerPlan(blank('video'), d, [layer.id], { ...options, masters: true })
  assert.equal(movie.sources.length, 1)
  const replacement = replaceMedia(d, asset, other)
  assert.equal(replacement.items[0].develop, undefined)
  assert.throws(() => replaceMedia(d, source, other))
  const mine = { ...d, items: [...d.items, { ...layer, id: nano() }] }
  const theirs = { ...d, items: [], sources: [] }
  const merged = mergeDoc(d, mine, theirs)
  assert.equal(merged.sources.length, 2)
  assert.ok(docSchema.safeParse(merged).success)
})
