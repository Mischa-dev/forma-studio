import { z } from 'zod'
import type { Track } from '../model'

// A song stores every patch in full. Wave data is one normalized cycle, never
// a sample URL, a preset-library pointer or a dependency on another account.
const unit = z.number().min(0).max(1)
const signed = z.number().min(-1).max(1)
const seconds = z.number().min(0).max(30)
export const shapes = [
  'Sine',
  'Triangle',
  'Saw',
  'Square',
  'Pulse',
  'Fold',
  'Glass',
  'Reed',
  'Organ',
  'Vowel',
  'Wire',
  'Chime',
  'Custom',
] as const
export const filters = ['Low-pass', 'Band-pass', 'High-pass', 'Notch', 'Bypass'] as const
export const lfoShapes = ['Sine', 'Triangle', 'Ramp up', 'Ramp down', 'Square', 'Random', 'Steps'] as const
export const divisions = {
  '1/64': 1 / 16,
  '1/32': 1 / 8,
  '1/16T': 1 / 6,
  '1/16': 1 / 4,
  '1/8T': 1 / 3,
  '1/8': 1 / 2,
  '1/8D': 0.75,
  '1/4': 1,
  '1/4D': 1.5,
  '1/2': 2,
  '1/1': 4,
  '2/1': 8,
  '4/1': 16,
  '8/1': 32,
  Free: 0,
} as const
export const inputs = [
  'Macro X',
  'Macro Y',
  'Envelope',
  'LFO 1',
  'LFO 2',
  'Velocity',
  'Key',
  'Random',
] as const
export const outputs = [
  'Morph',
  'Pitch',
  'Cutoff',
  'Resonance',
  'FM',
  'Fine B',
  'Spread',
  'Width',
  'Pan',
  'Level',
  'Noise',
  'Sub',
  'Drive',
] as const
export const cycles = 128
const wave = z.object({
  shape: z.enum(shapes),
  tune: z.int().min(-36).max(36),
  fine: z.number().min(-100).max(100),
  phase: unit,
  cycle: z.array(signed).length(cycles).optional(),
})
const adsr = { attack: seconds, decay: seconds, sustain: unit, release: seconds }
const lfo = z.object({
  shape: z.enum(lfoShapes),
  cycle: z.enum(Object.keys(divisions) as [keyof typeof divisions, ...(keyof typeof divisions)[]]),
  hz: z.number().min(0.01).max(40),
  phase: unit,
  delay: z.number().min(0).max(6),
  steps: z.array(signed).length(16),
})
const mod = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,96}$/),
  source: z.enum(inputs),
  target: z.enum(outputs),
  amount: signed,
  off: z.boolean(),
})
export const orbitSchema = z.object({
  name: z.string().trim().min(1).max(80),
  a: wave,
  b: wave,
  morph: unit,
  unison: z.int().min(1).max(7),
  spread: unit,
  width: unit,
  random: unit,
  sub: unit,
  noise: unit,
  fm: unit,
  ratio: z.number().min(0.125).max(16),
  drive: unit,
  level: unit,
  filter: z.enum(filters),
  hz: z.number().min(20).max(20000),
  resonance: unit,
  depth: signed,
  key: unit,
  env: z.object(adsr),
  poly: z.int().min(1).max(24),
  glide: z.number().min(0).max(2),
  velocity: unit,
  xName: z.string().max(24),
  yName: z.string().max(24),
  lfo1: lfo,
  lfo2: lfo,
  mods: z
    .array(mod)
    .max(16)
    .refine((rows) => new Set(rows.map((row) => row.id)).size === rows.length),
})
export const presetSchema = z.object({
  version: z.literal(1),
  orbit: orbitSchema,
  macroX: unit,
  macroY: unit,
  ...adsr,
})
export type Patch = z.infer<typeof orbitSchema>
export type Preset = z.infer<typeof presetSchema>
export type Wave = Patch['a']
export type LFO = Patch['lfo1']
export type Route = Patch['mods'][number]
export type Envelope = Patch['env']
export type Config = { orbit: Patch; detune: number } & Envelope
export const active = (t: Track) =>
  t.orbit &&
  !t.monk &&
  t.instrument !== 'audio' &&
  t.instrument !== 'drums' &&
  !t.sampler &&
  t.program === undefined
    ? t.orbit
    : undefined
export function settings(t: Track): Config {
  const { attack, decay, sustain, release, detune } = t
  return { orbit: t.orbit!, attack, decay, sustain, release, detune }
}
export function preset(t: Track): Preset {
  return {
    version: 1,
    orbit: t.orbit!,
    attack: t.attack,
    decay: t.decay,
    sustain: t.sustain,
    release: t.release,
    macroX: t.macroX ?? 0,
    macroY: t.macroY ?? 0,
  }
}
export function presetPatch(p: Preset) {
  const { version, ...data } = p
  return data
}
export function synthPatch(t: Track, p: Preset): Partial<Track> {
  return {
    instrument: ['bass', 'lead', 'pad', 'pluck'].includes(t.instrument) ? t.instrument : 'lead',
    ...(!active(t) ? { cutoff: 19000, resonance: 0.02 } : {}),
    ...presetPatch(p),
    monk: undefined,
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
