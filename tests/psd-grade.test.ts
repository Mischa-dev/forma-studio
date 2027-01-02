import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { writeAdjustment, keptAdjustment } from '../src/photo/psdGrade'
import { readAdjustment } from '../src/photo/psdAdjust'
import { deviceLink } from '../src/photo/psdLink'
import { looks, processPixels } from '../src/suite/grade'
import type { Grade } from '../src/suite/model'

const colors = Float32Array.from({ length: 4 * 600 }, (_, n) => (n % 4 === 3 ? 255 : (n * 7919 + (n >> 5) * 31) % 256))
const draw = (data: Float32Array, g: Grade) => {
  const out = data.slice()
  processPixels(out, out.length / 4, 1, g)
  return out
}
const cases: Record<string, Grade> = {
  ...Object.fromEntries(Object.entries(looks).map(([name, { vignette, grain, sharpen, split, ...g }]) => [name, g])),
  contrast: { contrast: 35, brightness: -10 },
  gray: { mono: 100 },
  tones: { shadows: 50, highlights: -40, hues: { blue: [20, 40, 10] } },
  steps: { posterize: 5 },
  'gray steps': { mono: 100, posterize: 3 },
}
test('Photoshop adjustments give the colors that Forma shows', () => {
  for (const [name, g] of Object.entries(cases)) {
    const look = writeAdjustment(g)
    assert.ok(typeof look !== 'string', name)
    const want = draw(colors, g),
      got = look.steps.reduce((data, step) => draw(data, readAdjustment(step)!), colors)
    const off = want.reduce((sum, v, k) => sum + Math.abs(v - got[k]), 0) / want.length
    assert.ok(off < 1.5, name + ' is off by ' + off)
  }
})
test('settings that Photoshop can change are used when they match', () => {
  const kind = (g: Grade) => {
    const look = writeAdjustment(g)
    return typeof look === 'string' ? look : look.steps.map((s) => s.type).join()
  }
  assert.equal(kind({ contrast: 20 }), 'curves')
  assert.equal(kind({ invert: 100 }), 'invert')
  assert.equal(kind({ mono: 100 }), 'channel mixer')
  assert.equal(kind({ vibrance: 40 }), 'color lookup')
  assert.equal(kind({ blur: 3, sharpen: 10 }), 'blur and sharpen')
  assert.equal(kind({}), 'curves')
})
test('Photoshop settings are kept until the colors change', () => {
  const settings = { type: 'levels', channels: [{ shadowInput: 10, highlightInput: 230, shadowOutput: 0, highlightOutput: 255, midtoneInput: 1.2 }] } as const
  const grade = readAdjustment(structuredClone(settings) as never)!
  assert.ok(keptAdjustment(settings, grade))
  assert.equal(keptAdjustment(settings, { ...grade, contrast: 5 }), undefined)
  assert.equal(keptAdjustment({ type: 'curves', channels: 4 }, grade), undefined)
})
test('a color table is a complete device link', () => {
  const size = 3,
    table = Float32Array.from({ length: 81 }, (_, n) => n / 100)
  const link = deviceLink(table, size),
    view = new DataView(link.buffer)
  const word = (at: number) => String.fromCharCode(...link.subarray(at, at + 4))
  assert.equal(view.getUint32(0), link.length)
  assert.equal(word(12) + word(16) + word(20) + word(36), 'linkRGB RGB acsp')
  const tags = Array.from({ length: view.getUint32(128) }, (_, n) => ({ name: word(132 + n * 12), at: view.getUint32(136 + n * 12), size: view.getUint32(140 + n * 12) }))
  for (const t of tags) assert.ok(t.at % 4 === 0 && t.at + t.size <= link.length, t.name)
  const a = tags.find((t) => t.name === 'A2B0')!.at,
    clut = a + view.getUint32(a + 24) + 20
  // Red 2, green 1, blue 0: red changes fastest in the table, and slowest in the profile.
  const from = 3 * (2 + 3 * 1),
    to = clut + 6 * (2 * 9 + 1 * 3)
  assert.ok(Math.abs(view.getUint16(to) / 65535 - table[from]) < 0.0001)
})
