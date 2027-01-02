import assert from 'node:assert/strict'
import test from 'node:test'
import { followVoice } from '../src/hum/follow'
import { readNotes, type Hummed } from '../src/hum/notes'
import { onBeat, speedOf } from '../src/hum/timing'
import {
  approve,
  besideNotes,
  draft,
  halve,
  isBare,
  join,
  nextUnsure,
  octave,
  remove,
  repitch,
  toClip,
} from '../src/hum/tune'
import { uid, type Clip } from '../src/model'
import { blank } from '../src/music'
import { pair, score } from './hum-score'
import { cases, hum, rate, tunes } from './hum-voices'

const read = (name: string, voice: string, seed: number) => {
  const made = hum(tunes[name], 57, 100, { ...cases[voice], seed })
  return { ...made, notes: readNotes(followVoice(made.sound, rate)) }
}
const mark = ({ sung, notes }: ReturnType<typeof read>) =>
  score(pair(sung, notes).filter((i) => i >= 0).length, notes.length, sung.length)

// scripts/hum-accuracy.ts measures this properly, with real singers. These only catch a step backwards.
for (const [voice, least] of [
  ['Clear "da da da"', 1],
  ['Clear closed-mouth hum', 0.9],
  ['Strong wobble, closed mouth', 0.9],
  ['Long slides', 0.9],
  ['Room noise (10 dB)', 0.97],
  ['Mains hum (15 dB)', 0.97],
] as const)
  test('reads a tune hummed with: ' + voice, () => {
    for (const [i, name] of ['Twinkle', 'Greensleeves'].entries())
      assert.ok(mark(read(name, voice, 40 + i)) >= least, name)
  })

test('silence, noise and very short recordings have no notes', () => {
  const noise = Float32Array.from({ length: rate }, (_, i) => 0.2 * Math.sin(i * i * 12.9898))
  for (const sound of [new Float32Array(0), new Float32Array(200), new Float32Array(rate), noise])
    assert.ok(readNotes(followVoice(sound, rate)).length <= 1)
})

test('a note sung halfway between two keys is marked, with the other key', () => {
  // Every note is in tune but the third, which sits almost half a semitone up.
  const tune: [number, number][] = [
    [0, 1],
    [2, 1],
    [4.45, 1],
    [0, 1],
    [5, 1],
    [4, 1],
    [2, 1],
    [0, 2],
  ]
  const { sound } = hum(tune, 57, 100, { loose: 0, wobble: 0, seed: 3 })
  const notes = readNotes(followVoice(sound, rate))
  assert.equal(notes.length, tune.length)
  assert.equal(notes[2].doubt, 'between')
  assert.deepEqual([notes[2].pitch, notes[2].other].sort(), [61, 62])
  assert.ok(notes.filter((n) => n.doubt).length <= 2)
})

test('finds the speed, and counts beats through a tune that slows down', () => {
  const times = (bpm: number, beats: number[], slow = 0) => {
    let at = 1
    return beats.map((b, i) => {
      const now = at
      at += (b * 60) / (bpm * (1 - (slow * i) / beats.length))
      return now
    })
  }
  const beats = [1, 1, 0.5, 0.5, 1, 1, 1, 2, 1, 1, 0.5, 0.5, 1, 1, 2]
  assert.equal(speedOf(times(96, beats)), 96)
  assert.equal(speedOf([0, 1, 2]), undefined)
  let sum = 0
  const want = beats.map((b) => (sum += b) - b)
  assert.deepEqual(onBeat(times(96, beats), 96, 0.5), want)
  assert.deepEqual(onBeat(times(96, beats, 0.12), 96, 0.5), want)
})

const note = (start: number, end: number, pitch: number, more: Partial<Hummed> = {}): Hummed => ({
  start,
  end,
  pitch,
  heard: pitch,
  other: pitch + 1,
  velocity: 0.8,
  risk: 0,
  ...more,
})

test('fixing a note settles it and leaves the rest', () => {
  const list = draft([
    note(1, 1.5, 60),
    note(1.5, 2, 62, { doubt: 'between', risk: 0.4 }),
    note(2, 2.2, 64, { doubt: 'short', risk: 0.3 }),
  ])
  const [a, b, c] = list
  assert.equal(nextUnsure(list)?.id, b.id)
  assert.equal(nextUnsure(list, c.id)?.id, b.id)
  assert.equal(nextUnsure(list, b.id, true)?.id, c.id)
  assert.equal(approve(list, b.id)[1].doubt, undefined)
  assert.equal(repitch(list, b.id, 63)[1].pitch, 63)
  assert.equal(repitch(list, b.id, 200)[1].pitch, 127)
  assert.equal(remove(list, a.id).length, 2)
  const cut = halve(list, a.id)
  assert.deepEqual(
    cut.slice(0, 2).map((n) => [n.start, n.end]),
    [
      [1, 1.25],
      [1.25, 1.5],
    ],
  )
  const whole = join(cut, a.id)
  assert.deepEqual([whole.length, whole[0].start, whole[0].end, whole[0].pitch], [3, 1, 1.5, 60])
  // A tune at the edge of the keyboard stays where it is.
  const top = draft([note(0, 1, 120)])
  assert.equal(octave(top, 1), top)
  assert.equal(octave(list, -1)[0].pitch, 48)
})

test('notes line up with the recording, or start on the first beat', () => {
  const p = { ...blank(), bpm: 120 }
  const list = draft([note(1, 1.5, 60), note(1.52, 2.1, 62)])
  const kept = toClip(p, list, { at: 8 })
  assert.equal(kept.start, 8)
  assert.deepEqual(
    kept.notes.map((n) => +n.start.toFixed(3)),
    [2, 3.04],
  )
  const fresh = toClip(p, list, { at: 4, fresh: true, grid: 0.5 })
  assert.deepEqual(
    fresh.notes.map((n) => [n.start, n.duration]),
    [
      [0, 1],
      [1, 1],
    ],
  )
  assert.equal(fresh.duration, 4)
  // Nothing may overlap or come out empty, even when two notes land together.
  const close = toClip(p, draft([note(1, 1.02, 60), note(1.03, 1.5, 62), note(1.5, 1.52, 64)]), {
    at: 0,
    fresh: true,
    grid: 0.5,
  })
  assert.deepEqual(
    close.notes.map((n) => n.pitch),
    [62, 64],
  )
  close.notes.forEach((n) => assert.ok(n.duration > 0))
  assert.deepEqual(toClip(p, [], { at: 0 }).notes, [])
})

test('the recording is kept beside its notes, silent and in line', () => {
  const p = { ...blank(), bpm: 120 }
  const clip: Clip = {
    id: uid(),
    name: 'Hum',
    start: 0,
    duration: 8,
    notes: [],
    audio: '/a.wav',
    sourceBpm: 120,
  }
  const beside = besideNotes({ ...p, bpm: 90 }, clip, draft([note(1, 2, 60)]), 4)
  assert.deepEqual([beside.start, beside.offset, beside.muted], [4, 1, true])
  assert.ok(Math.abs(beside.duration - 4.5) < 1e-6)
  assert.ok(isBare(p))
  const full = { ...p, tracks: [{ ...p.tracks[0], clips: [clip] }] }
  assert.ok(!isBare(full))
  assert.ok(isBare(full, clip.id))
})

test('a whistle keeps its octave', () => {
  const steps = [0, 2, 4, 5, 7, 4, 0]
  for (const home of [84, 91]) {
    let turn = 0
    const sound = Float32Array.from({ length: rate * 5 }, (_, i) => {
      const t = i / rate - 0.4,
        n = Math.floor(t / 0.6),
        since = t - n * 0.6
      turn += (440 * 2 ** ((home + (steps[n] ?? 0) + 0.15 * Math.sin(t * 33) - 69) / 12)) / rate
      const on = n >= 0 && n < steps.length && since < 0.54
      return on ? 0.2 * Math.min(1, since / 0.02, (0.54 - since) / 0.03) * Math.sin(2 * Math.PI * turn) : 0
    })
    assert.deepEqual(
      readNotes(followVoice(sound, rate)).map((n) => n.pitch),
      steps.map((s) => home + s),
    )
  }
})

test('a steady high voice never gets a note an octave down', () => {
  for (const seed of [1, 2, 3]) {
    const { sound, sung } = hum(tunes.Twinkle, 74, 100, { seed, wobble: 0.2 })
    const notes = readNotes(followVoice(sound, rate))
    assert.ok(
      notes.every((n) =>
        sung.some((q) => Math.abs(q.start - n.start) < 0.08 && Math.round(q.pitch) === n.pitch),
      ),
    )
  }
})
