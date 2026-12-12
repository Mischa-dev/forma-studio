import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { type Keyframe, type Item, blank, docSchema, nano, item } from '../src/suite/model'
import { resizeDoc } from '../src/suite/geometry'
import { mergeDoc } from '../src/suite/merge'
import { trim, changeSpeed, setKey, split } from '../src/video/timeline'
import { track, atValue, curveOf, speed } from '../src/video/animation/curves'
import {
  addKey,
  preset,
  presets,
  shift,
  bend,
  automatic,
  paste,
  copyLine,
  shapeAll,
} from '../src/video/animation/keys'

const key = (at: number, values: Keyframe['values']): Keyframe => ({ id: nano(), at, values, ease: 'smooth' })
const original = () =>
  item('text', 'Title', {
    duration: 4,
    start: 2,
    keys: [
      key(0, { x: 0, y: 60, scale: 1, opacity: 0.4, volume: 1 }),
      key(1, { volume: 0 }),
      key(1.9, { y: 20, scale: 1.45 }),
      key(2.4, { volume: 1, opacity: 1 }),
      key(4, { y: 100, x: 400, scale: 1, opacity: 0.5 }),
    ],
  })
const sequence = blank('video', 800, 600)
const document = (i: Item) => ({ ...sequence, items: [{ ...i, lane: sequence.lanes[0].id }] })
function near(a: number, b: number, eps = 0.0001) {
  assert.ok(Math.abs(a - b) < eps, a + ' should be ' + b)
}
function same(a: Item, b: Item, from: number, to: number) {
  for (let n = 0; n <= 240; n++)
    for (const ch of ['x', 'y', 'opacity', 'scale', 'volume'] as const) {
      const t = from + ((to - from) * n) / 240
      near(atValue(a, ch, t - a.start), atValue(b, ch, t - b.start))
    }
}
test('All easing presets maintain their trajectories when a clip is cut, trimmed twice or a knot is inserted', () => {
  const q = original()
  for (const name of presets) {
    const i = { ...q, keys: shapeAll(q, 'x', name) }
    const cropped = trim(i, i.start + 0.37, i.start + 3.279, 30)
    docSchema.parse(document(cropped))
    same(i, cropped, i.start + 0.37, i.start + 3.279)
    const more = trim(cropped, i.start + 0.461, i.start + 2.777, 30)
    same(i, more, i.start + 0.461, i.start + 2.777)
    const [a, b] = split(document(i), [i.id], i.start + 1.5).doc.items
    same(i, a, i.start, i.start + 1.5)
    same(i, b, i.start + 1.5, i.start + 4)
    const plus = { ...i, keys: addKey(i, 'x', 1.341) }
    same(i, plus, i.start, i.start + 4)
    docSchema.parse(document(plus))
  }
})
test('Independent channel handles have continuous time and can share a frame without moving other keys', () => {
  const i = original(),
    [a, b] = track(i, 'x')
  const altered = { ...i, keys: bend(i, 'x', a.id, 'a', 1, 500) }
  const x = atValue(altered, 'x', 1)
  assert.ok(x > 200)
  near(atValue(i, 'y', 1), atValue(altered, 'y', 1))
  const p = { ...altered, keys: shift(altered, 'x', a.id, 1, 25, 30) }
  assert.equal(track(p, 'x')[0].at, 1)
  assert.equal(track(p, 'y')[0].at, 0)
  assert.equal(track(p, 'volume')[1].id, track(p, 'x')[0].id)
  assert.equal(track(p, 'x')[1].id, b.id)
  assert.equal(curveOf(track(p, 'x')[0], 'x').mode, 'bezier')
  const reset = setKey(p, 3, 30, { volume: 0.4 }, 'hold')
  assert.equal(curveOf(track(reset, 'x')[0], 'x').mode, 'bezier')
  near(atValue(reset, 'volume', 1.3), 0.4)
  const framed = resizeDoc(document(altered), 1200, 900, 'scale')
  near(atValue(framed.items[0], 'x', 1), x * 1.5)
  near(atValue(framed.items[0], 'y', 1), atValue(i, 'y', 1) * 1.5)
  const stretched = changeSpeed(altered, 0.5)
  near(atValue(stretched, 'x', 2), x)
  const other = item('text', 'Copy', { duration: 1, keys: [key(0.55, { rotation: 45 })] })
  const transfer = { ...other, keys: paste(other, copyLine(altered, 'x')) }
  near(atValue(transfer, 'x', 0.25), x)
  assert.equal(track(transfer, 'rotation').length, 1)
  docSchema.parse(document(transfer))
})
test('Tangent smoothing preserves straight ramps, levels off at reversals, and joined handles agree', () => {
  const q = item('image', 'Art', {
    duration: 5,
    keys: [0, 1, 2, 3, 4, 5].map((n, j) => key(n, { x: [10, 20, 30, 40, 30, 10][j] })),
  })
  const line = { ...q, keys: automatic(q, 'x') }
  near(speed(line, 'x', 1.2), 10)
  near(speed(line, 'x', 3), 0)
  near(speed(line, 'x', 0), 0)
  const joint = { ...q, keys: bend(q, 'x', q.keys![1].id, 'a', 1.5, 25, true) }
  near(speed(joint, 'x', 1 - 1e-7), speed(joint, 'x', 1 + 1e-7), 0.0001)
  near(speed(joint, 'x', 1), 10)
})
test('Animation controls respect per-channel value bounds and simultaneous x and y edits survive rebase', () => {
  const i = original()
  const o = track(i, 'opacity')
  const p = preset('opacity', o[0], o[1], 'Spring')
  assert.equal(p.mode, 'bezier')
  const layer = { ...i, keys: shapeAll(i, 'opacity', 'Spring') }
  for (let n = 0; n <= 400; n++) {
    const a = atValue(layer, 'opacity', n / 100)
    assert.ok(a >= 0 && a <= 1)
  }
  const a = { ...i, keys: shapeAll(i, 'x', 'Whip') },
    b = { ...i, keys: shapeAll(i, 'y', 'Back') }
  const base = document(i)
  const merged = mergeDoc(base, document(a), document(b))
  near(atValue(merged.items[0], 'x', 0.9), atValue(a, 'x', 0.9))
  near(atValue(merged.items[0], 'y', 0.8), atValue(b, 'y', 0.8))
  docSchema.parse(merged)
  assert.ok(
    !docSchema.safeParse(
      document({
        ...i,
        keys: [{ ...i.keys?.[0]!, curves: { x: { mode: 'bezier', a: [2, 0], b: [1, 0] } } }],
      }),
    ).success,
  )
})
