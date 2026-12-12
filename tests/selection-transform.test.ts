import { test } from 'node:test'
import assert from 'node:assert/strict'
import { blank, nano, item, docSchema } from '../src/suite/model'
import {
  sharedBox,
  transformSet,
  transformItem,
  handles,
  bounds,
  enclose,
  toWorld,
} from '../src/suite/geometry'
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.00001, String(a) + ' vs ' + String(b))

test('Multi-selection corners keep the opposing corner fixed and preserve editable strokes', () => {
  const layer = item('draw', 'Ink', {
    x: 41,
    y: 13,
    w: 78,
    h: 22,
    rotation: 39,
    scale: 0.8,
    strokes: [
      {
        id: nano(),
        color: '#33ccff',
        mode: 'paint',
        size: 8,
        opacity: 1,
        softness: 0,
        points: [
          { x: 0, y: 0 },
          { x: 17, y: 19 },
        ],
      },
    ],
  })
  const title = item('text', 'Type', { x: 105, y: 16, w: 62, h: 24, text: 'Live' })
  const list = [layer, title]
  const box = sharedBox(list)!
  const start = handles(box, 1).find((h) => h.k === 'nw')!
  const at = { x: start.x - box.w / 2, y: start.y - box.h / 2 }
  const resized = transformItem(box, 'nw', start, at, true, false)
  const result = transformSet(list, box, resized)
  const old = enclose(list.map(bounds)),
    next = enclose(result.map(bounds))
  near(next.w, 1.5 * old.w)
  near(next.x + next.w, old.x + old.w)
  near(next.y + next.h, old.y + old.h)
  assert.equal(result[0].strokes, layer.strokes)
  assert.equal(result[1].text, 'Live')
  assert.ok(docSchema.safeParse({ ...blank('photo'), items: result }).success)
})
test('Group flips reflect all transformed corners in world space', () => {
  const list = [
    item('shape', 'A', { x: 45, y: 34, rotation: 62, scale: 1.5 }),
    item('text', 'B', { x: 16, y: 12, rotation: -20, flipX: true }),
  ]
  const b = sharedBox(list)!
  const result = transformSet(list, b, { ...b, flipX: true })
  list.forEach((i, j) => {
    for (const p of [
      { x: 0, y: 0 },
      { x: i.w, y: i.h },
      { x: 23, y: 17 },
    ]) {
      const old = toWorld(i, p),
        next = toWorld(result[j], p)
      near(next.x, 2 * b.x - old.x)
      near(next.y, old.y)
    }
  })
  const turn = transformSet(list, b, { ...b, rotation: 90 })
  near(turn[0].x, b.x - list[0].y + b.y)
  near(turn[0].y, b.y + list[0].x - b.x)
  assert.equal(turn[0].rotation, 152)
})
