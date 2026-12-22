import test from 'node:test'
import { strict as assert } from 'node:assert'
import { blank, docSchema, item, type Item } from '../src/suite/model'
import { looksOf, lookAt, restyle, restyleAll, retext, stretches } from '../src/suite/richText'
import { layoutText } from '../src/suite/textLayout'
import { groupItems, layerRows, pathOf, renameGroup, ungroupItems, withPath } from '../src/suite/groups'
import { copyItems, sized } from '../src/suite/geometry'
import { releaseItems, wrapItems } from '../src/photo/smart'
import { bendText, bends, ellipse, textInside } from '../src/vector/shapes'
import { curveBounds, measureCurve } from '../src/vector/curves'

// Every letter is half as wide as its size, which makes layouts easy to check.
const ctx = () => {
  let size = 10
  return {
    save() {},
    restore() {},
    letterSpacing: '0px',
    set font(v: string) {
      size = parseFloat(/([\d.]+)px/.exec(v)![1])
    },
    measureText(s: string) {
      return {
        width: s.length * (size / 2 + parseFloat(this.letterSpacing)),
        actualBoundingBoxAscent: size * 0.7,
        actualBoundingBoxDescent: size * 0.2,
      }
    },
  } as unknown as CanvasRenderingContext2D
}
const text = (t: string, more: Partial<Item> = {}) =>
  item('text', 'Text', { text: t, w: 400, h: 100, size: 20, color: '#ffffff', align: 'left', ...more })

test('styles join, split and disappear when they match the rest', () => {
  let i = text('Summer night market')
  i = { ...i, styles: restyle(i, 0, 6, { color: '#ff0000' }) }
  i = { ...i, styles: restyle(i, 6, 12, { color: '#ff0000' }) }
  assert.deepEqual(i.styles, [{ from: 0, to: 12, color: '#ff0000' }])
  i = { ...i, styles: restyle(i, 3, 8, { size: 40 }) }
  assert.deepEqual(i.styles, [
    { from: 0, to: 3, color: '#ff0000' },
    { from: 3, to: 8, color: '#ff0000', size: 40 },
    { from: 8, to: 12, color: '#ff0000' },
  ])
  assert.equal(lookAt(i, 4).size, 40)
  assert.equal(lookAt(i, 14).color, '#ffffff')
  assert.equal(stretches(i).length, 4)
  assert.equal(looksOf(i).length, 4)
  assert.deepEqual(restyleAll(i, { color: '#00ff00' }).styles, [{ from: 3, to: 8, size: 40 }])
  assert.equal(restyle(i, 0, 19, { color: '#ffffff', size: 20 }), undefined)
  assert.ok(docSchema.parse({ ...blank('photo'), items: [i] }).items[0].styles)
})
test('editing the words keeps each style on its own letters', () => {
  const i = text('Hello big world', { styles: [{ from: 6, to: 9, weight: 900 }] })
  const styled = (t: string) => (retext(i, t) || []).map((s) => t.slice(s.from, s.to))
  assert.deepEqual(styled('Oh, Hello big world'), ['big'])
  assert.deepEqual(styled('Hello bigger world'), ['bigger'])
  assert.deepEqual(styled('Hello small world'), ['small'])
  assert.deepEqual(styled('Hello world'), [])
  assert.deepEqual(styled('Hello big'), ['big'])
})
test('mixed lines wrap by their real width and grow with their largest letter', () => {
  const same = text('aaaa bbbb cccc', { w: 100 })
  const lines = layoutText(ctx(), same)
  assert.deepEqual(
    lines.map((l) => same.text!.slice(l.from, l.to)),
    ['aaaa bbbb', 'cccc'],
  )
  assert.ok(Math.abs(lines[1].y - lines[0].y - 20 * 1.14) < 1e-6)
  const big = { ...same, styles: [{ from: 5, to: 9, size: 40 }] }
  const mixed = layoutText(ctx(), big)
  assert.deepEqual(
    mixed.map((l) => big.text!.slice(l.from, l.to)),
    ['aaaa', 'bbbb', 'cccc'],
  )
  assert.equal(mixed[1].size, 40)
  assert.equal(mixed[1].width, 80)
  // Blank lines keep their height.
  assert.equal(layoutText(ctx(), text('a\n\nb', { styles: [{ from: 0, to: 1, italic: true }] })).length, 3)
})
test('text inside a shape stays inside it', () => {
  const shape = item('path', 'Circle', {
    x: 200,
    y: 200,
    w: 300,
    h: 300,
    contours: [ellipse(0, 0, 300, 300)],
  })
  const i = {
    ...textInside(shape, '#ffffff'),
    text: 'some words that go round and round '.repeat(6).trim(),
    size: 14,
  }
  const c = curveBounds(i.contours!),
    r = c.w / 2,
    lines = layoutText(ctx(), i)
  assert.equal(lines.at(-1)!.to, i.text.length)
  assert.ok(lines.length > 3)
  for (const l of lines)
    for (const x of [l.x, l.x + l.width])
      assert.ok(Math.hypot(x - c.x - r, l.y - 5 - c.y - r) <= r + 0.5, 'A line leaves the circle')
  const widths = lines.map((l) => l.width)
  assert.ok(Math.max(...widths) > widths[0])
})
test('bent text gets a curve about as long as its words', () => {
  for (const bend of bends) {
    const patch = bendText(text('Around we go'), bend, 120)
    const long = measureCurve(patch.contours![0]).length
    assert.ok(long > 118 && long < 170, bend + ' is ' + long)
    docSchema.parse({ ...blank('photo'), items: [{ ...text('Around we go'), ...patch }] })
  }
})
test('resizing scales every style', () => {
  const i = text('ab', { styles: [{ from: 0, to: 1, size: 40, tracking: 2 }] })
  assert.deepEqual(sized(i, 800, 200, true).styles, [{ from: 0, to: 1, size: 80, tracking: 4 }])
})

const layers = (n: number) => Array.from({ length: n }, (_, k) => item('shape', 'L' + k, { x: k * 20 }))
const ids = (...i: Item[]) => new Set(i.map((q) => q.id))
const names = (i: Item) => pathOf(i).map((g) => g.name)
const folder = (name: string) => ({ id: name.toLowerCase(), name })
test('groups go inside groups and come apart one at a time', () => {
  let items = layers(4)
  items = groupItems(items, ids(items[0], items[1]), folder('Eyes'))
  items = groupItems(items, ids(items[0], items[1], items[2]), folder('Face'))
  assert.deepEqual(items.map(names), [['Face', 'Eyes'], ['Face', 'Eyes'], ['Face'], []])
  // Two layers of a group become a group inside it.
  items = groupItems(items, ids(items[1], items[2]), folder('Mix'))
  assert.deepEqual(items.map(names), [['Face', 'Eyes'], ['Face', 'Mix', 'Eyes'], ['Face', 'Mix'], []])
  docSchema.parse({ ...blank('photo'), items })
  assert.deepEqual(names(renameGroup(items[2], 'mix', 'Blend')), ['Face', 'Blend'])
  const all = ids(items[0], items[1], items[2])
  items = ungroupItems(items, all)
  assert.deepEqual(items.map(names), [['Eyes'], ['Mix', 'Eyes'], ['Mix'], []])
  items = ungroupItems(items, ids(items[1], items[2]))
  assert.deepEqual(items.map(names), [['Eyes'], ['Eyes'], [], []])
  assert.ok(ungroupItems(items, ids(items[0], items[1])).every((i) => !i.group && !i.groupName && !i.nest))
})
test('copies, smart objects and the layer list keep nested groups', () => {
  const items = layers(3).map((i, n) => withPath(i, n < 2 ? [folder('A'), folder('B')] : [folder('A')]))
  const copies = copyItems(items, 5, 5)
  assert.deepEqual(copies.map(names), items.map(names))
  assert.equal(copies[0].nest![0].id, copies[1].nest![0].id)
  assert.notEqual(copies[0].nest![0].id, 'b')
  assert.notEqual(copies[0].group, 'a')
  assert.equal(copies[0].group, copies[2].group)
  const d = { ...blank('photo', 400, 400), items }
  const { doc, layer } = wrapItems(d, [items[0].id, items[1].id])
  assert.deepEqual(names(layer), ['A', 'B'])
  assert.ok(layer.smart!.items.every((i) => !i.group))
  docSchema.parse(doc)
  assert.deepEqual(releaseItems(doc, layer).doc.items.map(names), items.map(names))
  const rows = layerRows(items, [])
  assert.deepEqual(
    rows.map((r) => r.headings.map((h) => h.name + h.depth)),
    [['A0'], ['B1'], []],
  )
  const closed = layerRows(items, ['a'])
  assert.ok(closed.every((r) => r.hidden))
  assert.deepEqual(
    closed.flatMap((r) => r.headings.map((h) => h.name)),
    ['A'],
  )
})
test('taking a smart object apart keeps its layers together and its groups inside', () => {
  const inside = layers(3).map((i, n) => (n < 2 ? withPath(i, [folder('Pair')]) : i))
  const d = { ...blank('photo', 400, 400), items: inside }
  const { doc, layer } = wrapItems(
    d,
    inside.map((i) => i.id),
  )
  const out = releaseItems(doc, layer)
  assert.deepEqual(
    out.items.map((i) => names(i).at(-1)),
    ['Pair', 'Pair', 'Smart object'],
  )
  assert.equal(new Set(out.items.map((i) => i.group)).size, 1)
})
