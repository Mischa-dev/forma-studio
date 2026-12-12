import test from 'node:test'
import { strict as assert } from 'node:assert'
import { type Source, type Doc, blank, item, docSchema, nano } from '../src/suite/model'
import { story, sequence } from '../src/suite/shotPlan'
import { cue, cardTrim, soundtrackLevel } from '../src/board/media'
import { cutPoints, retime, validateBed, moveCut, tap } from '../src/board/soundtrack'
import { audioGain } from '../src/video/timeline'
import { arrangeStory } from '../src/video/transfer'
import { storyView, audioSpot } from '../src/board/operations'
import { bounds, overlap } from '../src/suite/geometry'

function sample(): Doc {
  const src: Source = {
    id: nano(),
    name: 'take 12.flac',
    mime: 'audio/flac',
    bytes: 40000,
    duration: 8,
    width: 0,
    height: 0,
  }
  const sound = item('audio', 'Track two', { source: src.id, duration: 3, offset: 2, volume: 0.8 })
  const frames = [2, 1, 4].map((duration, order) =>
    item('frame', 'Frame ' + order, { order, duration, x: 450 * order, y: 50 }),
  )
  return docSchema.parse({
    ...blank('board'),
    items: [frames[1], sound, frames[0], frames[2]],
    sources: [src],
    score: { item: sound.id, repeat: true, fade: 1 },
  })
}
test('trim and fade travel with the chosen card, referenced by ID rather than board position', () => {
  const d = sample()
  const { item: i, sound, src } = cue(d)!
  assert.equal(i.name, 'Track two')
  assert.equal(sound.duration, 3)
  assert.deepEqual(cardTrim(i, src, 7.98, 12), { offset: 7.95, duration: 0.05 })
  assert.deepEqual(cardTrim(i, src, -1, 5.125), { offset: 0, duration: 5.125 })
  assert.deepEqual(soundtrackLevel(sound, 6.5, 7), { at: 2.5, volume: 0.4, active: true })
  assert.deepEqual(soundtrackLevel({ ...sound, repeat: false }, 2.5, 7), {
    at: 4.5,
    volume: 0.4,
    active: true,
  })
  assert.equal(soundtrackLevel({ ...sound, repeat: false }, 3, 7).active, false)
  assert.equal(cue({ ...d, items: story(d) }), undefined)
  assert.equal(cue({ ...d, sources: [] }), undefined)
})
test('music and connector cards stay off picture. Memos pin near but outside an occupied frame', () => {
  const d = sample()
  d.items.push(item('path', 'to score', { from: story(d)[0].id, to: d.score!.item }))
  const next = storyView(d)
  assert.equal(next.items.length, 3)
  assert.equal(d.items.length, 5)
  const pos = audioSpot(d.items, { x: 0, y: 0 }, 500, 198)
  assert.ok(
    d.items
      .filter((i) => !i.from)
      .every((i) => !overlap(bounds(i), bounds(item('audio', 'memo', { ...pos, w: 500, h: 198 })))),
  )
  assert.deepEqual(audioSpot(d.items, { x: 9000, y: 500 }, 500, 198), { x: 9000, y: 500 })
})
test('shot timing has bounded frame-aligned cuts and survives concurrent edits to unrelated cards', () => {
  const d = sample(),
    rows = story(d)
  const ids = rows.map((i) => i.id)
  const points = cutPoints(rows, 14, d.fps, 'Proportion', 120, 1)
  assert.deepEqual(points, [0, 120, 180, 420])
  const even = cutPoints(rows, 6, d.fps, 'Even', 120, 1)
  assert.deepEqual(even, [0, 60, 120, 180])
  const accents = cutPoints(rows, 6, d.fps, 'Accent', 120, 1, {
    confidence: 0.8,
    peak: 1,
    hits: [0.2, 1.5, 2.9, 5.3, 6.1, 7.2],
  })
  assert.deepEqual(accents, [0, 57, 129, 180])
  assert.deepEqual(moveCut(even, 1, 4.7, 30), [0, 118, 120, 180])
  assert.deepEqual(moveCut(even, 1, -1, 30), [0, 2, 120, 180])
  assert.deepEqual(tap(even, 1, 1, 30), [0, 30, 105, 180])
  assert.deepEqual(tap(even, 2, 1, 30), even)
  const extra = item('note', 'Lyrics')
  const next = retime({ ...d, items: [...d.items, extra] }, accents, d.fps, ids)
  assert.equal(next.items.at(-1), extra)
  assert.deepEqual(
    sequence(story(next), d.fps).map((x) => x.start),
    [0, 1.9, 4.3],
  )
  assert.throws(() => retime(next, points, d.fps, ids.slice().reverse()), /changed/)
  assert.throws(() => retime(next, points, 24, ids), /changed/)
  assert.throws(() => cutPoints(rows, 0.09, d.fps, 'Even', 120, 0), /longer/)
  assert.throws(
    () => retime({ ...d, items: d.items.map((i) => ({ ...i, locked: true })) }, points, d.fps, ids),
    /Unlock/,
  )
})
test('handing off a looping score makes separate editable audio regions with a tail fade', () => {
  const d = sample(),
    frames = story(d),
    { sound, src, item: audio } = cue(d)!
  const video = blank('video')
  video.sources = [src]
  video.items = [
    ...frames.map((f) => item('image', f.name, { lane: video.lanes[1].id })),
    { ...audio, lane: video.lanes[3].id },
  ]
  const out = docSchema.parse(
    arrangeStory(video, { frames, soundtrack: sound, subtitles: false, animate: true }, 30),
  )
  const music = out.items.filter((i) => i.type === 'audio')
  assert.equal(music.length, 3)
  assert.deepEqual(
    music.map((i) => [i.start, i.duration, i.offset, i.audioOut]),
    [
      [0, 3, 2, 0],
      [3, 3, 2, 0],
      [6, 1, 2, 1],
    ],
  )
  const longFade = { ...sound, fade: 5 }
  const fading = arrangeStory(video, { frames, soundtrack: longFade, subtitles: false, animate: true }, 30)
  for (let frame = 0; frame < 210; frame++) {
    const t = frame / 30,
      clip = fading.items.find((i) => i.type === 'audio' && i.start <= t && t < i.start + i.duration)!
    assert.ok(Math.abs(audioGain(clip, t) - soundtrackLevel(longFade, t, 7).volume) < 0.00001)
  }
  assert.throws(() => validateBed({ ...sound, duration: 0.05 }, 190, 3), /repeats/)
})
