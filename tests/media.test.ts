import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import * as Tone from '@tonejs/midi'
import { parseMidi, writeMidi } from 'midi-file'
import { valueAt } from '../src/automation'
import { recorded, type Performance } from '../src/controller'
import { connectMidi, exportMidi, exportMidiTake, importMidi, readProject, writeProject } from '../src/media'
import { demo, makeTrack, blank } from '../src/music'
import { validateProject } from '../src/validate'
import type { Clip, Project } from '../src/model'

function projectWithNotes(): Project {
  const tracks = [makeTrack('piano'), makeTrack('drums'), makeTrack('bass')]
  tracks.forEach((t, i) => {
    t.name = 'Part ' + i
    t.pan = i - 1
    t.volume = 0.6
    t.automation = [
      { beat: 0, value: 1 },
      { beat: 8.5, value: 0.4 },
    ]
    const clip: Clip = {
      id: 'phrase',
      start: 6,
      duration: 3,
      name: t.name,
      notes: [
        { id: 'a', start: 0, pitch: 36 + i, duration: 0.5, velocity: 1 },
        { id: 'b', start: 2.25, pitch: 40 + i, duration: 1, velocity: 0.5 },
        { id: 'c', start: 4, pitch: 45 + i, duration: 0.5, velocity: 0.9 },
      ],
    }
    t.clips = [clip, { ...clip, id: 'silent', muted: true, start: 0 }]
  })
  return { ...blank(), tracks, bpm: 133, beats: 3 }
}

test('Recovering a take holds neutral pitch and expression until the performer moves them', async () => {
  const project = projectWithNotes()
  const t = project.tracks[0]
  const clip = t.clips[0]
  const moves: Performance = new Map([
    ['bend', [{ beat: 8, value: 0.875 }]],
    ['volume', [{ beat: 8, value: 0.25 }]],
  ])
  const {
    tracks: [saved],
  } = await importMidi(exportMidiTake(project, t, clip, moves))
  const bend = saved.curves!.bend!
  assert.equal(valueAt(bend, 7.75, 0.5), 0.5)
  assert.equal(valueAt(saved.automation!, 7.75, 1), 1)
  assert.ok(valueAt(bend, 8, 0.5) > 0.8)
  assert.ok(valueAt(saved.automation!, 8, 1) < 0.26)
})

test('MIDI take recovery keeps a captured bend even past the project automation limit', async () => {
  const { Midi } = (Reflect.get(Tone, 'default') as typeof Tone | undefined) ?? Tone
  const project = projectWithNotes()
  const t = project.tracks[0]
  t.curves = { bend: [{ beat: 1, value: 0.25 }] }
  const clip = { ...t.clips[0], start: 32767, duration: 4, notes: t.clips[0].notes.slice(0, 2) }
  const moves: Performance = new Map([
    ['bend', [{ beat: 32767.5, value: 0.875 }]],
    ['volume', [{ beat: 32767.75, value: 0.75 }]],
  ])
  assert.throws(() => recorded(t, moves, clip.start, clip.start + clip.duration), /automation limit/)
  const data = new Midi(await exportMidiTake(project, t, clip, moves).arrayBuffer())
  const [part] = data.tracks
  const ppq = data.header.ppq
  assert.equal(data.tracks.length, 1)
  assert.deepEqual(
    part.notes.map((n) => n.ticks / ppq),
    [32767, 32769.25],
  )
  assert.deepEqual(
    part.pitchBends.map((q) => q.ticks / ppq),
    [(32767.5 * ppq - 1) / ppq, 32767.5],
  )
  assert.deepEqual(
    part.controlChanges[11].map((q) => q.ticks / ppq),
    [(32767.75 * ppq - 1) / ppq, 32767.75],
  )
  assert.equal(t.clips.length, 2)
})

test('Bend and expression tracks survive MIDI without dummy notes or clips', async () => {
  const { Midi } = (Reflect.get(Tone, 'default') as typeof Tone | undefined) ?? Tone
  const song = blank()
  const t = song.tracks[0]
  t.curves = {
    bend: [
      { beat: 0, value: 0.5 },
      { beat: 1, value: 0.875 },
      { beat: 2, value: 0.25 },
    ],
  }
  const pedal = makeTrack('piano')
  pedal.automation = [
    { beat: 0, value: 1 },
    { beat: 72, value: 50 / 127 },
  ]
  song.tracks.push(pedal, makeTrack('bass'))
  const data = exportMidi(song)
  const midi = new Midi(await data.arrayBuffer())
  assert.deepEqual(
    midi.tracks.map((t) => t.notes.length),
    [0, 0],
  )
  assert.deepEqual(
    midi.tracks[0].pitchBends.map((p) => p.ticks),
    [0, 480, 960],
  )
  assert.deepEqual(
    midi.tracks[1].controlChanges[11].map((p) => p.ticks),
    [0, 34560],
  )
  const { tracks } = await importMidi(data)
  assert.deepEqual(
    tracks.map((t) => t.clips),
    [[], []],
  )
  assert.deepEqual(tracks[0].curves, t.curves)
  assert.deepEqual(tracks[1].automation, pedal.automation)
  validateProject({ ...song, tracks })
  song.tracks.push(projectWithNotes().tracks[0])
  const mixed = await importMidi(exportMidi(song))
  assert.deepEqual(
    mixed.tracks.map((t) => t.clips.length),
    [0, 0, 1],
  )
  assert.deepEqual(mixed.tracks[0].curves, t.curves)
  assert.deepEqual(mixed.tracks[1].automation, pedal.automation)
  validateProject({ ...song, tracks: mixed.tracks })
})

test('Format 1 can carry controllers beside the tempo on the first track', async () => {
  const header = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, 0, 2, 1, 0xe0]
  function track(...events: number[]) {
    return [0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, events.length + 4, ...events, 0, 0xff, 0x2f, 0]
  }
  const conductor = track(0, 0xff, 0x51, 3, 0x09, 0x27, 0xc0, 0, 0xb0, 11, 47, 0, 0xe0, 0, 96)
  const keys = track(0, 0x91, 60, 100, 0x83, 0x60, 0x81, 60, 0)
  const bytes = Uint8Array.from([...header, ...conductor, ...keys])
  const source = new Blob([bytes])
  const song = await importMidi(source)
  assert.equal(song.tracks.length, 2)
  assert.equal(song.bpm, 100)
  assert.deepEqual(song.tracks[0].clips, [])
  assert.deepEqual(song.tracks[0].automation, [{ beat: 0, value: 47 / 127 }])
  assert.deepEqual(song.tracks[0].curves?.bend, [{ beat: 0, value: 0.75 }])
  assert.equal(song.tracks[1].clips[0].notes[0].pitch, 60)
  assert.deepEqual(new Uint8Array(await source.arrayBuffer()), bytes)

  // A controller track may instead target notes in a different chunk.
  // Use nonzero channels: Tone defaults note-free tracks to channel zero.
  const expression = track(0, 0xb5, 11, 39, 0x83, 0x60, 0xe5, 0, 96, 0, 0xb9, 11, 31)
  const melody = track(0, 0x95, 64, 100, 0x81, 0x70, 0xb5, 11, 87, 0x81, 0x70, 0x85, 64, 0)
  const grouped = await importMidi(new Blob([Uint8Array.from([...header, ...expression, ...melody])]))
  assert.equal(grouped.tracks.length, 2)
  const [kit, piano] = grouped.tracks
  assert.equal(kit.instrument, 'drums')
  assert.deepEqual(kit.automation, [
    { beat: 0, value: 1 },
    { beat: 1, value: 31 / 127 },
  ])
  assert.deepEqual(piano.automation, [
    { beat: 0, value: 39 / 127 },
    { beat: 0.5, value: 87 / 127 },
  ])
  assert.deepEqual(piano.curves?.bend, [
    { beat: 0, value: 0.5 },
    { beat: 1, value: 0.75 },
  ])
  assert.equal(piano.clips[0].notes[0].pitch, 64)
  const again = await importMidi(exportMidi({ ...blank(), tracks: grouped.tracks }))
  assert.equal(again.tracks.length, 2)
  assert.equal(again.tracks[0].instrument, 'drums')
  assert.deepEqual(again.tracks[1].automation, piano.automation)
  assert.deepEqual(again.tracks[1].curves, piano.curves)
})

function sharedChannel(steps = 1) {
  const { Midi } = (Reflect.get(Tone, 'default') as typeof Tone | undefined) ?? Tone
  const midi = new Midi()
  const controls = midi.addTrack()
  controls.addCC({ number: 7, ticks: 0, value: 31 / 127 })
  controls.addCC({ number: 10, ticks: 0, value: 1 / 127 })
  for (let i = 0; i < steps; i++) controls.addCC({ number: 11, ticks: i * 4, value: (i % 2 ? 52 : 82) / 127 })
  const melody = midi.addTrack()
  melody.addNote({ ticks: 0, durationTicks: 360, midi: 65, velocity: 1 })
  melody.addCC({ number: 11, ticks: 0, value: 74 / 127 })
  return new Uint8Array(midi.toArray())
}

test('Joining MIDI chunks keeps the initial mixer position', async () => {
  const { tracks } = await importMidi(new Blob([sharedChannel()]))
  assert.equal(tracks.length, 1)
  assert.equal(tracks[0].volume, 31 / 127)
  assert.equal(tracks[0].pan, -1)
  assert.deepEqual(tracks[0].automation, [{ beat: 0, value: 74 / 127 }])
})

test('Duplicate controller ticks across MIDI chunks use the same rule as playback', async () => {
  const { tracks } = await importMidi(new Blob([sharedChannel(16384)]))
  assert.equal(tracks[0].automation?.length, 16384)
  assert.equal(tracks[0].automation?.[0].value, 74 / 127)
  await assert.rejects(importMidi(new Blob([sharedChannel(16385)])), /Too many MIDI expression/)
})

test('Mid-part port switches are not silently applied to another instrument', async () => {
  const file = parseMidi(sharedChannel(2))
  const t = file.tracks[1]
  const i = t.findLastIndex((e) => e.type === 'controller' && e.controllerType === 11)
  assert.ok(i > 0)
  t.splice(i, 0, { type: 'portPrefix', meta: true, port: 1, deltaTime: 0 })
  await assert.rejects(importMidi(new Blob([Uint8Array.from(writeMidi(file))])), /separate track/)
})

test('A detached drum pass must stay independent from other kits when exported', async () => {
  const song = blank()
  const kit = makeTrack('drums')
  kit.automation = [{ beat: 0, value: 39 / 127 }]
  const played = projectWithNotes().tracks[0]
  played.instrument = 'drums'
  played.automation = undefined
  song.tracks = [kit, played]
  const { tracks } = await importMidi(exportMidi(song))
  assert.equal(tracks.length, 2)
  assert.deepEqual(
    tracks.map((t) => t.instrument),
    ['drums', 'drums'],
  )
  assert.deepEqual(tracks[0].automation, kit.automation)
  assert.equal(tracks[0].clips.length, 0)
  assert.equal(tracks[1].automation, undefined)
  assert.ok(tracks[1].clips.length)
})

test('Full lanes that start neutral can round-trip even after an initial rest', async () => {
  const song = blank()
  const t = song.tracks[0]
  const lane = (neutral: number) =>
    Array.from({ length: 16384 }, (_, i) => ({ beat: 1 + i / 16, value: i % 2 ? 0 : neutral }))
  t.curves = { bend: lane(0.5) }
  t.automation = lane(1)
  validateProject(song)
  const { tracks } = await importMidi(exportMidi(song))
  assert.deepEqual(tracks[0].curves, t.curves)
  assert.deepEqual(tracks[0].automation, t.automation)
  validateProject({ ...song, tracks })
})

test('Metadata, static mixer CC and unsupported controls alone are not playable parts', async () => {
  const { Midi } = (Reflect.get(Tone, 'default') as typeof Tone | undefined) ?? Tone
  const midi = new Midi()
  const part = midi.addTrack()
  part.addCC({ ticks: 0, number: 7, value: 0.8 })
  part.addCC({ ticks: 0, number: 10, value: 0.5 })
  part.addCC({ ticks: 480, number: 1, value: 0.9 })
  await assert.rejects(importMidi(new Blob([new Uint8Array(midi.toArray())])), /No playable/)
  const song = blank()
  const track = projectWithNotes().tracks[0]
  track.automation = undefined
  for (const clip of track.clips) clip.muted = true
  song.tracks.push(track)
  assert.throws(() => exportMidi(song), /Add MIDI notes/)
})

test('MIDI round-trip preserves instruments, tempo, meter, timing, trim and velocity', async () => {
  const project = projectWithNotes()
  const blob = exportMidi(project)
  assert.equal(blob.type, 'audio/midi')
  assert.equal(await blob.slice(0, 4).text(), 'MThd')
  const { tracks, bpm, beats } = await importMidi(blob)
  assert.equal(bpm, project.bpm)
  assert.equal(beats, project.beats)
  assert.equal(tracks.length, project.tracks.length)
  tracks.forEach((track, index) => {
    const before = project.tracks[index]
    assert.equal(track.instrument, before.instrument)
    assert.equal(track.name, before.name)
    assert.ok(Math.abs(track.pan - before.pan) < 0.02)
    assert.ok(Math.abs(track.volume - before.volume) < 0.01)
    assert.equal(track.automation?.length, 2)
    assert.equal(track.automation?.[1].beat, 8.5)
    assert.ok(Math.abs(track.automation![1].value - 0.4) < 0.01)
    const [clip] = track.clips
    assert.equal(clip.start, 6)
    assert.equal(clip.duration, 3)
    assert.equal(clip.notes.length, 2)
    assert.equal(clip.notes[0].pitch, 36 + index)
    assert.equal(clip.notes[0].duration, 0.5)
    assert.equal(clip.notes[1].start, 2.25)
    assert.equal(clip.notes[1].duration, 0.75)
    assert.ok(Math.abs(clip.notes[1].velocity - 0.5) < 0.01)
  })
  validateProject({ ...project, tracks })
})

test('MIDI import sustains notes until the pedal lifts or the key is played again', async () => {
  // Format 0, 96 ticks per quarter. Two half-beat C4 notes while CC64 is down.
  const midi = new Blob([
    Uint8Array.from([
      77, 84, 104, 100, 0, 0, 0, 6, 0, 0, 0, 1, 0, 96, 77, 84, 114, 107, 0, 0, 0, 28, 0, 0xb0, 64, 127, 0, 0x90,
      60, 127, 48, 0x80, 60, 0, 48, 0x90, 60, 127, 48, 0x80, 60, 0, 96, 0xb0, 64, 0, 0, 0xff, 47, 0,
    ]),
  ])
  const { tracks } = await importMidi(midi)
  assert.deepEqual(
    tracks[0].clips[0].notes.map((n) => n.duration),
    [1, 1.5],
  )
})

test('empty and malformed MIDI files get actionable errors', async () => {
  assert.throws(() => exportMidi(blank()), /Add MIDI notes/)
  await assert.rejects(importMidi(new Blob(['malformed'])), /valid MIDI/)
})

test('built-in projects and embedded audio survive a file round-trip', () => {
  for (const p of [demo(), blank()]) {
    const json = JSON.stringify(p)
    assert.deepEqual(readProject(json), JSON.parse(json))
  }
  const project = projectWithNotes()
  project.tracks[0].clips[0].audio = 'data:audio/webm;base64,UklGRg=='
  const reopened = readProject(JSON.stringify(project))
  assert.equal(reopened.tracks[0].clips[0].audio, project.tracks[0].clips[0].audio)
  assert.throws(() => validateProject(project, 16), /size limit/)
})

test('project file stores a split recording once and restores independent trims', async () => {
  const p = blank()
  const audio = 'data:audio/wav;base64,UklGRg=='
  const clip: Clip = { id: 'a', name: 'Mic', audio, notes: [], start: 0, duration: 4 }
  p.tracks[0].clips = [clip, { ...clip, id: 'b', start: 4, offset: 2 }]
  const json = await writeProject(p).text()
  assert.equal(json.split(audio).length, 2)
  assert.deepEqual(readProject(json), p)
  assert.throws(() => readProject(json.replace('sample:0', 'sample:4')), /recordings are missing/)
  assert.throws(() => readProject(json.replace(audio, 'https://example.com')), /audio/)
})

test('invalid projects fail before use in the audio engine or session', () => {
  assert.throws(() => readProject('{'), /isn’t a Forma song/)
  const p = projectWithNotes()
  for (const data of [
    { tracks: [] },
    { tracks: [p.tracks[0], p.tracks[0]] },
    { bpm: 0 },
    { loopEnd: p.loopStart },
    { master: Infinity },
  ])
    assert.throws(() => validateProject({ ...p, ...data }))
  const clip = p.tracks[0].clips[0]
  for (const audio of [
    'https://example.com/song.wav',
    '/loops/../other.wav',
    'data:text/html;base64,SGV5',
    'data:audio/wav;base64,???',
  ]) {
    clip.audio = audio
    assert.throws(() => readProject(JSON.stringify(p)), /audio/)
  }
  delete clip.audio
  clip.notes[0].pitch = 128
  assert.throws(() => validateProject(p), /pitch/)
  clip.notes[0].pitch = 60
  clip.notes[0].id = clip.notes[1].id
  assert.throws(() => validateProject(p), /notes/)
})

test('keyboard input handles CC64 sustain, all notes off, detach and device changes', async (t) => {
  const device = Object.assign(new EventTarget(), { state: 'connected', name: 'Keyboard' })
  const access = Object.assign(new EventTarget(), { inputs: new Map([[1, device]]) })
  t.mock.method(Object.assign(navigator, { requestMIDIAccess: async () => access }), 'requestMIDIAccess')
  t.after(() => {
    Reflect.deleteProperty(navigator, 'requestMIDIAccess')
  })
  const notes: [number, number][] = []
  const devices: string[][] = []
  const detach = await connectMidi(
    (n, v) => notes.push([n, v]),
    (names) => devices.push(names),
  )
  const emit = (...bytes: number[]) =>
    device.dispatchEvent(Object.assign(new Event('midimessage'), { data: new Uint8Array(bytes) }))
  emit(0x90, 64, 127)
  emit(0xb0, 64, 127)
  emit(0x80, 64, 64)
  assert.deepEqual(notes, [[64, 1]])
  emit(0xb0, 64, 0)
  emit(0x91, 65, 15)
  emit(0xb1, 123, 0)
  emit(0x92, 66, 127)
  device.state = 'disconnected'
  access.dispatchEvent(new Event('statechange'))
  assert.deepEqual(notes, [
    [64, 1],
    [64, 0],
    [65, 15 / 127],
    [65, 0],
    [66, 1],
    [66, 0],
  ])
  device.state = 'connected'
  access.dispatchEvent(new Event('statechange'))
  assert.deepEqual(devices, [['Keyboard'], [], ['Keyboard']])
  emit(0x90, 70, 127)
  emit(0x90, 70, 0)
  emit(0x90, 72, 127)
  detach()
  emit(0x90, 74, 127)
  assert.deepEqual(notes.slice(6), [
    [70, 1],
    [70, 0],
    [72, 1],
    [72, 0],
  ])
})
