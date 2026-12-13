import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createMusic, execute, summary, reference } from '../src/sdk'
import { points, valueAt } from '../src/automation'
import { makeTrack } from '../src/music'
import type { Project } from '../src/model'
const run = (p: Project, ...actions: object[]) =>
  execute({ actions }, p, { trackId: p.tracks[0].id }, 0, 'agent').project!
test('Rides preserve sampled values on both sides of the requested interval', () => {
  for (let i = 0; i < 100; i++) {
    const p = createMusic()
    const t = p.tracks[0]
    t.curves = {
      pan: Array.from({ length: i % 14 }, (_, k) => ({ beat: k * 0.5 + 1, value: (k % 3) * 0.27 })),
      cutoff: [{ beat: 2, value: 0.25 }],
    }
    const before = structuredClone(p)
    const from = i % 7,
      to = from + 2
    const changed = run(p, {
      ride: 'pan',
      from,
      to,
      points: [
        [from + 0.25, 0.2],
        [from + 1, 0.89],
      ],
    })
    const a = points(t, 'pan'),
      b = points(changed.tracks[0], 'pan')
    for (let beat = 0; beat <= 12; beat += 1 / 16) {
      if (beat <= from || beat >= to)
        assert.ok(Math.abs(valueAt(a, beat, 0.5) - valueAt(b, beat, 0.5)) < 1e-9)
    }
    assert.equal(valueAt(b, from + 1), 0.89)
    assert.deepEqual(p, before)
    assert.deepEqual(changed.tracks[0].curves!.cutoff, t.curves.cutoff)
  }
})
test('Bus and existing send edits preserve inserts, routing and selection. Bad batches remain atomic.', () => {
  const p = createMusic()
  p.tracks.push(makeTrack('lead', 1))
  const song = run(p, { groupTracks: [1], name: 'Lead' }, { sendTracks: [1, 2], effect: 'plate', level: 0.4 })
  const before = structuredClone(song)
  const changed = run(
    song,
    { busMix: 1, settings: { pan: -0.3, name: 'Band' } },
    { sendMix: 2, track: 1, level: 0.28, pre: true },
  )
  assert.equal(changed.buses![0].pan, -0.3)
  assert.deepEqual(changed.buses![1], song.buses![1])
  assert.equal(changed.tracks[0].sends![0].level, 0.28)
  assert.deepEqual(changed.tracks[1], song.tracks[1])
  assert.equal(changed.tracks[0].output, song.tracks[0].output)
  for (const action of [
    { sendMix: 1, level: 0.2 },
    { busMix: 9, settings: { mute: true } },
    { ride: 'pan', from: 1, to: 3, points: [[2, 1.5]] },
    {
      ride: 'volume',
      from: 2,
      to: 4,
      points: [
        [3, 0.2],
        [2.9, 0.3],
      ],
    },
  ]) {
    assert.throws(() => run(song, { busMix: 1, settings: { volume: 0.1 } }, action))
    assert.deepEqual(song, before)
  }
})
test('Rate-limited filter ramps are never split at a rate-dependent value', () => {
  const p = createMusic()
  for (const pair of [
    [0.997, 1],
    [0.986, 0.989],
  ]) {
    p.tracks[0].curves = {
      cutoff: [
        { beat: 0, value: pair[0] },
        { beat: 8, value: pair[1] },
      ],
    }
    const lane = points(run(p, { ride: 'cutoff', from: 2, to: 6, points: [[4, 0.4]] }).tracks[0], 'cutoff')
    assert.equal(lane.length, 5)
  }
  for (const pair of [
    [0.5, 1],
    [1, 0.5],
    [0.99, 1],
  ]) {
    p.tracks[0].curves = {
      cutoff: [
        { beat: 0, value: pair[0] },
        { beat: 8, value: pair[1] },
      ],
    }
    const before = structuredClone(p)
    const ride = { ride: 'cutoff', from: 0, to: 8, points: [[4, 0.4]] }
    assert.throws(() => run(p, { ...ride, from: 2 }), /existing points/)
    assert.throws(() => run(p, { ...ride, to: 6 }), /existing points/)
    assert.equal(points(run(p, ride).tracks[0], 'cutoff').length, 3)
    assert.deepEqual(p, before)
  }
  p.tracks[0].curves = {
    cutoff: [
      { beat: 0, value: 0.1 },
      { beat: 8, value: 0.8 },
    ],
  }
  assert.equal(
    points(run(p, { ride: 'cutoff', from: 1, to: 6, points: [[4, 0.4]] }).tracks[0], 'cutoff').length,
    5,
  )
})
test('Long lanes are inspected in bounded pages, and schemas are addressable', () => {
  const p = createMusic(),
    t = p.tracks[0]
  t.automation = Array.from({ length: 126 }, (_, beat) => ({ beat, value: 1 }))
  const outline = summary(p, { trackId: t.id }, 0, { firstPoint: 110 })
  assert.equal(outline.rides[0].total, 126)
  assert.deepEqual(outline.rides[0].points[0], [109, 1])
  assert.equal(outline.rides[0].points.length, 17)
  assert.match(JSON.stringify(reference('score.ride')), /absolute beat/)
})
