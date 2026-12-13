import { test } from 'node:test'
import assert from 'node:assert/strict'
import { inkRatio, reduceColors, sampledColors } from '../src/suite/palette'
import { rgb } from '../src/suite/media'

function pixels(...colors: string[]) {
  return new Uint8ClampedArray(colors.flatMap((c) => [...rgb(c), 255]))
}
test('A style follows the predominant color, keeps a readable sampled ink, and ignores transparent pixels', () => {
  const data = pixels('#061729', '#061729', '#061729', '#fcfaf8', '#ff5077', '#92ae91', '#ffffff')
  data[data.length - 1] = 0
  const palette = sampledColors(data)
  assert.deepEqual(palette, { paper: '#061729', ink: '#fcfaf8', accent: '#ff5077', secondary: '#92ae91' })
  assert.equal(inkRatio('#ffffff', '#000000'), 21)
  assert.equal(inkRatio('#112233', '#112233'), 1)
})
test('Monochrome, near-neutral, and low contrast frames keep four editable roles', () => {
  for (const color of ['#000000', '#505050', '#767676', '#777777', '#808080', '#ffffff', '#fe1096']) {
    for (const data of [pixels(color), pixels(color, color, '#797979', '#777777')]) {
      const palette = sampledColors(data)
      assert.equal(new Set(Object.values(palette)).size, 4)
      assert.ok(inkRatio(palette.ink, palette.paper) >= 4.5)
    }
  }
  assert.throws(() => sampledColors(new Uint8ClampedArray(8)), /no visible colors/)
})
test('Anti-aliased color weighs by coverage without changing Board swatches', () => {
  const data = new Uint8ClampedArray([255, 0, 0, 100, 0, 0, 255, 10, 0, 0, 255, 10, 0, 0, 255, 10])
  assert.equal(sampledColors(data).paper, '#ff0000')
  assert.deepEqual(reduceColors(data, 4), ['#ffffff'])
})
test('Board swatches still sort dark to light and keep the transparent fallback', () => {
  assert.deepEqual(reduceColors(pixels('#ffffff', '#ffffff', '#ffffff', '#222222', '#5b5b5b'), 4), [
    '#222222',
    '#5b5b5b',
    '#ffffff',
  ])
  assert.deepEqual(reduceColors(new Uint8ClampedArray(4), 4), ['#ffffff'])
})
