import { test } from 'node:test'
import assert from 'node:assert/strict'
import { blank, item, nano, docSchema, type Artboard } from '../src/suite/model'
import { artDocument, slotList, syncComponent, instance, detach } from '../src/photo/design'
import { resizeDoc } from '../src/suite/geometry'
import { rotateDoc, cropDoc } from '../src/photo/operations'
import { mergeDoc } from '../src/suite/merge'
import { contextFor } from '../src/suite/assist/protocol'
import { selectSubjects } from '../src/photo/cutout'
test('independent stack placements follow resize, crop, turn and merge, not the original layer', () => {
  const d = blank('photo', 300, 200)
  const title = item('text', 'Label', { x: 25, y: 50, text: 'rain' })
  const other = item('shape', 'Tile')
  d.items = [title, other]
  const a: Artboard = {
    id: nano(),
    name: 'One',
    x: 5,
    y: 10,
    w: 120,
    h: 160,
    background: 'transparent',
    stack: [{ id: other.id }, { id: title.id, dx: 7, dy: 13 }],
  }
  d.artboards = [a, { ...a, id: nano(), name: 'Two', stack: [] }]
  const p = artDocument(d, a)
  assert.deepEqual(
    p.items.map((i) => i.id),
    [other.id, title.id],
  )
  assert.deepEqual([p.items[1].x, p.items[1].y], [27, 53])
  assert.equal(p.background, 'transparent')
  assert.equal(title.x, 25)
  assert.deepEqual(slotList(d, d.artboards[1]), [])
  const c = cropDoc(d, { x: 6, y: 3, w: 150, h: 130 })
  assert.deepEqual(artDocument(c, c.artboards![0]).items, p.items)
  const t = rotateDoc(d),
    x = artDocument(t, t.artboards![0]).items[1]
  assert.deepEqual([x.x, x.y], [160 - 53, 27])
  const q = resizeDoc(d, 600, 400, 'scale'),
    l = artDocument(q, q.artboards![0]).items[1]
  assert.deepEqual([l.x, l.y], [54, 106])
  const mine = structuredClone(d),
    peer = structuredClone(d)
  mine.artboards![0].stack![1].dx = 17
  peer.artboards![0].stack![1].dy = 24
  peer.artboards![1].name = 'Shared'
  const result = mergeDoc(d, mine, peer)
  assert.deepEqual(result.artboards![0].stack![1], { id: title.id, dx: 17, dy: 24 })
  assert.equal(result.artboards![1].name, 'Shared')
  assert.deepEqual(artDocument({ ...d, items: [] }, a).items, [])
  assert.throws(() =>
    docSchema.parse({ ...d, artboards: [{ ...a, stack: [{ id: title.id }, { id: title.id }] }] }),
  )
})
test('linked vector content scales locally, without replacing a peer mask, grade, crop or transform', () => {
  const d = blank('photo', 300, 300)
  const p = item('path', 'Arrow', {
    w: 100,
    h: 100,
    x: 90,
    y: 90,
    path: [
      { x: 0, y: 0 },
      { x: 90, y: 60 },
    ],
  })
  d.items = [p]
  const a = instance(d, p)
  const [master, copy] = a.items
  Object.assign(copy, {
    w: 50,
    h: 200,
    rotation: 25,
    color: '#113344',
    maskFeather: 8,
    grade: { tint: 22 },
    opacity: 0.5,
  })
  const m = syncComponent(a, master, [copy.id], false, true)
  const n = m.items[1]
  assert.deepEqual(n.path, [
    { x: 0, y: 0 },
    { x: 45, y: 120 },
  ])
  assert.deepEqual(
    [n.x, n.y, n.rotation, n.color, n.maskFeather, n.grade, n.opacity],
    [copy.x, copy.y, 25, '#113344', 8, { tint: 22 }, 0.5],
  )
  const detached = detach(m, n)
  assert.throws(() => syncComponent(detached, master, [copy.id], true, false))
  n.locked = true
  assert.throws(() => syncComponent(m, master, [n.id], true, false))
  assert.throws(() => syncComponent(m, master, ['missing'], true, false))
})
test('cutout retains largest or all explicitly marked disconnected subjects, with no row wrap', () => {
  const mask = Uint8Array.from([0, 0, 0, 255, 255, 255, 0, 0, 255, 0, 0, 255])
  const before = mask.slice()
  assert.deepEqual([...selectSubjects(mask, 4, [], 'largest')], [0, 0, 0, 0, 255, 255, 0, 0, 255, 0, 0, 0])
  const mark = { keep: true, radius: 0.02, path: [[0.875, 0.16]] as [number, number][] }
  assert.deepEqual([...selectSubjects(mask, 4, [mark], 'marked')], [0, 0, 0, 255, 0, 0, 0, 0, 0, 0, 0, 0])
  assert.equal(selectSubjects(mask, 4, [mark, { ...mark, keep: false }], 'marked').some(Boolean), false)
  assert.deepEqual(mask, before)
})

test('gradients sync, clipped orphans stay private and large stacks do not travel in assistant context', () => {
  const d = blank('photo', 300, 300)
  const p = item('shape', 'Gradient', { shape: 'gradient', colors: ['#112233', '#ffffff'] })
  d.items = [p]
  const linked = instance(d, p)
  const [a, b] = linked.items
  a.colors = ['#ddd111', '#000000', '#ffffff']
  assert.deepEqual(syncComponent(linked, a, [b.id], true, false).items[1].colors, a.colors)
  b.clipBelow = true
  assert.throws(() => instance(linked, b), /clipping/)
  const board: Artboard = { id: nano(), name: 'Cut', x: 0, y: 0, w: 120, h: 160, stack: [{ id: b.id }] }
  assert.equal(artDocument(linked, board).items.length, 0)
  board.stack!.unshift({ id: a.id })
  assert.equal(artDocument(linked, board).items.length, 2)
  a.hidden = true
  assert.equal(
    artDocument(linked, board).items.some((i) => i.id === b.id),
    false,
  )
  d.artboards = [{ ...board, stack: Array.from({ length: 2000 }, () => ({ id: nano() })) }]
  const ctx = JSON.stringify(contextFor(d, [], 0))
  assert.ok(ctx.length < 3000)
  assert.equal(ctx.includes(d.artboards[0].stack![0].id), false)
})
