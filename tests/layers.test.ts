import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { blank, item, nano, lane, type Source } from '../src/suite/model'
import { layerPlan, copyable } from '../src/suite/layerTransfer'
import { atValue } from '../src/video/timeline'
const settings = { mode: 'Fit canvas' as const, at: 2, seconds: 5, group: true, markers: true }
test('Photo to Video takes only the selected image and its mask, with independent source links', () => {
  const d = blank('photo', 400, 400),
    t = blank('video', 1280, 720)
  const src: Source = {
    id: nano(),
    width: 400,
    height: 400,
    mime: 'image/png',
    name: 'Mark',
    bytes: 30,
    duration: 0,
    project: { id: nano(), version: 1, mode: 'image', kind: 'photo' },
  }
  const mask = { ...src, id: nano() },
    omit = { ...src, id: nano() }
  const logo = item('image', 'Cover', { w: 400, h: 400, x: 200, y: 200, source: src.id, maskSource: mask.id })
  const secret = item('image', 'Private test', { source: omit.id, hidden: true })
  d.items = [logo, secret]
  d.sources = [src, mask, omit]
  assert.deepEqual(
    copyable(d, 'video').map((x) => x.id),
    [logo.id],
  )
  assert.throws(() => layerPlan(t, d, [logo.id, secret.id], settings))
  const { doc, items, lanes, sources } = layerPlan(t, d, [logo.id], settings)
  assert.equal(items.length, 1)
  assert.equal(sources.length, 2)
  assert.equal(items[0].scale, 1.8)
  assert.equal(items[0].x, 640)
  assert.equal(items[0].start, 2)
  assert.equal(items[0].duration, 5)
  assert.equal(items[0].lane, lanes[0].id)
  assert.ok(!JSON.stringify(doc).includes(src.project!.id))
  assert.ok(!JSON.stringify(doc).includes(omit.id))
  assert.equal(layerPlan(doc, d, [logo.id], settings).sources.length, 0)
})
test('Video-to-video import carries mix routing, envelope coordinates, spacing and selected markers', () => {
  const src = blank('video', 1000, 500),
    d = blank('video', 500, 250)
  const a = lane('audio', 'Dialogue'),
    b = lane('audio', 'Song'),
    c = lane('title', 'Watermark')
  b.sound = { duckBy: a.id, duck: 14 }
  src.lanes = [c, b, a]
  src.items = [
    item('audio', 'Narration', { start: 6, duration: 8, lane: a.id }),
    item('audio', 'Bed', { lane: b.id, start: 5, duration: 10 }),
    item('text', 'Logo', {
      x: 120,
      y: 230,
      start: 8,
      duration: 2,
      lane: c.id,
      keys: [
        { id: nano(), at: 0, ease: 'linear', values: { x: 80, scale: 1 } },
        { id: nano(), at: 2, ease: 'linear', values: { x: 320, scale: 2 } },
      ],
    }),
  ]
  src.markers = [1, 6, 10, 21].map((at) => ({ id: nano(), name: 'Scene ' + at, at, color: '#efefef' }))
  const { lanes, items, marks } = layerPlan(
    d,
    src,
    src.items.map((i) => i.id),
    settings,
  )
  assert.deepEqual(
    lanes.map((l) => l.name),
    ['Watermark', 'Song', 'Dialogue'],
  )
  assert.equal(lanes[1].sound!.duckBy, lanes[2].id)
  assert.notEqual(lanes[2].id, a.id)
  assert.deepEqual(
    marks.map((x) => x.at),
    [3, 7],
  )
  assert.deepEqual(
    items.map((i) => i.start),
    [3, 2, 5],
  )
  assert.equal(atValue(items[2], 'x', 1), 100)
  assert.equal(atValue(items[2], 'scale', 1), 0.75)
  const partial = layerPlan(d, src, [src.items[1].id], settings)
  assert.equal(partial.lanes[0].sound?.duckBy, undefined)
  const still = layerPlan(blank('photo', 500, 250), src, [src.items[2].id], settings)
  assert.equal(still.items[0].x, 40)
  assert.equal(still.items[0].keys, undefined)
})
