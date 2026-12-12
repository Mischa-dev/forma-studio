import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Clip, Note } from '../src/model'
import { blank, makeTrack } from '../src/music'
import { octaveDraft, roomForLayer, samePhrase, type LayerOptions } from '../src/octave'

const note = (id: string, pitch: number, start = 0.31): Note => ({
  id,
  pitch,
  start,
  duration: 0.55,
  velocity: 0.8,
})
const make = (...notes: Note[]): Clip => ({ id: 'song', name: 'Take', start: 2, duration: 4, notes })
const defaults: LayerOptions = { interval: -12, velocity: 70, step: 0.25, strength: 0 }

test('Layers only selected audible notes and keeps invisible material, note identity and release length', () => {
  const clip = make(
    note('phrase', 60),
    note('other', 65),
    note('last', 64, 3.82),
    note('trimmed', 73, 4.01),
    { ...note('silent', 68), velocity: 0 },
  )
  const stored = structuredClone(clip)
  const ids = new Set(['phrase', 'trimmed', 'silent', 'last'])
  const draft = octaveDraft(clip, ids, { ...defaults, strength: 1 })
  assert.deepEqual(clip, stored)
  assert.equal(draft.notes.length, 7)
  assert.equal(new Set(draft.notes.map((n) => n.id)).size, 7)
  assert.deepEqual(
    draft.layer.map((n) => [n.pitch, n.start, n.duration, n.velocity]),
    [
      [48, 0.25, 0.55, 0.56],
      [52, 3.75, 0.55, 0.56],
    ],
  )
  assert.deepEqual(draft.notes.slice(0, 5), [
    { ...clip.notes[0], start: 0.25 },
    clip.notes[1],
    { ...clip.notes[2], start: 3.75 },
    ...clip.notes.slice(3),
  ])
  assert.deepEqual(draft.before, [stored.notes[0], stored.notes[2]])
  assert.equal(octaveDraft(clip, ids, defaults).layer[0].start, 0.31)
  assert.equal(octaveDraft(clip, ids, { ...defaults, strength: 0.5 }).layer[0].start, 0.28)
})

test('Skip out-of-range, same-tick and repeated layers without manufacturing an edit', () => {
  const clip = make(note('low', 10), note('line', 60), note('existing', 48, 0.31001))
  const nothing = octaveDraft(clip, new Set(['low', 'line']), { ...defaults, strength: 0 })
  assert.equal(nothing.notes, clip.notes)
  assert.equal(nothing.duplicates, 1)
  assert.equal(nothing.outside, 1)
  const high = make(note('top', 123), note('line', 60))
  const ids = new Set(['line', 'top'])
  const up = octaveDraft(high, ids, { ...defaults, interval: 12 })
  assert.equal(up.layer.length, 1)
  assert.equal(up.layer[0].pitch, 72)
  assert.equal(up.outside, 1)
  const repeated = octaveDraft({ ...high, notes: up.notes }, ids, { ...defaults, interval: 12 })
  assert.equal(repeated.notes, up.notes)
  assert.equal(octaveDraft(high, new Set(), defaults).notes, high.notes)
})

test('Silent notes are preserved but do not occupy a sounding pitch or block alignment', () => {
  const rest = { ...note('silent source', 60, 0.25), velocity: 0 }
  const silentBass = { ...note('silent bass', 48, 0.25), velocity: 0 }
  const clip = make(note('lead', 60), rest, silentBass)
  const draft = octaveDraft(clip, new Set(['lead']), { ...defaults, strength: 1 })
  assert.equal(draft.collision, false)
  assert.equal(draft.duplicates, 0)
  assert.equal(draft.layer.length, 1)
  assert.equal(draft.layer[0].pitch, 48)
  assert.deepEqual(draft.notes.slice(1, 3), [rest, silentBass])
})

test('Grid alignment cannot collapse distinct attacks on the same pitch', () => {
  const repeated = make(note('upbeat', 60, 0.23), note('downbeat', 60, 0.3))
  for (const ids of [new Set(['upbeat', 'downbeat']), new Set(['upbeat'])]) {
    const clip = ids.size === 1 ? make(repeated.notes[0], note('on-grid', 60, 0.25)) : repeated
    const draft = octaveDraft(clip, ids, { ...defaults, strength: 1 })
    assert.ok(draft.collision)
    assert.equal(draft.notes, clip.notes)
    assert.ok(!octaveDraft(clip, ids, defaults).collision)
  }
})

test('A rebased clip is safe only if starts, trim and individual notes still match', () => {
  const clip = make(note('one', 61))
  assert.ok(samePhrase(clip, { ...structuredClone(clip), name: 'New name' }))
  assert.ok(!samePhrase(clip, { ...clip, duration: 2 }))
  assert.ok(!samePhrase(clip, { ...clip, start: 3 }))
  assert.ok(!samePhrase(clip, make(note('two', 61))))
  assert.ok(!samePhrase(clip, make(note('one', 62))))
  assert.ok(!samePhrase(clip, make()))
})

test('Clip and project limits include notes hidden past trims', () => {
  const clip = make(note('one', 61, 10))
  const p = blank(),
    track = makeTrack('piano')
  p.tracks = [track]
  const full = { ...clip, notes: Array(32768).fill(clip.notes[0]) }
  assert.equal(roomForLayer(p, full, 1), false)
  track.clips = Array.from({ length: 10 }, () => ({ ...clip, notes: Array(25000).fill(clip.notes[0]) }))
  assert.equal(roomForLayer(p, clip, 0), true)
  assert.equal(roomForLayer(p, clip, 1), false)
})
