import { timing, meter } from './conductor'
import type { Fx } from './fx'
import type { Tuning } from './tuning'
export interface SampleSource {
  audio: string
  name: string
  offset: number
  length: number
  peaks: number[]
  origin?: string
}
export interface SampleSettings {
  mode: 'classic' | 'one-shot' | 'loop' | 'slice' | 'granular'
  grainMs?: number
  scatter?: number
  scan?: number
  root: number
  from: number
  to: number
  reverse: boolean
  cuts: number[]
}
export type BeatUnit = 2 | 4 | 8 | 16
export type TempoPoint = { id: string; beat: number; bpm: number; ramp?: boolean; arrival?: number }
export type MeterPoint = { id: string; beat: number; beats: number; unit: BeatUnit }
export interface Marker {
  id: string
  beat: number
  name: string
  color: string
}
export type Instrument = 'lead' | 'bass' | 'pad' | 'pluck' | 'drums' | 'piano' | 'guitar' | 'audio'
export type Wave = 'sine' | 'sawtooth' | 'square' | 'triangle'
export interface Note {
  id: string
  pitch: number
  start: number
  duration: number
  velocity: number
}
export interface Clip {
  id: string
  name: string
  start: number
  duration: number
  loop?: number // beats in one pass, when the region repeats it up to its duration
  notes: Note[]
  player?: import('./players/model').Player // a session player writes these notes
  head?: Note[] // notes trimmed off the start. Their `start` counts back from the region's edge
  audio?: string // local /loops/..wav or data URL
  offset?: number // seconds into audio
  repair?: import('./repair/model').Repair[]
  tuning?: Tuning
  origin?: string
  pitch?: number
  sourceBpm?: number
  sourceTempos?: TempoPoint[] // tempo changes during this recorded region
  peaks?: number[] // normalized positive peaks
  muted?: boolean
  gain?: number
  reverse?: boolean
  fadeIn?: number
  fadeOut?: number // fades in beats
}
export type AutomationPoint = { beat: number; value: number }
export const targets = [
  'pan',
  'cutoff',
  'resonance',
  'drive',
  'reverb',
  'delay',
  'eqLow',
  'eqMid',
  'eqHigh',
  'eqFreq',
  'bend',
  'macroX',
  'macroY',
] as const
export type CurveParam = (typeof targets)[number]
export type Parameter = 'volume' | CurveParam
export const bandTypes = [
  'highpass',
  'lowshelf',
  'peaking',
  'highshelf',
  'lowpass',
  'notch',
  'bandpass',
] as const
export type Band = {
  id: string
  type: (typeof bandTypes)[number]
  freq: number
  gain: number
  q: number
  off: boolean
}
export type Duck = {
  source: string
  threshold: number
  ratio: number
  attack: number
  release: number
  depth: number
  off: boolean
}
export type Send = { id: string; level: number; pre: boolean }
export type Bus = {
  id: string
  kind: 'group' | 'aux'
  color: string
  name: string
  volume: number
  pan: number
  mute: boolean
  solo: boolean
  eq?: Band[]
  eqOff?: boolean
  fx?: Fx[]
}
export interface DrumPad {
  id: string
  sample?: SampleSource
  tune: number
  level: number
  pan: number
  decay: number
  from: number
  to: number
  reverse: boolean
  choke: number
  mute: boolean
  solo: boolean
}
/** Tracks shown under one header. `closed` hides them. With a `bus` they are
 * also mixed together there, and the bus holds the level, mute and solo. */
export interface Folder {
  id: string
  name: string
  color: string
  closed?: boolean
  volume: number
  mute: boolean
  solo: boolean
  bus?: string
}
export interface Track {
  folder?: string
  /** Play a recording of this track to save computing power. */
  frozen?: boolean
  orbit?: import('./orbit/schema').Patch
  monk?: import('./monk/schema').Monk
  plugin?: import('./plugins/schema').Plugin
  macroX?: number
  macroY?: number
  pads?: DrumPad[]
  kitName?: string
  output?: string
  sends?: Send[]
  duck?: Duck
  eq?: Band[]
  eqOff?: boolean
  id: string
  name: string
  instrument: Instrument
  color: string
  clips: Clip[]
  volume: number
  pan: number
  mute: boolean
  solo: boolean
  program?: number
  sampler?: SampleSource
  zones?: import('./performanceMap').Zone[]
  articulation?: string
  midiFx?: import('./performanceMap').MidiFx
  mapping?: SampleSettings
  fx?: Fx[]
  wave: Wave
  attack: number
  decay: number
  sustain: number
  release: number
  cutoff: number
  resonance: number
  detune: number
  reverb: number
  delay: number
  drive: number
  eqLow?: number
  eqMid?: number
  eqHigh?: number
  eqFreq?: number // ±12 dB, mid frequency in Hz
  automation?: AutomationPoint[] // volume multipliers
  curves?: Partial<Record<CurveParam, AutomationPoint[]>> // normalized 0…1
}
export type VideoRef = { id: string; version: number }
export type PictureLink = { id: string; start: number; duration: number; fps: number; video?: VideoRef }
// Each scene references regions on the same track. An omitted track is a stop.
// A hold slot lets the previous region continue through a scene change.
export type Slot = { id: string; clip?: string; mode?: 'hold' | 'once' }
export type Scene = {
  id: string
  name: string
  color: string
  bars: number
  slots: Slot[]
  follow?: 'next' | 'first' | 'stop' | 'jump'
  target?: string
}
export interface Project {
  scripts?: import('./code/script').Script[]
  scenes?: Scene[]
  masterMode?: 'studio' | 'clean'
  buses?: Bus[]
  folders?: Folder[]
  eq?: Band[]
  eqOff?: boolean
  picture?: PictureLink // Timing and opaque IDs. Each device keeps its own footage.
  name: string
  bpm: number
  key: string
  beats: number
  beatUnit?: BeatUnit
  tempos?: TempoPoint[]
  meters?: MeterPoint[]
  chords?: import('./chords').Chord[]
  tracks: Track[]
  master: number
  fx?: Fx[]
  markers?: Marker[]
  loopStart: number
  loopEnd: number
}
export interface Selection {
  trackId: string
  clipId?: string
  also?: { trackId: string; clipId: string }[]
}
export const uid = () => Math.random().toString(36).slice(2, 12)
export const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))
export const noteName = (pitch: number) =>
  ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][pitch % 12] + (Math.floor(pitch / 12) - 1)
export const endBeat = (p: Project) =>
  Math.max(
    meter(p).start(8),
    p.picture ? Math.min(32768, timing(p).beat(p.picture.start + p.picture.duration)) : 0,
    ...p.tracks.flatMap((t) => t.clips.map((c) => c.start + c.duration)),
  )
// All times are in quarter-note beats unless noted. Pitch = MIDI 0-127. Velocity, volume, master, gain (default 1), sustain, delay, drive, reverb, resonance 0..1, pan -1..1, detune -50..50 cents. ADSR times in seconds. Cutoff 80..20000 Hz. Project key e.g. F# minor.
