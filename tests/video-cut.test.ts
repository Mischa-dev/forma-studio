import { test } from 'node:test'
import assert from 'node:assert/strict'
import { blank, item, nano, type Doc, type Source, type Item, docSchema } from '../src/suite/model'
import { editRange, freeze, insertTime, roll, rollPair } from '../src/video/edits'
import { atValue, end, keyAt, modify, setKey, sourceTime, tween } from '../src/video/timeline'
function s() {
  const d = blank('video')
  const src: Source = {
    id: nano(),
    name: 'Take',
    mime: 'video/mp4',
    bytes: 2345,
    width: 1920,
    height: 1080,
    duration: 20,
  }
  d.sources.push(src)
  const shot = item('video', 'Camera', {
    source: src.id,
    lane: d.lanes[2].id,
    start: 1,
    duration: 6,
    offset: 3,
    speed: 2,
    grade: { warmth: 10 },
    keys: [
      { id: nano(), ease: 'linear', at: 0, values: { x: 0 } },
      { id: nano(), ease: 'linear', at: 6, values: { x: 600 } },
    ],
  })
  const song = item('audio', 'Track', {
    lane: d.lanes[3].id,
    source: src.id,
    duration: 12,
    audioIn: 1,
    audioOut: 1,
  })
  const title = item('text', 'Name', { lane: d.lanes[0].id, start: 3, duration: 1 })
  const locked = item('shape', 'Logo', { lane: d.lanes[1].id, start: 5, duration: 1 })
  d.lanes[1].locked = true
  d.markers = [2, 4, 6].map((at) => ({ at, id: nano(), name: 'Cue', color: '#abcdee' }))
  d.items = [shot, song, title, locked]
  docSchema.parse(d)
  return { d, src, shot, song, title, locked }
}
test('Exact keyframe seeks retain subframe times without changing frame snapping', () => {
  const { shot } = s()
  const key = { id: nano(), at: 0.5, ease: 'linear' as const, values: { x: 4 } }
  const next = { ...key, id: nano(), at: 0.52 }
  shot.keys = [key]
  assert.equal(keyAt(shot, shot.start + 0.5, 25), key)
  const edited = setKey(shot, shot.start + 0.5, 25, { x: 5 })
  assert.deepEqual(
    edited.keys?.map(({ id, at, values }) => [id, at, values.x]),
    [[key.id, 0.5, 5]],
  )
  shot.keys = [key, next]
  assert.equal(keyAt(shot, shot.start + 0.5, 25), key)
  assert.equal(keyAt(shot, shot.start + 0.515, 25), next)

  const neighbor = { ...key, at: 0.98 }
  const onFrame = { ...next, at: 1, values: { scale: 1 } }
  shot.keys = [neighbor, onFrame]
  const endEdit = setKey(shot, shot.start + 1.018, 24, { scale: 2 })
  assert.deepEqual(endEdit.keys, [neighbor, { ...onFrame, curves: undefined, values: { scale: 2 } }])
  assert.equal(keyAt(shot, shot.start + 0.98, 24), neighbor)
})

test('Editing between neighboring keys follows the playhead on an off-grid clip', () => {
  const { shot } = s()
  shot.start = 3.015
  const hold = { id: nano(), at: 0.98, ease: 'hold' as const, values: { x: 70 } }
  const scale = { id: nano(), at: 1, ease: 'linear' as const, values: { scale: 1 } }
  shot.keys = [hold, scale]
  // 4.000 on the project ruler is 0.985 in this clip. The pop-in key at
  // 1.000 shares the frame but does not control the held position here.
  const edited = modify(shot, { x: 90 }, 4, 24, false)
  assert.equal(tween(edited, 4).x, 90)
  assert.equal(edited.keys?.[0].values.x, 90)
  assert.deepEqual(edited.keys?.[1], scale)
  shot.start = 2.995
  const later = modify(shot, { x: 92 }, 4, 24, false)
  assert.equal(tween(later, 4).x, 92)
  assert.deepEqual(later.keys?.[0], hold)
  assert.deepEqual(later.keys?.[1].values, { scale: 1, x: 92 })
})

function clips(d: Doc, i: Item) {
  docSchema.parse(d)
  return d.items.filter((v) => v.name === i.name).sort((a, b) => a.start - b.start)
}
test('extract removes an interval across tracks, keeps marker boundaries, offsets, automation and locks', () => {
  const { d, shot, song, locked, title } = s()
  const copy = structuredClone(d)
  const { doc } = editRange(d, 2, 4, 'Extract')
  assert.deepEqual(
    doc.markers.map((m) => m.at),
    [2, 4],
  )
  const video = clips(doc, shot)
  assert.deepEqual(
    video.map((i) => [i.start, end(i), i.offset]),
    [
      [1, 2, 3],
      [2, 5, 9],
    ],
  )
  assert.equal(tween(video[1], 3).x, 400)
  const audio = clips(doc, song)
  assert.deepEqual(
    audio.map((i) => [i.start, end(i), i.offset, i.audioIn, i.audioOut]),
    [
      [0, 2, 0, 1, 0],
      [2, 10, 4, 0, 1],
    ],
  )
  assert.equal(doc.items.includes(locked), true)
  assert.equal(doc.items.includes(title), false)
  assert.deepEqual(d, copy)
})
test('track overwrite trims only a target lane and leaves the timeline and music intact', () => {
  const { d, shot, song } = s()
  const { doc } = editRange(d, 2, 4, 'Lift', shot.lane)
  assert.deepEqual(
    clips(doc, shot).map((i) => [i.start, end(i), i.offset]),
    [
      [1, 2, 3],
      [4, 7, 9],
    ],
  )
  assert.deepEqual(clips(doc, song), [song])
  assert.equal(doc.markers, d.markers)
})
test('repeat, keep and insert preserve sync across cuts', () => {
  const { d, song, locked, shot } = s()
  const loop = editRange(d, 2, 4, 'Repeat')
  assert.deepEqual(
    loop.doc.markers.map((m) => m.at),
    [2, 4, 6, 8],
  )
  assert.equal(loop.selected.length, 3)
  assert.equal(loop.doc.items.includes(locked), true)
  assert.deepEqual(
    clips(loop.doc, shot).map((i) => [i.start, end(i), i.offset]),
    [
      [1, 4, 3],
      [4, 6, 5],
      [6, 9, 9],
    ],
  )
  assert.deepEqual(
    clips(loop.doc, song).map((i) => [i.start, end(i), i.offset]),
    [
      [0, 4, 0],
      [4, 6, 2],
      [6, 14, 4],
    ],
  )
  const keep = editRange(d, 2, 4, 'Keep').doc
  assert.deepEqual(
    keep.markers.map((m) => m.at),
    [0],
  )
  assert.deepEqual(
    clips(keep, shot).map((i) => [i.start, end(i), i.offset]),
    [[0, 2, 5]],
  )
  const gap = insertTime(d, 3, 1)
  assert.deepEqual(
    clips(gap, song).map((i) => [i.start, end(i), i.offset]),
    [
      [0, 3, 0],
      [4, 13, 3],
    ],
  )
  assert.deepEqual(
    gap.markers.map((m) => m.at),
    [2, 5, 7],
  )
})
test('freeze uses the animated pose and source color settings at the current time', () => {
  const { d, shot, song } = s()
  const src: Source = {
    id: nano(),
    name: 'Still',
    mime: 'image/png',
    bytes: 23,
    width: 1920,
    height: 1080,
    duration: 0,
  }
  const { doc, item: q } = freeze(d, shot, src, 3, 1.5, false)
  assert.deepEqual(clips(doc, song), [song])
  assert.equal(q.x, 200)
  assert.deepEqual(q.grade, shot.grade)
  assert.equal(q.type, 'image')
  assert.equal(q.speed, 1)
  assert.deepEqual(
    clips(doc, shot).map((i) => [i.start, end(i), i.offset]),
    [
      [1, 3, 3],
      [4.5, 7, 10],
    ],
  )
  const push = freeze(d, shot, src, 3, 1.5, true)
  assert.deepEqual(
    clips(push.doc, song).map((i) => [i.start, end(i), i.offset]),
    [
      [0, 3, 0],
      [4.5, 13.5, 3],
    ],
  )
})
test('rolling edit keeps outer cut positions and clamps both sources to available media', () => {
  const { d, shot } = s()
  const next = { ...shot, id: nano(), start: 7, duration: 3, offset: 2, speed: 1 }
  d.items.push(next)
  const pair = rollPair(d, next, true)!
  const [a, b] = roll(d, pair, 4)
  assert.deepEqual([a.start, end(a), b.start, b.offset, end(b)], [1, 5, 5, 0, 10])
  const [c, e] = roll(d, pair, 10)
  assert.deepEqual([c.start, end(c), e.start, e.offset, end(e)], [1, 9.5, 9.5, 4.5, 10])
  assert.equal(sourceTime(c, end(c)), 20)
  next.locked = true
  assert.equal(rollPair(d, shot, false), undefined)
})
import { phaseOf, assemble, cutsFor, type Plan } from '../src/video/beats'
import { analyzeRhythm } from '../src/warp'

test('montage points stay on the frame grid with no cumulative rounding across measures', () => {
  const { d } = s(),
    song: Plan = { mode: 'Tempo', bpm: 147, from: 0, to: 123.45, every: 1, phase: 0 }
  d.fps = 24
  const times = cutsFor(d, song)
  assert.equal(times.length, 304)
  for (let n = 0; n < times.length - 1; n++) {
    assert.ok(Math.abs((n * 60) / 147 - times[n]) < 0.5 / 24 + 0.00001)
    assert.ok(Math.abs(times[n] * 24 - Math.round(times[n] * 24)) < 0.00001)
  }
  const a = cutsFor(d, { ...song, mode: 'Markers' })
  assert.deepEqual(a.slice(0, -1), [0, 2, 4, 6])
  const accents = cutsFor(d, {
    ...song,
    to: 4,
    bpm: 120,
    mode: 'Accents',
    hits: [1.5, 1.72, 1.12, 2, 3, 3.1, 2.4],
  })
  assert.deepEqual(accents, [0, 1.5, 2, 3, 4])
})
test('beat phase follows clustered onsets including an off-grid pickup', () => {
  const hits = [0.025, 0.8, 1.3, 2.302, 2.805, 3.301]
  assert.ok(Math.abs(phaseOf(hits, 120) + 0.2) < 0.007)
  const rate = 12000,
    wave = new Float32Array(rate * 15)
  for (let j = 0; j < 30; j++) {
    const n = Math.round((j * 0.5 + 0.14) * rate)
    for (let k = 0; k < 400; k++) wave[n + k] = Math.sin((2 * Math.PI * k * 120) / rate) * Math.exp(-k / 85)
  }
  const found = analyzeRhythm([wave], rate, 120)
  assert.equal(found.bpm, 120)
  assert.ok(
    Math.abs(
      phaseOf(
        found.hits.map((t) => 15 * t),
        found.bpm!,
      ) - 0.14,
    ) < 0.02,
  )
})
test('shot generation preserves existing lanes and media, extends dissolves, and slows short sources safely', () => {
  const { d, src } = s()
  src.duration = 1.7
  const image = { ...src, id: nano(), duration: 0, mime: 'image/png' }
  d.sources.push(image)
  const copy = structuredClone(d)
  const next = assemble(d, [0, 2, 4, 6, 8], 120, {
    sources: [src, image],
    motion: true,
    markers: true,
    fit: 'cover',
    style: 'Dissolve',
  })
  docSchema.parse(next)
  assert.deepEqual(copy, d)
  const shots = next.items.slice(d.items.length)
  assert.equal(shots.length, 4)
  assert.equal(next.markers.length, 4)
  assert.equal(shots[1].transitionIn, 'fade')
  assert.ok(Math.abs(end(shots[0]) - shots[1].start - shots[1].fadeIn!) < 0.0001)
  assert.equal(end(shots[3]), 8)
  assert.equal(shots[0].speed, src.duration / 2.3)
  assert.ok(shots.every((i) => i.muted))
})
