import test from 'node:test'
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { unzlibSync } from 'fflate'
import { conversion, inkLab, readProfile, type Intent } from '../src/photo/print/icc'
import { writePdf, writeTiff } from '../src/photo/print/files'
import { calm, faded, fromP3, fromWide, isWide, nearest, toP3, vivid } from '../src/suite/paper'
import { blank, docSchema, item } from '../src/suite/model'

const profile = (name: string) => new Uint8Array(readFileSync('public/print/' + name + '.icc'))
// Written by Little CMS, the color engine that most design and print software uses.
const truth = JSON.parse(readFileSync('tests/fixtures/print-inks.json', 'utf8')) as {
  cols: number[][]
  out: Record<string, [number[][], number[][]]>
}
test('inks match a standard color engine, there and back', () => {
  for (const [key, [inks, back]] of Object.entries(truth.out)) {
    const [name, intent] = key.split('/')
    const c = conversion(readProfile(profile(name)), intent as Intent, 'srgb')
    truth.cols.forEach(([r, g, b], n) => {
      const ink = new Float32Array(4)
      c.ink(r / 255, g / 255, b / 255, ink)
      const off = Math.max(...inks[n].map((v, k) => Math.abs(v - ink[k] * 255)))
      assert.ok(off < 12, key + ' ' + [r, g, b] + ' is off by ' + off)
      const seen = c.screen(ink)
      assert.ok(
        Math.max(...back[n].map((v, k) => Math.abs(v - seen[k] * 255))) < 6,
        key + ' back ' + [r, g, b],
      )
    })
  }
})
test('gray can print with black ink alone, and vivid colors are known to miss', () => {
  const p = readProfile(profile('GRACoL2006_Coated1v2'))
  assert.equal(p.name, 'GRACoL2006_Coated1v2')
  const c = conversion(p, 'relative', 'srgb', true),
    ink = new Float32Array(4)
  let last = 2
  for (const v of [0, 0.25, 0.5, 0.75, 1]) {
    c.ink(v, v, v, ink)
    assert.deepEqual([...ink.slice(0, 3)], [0, 0, 0])
    assert.ok(ink[3] < last)
    last = ink[3]
  }
  assert.equal(last, 0)
  c.ink(0, 0, 0, ink)
  assert.equal(ink[3], 1)
  assert.ok(c.miss(0, 0, 1) > 20)
  assert.ok(c.miss(0.6, 0.45, 0.3) < 2)
  assert.ok(inkLab(p, [0, 0, 0, 0])[0] > 95)
  assert.throws(() => readProfile(new Uint8Array(200)), /CMYK/)
})
const inks = Uint8Array.from({ length: 30 * 20 * 4 }, (_, n) => (n * 7) % 256)
const sheet = {
  inks,
  width: 30,
  height: 20,
  dpi: 300,
  profile: profile('SWOP2006_Coated3v2'),
  profileName: 'SWOP',
}
const undo = (data: Uint8Array, row: number) => {
  for (let y = 0; y < data.length; y += row) for (let x = 4; x < row; x++) data[y + x] += data[y + x - 4]
  return data
}
test('a CMYK TIFF holds every ink, its size and the profile', async () => {
  const file = new Uint8Array(await (await writeTiff(sheet)).arrayBuffer()),
    view = new DataView(file.buffer)
  const tags = new Map<number, number>()
  for (let n = 0; n < view.getUint16(8, true); n++) {
    const at = 10 + n * 12,
      short = view.getUint16(at + 2, true) === 3 && view.getUint32(at + 4, true) === 1
    tags.set(view.getUint16(at, true), short ? view.getUint16(at + 8, true) : view.getUint32(at + 8, true))
  }
  assert.deepEqual(
    [256, 257, 262, 277, 332].map((id) => tags.get(id)),
    [30, 20, 5, 4, 1],
  )
  assert.equal(view.getUint32(tags.get(282)!, true) / view.getUint32(tags.get(282)! + 4, true), 300)
  const strip = file.subarray(tags.get(273)!, tags.get(273)! + tags.get(279)!)
  assert.deepEqual(undo(unzlibSync(strip), 120), inks)
  const icc = tags.get(34675)!
  assert.deepEqual(file.subarray(icc, icc + 40), sheet.profile.subarray(0, 40))
})
test('a CMYK PDF has the right paper size and four inks', async () => {
  const file = new Uint8Array(await (await writePdf(sheet)).arrayBuffer()),
    text = Buffer.from(file).toString('latin1')
  assert.match(text, /MediaBox \[0 0 7\.2 4\.8\]/)
  const image = text.indexOf('/Subtype /Image'),
    start = text.indexOf('stream\n', image) + 7,
    length = Number(/\/Length (\d+)/.exec(text.slice(image))![1])
  assert.deepEqual(undo(unzlibSync(file.subarray(start, start + length)), 120), inks)
  const table = Number(/startxref\n(\d+)/.exec(text)![1])
  assert.equal(text.slice(table, table + 4), 'xref')
  for (const [n, row] of [...text.slice(table).matchAll(/^(\d{10}) 00000 n/gm)].entries())
    assert.ok(text.startsWith(n + 1 + ' 0 obj', Number(row[1])))
})
test('wide colors survive a project, and turn back into usual ones', () => {
  const red = vivid('#ff0000')
  assert.ok(isWide(red))
  assert.equal(calm(red), '#ff0000')
  assert.equal(nearest('#123456'), '#123456')
  assert.equal(faded(red, 0.5), 'color(display-p3 1 0 0 / 0.5)')
  assert.equal(faded('#ff8000', 0.5), 'rgba(255,128,0,0.5)')
  for (const c of [
    [0.2, 0.5, 0.9],
    [1, 0, 0],
    [0, 0, 0],
  ] as [number, number, number][])
    fromP3(toP3(c)).forEach((v, k) => assert.ok(Math.abs(v - c[k]) < 1e-3))
  assert.equal(fromWide(toP3([1, 0, 0])), '#ff0000')
  const d = docSchema.parse({
    ...blank('photo'),
    depth: 16,
    gamut: 'display-p3',
    print: { profile: 'swop', intent: 'perceptual' },
    items: [item('shape', 'Red', { color: red, colors: [red, '#000000'] })],
  })
  assert.equal(d.items[0].color, red)
  assert.throws(() => docSchema.parse({ ...blank('photo'), background: 'color(display-p3 1 0 url(x))' }))
})
