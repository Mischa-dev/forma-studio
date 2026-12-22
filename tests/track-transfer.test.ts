import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { copyTracks, baseCopy, relativeRoot, regionRef } from '../src/trackTransfer'
import { sourceMap, captureTiming } from '../src/tempoEdits'
import { blank, makeTrack } from '../src/music'
import { timing } from '../src/conductor'
import { duckSettings, createBus } from '../src/routing'
import { validateProject } from '../src/validate'
import type { Clip } from '../src/model'

const near = (a: number, b: number, e = 1e-6) => assert.ok(Math.abs(a - b) < e, a + ' != ' + b)
const lead: Clip = {
  id: 'hook',
  name: 'Hook',
  start: 2,
  duration: 8,
  notes: [
    { id: 'one', pitch: 60, velocity: 0.9, start: 1, duration: 2 },
    { id: 'two', pitch: 67, velocity: 0.7, start: 6, duration: 0.25 },
  ],
}
const audio: Clip = {
  id: 'take',
  name: 'Take',
  start: 2,
  duration: 8,
  notes: [],
  audio: '/loops/take.wav',
  sourceBpm: 120,
}
test('Loop to loop import trims performances, scales clips + automation, and moves the original audio offset', () => {
  const p = blank(),
    dest = blank()
  const m = p.tracks[0],
    a = makeTrack('audio')
  p.tracks.push(a)
  a.clips = [audio]
  m.clips = [lead]
  p.loopStart = 4
  p.loopEnd = 8
  dest.loopStart = 8
  dest.loopEnd = 14
  m.curves = {
    pan: [
      { beat: 0, value: 0 },
      { beat: 8, value: 1 },
    ],
  }
  const spec = {
    ...baseCopy,
    scope: 'Loop',
    clock: 'Fit loop',
    ids: [a.id, m.id],
    pitch: -2,
    pitchAudio: true,
  } as const
  const result = copyTracks(p, dest, spec)
  const [leadTrack, vocal] = result.tracks
  const c = vocal.clips[0]
  near(c.offset!, 1)
  near(c.start, 8)
  near(c.duration, 6)
  near(sourceMap(c, dest.bpm).seconds(c.duration), 2)
  assert.equal(c.pitch, -2)
  assert.deepEqual(leadTrack.curves?.pan, [
    { beat: 8, value: 0.5 },
    { beat: 14, value: 1 },
  ])
  assert.equal(leadTrack.clips[0].notes.length, 1)
  const n = leadTrack.clips[0].notes[0]
  near(n.duration, 1.5)
  near(n.pitch, 58)
  near(n.start, 0)
  assert.equal(p.tracks[0].clips[0].notes[0].pitch, 60)
  assert.equal(dest.tracks.length, 1)
  assert.doesNotThrow(() => validateProject(result.song))
})
test('An import can retain elapsed time through separate tempo ramps and a reversed recording clock', () => {
  const p = blank(),
    d = blank(),
    t = makeTrack('audio')
  p.bpm = 126
  p.tempos = [{ beat: 16, id: 'a', bpm: 98, ramp: true }]
  d.bpm = 88
  d.tempos = [{ beat: 15, id: 'b', bpm: 161, ramp: true }]
  p.tracks[0].clips = [lead]
  p.tracks.push(t)
  const c = { ...audio, reverse: true, sourceTempos: [{ beat: 6, id: 'c', bpm: 138, ramp: true }] }
  t.clips = [c, { ...audio, ...captureTiming(p, 2, 3), id: 'native' }]
  const result = copyTracks(p, d, { ...baseCopy, clock: 'Keep time', ids: p.tracks.map((t) => t.id), at: 4 })
  const next = result.tracks[1].clips[0],
    midi = result.tracks[0].clips[0]
  const a = timing(p),
    b = timing(d)
  near(b.span(4, next.start), a.seconds(c.start))
  near(b.span(next.start, next.start + next.duration), a.span(c.start, c.start + c.duration))
  near(b.span(midi.start, midi.start + midi.notes[0].start), a.span(2, 3))
  const src = sourceMap(c, p.bpm),
    dst = sourceMap(next, d.bpm)
  for (let n = 0; n <= 80; n++) {
    const x = n * 0.1
    const y = b.advance(next.start, a.span(c.start, c.start + c.duration - x)) - next.start
    near(src.seconds(x), dst.seconds(next.duration - y), 0.0005)
  }
  const original = result.tracks[1].clips[1]
  near(sourceMap(original, d.bpm).seconds(original.duration), 3)
  assert.doesNotThrow(() => validateProject(result.song))
})
test('Copy routes only to the imported buses and sidechains, with drum-safe pitch and independent strip-only copies', () => {
  const p = blank(),
    d = blank(),
    drums = makeTrack('drums'),
    m = p.tracks[0]
  p.tracks.push(drums)
  const group = createBus(p, 'group'),
    aux = createBus(p, 'aux')
  p.buses = [group, aux, createBus(p, 'aux')]
  drums.clips = [{ ...lead, id: 'kick' }]
  m.clips = [lead]
  m.output = group.id
  m.duck = duckSettings(drums.id)
  m.sends = [{ id: aux.id, level: 0.5, pre: true }]
  const spec = { ...baseCopy, ids: [m.id, drums.id], pitch: relativeRoot('C', 'E♭ major'), at: 2 }
  const { tracks, buses, song } = copyTracks(p, d, spec)
  assert.equal(spec.pitch, 3)
  assert.equal(tracks[0].clips[0].notes[0].pitch, 63)
  assert.equal(tracks[1].clips[0].notes[0].pitch, 60)
  assert.deepEqual(tracks[0].sends, [{ id: buses[1].id, level: 0.5, pre: true }])
  assert.equal(tracks[0].duck?.source, tracks[1].id)
  assert.equal(tracks[0].output, buses[0].id)
  assert.notEqual(buses[0].id, group.id)
  assert.equal(buses.length, 2)
  assert.doesNotThrow(() => validateProject(song))
  const single = copyTracks(p, d, { ...spec, scope: 'Regions', regions: [regionRef(m, lead)] })
  assert.equal(single.tracks[0].duck, undefined)
  near(single.tracks[0].clips[0].start, 2)
  const preset = copyTracks(p, d, { ...spec, scope: 'Instruments' })
  assert.ok(preset.tracks.every((t) => !t.clips.length))
  assert.equal(preset.tracks[0].duck?.source, preset.tracks[1].id)
})
test('Destination harmony wins at overlaps and no unrelated tracks or markers are replaced', () => {
  const a = blank(),
    b = blank(),
    t = a.tracks[0]
  t.clips = [lead]
  a.chords = [
    { id: 'q', beat: 1, duration: 3, root: 6, quality: 'm' },
    { id: 'r', beat: 5, duration: 4, root: 2, quality: 'm' },
  ]
  b.chords = [{ id: 'b', beat: 4, duration: 4, root: 2, quality: '' }]
  a.markers = [{ id: 'a', beat: 2, name: 'Start', color: '#333333' }]
  const result = copyTracks(a, b, {
    ...baseCopy,
    ids: [t.id],
    at: 4,
    chords: true,
    harmony: true,
    markers: true,
  })
  assert.equal(result.skipped, 1)
  assert.equal(result.song.chords?.length, 2)
  assert.equal(result.song.markers?.[0].beat, 6)
  assert.equal(result.tracks[0].clips[0].notes[0].pitch, 62)
  assert.equal(result.song.tracks[0], b.tracks[0])
})

test('Tracks copied out of a folder keep the level and mute they were heard at', () => {
  const p = blank()
  const t = { ...makeTrack('piano'), volume: 0.6, folder: 'f' }
  p.tracks = [t]
  p.folders = [{ id: 'f', name: 'F', color: '#8fa3bf', volume: 0.5, mute: true, solo: false }]
  const copied = (mix: boolean) => {
    const { tracks } = copyTracks(p, blank(), { ...baseCopy, ids: [t.id], scope: 'Instruments', mix })
    return tracks[0]
  }
  assert.deepEqual([copied(true).volume, copied(true).mute, copied(true).folder], [0.3, true, undefined])
  assert.deepEqual([copied(false).volume, copied(false).mute], [0.8, false])
})
