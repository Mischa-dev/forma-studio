import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import {
  keySignature,
  spellPitch,
  pitchAt,
  keyName,
  notesFor,
  symbols,
  gridSteps,
  bars,
  slices,
  tick,
  trackNotes,
} from '../src/notation/events'
import { meter } from '../src/conductor'
import { writeMusicXML } from '../src/notation/musicxml'
import { blank } from '../src/music'
import { uid, type Note } from '../src/model'

const n = (pitch: number, start: number, duration: number): Note => ({
  pitch,
  start,
  duration,
  id: uid(),
  velocity: 0.87,
})
test('circle of fifths, accidental spelling and ledger lines across all octaves', () => {
  for (let fifths = -7; fifths <= 7; fifths++)
    for (const min of [true, false]) {
      const sig = keySignature(keyName(fifths, min))
      assert.equal(sig.fifths, fifths)
      for (let line = -7; line < 70; line++) {
        const pitch = pitchAt(line, sig)
        if (pitch && pitch < 127) assert.equal(spellPitch(pitch, sig).line, line)
      }
    }
  assert.deepEqual(spellPitch(59, keySignature('Cb major')), { step: 'C', alter: -1, octave: 4, line: 28 })
  assert.deepEqual(spellPitch(60, keySignature('C# major')), { step: 'B', alter: 1, octave: 3, line: 27 })
})
test('a note appears only in the bars it sounds in and remains one event through a meter change', () => {
  const p = blank()
  p.meters = [{ id: uid(), beat: 4, beats: 3, unit: 4 }]
  const c = {
    id: uid(),
    name: 'A',
    start: 0,
    duration: 10,
    notes: [n(60, 0, 1), n(64, 1, 1), n(67, 3, 2.5), n(72, 7, 3)],
  }
  p.tracks[0].clips = [c]
  const list = bars(p, trackNotes(p.tracks[0]), 0, 3)
  assert.deepEqual(
    list.map((m) => m.notes.map((n) => n.note.pitch)),
    [[60, 64, 67], [67], [72]],
  )
  assert.deepEqual(
    list.map((m) => slices(m, m.notes).reduce((n, q) => n + q.length, 0)),
    [3840, 2880, 2880],
  )
  const out = writeMusicXML(p)
  assert.equal(out.match(/<tie type="start"/g)?.length, 1)
  assert.equal(out.match(/<tie type="stop"/g)?.length, 1)
})
test('automatic notation preserves a straight beat followed by triplets without moving MIDI', () => {
  const p = blank()
  const c = {
    id: uid(),
    name: 'A',
    start: 0,
    duration: 4,
    notes: [
      n(60, 0, 0.49),
      n(63, 0.501, 0.47),
      n(67, 1, 1 / 3),
      n(68, 1 + 1 / 3, 1 / 3),
      n(70, 1 + 2 / 3, 1 / 3),
    ],
  }
  const original = structuredClone(c)
  const list = notesFor([c], gridSteps.Auto, meter(p))
  assert.deepEqual(
    list.map((n) => n.start),
    [0, 480, 960, 1280, 1600],
  )
  const [m] = bars(p, list, 0, 1)
  const out = slices(m, m.notes).flatMap((event) => symbols(m, event, true))
  assert.deepEqual(
    out.map((n) => n.value.type),
    ['eighth', 'eighth', 'eighth', 'eighth', 'eighth', 'half'],
  )
  assert.deepEqual(
    out.map((n) => n.value.triplet),
    [false, false, true, true, true, false],
  )
  assert.deepEqual(c, original)
})
test('MusicXML independent voices, chords, pickup, escaped labels and a silent measure', () => {
  const p = blank()
  p.name = 'Music < & >'
  p.tracks[0].clips = [
    {
      id: uid(),
      name: 'line',
      start: 0,
      duration: 9,
      notes: [n(48, 0, 1), n(60, 0, 0.5), n(64, 0, 0.5), n(72, 7, 1)],
    },
  ]
  p.meters = [{ id: uid(), beat: 1, beats: 4, unit: 4 }]
  const out = writeMusicXML(p)
  assert.ok(out.includes('Music &lt; &amp; &gt;'))
  assert.ok(
    out.includes('<chord/>') && out.includes('<rest measure="yes"/>') && out.includes('implicit="yes"'),
  )
  assert.ok(out.includes('<backup><duration>' + tick(1) + '</duration>'))
  assert.ok(out.includes('<voice>2</voice>'))
})
