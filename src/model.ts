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
  mode: 'classic' | 'one-shot' | 'loop' | 'slice'
  root: number
  from: number
  to: number
  reverse: boolean
  cuts: number[]
}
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
  notes: Note[]
  audio?: string // local /loops/..wav or data URL
  offset?: number // seconds into audio
  tuning?: Tuning
  origin?: string
  pitch?: number
  sourceBpm?: number
  peaks?: number[] // normalized positive peaks
  muted?: boolean
  gain?: number
  reverse?: boolean
  fadeIn?: number
  fadeOut?: number // fades in beats
}
export interface Track {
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
  automation?: { beat: number; value: number }[] // volume multipliers
}
export interface Project {
  name: string
  bpm: number
  key: string
  beats: number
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
}
export const uid = () => Math.random().toString(36).slice(2, 12)
export const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))
export const noteName = (pitch: number) =>
  ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][pitch % 12] + (Math.floor(pitch / 12) - 1)
export const endBeat = (p: Project) =>
  Math.max(p.beats * 8, ...p.tracks.flatMap((t) => t.clips.map((c) => c.start + c.duration)))
// All times are in quarter-note beats unless noted. Pitch = MIDI 0-127. Velocity, volume, master, gain (default 1), sustain, delay, drive, reverb, resonance 0..1, pan -1..1, detune -50..50 cents. ADSR times in seconds. Cutoff 80..20000 Hz. Project key e.g. F# minor.
