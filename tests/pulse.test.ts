import { test } from 'node:test'
import assert from 'node:assert/strict'
import { blank, item, nano, docSchema, type Doc } from '../src/suite/model'
import { planPulse, withPulse } from '../src/video/pulse'
import { frame, setKey, tween } from '../src/video/timeline'
import { type Plan } from '../src/video/beats'

const tempo: Plan = { mode: 'Tempo', from: 0, to: 4, every: 1, bpm: 120, phase: 0 }
function setup() {
  const d = blank('video', 640, 360)
  d.fps = 30
  d.bpm = 131
  const title = item('text', 'Chorus', { lane: d.lanes[0].id, start: 0.02, duration: 1.72, scale: 1.5 })
  const other = item('shape', 'Border', { lane: d.lanes[1].id, duration: 4 })
  d.items = [title, other]
  return d
}
function pulse(d: Doc, p = tempo) {
  const plan = planPulse(d, [d.items[0]], p, 10, 180)
  if (typeof plan === 'string') throw Error(plan)
  return plan
}

test('A trimmed title follows sequence beats; another channel on the same key keeps its timing', () => {
  const d = setup(),
    [title, other] = d.items
  title.keys = [
    { id: nano(), at: 0.48, ease: 'hold', values: { x: 115 } },
    { id: nano(), at: 0.88, ease: 'linear', values: { x: 488 } },
  ]
  const before = structuredClone(d)
  const plan = pulse(d)
  assert.deepEqual(plan.hits, [0.5, 1, 1.5])
  const after = withPulse(d, plan),
    [next] = after.items
  docSchema.parse(after)
  assert.equal(after.bpm, 131)
  assert.equal(after.items[1], other)
  assert.equal(next.keys?.find((k) => k.id === title.keys![0].id)?.values.scale, plan.peak)
  for (let frame = 1; frame < 52; frame++) {
    const t = frame / 30
    assert.equal(tween(next, t).x, tween(title, t).x)
    if (plan.hits.includes(t)) assert.ok(Math.abs(tween(next, t).scale - 1.65) < 1e-7)
    if (t < 0.5 || t === 0.9) assert.equal(tween(next, t).scale, 1.5)
  }
  assert.equal(tween(next, 1.73).scale, title.scale)
  assert.deepEqual(d, before)
  assert.throws(() => withPulse(after, plan), /changed/)
  assert.match(String(planPulse(after, [next], tempo, 8, 180)), /already has Scale keys/)
})

test('Markers and detected accents never invent a hit at the range in-point or overlap two decays', () => {
  const d = setup()
  d.markers = [0.1, 0.4, 0.433, 0.8, 1.72, 3].map((at) => ({
    id: nano(),
    name: 'Downbeat',
    at,
    color: '#6024cc',
  }))
  const m = pulse(d, { ...tempo, from: 0.3, mode: 'Markers' })
  assert.deepEqual(m.hits, [0.4, 0.8])
  const a = pulse(d, { ...tempo, mode: 'Accents', phase: 0.1, hits: [0.9, 0.8, 0.1] })
  assert.deepEqual(a.hits, [0.2, 1])
  const r = pulse(d, { ...tempo, mode: 'Tempo', phase: 0.1 })
  assert.deepEqual(r.hits, [0.1, 0.6, 1.1, 1.6])
  const clip = withPulse(d, r).items[0]
  assert.equal(tween(clip, 1.74).scale, d.items[0].scale)
  assert.ok(tween(clip, 0.2).scale < 1.65)
})

test('Keep automation before In untouched and include the first visible frame of an off-grid clip', () => {
  const d = setup(),
    [clip] = d.items
  const cut = pulse(d, { ...tempo, from: 0.5, to: 1.3 })
  const animated = withPulse(d, cut).items[0]
  assert.equal(tween(animated, 0.49).scale, clip.scale)
  assert.equal(tween(animated, 0.5).scale, cut.peak)
  assert.equal(tween(animated, 1.31).scale, clip.scale)
  clip.start = 0.01
  const first = pulse(d, { ...tempo, from: 0.01 })
  assert.equal(first.hits[0], 1 / d.fps)
  assert.equal(tween(withPulse(d, first).items[0], 1 / d.fps).scale, first.peak)
})

test('A one-frame hit at In is visible in the monitor, range and full export, but not earlier', () => {
  const d = setup()
  d.fps = 24
  const from = frame(14 / d.fps, d.fps)
  const plan = planPulse(d, [d.items[0]], { ...tempo, from }, 10, 50)
  if (typeof plan === 'string') throw Error(plan)
  const edited = withPulse(d, plan).items[0]
  assert.equal(tween(edited, from - 0.00001).scale, d.items[0].scale)
  for (const at of [from, 14 / d.fps]) {
    assert.equal(tween(edited, at).scale, plan.peak)
    assert.ok(Math.abs(tween(edited, at + 1 / d.fps).scale - d.items[0].scale) < 1e-7)
  }
})
test('Independently rounded shared keys and range starts agree at every supported frame rate', () => {
  const d = setup()
  for (let fps = 1; fps <= 120; fps++) {
    d.fps = fps
    for (const [start, hit] of [
      [1, 5],
      [2, 7],
      [3, 11],
      [5, 16],
      [11, 19],
    ]) {
      const sequence = hit / fps
      const from = frame(sequence, fps)
      const key = setKey(
        { ...d.items[0], start: frame(start / fps, fps), duration: 20, keys: [] },
        from,
        fps,
        { opacity: 0.75 },
      )
      d.items[0] = key
      const plan = planPulse(d, [key], { ...tempo, from, to: from + 1.1 / fps }, 10, 50)
      if (typeof plan === 'string') throw Error(plan)
      const animated = withPulse(d, plan).items[0]
      assert.equal(animated.keys?.find((k) => k.id === key.keys![0].id)?.at, key.keys![0].at)
      for (const time of [from, sequence]) {
        const shown = tween(animated, time)
        assert.ok(
          Math.abs(shown.scale - plan.peak) < 0.00001,
          'missed ' + fps + ' fps frame ' + hit + ' at ' + time,
        )
        assert.equal(shown.opacity, tween(key, time).opacity)
        assert.equal(tween(animated, time - 0.000001).scale, key.scale)
      }
    }
  }
})

test('Accent spacing uses unsnapped attacks and still leaves one return frame between hits', () => {
  const d = setup()
  d.fps = 25
  const p = { ...tempo, mode: 'Accents' as const, hits: [0.14, 0.64, 1.14] }
  assert.deepEqual(
    pulse(d, p).hits.map((x) => Math.round(x * d.fps)),
    [4, 16, 29],
  )
  const strong = pulse(d, { ...p, hits: [0.64, 0.16, 1.14] })
  assert.deepEqual(
    strong.hits.map((x) => Math.round(x * d.fps)),
    [16, 29],
  )
  const crowded = pulse(d, { ...p, bpm: 400, every: 0.25, hits: [0.1, 0.14, 0.18] })
  assert.deepEqual(
    crowded.hits.map((x) => Math.round(x * d.fps)),
    [3, 5],
  )
})

test('An unselected, locked, hidden, out-of-range, already animated or crowded clip is not overwritten', () => {
  const d = setup(),
    [i] = d.items
  const inspect = (p = tempo) => String(planPulse(d, [i], p, 10, 180))
  assert.match(String(planPulse(d, [], tempo, 10, 180)), /single/)
  assert.match(String(planPulse(d, d.items, tempo, 10, 180)), /single/)
  assert.match(inspect({ ...tempo, mode: 'Markers' }), /No beats/)
  assert.match(inspect({ ...tempo, from: 2 }), /range/)
  d.lanes[0].locked = true
  assert.match(inspect(), /Unlock/)
  d.lanes[0].locked = false
  i.hidden = true
  assert.match(inspect(), /Show/)
  i.hidden = false
  i.scale = 99
  assert.match(inspect(), /Lower/)
  i.scale = 1
  i.duration = 245
  assert.match(inspect({ ...tempo, to: 245 }), /360 pulses/)
  i.keys = Array.from({ length: 4096 }, (_, j) => ({
    id: nano(),
    at: j / 10000,
    ease: 'hold' as const,
    values: { x: 10 },
  }))
  assert.throws(() => withPulse(d, pulse(d)), /4,096/)
  assert.ok(i.keys.every((k) => k.values.scale === undefined))
})
