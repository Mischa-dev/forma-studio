import test from 'node:test'
import assert from 'node:assert/strict'
import { item, blank, nano, docSchema } from '../src/suite/model'
import { windowAt, windowKey, createWindow, stillWindows } from '../src/suite/windows'
import { split, trim, changeSpeed } from '../src/video/timeline'
import { pyramid, trackStep } from '../src/video/tracker'
const almost = (a: number, b: number, eps = 0.00001) => assert.ok(Math.abs(a - b) < eps, a + ' vs ' + b)
function scene(x = 0, y = 0, angle = 0, s = 1, change = 0) {
  const w = 380,
    h = 256
  const pixels = new Uint8ClampedArray(w * h * 4),
    cos = Math.cos(angle),
    sin = Math.sin(angle)
  for (let k = 0; k < w * h; k++) {
    const a = (k % w) - w / 2 - x,
      b = Math.floor(k / w) - h / 2 - y
    const u = (cos * a + sin * b) / s,
      v = (cos * b - sin * a) / s
    const value =
      100 +
      change +
      Math.sin(u * 0.42 + Math.cos(v * 0.27)) * 30 +
      Math.cos(v * 0.64) * 18 +
      Math.sin((u + v) * 0.17) * 14 +
      Math.sin(Math.hypot(u, v) * 0.45) * 46
    pixels[k * 4] = value
    pixels[k * 4 + 1] = value
    pixels[k * 4 + 2] = value
    pixels[k * 4 + 3] = 255
  }
  return pyramid(pixels, w, h)
}
test('local tracker estimates translation despite changing exposure', () => {
  const m = createWindow()
  const track = trackStep(scene(), scene(15, -7, 0, 1, 22), m, m.keys[0], 1 / 30, 'Position')
  assert.ok(track)
  almost(track.key.x, 0.5 + 15 / 380, 0.003)
  almost(track.key.y, 0.5 - 7 / 256, 0.003)
  assert.ok(track.confidence > 0.48)
})
test('joint similarity fit, low detail rejection and limited ROI', () => {
  const m = createWindow()
  m.shape = 'Polygon'
  const a = scene(),
    b = scene(-7, 4, 0.042, 1.038)
  const track = trackStep(a, b, m, m.keys[0], 1 / 24, 'Rotation')
  assert.ok(track)
  almost(track.key.x, 0.5 - 7 / 380, 0.005)
  almost(track.key.y, 0.5 + 4 / 256, 0.005)
  almost(track.key.angle, (0.042 * 180) / Math.PI, 1.1)
  almost(track.key.w, 0.32 * 1.038, 0.012)
  const blank = pyramid(new Uint8ClampedArray(380 * 256 * 4), 380, 256)
  assert.equal(trackStep(blank, b, m, m.keys[0], 0, 'Position'), undefined)
  assert.equal(trackStep(a, blank, m, m.keys[0], 0, 'Position'), undefined)
})
test('animated effect interpolation survives trim, cut, freeze and retiming', () => {
  const m = createWindow()
  const mask = windowKey(m, { ...m.keys[0], x: 0.95, angle: 90, at: 6 }, 24)
  const d = blank('video')
  const id = nano()
  d.sources = [{ id, width: 100, height: 100, name: 'clip', mime: 'video/webm', duration: 12, bytes: 20 }]
  const i = item('video', 'Motion', {
    start: 2,
    duration: 8,
    source: id,
    lane: d.lanes[0].id,
    windows: [mask],
  })
  d.items = [i]
  const q = trim(i, 4, 7, 24, d.sources[0])
  almost(windowAt(q.windows![0], 1).x, 0.725)
  almost(windowAt(q.windows![0], 2).angle, 60)
  const cuts = split(d, [i.id], 5)
  assert.ok(docSchema.safeParse(cuts.doc).success)
  almost(windowAt(cuts.doc.items[0].windows![0], 3).angle, 45)
  almost(windowAt(cuts.doc.items[1].windows![0], 0).angle, 45)
  almost(windowAt(changeSpeed(i, 2).windows![0], 1).angle, 30)
  almost(windowAt(stillWindows(i, 4)![0], 12).angle, 60)
  assert.equal(m.keys.length, 1)
})
import { copyMotion } from '../src/video/follow'
import { mergeDoc } from '../src/suite/merge'
test('baked path follows flipped source coordinates while preserving graphic opacity, start and offset', () => {
  const d = blank('video', 500, 300)
  const m = createWindow(),
    mask = windowKey(m, { ...m.keys[0], x: 0.75, y: 0.8, at: 4 }, 24)
  const source = item('video', 'Plate', {
    x: 250,
    y: 150,
    w: 500,
    h: 300,
    flipX: true,
    duration: 4,
    start: 2,
    windows: [mask],
  })
  const title = item('text', 'Title', {
    x: 150,
    y: 85,
    w: 100,
    h: 50,
    start: 2,
    duration: 6,
    keys: [
      { id: nano(), at: 0, ease: 'smooth', values: { opacity: 0.2, x: 150 } },
      { id: nano(), at: 5, ease: 'smooth', values: { x: 120 } },
    ],
  })
  d.items = [title, source]
  const next = copyMotion(d, source, mask, title.id, false)
  assert.deepEqual(
    next.keys?.map((q) => q.at),
    [0, 4, 5],
  )
  assert.deepEqual(next.keys?.[0].values, { x: 150, y: 85, opacity: 0.2 })
  almost(next.keys![1].values.x!, 25)
  almost(next.keys![1].values.y!, 175)
  assert.equal(next.keys?.[2].values.x, 120)
  const center = copyMotion(d, source, mask, title.id, true)
  assert.deepEqual(center.keys?.[0].values, { x: 250, y: 150, opacity: 0.2 })
  title.locked = true
  assert.throws(() => copyMotion(d, source, mask, title.id, true))
})
test('independent mask edits merge by ID and key time', () => {
  const d = blank('video')
  const a = createWindow(),
    b = createWindow()
  d.items = [item('shape', 'Test', { lane: d.lanes[0].id, windows: [a, b] })]
  const mine = structuredClone(d),
    theirs = structuredClone(d)
  mine.items[0].windows![0].keys.push({ ...a.keys[0], at: 1, x: 0.61 })
  theirs.items[0].windows![0].keys.push({ ...a.keys[0], at: 2, x: 0.82 })
  theirs.items[0].windows![1].strength = 0.1
  const merged = mergeDoc(d, mine, theirs)
  assert.deepEqual(
    merged.items[0].windows![0].keys.map((k) => k.x),
    [0.5, 0.61, 0.82],
  )
  assert.equal(merged.items[0].windows![1].strength, 0.1)
  assert.ok(docSchema.safeParse(merged).success)
})
