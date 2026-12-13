import test from 'node:test'
import assert from 'node:assert/strict'
import { createMusic } from '../src/sdk'
import { localAtCap, reviewScope, pairedPreview } from '../src/sdk/musicReview'
import { makeTrack } from '../src/music'
test('Mix review follows a new draft region while isolated review keeps the approved track and beat', () => {
  const p = createMusic()
  const other = makeTrack('lead', 1)
  p.tracks.push(other)
  const selected = { trackId: other.id, clipId: 'new' }
  other.clips.push({ id: 'new', start: 88 } as (typeof other.clips)[number])
  assert.equal(reviewScope(p, selected, 0, undefined, 0).at, 88)
  other.clips[0].duration = 64
  for (const [at, expected] of [
    [0, 88],
    [88, 88],
    [132, 132],
    [152, 88],
    [400, 88],
  ])
    assert.equal(pairedPreview(p, selected, at), expected)
  const mixOnly = { ...p, tracks: [{ ...p.tracks[0], mute: true }, other] }
  assert.equal(pairedPreview(mixOnly, selected, 0, p), 0)
  assert.equal(pairedPreview(p, selected, 0, { ...p, tracks: [p.tracks[0]] }), 88)
  assert.deepEqual(reviewScope(p, selected, 88, p.tracks[0].id, 3), {
    at: 3,
    label: 'Isolated track 1 from beat 3.00',
  })
  assert.throws(() => reviewScope(p, selected, 88, 'missing', 3))
})
test('Only local shortcuts work with an exhausted provider', () => {
  for (const text of ['Undo it!', 'REDO last edit.', 'Loop this clip'])
    assert.equal(localAtCap(text, true), true)
  for (const text of ['Loop this clip', 'Undo and sing', 'Order this'])
    assert.equal(localAtCap(text, false), false)
})
