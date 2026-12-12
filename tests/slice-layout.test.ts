import { test } from 'node:test'
import assert from 'node:assert/strict'
import { blank, makeTrack } from '../src/music'
import { slicePhrase, defaultMap, equalCuts } from '../src/samplerVoice'
import { timing } from '../src/conductor'
import { readProject, writeProject } from '../src/media'
import { validateProject } from '../src/validate'

function fixture() {
  const song = blank()
  const t = makeTrack('lead')
  t.detune = 0
  t.sampler = {
    name: 'Cuts',
    length: 2,
    offset: 0.125,
    audio: 'data:audio/wav;base64,AAAA',
    peaks: [1, 0, 1],
  }
  t.mapping = {
    ...defaultMap(),
    mode: 'slice' as const,
    root: 51,
    from: 0.125,
    to: 0.875,
    cuts: [0.25, 0.5, 0.625],
  }
  song.bpm = 120
  song.tracks = [t]
  return { song, t }
}
test('Sliced audio becomes one editable trigger per visible slice, preserving every source setting', async () => {
  const { song, t } = fixture()
  const original = structuredClone(song)
  const c = slicePhrase(song, t, 4)
  assert.deepEqual(song, original)
  assert.equal(c.duration, 3)
  assert.deepEqual(
    c.notes.map((n) => [n.pitch, n.start, n.duration]),
    [
      [51, 0, 0.5],
      [52, 0.5, 1],
      [53, 1.5, 0.5],
      [54, 2, 1],
    ],
  )
  t.clips.push(c)
  validateProject(song)
  const again = readProject(await writeProject(song).text())
  assert.deepEqual(again.tracks[0], t)
  assert.throws(() => slicePhrase(song, t, 1.5), /empty part/)
  assert.throws(() => slicePhrase(song, t, 6), /empty part/)
  assert.equal(slicePhrase(song, t, 7).start, 7)
  assert.equal(slicePhrase(song, t, 1).start, 1)
  assert.deepEqual(t.clips, [c])
})
test('Slice starts respect detuning, irregular cuts, reversed source and a changing tempo', () => {
  const { song, t } = fixture()
  t.detune = -28
  t.mapping!.reverse = true
  t.mapping!.cuts = [0.375, 0.5, 0.75]
  song.tempos = [
    { id: 'r', beat: 2, bpm: 73, ramp: true },
    { id: 'r2', beat: 4, bpm: 190 },
  ]
  const map = timing(song)
  const c = slicePhrase(song, t, 1.25)
  const offsets = [0, 0.5, 0.75, 1.25, 1.5]
  for (const [i, pos] of [...c.notes.map((n) => n.start), c.duration].entries()) {
    assert.ok(Math.abs(map.span(c.start, c.start + pos) - offsets[i] / 2 ** (-28 / 1200)) < 1e-8)
  }
})
test('Slice placement refuses a held, interpolated or interior bend, but not a centered or later bend', () => {
  const { song, t } = fixture()
  for (const bend of [
    [{ beat: 0, value: 0 }],
    [
      { beat: 0, value: 0.5 },
      { beat: 10, value: 1 },
    ],
    [
      { beat: 0, value: 0.5 },
      { beat: 5, value: 0 },
      { beat: 7, value: 0.5 },
    ],
  ]) {
    t.curves = { bend }
    const before = structuredClone(song)
    assert.throws(() => slicePhrase(song, t, 4), /pitch bend/)
    assert.deepEqual(song, before)
  }
  t.curves = {
    bend: [
      { beat: 0, value: 0 },
      { beat: 4, value: 0.5 },
      { beat: 7, value: 0.5 },
      { beat: 8, value: 1 },
    ],
  }
  assert.equal(slicePhrase(song, t, 4).duration, 3)
})

test('Reject unmapped keys, coincident markers and a phrase crossing the project boundary', () => {
  const { song, t } = fixture()
  assert.throws(() => slicePhrase(song, t, 32767), /earlier/)
  assert.equal(slicePhrase(song, t, 32765).duration, 3)
  t.mapping!.cuts = [0.25, 0.25]
  assert.throws(() => slicePhrase(song, t, 0), /overlapping/)
  t.mapping!.cuts = equalCuts(64, 0.125, 0.875)
  t.mapping!.root = 65
  assert.throws(() => slicePhrase(song, t, 0), /root/)
  t.mapping!.root = 64
  const full = slicePhrase(song, t, 0)
  assert.equal(full.notes.length, 64)
  assert.equal(full.notes.at(-1)?.pitch, 127)
})
