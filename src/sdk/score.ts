import { sendKinds } from '../routing'
import { busEdit, sendEdit, rideEdit } from './rides'
import { z } from 'zod'
import { designSchema, sampleInstrument } from './design'
import { lastProgram } from '../studioPatches'
import { noteTools } from '../noteTransforms'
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
  busEdit,
  sendEdit,
  rideEdit,
  z.strictObject({ groupTracks: z.array(index).min(1).max(128), name: z.string().max(60).optional() }),
  z.strictObject({
    sendTracks: z.array(index).min(1).max(128),
    name: z.string().max(60).optional(),
    effect: z.enum(sendKinds),
    level: z.number().min(0).max(1).optional(),
    pre: z.boolean().optional(),
  }),
  z.strictObject({ track: index.optional(), synth: designSchema }),
  z.strictObject({ track: index.optional(), sampleInstrument }),
  z.strictObject({
    audioLoop: z.string().min(1).max(140),
    bar: index.max(8192).optional(),
    sync: z.boolean().optional(),
  }),
  z.strictObject({
    ...part,
    transform: z.enum(noteTools),
    step: z.number().min(0.01).max(16).optional(),
    amount: z.number().min(0.1).max(3).optional(),
    numbers: z.array(index).max(2048).optional(),
  }),
  z.strictObject({ track: z.int().nonnegative().optional(), chain: z.string().min(1).max(100) }),
  z.strictObject({
    track: index.optional(),
    pad: index.max(127),
    settings: z.strictObject({
      tune: z.number().min(-24).max(24).optional(),
      level: z.number().min(0).max(2).optional(),
      pan: z.number().min(-1).max(1).optional(),
      decay: z.number().min(0).max(1).optional(),
      from: z.number().min(0).max(1).optional(),
      to: z.number().min(0).max(1).optional(),
      reverse: z.boolean().optional(),
      choke: z.int().min(0).max(8).optional(),
      mute: z.boolean().optional(),
      solo: z.boolean().optional(),
    }),
  }),
  z.strictObject({ track: index.optional(), kit: z.string().min(1).max(80) }),
  z.strictObject({ track: index.optional(), pad: index.max(127), sampleId: z.string().min(1).max(100) }),
  z.strictObject({
    track: index.optional(),
    library: z.enum(['instrument', 'preset', 'loop']),
    soundId: z.string().min(1).max(100),
    bar: index.max(8192).optional(),
  }),
  z.strictObject({
    track: z.int().nonnegative().optional(),
    slot: index,
    params: z.record(z.string(), z.number()).optional(),
    wet: z.number().min(0).max(1).optional(),
    bypass: z.boolean().optional(),
    to: index.optional(),
    remove: z.boolean().optional(),
  }),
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
    program: z.int().min(0).max(lastProgram).optional(),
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
export const scoreOperations = scoreAction.options.map((schema) => {
  const name = Object.keys(schema.shape).find((k) => !['track', 'clip', 'pad'].includes(k))!
  return { name, schema }
})
export function scoreIssue(entry: unknown, index: number) {
  const intro = 'Invalid action ' + (index + 1) + '. '
  const op =
    entry && typeof entry === 'object' ? scoreOperations.find((x) => Object.hasOwn(entry, x.name)) : undefined
  if (!op) return intro + 'Choose a Music operation with studio_reference.'
  const result = op.schema.safeParse(entry)
  const issue = result.error?.issues[0]
  const field = issue?.path.filter((k) => typeof k === 'number' || /^[A-Za-z]+$/.test(String(k))).join('.')
  return (
    intro +
    'Check ' +
    (field || 'the fields') +
    ' in score.' +
    op.name +
    ' (' +
    (issue?.code || 'invalid value') +
    '). No changes applied.'
  )
}
export const scorePlan = z.object({
  answer: z.string().max(4000).default(''),
  actions: z.array(scoreAction).max(24),
})
export type ScoreAction = z.infer<typeof scoreAction>
export const scoreGuide =
  'Edit a group or return with {"busMix":1,"settings":{"volume":0.8}}. Adjust an existing return send with {"sendMix":2,"track":1,"level":0.2}. Draw a bounded ride using {"ride":"pan","track":1,"from":4,"to":8,"points":[[5,0.2],[7,0.85]]}. Use interior beats only. Normalized 0 to 1, volume gain 0 to 4. Both boundary values stay unchanged. ' +
  'Route tracks through a new group with {"groupTracks":[1,2],"name":"Backing vocals"}. Create a shared return with {"sendTracks":[1,2],"effect":"plate","level":0.2}. Options plate, reverb, delay, chorus, shimmer, compressor. Numbers for track, clip and note start at 1. Clip numbers are local to a track. Select with {"select":true,"track":2,"clip":1}. Edit individual notes on selected MIDI clip with {"editNotes":[{"number":2,"velocity":0.62},{"number":5,"pitch":68}]} preserving other notes. Each edit can set pitch, velocity, relative start, duration or remove:true. Repeat a selected MIDI clip with {"repeat":2,"gap":0,"transpose":-2} to add 2 copies, each shifted -2 semitones from original, gap in beats. Select, repeat, editNotes and replaceNotes accept optional track and clip. Add a new phrase to an existing MIDI track with {"addClip":true,"track":1,"bar":5,"bars":4,"name":"Response","notes":[[68,0,1,0.7]]}. Overlapping clips play together. New instruments accept optional General MIDI program 0-127. Use distinctive phrasing, rests and variations appropriate to the material. Preserve unrelated work. Load by id from the catalog, e.g. {"library":"instrument","soundId":"25"} or {"library":"loop","soundId":"ID","bar":5} (new track) or {"library":"preset","soundId":"ID"}. Edit an existing insert {"slot":1,"bypass":false,"params":{},"wet":0.7,"to":2} (all fields except slot optional, to moves to a new one-based position; remove:true deletes it). Track 0 targets master inserts. In paired and in-app sessions, load drums on an existing or newly created drum track with {"kit":"Fluid Standard"} (also Fluid Room, Fluid Power, Fluid Electronic, Fluid TR-808, Fluid Jazz, Fluid Brush). Replace an individual drum by MIDI pitch with {"pad":46,"sampleId":"ID"}. Adjust one pad with {"pad":46,"settings":{"decay":0.7,"level":0.6,"choke":1}}. Optional tune in semitones, pan, reverse, mute, solo and from/to (0..1). Append an entire chain with {"chain":"hyperpop"}. Use library results for precise ids. In paired sessions a recorded loop (kind audioLoop) adds a new track: {"audioLoop":"ID","bar":1,"sync":true}. Design or refine an editable Orbit synth on a melodic track, e.g. {"synth":{"name":"Tide","a":{"harmonics":[1,0.3,0.12]},"b":{"shape":"Glass","fine":6},"amp":{"attack":0.04,"release":0.6},"filter":"Low-pass","hz":1800,"lfo1":{"shape":"Triangle","cycle":"1/4"},"routes":[["LFO 1","Morph",0.4],["Velocity","Cutoff",0.25]]}}. Omitted fields stay unchanged. Use base Init or exact synth factory name to reset. Use {"sampleInstrument":{"id":"ID","root":60,"mode":"classic"}} to turn a one-shot into a keyboard instrument. For a looping texture choose granular mode with grainMs (12–300), scatter (0–1) and scan (-1 to 1, 0 freezes). Edit notes with {"transform":"Strum","step":0.25,"numbers":[1,2,3]}. Omit numbers for whole clip. Options Legato, Glue, Chop, Strum, Flam, Flip time, Flip pitch, Grid lengths, Scale velocity (amount), Arpeggiate.'
