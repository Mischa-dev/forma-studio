import { test } from 'node:test'
import assert from 'node:assert/strict'
import { blank, makeTrack } from '../src/music'
import {
  chordName,
  liveChord,
  chordEnd,
  parseChord,
  progression,
  playChords,
  rangeChords,
  shiftChord,
  replaceChords,
  recognizeClip,
  conform,
  tones,
  styles,
  shapes,
  bassPitch,
} from '../src/chords'
import { addPart } from '../src/harmony'
import { exportMidi, importMidi } from '../src/media'
import { applyDelta, projectDelta } from '../src/delta'
import { validateProject } from '../src/validate'
import { editRange, loopProject } from '../src/range'
import { localCommand } from '../src/assistant'
import { meter } from '../src/conductor'
test('chord symbols preserve accidentals, slash voicings, extensions, scale degrees and enharmonic spelling', () => {
  assert.equal(chordName(parseChord('B♭maj7/D')!, 'F major'), 'Bbmaj7/D')
  assert.equal(chordName(parseChord('i', 'G minor')!), 'Gm')
  assert.equal(chordName(parseChord('IV', 'G major')!), 'C')
  assert.equal(chordName(parseChord('vii°', 'G major')!), 'F#dim')
  assert.equal(chordName(parseChord('bVII', 'C major')!, 'F major'), 'Bb')
  assert.equal(chordName(parseChord('G#mMaj7')!), 'G#mMaj7')
  assert.equal(parseChord('Q7'), undefined)
  for (const quality of shapes) {
    const s = parseChord('D' + quality + '/A')!
    assert.equal(s.quality, quality)
    assert.equal(bassPitch(s) % 12, 9)
    assert.equal(chordName(shiftChord({ ...s, id: 'x', beat: 0, duration: 4 }, -2)), 'C' + quality + '/G')
  }
})
test('all seven parts produce bounded, editable, voiced MIDI through a meter change', () => {
  const p = blank()
  p.meters = [{ beat: 4, id: 'new', beats: 6, unit: 8 }]
  const grid = meter(p),
    q = progression('Cmaj7 | F#m7b5 | G7/B | C', p, 0)
  assert.equal(chordEnd(q.at(-1)!), grid.start(4))
  for (const style of styles) {
    const part = addPart(p, q, style, { swing: 0.12, voicing: 'Open' })
    const clip = part.clips[0]
    const doc = validateProject({ ...p, chords: q, tracks: [part] })
    assert.ok(doc.tracks[0].clips[0].notes.length > 8)
    for (const n of clip.notes) {
      const c = q[grid.bar(n.start)]
      assert.ok(n.start + n.duration <= chordEnd(c) + 1e-6)
      assert.ok(tones(c).includes(n.pitch % 12) || c.bass === n.pitch % 12)
    }
  }
  assert.throws(() => progression('R D G', p, 0))
})
test('recognize, constrain, trim and overwrite chords without moving notes', () => {
  const p = blank(),
    list = progression('Dm G7 Cmaj7 Am', p, 0)
  const clip = playChords(list, 'Keys')
  assert.deepEqual(
    recognizeClip(clip, p).map((c) => chordName(c)),
    ['Dm', 'G7', 'Cmaj7', 'Am'],
  )
  const next = conform({ ...clip, notes: clip.notes.map((n) => ({ ...n, pitch: n.pitch + 1 })) }, list)
  for (const [i, n] of next.notes.entries()) {
    assert.ok(tones(list[Math.floor(n.start / 4)]).includes(n.pitch % 12))
    assert.equal(n.start, clip.notes[i].start)
    assert.equal(n.id, clip.notes[i].id)
  }
  const result = replaceChords(list, progression('F', p, 1, 0.5))
  assert.equal(result.length, 6)
  assert.equal(new Set(result.map((c) => c.id)).size, 6)
  assert.equal(
    rangeChords(result, 2, 7).reduce((n, c) => n + c.duration, 0),
    5,
  )
})
test('arrangement edits, collaborative changes, MIDI text events and verbal instructions preserve harmony', async () => {
  const p = blank(),
    sel = { trackId: p.tracks[0].id }
  const r = localCommand(
    'set chords to I V vi IV at bar 1 then write picked guitar from the chord track',
    p,
    sel,
    0,
  )
  const song = validateProject(r!.project!)
  assert.equal(song.tracks[1].instrument, 'guitar')
  const result = await importMidi(exportMidi(song))
  assert.deepEqual(
    result.chords?.map((c) => chordName(c)),
    ['C', 'G', 'Am', 'F'],
  )
  assert.deepEqual(
    result.chords?.map((c) => c.duration),
    [4, 4, 4, 4],
  )
  const transposed = localCommand('transpose the whole song up 2 semitones', song, sel, 0)
  assert.equal(chordName(transposed!.project!.chords![0]), 'D')
  const a = structuredClone(song),
    b = structuredClone(song)
  a.chords![0].quality = 'maj7'
  b.chords![1].quality = '7'
  const mixed = applyDelta(b, projectDelta(song, a))
  assert.equal(mixed.chords![0].quality, 'maj7')
  assert.equal(mixed.chords![1].quality, '7')
  const whole = { ...song, loopStart: 1.5, loopEnd: 6.5 }
  const loop = validateProject(loopProject(whole))
  assert.deepEqual(
    loop.chords?.map((c) => c.duration),
    [2.5, 2.5],
  )
  const copy = validateProject(editRange(whole, 'duplicate'))
  assert.deepEqual(
    copy.chords?.map((c) => c.duration),
    [4, 2.5, 2.5, 2.5, 1.5, 4, 4],
  )
  assert.equal(
    editRange(whole, 'remove').chords?.reduce((s, c) => s + c.duration, 0),
    11,
  )
})

test('live chord names use exact pitch classes and the lowest sounding bass', () => {
  const label = (...notes: number[]) => liveChord(notes, 'C major')
  assert.equal(label(), '')
  assert.equal(label(64, 60, 67, 72), 'C')
  assert.equal(label(72, 64, 67), 'C/E')
  assert.equal(label(60, 63, 67, 70), 'Cm7')
  assert.equal(label(60, 64, 67, 71), 'Cmaj7')
  assert.equal(label(60, 62, 63), 'C D D#')
  assert.equal(label(60, 67), 'C G')
  assert.equal(label(60, 61, 62, 63), '4 tones')
  assert.equal(liveChord([58, 62, 65], 'F major'), 'Bb')
})
