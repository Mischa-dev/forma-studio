import { z } from 'zod'
import {
  active,
  orbitSchema,
  preset,
  presetSchema,
  synthPatch,
  inputs,
  outputs,
  cycles,
  type Wave,
} from '../orbit/schema'
import { factory, init, modulate } from '../orbit/presets'
import type { Track, SampleSource } from '../model'
const unit = z.number().min(0).max(1)
const signed = z.number().min(-1).max(1)
const oscillator = orbitSchema.shape.a
  .partial()
  .strict()
  .extend({ harmonics: z.array(signed).min(1).max(64).optional() })
export const designSchema = orbitSchema
  .omit({ a: true, b: true, lfo1: true, lfo2: true, env: true, mods: true })
  .partial()
  .strict()
  .extend({
    base: z.string().min(1).max(80).optional(),
    a: oscillator.optional(),
    b: oscillator.optional(),
    lfo1: orbitSchema.shape.lfo1.partial().strict().optional(),
    lfo2: orbitSchema.shape.lfo2.partial().strict().optional(),
    env: orbitSchema.shape.env.partial().strict().optional(),
    amp: orbitSchema.shape.env.partial().strict().optional(),
    routes: z
      .array(z.tuple([z.enum(inputs), z.enum(outputs), signed]))
      .max(16)
      .optional(),
    macroX: unit.optional(),
    macroY: unit.optional(),
  })
export function harmonicCycle(coefficients: number[]) {
  const values = Array.from({ length: cycles }, (_, i) =>
    coefficients.reduce((v, n, k) => v + n * Math.sin((2 * Math.PI * (k + 1) * i) / cycles), 0),
  )
  const peak = Math.max(...values.map(Math.abs))
  if (peak < 1e-6) throw Error('Supply at least one audible harmonic.')
  return values.map((v) => v / peak)
}
function wave(original: Wave, design?: z.infer<typeof oscillator>): Wave {
  if (!design) return original
  const { harmonics, ...fields } = design
  const w = { ...original, ...fields }
  if (harmonics || fields.cycle) {
    w.shape = 'Custom'
    w.cycle = harmonics ? harmonicCycle(harmonics) : fields.cycle
  }
  if (w.shape === 'Custom' && !w.cycle) throw Error('A custom wave needs harmonics or 128 sample values.')
  return w
}
export function designSynth(track: Track, design: z.input<typeof designSchema>) {
  if (track.instrument === 'audio' || track.instrument === 'drums' || track.sampler)
    throw Error('Select a melodic MIDI track or create one before designing its sound.')
  const { base, a, b, lfo1, lfo2, env, amp, routes, macroX, macroY, ...config } = designSchema.parse(design)
  const src = base
    ? base === 'Init'
      ? init
      : factory.find((x) => x.preset.orbit.name === base)?.preset
    : active(track)
      ? preset(track)
      : init
  if (!src) throw Error('Unknown Orbit preset. Search the synth library first.')
  const p = src.orbit
  return synthPatch(
    track,
    presetSchema.parse({
      ...src,
      ...amp,
      macroX: macroX ?? src.macroX,
      macroY: macroY ?? src.macroY,
      orbit: {
        ...p,
        ...config,
        a: wave(p.a, a),
        b: wave(p.b, b),
        env: { ...p.env, ...env },
        lfo1: { ...p.lfo1, ...lfo1 },
        lfo2: { ...p.lfo2, ...lfo2 },
        mods: routes ? modulate(...routes) : p.mods,
      },
    }),
  )
}
export const sampleInstrument = z.strictObject({
  id: z.string().min(1).max(130),
  root: z.int().min(0).max(127).optional(),
  mode: z.enum(['classic', 'loop', 'one-shot', 'granular']).optional(),
  grainMs: z.number().min(12).max(300).optional(),
  scatter: unit.optional(),
  scan: signed.optional(),
  from: unit.optional(),
  to: unit.optional(),
  reverse: z.boolean().optional(),
})
export function patchSample(t: Track, sampler: SampleSource, settings: z.infer<typeof sampleInstrument>) {
  if (t.instrument === 'audio' || t.instrument === 'drums')
    throw Error('Choose a melodic MIDI instrument for the sampler.')
  const { id, ...fields } = settings
  return {
    instrument: 'lead' as const,
    sampler,
    zones: undefined,
    articulation: undefined,
    program: undefined,
    orbit: undefined,
    monk: undefined,
    plugin: undefined,
    macroX: undefined,
    macroY: undefined,
    attack: 0.003,
    sustain: 1,
    cutoff: 19000,
    detune: 0,
    mapping: { mode: 'classic' as const, root: 60, from: 0, to: 1, reverse: false, cuts: [], ...fields },
  }
}
