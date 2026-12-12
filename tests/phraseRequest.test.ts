import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ask, localCommand } from '../src/assistant'
import { octaveRequest, layerOptions } from '../src/phraseRequest'
import { blank, makeTrack } from '../src/music'

const project = blank(),
  track = makeTrack('piano')
const clip = {
  id: 'lead',
  name: 'Idea',
  duration: 4,
  start: 0,
  notes: [0.33, 1.72, 2.8].map((start, i) => ({
    id: 'n' + i,
    pitch: 60 + i,
    start,
    duration: 0.2,
    velocity: 0.8,
  })),
}
track.clips = [clip]
project.tracks = [track]
const selection = { trackId: track.id, clipId: clip.id }

test('A layer request never becomes a transpose or a partial edit outside the piano roll', async () => {
  for (const [prompt, timing, interval] of [
    ['Move these notes onto the beat and layer a copy one octave lower', 'beat', -12],
    ['Could you double my selection one octave above?', 'played', 12],
    ['Snap to the nearest beat and add a lower octave', 'beat', -12],
    ['Layer an octave below', 'played', -12],
    ['Double the selected notes an octave down', 'played', -12],
    ['Quantize these notes and add a copy an octave below', 'grid', -12],
    ['Quantize to 1/16, then double this an octave higher', 0.25, 12],
  ] as const) {
    assert.deepEqual(octaveRequest(prompt), { timing, interval })
    const a = await ask(prompt, project, selection, 0)
    assert.match(a.message, /select notes/i)
    assert.equal(a.project, undefined)
    assert.equal(a.source, 'Local')
  }
  for (const prompt of [
    'Double the notes two octaves down',
    'Add an octave',
    'Please do not layer an octave down',
    'Layer the selected notes an octave above on track 3',
    'Quantize to 1/7 and layer an octave below',
    'Mute drums then double these an octave below',
    'Double an octave up and down',
  ]) {
    assert.equal(typeof octaveRequest(prompt), 'string', prompt)
    assert.equal(localCommand(prompt, project, selection, 0)?.project, undefined)
  }
  const t = localCommand('Transpose down one octave', project, selection, 0)
  assert.deepEqual(
    t?.project?.tracks[0].clips[0].notes.map((n) => n.pitch),
    [48, 49, 50],
  )
  assert.deepEqual(
    clip.notes.map((n) => n.pitch),
    [60, 61, 62],
  )
})

test('A timing offset is not a request to snap, and clip transfers and marker names still work', () => {
  for (const prompt of [
    'Move these notes by one beat and double them an octave down',
    'Shift by 1/8 then layer an octave above',
    'Move one beat and add an octave below',
    'Move these notes a beat and layer a copy an octave lower',
  ]) {
    assert.equal(typeof octaveRequest(prompt), 'string', prompt)
    assert.equal(localCommand(prompt, project, selection, 0)?.project, undefined)
  }
  const copy = 'Copy this down an octave onto a new track'
  assert.equal(octaveRequest(copy), undefined)
  const copied = localCommand(copy, project, selection, 0)?.project
  assert.equal(copied?.tracks.length, 2)
  assert.deepEqual(copied?.tracks[0], track)
  assert.deepEqual(
    copied?.tracks[1].clips[0].notes.map((n) => n.pitch),
    [48, 49, 50],
  )
  const marker = 'Add a marker called Octave Layer'
  assert.equal(octaveRequest(marker), undefined)
  const marked = localCommand(marker, project, selection, 0)?.project
  assert.equal(marked?.markers?.[0].name, 'Octave layer')
  assert.deepEqual(marked?.tracks, [track])
  for (const cmd of [marker, copy]) {
    assert.equal(
      localCommand(cmd + ' then double this an octave down', project, selection, 0)?.project,
      undefined,
    )
  }
})

test('A marker or track copy cannot swallow part of a selected-note request', () => {
  const prefix = ['Add a marker called Chorus', 'Copy this onto a new track']
  const layers = [
    'double these notes an octave down',
    'double it an octave down',
    'add one octave below',
    'add 1 octave below',
    'add a higher octave',
    'layer a copy one octave lower',
    'copy the selection one octave up',
  ]
  const partial: string[] = []
  for (const start of prefix)
    for (const join of [' and ', ' then ', '; ', ', ', '\n'])
      for (const layer of layers) {
        const prompt = start + join + layer
        assert.equal(typeof octaveRequest(prompt), 'string', prompt)
        if (localCommand(prompt, project, selection, 0)?.project) partial.push(prompt)
      }
  assert.deepEqual(partial, [])
  // These are independent commands. Neither asks for an octave layer.
  const separate = 'Copy this onto a new track then transpose down one octave'
  assert.equal(octaveRequest(separate), undefined)
  const duplicate = localCommand(separate, project, selection, 0)?.project
  assert.deepEqual(duplicate?.tracks[0], track)
  assert.deepEqual(
    duplicate?.tracks[1].clips[0].notes.map((n) => n.pitch),
    [48, 49, 50],
  )
  assert.equal(octaveRequest('Copy this an octave down onto track two'), undefined)
  assert.equal(octaveRequest('Add a marker called Octave Layer and Bass'), undefined)
  assert.equal(octaveRequest('Add a delay then transpose up one octave'), undefined)
  assert.deepEqual(octaveRequest('Copy this to another lower octave'), { timing: 'played', interval: -12 })
  const request = 'Copy this to another octave below'
  assert.deepEqual(octaveRequest(request), { timing: 'played', interval: -12 })
  assert.equal(localCommand(request, project, selection, 0)?.project, undefined)
  assert.equal(localCommand('Copy this to another track', project, selection, 0)?.project?.tracks.length, 2)
})

test('Octave copy intent spans clauses, but marker titles, effect names and track destinations are literal', () => {
  const prompt = 'Double the selected notes, then move them down an octave'
  assert.equal(localCommand(prompt, project, selection, 0)?.project, undefined)
  assert.deepEqual(octaveRequest(prompt), { timing: 'played', interval: -12 })
  const shifted = localCommand('Transpose this onto another, one octave down', project, selection, 0)?.project
  assert.deepEqual(shifted?.tracks[0], track)
  assert.deepEqual(
    shifted?.tracks[1].clips[0].notes.map((n) => n.pitch),
    [48, 49, 50],
  )
  for (const marker of ['"Octave: Double Time"', '“Octave: Double Time”', '"Octave Layer and Friends"']) {
    const marked = localCommand('Add a marker called ' + marker, project, selection, 0)?.project
    assert.equal(marked?.markers?.[0].name, marker.slice(1, -1).toLowerCase().replace(/^o/, 'O'))
    assert.deepEqual(marked?.tracks, [track])
    assert.equal(
      localCommand(
        'Add a marker called ' + marker + ' and double the selected notes an octave down',
        project,
        selection,
        0,
      )?.project,
      undefined,
    )
  }
  const fx = localCommand('Add the Octave Fuzz effect', project, selection, 0)?.project
  assert.equal(fx?.tracks[0].fx?.[0]?.type, 'fuzz')
  assert.deepEqual(fx?.tracks[0].clips, track.clips)
})

test('Only explicit track destinations transfer a clip. Explicit clip commands still chain in order.', () => {
  for (const prompt of [
    'Copy this down an octave on another beat',
    'Copy this up an octave to another bar',
    'Move them down an octave, then double them',
    'Shift it up an octave then double it on the beat',
  ]) {
    assert.equal(typeof octaveRequest(prompt), 'string', prompt)
    assert.equal(localCommand(prompt, project, selection, 0)?.project, undefined)
  }
  for (const prompt of [
    'Copy this to bar 5 then transpose down one octave',
    'Duplicate this clip to bar five and transpose down an octave',
  ]) {
    assert.equal(octaveRequest(prompt), undefined, prompt)
    const clips = localCommand(prompt, project, selection, 0)?.project?.tracks[0].clips
    assert.deepEqual(clips?.[0], clip)
    assert.equal(clips?.[1].start, 16)
    assert.deepEqual(
      clips?.[1].notes.map((n) => n.pitch),
      [48, 49, 50],
    )
  }
})

test('Clip destinations preserve the source; plural note requests never execute against a whole clip', () => {
  for (const target of [
    'another, one octave down',
    'another one octave down',
    'another down an octave',
    'another track one octave down',
  ]) {
    for (const verb of ['Transpose', 'Copy']) {
      const prompt = verb + ' this onto ' + target
      const copy = localCommand(prompt, project, selection, 0)?.project
      assert.deepEqual(copy?.tracks[0], track, prompt)
      assert.deepEqual(
        copy?.tracks[1]?.clips[0].notes.map((n) => n.pitch),
        [48, 49, 50],
        prompt,
      )
    }
  }
  for (const source of ['this', 'this clip', 'this phrase', 'the selected clip']) {
    const copy = localCommand(
      'Copy ' + source + ' down an octave onto a new track',
      project,
      selection,
      0,
    )?.project
    assert.deepEqual(copy?.tracks[0], track, source)
    assert.deepEqual(
      copy?.tracks[1]?.clips[0].notes.map((n) => n.pitch),
      [48, 49, 50],
      source,
    )
  }
  for (const source of [
    'these',
    'them',
    'those',
    'the selected notes',
    'my selection',
    'the selected phrase',
  ]) {
    for (const prompt of [
      'Double ' + source + ', then transpose down an octave',
      'Copy ' + source + ' down an octave onto a new track',
      'Transpose ' + source + ' down an octave onto a new track',
    ]) {
      assert.equal(typeof octaveRequest(prompt), 'string', prompt)
      assert.equal(localCommand(prompt, project, selection, 0)?.project, undefined, prompt)
    }
  }
  for (const prompt of [
    'Copy this down an octave onto another part',
    'Transpose this on another beat down an octave',
    'Copy this onto a new track then transpose these notes down an octave',
  ])
    assert.equal(localCommand(prompt, project, selection, 0)?.project, undefined, prompt)
})

test('A beat request follows the meter, not the visible roll setting', () => {
  const beat = { timing: 'beat', interval: -12 } as const
  for (const unit of [2, 4, 8, 16] as const) {
    assert.deepEqual(layerOptions(beat, { ...project, beatUnit: unit }, clip, 0.25), {
      interval: -12,
      step: 4 / unit,
      velocity: 70,
      strength: 1,
    })
  }
  assert.equal(typeof layerOptions({ ...beat, timing: 'grid' }, project, clip, 0.01), 'string')
  assert.equal(typeof layerOptions(beat, project, { ...clip, start: 0.2 }, 0.25), 'string')
  assert.equal(
    typeof layerOptions(beat, { ...project, meters: [{ id: 'm', beat: 2, beats: 3, unit: 8 }] }, clip, 0.25),
    'string',
  )
})
