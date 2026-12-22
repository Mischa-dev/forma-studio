import type { AutomationPoint } from '../model'
import type { TempoMap } from '../conductor'
import type { Mark } from './feed'
import { pitchBend, type MidiEvent } from './wire'

// What a plugin is told about the song, on the audio clock.

/** The song position from `beat` at `at` seconds, until `end`. */
export function songMarks(
  map: TempoMap,
  beat: number,
  at: number,
  end: number,
  rate: number,
  meter = { beats: 4, unit: 4 },
): Mark[] {
  const points = [beat, ...map.samples(beat, end, 0.35)]
  return points.map((pos) => ({
    at: Math.round((at + map.span(beat, pos)) * rate),
    beat: pos,
    bpm: map.tempo(pos),
    playing: true,
    ...meter,
  }))
}

const bendAt = (points: AutomationPoint[], beat: number) => {
  const next = points.findIndex((p) => p.beat > beat)
  if (next < 0) return points.at(-1)!.value
  if (!next) return points[0].value
  const a = points[next - 1],
    b = points[next]
  return a.value + ((b.value - a.value) * (beat - a.beat)) / (b.beat - a.beat)
}
/** A drawn pitch bend as MIDI, in steps of about a hundredth of a second. */
export function bendEvents(
  points: AutomationPoint[] | undefined,
  map: TempoMap,
  beat: number,
  at: number,
  end: number,
  rate: number,
): MidiEvent[] {
  if (!points?.length) return []
  const events: MidiEvent[] = []
  let last = -1
  const put = (pos: number) => {
    const bytes = pitchBend((bendAt(points, pos) - 0.5) * 400),
      value = bytes[1] + bytes[2] * 128
    if (value === last) return
    last = value
    events.push({ at: Math.round((at + map.span(beat, pos)) * rate), bytes })
  }
  put(beat)
  for (const [i, p] of points.entries()) {
    if (p.beat > beat && p.beat < end) put(p.beat)
    const next = points[i + 1]
    if (!next || next.value === p.value) continue
    const from = Math.max(beat, p.beat),
      to = Math.min(end, next.beat)
    const steps = Math.min(4000, Math.ceil(map.span(from, Math.max(from, to)) / 0.01))
    for (let n = 1; n < steps; n++) put(from + ((to - from) * n) / steps)
  }
  return events
}
