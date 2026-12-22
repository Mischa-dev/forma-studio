import { maxPasses } from './regionLoops'
import { isBundledHit } from './percussion'
import { orbitSchema } from './orbit/schema'
import { monkSchema } from './monk/schema'
import { pluginSchema } from './plugins/schema'
import { kit } from './rhythm'
import { fxSchema } from './fxSchema'
import { repairs } from './repair/model'
import { playerSchema } from './players/schema'
import { tuningSchema } from './tuningSchema'
import { z } from 'zod'
import { shapes, maxChords } from './chords'
import { maxTempoPoints, maxMeters } from './conductor'
import { bandTypes, targets, type Project } from './model'
import { ROOM_AUDIO_LIMIT } from './syncPacket'
import { lastProgram } from './studioPatches'
import { songLimits } from './songLimits'
import { scripts } from './code/script'

export const LOCAL_LIMIT = 200 * 1024 * 1024
const id = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/)
const name = z.string().max(256)
const unit = z.number().min(0).max(1)
const beat = z.number().min(0).max(32768)
const tempo = z.number().min(20).max(400)
const seconds = z.number().min(0).max(30)

function uniqueIds(items: { id: string }[]) {
  return new Set(items.map((item) => item.id)).size === items.length
}

// Audio in shared projects must be embedded or a bundled loop. Opening a
// project or joining a room never fetches a URL chosen by a collaborator.
function audioSource(value: string) {
  if (isBundledHit(value)) return true
  if (/^\/loops\/[\w-]{1,128}\.wav$/i.test(value)) return true
  const header = /^data:audio\/[a-z0-9.+-]{1,64};base64,/i.exec(value)
  if (!header) return false
  const data = value.slice(header[0].length)
  return data.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(data)
}

const note = z.object({
  id,
  pitch: z.int().min(0).max(127),
  start: beat,
  duration: beat.positive(),
  velocity: unit,
})

const fx = z.array(fxSchema).max(16).refine(uniqueIds).optional()
const origin = z.string().max(2048).optional()
const sampler = z.object({
  audio: z.string(),
  offset: z.number().min(0).max(86400),
  length: z.number().positive().max(86400),
  name,
  peaks: z.array(unit).min(1).max(131072),
  origin,
})
const keyNumber = z.int().min(0).max(127)
const strike = keyNumber.min(1)
const articulation = z.string().trim().min(1).max(32)
export const zoneSchema = z
  .object({
    id,
    sample: sampler.extend({ length: seconds.positive() }),
    root: keyNumber,
    low: keyNumber,
    high: keyNumber,
    soft: strike,
    hard: strike,
    articulation,
    level: z.number().min(0).max(2),
  })
  .refine((v) => v.low <= v.high && v.soft <= v.hard)
export const midiFxSchema = z
  .object({
    enabled: z.boolean(),
    low: keyNumber,
    high: keyNumber,
    transpose: z.int().min(-36).max(36),
    curve: z.number().min(0.25).max(4),
    floor: strike,
    ceiling: strike,
  })
  .refine((v) => v.low <= v.high && v.floor <= v.ceiling)
const drumPad = z
  .object({
    id: id.refine((x) => kit.some((row) => String(row) === x)),
    sample: sampler.extend({ length: z.number().positive().max(30) }).optional(),
    tune: z.number().min(-24).max(24),
    level: z.number().min(0).max(2),
    pan: z.number().min(-1).max(1),
    decay: unit,
    from: unit,
    to: unit,
    reverse: z.boolean(),
    choke: z.int().min(0).max(8),
    mute: z.boolean(),
    solo: z.boolean(),
  })
  .refine((p) => p.from < p.to, 'Invalid pad trim')
const mapping = z
  .object({
    mode: z.enum(['classic', 'one-shot', 'loop', 'slice', 'granular']),
    grainMs: z.number().min(12).max(300).optional(),
    scatter: unit.optional(),
    scan: z.number().min(-1).max(1).optional(),
    root: z.int().min(0).max(127),
    from: unit,
    to: unit,
    reverse: z.boolean(),
    cuts: z.array(unit).max(63),
  })
  .refine((m) => m.to > m.from, 'Invalid sampler range')
const tempoList = z
  .array(
    z.object({
      id,
      beat: beat.positive(),
      bpm: tempo,
      ramp: z.boolean().optional(),
      arrival: tempo.optional(),
    }),
  )
  .max(maxTempoPoints)
  .refine(uniqueIds)
const beatUnit = z.literal([2, 4, 8, 16])
const clip = z.object({
  id,
  name,
  start: beat,
  duration: beat.positive(),
  notes: z.array(note).max(songLimits.notesPerClip).refine(uniqueIds),
  audio: z.string().optional(),
  offset: z.number().min(0).max(86400).optional(),
  origin,
  repair: repairs.optional(),
  player: playerSchema.optional(),
  tuning: tuningSchema.optional(),
  pitch: z.number().min(-48).max(48).optional(),
  sourceBpm: tempo.optional(),
  sourceTempos: tempoList.optional(),
  peaks: z.array(unit).max(131072).optional(),
  muted: z.boolean().optional(),
  gain: z.number().min(0).max(4).optional(),
  reverse: z.boolean().optional(),
  fadeIn: beat.optional(),
  fadeOut: beat.optional(),
  loop: beat.positive().optional(),
  head: z.array(note).max(songLimits.notesPerClip).refine(uniqueIds).optional(),
})
const boundedLoop = (c: { loop?: number; duration: number }) =>
  !c.loop || c.duration <= c.loop * maxPasses * 1.000001

const eqGain = z.number().min(-12).max(12).optional()
const pan = z.number().min(-1).max(1)
const eq = z
  .array(
    z.object({
      id,
      type: z.enum(bandTypes),
      freq: z.number().min(20).max(20000),
      gain: z.number().min(-24).max(24),
      q: z.number().min(0.1).max(24),
      off: z.boolean(),
    }),
  )
  .max(8)
  .refine(uniqueIds)
  .optional()
const bus = z.object({
  id,
  name,
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
  kind: z.enum(['group', 'aux']),
  volume: unit,
  pan,
  mute: z.boolean(),
  solo: z.boolean(),
  eq,
  eqOff: z.boolean().optional(),
  fx,
})
const folder = z.object({
  id,
  name,
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
  closed: z.boolean().optional(),
  volume: unit,
  mute: z.boolean(),
  solo: z.boolean(),
  bus: id.optional(),
})
const track = z.object({
  folder: id.optional(),
  orbit: orbitSchema.optional(),
  monk: monkSchema.optional(),
  plugin: pluginSchema.optional(),
  macroX: unit.optional(),
  macroY: unit.optional(),
  eq,
  eqOff: z.boolean().optional(),
  output: id.optional(),
  sends: z
    .array(z.object({ id, level: unit, pre: z.boolean() }))
    .max(16)
    .refine(uniqueIds)
    .optional(),
  duck: z
    .object({
      source: id,
      threshold: z.number().min(-60).max(0),
      ratio: z.number().min(1).max(40),
      attack: z.number().min(0.1).max(200),
      release: z.number().min(8).max(2000),
      depth: unit,
      off: z.boolean(),
    })
    .optional(),
  id,
  name,
  instrument: z.enum(['lead', 'bass', 'pad', 'pluck', 'drums', 'piano', 'guitar', 'audio']),
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
  clips: z
    .array(clip.refine(boundedLoop, 'Too many loops in one region'))
    .max(songLimits.clipsPerTrack)
    .refine(uniqueIds),
  volume: unit,
  pan: z.number().min(-1).max(1),
  mute: z.boolean(),
  solo: z.boolean(),
  frozen: z.boolean().optional(),
  program: z.int().min(0).max(lastProgram).optional(),
  fx,
  sampler: sampler.optional(),
  zones: z
    .array(zoneSchema)
    .max(32)
    .refine(uniqueIds)
    .refine((z) => z.reduce((s, q) => s + q.sample.length, 0) <= 120)
    .optional(),
  articulation: articulation.optional(),
  midiFx: midiFxSchema.optional(),
  pads: z.array(drumPad).max(kit.length).refine(uniqueIds).optional(),
  kitName: name.optional(),
  mapping: mapping.optional(),
  wave: z.enum(['sine', 'sawtooth', 'square', 'triangle']),
  attack: seconds,
  decay: seconds,
  sustain: unit,
  release: seconds,
  cutoff: z.number().min(20).max(24000),
  resonance: unit,
  detune: z.number().min(-100).max(100),
  reverb: unit,
  delay: unit,
  drive: unit,
  eqLow: eqGain,
  eqMid: eqGain,
  eqHigh: eqGain,
  eqFreq: z.number().min(200).max(6000).optional(),
  curves: z.partialRecord(z.enum(targets), z.array(z.object({ beat, value: unit })).max(16384)).optional(),
  automation: z
    .array(z.object({ beat, value: z.number().min(0).max(4) }))
    .max(16384)
    .optional(),
})

const pc = z.int().min(0).max(11)
const harmony = z.object({
  id,
  beat,
  duration: beat.positive(),
  root: pc,
  bass: pc.optional(),
  quality: z.enum(shapes),
})
const scene = z.object({
  id,
  name,
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
  bars: z.int().min(1).max(64),
  slots: z
    .array(z.object({ id, clip: id.optional(), mode: z.enum(['hold', 'once']).optional() }))
    .max(128)
    .refine(uniqueIds),
  follow: z.enum(['next', 'first', 'stop', 'jump']).optional(),
  target: id.optional(),
})
export const projectSchema = z.object({
  scripts: scripts.optional(),
  scenes: z.array(scene).max(64).refine(uniqueIds).optional(),
  masterMode: z.enum(['studio', 'clean']).optional(),
  buses: z.array(bus).max(16).refine(uniqueIds).optional(),
  folders: z.array(folder).max(songLimits.tracks).refine(uniqueIds).optional(),
  eq,
  eqOff: z.boolean().optional(),
  picture: z
    .object({
      video: z.object({ id: z.string().regex(/^[a-f0-9]{32}$/), version: z.int().nonnegative() }).optional(),
      id: z.string().regex(/^[a-f0-9]{32}$/),
      start: z.number().min(-86400).max(86400),
      duration: z.number().positive().max(86400),
      fps: z.number().min(1).max(120),
    })
    .optional(),
  name,
  bpm: tempo,
  tempos: tempoList.optional(),
  beatUnit: beatUnit.optional(),
  chords: z.array(harmony).max(maxChords).refine(uniqueIds).optional(),
  meters: z
    .array(z.object({ id, beat: beat.positive(), beats: z.int().min(1).max(16), unit: beatUnit }))
    .max(maxMeters)
    .refine(uniqueIds)
    .optional(),
  key: z.string().max(64),
  beats: z.int().min(1).max(16),
  tracks: z.array(track).min(1).max(songLimits.tracks).refine(uniqueIds),
  master: unit,
  fx,
  markers: z
    .array(z.object({ id, beat, name, color: z.string().regex(/^#[0-9a-f]{6}$/i) }))
    .max(1024)
    .refine(uniqueIds)
    .optional(),
  loopStart: beat,
  loopEnd: beat,
})

export function validateProject(
  input: unknown,
  maxAudioBytes = ROOM_AUDIO_LIMIT,
  previous?: Project,
): Project {
  const result = projectSchema.safeParse(input)
  if (!result.success) {
    const path = result.error.issues[0]?.path.join('.') || 'project'
    throw new Error(`Invalid project data at ${path}`)
  }
  const value = result.data
  if (value.loopEnd <= value.loopStart) throw new Error('Invalid loop range')
  // The room server passes only its last validated project. The immutable
  // strings it already checked don't require a base64 scan on every fader move.
  const accepted = new Set(
    previous?.tracks.flatMap((t) => [
      t.sampler?.audio,
      ...(t.zones || []).map((z) => z.sample.audio),
      ...(t.pads || []).map((p) => p.sample?.audio),
      ...t.clips.map((c) => c.audio),
    ]),
  )
  // A concurrent route edit can arrive after its destination has been removed.
  const groups = new Set(value.buses?.filter((b) => b.kind === 'group').map((b) => b.id))
  const returns = new Set(value.buses?.filter((b) => b.kind === 'aux').map((b) => b.id))
  const folders = new Set(value.folders?.map((f) => f.id))
  for (const f of value.folders || []) if (f.bus && !groups.has(f.bus)) delete f.bus
  const included = new Set<string>()
  let audioBytes = 0
  let notes = 0
  let clips = 0
  for (const track of value.tracks) {
    if (track.folder && !folders.has(track.folder)) delete track.folder
    if (track.output && !groups.has(track.output)) delete track.output
    if (track.sends) track.sends = track.sends.filter((s) => returns.has(s.id))
    if (
      track.duck &&
      (track.duck.source === track.id || !value.tracks.some((t) => t.id === track.duck?.source))
    )
      delete track.duck
    if (!track.sampler) {
      if (track.zones) delete track.zones
      if (track.articulation) delete track.articulation
    }
    clips += track.clips.length
    for (const clip of [
      ...track.clips,
      track.sampler,
      ...(track.zones || []).map((z) => z.sample),
      ...(track.pads || []).map((p) => p.sample),
    ]) {
      if (!clip) continue
      if ('notes' in clip) notes += clip.notes.length + (clip.head?.length ?? 0)
      if (clip.audio !== undefined && !included.has(clip.audio)) {
        audioBytes += clip.audio.length
        if (audioBytes > maxAudioBytes) throw new Error('Embedded audio exceeds the project size limit')
        if (!accepted.has(clip.audio) && !audioSource(clip.audio))
          throw new Error('Invalid project data at clip.audio')
        included.add(clip.audio)
      }
    }
  }
  if (clips > songLimits.clips || notes > songLimits.notes)
    throw new Error('Too many clips or notes in this project')
  return value
}
