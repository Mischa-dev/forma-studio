import { uid, type Clip, type Project, type TempoPoint, type MeterPoint } from './model'
import { meter, timing, ordered, type TimeBase, type Signature, maxTempoPoints, maxMeters } from './conductor'

type Piece = { from: number; to: number; hold?: boolean }
const epsilon = 1e-8
function distinct() {
  const used = new Set<string>()
  return (candidate?: string) => {
    const id = !candidate || used.has(candidate) ? uid() : candidate
    used.add(id)
    return id
  }
}
const safe = (n: number) => Math.max(20, Math.min(400, n))
// Rejoin pieces without losing a ramp that was already underway when the
// editor cut the range. A point can have a different incoming and outgoing
// tempo at a new splice. The incoming value is only needed for ramps.
export function joinTempo(base: TimeBase, parts: Piece[]): TimeBase {
  const c = timing(base),
    ids = distinct(),
    source = ordered(base.tempos)
  const bpm = safe(c.tempo(parts[0]?.from || 0))
  if (!source.length) return { bpm }
  const tempos: TempoPoint[] = []
  let at = 0,
    lastTempo = bpm,
    arrival: number | undefined
  const enter = (value: number, previous?: TempoPoint, anchor = false) => {
    if (at <= epsilon) return
    if (anchor || arrival !== undefined || Math.abs(lastTempo - value) > epsilon || previous) {
      tempos.push({
        beat: at,
        bpm: safe(value),
        id: ids(previous?.id),
        ...(arrival !== undefined
          ? { ramp: true, ...(Math.abs(arrival - value) > epsilon ? { arrival: safe(arrival) } : {}) }
          : {}),
      })
    }
  }
  for (const p of parts) {
    if (p.to <= p.from) continue
    const start = c.tempo(p.from)
    enter(
      start,
      source.find((v) => Math.abs(v.beat - p.from) < epsilon),
      !p.hold && !!c.segments[c.index(p.from)].slope,
    )
    lastTempo = start
    arrival = undefined
    if (!p.hold) {
      for (const point of source) {
        if (point.beat <= p.from + epsilon || point.beat >= p.to - epsilon) continue
        tempos.push({ ...point, beat: at + point.beat - p.from, id: ids(point.id) })
        lastTempo = point.bpm
      }
      if (Number.isFinite(p.to)) {
        const segment = c.segments[c.index(Math.max(p.from, p.to - epsilon))]
        if (segment.slope) arrival = segment.bpm + segment.slope * (p.to - segment.beat)
      }
    }
    at += p.to - p.from
  }
  if (arrival !== undefined) enter(arrival)
  if (tempos.length > maxTempoPoints || tempos.some((t) => t.beat > 32768))
    throw Error('This edit exceeds the tempo map limit.')
  return { bpm, ...(tempos.length ? { tempos } : {}) }
}
export function joinMeter(base: Signature, parts: Piece[]): Signature {
  const m = meter(base),
    source = ordered(base.meters),
    ids = distinct()
  const first = m.at(parts[0]?.from || 0)
  let signature = first,
    at = 0
  const meters: MeterPoint[] = []
  for (const p of parts) {
    if (p.to <= p.from) continue
    const current = m.at(p.from)
    const previous = source.find((v) => Math.abs(v.beat - p.from) < epsilon)
    if (at > epsilon && (previous || current.beats !== signature.beats || current.unit !== signature.unit)) {
      meters.push({ id: ids(previous?.id), beat: at, unit: current.unit, beats: current.beats })
    }
    signature = current
    if (!p.hold)
      for (const point of source) {
        if (point.beat <= p.from + epsilon || point.beat >= p.to - epsilon) continue
        meters.push({ ...point, beat: at + point.beat - p.from, id: ids(point.id) })
        signature = m.at(point.beat)
      }
    at += p.to - p.from
  }
  if (meters.length > maxMeters || meters.some((t) => t.beat > 32768))
    throw Error('This edit exceeds the time signature limit.')
  return {
    beats: first.beats,
    ...(first.unit !== 4 ? { beatUnit: first.unit } : {}),
    ...(meters.length ? { meters } : {}),
  }
}
export function editTiming(p: Project, edit: 'lift' | 'duplicate' | 'insert' | 'remove' | 'split' | 'loop') {
  if ((!p.meters?.length && !p.tempos?.length && edit !== 'loop') || edit === 'split' || edit === 'lift')
    return {}
  const a = p.loopStart,
    b = p.loopEnd
  const part = (from: number, to: number, hold = false) => ({ from, to, hold })
  const parts = (
    edit === 'insert'
      ? [part(0, a), part(a, b, true), part(a, Infinity)]
      : edit === 'duplicate'
        ? [part(0, b), part(a, b), part(b, Infinity)]
        : edit === 'remove'
          ? [part(0, a), part(b, Infinity)]
          : [part(a, b)]
  ).filter((s) => s.to > s.from)
  const { bpm, tempos } = joinTempo(p, parts)
  const { beats, beatUnit, meters } = joinMeter(p, parts)
  return { bpm, tempos, beats, beatUnit, meters }
}
export function sourceMap(c: Clip, bpm: number) {
  return timing({ bpm: c.sourceBpm || bpm, tempos: c.sourceTempos })
}
export function trimSource(c: Clip, sourceStart: number, duration: number, bpm: number) {
  const from = { bpm: c.sourceBpm || bpm, tempos: c.sourceTempos }
  const offset = (c.offset || 0) + timing(from).seconds(sourceStart)
  if (!c.sourceTempos?.length) return { offset }
  const segment = joinTempo(from, [{ from: sourceStart, to: sourceStart + duration }])
  return { offset, sourceBpm: segment.bpm, sourceTempos: segment.tempos }
}
export function captureTiming(p: TimeBase, beat: number, seconds: number) {
  const end = timing(p).advance(beat, seconds)
  const local = joinTempo(p, [{ from: beat, to: end }])
  return {
    sourceBpm: local.bpm,
    ...(local.tempos ? { sourceTempos: local.tempos } : {}),
    duration: end - beat,
  }
}
