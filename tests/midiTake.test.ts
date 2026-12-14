import { test } from 'node:test'
import assert from 'node:assert/strict'
import { blank, makeTrack } from '../src/music'
import { MidiTake, recordingLane, placeMidiParts } from '../src/midiTake'
import { exportMidiParts, importMidi } from '../src/media'

test('routed parts use one clock, preserve releases on their origin and trim at punch-out', () => {
  const song = blank()
  const a = song.tracks[0],
    b = makeTrack('piano', 1)
  song.tracks.push(b)
  const take = new MidiTake(recordingLane(a), 8, 12)
  take.press(60, 1, 0.25)
  take.select(b)
  take.press(67, 0.6, 1)
  take.release(60, 2)
  assert.equal(take.preview().notes.get(a.id)![0].duration, 1.75)
  assert.deepEqual(take.preview().notes.get(b.id), [])
  take.select(a)
  take.press(60, 0.5, 3)
  take.release(60, 3.5)
  const parts = take.finish(song, 4)
  assert.deepEqual(
    parts.map(({ clip }) => clip.notes.map((n) => [n.start, n.duration])),
    [
      [
        [0.25, 1.75],
        [3, 0.5],
      ],
      [[1, 3]],
    ],
  )
  const result = placeMidiParts(song, parts, a.id)
  assert.equal(result.focus?.track.id, a.id)
  assert.deepEqual(
    result.tracks.map((t) => t.clips[0].start),
    [8, 8],
  )
  assert.deepEqual(
    song.tracks.map((t) => t.clips.length),
    [0, 0],
  )
})

test('a later overlap at the track limit rejects the whole pass and both parts remain recoverable', async () => {
  const song = blank()
  song.tracks.push(...Array.from({ length: 127 }, () => makeTrack('piano')))
  const [a, b] = song.tracks
  const take = new MidiTake(recordingLane(a), 0)
  take.press(60, 1, 0)
  take.release(60, 1)
  take.select(b)
  take.press(64, 1, 1)
  b.clips.push({ id: 'peer', name: 'Existing', start: 1, duration: 2, notes: [] })
  const parts = take.finish(song, 2)
  assert.throws(() => placeMidiParts(song, parts, b.id), /own track/)
  assert.equal(a.clips.length, 0)
  assert.equal(b.clips[0].id, 'peer')
  const recovery = await importMidi(exportMidiParts(song, parts))
  assert.deepEqual(
    recovery.tracks.map((t) => t.clips.flatMap((c) => c.notes.map((n) => n.pitch))),
    [[60], [64]],
  )
})

test('a wheel-only temporary piano can accompany notes on an existing instrument', () => {
  const p = blank()
  const audio = makeTrack('audio')
  p.tracks.push(audio)
  const take = new MidiTake(recordingLane(makeTrack('piano'), audio.id), 0)
  take.lane.moves.set('bend', [{ beat: 0.3, value: 0.85 }])
  take.select(p.tracks[0])
  take.press(60, 1, 0.5)
  const { tracks } = placeMidiParts(p, take.finish(p, 2), p.tracks[0].id)
  assert.equal(tracks[0].clips[0].notes[0].pitch, 60)
  assert.equal(tracks[1], audio)
  assert.equal(tracks[2].clips.length, 0)
  assert.ok(tracks[2].curves?.bend?.some(point => point.value === 0.85))
})
