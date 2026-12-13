import { z } from 'zod'
const index = z.int().positive()
const note = z.tuple([
  z.int().min(0).max(127),
  z.number().nonnegative(),
  z.number().positive(),
  z.number().min(0).max(1).optional(),
])
const notes = z
  .array(z.union([note, z.tuple([z.int().min(0).max(127), z.number().nonnegative(), z.number().positive()])]))
  .min(1)
  .max(2048)
const part = { track: index.optional(), clip: index.optional() }
export const scoreAction = z.union([
  z.strictObject({
    track: index,
    addClip: z.literal(true),
    bar: index.max(8192),
    bars: index.max(512),
    name: z.string().min(1).max(100).optional(),
    notes,
  }),
  z.strictObject({ command: z.string().min(1).max(1500) }),
  z.strictObject({ ...part, select: z.literal(true) }),
  z.strictObject({
    ...part,
    editNotes: z
      .array(
        z.strictObject({
          number: index,
          pitch: z.int().min(0).max(127).optional(),
          velocity: z.number().min(0).max(1).optional(),
          start: z.number().nonnegative().optional(),
          duration: z.number().positive().optional(),
          remove: z.boolean().optional(),
        }),
      )
      .min(1)
      .max(512),
  }),
  z.strictObject({
    ...part,
    repeat: z.int().min(1).max(16),
    transpose: z.int().min(-48).max(48).optional(),
    gap: z.number().min(0).max(128).optional(),
  }),
  z.strictObject({ ...part, replaceNotes: z.literal(true), notes }),
  z.strictObject({
    instrument: z.enum(['lead', 'bass', 'pad', 'pluck', 'drums', 'piano', 'guitar']),
    name: z.string().max(100).optional(),
    program: z.int().min(0).max(127).optional(),
    bar: index.max(8192).optional(),
    bars: index.max(512).optional(),
    notes,
  }),
  z.strictObject({
    track: index.optional(),
    mix: z.record(
      z.string(),
      z.union([
        z.number(),
        z.boolean(),
        z.array(z.strictObject({ beat: z.number(), value: z.number() })).max(512),
      ]),
    ),
  }),
  z.strictObject({
    track: z.int().nonnegative().optional(),
    effect: z.string(),
    params: z.record(z.string(), z.number()).optional(),
    wet: z.number().min(0).max(1).optional(),
  }),
])
export const scorePlan = z.object({
  answer: z.string().max(4000).default(''),
  actions: z.array(scoreAction).max(24),
})
export type ScoreAction = z.infer<typeof scoreAction>
export const scoreGuide =
  'Numbers for track, clip and note start at 1. Clip numbers are local to a track. Select with {"select":true,"track":2,"clip":1}. Edit individual notes on selected MIDI clip with {"editNotes":[{"number":2,"velocity":0.62},{"number":5,"pitch":68}]} preserving other notes. Each edit can set pitch, velocity, relative start, duration or remove:true. Repeat a selected MIDI clip with {"repeat":2,"gap":0,"transpose":-2} to add 2 copies, each shifted -2 semitones from original, gap in beats. Select, repeat, editNotes and replaceNotes accept optional track and clip. Add a new phrase to an existing MIDI track with {"addClip":true,"track":1,"bar":5,"bars":4,"name":"Response","notes":[[68,0,1,0.7]]}. Overlapping clips play together. New instruments accept optional General MIDI program 0-127. Use distinctive phrasing, rests and variations appropriate to the material. Preserve unrelated work.'
