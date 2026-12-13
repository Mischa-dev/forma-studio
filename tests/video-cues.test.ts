import { test } from 'node:test'
import assert from 'node:assert/strict'
import { blank, makeTrack } from '../src/music'
import { timing } from '../src/conductor'
import { midiMarkers } from '../src/videoCues'
import { loopProject } from '../src/range'
import { patchPad } from '../src/drumVoice'
import { uid } from '../src/model'

const hit = (start: number, pitch = 60, velocity = 0.8) => ({
  id: uid(),
  start,
  pitch,
  velocity,
  duration: 0.5,
})
test('MIDI cues follow a tempo ramp through a partial loop without re-triggering a held chord', () => {
  const p = blank()
  p.tempos = [
    { beat: 0, bpm: 144, ramp: true, id: 'a' },
    { beat: 8, bpm: 80, id: 'b' },
  ]
  p.loopStart = 3
  p.loopEnd = 7
  const t = p.tracks[0]
  t.mute = true
  t.clips = [
    {
      id: 'i',
      name: 'Phrase',
      start: 1,
      duration: 7,
      notes: [
        hit(1.85),
        hit(2, 64),
        hit(2, 71),
        hit(3.7, 64),
        hit(6, 71),
        hit(6.5),
        hit(5.75, 64),
        hit(3.2, 64, 0),
        hit(8),
      ],
    },
  ]
  const copy = structuredClone(p)
  const all = midiMarkers(p, t.id, '', true)!
  assert.deepEqual(
    all.options.map((o) => o.name),
    ['E4', 'B4'],
  )
  const beats = [0, 1.7, 3.75]
  const map = timing(loopProject(p))
  assert.equal(all.count, 3)
  all.cues!.forEach((m, i) => assert.ok(Math.abs(m.at - map.seconds(beats[i])) < 1e-7))
  assert.equal(midiMarkers(p, t.id, 'note:71', true)?.count, 1)
  assert.equal(midiMarkers(p, t.id, 'note:71', false)?.count, 2)
  assert.equal(midiMarkers(p, t.id, 'note:60', true)?.count, 0)
  assert.equal(midiMarkers(p, 'gone', '', true), undefined)
  assert.deepEqual(p, copy)
})
test('Pads share keyboard aliases. Ignore silent pads and muted, audio and zero-gain regions', () => {
  const p = blank()
  const t = makeTrack('drums')
  Object.assign(t, patchPad(t, 38, { mute: true }))
  p.tracks = [t]
  const clip = {
    id: 'x',
    name: 'Counter',
    start: 0,
    duration: 2,
    notes: [hit(0, 36), hit(0.5, 60), hit(1, 38), hit(1.5, 42), hit(2, 36)],
  }
  t.clips = [
    clip,
    { ...clip, id: 'double', start: 0.2, notes: [hit(0.3, 36)] },
    { ...clip, id: 'off', start: 2, muted: true },
    { ...clip, id: 'silent', start: 4, gain: 0 },
    { ...clip, id: 'audio', start: 6, audio: '/loops/drums-0.wav' },
  ]
  const all = midiMarkers(p, t.id, '', false)!
  assert.deepEqual(
    all.options.map((o) => o.name),
    ['Kick', 'Closed hat'],
  )
  assert.deepEqual(
    all.cues!.map((c) => c.at),
    [0, 0.25, 0.75],
  )
  const kick = midiMarkers(p, t.id, 'pad:36', false)!
  assert.deepEqual(
    kick.cues!.map((c) => c.name),
    ['Kick 1', 'Kick 2'],
  )
  assert.equal(midiMarkers(p, t.id, 'note:60', false)?.count, 0)
})
test('An imported note trimmed to its start is silent even if the relative times round differently', () => {
  const p = blank()
  const t = p.tracks[0]
  const c = {
    id: 'cut',
    name: 'Imported',
    start: 4,
    duration: 4 - 3.9,
    notes: [hit(0), hit(4.1 - 4, 64)],
  }
  assert.ok(c.notes[1].start < c.duration)
  assert.equal(c.start + c.notes[1].start, c.start + c.duration)
  t.clips = [c]
  p.loopStart = 4
  p.loopEnd = 8
  for (const loop of [false, true]) {
    assert.equal(midiMarkers(p, t.id, '', loop)?.count, 1)
    assert.equal(midiMarkers(p, t.id, 'note:64', loop)?.count, 0)
  }
  c.duration += 1 / 480
  assert.equal(midiMarkers(p, t.id, '', false)?.count, 2)
})
test('Do not silently truncate a long mix to the Video limit', () => {
  const p = blank()
  const t = p.tracks[0]
  t.name = 'B'.repeat(256)
  t.clips = [
    {
      id: 'many',
      name: 'Pattern',
      start: 0,
      duration: 2001,
      notes: Array.from({ length: 2001 }, (_, i) => hit(i)),
    },
  ]
  const full = midiMarkers(p, t.id, '', false)!
  assert.equal(full.count, 2001)
  assert.equal(full.cues, undefined)
  p.loopEnd = 2000
  const loop = midiMarkers(p, t.id, '', true)!
  assert.equal(loop.cues?.length, 2000)
  assert.equal(loop.cues?.[0].name, t.name)
})
