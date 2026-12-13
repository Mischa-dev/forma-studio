import { clamp, type Track, type Note, type SampleSource, type Project, uid } from './model'

export type Zone = {
  id: string
  sample: SampleSource
  root: number
  low: number
  high: number
  soft: number
  hard: number
  articulation: string
  level: number
}
export type MidiFx = {
  enabled: boolean
  low: number
  high: number
  transpose: number
  curve: number
  floor: number
  ceiling: number
}
export const neutral: MidiFx = {
  enabled: false,
  low: 0,
  high: 127,
  transpose: 0,
  curve: 1,
  floor: 1,
  ceiling: 127,
}

export function zoneFor(track: Track, pitch: number, velocity: number) {
  if (!track.sampler || track.mapping?.mode === 'slice' || velocity <= 0) return
  const key = clamp(Math.round(velocity * 127), 1, 127)
  return track.zones?.find(
    (z) =>
      z.articulation === (track.articulation || 'Normal') &&
      z.low <= pitch &&
      pitch <= z.high &&
      z.soft <= key &&
      key <= z.hard,
  )
}
export function zoneFrom(sample: SampleSource, t: Track): Zone {
  return {
    id: uid(),
    sample,
    root: t.mapping?.root ?? 60,
    low: 0,
    high: 127,
    soft: 80,
    hard: 127,
    articulation: t.articulation || 'Normal',
    level: 1,
  }
}

// Process raw MIDI, before region gain. Note-off still uses the played pitch.
// Skipped notes are never clamped onto an adjacent key. The source stays dry.
export function processNote<T extends Pick<Note, 'velocity' | 'pitch'>>(track: Track, n: T): T | undefined {
  const f = track.midiFx
  if (!f?.enabled || track.instrument === 'audio' || track.mapping?.mode === 'slice') return n
  const pitch = n.pitch + f.transpose
  if (n.pitch < f.low || n.pitch > f.high || pitch < 0 || pitch > 127) return
  const velocity = n.velocity <= 0 ? 0 : clamp(n.velocity ** f.curve, f.floor / 127, f.ceiling / 127)
  return { ...n, pitch, velocity }
}
export function printedPart(project: Project, t: Track): Project {
  if (!project.tracks.includes(t) || t.instrument === 'audio') throw Error('Choose a current MIDI track.')
  const clips = t.clips
    .filter((c) => !c.audio)
    .map((c) => ({ ...c, notes: c.notes.flatMap((n) => processNote(t, n) ?? []) }))
  if (!clips.some((c) => !c.muted && c.notes.some((n) => n.velocity > 0 && n.start < c.duration)))
    throw Error('No audible notes pass these settings.')
  return { ...project, tracks: [{ ...t, midiFx: undefined, clips }] }
}
