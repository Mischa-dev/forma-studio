import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Clip } from '../src/model'
import { grooveDraft, guides } from '../src/groove'
import { blank, makeTrack } from '../src/music'

function part(id: string, ticks: number[], start = 8): Clip {
  return {
    id,
    name: id,
    start,
    duration: 4,
    notes: ticks.map((t, i) => ({ id: id + i, start: t / 480, duration: 0.2, pitch: 60 + i, velocity: 0.6 })),
  }
}
const loose = [4, 279, 477, 758, 963, 1235, 1436, 1718]
const even = [0, 240, 480, 720, 960, 1200, 1440, 1680]
const swing = [0, 320, 480, 800, 960, 1280, 1440, 1760]
const source = part('phrase', loose)
const ids = new Set(source.notes.map((n) => n.id))
test('Same played phrase follows the chosen take, not a synthetic grid', () => {
  const previous = structuredClone(source)
  for (const times of [even, swing]) {
    const guide = part(
      'drums',
      times.map((t) => t + 480),
      7,
    )
    guide.duration = 5
    const before = structuredClone(guide)
    const full = grooveDraft(source, ids, guide, 1)
    assert.equal(full.reason, '')
    assert.deepEqual(
      full.after.map((n) => Math.round(n.start * 480)),
      times,
    )
    const half = grooveDraft(source, ids, guide, 0.5)
    assert.deepEqual(
      half.after.map((n) => Math.round(n.start * 960)),
      times.map((t, i) => loose[i] + t),
    )
    assert.deepEqual(guide, before)
    assert.deepEqual(
      half.after.map((n, i) => ({ ...n, start: loose[i] / 480 })),
      source.notes,
    )
  }
  assert.deepEqual(source, previous)
})
test('A shared attack at a fractional clip edge is neither hidden nor moved before zero', () => {
  const time = part('loose', [3, 250], 0.8)
  const guide = part('hats', [48, 288], 0.7)
  const draft = grooveDraft(time, new Set(time.notes.map((n) => n.id)), guide, 1)
  assert.equal(draft.reason, '')
  assert.equal(draft.after[0].start, 0)
  assert.ok(Math.abs(draft.after[1].start - 0.5) < 1e-8)
})

test('Chords stay together. Hidden, silent and unselected notes are not retimed.', () => {
  const song = part('phrase', [4, 4, 279, 320, 370, 1920])
  song.notes[4].velocity = 0
  const guide = part('kit', [0, 0, 320, 1920])
  const draft = grooveDraft(song, new Set(song.notes.filter((_, i) => i !== 3).map((n) => n.id)), guide, 1)
  assert.equal(draft.reason, '')
  assert.deepEqual(
    draft.after.map((n) => Math.round(n.start * 480)),
    [0, 0, 320],
  )
  assert.equal(draft.guide.length, 3)
  assert.equal(draft.changes.size, 3)
  song.notes[3].pitch = song.notes[2].pitch
  const collision = grooveDraft(song, new Set(song.notes.slice(0, 3).map((n) => n.id)), guide, 1)
  assert.match(collision.reason, /same pitch/)
  assert.equal(collision.changes.size, 0)
})
test('Missing beats, near ties and ambiguous selections do not partially change the take', () => {
  for (const ticks of [[], [0, 480], [...even, 320], even.slice(0, -1)]) {
    const draft = grooveDraft(source, ids, part('kit', ticks), 1)
    assert.ok(draft.reason)
    assert.equal(draft.changes.size, 0)
  }
  assert.equal(grooveDraft(source, new Set(), part('kit', even), 1).changes.size, 0)
  assert.equal(grooveDraft(part('phrase', [1, 5]), ids, part('kit', even), 1).changes.size, 0)
})
test('Only other tracks with audible note starts in the same time range can guide the phrase', () => {
  const song = blank(),
    piano = makeTrack('piano'),
    drums = makeTrack('drums'),
    keys = makeTrack('piano')
  piano.clips = [source]
  drums.clips = [part('backbeat', even), part('empty', []), part('trim', [1920]), part('late', even, 12)]
  keys.clips = [part('other', swing), part('early', [0], 7)]
  song.tracks = [piano, keys, drums]
  assert.deepEqual(
    guides(song, piano.id, source).map((x) => x.clip.name),
    ['backbeat', 'other'],
  )
})
