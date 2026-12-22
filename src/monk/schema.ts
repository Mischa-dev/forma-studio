import { z } from 'zod'
import type { Track } from '../model'

// The song stores the whole voice. The mouth shape and vibrato depth live in
// the track's macroX and macroY, so they can be automated, ridden and mapped
// to a MIDI knob like any other lane.
const unit = z.number().min(0).max(1)
const seconds = z.number().min(0).max(30)
export const monkSchema = z.object({
  name: z.string().trim().min(1).max(80),
  // The original sings an octave below the written note. Zero keeps that.
  octave: z.int().min(-1).max(2),
  size: unit,
  glide: unit,
  breath: unit,
  vibratoRate: unit,
  voices: z.int().min(1).max(10),
  detune: z.number().min(0).max(50),
  variety: unit,
  width: unit,
  echo: unit,
  echoTime: unit,
  level: unit,
})
export type Monk = z.infer<typeof monkSchema>
export const voiceSchema = z.object({
  monk: monkSchema,
  macroX: unit,
  macroY: unit,
  attack: seconds,
  decay: seconds,
  sustain: unit,
  release: seconds,
})
export type VoicePreset = z.infer<typeof voiceSchema>
export type Config = Pick<Track, 'attack' | 'decay' | 'sustain' | 'release' | 'detune'> & { monk: Monk }

export const vowels = ['Oo', 'Oh', 'Ah', 'Ay', 'Ee'] as const
export const vowelAt = (v: number) => vowels[Math.round(Math.min(1, Math.max(0, v)) * 4)]

export const singing = (t: Track) =>
  t.monk && t.instrument !== 'audio' && t.instrument !== 'drums' && !t.sampler && t.program === undefined
    ? t.monk
    : undefined
export function settings(t: Track): Config {
  const { attack, decay, sustain, release, detune } = t
  return { monk: t.monk!, attack, decay, sustain, release, detune }
}
export function voicePreset(t: Track): VoicePreset {
  const { attack, decay, sustain, release } = t
  return { monk: t.monk!, macroX: t.macroX ?? 0, macroY: t.macroY ?? 0, attack, decay, sustain, release }
}
export function monkPatch(t: Track, p: VoicePreset): Partial<Track> {
  return {
    instrument: ['bass', 'lead', 'pad', 'pluck'].includes(t.instrument) ? t.instrument : 'lead',
    ...(!singing(t) ? { cutoff: 19000, resonance: 0.02, detune: 0, drive: 0 } : {}),
    ...structuredClone(p),
    orbit: undefined,
    plugin: undefined,
    program: undefined,
    sampler: undefined,
    zones: undefined,
    articulation: undefined,
    mapping: undefined,
    pads: undefined,
    kitName: undefined,
  }
}
