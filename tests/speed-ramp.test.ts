import { test } from 'node:test'
import assert from 'node:assert/strict'
import { blank, docSchema, item, nano, type RampPoint, type Source } from '../src/suite/model'
import {
  follow,
  latestOffset,
  rampShapes,
  setRamp,
  shapeRamp,
  sourceEnd,
  sourceTime,
  speedAt,
  speedValues,
  timeOf,
  topSpeed,
  type RampShape,
} from '../src/video/speed'
import { changeSpeed, end, slip, split, trim } from '../src/video/timeline'
import { replaceMedia } from '../src/suite/replace'

const near = (a: number, b: number, by = 1e-6) => assert.ok(Math.abs(a - b) <= by, a + ' is not ' + b)
const source = (duration = 20): Source => ({
  id: nano(),
  name: 'Run',
  mime: 'video/mp4',
  bytes: 1000,
  width: 1920,
  height: 1080,
  duration,
})
const clip = (src: Source) =>
  item('video', 'Run', { source: src.id, start: 2, duration: 8, offset: 3, fadeIn: 0.5, audioOut: 0.5 })
const shapes = Object.keys(rampShapes) as RampShape[]

test('A ramp keeps the footage, moves the end and stays reversible', () => {
  const i = clip(source())
  for (const name of shapes) {
    const q = setRamp(i, shapeRamp(i, name, nano))
    near(q.offset, 3)
    near(sourceEnd(q), 11)
    assert.equal(q.fadeIn, 0.5)
    let last = -1
    for (let t = q.start; t <= end(q); t += 0.013) {
      const s = sourceTime(q, t)
      assert.ok(s > last)
      last = s
      near(timeOf(q, s), t)
      // The reported speed is the slope of the footage over time.
      const h = 1e-5
      near((sourceTime(q, t + h) - sourceTime(q, t)) / h, speedAt(q, t), 0.01 * topSpeed(q))
    }
    const back = setRamp(q)
    near(back.duration, i.duration)
    assert.equal(back.ramp, undefined)
  }
})
test('Points hold, change steadily or ease', () => {
  const i = { ...clip(source()), start: 0, offset: 0 }
  const points = (ease: RampPoint['ease']): RampPoint[] => [
    { id: nano(), at: 2, speed: 1, ease },
    { id: nano(), at: 6, speed: 4, ease: 'smooth' },
  ]
  const hold = setRamp(i, points('hold'))
  near(hold.duration, 2 + 4 + 2 / 4)
  near(speedAt(hold, 5.99), 1)
  near(speedAt(hold, 6.01), 4)
  const steady = setRamp(i, points('linear'))
  near(steady.duration, 2 + (4 / 3) * Math.log(4) + 0.5)
  const smooth = setRamp(i, points('smooth'))
  near(speedAt(smooth, 2.0001), 1, 0.001)
  assert.ok(smooth.duration > 3 && smooth.duration < 6.5)
  // One point is a constant speed, multiplied by the overall speed.
  near(setRamp({ ...i, speed: 2, duration: 4 }, points('hold').slice(1)).duration, 1)
})
test('Trims, splits, slips and speed changes keep the ramp on the same action', () => {
  const src = source(),
    i = clip(src),
    q = setRamp(i, shapeRamp(i, 'Hero', nano))
  const d = blank('video')
  d.sources = [src]
  const placed = { ...q, lane: d.lanes[2].id }
  d.items = [placed]
  docSchema.parse(d)
  const cut = split(d, [placed.id], 4).doc.items
  assert.equal(cut.length, 2)
  near(sourceEnd(cut[0]), cut[1].offset)
  near(end(cut[1]), end(q))
  for (const t of [2.5, 3.9, 4, 4.5, end(q) - 0.1]) {
    const part = cut.find((c) => t >= c.start - 1e-9 && t < end(c))!
    near(sourceTime(part, t), sourceTime(q, t))
  }
  const short = trim(q, 3, 5, 30, src),
    again = trim(short, 2, end(q), 30, src)
  near(again.offset, 3)
  near(again.duration, q.duration)
  // Dragging an end far out stops where the footage does.
  near(sourceEnd(trim(q, 2, 500, 30, src)), src.duration)
  near(trim(q, 0, end(q), 30, src).start, Math.max(0, timeOf(q, 0)))
  const far = slip(q, src, 100)
  near(sourceEnd(far), src.duration)
  near(far.offset, latestOffset(q, src.duration))
  const fast = changeSpeed(q, 2)
  near(fast.duration, q.duration / 2)
  near(sourceEnd(fast), sourceEnd(q))
})
test('Animation follows the picture and joined clips follow the new end', () => {
  const i = {
    ...clip(source()),
    lane: 'a',
    keys: [
      { id: nano(), at: 0, ease: 'linear' as const, values: { x: 0 } },
      { id: nano(), at: 4, ease: 'linear' as const, values: { x: 10 } },
      { id: nano(), at: 8, ease: 'linear' as const, values: { x: 20 } },
    ],
  }
  const q = setRamp(i, shapeRamp(i, 'Speed up', nano))
  near(sourceTime(q, q.start + q.keys![1].at), 7)
  near(q.keys![2].at, q.duration)
  const next = item('image', 'Next', { lane: 'a', start: 10 }),
    later = item('image', 'Later', { lane: 'a', start: 20 }),
    other = item('image', 'Other', { lane: 'b', start: 10 })
  const moved = follow([i, next, later, other], i, q, () => true)
  near(moved[1].start, end(q))
  near(moved[2].start, 20 + q.duration - 8)
  assert.equal(moved[3].start, 10)
  // A gap after the clip is kept, and nothing moves.
  assert.equal(follow([i, later], i, q, () => true)[1].start, 20)
})
test('Replacing footage checks how much of it a ramp uses', () => {
  const src = source(),
    d = blank('video')
  const i = { ...clip(src), lane: d.lanes[2].id }
  const q = setRamp(i, shapeRamp(i, 'Hero', nano))
  d.sources = [src]
  d.items = [q]
  assert.throws(() => replaceMedia(d, src, source(9)), /shorter/)
  const fitted = replaceMedia(d, src, source(9), true).items[0]
  near(sourceEnd(fitted), 9, 1e-5)
})
test('Live sound uses up the same footage as the picture, even across a jump', () => {
  const src = source(5)
  const i = setRamp(item('video', 'Run', { source: src.id, duration: 5 }), [
    { id: nano(), at: 0, speed: 8, ease: 'hold' },
    { id: nano(), at: 4, speed: 0.1, ease: 'hold' },
  ])
  near(i.duration, 10.5)
  for (const from of [0, 0.3]) {
    const length = i.duration - from,
      values = speedValues(i, from, length),
      gap = length / (values.length - 1)
    let at = sourceTime(i, from)
    for (let j = 1; j < values.length; j++) {
      at += ((values[j - 1] + values[j]) / 2) * gap
      near(at, sourceTime(i, from + j * gap), 0.05)
    }
    near(at, 5, 0.001)
  }
})
