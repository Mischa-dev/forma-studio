import { test } from 'node:test'
import assert from 'node:assert/strict'
import { item, nano } from '../src/suite/model'
import { toWorld } from '../src/suite/geometry'
import { createWindow } from '../src/suite/windows'
import { tween } from '../src/video/timeline'
import { stabilize } from '../src/video/stabilize'
import { opticalPair } from '../src/video/flow'
import { reveal } from '../src/video/composite'
test('subpixel motion interpolation improves on a crossfade for a translated pattern and holds scene cuts', () => {
  const width = 90,
    height = 60
  function image(dx: number) {
    const data = new Uint8ClampedArray(width * height * 4)
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const offset = 4 * (y * width + x)
        const rgb = 20 + (((x - dx + 100) * 73 + y * 47 + (((x - dx + 100) * y) % 53) * 7) % 210)
        data.set([rgb, rgb, rgb, 255], offset)
      }
    return data
  }
  const a = image(0),
    b = image(4),
    reference = image(2)
  const interp = opticalPair(a, b, width, height)
  const mid = interp(0.5)
  let actual = 0,
    base = 0
  for (let y = 12; y < 48; y++)
    for (let x = 15; x < 75; x++) {
      const p = (y * width + x) * 4
      actual += Math.abs(mid[p] - reference[p])
      base += Math.abs((a[p] + b[p]) / 2 - reference[p])
    }
  assert.ok(actual < base * 0.25, JSON.stringify({ actual, base }))
  assert.deepEqual(interp(0), a)
  assert.deepEqual(interp(1), b)
  const white = new Uint8ClampedArray(a.length).fill(255),
    empty = new Uint8ClampedArray(a.length)
  assert.deepEqual(opticalPair(white, empty, width, height)(0.7), empty)
  assert.throws(() => opticalPair(white, empty, width + 1, height))
})
test('a tracked feature stays pinned in canvas space and keeps opacity, clip timing, rotation, flip and source', () => {
  const i = item('video', 'Camera', {
    x: 210,
    y: 160,
    start: 1,
    duration: 1,
    w: 420,
    h: 320,
    rotation: 17,
    scale: 1.1,
    flipX: true,
    offset: 2,
    source: nano(),
    keys: [{ id: nano(), at: 0.1, ease: 'smooth', values: { opacity: 0.5 } }],
  })
  const mask = createWindow(0)
  mask.keys = [0, 1, 2, 3, 4].map((k) => ({
    ...mask.keys[0],
    at: k / 20,
    x: 0.42 + 0.02 * k + (k % 2) * 0.03,
    y: 0.39 - k * 0.024,
  }))
  const out = stabilize(i, mask, 'Pin', 100, 8)
  const points = mask.keys.map((k) => toWorld(tween(out, i.start + k.at), { x: i.w * k.x, y: i.h * k.y }))
  assert.ok(points.every((p) => Math.hypot(p.x - points[0].x, p.y - points[0].y) < 0.001))
  assert.equal(out.keys.find((k) => k.at === 0.1)?.values.opacity, 0.5)
  assert.equal(out.keys.find((k) => k.at === 0.1)?.id, i.keys![0].id)
  assert.equal(out.offset, i.offset)
  assert.equal(out.source, i.source)
  assert.equal(out.duration, i.duration)
  assert.throws(() => stabilize(out, mask, 'Smooth', 100, 0), /already/)
  const smooth = stabilize(i, mask, 'Smooth', 100, 0)
  assert.notEqual(smooth.keys[1].values.x, i.x)
  assert.throws(() => stabilize({ ...i, locked: true }, mask, 'Pin', 80, 5))
})
test('title reveal operates on graphemes and words without replacing editable copy', () => {
  const title = item('text', 'Heading', { titleReveal: 'Letters', text: '🎙️🎶', duration: 2 })
  assert.equal(reveal(title, 0.4).text, '🎙️')
  assert.equal(reveal(title, 1.9), title)
  assert.equal(reveal({ ...title, titleReveal: 'Words', text: 'Hold the line' }, 0.8).text, 'Hold the')
})
