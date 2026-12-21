import { type Project, type Track, type Parameter, type AutomationPoint as Point, clamp } from '../model'
import { type TempoMap } from '../conductor'
import { curvePatch, valueAt, points, lanes, initial, orderedPoints, laneName } from '../automation'

export type Range = { start: number; end: number }
export type Target = { track: string; key: Parameter }
export type Mode = 'Read' | 'Touch' | 'Latch' | 'Write'
export type Channel = Target & { mode: Mode }
export type Segment = Target & { values: Point[]; range: Range }
export type Take = { segments: Segment[]; duration: number; loops: number }
export const maxLanes = 16
export const laneId = ({ track, key }: Target) => track + '/' + key
export const channelsFor = (t: Track) =>
  lanes.filter((k) => {
    if (k === 'macroX' || k === 'macroY') return !!t.orbit || !!t.monk
    if (k === 'bend') return t.instrument !== 'audio' && t.instrument !== 'drums' && !t.pads
    return true
  })
export const maxGain = (key: Parameter) => (key === 'volume' ? 2 : 1)
export const normalized = (key: Parameter, value: number) => clamp(value / maxGain(key), 0, 1)
export const denormalized = (key: Parameter, value: number) => clamp(value, 0, 1) * maxGain(key)
export const secondsIn = (map: TempoMap, r: Range) => map.span(r.start, r.end)
export function travel(map: TempoMap, range: Range, elapsed: number, repeat: boolean) {
  const duration = secondsIn(map, range)
  if (duration <= 0) throw Error('Select a longer recording range.')
  const t = Math.max(0, elapsed)
  const loops = repeat ? Math.floor((t + 1e-9) / duration) : 0
  const beat = clamp(map.advance(range.start, Math.max(0, t - duration * loops)), range.start, range.end)
  return { beat, loops, absolute: beat + (range.end - range.start) * loops }
}
export class Gesture {
  points: Point[] = []
  // Record from the audio clock. High-rate MIDI streams can have multiple
  // messages in a single render quantum, in which case the newest one wins.
  constructor(
    readonly target: Target,
    beat: number,
    value: number,
  ) {
    this.capture(beat, value)
  }
  capture(beat: number, value: number) {
    if (!Number.isFinite(beat) || !Number.isFinite(value)) return
    const last = this.points.at(-1)
    const v = clamp(value, 0, maxGain(this.target.key))
    if (last && beat <= last.beat) {
      last.value = v
      return
    }
    const previous = this.points.at(-2)
    if (previous && last && (beat - last.beat < 1 / 960 || (v === last.value && previous.value === v))) {
      last.beat = beat
      last.value = v
      return
    }
    this.points.push({ beat, value: v })
    if (this.points.length >= 32768) this.points = reduce(this.points, 0.00075)
  }
  get value() {
    return this.points.at(-1)!.value
  }
}
// Preserve peaks and corners using vertical error rather than distance in
// screen coordinates. A zoom change cannot change a recorded performance.
export function reduce(raw: Point[], tolerance = 0.001) {
  if (raw.length < 3) return raw.slice()
  const keep = new Uint8Array(raw.length),
    pairs = [0, raw.length - 1]
  keep[0] = keep[raw.length - 1] = 1
  while (pairs.length) {
    const last = pairs.pop()!,
      first = pairs.pop()!
    const a = raw[first],
      b = raw[last]
    let best = -1,
      error = tolerance
    for (let k = first + 1; k < last; k++) {
      const p = raw[k],
        approx = a.value + (b.value - a.value) * ((p.beat - a.beat) / (b.beat - a.beat))
      const diff = Math.abs(p.value - approx)
      if (diff > error) {
        error = diff
        best = k
      }
    }
    if (best !== -1) {
      keep[best] = 1
      pairs.push(first, best, best, last)
    }
  }
  return raw.filter((_, k) => keep[k])
}
const precision = (n: number) => Math.round(n * 1e6) / 1e6
export function split(gesture: Gesture, map: TempoMap, range: Range, stop: number, returnSeconds: number) {
  const data = gesture.points.slice()
  if (!data.length || range.end - range.start < 0.01) return []
  const first = data[0].beat,
    last = Math.max(stop, data.at(-1)!.beat)
  if (last > data.at(-1)!.beat) data.push({ beat: last, value: gesture.value })
  const width = range.end - range.start
  const segments: Segment[] = []
  // Two complete overlapping cycles can never both survive. Skip overwritten
  // loops, but keep a split at each boundary to avoid interpolating backwards.
  const start = Math.max(first, last - width)
  const firstCycle = Math.max(0, Math.floor((start - range.start) / width))
  const endCycle = Math.max(firstCycle, Math.ceil((last - range.start) / width - 1e-10) - 1)
  for (let index = firstCycle; index <= endCycle; index++) {
    const offset = index * width
    const a = Math.max(start, range.start + offset),
      b = Math.min(last, range.end + offset)
    if (b < a - 1e-6) continue
    const values = [
      { beat: a, value: valueAt(data, a) },
      ...data.filter((p) => p.beat > a && p.beat < b),
      { beat: b, value: valueAt(data, b) },
    ]
    const local = orderedPoints(
      values.map((p) => ({
        beat: clamp(precision(p.beat - offset), range.start, range.end),
        value: precision(p.value),
      })),
    )
    const left = local[0].beat,
      right = local.at(-1)!.beat
    const before = Math.max(0, Math.min(left - 0.000001, map.advance(left, -0.003)))
    const after = Math.min(
      32768,
      Math.max(
        right + 0.000001,
        map.advance(right, 0.003),
        Math.min(range.end, map.advance(right, returnSeconds)),
      ),
    )
    segments.push({
      track: gesture.target.track,
      key: gesture.target.key,
      range: { start: precision(before), end: precision(after) },
      values: reduce(local),
    })
  }
  return segments
}
export function spliceCurve(sorted: Point[], segment: Segment, origin: number) {
  const {
    range: { start, end },
    values,
  } = segment
  if (!values.length) return sorted
  const out = sorted.filter((p) => p.beat < start || p.beat > end)
  if (values[0].beat > start) out.push({ beat: start, value: valueAt(sorted, start, origin) })
  if (values.at(-1)!.beat < end) out.push({ beat: end, value: valueAt(sorted, end, origin) })
  return orderedPoints(out.concat(values))
}
export function curveFor(t: Track, key: Parameter, takes: Take[]) {
  let out = orderedPoints(points(t, key))
  const origin = initial(t, key)
  for (const take of takes)
    for (const piece of take.segments) {
      if (piece.key === key && piece.track === t.id) out = spliceCurve(out, piece, origin)
    }
  return out
}
function overlaps(before: Track, current: Track, part: Segment) {
  const { start, end } = part.range,
    key = part.key
  const inspect = (t: Track) => {
    const p = orderedPoints(points(t, key))
    return [
      precision(valueAt(p, start, initial(t, key))),
      ...p.filter((q) => q.beat > start && q.beat < end),
      precision(valueAt(p, end, initial(t, key))),
    ]
  }
  return JSON.stringify(inspect(before)) !== JSON.stringify(inspect(current))
}
export function mergePass(base: Project, latest: Project, takes: Take[], force = false) {
  const conflicts = new Set<string>()
  const touched = new Map<string, Set<Parameter>>()
  for (const pass of takes)
    for (const p of pass.segments) {
      const t = latest.tracks.find((x) => x.id === p.track),
        old = base.tracks.find((x) => x.id === p.track)
      if (!t || !old || !channelsFor(t).includes(p.key))
        throw Error(
          'A recorded track or control is no longer available. Discard this pass and reopen the mixer.',
        )
      if (t !== old && overlaps(old, t, p)) conflicts.add(t.name + ' · ' + laneName(p.key, t))
      const keys = touched.get(p.track) || new Set<Parameter>()
      keys.add(p.key)
      touched.set(p.track, keys)
    }
  if (touched.size && JSON.stringify([base.bpm, base.tempos]) !== JSON.stringify([latest.bpm, latest.tempos]))
    conflicts.add('Tempo map')
  if (conflicts.size && !force) return { conflicts: [...conflicts], project: latest, changes: 0 }
  let changes = 0
  const tracks = latest.tracks.map((t) => {
    const keys = touched.get(t.id)
    if (!keys) return t
    let result = t
    for (const key of keys) {
      const curve = curveFor(t, key, takes)
      if (curve.length > 16384)
        throw Error(
          'The ' +
            laneName(key, t) +
            ' lane on ' +
            t.name +
            ' would exceed 16,384 points. Use a shorter pass.',
        )
      result = { ...result, ...curvePatch(result, key, curve) }
      changes++
    }
    return result
  })
  return { conflicts: [], project: changes ? { ...latest, tracks } : latest, changes }
}
export const getTrack = (p: Project, id: string) => p.tracks.find((t) => t.id === id)!
export function baseChannels(p: Project, t: Track, selected: Parameter) {
  const key = channelsFor(t).includes(selected) ? selected : 'volume'
  const ids = [t, ...p.tracks.filter((q) => q.id !== t.id && q.clips.length)]
  const list: Channel[] = ids
    .slice(0, 5)
    .map((q, j) => ({ track: q.id, key: j === 0 ? key : 'volume', mode: 'Touch' }))
  if (list.length < 4)
    for (const value of ['pan', 'cutoff', 'reverb', 'delay'] as const) {
      if (list.length >= 4) break
      if (value !== key) list.push({ track: t.id, key: value, mode: 'Touch' })
    }
  return list
}
