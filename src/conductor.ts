import type { Project, TempoPoint, MeterPoint, BeatUnit } from './model'

export type TimeBase = Pick<Project, 'bpm' | 'tempos'>
export type Signature = Pick<Project, 'beats' | 'beatUnit' | 'meters'>
type Segment = { beat: number; bpm: number; time: number; slope: number }
type Bar = { beat: number; beats: number; unit: BeatUnit; bar: number; size: number; tick: number }
const eps = 1e-8
export const maxTempoPoints = 8192
export const maxMeters = 1024
export function ordered<T extends { beat: number }>(rows?: T[]) {
  const sorted = (rows || []).slice().sort((a, b) => a.beat - b.beat)
  return sorted.filter((p, i) => p.beat > 0 && p.beat !== sorted[i + 1]?.beat)
}
function find<T>(values: T[], target: number, get: (entry: T) => number) {
  let low = 0,
    high = values.length
  while (low < high) {
    const n = (high + low) >> 1
    if (get(values[n]) <= target + 1e-10) low = n + 1
    else high = n
  }
  return Math.max(0, low - 1)
}
// Linear BPM ramps are linear in musical time. Integrating 60 / bpm
// gives seconds. The inverse uses expm1 to avoid drift on shallow ramps.
function elapsed(s: Segment, beat: number) {
  const n = beat - s.beat
  return s.slope ? (60 * Math.log1p((n * s.slope) / s.bpm)) / s.slope : (60 * n) / s.bpm
}
export class TempoMap {
  readonly segments: Segment[]
  constructor(readonly base: TimeBase) {
    const segments: Segment[] = [{ beat: 0, bpm: base.bpm, time: 0, slope: 0 }]
    for (const point of ordered(base.tempos)) {
      const prev = segments.at(-1)!
      if (point.ramp) prev.slope = ((point.arrival ?? point.bpm) - prev.bpm) / (point.beat - prev.beat)
      segments.push({
        beat: point.beat,
        bpm: point.bpm,
        time: prev.time + elapsed(prev, point.beat),
        slope: 0,
      })
    }
    this.segments = segments
  }
  index(beat: number) {
    return find(this.segments, beat, (x) => x.beat)
  }
  tempo(beat: number) {
    const s = this.segments[this.index(beat)]
    return s.bpm + s.slope * Math.max(0, beat - s.beat)
  }
  seconds(beat: number) {
    if (beat <= 0 || this.segments.length === 1) return (beat * 60) / this.base.bpm
    const s = this.segments[this.index(beat)]
    return s.time + elapsed(s, beat)
  }
  beat(seconds: number) {
    if (seconds <= 0 || this.segments.length === 1) return (seconds * this.base.bpm) / 60
    const s = this.segments[find(this.segments, seconds, (x) => x.time)],
      t = seconds - s.time
    const result = s.beat + (s.slope ? (s.bpm * Math.expm1((s.slope * t) / 60)) / s.slope : (t * s.bpm) / 60)
    const grid = Math.round(result * 1024) / 1024
    return Math.abs(result - grid) < 1e-10 ? grid : result
  }
  span(a: number, b: number) {
    return this.segments.length === 1 ? ((b - a) * 60) / this.base.bpm : this.seconds(b) - this.seconds(a)
  }
  advance(start: number, time: number) {
    return this.beat(this.seconds(start) + time)
  }
  // A constant-rate region can share the usual whole-sample stretch cache
  // even when other parts of the song have tempo automation.
  steady(start: number, end: number) {
    const n = this.index(start)
    return !this.segments[n].slope && (!this.segments[n + 1] || this.segments[n + 1].beat >= end - eps)
      ? this.segments[n].bpm
      : undefined
  }
  // Points at changes, and intermediate samples for Web Audio envelopes and MIDI.
  samples(start: number, end: number, density = 1, limit = 32768) {
    const events: number[] = []
    if (!Number.isFinite(end)) end = this.segments.at(-1)!.beat
    const weights = this.segments.map((s, k) => {
      const last = Math.min(end, this.segments[k + 1]?.beat ?? end)
      const delta = last - Math.max(start, s.beat)
      return !s.slope || delta <= 0
        ? 0
        : Math.min(Math.ceil(delta * 12), Math.ceil(Math.abs(delta * s.slope) * density))
    })
    const ratio = Math.min(
      1,
      Math.max(0, limit - this.segments.length) /
        Math.max(
          1,
          weights.reduce((a, b) => a + b, 0),
        ),
    )
    for (let k = this.index(start); k < this.segments.length; k++) {
      const s = this.segments[k]
      if (s.beat >= end + eps) break
      if (s.beat > start + eps) events.push(s.beat)
      const last = Math.min(end, this.segments[k + 1]?.beat ?? end)
      const first = Math.max(start, s.beat)
      const count = Math.floor(weights[k] * ratio)
      for (let n = 1; n < count; n++) events.push(first + ((last - first) * n) / count)
    }
    return events
  }
}
const tempos = new WeakMap<TempoPoint[], TempoMap>()
const singles = new Map<number, TempoMap>()
export function timing(p: TimeBase | number): TempoMap {
  const bpm = typeof p === 'number' ? p : p.bpm
  const points = typeof p === 'number' ? undefined : p.tempos
  if (!points?.length) {
    const prev = singles.get(bpm)
    if (prev) return prev
    const map = new TempoMap({ bpm })
    if (singles.size >= 256) singles.clear()
    singles.set(bpm, map)
    return map
  }
  const prev = tempos.get(points)
  if (prev && prev.base.bpm === bpm) return prev
  const map = new TempoMap({ bpm, tempos: points })
  tempos.set(points, map)
  return map
}
export function transportBeat(
  p: TimeBase & { loopStart: number; loopEnd: number },
  start: number,
  elapsedSeconds: number,
  loop: boolean,
) {
  const c = timing(p),
    until = c.seconds(start) + Math.max(0, elapsedSeconds)
  const { loopStart: a, loopEnd: b } = p
  if (!loop || b - a < 0.01 || until < c.seconds(b) - 1e-9) return c.beat(until)
  const length = c.span(a, b)
  const offset = Math.max(0, until - c.seconds(b)) % length
  return length - offset < 1e-9 ? a : c.advance(a, offset)
}

export class MeterMap {
  readonly bars: Bar[]
  constructor(readonly base: Signature) {
    const unit = base.beatUnit ?? 4
    const bars: Bar[] = [
      { beat: 0, bar: 0, beats: base.beats, unit, tick: 4 / unit, size: (4 * base.beats) / unit },
    ]
    for (const m of ordered(base.meters)) {
      const prev = bars.at(-1)!
      const bar = prev.bar + Math.max(1, Math.ceil((m.beat - prev.beat) / prev.size - eps))
      bars.push({
        beat: m.beat,
        bar,
        unit: m.unit,
        beats: m.beats,
        size: (4 * m.beats) / m.unit,
        tick: 4 / m.unit,
      })
    }
    this.bars = bars
  }
  at(beat: number) {
    return this.bars[find(this.bars, beat, (x) => x.beat)]
  }
  bar(beat: number) {
    const m = this.at(beat)
    return m.bar + Math.floor((beat - m.beat) / m.size + eps)
  }
  start(bar: number) {
    const m = this.bars[find(this.bars, bar, (x) => x.bar)]
    return m.beat + (bar - m.bar) * m.size
  }
  // These two functions are inverses, including a short bar before a change.
  barsAt(beat: number) {
    const bar = this.bar(beat),
      start = this.start(bar)
    return bar + (beat - start) / (this.start(bar + 1) - start)
  }
  beatAt(bar: number) {
    const i = Math.floor(bar),
      start = this.start(i)
    return start + (bar - i) * (this.start(i + 1) - start)
  }
  floor(beat: number) {
    return this.start(this.bar(beat))
  }
  ceil(beat: number) {
    const bar = this.bar(beat)
    return this.start(bar + (beat - this.start(bar) > eps ? 1 : 0))
  }
  position(beat: number) {
    const m = this.at(beat),
      bar = this.bar(beat)
    const within = (beat - this.start(bar)) / m.tick
    const unit = Math.floor(within + eps)
    return [bar + 1, unit + 1, Math.floor((within - unit) * 4 + eps) + 1]
      .map((n) => String(n).padStart(2, '0'))
      .join('.')
  }
  clicks(from: number, to: number, emit: (beat: number, down: boolean) => void) {
    for (let k = find(this.bars, from, (x) => x.beat); k < this.bars.length; k++) {
      const m = this.bars[k]
      if (m.beat >= to) break
      const last = Math.min(to, this.bars[k + 1]?.beat ?? to)
      for (
        let n = Math.max(0, Math.ceil((from - m.beat) / m.tick - 1e-6));
        m.beat + n * m.tick < last - 1e-6;
        n++
      )
        emit(m.beat + n * m.tick, n % m.beats === 0)
    }
  }
}
const meters = new WeakMap<MeterPoint[], MeterMap>(),
  singleMeters = new Map<string, MeterMap>()
export function meter(p: Signature) {
  const beats = p.beats,
    beatUnit = p.beatUnit
  const list = p.meters
  if (!list?.length) {
    const key = beats + '/' + (beatUnit || 4)
    if (!singleMeters.has(key)) singleMeters.set(key, new MeterMap({ beats, beatUnit }))
    return singleMeters.get(key)!
  }
  const old = meters.get(list)
  if (old && old.base.beats === beats && old.base.beatUnit === beatUnit) return old
  const map = new MeterMap({ beats, beatUnit, meters: list })
  meters.set(list, map)
  return map
}

export function tempoPath(
  p: Pick<Project, 'bpm' | 'tempos'>,
  x: (beat: number) => number,
  y: (bpm: number) => number,
  last: number,
) {
  let result = 'M' + x(0) + ' ' + y(p.bpm)
  for (const pt of ordered(p.tempos)) {
    if (pt.beat > last) break
    if (pt.ramp) result += 'L' + x(pt.beat) + ' ' + y(pt.arrival ?? pt.bpm)
    else result += 'H' + x(pt.beat)
    result += 'V' + y(pt.bpm)
  }
  return result + 'H' + x(last)
}
/** The first and last pages of a region may be partial bars. */
export function clipPages(grid: MeterMap, clip: { start: number; duration: number }) {
  const first = grid.bar(clip.start)
  const count = Math.max(1, Math.ceil(grid.barsAt(clip.start + clip.duration) - eps) - first)
  const pageAt = (offset: number) => Math.max(0, Math.min(count - 1, grid.bar(clip.start + offset) - first))
  const offsetAt = (page: number) =>
    page <= 0 ? 0 : page >= count ? clip.duration : grid.start(first + page) - clip.start
  return { count, pageAt, offsetAt }
}
