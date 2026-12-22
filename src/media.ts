import { portName, pitchWheel, type Controller, type Performance } from './controller'
import { timing, meter, ordered, type TimeBase, maxTempoPoints, maxMeters } from './conductor'
import { originOf } from './suite/credit'
import { captureTiming } from './tempoEdits'
import { parseChord, chordName, type Chord, maxChords } from './chords'
import type { BeatUnit, TempoPoint, MeterPoint, Marker } from './model'
import * as Tone from '@tonejs/midi'
import { parseMidi, writeMidi } from 'midi-file'
import { orderedPoints } from './automation'
import { clamp, uid, type Clip, type Instrument, type Project, type Track } from './model'
import { gmProgram } from './studioPatches'
import { makeTrack } from './music'
import { unroll } from './regionLoops'
import { LOCAL_LIMIT, validateProject } from './validate'

// The browser build exposes ESM named exports, Node's entry point is CommonJS.
const { Midi } = (Reflect.get(Tone, 'default') as typeof Tone | undefined) ?? Tone

// Splitting or repeating a recording keeps one copy of its bytes in a file.
// Built-in loops retain their local paths.
export function writeProject(input: Project): Blob {
  const project = validateProject(input, Infinity)
  const samples = new Map<string, number>()
  let bytes = 0
  const tracks = project.tracks.map((track) => ({
    ...track,
    sampler: track.sampler ? store(track.sampler) : undefined,
    zones: track.zones?.map((z) => ({ ...z, sample: store(z.sample) })),
    pads: track.pads?.map((p) => (p.sample ? { ...p, sample: store(p.sample) } : p)),
    clips: track.clips.map(store),
  }))
  function store<T extends { audio?: string }>(clip: T): T {
    if (!clip.audio?.startsWith('data:')) return clip
    if (!samples.has(clip.audio)) {
      bytes += clip.audio.length
      if (bytes > LOCAL_LIMIT) throw new Error('This song is over the 200 MB limit for one file. Remove recordings you don’t need, then try again.')
      samples.set(clip.audio, samples.size)
    }
    return { ...clip, audio: 'sample:' + samples.get(clip.audio) }
  }
  // A portable song carries its timing for relinking, never the source project address.
  const picture = project.picture ? { ...project.picture, video: undefined } : undefined
  const document = { ...project, picture, tracks, samples: [...samples.keys()] }
  const file = new Blob([JSON.stringify(document)], { type: 'application/json' })
  if (file.size > LOCAL_LIMIT) throw new Error('This song is over the 200 MB limit for one file. Remove recordings you don’t need, then try again.')
  return file
}

export function readProject(json: string): Project {
  if (json.length > LOCAL_LIMIT) throw new Error('This song is over the 200 MB limit for one file. Remove recordings you don’t need, then try again.')
  let value
  try {
    value = JSON.parse(json)
  } catch {
    throw new Error('This isn’t a Forma song, or the file is damaged. Try another copy of it.')
  }
  if (Array.isArray(value?.samples) && Array.isArray(value.tracks)) {
    for (const track of value.tracks) {
      if (!Array.isArray(track?.clips)) continue
      const pads = Array.isArray(track.pads) ? track.pads.map((p: { sample?: unknown }) => p?.sample) : []
      const zones = Array.isArray(track.zones) ? track.zones.map((z: { sample?: unknown }) => z?.sample) : []
      for (const clip of [...track.clips, track.sampler, ...zones, ...pads]) {
        if (typeof clip?.audio !== 'string' || !/^sample:\d+$/.test(clip.audio)) continue
        const source = value.samples[Number(clip.audio.slice(7))]
        if (typeof source !== 'string') throw new Error('Some recordings are missing from this song file. Try another copy of it.')
        clip.audio = source
      }
    }
  }
  // The file limit applies before expanding shared references. Online rooms
  // independently limit metadata and the total bytes of distinct recordings.
  return validateProject(value, Infinity)
}

// Use the peak of either channel so even a hard-panned recording is visible.
export function getPeaks(buffer: AudioBuffer) {
  const bins = Math.min(buffer.length, 65536, Math.max(256, Math.ceil(buffer.duration * 128)))
  const step = buffer.length / bins
  let max = 0
  const peaks = new Array<number>(bins).fill(0)
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const samples = buffer.getChannelData(ch)
    for (let bin = 0; bin < bins; bin++) {
      const stop = bin + 1 === bins ? samples.length : Math.floor((bin + 1) * step)
      let peak = peaks[bin]
      for (let i = Math.floor(bin * step); i < stop; i++) {
        peak = Math.max(peak, Math.abs(samples[i]))
      }
      peaks[bin] = peak
      max = Math.max(peak, max)
    }
  }
  return max ? peaks.map((v) => Math.round((v / max) * 1000) / 1000) : peaks
}

function asDataUrl(file: Blob) {
  // MediaRecorder MIME strings can contain codec parameters. Keep the base type.
  const mime = /^audio\/[a-z0-9.+-]+/i.exec(file.type)?.[0] || 'audio/wav'
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(new Error('Could not read this audio file.'))
    reader.readAsDataURL(file.slice(0, file.size, mime))
  })
}

export async function importAudio(
  file: Blob,
  name: string,
  bpm: number | TimeBase,
  start: number,
): Promise<Clip> {
  if (!file.size) throw new Error('No audio was captured. Try a longer recording.')
  if (file.size > LOCAL_LIMIT * 0.72) throw new Error('Choose an audio file under 144 MB.')
  const data = await file.arrayBuffer()
  const decoder = new OfflineAudioContext(2, 1, 44100)
  const buffer = await decoder.decodeAudioData(data).catch(() => {
    throw new Error('This browser can’t read this sound. Save it as a WAV or MP3, then try again.')
  })
  if (!buffer.duration || !buffer.length) throw new Error('This audio is empty.')
  const captured = captureTiming(typeof bpm === 'number' ? { bpm } : bpm, start, buffer.duration)
  if (captured.duration + start > 32768)
    throw new Error('This recording is too long. Split it into smaller parts.')
  return {
    id: uid(),
    name:
      name
        .replace(/\.(wav|wave|mp3|aac|flac|oga|ogg|m4a|mp4|webm|aiff?|opus)$/i, '')
        .trim()
        .slice(0, 128) || 'Recording',
    ...captured,
    start,
    notes: [],
    peaks: getPeaks(buffer),
    ...originOf(file),
    audio: await asDataUrl(file),
  }
}

export { startMic } from './microphone'

// General MIDI program numbers are zero-indexed, percussion uses channel ten.
export const programs = { lead: 81, pad: 89, bass: 38, piano: 0, guitar: 24, pluck: 12, drums: 0 }
function instrumentFor(track: Tone.Track): Instrument {
  if (track.instrument.percussion) return 'drums'
  return programFamily(track.instrument.number)
}
export function programFamily(value: number): Instrument {
  const family = Math.floor(value / 8)
  const instruments: Instrument[] = [
    'piano',
    'pluck',
    'pad',
    'guitar',
    'bass',
    'pad',
    'pad',
    'lead',
    'lead',
    'lead',
    'lead',
    'pad',
    'pad',
    'pluck',
    'pluck',
    'lead',
  ]
  return instruments[family] ?? 'piano'
}

// A piano-roll note can encode the audible sustain of a pedal performance.
// Stop at the next strike of the same pitch, even if the pedal is still down.
function applySustain(part: Tone.Track) {
  const controls = part.controlChanges[64]
  if (!controls?.length || part.instrument.percussion) return
  const holds: { start: number; end: number }[] = []
  let start: number | undefined
  for (const cc of controls) {
    if (cc.value >= 0.5) start ??= cc.ticks
    else if (start !== undefined) {
      holds.push({ start, end: cc.ticks })
      start = undefined
    }
  }
  if (start !== undefined) holds.push({ start, end: part.endOfTrackTicks ?? part.durationTicks })
  const next = new Map<number, number>()
  const releases = part.notes
    .slice()
    .reverse()
    .map((note) => {
      const stop = next.get(note.midi) ?? Infinity
      next.set(note.midi, note.ticks)
      return { note, stop, release: note.ticks + note.durationTicks }
    })
    .sort((a, b) => a.release - b.release)
  let i = 0
  for (const { note, release, stop } of releases) {
    while (holds[i]?.end <= release) i++
    if (!holds[i]) break
    if (holds[i].start <= release) {
      const until = Math.min(stop, holds[i].end)
      note.durationTicks = Math.max(note.durationTicks, until - note.ticks)
    }
  }
}

// Static volume/pan and program changes occur even on empty tracks. A
// pitch wheel or expression performance, on the other hand, is real content
// even before a player records notes. Use the same rule in both directions.
function hasPerformance(part: Tone.Track) {
  return !!(part.notes.length || part.pitchBends.length || part.controlChanges[11]?.length)
}

// Tone derives a part's channel from note-ons, so a controller-only part
// always looks like channel 0. Recover the actual address from the same
// decoder, in Tone's chunk / first-seen (program, channel) order. Only
// controller-only imports need a second pass.
function controllerRoutes(midi: Tone.Midi, bytes: ArrayBuffer) {
  const routes = new Map<Tone.Track, number>()
  if (!midi.tracks.some((t) => !t.notes.length && hasPerformance(t))) return routes
  let offset = 0
  for (const events of parseMidi(new Uint8Array(bytes)).tracks) {
    if (!events.length) continue
    const program = new Uint8Array(16)
    const voices = new Map<number, number>()
    let port = 0
    for (const e of events) {
      if (e.type === 'portPrefix') port = e.port
      if (!('channel' in e)) continue
      if (e.type === 'programChange') program[e.channel] = e.programNumber
      const voice = program[e.channel] * 16 + e.channel
      // A single Tone part cannot switch devices mid-stream. Do not
      // silently attach later controls to the first port's instrument.
      if (voices.has(voice) && voices.get(voice) !== port)
        throw Error('A MIDI part switches ports. Put each port on a separate track and try again.')
      voices.set(voice, port)
    }
    if (!voices.size) voices.set(0, 0) // metadata only
    for (const [voice, port] of voices) {
      const t = midi.tracks[offset++]
      const channel = voice % 16
      if (!t || (t.notes.length && t.channel !== channel)) throw Error('MIDI part order changed.')
      t.channel = channel
      routes.set(t, port * 16 + channel)
    }
  }
  if (midi.tracks.length !== offset) throw Error('MIDI part count changed.')
  return routes
}

export async function importMidi(
  file: Blob,
): Promise<{
  tracks: Track[]
  bpm?: number
  beats?: number
  beatUnit?: BeatUnit
  tempos?: TempoPoint[]
  meters?: MeterPoint[]
  chords?: Chord[]
  markers?: Marker[]
}> {
  if (file.size > 4 * 1024 * 1024) throw new Error('Choose a MIDI file under 4 MB.')
  const bytes = await file.arrayBuffer()
  let midi: Tone.Midi
  let concurrent: boolean
  try {
    // Tone MIDI drops the first format-1 track if it contains no notes,
    // even when it carries expression or pitch bends next to the tempo.
    // In this decoder only, the format flag controls that pruning; track
    // chunks are still split by channel and program. Keep all the chunks
    // and filter metadata-only tracks below. bytes is a private Blob copy.
    const header = new DataView(bytes)
    concurrent = header.byteLength >= 14 && header.getUint32(0) === 0x4d546864 && header.getUint16(8) === 1
    if (concurrent) header.setUint16(8, 0)
    midi = new Midi(bytes)
  } catch {
    throw new Error('Choose a valid MIDI file (.mid or .midi).')
  }
  const { ppq, timeSignatures, tempos } = midi.header
  if (!ppq) throw new Error('MIDI files need a musical timebase (ticks per beat).')
  if (tempos.length > maxTempoPoints + 1 || timeSignatures.length > maxMeters + 1)
    throw Error('Too many MIDI tempo or signature changes.')
  const pace = (v: number) => clamp(Math.round(v * 1000) / 1000, 20, 400)
  const initial = tempos.findLast((t) => !t.ticks)
  const bpm = initial ? pace(initial.bpm) : tempos.length ? 120 : undefined
  const points = ordered(
    tempos
      .filter((t) => t.ticks <= ppq * 32768 && t.bpm > 0)
      .map((t) => ({ id: uid(), beat: t.ticks / ppq, bpm: pace(t.bpm) })),
  )
  const signatures: MeterPoint[] = timeSignatures.flatMap((t) => {
    const [beats, unit] = t.timeSignature
    if (
      t.ticks > ppq * 32768 ||
      !Number.isInteger(beats) ||
      beats < 1 ||
      beats > 16 ||
      ![2, 4, 8, 16].includes(unit)
    )
      return []
    return [{ id: uid(), beat: t.ticks / ppq, beats, unit: unit as BeatUnit }]
  })
  const first = signatures.findLast((t) => t.beat === 0)
  const beats = first?.beats ?? (signatures.length ? 4 : undefined),
    beatUnit = first?.unit
  const meters = ordered(signatures)
  const grid = meter({ beats: beats || 4, beatUnit, meters })
  const markers = midi.header.meta
    .filter((m) => m.type === 'marker' && m.ticks <= ppq * 32768)
    .slice(0, 1024)
    .map((m) => ({
      id: uid(),
      beat: m.ticks / ppq,
      name: (m.text || 'Marker').slice(0, 256),
      color: '#f5b769',
    }))
  const chords: Chord[] = midi.header.meta
    .flatMap((m) => {
      if (m.type !== 'text' || m.ticks < 0 || m.ticks > ppq * 32768) return []
      const label = m.text?.match(/^Forma chord ([^ ]{1,15}) (\d{1,10})$/)
      if (!label) return []
      const symbol = parseChord(label[1]),
        duration = +label[2] / ppq
      if (!symbol || duration <= 0 || duration > 32768) return []
      return [{ id: uid(), beat: m.ticks / ppq, duration, ...symbol }]
    })
    .slice(0, maxChords)
  const parts = midi.tracks.filter(hasPerformance)
  if (!parts.length) throw new Error('No playable notes, pitch bends or expression found in this MIDI file.')
  if (parts.length > 128 || parts.reduce((count, t) => count + t.notes.length, 0) > 250000) {
    throw new Error('Too many tracks or notes. Try a smaller MIDI file.')
  }
  // Simultaneous MIDI tracks may carry controls for a melody in a
  // different chunk. Keep unmatched controls editable as standalone lanes.
  const routes = controllerRoutes(midi, bytes)
  const melodies = new Set(parts.filter((part) => part.notes.length).map((t) => routes.get(t)))
  const detached = parts.filter((t) => concurrent && !t.notes.length && melodies.has(routes.get(t)))
  const instruments = parts.filter((t) => !detached.includes(t))
  const tracks = instruments.map((part, index) => {
    const lanes = parts.filter(
      (t) => t === part || (detached.includes(t) && routes.get(t) === routes.get(part)),
    )
    const bends = lanes.flatMap((t) => t.pitchBends)
    const expression = lanes.flatMap((t) => t.controlChanges[11] ?? [])
    applySustain(part)
    if (part.notes.length > 32768 || part.durationTicks / ppq > 32768) {
      throw new Error('This MIDI part is too long. Split it into smaller sections.')
    }
    const track = makeTrack(instrumentFor(part), index)
    if (!part.instrument.percussion) track.program = part.instrument.number
    track.name = part.name.trim().slice(0, 128) || track.name
    const initialCC = (number: number) =>
      lanes.flatMap((t) => t.controlChanges[number] ?? []).findLast((cc) => !cc.ticks)
    const volume = initialCC(7)
    const pan = initialCC(10)
    if (volume) track.volume = clamp(volume.value, 0, 1)
    if (pan) track.pan = clamp((pan.value * 127 - 64) / 63, -1, 1)
    if (bends.length) {
      const bend = orderedPoints(
        bends.map((pb) => ({
          beat: pb.ticks / ppq,
          value: clamp((1 + pb.value) / 2, 0, 1),
        })),
      )
      // Before the first point Forma holds its value. A late lane that
      // already starts neutral needs no extra event (or spare point slot).
      if (bend[0].beat > 0 && bend[0].value !== 0.5) bend.unshift({ beat: 0, value: 0.5 })
      if (bend.length > 16384 || bend.at(-1)!.beat > 32768)
        throw Error('Too many MIDI pitch events. Try a shorter section.')
      track.curves = { bend }
    }
    if (expression.length) {
      const points = orderedPoints(
        expression.map((cc) => ({ beat: cc.ticks / ppq, value: clamp(cc.value, 0, 1) })),
      )
      if (points[0].beat > 0 && points[0].value !== 1) points.unshift({ beat: 0, value: 1 })
      if (points.length > 16384 || points.at(-1)!.beat > 32768) {
        throw new Error('Too many MIDI expression events. Try a shorter section.')
      }
      track.automation = points
    }
    if (!part.notes.length) return track
    // Keep leading rests, without creating a clip spanning all the empty bars.
    const start = grid.floor(part.notes[0].ticks / ppq)
    const notes = part.notes.map((n) => ({
      id: uid(),
      pitch: clamp(n.midi, 0, 127),
      velocity: clamp(n.velocity, 0, 1),
      start: n.ticks / ppq - start,
      duration: Math.max(1, n.durationTicks) / ppq,
    }))
    const end = notes.reduce((value, n) => Math.max(value, n.start + n.duration), 0)
    const duration = Math.min(32768, grid.ceil(start + end)) - start
    track.clips = [{ id: uid(), name: track.name, start, duration, notes }]
    return track
  })
  return {
    tracks,
    bpm,
    beats,
    beatUnit,
    chords: chords.length ? chords : undefined,
    tempos: points.length ? points : undefined,
    meters: meters.length ? meters : undefined,
    markers: markers.length ? markers : undefined,
  }
}

// A standalone recording isn't a project edit. Keep the wheel/expression
// points the recorder received even if a song would reject the automation
// splice at the end of a long take. Do not copy existing clips or automation into the standalone file.
export function exportMidiTake(project: Project, source: Track, clip: Clip, moves: Performance) {
  return exportMidiParts(project, [{ source, clip, moves }])
}

export function exportMidiParts(project: Project, parts: import('./midiTake').MidiPart[]) {
  const tracks = parts.map(({ source, clip, moves }) => recoveryTrack(source, clip, moves))
  return exportMidi({ ...project, name: parts[0].clip.name, tracks, markers: [], chords: [] })
}

function recoveryTrack(source: Track, clip: Clip, moves: Performance) {
  const ppq = new Midi().header.ppq
  const captured = (param: 'bend' | 'volume') => {
    const points = moves
      .get(param)
      ?.filter((p) => p.beat >= clip.start - 0.001 && p.beat < clip.start + clip.duration)
    if (!points?.length) return
    // Forma interpolates between events on import. Hold the neutral value
    // until one MIDI tick before the first move, not just at the song origin.
    const first = Math.round(points[0].beat * ppq)
    if (first > 0) points.unshift({ beat: (first - 1) / ppq, value: param === 'bend' ? 0.5 : 1 })
    return points
  }
  const track: Track = {
    ...source,
    clips: [clip],
    automation: captured('volume'),
    curves: { bend: captured('bend') },
  }
  return track
}

export function exportMidi(project: Project): Blob {
  const midi = new Midi()
  midi.name = project.name
  const ppq = midi.header.ppq
  const c = timing(project),
    bars = meter(project)
  const ticks = [
    0,
    ...new Set(
      c
        .samples(0, Infinity, 2, maxTempoPoints)
        .map((x) => Math.round(x * ppq))
        .filter((n) => n > 0),
    ),
  ]
  // MIDI stores constant tempo events. Average the seconds per tick over
  // each small ramp interval so later cuts keep their absolute timing.
  midi.header.tempos = ticks.map((tick, k) => {
    const a = tick / ppq,
      b = ticks[k + 1] / ppq
    const bpm = Number.isFinite(b) ? (60 * (b - a)) / c.span(a, b) : c.tempo(a)
    return { ticks: tick, bpm: clamp(bpm, 20, 400) }
  })
  midi.header.timeSignatures = bars.bars.map((m) => ({
    ticks: Math.round(m.beat * ppq),
    timeSignature: [m.beats, m.unit],
  }))
  midi.header.meta = (project.markers || []).map((m) => ({
    ticks: Math.round(m.beat * ppq),
    type: 'marker',
    text: m.name,
  }))
  for (const c of project.chords || [])
    midi.header.meta.push({
      ticks: Math.round(c.beat * ppq),
      type: 'text',
      text: 'Forma chord ' + chordName(c, project.key) + ' ' + Math.max(1, Math.round(c.duration * ppq)),
    })
  midi.header.update()
  let channel = 0
  for (const track of project.tracks) {
    if (track.instrument === 'audio') continue
    const part = midi.addTrack()
    part.name = track.name
    part.channel = track.instrument === 'drums' ? 9 : channel
    if (track.instrument !== 'drums') channel = channel === 8 ? 10 : (channel + 1) % 16
    part.instrument.number = gmProgram(track.program ?? programs[track.instrument])
    part.addCC({ ticks: 0, number: 7, value: Math.round(track.volume * 127) / 127 })
    part.addCC({ ticks: 0, number: 10, value: Math.round((track.pan + 1) * 63.5) / 127 })
    // Tone MIDI's decoder returns normalised bends but its encoder forwards
    // signed 14-bit values directly to midi-file.
    for (const point of track.curves?.bend || []) {
      part.addPitchBend({
        ticks: Math.round(point.beat * ppq),
        value: clamp(Math.round((point.value - 0.5) * 16384), -8192, 8191),
      })
    }
    for (const point of track.automation ?? []) {
      part.addCC({
        ticks: Math.round(point.beat * ppq),
        number: 11,
        value: Math.round(clamp(point.value, 0, 1) * 127) / 127,
      })
    }
    for (const clip of track.clips.flatMap((c) => unroll(c, project.bpm))) {
      if (clip.muted || clip.audio) continue
      for (const n of clip.notes) {
        const velocity = n.velocity * (clip.gain ?? 1)
        if (n.start >= clip.duration || velocity <= 0) continue
        const ticks = Math.round((clip.start + n.start) * ppq)
        const stop = clip.start + Math.min(clip.duration, n.start + n.duration)
        part.addNote({
          midi: n.pitch,
          velocity: clamp(Math.round(velocity * 127), 1, 127) / 127,
          ticks,
          durationTicks: Math.max(1, Math.round(stop * ppq) - ticks),
        })
      }
    }
    if (!hasPerformance(part)) midi.tracks.pop()
  }
  if (!midi.tracks.length)
    throw new Error('Add MIDI notes, pitch bends or expression before exporting a MIDI file.')
  // Several kits share channel 10, and melodic channels wrap around.
  // A standalone performance must not drive those other parts on reimport.
  // Isolate just those collisions with the standard MIDI Port meta event.
  const data = midi.toArray()
  const played = new Set(midi.tracks.filter((t) => t.notes.length).map((t) => t.channel))
  const isolated = midi.tracks.flatMap((t, i) => (!t.notes.length && played.has(t.channel) ? [i] : []))
  if (isolated.length) {
    const file = parseMidi(data)
    // Tone's format-1 writer prepends the tempo track.
    for (const i of isolated)
      file.tracks[i + 1].unshift({ type: 'portPrefix', meta: true, port: 1, deltaTime: 0 })
    return new Blob([Uint8Array.from(writeMidi(file))], { type: 'audio/midi' })
  }
  return new Blob([new Uint8Array(data)], { type: 'audio/midi' })
}

export async function connectMidi(
  onNote: (pitch: number, velocity: number) => void,
  onDevices: (names: string[]) => void,
  rig?: Controller,
): Promise<() => void> {
  if (!navigator.requestMIDIAccess) {
    throw new Error('For MIDI, open the studio in Chrome or Edge over HTTPS or localhost.')
  }
  const access = await navigator.requestMIDIAccess()
  const inputs = new Map<MIDIInput, () => void>()
  const playing = new Map<number, number>()

  function attach(input: MIDIInput) {
    // Each input and channel has its own sustain pedal and held keys.
    const channels = Array.from({ length: 16 }, () => ({
      sustain: false,
      sounding: new Set<number>(),
      deferred: new Set<number>(),
    }))
    function release(channel: (typeof channels)[number], pitch: number) {
      channel.deferred.delete(pitch)
      if (!channel.sounding.delete(pitch)) return
      const count = (playing.get(pitch) ?? 1) - 1
      if (count > 0) playing.set(pitch, count)
      else {
        playing.delete(pitch)
        onNote(pitch, 0)
      }
    }
    function allOff(channel: (typeof channels)[number]) {
      channel.sustain = false
      channel.sounding.forEach((pitch) => release(channel, pitch))
    }
    function message(event: MIDIMessageEvent) {
      if (!event.data || event.data.length < 3) return
      const [status, key, velocity] = event.data
      const channel = channels[status & 15]
      const command = status >> 4
      const source = { device: portName(input), channel: (status & 15) + 1 }
      if (command === 14) {
        rig?.receive({ ...source, cc: pitchWheel, raw: (velocity << 7) | key })
        return
      }
      if (command === 11 && key !== 64 && key < 120) {
        rig?.receive({ ...source, cc: key, raw: velocity })
        return
      }
      if (command === 9 && velocity) {
        if (rig && !rig.matches(source)) return
        release(channel, key)
        channel.sounding.add(key)
        playing.set(key, (playing.get(key) ?? 0) + 1)
        onNote(key, velocity / 127)
      } else if (command === 8 || command === 9) {
        if (channel.sustain) channel.deferred.add(key)
        else release(channel, key)
      } else if (command === 11 && key === 64) {
        if (velocity >= 64 && rig && !rig.matches(source)) return
        channel.sustain = velocity >= 64
        if (!channel.sustain) channel.deferred.forEach((pitch) => release(channel, pitch))
      } else if (command === 11 && (key === 120 || key === 123)) {
        allOff(channel)
      }
    }
    input.addEventListener('midimessage', message)
    return () => {
      input.removeEventListener('midimessage', message)
      channels.forEach(allOff)
    }
  }

  function refresh() {
    const active = [...access.inputs.values()].filter((input) => input.state === 'connected')
    for (const [input, detach] of inputs) {
      if (!active.includes(input)) {
        detach()
        inputs.delete(input)
      }
    }
    for (const input of active) {
      if (!inputs.has(input)) inputs.set(input, attach(input))
    }
    rig?.ports(active.map((input) => ({ id: portName(input), name: input.name || 'MIDI keyboard' })))
    onDevices(active.map((input) => input.name || 'MIDI keyboard'))
  }
  refresh()
  access.addEventListener('statechange', refresh)
  return () => {
    access.removeEventListener('statechange', refresh)
    inputs.forEach((detach) => detach())
    inputs.clear()
    rig?.ports([])
  }
}
