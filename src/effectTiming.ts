import type { TempoMap } from './conductor'

export type FxWindow = { map: TempoMap; from: number; to: number; at: number; chase: boolean }
const epsilon = 1e-8
// Read the signal from exactly n beats ago, even if the tap straddles a
// tempo jump. Within two constant-tempo regions the delay changes linearly
// in wall time. Subdivide only where either cursor is inside a ramp.
export function echoTime(param: AudioParam, n: number, { map, from, to, at, chase }: FxWindow) {
  if (chase) param.cancelScheduledValues(at)
  if (!chase && map.steady(from - n, to)) return
  const delay = (x: number) => map.span(x - n, x)
  param.setValueAtTime(delay(from), at)
  let cursor = from
  while (cursor < to - epsilon) {
    const i = map.index(cursor),
      j = map.index(cursor - n)
    const next = Math.min(
      to,
      map.segments[i + 1]?.beat ?? Infinity,
      (map.segments[j + 1]?.beat ?? Infinity) + n,
      cursor < n - epsilon ? n : Infinity,
    )
    const duration = map.span(cursor, next)
    const moving = map.segments[i].slope !== 0 || (cursor >= n && map.segments[j].slope !== 0)
    const count = moving ? Math.max(1, Math.ceil(duration / 0.015)) : 1
    for (let k = 1; k <= count; k++) {
      const b = k === count ? next : map.advance(cursor, (duration * k) / count)
      param.linearRampToValueAtTime(delay(b), at + map.span(from, b))
    }
    if (next <= cursor) break
    cursor = next
  }
}
// A linear BPM ramp in beats is exponential in seconds. Using the exact
// curve for playbackRate keeps rhythmic modulators in phase with notes.
export function cycleRate(param: AudioParam, scale: number, { map, from, to, at, chase }: FxWindow) {
  if (chase) param.cancelScheduledValues(at)
  if (!chase && map.segments.length === 1) return
  let cursor = from
  while (cursor < to - epsilon) {
    const i = map.index(cursor)
    const seg = map.segments[i],
      next = Math.min(to, map.segments[i + 1]?.beat ?? Infinity)
    param.setValueAtTime(scale * map.tempo(cursor), at + map.span(from, cursor))
    if (seg.slope)
      param.exponentialRampToValueAtTime(
        scale * (seg.bpm + seg.slope * (next - seg.beat)),
        at + map.span(from, next),
      )
    if (next <= cursor) break
    cursor = next
  }
}
