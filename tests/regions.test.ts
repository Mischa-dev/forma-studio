import assert from 'node:assert/strict'
import { test } from 'node:test'
import { blank, makeTrack, demo } from '../src/music'
import { type Clip, type Project, type Track } from '../src/model'
import { validateProject } from '../src/validate'
import { applyDelta, projectDelta } from '../src/delta'
import {
  regions,
  resolve,
  selectionOf,
  refOf,
  duplicateRegions,
  placeRegions,
  pasteRegions,
  smartPasteRegions,
  mergeMidi,
  quantize,
  transpose,
  cutAt,
  updateRegions,
} from '../src/regions'
import { editRange, loopProject } from '../src/range'
import { initial, lanes, toValue, scheduleCurve, valueAt, shapeCurve } from '../src/automation'

const part = (id: string, start: number, duration = 2): Clip => ({
  id,
  name: id,
  start,
  duration,
  notes: [{ id: 'n', start: 0.125, duration: 0.5, pitch: 60, velocity: 0.9 }],
})
function song() {
  const p = blank(),
    piano = makeTrack('piano'),
    pad = makeTrack('pad', 1),
    audio = makeTrack('audio', 2)
  piano.clips = [part('a', 0), part('b', 4), part('c', 6)]
  pad.clips = [part('a', 1, 4)]
  audio.clips = [
    {
      ...part('sample', 1, 8),
      notes: [],
      audio: '/loops/drums.wav',
      reverse: true,
      sourceBpm: 60,
      fadeIn: 1,
      fadeOut: 0.2,
    },
  ]
  p.tracks = [piano, pad, audio]
  p.loopStart = 2
  p.loopEnd = 6
  p.markers = [
    { id: 'm', name: 'Verse', beat: 0, color: '#ffffff' },
    { id: 'm2', name: 'Break', beat: 3, color: '#ffffff' },
    { id: 'm3', name: 'Outro', beat: 6, color: '#ffffff' },
  ]
  p.tracks[0].curves = {
    cutoff: [
      { beat: 0, value: 0.12 },
      { beat: 8, value: 0.92 },
    ],
  }
  p.tracks[0].automation = [
    { beat: 0, value: 0 },
    { beat: 16, value: 2 },
  ]
  return validateProject(p)
}
test('A multi-region selection keeps track-local IDs, one offset, compatible lanes and unchanged rows', () => {
  const p = song(),
    all = regions(p),
    block = [all[0], all[3]]
  assert.deepEqual(resolve(p, selectionOf(block.map(refOf), '')), block)
  const r = placeRegions(p, block, 3, 1)
  assert.deepEqual(r.selection, block.map(refOf))
  assert.equal(r.project.tracks[2], p.tracks[2])
  assert.equal(r.project.tracks[1].clips[0].start, 4)
  assert.equal(r.project.tracks[0].clips.find((c) => c.id === 'a')!.start, 3)
  const newLane = placeRegions(p, [all[0]], 8, 1)
  assert.equal(newLane.project.tracks[1].clips.length, 2)
  assert.notEqual(newLane.selection[0].clipId, 'a')
  validateProject(newLane.project)
  assert.deepEqual(applyDelta(p, projectDelta(p, r.project)!), JSON.parse(JSON.stringify(r.project)))
  const left = placeRegions(p, [all[2], all[3]], -99)
  assert.equal(left.project.tracks[1].clips[0].start, 0)
  assert.equal(left.project.tracks[0].clips.at(-1)!.start, 5)
})
test('Duplicate clears occupied material and paste preserves relative distances', () => {
  const p = song(),
    all = regions(p)
  const copy = duplicateRegions(p, [all[0], all[3]])
  assert.deepEqual(
    copy.project.tracks.slice(0, 2).map((t) => t.clips.at(-1)!.start),
    [8, 9],
  )
  const inserted = pasteRegions(p, [all[0], all[1]], p.tracks[1], 6)
  assert.deepEqual(
    inserted.project.tracks[1].clips.map((c) => c.start),
    [1, 6, 10],
  )
  assert.throws(() => pasteRegions(p, [all[0]], p.tracks[2], 8), /instrument/)
  assert.throws(() => pasteRegions(p, [all[0]], p.tracks[0], 0), /empty/)
  assert.equal(updateRegions(p, [all[1], all[3]], () => null).tracks[1].clips.length, 0)
})
test('Smart paste follows the grid to the next common window without reordering a copied block', () => {
  const p = song()
  const a = p.tracks[0],
    b = p.tracks[1]
  const [first, second] = regions(p)
  const pasted = smartPasteRegions(p, [first, second], b, 1.13, 0.25)
  assert.equal(pasted.moved, true)
  assert.equal(pasted.trimmed, 0)
  assert.deepEqual(
    pasted.project.tracks[1].clips.map((c) => c.start),
    [1, 5, 9],
  )
  assert.equal(pasted.project.tracks[0], a)
  assert.throws(() => smartPasteRegions(p, [first, second], b, 32764, 0.25), /No space/)
  assert.deepEqual(
    p.tracks[1].clips.map((c) => c.start),
    [1],
  )
  // Different source lanes stay different. Find one opening even if only
  // the second lane collides with its original material.
  const pastedTogether = smartPasteRegions(p, [first, { track: b, clip: b.clips[0] }], a, 0.74, 0.25)
  assert.deepEqual(
    pastedTogether.project.tracks.slice(0, 2).map((t) => t.clips.at(-1)!.start),
    [8, 9],
  )
})
test('Audio paste trims only a playing tail, preserves source and future clips, or mixes deliberately', () => {
  const p = song()
  const target = p.tracks[2]
  const source = makeTrack('audio')
  source.clips = [{ ...part('new-hit', 0, 2), audio: '/loops/kick.wav', notes: [] }]
  p.tracks.push(source)
  const original = target.clips[0]
  const future = { ...original, id: 'future', start: 12 }
  target.clips.push(future)
  const rows = [{ track: source, clip: source.clips[0] }]
  const r = smartPasteRegions(p, rows, target, 4.02, 0.25)
  const [tail, sameFuture, inserted] = r.project.tracks[2].clips
  assert.equal(r.trimmed, 1)
  assert.equal(r.moved, false)
  assert.equal(tail.audio, original.audio)
  assert.equal(tail.duration, 3)
  assert.equal(tail.offset, 5) // the reverse source window, not new media
  assert.equal(tail.reverse, true)
  assert.equal(sameFuture, future)
  assert.equal(inserted.start, 4)
  assert.equal(inserted.audio, source.clips[0].audio)
  assert.equal(original.duration, 8)
  assert.equal(r.project.tracks[3], source)
  assert.deepEqual(applyDelta(p, projectDelta(p, r.project)!), JSON.parse(JSON.stringify(r.project)))

  const mixed = smartPasteRegions(p, rows, target, 4.02, 0.25, 'overlap')
  assert.equal(mixed.trimmed, 0)
  assert.deepEqual(
    mixed.project.tracks[2].clips.map((c) => c.start),
    [1, 12, 4],
  )
  assert.equal(mixed.project.tracks[2].clips[0], original)

  const parked = { ...original, muted: true }
  target.clips[0] = parked
  const afterParked = smartPasteRegions(p, rows, target, 4.02, 0.25)
  assert.equal(afterParked.trimmed, 0)
  assert.equal(afterParked.project.tracks[2].clips[0], parked)
  assert.equal(afterParked.project.tracks[2].clips.at(-1)!.start, 9)
  target.clips[0] = original

  const silent = [{ track: source, clip: { ...source.clips[0], muted: true } }]
  const afterSilent = smartPasteRegions(p, silent, target, 4.02, 0.25)
  assert.equal(afterSilent.trimmed, 0)
  assert.equal(afterSilent.project.tracks[2].clips[0], original)
  assert.equal(afterSilent.project.tracks[2].clips.at(-1)!.start, 9)
  assert.equal(afterSilent.project.tracks[2].clips.at(-1)!.muted, true)

  // Starting directly on an old clip, or running into one that starts
  // later, is not a trim request. Both previous audio regions survive.
  for (const [start, next] of [
    [1, 9],
    [11, 20],
  ]) {
    const held = smartPasteRegions(p, rows, target, start, 0.25)
    assert.equal(held.trimmed, 0)
    assert.equal(held.project.tracks[2].clips.at(-1)!.start, next)
    assert.equal(held.project.tracks[2].clips[1], future)
  }
})
test('Regular paste protects quiet clips, authored audio fades and mapped timing', () => {
  const p = song()
  const target = p.tracks[2]
  const original = target.clips[0]
  const source = makeTrack('audio')
  const hit = { ...part('other-hit', 0, 2), audio: '/loops/kick.wav', notes: [] }
  source.clips = [hit]
  p.tracks.push(source)
  const row = { track: source, clip: hit }
  const pastProtected = (clip: Clip, playbackStart: number, incoming = row) => {
    target.clips = [clip]
    const result = smartPasteRegions(p, [incoming], target, playbackStart, 0.25)
    assert.equal(result.trimmed, 0)
    assert.equal(result.project.tracks[2].clips[0], clip)
    assert.equal(result.project.tracks[2].clips.at(-1)!.start, 9)
    const mixed = smartPasteRegions(p, [incoming], target, playbackStart, 0.25, 'overlap')
    assert.equal(mixed.trimmed, 0)
    assert.equal(mixed.project.tracks[2].clips[0], clip)
    assert.equal(mixed.project.tracks[2].clips.at(-1)!.start, playbackStart)
  }

  pastProtected(original, 4, { ...row, clip: { ...hit, gain: 0 } })
  pastProtected({ ...original, gain: 0 }, 4)
  pastProtected({ ...original, fadeIn: 4 }, 4)
  pastProtected({ ...original, fadeOut: 4 }, 6)
  pastProtected({ ...original, sourceTempos: [{ id: 'slow-source', beat: 2, bpm: 90 }] }, 4)
  p.tempos = [{ id: 'slow-song', beat: 5, bpm: 90 }]
  pastProtected(original, 4)
  // On a steady tempo segment an untagged reversed audio source plays at
  // native speed, not at a rate inferred from the song's original BPM.
  p.tempos = [{ id: 'slow-song', beat: 0.5, bpm: 90 }]
  target.clips = [{ ...original, sourceBpm: undefined }]
  const nativeReverse = smartPasteRegions(p, [row], target, 4, 0.25)
  assert.equal(nativeReverse.trimmed, 1)
  assert.ok(Math.abs(nativeReverse.project.tracks[2].clips[0].offset! - 10 / 3) < 1e-7)
  delete p.tempos

  const beforeFade = { ...original, fadeIn: 1, fadeOut: 3 }
  target.clips = [beforeFade]
  const ordinary = smartPasteRegions(p, [row], target, 4, 0.25)
  assert.equal(ordinary.trimmed, 1)
  assert.equal(ordinary.project.tracks[2].clips[0].fadeIn, 1)

  // Another hit blocks the requested start. The alternative that opens
  // during the original fade-out is also protected.
  const neighbor = { ...hit, id: 'neighbor', start: 4.5 }
  target.clips = [beforeFade, neighbor]
  const moved = smartPasteRegions(p, [row], target, 4, 0.25)
  assert.equal(moved.trimmed, 0)
  assert.deepEqual(moved.project.tracks[2].clips.slice(0, 2), [beforeFade, neighbor])
  assert.equal(moved.project.tracks[2].clips.at(-1)!.start, 9)
})
test('An earlier legal audio cut lets the whole same-lane paste stay at the playhead', () => {
  const p = song()
  const target = p.tracks[2]
  const original = { ...target.clips[0], fadeOut: 3 }
  target.clips = [original]
  const source = makeTrack('audio')
  source.clips = [part('first', 0, 0.5), part('second', 2.5, 0.5)].map((c) => ({
    ...c,
    audio: '/loops/kick.wav',
    notes: [],
  }))
  p.tracks.push(source)
  const block = source.clips.map((clip) => ({ track: source, clip }))
  const landed = smartPasteRegions(p, block, target, 4, 0.25)
  assert.equal(landed.moved, false)
  assert.equal(landed.trimmed, 1)
  const [retained, first, second] = landed.project.tracks[2].clips
  assert.deepEqual([retained.start, retained.duration, retained.audio], [1, 3, original.audio])
  assert.deepEqual([first.start, second.start], [4, 6.5])
  assert.equal(target.clips[0], original)
  assert.equal(original.fadeOut, 3)

  const overlap = smartPasteRegions(p, block, target, 4, 0.25, 'overlap')
  assert.deepEqual(
    overlap.project.tracks[2].clips.map((c) => c.start),
    [1, 4, 6.5],
  )
  assert.equal(overlap.project.tracks[2].clips[0], original)

  // If an earlier incoming clip overlaps material before the proposed
  // cut, the later eligible hit cannot make that earlier overlap safe.
  const authoredIn = { ...original, fadeIn: 3 }
  target.clips = [authoredIn]
  const protectedPrefix = smartPasteRegions(p, block, target, 2, 0.25)
  assert.equal(protectedPrefix.moved, true)
  assert.equal(protectedPrefix.trimmed, 0)
  assert.equal(protectedPrefix.project.tracks[2].clips[0], authoredIn)
  assert.deepEqual(
    protectedPrefix.project.tracks[2].clips.slice(1).map((c) => c.start),
    [9, 11.5],
  )
})
test('Grouped MIDI edits respect kit mappings, clip boundaries and local note ids', () => {
  const p = song(),
    all = regions(p)
  p.tracks[1].instrument = 'drums'
  const up = transpose(p, all, 3)
  assert.equal(up.tracks[1], p.tracks[1])
  assert.equal(up.tracks[0].clips[0].notes[0].pitch, 63)
  assert.equal(up.tracks[2].clips[0].pitch, 3)
  const flat = quantize(p, all, 0.5)
  assert.equal(flat.tracks[0].clips[0].notes[0].start, 0)
  const r = validateProject(mergeMidi(p, all.slice(0, 3)).project)
  assert.equal(r.tracks[0].clips.length, 1)
  assert.equal(r.tracks[0].clips[0].duration, 8)
  assert.deepEqual(
    r.tracks[0].clips[0].notes.map((n) => n.start),
    [0.125, 4.125, 6.125],
  )
  assert.throws(() => mergeMidi(p, [all[0], all[3]]), /one track/)
  const cut = cutAt(p, all, 4)
  assert.deepEqual(
    cut.tracks[2].clips.map((c) => c.offset),
    [5, 0],
  )
  assert.equal(cut.tracks[2].clips[1].fadeIn, 0)
  assert.equal(cut.tracks[2].clips[0].fadeOut, 0)
})
test('Quantize leaves trimmed notes and tails intact and skips redundant edits', () => {
  const p = song()
  const clip = p.tracks[0].clips[0]
  clip.notes = [
    { ...clip.notes[0], id: 'tail', start: 1.94, duration: 1 },
    { ...clip.notes[0], id: 'hidden', start: 2.15 },
  ]
  const target = [regions(p)[0]]
  const next = quantize(p, target, 0.25)
  assert.deepEqual(next.tracks[0].clips[0].notes, [{ ...clip.notes[0], start: 1.75 }, clip.notes[1]])
  assert.equal(quantize(next, target, 0.25), next)
  assert.equal(quantize(p, target, 0.25, 0.5).tracks[0].clips[0].notes[0].start, 1.845)
  assert.equal(quantize(p, target, 1 / 3).tracks[0].clips[0].notes[0].start, 5 * (1 / 3))
  clip.duration = 0.12
  clip.notes[0].start = 0.1
  assert.equal(quantize(p, target, 0.25).tracks[0].clips[0].notes[0].start, 0)
})
test('Range edits split reversed audio, carry markers and interpolate every automation lane', () => {
  const p = song()
  const r = validateProject(editRange(p, 'duplicate'))
  assert.deepEqual(
    r.markers?.map((m) => m.beat),
    [0, 3, 7, 10],
  )
  assert.deepEqual([r.loopStart, r.loopEnd], [6, 10])
  assert.deepEqual(
    r.tracks[2].clips.map((c) => [c.start, c.duration, c.offset]),
    [
      [1, 5, 3],
      [6, 4, 3],
      [10, 3, 0],
    ],
  )
  assert.ok(Math.abs(valueAt(r.tracks[0].curves!.cutoff!, 7) - 0.42) < 1e-7)
  const section = validateProject(loopProject(p))
  assert.ok(Math.abs(section.tracks[0].curves!.cutoff![0].value - 0.32) < 1e-7)
  assert.deepEqual(
    section.tracks[2].clips.map((c) => [c.start, c.duration, c.offset]),
    [[0, 4, 3]],
  )
  const insert = validateProject(editRange(p, 'insert'))
  assert.deepEqual(
    insert.markers?.map((m) => m.beat),
    [0, 7, 10],
  )
  assert.deepEqual(
    insert.tracks[2].clips.map((c) => [c.start, c.duration, c.offset]),
    [
      [1, 1, 7],
      [6, 7, 0],
    ],
  )
  const remove = validateProject(editRange(p, 'remove'))
  assert.deepEqual(
    remove.markers?.map((m) => m.beat),
    [0, 2],
  )
  assert.deepEqual(
    remove.tracks[0].clips.map((c) => c.start),
    [0, 2],
  )
  assert.equal(valueAt(remove.tracks[0].automation!, 2), 0.75)
  const split = validateProject(editRange(p, 'split'))
  assert.deepEqual(
    split.tracks[2].clips.map((c) => c.offset),
    [7, 3, 0],
  )
  const lift = validateProject(editRange(p, 'lift'))
  assert.deepEqual(
    lift.tracks[2].clips.map((c) => c.start),
    [1, 6],
  )
  assert.equal(p.tracks[2].clips.length, 1)
  assert.deepEqual(
    p.markers?.map((m) => m.beat),
    [0, 3, 6],
  )
})
test('Automation schedules an interpolated chase and ends a ramp one sample before loop reset', () => {
  const t = song().tracks[0]
  for (const k of lanes)
    if (k !== 'volume' && t[k] !== undefined) assert.ok(Math.abs(toValue(k, initial(t, k)) - t[k]!) < 0.00001)
  const calls: number[][] = []
  const param = {
    cancelScheduledValues() {},
    setValueAtTime: (...args: number[]) => calls.push(args),
    exponentialRampToValueAtTime: (...args: number[]) => calls.push(args),
  }
  scheduleCurve(
    param as unknown as AudioParam,
    [
      { beat: 0, value: 0 },
      { beat: 4, value: 1 },
    ],
    1,
    3,
    0.5,
    2,
    48000,
    (v) => 100 * 4 ** v,
    true,
  )
  assert.ok(Math.abs(calls[0][0] - Math.sqrt(20000)) < 1e-6)
  assert.equal(calls[1][0], 200)
  assert.equal(calls[1][1], 3.5 - 1 / 48000)
  const p = song()
  Object.assign(p.tracks[0], shapeCurve(t, 'pan', 1, 8, 'swell', 4))
  assert.equal(valueAt(validateProject(p).tracks[0].curves!.pan!, 4.5), 1)
  p.tracks[0].curves!.pan![0].value = -1
  assert.throws(() => validateProject(p), /pan/)
})
