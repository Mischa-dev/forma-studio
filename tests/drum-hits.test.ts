import { test } from 'node:test'
import assert from 'node:assert/strict'
import { blank } from '../src/music'
import type { Clip } from '../src/model'
import { drumHits, sourceClock, stillCurrent } from '../src/drumHits'
import { analyzeRhythm } from '../src/warp'

const base: Clip = {
  id: 'take',
  name: 'Taps',
  start: 4,
  duration: 4,
  offset: 0.25,
  audio: '/loops/drums-0.wav',
  notes: [],
  sourceBpm: 120,
}
test('The very first downbeat is a playable hit, not a Flex marker; quiet taps can be dropped', () => {
  const rate = 48000
  const taps = new Float32Array(rate * 2)
  for (const [at, velocity] of [
    [0, 0.98],
    [0.25, 0.18],
    [0.75, 0.58],
    [1.425, 0.8],
    [1.925, 0.45],
  ])
    taps[Math.round(rate * at)] = velocity
  const before = taps.slice()
  const info = analyzeRhythm([new Float32Array(taps.length), taps], rate)
  assert.deepEqual(taps, before)
  assert.ok(!info.hits.includes(0))
  assert.equal(info.attacks.length, 5)
  const { track, pattern } = drumHits(blank(), base, info, 38, 40)
  assert.equal(track.instrument, 'drums')
  assert.equal(pattern.audio, undefined)
  assert.equal(pattern.start, 4)
  assert.deepEqual(
    pattern.notes.map((n) => [n.pitch, n.start]),
    [
      [38, 0],
      [38, 1.5],
      [38, 2.85],
      [38, 3.85],
    ],
  )
  const v = pattern.notes.map((n) => n.velocity)
  assert.ok(v[0] > v[2] && v[2] > v[1] && v[1] > v[3])
  assert.equal(pattern.notes.at(-1)!.duration, 0.125)
  assert.deepEqual(base.notes, [])
})
test('A trim through a ringing tap does not invent a downbeat or count the lead-in peak', () => {
  for (const rate of [8000, 44100, 48000]) {
    const source = new Float32Array(rate * 2)
    for (const at of [0, 0.5, 1, 1.5]) {
      for (let i = 0; i < rate * 0.25; i++)
        source[at * rate + i] =
          (at === 0 ? 1 : 0.5) * Math.exp((-i / rate) * 26) * Math.cos((i / rate) * 2 * Math.PI * 200)
    }
    for (const after of [0.002, 0.03, 0.08]) {
      const start = Math.round(rate * after),
        lead = Math.min(start, Math.round(rate * 0.06))
      const info = analyzeRhythm([source.slice(start - lead)], rate, undefined, lead)
      assert.equal(info.attacks.length, 3)
      const times = info.attacks.map((x) => x.seconds).sort((a, b) => a - b)
      times.forEach((v, i) => assert.ok(Math.abs(v - ((i + 1) * 0.5 - after)) < 0.006))
      if (after >= 0.03) assert.equal(info.peak, 0.5)
    }
    const lead = Math.round(rate * 0.06)
    const intact = analyzeRhythm([source.slice(rate / 2 - lead)], rate, undefined, lead)
    assert.equal(intact.attacks.length, 3)
    assert.ok(intact.attacks.some((x) => x.seconds === 0 && x.level === 1))
  }
})
test('A quiet gap after a loud pre-roll click keeps a real new strike at the cut', () => {
  const rate = 48000
  const lead = Math.round(rate * 0.06)
  const source = new Float32Array(lead + 72000)
  source.fill(1, lead - 240, lead - 192)
  for (const at of [0, 0.5, 1]) source.fill(0.4, lead + rate * at, lead + rate * at + 48)
  const audible = analyzeRhythm([source.slice(lead)], rate)
  assert.equal(audible.attacks.length, 3)
  assert.deepEqual(analyzeRhythm([source], rate, undefined, lead), audible)
})

test('Source tempo points without a starting BPM use the project base, not a later steady tempo', () => {
  const p = blank()
  p.tempos = [{ id: 'later', beat: 2, bpm: 60 }]
  const c = { ...base, sourceBpm: undefined, sourceTempos: [{ id: 'slow', beat: 2, bpm: 80 }] }
  assert.equal(sourceClock(p, c).seconds(c.duration), 2.5)
  const { pattern } = drumHits(
    p,
    c,
    {
      attacks: [
        { seconds: 0.75, level: 0.5 },
        { seconds: 1.75, level: 0.8 },
      ],
    },
    36,
  )
  assert.deepEqual(
    pattern.notes.map((n) => n.start),
    [1.5, 3],
  )
  assert.equal(sourceClock(p, { ...c, sourceTempos: [] }).seconds(c.duration), 4)
})

test('Reversed audio follows the reversed recording clock, including tempo ramps and short last notes', () => {
  const song = blank()
  song.bpm = 90
  const c = {
    ...base,
    sourceTempos: [
      { id: 'a', beat: 2, bpm: 70, ramp: true },
      { id: 'b', beat: 3, bpm: 160 },
    ],
    reverse: true,
  }
  const map = sourceClock(song, c)
  const events = [0, 1.6, 2.7, 3.99]
  const attacks = events
    .map((t) => ({ seconds: map.seconds(c.duration) - map.seconds(c.duration - t), level: 0.7 }))
    .reverse()
  const { pattern } = drumHits(song, c, { attacks }, 36)
  assert.equal(pattern.notes.length, events.length)
  for (const [i, n] of pattern.notes.entries()) {
    assert.ok(Math.abs(n.start - events[i]) < 1e-7)
    assert.ok(n.start >= 0 && n.duration > 0 && n.start + n.duration <= 4)
  }
})
test('Untagged audio at a later steady tempo keeps native speed; a move, replacement, or tempo edit invalidates the draft', () => {
  const p = blank()
  p.tempos = [{ id: 'later', beat: 2, bpm: 60 }]
  const c = { ...base, sourceBpm: undefined }
  p.tracks[0].clips = [c]
  const x = drumHits(p, c, { attacks: [{ seconds: 1.4, level: 0.4 }] }, 42)
  assert.equal(x.pattern.notes[0].start, 1.4)
  const current = structuredClone(p)
  const ok = () => stillCurrent(current, p, p.tracks[0].id, c)
  current.tracks[0].mute = true
  assert.ok(ok())
  for (const edit of [
    { offset: 0.3 },
    { reverse: true },
    { start: 5 },
    { duration: 8 },
    { audio: '/loops/drums-1.wav' },
  ]) {
    current.tracks[0].clips[0] = { ...c, ...edit }
    assert.ok(!ok())
  }
  current.tracks[0].clips[0] = c
  current.tempos![0].bpm = 90
  assert.ok(!ok())
})
test('Empty audio and dense tap trains are explicit; a preview is never silently truncated', () => {
  const samples = new Float32Array(551 * 800)
  assert.equal(analyzeRhythm([samples], 8000).attacks.length, 0)
  for (let i = 0; i < samples.length; i += 800) samples[i] = 0.85
  const report = analyzeRhythm([samples], 8000)
  assert.equal(report.attacks.length, 512)
  assert.equal(report.clipped, true)
})
