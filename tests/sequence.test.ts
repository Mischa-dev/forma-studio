import { test } from 'node:test'
import assert from 'node:assert/strict'
import { editRange } from '../src/video/edits'
import { blank, item, nano, docSchema } from '../src/suite/model'
import { caption, sourceTime, tween } from '../src/video/timeline'
import { transcript, cutTranscript, programCut, nest, nests, arrangeNest } from '../src/video/sequence'
function scene() {
  const d = blank('video', 640, 360)
  const media = {
    id: nano(),
    name: 'Field',
    mime: 'video/webm',
    bytes: 12430,
    width: 640,
    height: 360,
    duration: 1000,
    hasAudio: true,
  }
  d.sources.push(media)
  const a = item('video', 'Angle A', {
    lane: d.lanes[2].id,
    source: media.id,
    duration: 6,
    offset: 10,
    speed: 2,
    keys: [
      { id: nano(), ease: 'linear', at: 0, values: { x: 0 } },
      { id: nano(), ease: 'linear', at: 6, values: { x: 60 } },
    ],
  })
  const b = item('video', 'Angle B', { lane: d.lanes[1].id, source: media.id, duration: 6, offset: 1 })
  const audio = item('audio', 'Bed', { lane: d.lanes[3].id, source: media.id, duration: 6, offset: 1 })
  const lock = item('shape', 'Logo', { lane: d.lanes[0].id, start: 1, duration: 5, locked: true })
  const line = caption(d, d.lanes[0].id, 'One um two uh three four', 0, 6)
  line.lyrics = { mode: 'Word', color: '#ffffff', times: [0, 1 / 6, 2 / 6, 3 / 6, 4 / 6, 5 / 6] }
  d.items = [a, b, audio, lock, line]
  d.markers = [0.5, 1.7, 3.5, 4, 5].map((at) => ({ id: nano(), at, name: 'Cue', color: '#113344' }))
  docSchema.parse(d)
  return { d, a, b, audio, lock, line }
}
test('transcript edits remove exact words once; A/V clocks, speed, captions, markers and locks survive multiple cuts', () => {
  const { d, a, b, audio, lock, line } = scene()
  const keys = transcript(d)
    .filter((q) => q.text.startsWith('u'))
    .map((q) => q.key)
  const { doc, cuts } = cutTranscript(d, keys, 'Extract')
  assert.equal(cuts.length, 2)
  assert.deepEqual(
    doc.items.filter((i) => i.type === 'caption').map((i) => [i.start, i.duration, i.text]),
    [
      [0, 1, 'One'],
      [1, 1, 'two'],
      [2, 2, 'three four'],
    ],
  )
  assert.deepEqual(doc.items.at(-1)?.lyrics?.times, [0, 0.5])
  assert.equal(
    doc.items.find((i) => i.id === lock.id),
    lock,
  )
  assert.deepEqual(
    doc.markers.map((m) => m.at),
    [0.5, 2, 3],
  )
  for (const original of [a, b, audio]) {
    const clips = doc.items.filter((i) => i.name === original.name)
    assert.deepEqual(
      clips.map((i) => i.start),
      [0, 1, 2],
    )
    assert.equal(sourceTime(clips[2], 2.5), sourceTime(original, 4.5))
  }
  assert.equal(line.text, 'One um two uh three four')
  const lift = cutTranscript(d, keys, 'Lift').doc
  assert.deepEqual(lift.markers, d.markers)
  assert.deepEqual(
    lift.items.filter((i) => i.type === 'caption').map((i) => i.start),
    [0, 2, 4],
  )
  const alt = caption(d, d.lanes[0].id, 'Translation', 1, 1)
  d.items.push(alt)
  assert.throws(() => cutTranscript(d, keys, 'Extract'), /overlaps/)
  alt.locked = true
  assert.ok(cutTranscript(d, keys, 'Extract').doc.items.includes(alt))
  d.lanes[0].locked = true
  assert.throws(() => cutTranscript(d, keys, 'Extract'), /unlocked/)
})
test('no invented word times, including partially trimmed karaoke lines and a long transcript', () => {
  const { d, line } = scene()
  line.lyrics!.span = [0.2, 0.8]
  assert.equal(transcript(d).length, 1)
  delete line.lyrics
  assert.equal(transcript(d)[0].text, line.text)
  d.items = Array.from({ length: 1200 }, (_, j) => caption(d, line.lane!, 'Cue ' + j, j * 1.2, 1))
  const before = transcript(d)
  const result = cutTranscript(
    d,
    before.filter((_, i) => i % 20 === 0).map((q) => q.key),
    'Extract',
  )
  assert.equal(result.doc.items.length, 1140)
  assert.ok(Math.abs(result.doc.items.at(-1)!.start - (1199 * 1.2 - 60)) < 1e-5)
})
test('camera program cuts synced pictures with speed-aware offsets and animated keys, without duplicating audio', () => {
  const { d, a, b } = scene()
  const { doc, shots } = programCut(
    d,
    [
      { id: b.id, at: 2 },
      { id: a.id, at: 0 },
      { id: a.id, at: 4 },
    ],
    6,
  )
  assert.deepEqual(
    shots.map((i) => [i.start, i.duration, i.offset, i.muted]),
    [
      [0, 2, 10, true],
      [2, 2, 3, true],
      [4, 2, 18, true],
    ],
  )
  assert.equal(doc.lanes[0], d.lanes[0])
  assert.equal(doc.lanes[1].name, 'Camera program')
  assert.equal(tween(shots[2], 5).x, tween(a, 5).x)
  assert.deepEqual(doc.items.slice(0, d.items.length), d.items)
  assert.throws(() => programCut(d, [{ id: a.id, at: 2 }], 7))
  assert.throws(() =>
    programCut(
      d,
      [
        { id: a.id, at: 1 },
        { id: b.id, at: 1.001 },
      ],
      3,
    ),
  )
  d.lanes[1].locked = true
  assert.throws(() => programCut(d, [{ id: b.id, at: 1 }], 3))
})
test('multilevel nests copy independently, preserve source links and refuse locked or partial moves', () => {
  const { d, a, b, audio } = scene()
  const sub = nest(d, [a.id, b.id], 'Angles')
  const top = nest(sub, [a.id, b.id, audio.id], 'Take')
  const [root, inner] = nests(top)
  assert.equal(root.items.length, 3)
  assert.throws(() => nest(top, [a.id, audio.id], 'Bad'), /every clip/)
  const copy = arrangeNest(top, root.id, 'Copy', 8)
  assert.equal(nests(copy).length, 4)
  assert.equal(copy.items.at(-1)?.source, audio.source)
  const moved = arrangeNest(copy, root.id, 'Move', 1)
  assert.equal(moved.items[0].start, 1)
  assert.equal(moved.items.at(-1)?.start, 8)
  assert.equal(nests(arrangeNest(copy, inner.id, 'Unnest', 0)).length, 3)
  copy.lanes[3].locked = true
  assert.throws(() => arrangeNest(copy, root.id, 'Move', 3), /Unlock/)
})

test('sub-frame camera end stays exact and repeated sequences gain independent identities', () => {
  const { d, a, b } = scene()
  b.duration = 3.024
  const camera = programCut(
    d,
    [
      { id: a.id, at: 0 },
      { id: b.id, at: 2 },
    ],
    3.024,
  )
  assert.ok(Math.abs(camera.shots[1].duration - 1.024) < 1e-7)
  const first = nest(d, [a.id, b.id], 'Main')
  const repeated = editRange(first, 0, 6, 'Repeat').doc
  const groups = nests(repeated)
  assert.equal(groups.length, 2)
  assert.deepEqual(
    groups.map((g) => g.items.length),
    [2, 2],
  )
  assert.notEqual(groups[0].id, groups[1].id)
})
test('hidden captions are reviewable and partial cuts keep fades only at the original edges', () => {
  const { d, line } = scene()
  line.fadeIn = 0.4
  line.fadeOut = 0.5
  line.transitionIn = 'fade'
  line.transitionOut = 'wipe'
  const hidden = { ...caption(d, line.lane!, 'Alternative', 1, 1), hidden: true }
  d.items.push(hidden)
  assert.equal(
    transcript(d).some((c) => c.clip === hidden.id),
    false,
  )
  const ids = transcript(d, true)
    .filter((c) => c.start === 1)
    .map((c) => c.key)
  assert.equal(ids.length, 2)
  assert.throws(() => cutTranscript(d, [ids[0]], 'Extract'), /hidden/)
  const parts = cutTranscript(d, ids, 'Extract').doc.items.filter((i) => i.type === 'caption')
  assert.deepEqual(
    parts.map((i) => [i.fadeIn, i.transitionIn, i.fadeOut, i.transitionOut]),
    [
      [0.4, 'fade', 0, 'none'],
      [0, 'none', 0.5, 'wipe'],
    ],
  )
})
