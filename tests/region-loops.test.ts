import assert from 'node:assert/strict'
import { test } from 'node:test'
import { blank, makeTrack } from '../src/music'
import { localCommand } from '../src/assistant'
import type { Clip } from '../src/model'
import {
  freshNotes,
  loopCore,
  loopTo,
  maxPasses,
  resizePass,
  separateLoops,
  slices,
  moveStart,
  unroll,
  unrolled,
} from '../src/regionLoops'
import { cutAt, mergeMidi, quantize, regions, transpose } from '../src/regions'
import { editRange, loopProject } from '../src/range'
import { editSizeError } from '../src/songLimits'
import { validateProject } from '../src/validate'
import { trackNotes, beat } from '../src/notation/events'
import { extentOf } from '../src/sourceExtent'

const riff = (extra: Partial<Clip> = {}): Clip => ({
  id: 'riff',
  name: 'Riff',
  start: 2,
  duration: 4,
  notes: [
    { id: 'a', start: 0, duration: 1, pitch: 60, velocity: 0.9 },
    { id: 'b', start: 3, duration: 2, pitch: 64, velocity: 0.9 },
  ],
  ...extra,
})
const sample = (extra: Partial<Clip> = {}): Clip => ({
  id: 'audio',
  name: 'Sample',
  start: 0,
  duration: 4,
  notes: [],
  audio: '/loops/drums.wav',
  sourceBpm: 60,
  offset: 1,
  peaks: Array.from({ length: 400 }, (_, i) => i / 400),
  ...extra,
})
function song(...clips: Clip[]) {
  const p = blank(),
    t = makeTrack(clips[0].audio ? 'audio' : 'piano')
  t.clips = clips
  return { ...p, bpm: 60, tracks: [t] }
}
const shape = (clips: Clip[]) => clips.map((c) => [c.start, c.duration, c.loop])

test('Dragging the top corner loops a region and pulling back stops it', () => {
  const c = loopTo(riff(), 10)
  assert.deepEqual([c.duration, c.loop], [10, 4])
  assert.deepEqual(shape(unroll(c, 60)), [
    [2, 4, undefined],
    [6, 4, undefined],
    [10, 2, undefined],
  ])
  // The last pass is cut short, so its second note is gone.
  assert.deepEqual(
    unroll(c, 60).map((x) => x.notes.length),
    [2, 2, 1],
  )
  assert.deepEqual([loopTo(c, 4).duration, loopTo(c, 1).loop], [4, undefined])
  assert.equal(loopTo(riff({ duration: 0.01 }), 32768).duration, 0.01 * maxPasses)
  assert.equal(loopCore(c), loopCore(c))
  assert.equal(loopCore(c).duration, 4)
})

test('Fades cover the looped region once', () => {
  const rows = unroll(loopTo(sample({ fadeIn: 1, fadeOut: 0.5 }), 12), 60)
  assert.deepEqual(
    rows.map((c) => [c.fadeIn, c.fadeOut]),
    [
      [1, undefined],
      [undefined, undefined],
      [undefined, 0.5],
    ],
  )
})

test('Length and start edits change every pass and keep the end', () => {
  const c = loopTo(riff(), 12)
  const longer = resizePass(c, 6, 60)
  assert.deepEqual([longer.loop, longer.duration], [6, 12])
  const past = resizePass(c, 13, 60)
  assert.deepEqual([past.loop, past.duration], [undefined, 13])
  // A shorter MIDI pass hides notes and a longer one brings them back.
  assert.equal(resizePass(resizePass(riff(), 2, 60), 4, 60).notes.length, 2)
  const cut = moveStart(c, 1, 60)
  assert.deepEqual([cut.start, cut.loop, cut.duration], [3, 3, 11])
  assert.equal(cut.start + cut.duration, c.start + c.duration)
  const audio = resizePass(loopTo(sample(), 8), 2, 60)
  assert.deepEqual([audio.loop, audio.duration, audio.offset, audio.peaks!.length], [2, 8, 1, 200])
})

test('Splitting inside a pass keeps every sound in place', () => {
  const p = song(loopTo(riff(), 12))
  const heard = (x: typeof p) =>
    trackNotes(x.tracks[0]).map((n) => [beat(n.start), beat(n.end), n.note.pitch])
  const cut = cutAt(p, regions(p), 7)
  assert.deepEqual(shape(cut.tracks[0].clips), [
    [2, 5, 4],
    [7, 3, undefined],
    [10, 4, undefined],
  ])
  assert.deepEqual(heard(cut), heard(p))
  assert.equal(new Set(cut.tracks[0].clips.map((c) => c.id)).size, 3)
  const even = cutAt(p, regions(p), 6)
  assert.deepEqual(shape(even.tracks[0].clips), [
    [2, 4, undefined],
    [6, 8, 4],
  ])
  assert.deepEqual(heard(even), heard(p))
  assert.equal(slices(p.tracks[0].clips[0], 7, 1, 60)[0].notes[0].id, 'b')
})

test('Range edits and separated loops sound the same', () => {
  const p = { ...song(loopTo(riff(), 12)), loopStart: 3, loopEnd: 9 }
  const cropped = loopProject(p)
  assert.deepEqual(shape(cropped.tracks[0].clips), [
    [0, 3, undefined],
    [3, 3, undefined],
  ])
  const inserted = editRange(p, 'insert').tracks[0].clips
  assert.equal(Math.max(...inserted.map((c) => c.start + c.duration)), 20)
  const loose = separateLoops(p.tracks[0].clips[0], 60)
  assert.equal(new Set(loose.map((c) => c.id)).size, 3)
  assert.ok(loose.every((c) => !c.loop))
})

test('Quantize moves only onsets inside one pass', () => {
  const p = song(
    loopTo(riff({ notes: [{ id: 'x', start: 3.9, duration: 0.1, pitch: 60, velocity: 1 }] }), 12),
  )
  assert.equal(quantize(p, regions(p), 1).tracks[0].clips[0].notes[0].start, 3)
})

test('Playback sees stable plain regions and files keep the loop', () => {
  const p = song(loopTo(riff(), 12))
  assert.equal(unrolled(p), unrolled(p))
  assert.equal(unrolled({ ...p, name: 'Renamed' }).tracks[0].clips, unrolled(p).tracks[0].clips)
  const plain = song(riff())
  assert.equal(unrolled(plain), plain)
  const saved = validateProject(JSON.parse(JSON.stringify(p)))
  assert.equal(saved.tracks[0].clips[0].loop, 4)
  assert.throws(() => validateProject(song(riff({ loop: 0.001, duration: 4000 }))))
})

test('Hidden sound can be pulled back out of a trimmed recording', () => {
  const buffer = {
    duration: 8,
    length: 8000,
    numberOfChannels: 1,
    getChannelData: () => new Float32Array(8000).fill(0.5),
  } as unknown as AudioBuffer
  const p = song(sample())
  const forward = extentOf(p, sample(), buffer)
  assert.equal(forward.room, 3)
  assert.equal(forward.grow(6).offset, 1)
  const back = extentOf(p, sample({ reverse: true }), buffer)
  assert.equal(back.room, 1)
  assert.equal(back.grow(5).offset, 0)
  assert.equal(extentOf(p, sample({ offset: 4 }), buffer).room, 0)
  // The start goes the other way.
  assert.deepEqual([forward.lead, back.lead], [1, 3])
  const early = moveStart(sample({ start: 5 }), -1, 60, forward.growStart(1))
  assert.deepEqual([early.start, early.duration, early.offset], [4, 5, 0])
  const reversed = moveStart(sample({ start: 5, reverse: true }), -3, 60, back.growStart(3))
  assert.deepEqual([reversed.start, reversed.duration, reversed.offset], [2, 7, 1])
  // A trim followed by a drag back out lands on the same sound.
  const cut = moveStart(sample(), 2, 60)
  assert.equal(cut.offset, 3)
  assert.equal(moveStart(cut, -2, 60, extentOf(p, cut, buffer).growStart(2)).offset, 1)
})

test('The assistant reverses one pass of a looped riff', () => {
  const p = song(loopTo(riff({ notes: [riff().notes[0]] }), 12))
  const reply = localCommand('reverse this', p, { trackId: p.tracks[0].id, clipId: 'riff' }, 2)
  const c = reply!.project!.tracks[0].clips[0]
  assert.deepEqual([c.loop, c.duration, c.notes[0].start], [4, 12, 3])
})

const heard = (c: Clip) =>
  c.notes.map((n) => [c.start + n.start, n.duration, n.pitch]).sort((a, b) => a[0] - b[0])
test('Trimming the start of a MIDI region hides notes and dragging out restores them', () => {
  const c = riff({
    start: 8,
    duration: 8,
    notes: [
      { id: 'a', start: 0, duration: 0.5, pitch: 60, velocity: 0.9 },
      { id: 'b', start: 1, duration: 4, pitch: 64, velocity: 0.8 },
      { id: 'c', start: 6, duration: 5, pitch: 67, velocity: 0.7 },
      { id: 'd', start: 9, duration: 1, pitch: 69, velocity: 0.7 },
    ],
  })
  // One long drag, two short ones, and a partial return all agree.
  const once = moveStart(c, 3, 60)
  assert.deepEqual(heard(once), [
    [11, 2, 64],
    [14, 5, 67],
    [17, 1, 69],
  ])
  assert.deepEqual([once.start, once.duration, once.head!.length], [11, 5, 2])
  assert.deepEqual(heard(moveStart(once, -3, 60)), heard(c))
  assert.equal(moveStart(once, -3, 60).head, undefined)
  const twice = moveStart(moveStart(c, 2, 60), 1, 60)
  assert.deepEqual(heard(moveStart(twice, -3, 60)), heard(c))
  const partly = moveStart(once, -1, 60)
  assert.deepEqual(heard(partly)[0], [10, 3, 64])
  assert.deepEqual(heard(moveStart(partly, -2, 60)), heard(c))
  // Past the original start there is just empty space.
  assert.deepEqual([moveStart(c, -20, 60).start, moveStart(c, -20, 60).duration], [0, 16])
  const copied = { ...once, ...freshNotes(once) }
  assert.deepEqual(heard(moveStart(copied, -3, 60)), heard(c))
  const up = song(once)
  const raised = transpose(up, regions(up), 12).tracks[0].clips[0]
  assert.deepEqual(
    heard(moveStart(raised, -3, 60)).map((n) => n[2]),
    [72, 76, 79, 81],
  )
  assert.equal(validateProject(JSON.parse(JSON.stringify(up))).tracks[0].clips[0].head!.length, 2)
})

test('An edited or deleted note does not lose the part that was hidden', () => {
  const c = riff({ notes: [{ id: 'a', start: 0, duration: 3, pitch: 60, velocity: 1 }] })
  const cut = moveStart(c, 1, 60)
  const moved = { ...cut, notes: [{ ...cut.notes[0], start: 0.5 }] }
  const back = moveStart(moved, -1, 60)
  assert.deepEqual(heard(back), [
    [2, 1, 60],
    [3.5, 2, 60],
  ])
  assert.equal(new Set(back.notes.map((n) => n.id)).size, 2)
})

test('A cut note that was edited stays separate from its hidden part', () => {
  const c = riff({ notes: [{ id: 'a', start: 0, duration: 3, pitch: 60, velocity: 1 }] })
  const cut = moveStart(c, 1, 60)
  const edited = { ...cut, notes: [{ ...cut.notes[0], pitch: 64 }] }
  assert.deepEqual(heard(moveStart(edited, -1, 60)), [
    [2, 1, 60],
    [3, 2, 64],
  ])
  // Trimming through the edited or moved piece must not repeat an id.
  const moved = { ...cut, notes: [{ ...cut.notes[0], start: 0.5 }] }
  for (const piece of [edited, moved]) {
    const again = moveStart(piece, 1, 60)
    assert.equal(new Set(again.head!.map((n) => n.id)).size, 2)
    validateProject(JSON.parse(JSON.stringify(song(again))))
    assert.deepEqual(heard(moveStart(again, -2, 60)), heard(moveStart(piece, -1, 60)))
  }
})

test('A clip cannot hide more notes than a project file can hold', () => {
  const notes = Array.from({ length: 32768 }, (_, i) => ({
    id: 'n' + i,
    start: i / 32768,
    duration: 0.01,
    pitch: 60,
    velocity: 1,
  }))
  const full = moveStart(riff({ notes }), 1, 60)
  assert.equal(full.head!.length, 32768)
  const extra = { ...full, notes: [{ id: 'extra', start: 0, duration: 0.5, pitch: 62, velocity: 1 }] }
  const before = song(extra),
    after = song(moveStart(extra, 1, 60))
  assert.match(editSizeError(before.tracks, after.tracks)!, /32,768/)
  assert.equal(editSizeError(song(riff({ notes })).tracks, song(full).tracks), undefined)
})

test('Joining regions keeps a cut note linked to its hidden part', () => {
  const cut = moveStart(riff({ notes: [{ id: 'a', start: 0, duration: 3, pitch: 60, velocity: 1 }] }), 1, 60)
  const p = song(cut)
  p.tracks[0].clips.push(riff({ id: 'next', start: cut.start + cut.duration }))
  const joined = mergeMidi(p, regions(p)).project.tracks[0].clips[0]
  assert.deepEqual(heard(moveStart(joined, -1, 60))[0], [2, 3, 60])
})

test('A split keeps the hidden notes with the first half only', () => {
  const p = song(moveStart(riff(), 1, 60))
  const [left, right] = cutAt(p, regions(p), 4).tracks[0].clips
  assert.equal(left.head!.length, 1)
  assert.equal(right.head, undefined)
  const looped = loopTo(moveStart(riff(), 1, 60), 9)
  assert.deepEqual(
    unroll(looped, 60).map((c) => !!c.head),
    [true, false, false],
  )
  const wider = moveStart(looped, -1, 60)
  assert.deepEqual([wider.start, wider.loop, wider.duration, wider.notes.length], [2, 4, 10, 2])
})

test('Fades stay on an edge that moves away and back', () => {
  const c = sample({ fadeIn: 1, fadeOut: 0.5 })
  assert.equal(moveStart(c, 2, 60).fadeIn, 1)
  assert.equal(resizePass(c, 2, 60).fadeOut, 0.5)
})
