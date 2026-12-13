import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createVisual, docSchema, planChanges, searchLibrary } from '../src/sdk'
import { assets } from '../src/suite/creative'
import { item } from '../src/suite/model'
import { rotateDoc, cropDoc } from '../src/photo/operations'
import { resizeDoc } from '../src/suite/geometry'
import { levels, quietRanges, cutQuiet } from '../src/video/quiet'

test('Every original asset inserts as editable native layers in all supported editors', () => {
  for (const kind of ['photo', 'board', 'video'] as const) {
    const d = createVisual(kind)
    for (const asset of assets.filter((a) => !a.only || a.only === kind)) {
      const result = planChanges(d, [], 0.25, {
        answer: '',
        actions: [{ op: 'asset', id: asset.id, title: 'Mirage' }],
      })
      assert.ok(result.selection.length, asset.id)
      assert.ok(docSchema.safeParse(result.doc).success, asset.id)
      assert.equal(result.doc.items.length, result.selection.length)
      assert.ok(result.doc.items.every((x) => !x.locked && !x.source))
      if (kind === 'video') assert.ok(result.doc.items.every((x) => x.start === 0.25 && x.lane))
    }
  }
  assert.equal(searchLibrary('visual', 'song').items.length, 1)
})
test('Artboard guides follow rotate, scale and crop', () => {
  const d = planChanges(createVisual('photo', 800, 400), [], 0, {
    answer: '',
    actions: [{ op: 'artboard', name: 'Mix', x: 100, y: 20, w: 150, h: 200 }],
  }).doc
  const original = d.artboards![0]
  assert.deepEqual(rotateDoc(rotateDoc(d), true).artboards![0], original)
  const resized = resizeDoc(d, 1600, 800, 'scale')
  assert.equal(resized.artboards![0].w, 300)
  assert.equal(cropDoc(d, original).artboards![0].x, 0)
})
test('Stereo gap analysis honors source offset, speed, padding, frame boundaries, track locks and markers', () => {
  const d = createVisual('video')
  const clip = item('audio', 'Voice', {
    start: 3,
    duration: 3,
    offset: 1,
    speed: 2,
    lane: d.lanes.at(-1)!.id,
  })
  const side = item('shape', 'Locked', { lane: d.lanes[0].id, locked: true, start: 6 })
  d.items = [clip, side]
  d.markers = [{ id: 'm', at: 6, name: 'Outro', color: '#aabbcc' }]
  const right = new Float32Array(7000).fill(0.6)
  right.fill(0, 3000, 5000)
  const scan = levels(
    {
      sampleRate: 1000,
      numberOfChannels: 2,
      length: right.length,
      getChannelData: (k) => (k ? right : new Float32Array(right.length)),
    },
    0,
    clip,
  )
  const gaps = quietRanges(scan, 30, -40, 0.45, 0.1)
  assert.deepEqual(gaps, [{ start: 4.1, end: 4.9 }])
  const after = cutQuiet(d, clip, gaps, 'Extract')
  assert.equal(after.items.length, 3)
  assert.ok(Math.abs(after.markers[0].at - 5.2) < 1e-6)
  assert.equal(after.items[2], side)
  assert.equal(cutQuiet(d, clip, gaps, 'Lift').markers[0].at, 6)
  assert.deepEqual(
    quietRanges(
      scan.map((x) => ({ ...x, db: -110 })),
      30,
    ),
    [],
  )
  assert.equal(d.items.length, 2)
})
