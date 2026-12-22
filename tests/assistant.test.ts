import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ask, localCommand } from '../src/assistant'
import { blank, demo } from '../src/music'
import { validateProject } from '../src/validate'

function session(index = 0) {
  const project = demo()
  const selected = project.tracks[index]
  const selection = { trackId: selected.id, clipId: selected.clips[0].id }
  const change = (input: string) => {
    const result = localCommand(input, project, selection, 0)
    assert.ok(result?.project, input + ' failed: ' + result?.message)
    return validateProject(result.project)
  }
  return { project, selection, change }
}

test('asking about a clip never mutates the project', async () => {
  const { project, selection } = session()
  const info = await ask('What’s in this clip?', project, selection, 0)
  assert.ok(info.message.includes(project.tracks[0].clips[0].name))
  assert.match(info.message, /26 notes/)
  assert.equal(info.source, 'Local')
  assert.equal(info.project, undefined)
  const unknown = await ask('do not transpose', project, selection, 0)
  assert.equal(unknown.project, undefined)
  assert.equal(localCommand('mute drums then invent a continent', project, selection, 0)?.project, undefined)
  assert.equal(project.tracks[3].mute, false)
})

test('pitch edits isolate the selected clip, copied tracks get new IDs', () => {
  const { project, change } = session()
  const before = structuredClone(project)
  const result = change('Transpose this beat up three semitones')
  assert.equal(result.tracks[0].clips[0].notes[0].pitch, 76)
  assert.deepEqual(result.tracks[0].clips.slice(1), project.tracks[0].clips.slice(1))
  const copied = change('Transpose this down an octave onto a new track')
  assert.equal(copied.tracks[6].clips[0].notes[0].pitch, 61)
  assert.notEqual(copied.tracks[6].clips[0].id, project.tracks[0].clips[0].id)
  assert.deepEqual(project, before)
})

test('project transpose respects the key, vocals and percussion', () => {
  const { change, project } = session()
  const transposed = change('Transpose the song to G minor')
  assert.equal(transposed.key, 'G minor')
  assert.equal(transposed.tracks[1].clips[0].pitch, 1)
  assert.equal(transposed.tracks[2].clips[0].notes[0].pitch, 31)
  assert.deepEqual(transposed.tracks[3], project.tracks[3])
  assert.deepEqual(transposed.tracks[5], project.tracks[5])
})

test('mix edits work by track number, name and ordinary words', () => {
  const { change } = session()
  const mixed = change('Make the drums punchier then pan track 3 left 15% then turn down Glass Lead by 10%')
  assert.equal(mixed.tracks[3].drive, 0.32)
  assert.equal(mixed.tracks[2].pan, -0.15)
  assert.equal(mixed.tracks[0].volume, 0.66)
  assert.equal(change('Set master to 80%').master, 0.8)
  assert.equal(change('Set the tempo to 150 BPM').bpm, 150)
  assert.equal(change('slow it down by 10 bpm').bpm, 134)
  assert.equal(change('mute all tracks then unmute the lead').tracks.filter((t) => !t.mute).length, 1)
  assert.equal(change('Make it dreamier').tracks[0].reverb, 0.48)
  assert.equal(change('Add some reverb to the drums').tracks[3].reverb, 0.215)
})

test('Assistant edits do not pull a hidden attack into a trimmed MIDI clip or crop a quantized tail', () => {
  const { project, selection, change } = session()
  const clip = project.tracks[0].clips[0]
  clip.duration = 4
  const tail = { id: 'tail', start: 3.63, pitch: 60, duration: 1.25, velocity: 0.85 }
  const hidden = { id: 'hidden', start: 4, pitch: 68, duration: 0.25, velocity: 0.7 }
  clip.notes = [tail, hidden]
  for (const prompt of ['quantize this to 1/16', 'add swing', 'humanize this']) {
    const notes = change(prompt).tracks[0].clips[0].notes
    assert.deepEqual(notes[1], hidden, prompt)
    assert.ok(notes[0].start < 4)
    if (prompt.startsWith('quantize')) assert.deepEqual(notes[0], { ...tail, start: 3.75 })
  }
  for (const prompt of ['reverse this', 'quantize this to 1/16 then reverse this']) {
    const refused = localCommand(prompt, project, selection, 0)
    assert.equal(refused?.project, undefined)
    assert.match(refused?.message ?? '', /extend the clip/i)
    assert.deepEqual(clip.notes, [tail, hidden])
  }
  // Once the overhang is brought inside the window, reversing twice should
  // restore the whole performance, even with a hidden attack on the boundary.
  clip.notes = [{ ...tail, start: 2.75 }, hidden]
  const reversed = change('reverse this').tracks[0].clips[0]
  assert.deepEqual(reversed.notes, [{ ...tail, start: 0 }, hidden])
  assert.deepEqual(change('reverse this then reverse this').tracks[0].clips[0].notes, clip.notes)
  clip.notes = [hidden]
  for (const prompt of ['quantize this', 'reverse this'])
    assert.equal(localCommand(prompt, project, selection, 0)?.project, undefined)
})

test('notes, timings, audio and effects remain valid after edits', () => {
  const { change } = session()
  const audio = session(1).change('Reverse this then fade out over 2 beats then transpose up 5 semitones')
  assert.equal(audio.tracks[1].clips[0].reverse, true)
  assert.equal(audio.tracks[1].clips[0].fadeOut, 2)
  assert.equal(audio.tracks[1].clips[0].pitch, 5)
  const fade = change('Fade this out in one bar')
  assert.deepEqual(fade.tracks[0].automation?.slice(0, 2), [
    { beat: 12, value: 1 },
    { beat: 16, value: 0 },
  ])
  const grid = change('Humanize these notes then quantize to 1/8')
  assert.ok(grid.tracks[0].clips[0].notes.every((n) => n.start % 0.5 === 0))
  const doubled = change('Harmonize this melody')
  assert.equal(doubled.tracks[6].clips[0].notes[0].pitch, 76)
})

test('genre prompts create playable, editable, meter-aware patterns', () => {
  const { change } = session()
  const beat = change('Add an 8-bar hyperpop beat at bar 5')
  assert.equal(beat.tracks[6].instrument, 'drums')
  assert.equal(beat.tracks[6].clips[0].start, 16)
  assert.equal(beat.tracks[6].clips[0].duration, 32)
  assert.ok(beat.tracks[6].clips[0].notes.length > 120)
  const guitar = change('Add acoustic guitar then set reverb to 25%')
  assert.equal(guitar.tracks[6].instrument, 'guitar')
  assert.equal(guitar.tracks[6].reverb, 0.25)
  assert.equal(change('Write a chord progression').tracks[6].instrument, 'piano')
  const simple = blank()
  simple.beats = 3
  const all = localCommand(
    'Create an acoustic backing track',
    simple,
    { trackId: simple.tracks[0].id },
    6,
  )!.project!
  assert.equal(all.tracks.length, 5)
  assert.ok(all.tracks.slice(1).every((t) => t.clips[0].duration === 12 && t.clips[0].start === 6))
  assert.equal(change('Can you make this more hyperpop?').tracks[0].wave, 'sawtooth')
  assert.equal(change('Make this sound acoustic').tracks[0].instrument, 'guitar')
  assert.equal(change('Add a hyperpop beat under this').tracks[6].instrument, 'drums')
})

test('offline classifier maps descriptive phrasing onto the intended edits', () => {
  const { change } = session()
  assert.equal(change('Could you make this sound like a vintage cassette tape?').tracks[0].cutoff, 3400)
  assert.equal(change('Give the drums a little more bite').tracks[3].drive, 0.32)
  assert.equal(change('Give the vocals some slapback').tracks[1].delay, 0.32)
  assert.equal(change('Can you give the lead more clarity?').tracks[0].cutoff, 17500)
})

test('pitch correction supports project key, hard tuning, natural retuning and manual overrides', () => {
  const { project, selection, change } = session(1)
  const clip = project.tracks[1].clips[0]
  clip.tuning = {
    enabled: false,
    root: 4,
    scale: 'major',
    strength: 0.5,
    speed: 44,
    overrides: [{ start: 0, end: 0.2, pitch: 65 }],
  }
  const hard = change('Hard tune this to D minor').tracks[1].clips[0]
  assert.equal(hard.tuning?.root, 2)
  assert.equal(hard.tuning?.speed, 0)
  assert.equal(hard.tuning?.strength, 1)
  assert.deepEqual(hard.tuning?.overrides, clip.tuning.overrides)
  const result = localCommand(
    'tune this naturally then set pitch correction to 70% and 65 ms',
    project,
    selection,
    0,
  )!
  const got = result.project!.tracks[1].clips[0]
  assert.equal(got.tuning?.strength, 0.7)
  assert.equal(got.tuning?.speed, 65)
  assert.equal(got.tuning?.root, 6)
  assert.equal(clip.tuning?.enabled, false)
  assert.equal(change('Disable tuning').tracks[1].clips[0].tuning?.enabled, false)
})

test('insert effects, processing presets and mix controls target the right channel', () => {
  const { change } = session()
  const master = change('Put a hall reverb on the master then add a limiter to the master')
  assert.deepEqual(
    master.fx?.map((f) => f.type),
    ['reverb', 'limiter'],
  )
  const polished = change('Polish the vocals then add a bitcrusher at 40% mix')
  assert.equal(polished.tracks[1].fx?.at(-1)?.mix, 0.4)
  assert.equal(polished.tracks[1].fx?.[0].type, 'deesser')
  const fx = change(
    'Add a compressor then set compressor threshold to -24 dB ratio 2 then bypass first insert',
  )
  assert.equal(fx.tracks[0].fx?.[0].params.threshold, -24)
  assert.equal(fx.tracks[0].fx?.[0].params.ratio, 2)
  assert.equal(fx.tracks[0].fx?.[0].bypass, true)
  const eq = change('Boost mids at 2kHz by 3dB then cut lows by 2 dB')
  assert.equal(eq.tracks[0].eqFreq, 2000)
  assert.equal(eq.tracks[0].eqMid, 3)
  assert.equal(eq.tracks[0].eqLow, -2)
})

test('library loops, presets, instrument choices, markers and loop ranges', () => {
  const { change, project } = session()
  const loop = change('Add a hyperpop bass loop at bar 5 then use cello then add a compressor')
  assert.equal(loop.tracks[6].program, 42)
  assert.equal(loop.tracks[6].fx?.[0].type, 'compressor')
  assert.equal(loop.tracks[6].clips[0].start, 16)
  assert.ok(loop.tracks[6].clips[0].notes.length)
  const sound = change('Change this instrument to a violin')
  assert.equal(sound.tracks[0].program, 138)
  assert.deepEqual(sound.tracks[0].clips, project.tracks[0].clips)
  assert.equal(change('Use a lead preset').tracks[0].instrument, 'lead')
  const song = change('Add a marker called Chorus at bar 5 then loop bars 5 to 8')
  assert.equal(song.markers?.[0].beat, 16)
  assert.equal(song.loopStart, 16)
  assert.equal(song.loopEnd, 32)
})
