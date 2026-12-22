import { test } from 'node:test'
import assert from 'node:assert/strict'
import { type Doc, blank, clipEffects, docSchema, item, nano, transitions } from '../src/suite/model'
import { catalog, cutting, kindOf, transitionName } from '../src/video/transitions'
import { effectNames } from '../src/video/effects'
import { cuts, join, joinLength, neighbours } from '../src/video/joins'
import { makeTitle, titleLooks } from '../src/video/titles'
import { revealing } from '../src/suite/reveal'
import { end } from '../src/video/timeline'
import { changes } from '../src/video/gifFrames'
import { innerSize } from '../src/video/framing'
import { places, recipe } from '../src/video/destinations'

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-4, a + ' is not ' + b)
function movie(offset: number, length = 20) {
  const d = blank('video')
  const src = {
    id: nano(),
    name: 'Take',
    mime: 'video/mp4',
    bytes: 100,
    width: 1920,
    height: 1080,
    duration: length,
    hasAudio: true,
  }
  d.sources = [src]
  const shot = (name: string, start: number) =>
    item('video', name, { source: src.id, lane: d.lanes[2].id, start, duration: 4, offset })
  d.items = [shot('A', 0), shot('B', 4), shot('C', 8)]
  docSchema.parse(d)
  return d
}
const named = (d: Doc, name: string) => d.items.find((i) => i.name === name)!

test('Every transition and effect has a name and a place in the gallery', () => {
  const shown = catalog.flatMap((g) => g.items.map(([id]) => id as string))
  assert.deepEqual([...shown].sort(), transitions.filter((n) => n !== 'none').sort())
  assert.equal(new Set(shown.map((n) => transitionName(n as 'fade'))).size, shown.length)
  assert.deepEqual(Object.keys(effectNames).sort(), [...clipEffects].sort())
})
test('A dissolve overlaps clips with their spare footage and changes back cleanly', () => {
  const d = movie(5),
    [a, b] = d.items
  let r = join(d, a.id, b.id, 'fade', 1)
  docSchema.parse(r.doc)
  assert.equal(r.moved, 0)
  let x = named(r.doc, 'A'),
    y = named(r.doc, 'B')
  near(end(x), 4.5)
  near(y.start, 3.5)
  near(y.offset, 4.5)
  near(y.fadeIn!, 1)
  near(x.audioOut!, 1)
  near(joinLength(x, y), 1)
  assert.equal(x.transitionOut, 'none')
  assert.equal(named(r.doc, 'C').start, 8)
  // A fast move goes on a clean cut, half on each clip.
  r = join(r.doc, a.id, b.id, 'whip-left', 0.6)
  x = named(r.doc, 'A')
  y = named(r.doc, 'B')
  near(end(x), 4)
  near(y.start, 4)
  near(x.fadeOut! + y.fadeIn!, 0.6)
  assert.equal(x.audioOut, 0)
  assert.equal(cutting(x, 3.9)?.side, 'out')
  assert.equal(cutting(y, 4.1)?.side, 'in')
  assert.equal(cutting(y, 5), undefined)
  // Both clips move in a push.
  r = join(r.doc, a.id, b.id, 'push-up', 1)
  assert.equal(named(r.doc, 'A').transitionOut, 'push-up')
  r = join(r.doc, a.id, b.id, 'none', 0)
  assert.deepEqual(
    r.doc.items.map((i) => [i.start, i.duration, i.offset, i.fadeIn || 0, i.fadeOut || 0]),
    [
      [0, 4, 5, 0, 0],
      [4, 4, 5, 0, 0],
      [8, 4, 5, 0, 0],
    ],
  )
})
test('Without spare footage, later clips on the track close up', () => {
  const d = movie(0, 4)
  d.items.push(item('text', 'Title', { lane: d.lanes[0].id, start: 8 }))
  const r = join(d, d.items[0].id, d.items[1].id, 'wipe', 1)
  near(r.moved, 1)
  near(named(r.doc, 'B').start, 3)
  near(named(r.doc, 'C').start, 7)
  assert.equal(named(r.doc, 'Title').start, 8)
  near(joinLength(named(r.doc, 'A'), named(r.doc, 'B')), 1)
  docSchema.parse(r.doc)
})
test('Finds cuts and neighbours, and leaves locked or separate clips alone', () => {
  const d = movie(2)
  assert.equal(cuts(d, d.lanes[2].id).length, 2)
  assert.equal(neighbours(d, d.items[1]).before?.name, 'A')
  assert.equal(neighbours(d, d.items[1]).after?.name, 'C')
  d.items[2].start = 9
  assert.equal(neighbours(d, d.items[1]).after, undefined)
  assert.throws(() => join(d, d.items[1].id, d.items[2].id, 'fade', 1), /follow each other/)
  d.items[0].locked = true
  assert.equal(neighbours(d, d.items[1]).before, undefined)
  assert.equal(kindOf('fade'), 'over')
})
test('Clips layered on one track keep their lengths and get their own entrances', () => {
  const d = movie(5)
  d.items = [
    { ...d.items[0], duration: 10 },
    { ...d.items[1], start: 5, duration: 7 },
  ]
  const [a, b] = d.items
  assert.equal(cuts(d, b.lane!).length, 0)
  assert.equal(neighbours(d, b).before, undefined)
  assert.throws(() => join(d, a.id, b.id, 'fade', 0.6), /follow each other/)
  // Still layers once the upper clip has an entrance of its own.
  d.items[1] = { ...b, transitionIn: 'fade', fadeIn: 0.6 }
  assert.equal(neighbours(d, d.items[1]).before, undefined)
})
test('Titles fit wide, tall and square movies', () => {
  for (const [w, h] of [
    [1920, 1080],
    [1080, 1920],
    [1000, 1000],
  ])
    for (const name of Object.keys(titleLooks)) {
      const d = blank('video', w, h)
      d.items = makeTitle(d, name, 2, d.lanes[0].id)
      docSchema.parse(d)
      for (const i of d.items)
        assert.ok(i.x - i.w / 2 >= -1 && i.x + i.w / 2 <= w + 1, name + ' is wider than the movie')
    }
  const t = item('text', 'T', { text: 'Hello', titleReveal: 'Rise', start: 1 })
  assert.ok(revealing(t, 1.2))
  assert.ok(!revealing(t, 3.5))
  assert.ok(!revealing({ ...t, titleReveal: 'Letters' }, 1.2))
})
test('Exports fit each app and keep still parts of a GIF', () => {
  for (const place of places) {
    const r = recipe({ width: 1920, height: 1080, fps: 24 }, place)
    assert.ok(r.width % 2 === 0 && r.height % 2 === 0)
    assert.equal(r.reshape, place !== 'YouTube')
  }
  assert.deepEqual(recipe({ width: 3840, height: 2160, fps: 60 }, 'YouTube'), {
    width: 3840,
    height: 2160,
    fps: 60,
    mbps: 60,
    reshape: false,
  })
  assert.deepEqual(innerSize({ width: 1920, height: 1080 }, 1080, 1920, 'Fill'), { w: 3413, h: 1920 })
  assert.deepEqual(innerSize({ width: 1920, height: 1080 }, 1080, 1920, 'Bars'), { w: 1080, h: 608 })
  const shown = new Uint8ClampedArray(8)
  const a = new Uint8ClampedArray([10, 20, 30, 255, 200, 0, 0, 255])
  assert.equal(changes(a, shown, true).fresh.length, 8)
  const b = new Uint8ClampedArray([11, 20, 30, 255, 0, 200, 0, 255])
  const next = changes(b, shown, false)
  assert.deepEqual([...next.kept], [1, 0])
  assert.deepEqual([...next.fresh], [0, 200, 0, 255])
  // Slow drift is measured from what is on screen, so it cannot build up.
  assert.equal(shown[0], 10)
})
