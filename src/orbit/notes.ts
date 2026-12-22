import type { Track } from '../model'
import type { TempoMap } from '../conductor'
import { processNote } from '../performanceMap'

/** Every note a track plays from `initial` on, in frames from there. */
export function trackNotes(t: Track, map: TempoMap, rate: number, initial = 0, boundary = Infinity) {
  const notes = []
  for (const clip of t.clips) {
    if (clip.audio || clip.muted) continue
    for (const raw of clip.notes) {
      const n = processNote(t, raw)
      if (!n || n.velocity <= 0 || clip.gain === 0) continue
      const from = clip.start + n.start,
        to = Math.min(clip.start + clip.duration, from + n.duration, boundary)
      const at = Math.max(initial, from)
      if (at >= to) continue
      notes.push({
        pitch: n.pitch,
        velocity: n.velocity * (clip.gain ?? 1),
        at: Math.round(rate * map.span(initial, at)),
        elapsed: Math.round(rate * map.span(from, at)),
        gate: Math.max(1, Math.round(rate * map.span(at, to))),
      })
    }
  }
  return notes.sort((a, b) => a.at - b.at)
}
