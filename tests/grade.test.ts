import { test } from 'node:test'
import assert from 'node:assert/strict'
import { gradeSchema, type Grade } from '../src/suite/model'
import { parseCube, sampleRGB } from '../src/suite/lut'
import { processPixels, cubeText } from '../src/suite/grade'
import { histogramBins } from '../src/suite/scopes'

function apply(g: Grade, ...p: number[]) {
  const data = new Uint8ClampedArray([...p, 191])
  processPixels(data, 1, 1, g)
  assert.equal(data[3], 191)
  return Array.from(data.slice(0, 3))
}
test('tetrahedral interpolation maps all orderings of RGB, including boundaries', () => {
  const swap = [] as number[]
  for (const b of [0, 1]) for (const g of [0, 1]) for (const r of [0, 1]) swap.push(b, 1 - g, r)
  const cube =
    'TITLE "Swap the channels"\n# red varies fastest\nLUT_3D_SIZE 2\n' +
    swap.join(' ').replace(/(\d \d \d) /g, '$1\n')
  const lut = parseCube(cube, 'file.cube')
  assert.equal(lut.name, 'Swap the channels')
  gradeSchema.parse({ lut })
  for (const r of [0, 35, 190, 255])
    for (const g of [0, 57, 132, 255])
      for (const b of [0, 72, 212, 255]) {
        assert.deepEqual(apply({ lut }, r, g, b), [b, 255 - g, r])
        assert.deepEqual(apply({ lut, lutMix: 0 }, r, g, b), [r, g, b])
      }
  const half = apply({ lut, lutMix: 50 }, 254, 0, 66)
  assert.equal(half[0], 160)
  assert.equal(half[2], 160)
  assert.ok(Math.abs(half[1] - 127.5) < 1)
  // Only the four corners of the current tetrahedron contribute.
  const octants = new Float32Array(24)
  octants[15] = 1
  const result = new Float32Array(3)
  sampleRGB(octants, 2, 0.75, 0.5, 0.625, result)
  assert.equal(result[0], 0.125)
})
test('1D file input domain and malformed .cube data', () => {
  const lut = parseCube(
    'DOMAIN_MIN 0.25 0.25 0.25\r\nDOMAIN_MAX .75 .75 .75\r\nLUT_1D_SIZE 2\r\n1 0 1\r\n0 1 0',
    'curve.cube',
  )
  assert.deepEqual(apply({ lut }, 0, 255, 255), [255, 255, 0])
  assert.deepEqual(apply({ lut }, 220, 0, 0), [0, 0, 255])
  for (const bad of [
    'LUT_3D_SIZE 100',
    'LUT_1D_SIZE 1',
    'LUT_1D_SIZE 2\n1 0 1',
    'LUT_3D_SIZE 3\nLUT_1D_SIZE 2',
    'LUT_1D_SIZE 2\nfoo 1 2\n1 1 0',
    'LUT_1D_SIZE 2\nDOMAIN_MIN 5 5 5\n0 0 0\n1 1 1',
  ])
    assert.throws(() => parseCube(bad, 'bad'))
  assert.throws(() => gradeSchema.parse({ lut: { name: 'fault', rgb: 'a' } }))
})
test('color wheels separate tonal ranges and color mixer isolates hue families', () => {
  const grade: Grade = { lowTone: [60, 0, 0], midTone: [0, 0, 10], highTone: [-50, 0, 0] }
  const a = apply(grade, 40, 40, 40),
    b = apply(grade, 218, 218, 218)
  assert.ok(a[0] > a[2] + 30)
  assert.ok(b[0] < b[1] - 26)
  assert.deepEqual(apply({ midTone: grade.midTone }, 15, 15, 15), [15, 15, 15])
  const c = apply({ hues: { red: [0, -100, 0] } }, 255, 0, 0)
  assert.deepEqual(c, [54, 54, 54])
  assert.deepEqual(apply({ hues: { red: [0, -100, 0] } }, 0, 200, 0), [0, 200, 0])
  assert.deepEqual(apply({ hues: { red: [100, -100, 100] } }, 86, 86, 86), [86, 86, 86])
})
test('exported color cube includes the grade but excludes spatial and keying effects', () => {
  const base: Grade = { midTone: [0, -25, 10], contrast: 10, saturation: 5 }
  const text = cubeText({ ...base, vignette: 75, sharpen: 100, grain: 80, tolerance: 50, split: 30 }, 'A\nB#')
  assert.equal(text, cubeText(base, 'A B '))
  const lut = parseCube(text, 'AB.cube')
  const a = apply(base, 115, 88, 70),
    b = apply({ lut }, 115, 88, 70)
  for (let k = 0; k < 3; k++) assert.ok(Math.abs(a[k] - b[k]) < 3)
})
test('clipping percentages ignore fully transparent pixels', () => {
  const { white, dark, bins } = histogramBins(
    new Uint8ClampedArray([255, 0, 0, 0, 0, 55, 255, 255, 2, 3, 4, 255, 8, 230, 255, 255]),
  )
  assert.equal(white, 2 / 3)
  assert.equal(dark, 1 / 3)
  assert.equal(bins[2][255], 2)
  assert.equal(bins[0][255], 0)
})
