import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { Clip } from '../src/model'
import { velocityDraft } from '../src/velocity'

const clip: Clip = {
  name: 'Contour',
  id: 'contour',
  start: 8,
  duration: 6,
  notes: [
    { id: 'last', start: 5, duration: 3, pitch: 61, velocity: 0.75 },
    { id: 'first', start: 1, duration: 0.5, pitch: 60, velocity: 1 },
    { id: 'chord', start: 1, duration: 1, pitch: 63, velocity: 0.5 },
    { id: 'early', start: 2, duration: 0.5, pitch: 66, velocity: 0.8 },
    { id: 'middle', start: 3, duration: 2, pitch: 65, velocity: 0.6 },
    { id: 'silent', start: 0, duration: 1, pitch: 65, velocity: 0 },
    { id: 'trim', start: 6, duration: 1, pitch: 65, velocity: 0.5 },
  ],
}

test('Velocity contours follow the time between attacks, keeping chord accents and trim', () => {
  const saved = structuredClone(clip)
  const build = velocityDraft(clip, undefined, 'Build', 50)
  assert.ok(build.enough)
  assert.equal(build.first, 1)
  assert.equal(build.end, 6)
  assert.deepEqual(
    [...build.changes],
    [
      ['first', 0.5],
      ['chord', 0.25],
      ['early', 0.5],
      ['middle', 0.6 * 0.75],
    ],
  )
  assert.deepEqual(
    build.after,
    build.before.map((n) => ({ ...n, velocity: build.changes.get(n.id) ?? n.velocity })),
  )
  assert.deepEqual(clip, saved)
  assert.equal(build.after[0], clip.notes[0])
  const fade = velocityDraft(clip, undefined, 'Fade', 50)
  assert.equal(fade.changes.get('last'), 0.375)
  assert.equal(fade.changes.get('early'), 0.8 * 0.875)
  assert.equal(fade.changes.has('first'), false)
  const swell = velocityDraft(clip, undefined, 'Swell', 50)
  assert.ok(swell.enough)
  assert.equal(swell.changes.has('middle'), false)
  assert.equal(swell.changes.get('early'), 0.8 * 0.75)
  assert.equal(swell.changes.get('last'), 0.375)
})

test('Shape selection anchors to audible selected starts, not clip edges or release time', () => {
  const ids = new Set(['early', 'middle', 'silent', 'trim'])
  const v = velocityDraft(clip, ids, 'Build', 75)
  assert.equal(v.first, 2)
  assert.equal(v.end, 5)
  assert.deepEqual([...v.changes], [['early', 0.8 * 0.75]])
  for (const r of [
    velocityDraft(clip, ids, 'Swell', 50),
    velocityDraft(clip, new Set(['first', 'chord']), 'Fade', 50),
    velocityDraft(clip, new Set(['silent', 'trim']), 'Build', 50),
  ]) {
    assert.equal(r.enough, false)
    assert.equal(r.changes.size, 0)
  }
})

test('Velocity edits cannot silence a quiet attack or make a sub-step note louder', () => {
  const quiet = {
    ...clip,
    notes: clip.notes.map((n) => ({ ...n, velocity: n.id === 'first' ? 2 / 127 : n.velocity * 0.001 })),
  }
  assert.deepEqual([...velocityDraft(quiet, undefined, 'Build', 10).changes], [['first', 1 / 127]])
  assert.equal(velocityDraft(quiet, undefined, 'Fade', 50).changes.size, 0)
})
