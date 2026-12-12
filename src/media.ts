import * as Tone from '@tonejs/midi'
import { clamp, uid, type Clip, type Instrument, type Project, type Track } from './model'
import { makeTrack } from './music'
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
    clips: track.clips.map(store),
  }))
  function store<T extends { audio?: string }>(clip: T): T {
    if (!clip.audio?.startsWith('data:')) return clip
    if (!samples.has(clip.audio)) {
      bytes += clip.audio.length
      if (bytes > LOCAL_LIMIT) throw new Error('This project exceeds the 200 MB local file limit.')
      samples.set(clip.audio, samples.size)
    }
    return { ...clip, audio: 'sample:' + samples.get(clip.audio) }
  }
  const document = { ...project, tracks, samples: [...samples.keys()] }
  const file = new Blob([JSON.stringify(document)], { type: 'application/json' })
  if (file.size > LOCAL_LIMIT) throw new Error('This project exceeds the 200 MB local file limit.')
  return file
}

export function readProject(json: string): Project {
  if (json.length > LOCAL_LIMIT) throw new Error('This project exceeds the 200 MB local file limit.')
  let value
  try {
    value = JSON.parse(json)
  } catch {
    throw new Error('Choose a valid Forma project file.')
  }
  if (Array.isArray(value?.samples) && Array.isArray(value.tracks)) {
    for (const track of value.tracks) {
      if (!Array.isArray(track?.clips)) continue
      for (const clip of track.sampler ? [...track.clips, track.sampler] : track.clips) {
        if (typeof clip?.audio !== 'string' || !/^sample:\d+$/.test(clip.audio)) continue
        const source = value.samples[Number(clip.audio.slice(7))]
        if (typeof source !== 'string') throw new Error('Missing audio in this project file.')
        clip.audio = source
      }
    }
  }
  // The file limit applies before expanding shared references. Online rooms
  // independently limit metadata and the total bytes of distinct recordings.
  return validateProject(value, Infinity)
}

// Use the peak of either channel so even a hard-panned recording is visible.
function getPeaks(buffer: AudioBuffer) {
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

export async function importAudio(file: Blob, name: string, bpm: number, start: number): Promise<Clip> {
  if (!file.size) throw new Error('No audio was captured. Try a longer recording.')
  if (file.size > LOCAL_LIMIT * 0.72) throw new Error('Choose an audio file under 144 MB.')
  const data = await file.arrayBuffer()
  const decoder = new OfflineAudioContext(2, 1, 44100)
  const buffer = await decoder.decodeAudioData(data).catch(() => {
    throw new Error('This browser could not decode the audio. Try a WAV or MP3 file.')
  })
  if (!buffer.duration || !buffer.length) throw new Error('This audio is empty.')
  const duration = (buffer.duration * bpm) / 60
  if (duration > 32768) throw new Error('This recording is too long. Split it into smaller parts.')
  return {
    id: uid(),
    name:
      name
        .replace(/\.(wav|wave|mp3|aac|flac|oga|ogg|m4a|mp4|webm|aiff?|opus)$/i, '')
        .trim()
        .slice(0, 128) || 'Recording',
    sourceBpm: bpm,
    start,
    duration,
    notes: [],
    peaks: getPeaks(buffer),
    audio: await asDataUrl(file),
  }
}

export async function startMic() {
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
    throw new Error('Microphone recording requires HTTPS or localhost and a supported browser.')
  }
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  })
  const release = () => stream.getTracks().forEach((track) => track.stop())
  try {
    const recorder = new MediaRecorder(stream, { audioBitsPerSecond: 192000 })
    const chunks: Blob[] = []
    let canceled = false
    const result = new Promise<Blob | Error>((resolve) => {
      recorder.ondataavailable = (event) => {
        if (event.data.size && !canceled) chunks.push(event.data)
      }
      recorder.onerror = () => {
        release()
        resolve(new Error('Recording failed. Check the microphone connection.'))
      }
      recorder.onstop = () => {
        release()
        const blob = new Blob(chunks, { type: recorder.mimeType || chunks[0]?.type })
        resolve(blob.size ? blob : new Error('No audio captured. Try another take.'))
      }
    })
    let started = false
    const close = () => {
      if (recorder.state !== 'inactive') recorder.stop()
      release()
    }
    return {
      start() {
        if (!canceled && !started) {
          recorder.start(1000)
          started = true
        }
      },
      async stop(): Promise<Blob> {
        if (!started) {
          release()
          throw new Error('Recording stopped during count-in.')
        }
        close()
        const data = await result
        if (data instanceof Error) throw data
        return data
      },
      cancel() {
        canceled = true
        chunks.length = 0
        close()
      },
    }
  } catch (error) {
    release()
    throw error
  }
}

// General MIDI program numbers are zero-indexed, percussion uses channel ten.
const programs = { lead: 81, pad: 89, bass: 38, piano: 0, guitar: 24, pluck: 12, drums: 0 }
function instrumentFor(track: Tone.Track): Instrument {
  if (track.instrument.percussion) return 'drums'
  const family = Math.floor(track.instrument.number / 8)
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

export async function importMidi(file: Blob): Promise<{ tracks: Track[]; bpm?: number; beats?: number }> {
  if (file.size > 4 * 1024 * 1024) throw new Error('Choose a MIDI file under 4 MB.')
  const bytes = await file.arrayBuffer()
  let midi: Tone.Midi
  try {
    midi = new Midi(bytes)
  } catch {
    throw new Error('Choose a valid MIDI file (.mid or .midi).')
  }
  const { ppq, timeSignatures, tempos } = midi.header
  if (!ppq) throw new Error('MIDI files need a musical timebase (ticks per beat).')
  const bpm = tempos[0] && clamp(Math.round(tempos[0].bpm * 100) / 100, 20, 400)
  const [numerator, denominator] = timeSignatures[0]?.timeSignature ?? []
  const quarters = (numerator * 4) / denominator
  const beats = Number.isInteger(quarters) && quarters > 0 && quarters <= 16 ? quarters : undefined
  const bar = beats ?? 4
  const parts = midi.tracks.filter((t) => t.notes.length)
  if (!parts.length) throw new Error('No playable notes found in this MIDI file.')
  if (parts.length > 128 || parts.reduce((count, t) => count + t.notes.length, 0) > 250000) {
    throw new Error('Too many tracks or notes. Try a smaller MIDI file.')
  }
  const tracks = parts.map((part, index) => {
    applySustain(part)
    if (part.notes.length > 32768 || part.durationTicks / ppq > 32768) {
      throw new Error('This MIDI part is too long. Split it into smaller sections.')
    }
    const track = makeTrack(instrumentFor(part), index)
    if (!part.instrument.percussion) track.program = part.instrument.number
    track.name = part.name.trim().slice(0, 128) || track.name
    const volume = part.controlChanges[7]?.[0]
    const pan = part.controlChanges[10]?.[0]
    if (volume?.ticks === 0) track.volume = clamp(volume.value, 0, 1)
    if (pan?.ticks === 0) track.pan = clamp((pan.value * 127 - 64) / 63, -1, 1)
    const expression = part.controlChanges[11]
    if (expression?.length) {
      const points = expression.map((cc) => ({ beat: cc.ticks / ppq, value: clamp(cc.value, 0, 1) }))
      if (points[0].beat > 0) points.unshift({ beat: 0, value: 1 })
      if (points.length > 16384 || points.at(-1)!.beat > 32768) {
        throw new Error('Too many MIDI expression events. Try a shorter section.')
      }
      track.automation = points
    }
    // Keep leading rests, without creating a clip spanning all the empty bars.
    const start = Math.floor(part.notes[0].ticks / ppq / bar) * bar
    const notes = part.notes.map((n) => ({
      id: uid(),
      pitch: clamp(n.midi, 0, 127),
      velocity: clamp(n.velocity, 0, 1),
      start: n.ticks / ppq - start,
      duration: Math.max(1, n.durationTicks) / ppq,
    }))
    const end = notes.reduce((value, n) => Math.max(value, n.start + n.duration), 0)
    const duration = Math.ceil((end - 1e-9) / bar) * bar
    track.clips = [{ id: uid(), name: track.name, start, duration, notes }]
    return track
  })
  return { tracks, bpm, beats }
}

export function exportMidi(project: Project): Blob {
  const midi = new Midi()
  midi.name = project.name
  midi.header.setTempo(project.bpm)
  midi.header.timeSignatures.push({ ticks: 0, timeSignature: [project.beats, 4] })
  midi.header.update()
  const ppq = midi.header.ppq
  let channel = 0
  for (const track of project.tracks) {
    if (track.instrument === 'audio') continue
    const part = midi.addTrack()
    part.name = track.name
    part.channel = track.instrument === 'drums' ? 9 : channel
    if (track.instrument !== 'drums') channel = channel === 8 ? 10 : (channel + 1) % 16
    part.instrument.number = track.program ?? programs[track.instrument]
    part.addCC({ ticks: 0, number: 7, value: Math.round(track.volume * 127) / 127 })
    part.addCC({ ticks: 0, number: 10, value: Math.round((track.pan + 1) * 63.5) / 127 })
    for (const point of track.automation ?? []) {
      part.addCC({
        ticks: Math.round(point.beat * ppq),
        number: 11,
        value: Math.round(clamp(point.value, 0, 1) * 127) / 127,
      })
    }
    for (const clip of track.clips) {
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
    if (!part.notes.length) midi.tracks.pop()
  }
  if (!midi.tracks.length) throw new Error('Add MIDI notes before exporting a MIDI file.')
  return new Blob([new Uint8Array(midi.toArray())], { type: 'audio/midi' })
}

export async function connectMidi(
  onNote: (pitch: number, velocity: number) => void,
  onDevices: (names: string[]) => void,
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
      if (command === 9 && velocity) {
        release(channel, key)
        channel.sounding.add(key)
        playing.set(key, (playing.get(key) ?? 0) + 1)
        onNote(key, velocity / 127)
      } else if (command === 8 || command === 9) {
        if (channel.sustain) channel.deferred.add(key)
        else release(channel, key)
      } else if (command === 11 && key === 64) {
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
    onDevices(active.map((input) => input.name || 'MIDI keyboard'))
  }
  refresh()
  access.addEventListener('statechange', refresh)
  return () => {
    access.removeEventListener('statechange', refresh)
    inputs.forEach((detach) => detach())
    inputs.clear()
  }
}
