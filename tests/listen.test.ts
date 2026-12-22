import { test } from 'node:test'
import assert from 'node:assert/strict'
import { timing } from '../src/conductor'
import { Recording, type Listening } from '../src/listen/listen'
import { canLead, followRecording, placeChords, songGrid } from '../src/listen/place'
import type { Clip } from '../src/model'
import { blank, makeTrack } from '../src/music'

const rate = 11025
const seconds = 60 / 100
// C, Am, F and G, one bar each and twice over, after a short silence.
const bars = [
  [48, 60, 64, 67],
  [45, 60, 64, 69],
  [41, 60, 65, 69],
  [43, 59, 62, 67],
]
const early = 0.35
function play(speed = (_beat: number) => seconds) {
  const hits: number[] = [early]
  for (let b = 0; b < 32; b++) hits.push(hits[b] + speed(b))
  const out = new Float32Array(Math.ceil(hits[32] * rate))
  for (let b = 0; b < 32; b++) {
    const at = Math.round(hits[b] * rate),
      length = Math.round((hits[b + 1] - hits[b]) * rate)
    for (const pitch of bars[(b >> 2) % 4]) {
      const step = (2 * Math.PI * 440 * 2 ** ((pitch - 69) / 12)) / rate
      for (let i = 0; i < length; i++)
        for (let h = 1; h < 6; h++)
          out[at + i] += (Math.sin(step * h * i) * 0.06 * Math.exp((-3 * i) / rate)) / h
    }
    // A kick on one and three.
    if (b % 2 === 0)
      for (let i = 0; i < 1500; i++)
        out[at + i] += Math.sin((2 * Math.PI * 55 * i) / rate) * 0.4 * Math.exp(-i / 350)
  }
  return out
}
const take = (): Clip => ({
  id: 'take',
  name: 'Take',
  audio: '/loops/drums-0.wav',
  notes: [],
  sourceBpm: 120,
  start: 0,
  duration: (early + 32 * seconds) * 2,
  offset: 0,
})
const songOf = (clip: Clip) => ({ ...blank(), tracks: [{ ...makeTrack('audio'), clips: [clip] }] })
const names = (chords: { root: number; quality: string }[]) => chords.map((c) => c.root + c.quality)

test('A plain progression gives its speed, bars, chords and key', () => {
  const heard = new Recording(rate, play()).listen({ bar: 4 })
  assert.ok(Math.abs(heard.bpm - 100) < 0.5, 'heard ' + heard.bpm)
  assert.equal(heard.steady, true)
  assert.equal(heard.key, 'C major')
  assert.ok(Math.abs(heard.beats[heard.pickup] - early) < 0.05)
  assert.deepEqual(names(heard.chords), ['0', '9m', '5', '7', '0', '9m', '5', '7'])
})
test('The song takes the speed, and every chord starts on its bar', () => {
  const clip = take(),
    song = songOf(clip)
  assert.equal(canLead(song, clip), true)
  const heard = new Recording(rate, play()).listen({ bar: 4 })
  const next = followRecording(song, clip, heard)
  assert.equal(next.bpm, 100)
  assert.ok(next.chords!.every((c) => c.beat % 4 === 0))
  // The first note is as far into the recording as it ever was.
  const moved = next.tracks[0].clips[0],
    first = next.chords![0].beat
  const clock = timing(next)
  const into = clock.seconds(first) - clock.seconds(moved.start) + (moved.offset ?? 0)
  assert.ok(Math.abs(into - early) < 0.05, 'note at ' + into)
})
test('A recording that speeds up carries the song with it', () => {
  const heard = new Recording(
    rate,
    play((b) => 0.6 - b * 0.0025),
  ).listen({ bar: 4 })
  assert.equal(heard.steady, false)
  const clip = { ...take(), duration: (early + 32 * 0.6 - 496 * 0.0025) * 2 }
  const next = followRecording(songOf(clip), clip, heard)
  assert.ok(Math.abs(next.bpm - 100) < 5 && next.tempos!.length > 0)
  assert.ok(Math.abs(next.tempos!.at(-1)!.bpm - 114) < 5)
})
test('In a song with other parts, chords follow the bars it already has', () => {
  const clip = {
    ...take(),
    start: 6,
    sourceBpm: 100,
    duration: ((early + 32 * seconds) * 100) / 60,
    pitch: 2,
  }
  const song = { ...songOf(clip), bpm: 100 }
  song.tracks.push({
    ...makeTrack('piano', 1),
    clips: [{ id: 'k', name: 'Keys', notes: [], start: 0, duration: 4 }],
  })
  assert.equal(canLead(song, clip), false)
  const ask = songGrid(song, clip)
  assert.equal(ask.pickup, 2)
  assert.ok(Math.abs(ask.grid![1] - seconds) < 1e-6)
  const next = placeChords(song, clip, new Recording(rate, play()).listen(ask))
  assert.equal(next.bpm, 100)
  assert.deepEqual(next.tracks, song.tracks)
  // Heard in C, but the region is played two semitones up.
  assert.equal(next.chords![0].root, 2)
})
test('Silence and very short sounds find nothing, without trouble', () => {
  for (const length of [0, 10, 3000, rate * 5]) {
    const heard = new Recording(rate, new Float32Array(length)).listen({ bar: 4 })
    assert.deepEqual(heard.chords, [])
  }
})
test('A reversed region with its own speed changes is heard from its far end', () => {
  const clip: Clip = {
    ...take(),
    duration: 8,
    sourceBpm: 60,
    sourceTempos: [{ id: 'faster', beat: 4, bpm: 120 }],
  }
  const seconds = (c: Clip) => songGrid(songOf(c), c).grid!.map((t) => +t.toFixed(6))
  // Two aligned recordings with different speed maps are not one recording.
  const pair = songOf(clip)
  const other = { ...clip, id: 'other' }
  pair.tracks.push({ ...makeTrack('audio', 1), clips: [other] })
  assert.equal(canLead(pair, clip), true)
  pair.tracks[1].clips = [{ ...other, sourceTempos: undefined }]
  assert.equal(canLead(pair, clip), false)
  assert.deepEqual(seconds(clip), [0, 1, 2, 3, 4, 4.5, 5, 5.5, 6])
  assert.deepEqual(seconds({ ...clip, reverse: true }), [0, 0.5, 1, 1.5, 2, 3, 4, 5, 6])
})
test('A looped region gets its chords on every pass, up to its end', () => {
  const clip: Clip = { ...take(), start: 4, duration: 20, loop: 8 }
  const heard = {
    ...{ beats: [], runs: [], bpm: 120, steady: true, clear: 1, pickup: 0, key: 'C major' },
    chords: [
      { root: 0, quality: '', from: 0, to: 4 },
      { root: 7, quality: '', from: 4, to: 8 },
    ],
  } as Listening
  assert.deepEqual(
    placeChords(songOf(clip), clip, heard).chords!.map((c) => [c.beat, c.duration, c.root]),
    [
      [4, 4, 0],
      [8, 4, 7],
      [12, 4, 0],
      [16, 4, 7],
      [20, 4, 0],
    ],
  )
})
