import { type Item, type RampPoint, clamp } from '../suite/model'

// A ramp is drawn against the footage, not the timeline: each point is a
// source time and the speed there. Trims, splits and slips then keep the slow
// part on the same action without rewriting any points.
type Timed = Pick<Item, 'speed' | 'ramp' | 'offset' | 'start' | 'duration'>
/** A stretch of footage whose speed changes evenly from v0 to v1. */
type Piece = { s0: number; s1: number; v0: number; v1: number; t0: number; t1: number }
export const slowest = 0.1
export const fastest = 8
export const rampLimit = 64

// Speed that is linear over the footage grows geometrically over time, which
// looks even to the eye and has an exact inverse, so sound and picture agree.
const spent = (p: Piece, s: number) => {
  const k = (p.v1 - p.v0) / (p.s1 - p.s0),
    x = ((s - p.s0) * k) / p.v0
  return Math.abs(x) < 1e-9 ? (s - p.s0) / p.v0 : Math.log1p(x) / k
}
const reached = (p: Piece, t: number) => {
  const k = (p.v1 - p.v0) / (p.s1 - p.s0),
    x = k * t
  return p.s0 + (Math.abs(x) < 1e-9 ? p.v0 * t : (p.v0 * Math.expm1(x)) / k)
}
const steps = 24
const cache = new WeakMap<readonly RampPoint[], Piece[]>()
function pieces(ramp: readonly RampPoint[]) {
  const known = cache.get(ramp)
  if (known) return known
  const points = ramp.slice().sort((a, b) => a.at - b.at)
  const list: Piece[] = []
  let t = 0
  const add = (s0: number, s1: number, v0: number, v1: number) => {
    if (s1 - s0 < 1e-9) return
    const p = { s0, s1, v0, v1, t0: t, t1: t }
    p.t1 = t += spent(p, s1)
    list.push(p)
  }
  for (let j = 0; j + 1 < points.length; j++) {
    const a = points[j],
      b = points[j + 1]
    if (a.ease === 'hold') add(a.at, b.at, a.speed, a.speed)
    else if (a.ease === 'linear' || a.speed === b.speed) add(a.at, b.at, a.speed, b.speed)
    else
      for (let n = 0; n < steps; n++) {
        const at = (x: number) => a.at + (b.at - a.at) * x
        // Ease on the logarithm, so 1/4× to 1× feels like 1× to 4×.
        const v = (x: number) => a.speed * (b.speed / a.speed) ** (x * x * (3 - 2 * x))
        add(at(n / steps), at((n + 1) / steps), v(n / steps), v((n + 1) / steps))
      }
  }
  // Footage outside the points keeps the speed of the nearest one.
  const first = points[0],
    last = points.at(-1)!
  list.unshift({
    s0: first.at - 1,
    s1: first.at,
    v0: first.speed,
    v1: first.speed,
    t0: -1 / first.speed,
    t1: 0,
  })
  list.push({ s0: last.at, s1: last.at + 1, v0: last.speed, v1: last.speed, t0: t, t1: t + 1 / last.speed })
  cache.set(ramp, list)
  return list
}
function find(list: Piece[], n: number, key: 's0' | 't0') {
  let lo = 1,
    hi = list.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (list[mid][key] <= n) lo = mid + 1
    else hi = mid
  }
  return list[lo - 1]
}
const ramped = (i: Pick<Item, 'ramp'>): i is { ramp: RampPoint[] } => !!i.ramp?.length
/** Seconds of playback up to a point in the footage, from an arbitrary zero. */
function played(i: Pick<Item, 'speed' | 'ramp'>, source: number) {
  if (!ramped(i)) return source / i.speed
  const p = find(pieces(i.ramp), source, 's0')
  return (p.t0 + spent(p, source)) / i.speed
}
function footage(i: Pick<Item, 'speed' | 'ramp'>, time: number) {
  if (!ramped(i)) return time * i.speed
  const t = time * i.speed,
    p = find(pieces(i.ramp), t, 't0')
  return reached(p, t - p.t0)
}
/** The moment in the footage that shows at a timeline time. */
export const sourceTime = (i: Timed, t: number) =>
  Math.max(0, ramped(i) ? footage(i, played(i, i.offset) + t - i.start) : i.offset + (t - i.start) * i.speed)
/** The timeline time that shows a moment in the footage. */
export const timeOf = (i: Timed, source: number) =>
  ramped(i) ? i.start + played(i, source) - played(i, i.offset) : i.start + (source - i.offset) / i.speed
export const sourceEnd = (i: Timed) => sourceTime(i, i.start + i.duration)
/** The latest place this clip can start in its footage and still be full. */
export const latestOffset = (i: Timed, length: number) =>
  Math.max(0, ramped(i) ? footage(i, played(i, length) - i.duration) : length - i.duration * i.speed)
/** How fast the footage runs at a timeline time. */
export function speedAt(i: Timed, t: number) {
  if (!ramped(i)) return i.speed
  const source = sourceTime(i, t),
    p = find(pieces(i.ramp), source, 's0')
  return (p.v0 + ((p.v1 - p.v0) * (source - p.s0)) / (p.s1 - p.s0)) * i.speed
}
/**
 * Even samples of the speed for live sound, which plays straight lines between
 * them. Each is the average around its moment, so that even across a sudden
 * jump the lines use up the same footage as the picture.
 */
export function speedValues(i: Timed, from: number, length: number) {
  const count = Math.max(2, Math.ceil(length * 100) + 1),
    gap = length / (count - 1)
  return Float32Array.from({ length: count }, (_, j) => {
    const a = from + Math.max(0, j - 0.5) * gap,
      b = from + Math.min(count - 1, j + 0.5) * gap
    return (sourceTime(i, b) - sourceTime(i, a)) / (b - a)
  })
}
/** Whether a clip plays away from its own pace at all. */
export const retimes = (i: Pick<Item, 'speed' | 'ramp'>) => ramped(i) || i.speed !== 1
/** Whether its sound keeps its pitch there. Clips retimed before 2027 don't say, and change pitch. */
export const holdsPitch = (i: Pick<Item, 'speed' | 'ramp' | 'holdPitch'>) => !!i.holdPitch && retimes(i)
/** The choice to store when a clip's speed is about to change. */
export const keepPitch = (i: Item): Partial<Item> =>
  i.holdPitch !== undefined || (i.type !== 'video' && i.type !== 'audio') ? {} : { holdPitch: !retimes(i) }
export const topSpeed = (i: Pick<Item, 'speed' | 'ramp'>) =>
  i.speed * (ramped(i) ? Math.max(...i.ramp.map((p) => p.speed)) : 1)

/**
 * Change a clip's speed curve and keep the footage it shows. Its length
 * follows, and its animation stays on the same moments of the picture.
 */
export function setRamp(i: Item, points?: RampPoint[]): Item {
  const ramp = points?.length ? points.slice().sort((a, b) => a.at - b.at) : undefined
  const next = { ...i, ...keepPitch(i), ramp }
  const last = sourceEnd(i)
  const duration = clamp(timeOf(next, last) - i.start, 0.001, 86400)
  const move = <T extends { at: number }>(k: T) => ({
    ...k,
    at: clamp(timeOf(next, sourceTime(i, i.start + k.at)) - i.start, 0, duration),
  })
  const fit = (n?: number) => n && Math.min(n, duration)
  return {
    ...next,
    duration,
    keys: i.keys?.map(move),
    windows: i.windows?.map((m) => ({ ...m, keys: m.keys.map(move) })),
    fadeIn: fit(i.fadeIn),
    fadeOut: fit(i.fadeOut),
    audioIn: fit(i.audioIn),
    audioOut: fit(i.audioOut),
  }
}
export const rampShapes = {
  'Slow moment': [
    [0, 1],
    [0.32, 1],
    [0.46, 0.25],
    [0.6, 0.25],
    [0.74, 1],
    [1, 1],
  ],
  Hero: [
    [0, 3],
    [0.3, 3],
    [0.45, 0.35],
    [0.62, 0.35],
    [0.78, 3],
    [1, 3],
  ],
  'Speed up': [
    [0, 0.5],
    [1, 4],
  ],
  'Slow down': [
    [0, 4],
    [1, 0.5],
  ],
  'Jump in': [
    [0, 6],
    [0.35, 1],
    [1, 1],
  ],
  'Rush out': [
    [0, 1],
    [0.65, 1],
    [1, 6],
  ],
  Pulse: [
    [0, 2.5],
    [0.17, 0.5],
    [0.33, 2.5],
    [0.5, 0.5],
    [0.67, 2.5],
    [0.83, 0.5],
    [1, 2.5],
  ],
} satisfies Record<string, [number, number][]>
export type RampShape = keyof typeof rampShapes
export function shapeRamp(i: Item, name: RampShape, id: () => string): RampPoint[] {
  const a = i.offset,
    b = sourceEnd(i)
  return rampShapes[name].map(([x, speed]) => ({ id: id(), at: a + (b - a) * x, speed, ease: 'smooth' }))
}

/** Where a speed sits between the slowest (0) and the fastest (1). */
export const speedHeight = (speed: number) =>
  clamp((Math.log(speed) - Math.log(slowest)) / (Math.log(fastest) - Math.log(slowest)), 0, 1)
export const heightSpeed = (h: number) => slowest * (fastest / slowest) ** clamp(h, 0, 1)
/** The speed over a clip's time, drawn in a 100 by 100 box. */
export function speedLine(i: Item) {
  const n = 120
  return Array.from({ length: n + 1 }, (_, j) => {
    const v = speedAt(i, i.start + (i.duration * j) / n)
    return (j ? 'L' : 'M') + ((100 * j) / n).toFixed(1) + ' ' + (100 - 100 * speedHeight(v)).toFixed(1)
  }).join('')
}
/** Move clips that follow on the same track by as much as this one grew. */
export function follow(items: Item[], before: Item, after: Item, movable: (i: Item) => boolean) {
  const shift = after.duration - before.duration,
    stop = before.start + before.duration
  const later = items.filter(
    (q) => q.id !== before.id && q.lane === before.lane && q.start > before.start + 1e-6,
  )
  // Only clips joined to this one follow it. A gap was left there on purpose.
  const joined = Math.abs(shift) > 1e-7 && later.some((q) => q.start <= stop + 0.001)
  const moves = new Set(joined ? later.filter(movable) : [])
  return items.map((q) =>
    q.id === before.id ? after : moves.has(q) ? { ...q, start: Math.max(0, q.start + shift) } : q,
  )
}
