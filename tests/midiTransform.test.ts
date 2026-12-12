import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { defaults, scales, transform, writeDraft, sameNotes, type Settings } from '../src/midiTransform'
import type { Clip, Note } from '../src/model'
import { makeTrack } from '../src/music'
import { validateProject } from '../src/validate'
import { blank } from '../src/music'

function tone(pitch: number, start = 0, duration = 1, velocity = 0.8): Note {
  return { id: 'n' + pitch + '_' + Math.round(start * 10000), pitch, start, duration, velocity }
}
function clip(...notes: Note[]): Clip {
  return { id: 'one', name: 'Keys', start: 4, duration: 4, notes }
}
const triad = clip(tone(60), tone(64), tone(67))
const pitch = (n: Note) => n.pitch
const time = (n: Note) => Number(n.start.toFixed(5))

test('arpeggiation follows grouped attacks, rests, direction, octave and gate', () => {
  const opt = defaults('C major')
  const original = structuredClone(triad)
  const result = transform(triad, 120, opt)
  assert.deepEqual(result.map(pitch), [60, 64, 67, 64])
  assert.deepEqual(result.map(time), [0, 0.25, 0.5, 0.75])
  assert.equal(result[0].duration, 0.25 * 0.78)
  assert.deepEqual(triad, original)
  const later = clip(tone(62, 2), tone(60))
  const notes = transform(later, 120, { ...opt, span: 2, order: 'Down' })
  assert.deepEqual(notes.map(pitch), [79, 76, 72, 67, 81, 77, 74, 69])
  assert.equal(notes[4].start, 2)
  assert.deepEqual(
    transform(later, 120, { ...opt, source: 'Played' }).map(pitch),
    [60, 60, 60, 60, 62, 62, 62, 62],
  )
  assert.throws(() => transform({ ...clip(tone(60, 0, 32768)), duration: 32768 }, 120, opt), /32,768/)
})

test('chord trigger respects scale quality, inversions, voicings, and MIDI boundaries', () => {
  const q = defaults('F# minor', 'chord')
  const roots = clip(tone(66), tone(69, 2))
  assert.deepEqual(transform(roots, 100, q).map(pitch), [66, 69, 73, 69, 73, 76])
  const result = transform(roots, 100, { ...q, shape: 'Minor 7', inversion: 1, voicing: 'Open' })
  assert.deepEqual(result.slice(0, 4).map(pitch), [69, 76, 78, 85])
  assert.equal(transform(triad, 100, q).length, 3)
  assert.deepEqual(transform(clip(tone(60)), 100, { ...q, shape: 'Octave', inversion: 1 }).map(pitch), [72, 84])
  const edges = transform(clip(tone(0), tone(127, 2)), 180, { ...q, voicing: 'Drop 2' })
  assert.equal(edges.length, 6)
  assert.ok(edges.every((n) => n.pitch >= 0 && n.pitch <= 127))
})

test('scale snap uses project accidentals, moves by scale degrees and merges unisons', () => {
  const opts = defaults('Bb major', 'scale')
  assert.equal(opts.root, 10)
  const s = defaults('C major', 'scale')
  assert.deepEqual(transform(clip(tone(61), tone(62)), 120, s).map(pitch), [62])
  assert.deepEqual(transform(clip(tone(61)), 120, { ...s, snap: 'Down', degree: 2 }).map(pitch), [64])
  const all = clip(...Array.from({ length: 128 }, (_, i) => tone(i, i / 40, 0.1)))
  for (const scale of Object.keys(scales) as Settings['scale'][]) {
    for (const snap of ['Up', 'Down', 'Nearest'] as const) {
      const notes = transform(all, 120, { ...opts, degree: -3, scale, snap })
      assert.equal(notes.length, 128)
      assert.ok(
        notes.every(
          (n) => n.pitch >= 0 && n.pitch <= 127 && scales[scale].includes((n.pitch - opts.root + 12) % 12),
        ),
      )
    }
  }
})

test('strum groups loose chords and spaces strings in milliseconds at different tempos', () => {
  const opts = defaults('C major', 'strum')
  const loose = clip(tone(60), tone(67, 0.01), tone(64, 0.02), tone(60, 2), tone(64, 2), tone(67, 2))
  const result = transform(loose, 120, opts)
  assert.deepEqual(result.map(pitch), [60, 64, 67, 67, 64, 60])
  assert.deepEqual(result.map(time), [0, 0.036, 0.072, 2, 2.036, 2.072])
  assert.equal(transform(loose, 60, opts).map(time)[1], 0.018)
  assert.ok(result[2].velocity < result[0].velocity)
})

test('humanization repeats the audition exactly and can switch to swing only', () => {
  const q = defaults('E minor', 'humanize')
  const source = clip(tone(60), tone(60, 0.5), tone(67, 3.997, 0.003))
  const preview = transform(source, 140, q)
  assert.deepEqual(transform(source, 140, q), preview)
  assert.ok(!sameNotes(preview, transform(source, 140, { ...q, seed: q.seed + 1 })))
  assert.ok(preview.every((n) => n.start >= 0 && n.duration > 0 && n.start + n.duration <= 4))
  const swung = transform(source, 120, { ...q, timing: 0, velocity: 0, length: 0, grid: '1/8', swing: 66 })
  assert.equal(swung[1].start, 0.66)
})

test('repeats stay inside the clip and ratchet hits follow the original note length', () => {
  const q = defaults('D minor', 'repeat')
  const source = clip(tone(60, 3.5, 0.5))
  const echoes = transform(source, 120, { ...q, shift: 7, feedback: 50 })
  assert.deepEqual(echoes.map(pitch), [60, 67])
  assert.equal(echoes[1].velocity, 0.4)
  const roll = transform(source, 90, { ...q, kind: 'Ratchet', gate: 60 })
  assert.deepEqual(roll.map(time), [3.5, 3.625, 3.75, 3.875])
  assert.ok(roll.every((n) => Math.abs(n.duration - 0.075) < 1e-6))
})

test('Applying FX preserves hidden notes and counts them against the clip limit', () => {
  const track = makeTrack('piano')
  const hidden = [tone(65, 4), tone(68, 4.25)]
  const c = clip(tone(60, 0), ...hidden)
  track.clips = [c]
  const draft = transform(c, 120, defaults('C major'))
  const edited = writeDraft(track, c, draft, false, 'Arpeggiator')
  assert.deepEqual(edited.notes.slice(draft.length), hidden)
  const copy = writeDraft(track, c, draft, true, 'Arpeggiator')
  assert.ok(sameNotes(copy.notes, draft))
  assert.deepEqual(c.notes.slice(1), hidden)
  assert.throws(() => writeDraft(track, c, new Array(32767).fill(draft[0]), false, 'Arpeggiator'), /32,768/)
})

test('writing in place preserves clip identity and metadata, while a copy skips occupied space', () => {
  const t = makeTrack('piano')
  const c = { ...triad, gain: 0.7 }
  t.clips = [{ ...c, id: 'later', start: 15 }, { ...c, id: 'next', start: 9, duration: 2 }, c]
  const before = structuredClone(t)
  const draft = transform(c, 110, defaults('C major'))
  const edited = writeDraft(t, c, draft, false, 'Arpeggiator')
  assert.equal(edited.id, c.id)
  assert.equal(edited.gain, c.gain)
  assert.ok(sameNotes(edited.notes, draft))
  const copy = writeDraft(t, c, draft, true, 'Arpeggiator')
  assert.notEqual(copy.id, c.id)
  assert.equal(copy.start, 11)
  assert.deepEqual(t, before)
  validateProject({ ...blank(), tracks: [{ ...t, clips: [...t.clips, copy] }] })
})
