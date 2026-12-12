import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Clip, Track } from '../src/model'
import { blank, makeTrack } from '../src/music'
import { takeDestination } from '../src/takePlacement'

const source = makeTrack('audio')
const clip: Clip = {
  id: 'ending',
  audio: '/loops/drums-2.wav',
  start: 4,
  duration: 2,
  notes: [],
  name: 'Overdub',
}
const peer = { ...clip, id: 'opening', start: 2 }
const song = (...tracks: Track[]) => ({ ...blank(), tracks })

test('Import and record append to the current lane, including regions ending at the playhead', () => {
  const live = { ...source, name: 'New mix', clips: [peer], volume: 0.37 }
  for (const mode of ['import', 'record'] as const) {
    assert.equal(takeDestination(song(live), source, clip, mode), live)
    const emptied = { ...live, clips: [] }
    assert.equal(takeDestination(song(emptied), { ...source, clips: [clip] }, clip, mode), emptied)
  }
})

test('Overlapping takes use fresh tracks without copying peer clips or overwriting mixer edits', () => {
  const live = {
    ...source,
    name: 'Vocals',
    clips: [{ ...peer, start: 3 }],
    automation: [{ beat: 4, value: 0.4 }],
    volume: 0.37,
  }
  const next = takeDestination(song(live), source, clip, 'record')
  assert.equal(next.volume, live.volume)
  assert.equal(next.name, 'Vocals take')
  assert.notEqual(next.id, source.id)
  assert.equal(next.automation, undefined)
  assert.equal(live.automation.length, 1)
  assert.deepEqual(next.clips, [])
  const imported = takeDestination(song(live), source, clip, 'import')
  assert.notEqual(imported.id, source.id)
  assert.equal(imported.name, 'Overdub')
})

test('Removed or incompatible destinations never absorb a take or get resurrected', () => {
  const keys = makeTrack('piano')
  for (const track of [keys, { ...keys, id: source.id }]) {
    for (const mode of ['import', 'record'] as const) {
      const fresh = takeDestination(song(track), source, clip, mode)
      assert.equal(fresh.instrument, 'audio')
      assert.notEqual(fresh.id, source.id)
      assert.notEqual(fresh.id, keys.id)
      assert.equal(fresh.clips.length, 0)
    }
  }
})

test('Placement respects per-track, track count and project limits before committing', () => {
  const full = { ...source, clips: Array(2048).fill(peer) }
  assert.notEqual(takeDestination(song(full), source, clip, 'import').id, source.id)
  assert.throws(() => takeDestination(song(...Array(8).fill(full)), source, clip, 'record'), /song is full/)
  const others = Array.from({ length: 127 }, () => makeTrack('piano'))
  assert.equal(takeDestination(song(source, ...others), source, clip, 'record'), source)
  assert.throws(() => takeDestination(song(full, ...others), source, clip, 'import'), /own track/)
})
