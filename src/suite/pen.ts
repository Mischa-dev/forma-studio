import { type Point, type StrokePoint, clamp } from './model'

/** A pen's lean: 0 while it is held as for writing, 1 when laid nearly flat. */
export type Lean = { t: number; a: number }
export function leanOf(e: PointerEvent): Lean | undefined {
  let up = e.altitudeAngle,
    a = e.azimuthAngle
  if (up === undefined || a === undefined) {
    const x = Math.tan((clamp(e.tiltX || 0, -89, 89) * Math.PI) / 180),
      y = Math.tan((clamp(e.tiltY || 0, -89, 89) * Math.PI) / 180)
    up = Math.atan2(1, Math.hypot(x, y))
    a = Math.atan2(y, x)
  }
  const t = clamp((0.87 - up) / 0.6, 0, 1)
  return t ? { t, a } : undefined
}

export const pressureFeels = ['Light', 'Normal', 'Firm'] as const
export type PressureFeel = (typeof pressureFeels)[number]
/** A light feel reaches full width without pressing hard. */
export const feel = (p: number, how: PressureFeel) =>
  clamp(p, 0.01, 1) ** (how === 'Light' ? 0.6 : how === 'Firm' ? 1.6 : 1)

/**
 * Steadies a shaky line. The paint follows the hand from a short way behind and
 * catches up at the end. The distance is what counts, so a slow or fast pen, or
 * one that reports more often, draws the same line.
 */
export class Steady {
  private hand: StrokePoint
  private paint: StrokePoint
  constructor(
    start: StrokePoint,
    /** How far behind the paint runs. */
    private behind: number,
  ) {
    this.hand = this.paint = start
  }
  add(q: StrokePoint): StrokePoint[] {
    const from = this.hand,
      length = Math.hypot(q.x - from.x, q.y - from.y)
    this.hand = q
    if (this.behind <= 0) return [(this.paint = q)]
    if (!length) return []
    const out: StrokePoint[] = [],
      n = clamp(Math.ceil((length / this.behind) * 3), 1, 40),
      keep = Math.exp(-length / n / this.behind),
      // Where the paint settles, measured back from the hand.
      dx = ((q.x - from.x) / length) * this.behind,
      dy = ((q.y - from.y) / length) * this.behind
    for (let k = 1; k <= n; k++) {
      const at = (j: number, a: number, b: number) => a + ((b - a) * j) / n
      const follow = (paint: number, a: number, b: number, lag: number) =>
        at(k, a, b) - lag + (paint - at(k - 1, a, b) + lag) * keep
      const last = this.paint
      this.paint = {
        ...q,
        x: follow(last.x, from.x, q.x, dx),
        y: follow(last.y, from.y, q.y, dy),
        ...(q.p === undefined ? {} : { p: (last.p ?? q.p) * keep + q.p * (1 - keep) }),
      }
      out.push(this.paint)
    }
    return out
  }
  /** Draw the rest of the way to the hand. `thin` lets the line end in a point. */
  finish(thin = false): StrokePoint[] {
    const { hand, paint } = this,
      length = Math.hypot(hand.x - paint.x, hand.y - paint.y)
    if (!length || this.behind <= 0) return []
    this.paint = hand
    return Array.from({ length: 6 }, (_, k) => {
      const t = (k + 1) / 6
      const p = thin ? (paint.p ?? 1) * (1 - 0.92 * t) : hand.p === undefined ? undefined : (paint.p ?? hand.p)
      return {
        ...hand,
        x: paint.x + (hand.x - paint.x) * t,
        y: paint.y + (hand.y - paint.y) * t,
        ...(p === undefined ? {} : { p }),
      }
    })
  }
}

/** Stands in for pen pressure with a mouse or finger: faster is thinner. */
export class SpeedPressure {
  private p = 0.12
  private last: Point & { time: number }
  constructor(start: Point, time: number) {
    this.last = { ...start, time }
  }
  get now() {
    return this.p
  }
  /** Screen pixels and milliseconds. */
  add(q: Point, time: number) {
    const d = Math.hypot(q.x - this.last.x, q.y - this.last.y),
      speed = d / Math.max(1, time - this.last.time)
    this.last = { x: q.x, y: q.y, time }
    const aim = 1 - 0.72 * clamp(speed / 3.2, 0, 1)
    return (this.p += (aim - this.p) * (1 - Math.exp(-d / 34)))
  }
}
