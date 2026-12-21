import { timing } from './conductor'
import { processNote } from './performanceMap'
import { unroll } from './regionLoops'
import { asGuide } from './groove'
import { noteName, type Project } from './model'
import { drums, kitRow } from './rhythm'

// These cues live only in the outgoing Video project. Keep the original
// conductor and uncut regions: loopProject chases held notes at the left
// edge, but the continuation of a chord isn't another attack.
export function midiMarkers(project: Project, trackId: string, filter: string, loop: boolean) {
  const track = project.tracks.find((t) => t.id === trackId)
  if (!track) return
  const kit = track.instrument === 'drums' && !track.sampler
  const first = loop ? project.loopStart : 0
  const end = loop ? project.loopEnd : Infinity
  const rows = new Set<number>()
  const beats: number[] = []
  const key = (pitch: number) => (kit ? 'pad:' : 'note:') + pitch
  for (const c of track.clips.flatMap((c) => unroll(c, project.bpm))) {
    const stop = Math.min(end, c.start + c.duration)
    if (c.audio || c.muted || c.start >= end || stop <= first) continue
    for (const raw of asGuide(track, c).notes) {
      const n = processNote(track, raw)
      if (!n) continue
      const at = c.start + n.start
      // Match audio.schedule's minimum sounding duration in absolute beats.
      // An imported offset and a dragged edge can round in opposite directions.
      const duration = Math.min(stop, at + n.duration) - Math.max(first, at)
      if (n.velocity <= 0 || at < first - 1e-8 || duration <= 1e-6) continue
      const row = kit ? kitRow(n.pitch) : n.pitch
      rows.add(row)
      if (!filter || filter === key(row)) beats.push(Math.max(first, at))
    }
  }
  const options = Array.from(rows)
    .sort((a, b) => a - b)
    .map((n) => ({ id: key(n), name: kit ? drums[n] : noteName(n) }))
  // Chords, overlapping clips and floating point sums can share a start.
  // Don't round to a video frame: cuts and pulses handle that themselves.
  beats.sort((a, b) => a - b)
  const starts = beats.filter((v, i) => i === 0 || v - beats[i - 1] > 1e-8)
  const count = starts.length
  if (!count || count > 2000) return { kit, options, count }
  const map = timing(project)
  const label = options.find((o) => o.id === filter)?.name || track.name.trim() || 'MIDI'
  const cues = starts.map((v, i) => ({
    name: label.length <= 240 ? label + ' ' + (i + 1) : label,
    color: track.color,
    at: map.span(first, v),
  }))
  return { kit, options, count, cues }
}
