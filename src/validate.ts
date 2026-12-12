import { fxSchema } from './fxSchema'
import { tuningSchema } from './tuningSchema'
import { z } from 'zod'
import type { Project } from './model'
import { ROOM_AUDIO_LIMIT } from './syncPacket'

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
const mapping = z
  .object({
    mode: z.enum(['classic', 'one-shot', 'loop', 'slice']),
    root: z.int().min(0).max(127),
    from: unit,
    to: unit,
    reverse: z.boolean(),
    cuts: z.array(unit).max(63),
  })
  .refine((m) => m.to > m.from, 'Invalid sampler range')
const clip = z.object({
  id,
  name,
  start: beat,
  duration: beat.positive(),
  notes: z.array(note).max(32768).refine(uniqueIds),
  audio: z.string().optional(),
  offset: z.number().min(0).max(86400).optional(),
  origin,
  tuning: tuningSchema.optional(),
  pitch: z.number().min(-48).max(48).optional(),
  sourceBpm: tempo.optional(),
  peaks: z.array(unit).max(131072).optional(),
  muted: z.boolean().optional(),
  gain: z.number().min(0).max(4).optional(),
  reverse: z.boolean().optional(),
  fadeIn: beat.optional(),
  fadeOut: beat.optional(),
})

const eqGain = z.number().min(-12).max(12).optional()
const track = z.object({
  id,
  name,
  instrument: z.enum(['lead', 'bass', 'pad', 'pluck', 'drums', 'piano', 'guitar', 'audio']),
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
  clips: z.array(clip).max(2048).refine(uniqueIds),
  volume: unit,
  pan: z.number().min(-1).max(1),
  mute: z.boolean(),
  solo: z.boolean(),
  program: z.int().min(0).max(127).optional(),
  fx,
  sampler: sampler.optional(),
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
  automation: z
    .array(z.object({ beat, value: z.number().min(0).max(4) }))
    .max(16384)
    .optional(),
})

const project = z.object({
  name,
  bpm: tempo,
  key: z.string().max(64),
  beats: z.int().min(1).max(16),
  tracks: z.array(track).min(1).max(128).refine(uniqueIds),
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
  const result = project.safeParse(input)
  if (!result.success) {
    const path = result.error.issues[0]?.path.join('.') || 'project'
    throw new Error(`Invalid project data at ${path}`)
  }
  const value = result.data
  if (value.loopEnd <= value.loopStart) throw new Error('Invalid loop range')
  // The room server passes only its last validated project. The immutable
  // strings it already checked don't require a base64 scan on every fader move.
  const accepted = new Set(
    previous?.tracks.flatMap((t) => [t.sampler?.audio, ...t.clips.map((c) => c.audio)]),
  )
  const included = new Set<string>()
  let audioBytes = 0
  let notes = 0
  let clips = 0
  for (const track of value.tracks) {
    clips += track.clips.length
    for (const clip of track.sampler ? [...track.clips, track.sampler] : track.clips) {
      if ('notes' in clip) notes += clip.notes.length
      if (clip.audio !== undefined && !included.has(clip.audio)) {
        audioBytes += clip.audio.length
        if (audioBytes > maxAudioBytes) throw new Error('Embedded audio exceeds the project size limit')
        if (!accepted.has(clip.audio) && !audioSource(clip.audio))
          throw new Error('Invalid project data at clip.audio')
        included.add(clip.audio)
      }
    }
  }
  if (clips > 16384 || notes > 250000) throw new Error('Too many clips or notes in this project')
  return value
}
