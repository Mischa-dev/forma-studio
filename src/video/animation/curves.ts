import {
  type Channel,
  type Curve,
  type Keyframe,
  type Item,
  clamp,
  itemDimensions,
  linearChannels,
  nano,
} from '../../suite/model'
export const limits: Record<Channel, [number, number]> = {
  x: [-1e6, 1e6],
  y: [-1e6, 1e6],
  w: [itemDimensions.min, itemDimensions.max],
  h: [itemDimensions.min, itemDimensions.max],
  scale: [0.001, 100],
  opacity: [0, 1],
  rotation: [-36000, 36000],
  volume: [0, 4],
}
export const bound = (ch: Channel, n: number) => clamp(n, ...limits[ch])
export const modes = ['linear', 'smooth', 'in', 'out', 'hold'] as const
export type Bezier = Extract<Curve, { mode: 'bezier' }>
export type Handle = Bezier['a']
export type Segment = [Handle, Handle, Handle, Handle]
export const curveOf = (k: Keyframe, ch: Channel): Curve => k.curves?.[ch] || { mode: k.ease }
const cache = new WeakMap<readonly Keyframe[], Map<Channel, Keyframe[]>>()
const empty: Keyframe[] = []
export function track(i: Pick<Item, 'keys'>, ch: Channel): Keyframe[] {
  const keys = i.keys
  if (!keys?.length) return empty
  let map = cache.get(keys)
  if (!map) cache.set(keys, (map = new Map()))
  const found = map.get(ch)
  if (found) return found
  const ordered = keys.filter((k) => k.values[ch] !== undefined).sort((a, b) => a.at - b.at)
  const list = ordered.filter((k, j) => ordered[j + 1]?.at !== k.at)
  map.set(ch, list)
  return list
}
export function previous(list: Keyframe[], at: number) {
  let lo = 0,
    hi = list.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (list[mid].at <= at + 1e-8) lo = mid + 1
    else hi = mid
  }
  return lo - 1
}
export function ease(n: number, v: Keyframe['ease']) {
  const x = clamp(n, 0, 1)
  return v === 'hold'
    ? x >= 1
      ? 1
      : 0
    : v === 'in'
      ? x * x
      : v === 'out'
        ? 1 - (1 - x) ** 2
        : v === 'smooth'
          ? x * x * (3 - 2 * x)
          : x
}
const cubic = (a: number, b: number, c: number, d: number, s: number) => {
  const r = 1 - s
  return r * r * (a * r + 3 * b * s) + s * s * (c * 3 * r + d * s)
}
function derivative(a: number, b: number, c: number, d: number, s: number) {
  const r = 1 - s
  return 3 * (r * r * (b - a) + 2 * r * s * (c - b) + s * s * (d - c))
}
// Invert monotone time with a safeguarded Newton step. Horizontal handles
// may touch both edges, and crossing handles can have a flat midpoint.
export function param(x: number, a: number, b: number) {
  if (x <= 0 || x >= 1) return clamp(x, 0, 1)
  if (Math.abs(a - 1 / 3) < 1e-10 && Math.abs(b - 2 / 3) < 1e-10) return x
  let lo = 0,
    hi = 1,
    s = x
  for (let n = 0; n < 32; n++) {
    const err = cubic(0, a, b, 1, s) - x
    if (Math.abs(err) < 1e-12) return s
    if (err > 0) hi = s
    else lo = s
    const slope = derivative(0, a, b, 1, s)
    const next = slope > 1e-9 ? s - err / slope : NaN
    s = next > lo && next < hi ? next : (lo + hi) / 2
  }
  return s
}
export function controls(ch: Channel, left: Keyframe, right: Keyframe): Bezier {
  const q = curveOf(left, ch)
  const a = left.values[ch]!,
    b = right.values[ch]!,
    d = b - a
  if (q.mode === 'bezier') {
    return { mode: 'bezier', a: [q.a[0], bound(ch, a + q.a[1]) - a], b: [q.b[0], bound(ch, b + q.b[1]) - b] }
  }
  const u = q.mode === 'linear' ? d / 3 : q.mode === 'out' ? (2 * d) / 3 : 0
  const v = q.mode === 'linear' ? -d / 3 : q.mode === 'in' ? (-2 * d) / 3 : 0
  return { mode: 'bezier', a: [1 / 3, u], b: [2 / 3, v] }
}
export function segment(ch: Channel, left: Keyframe, right: Keyframe): Segment {
  const q = controls(ch, left, right)
  const a = left.values[ch]!,
    b = right.values[ch]!,
    dt = right.at - left.at
  return [
    [left.at, a],
    [left.at + q.a[0] * dt, a + q.a[1]],
    [left.at + q.b[0] * dt, b + q.b[1]],
    [right.at, b],
  ]
}
function value(ch: Channel, l: Keyframe, r: Keyframe, amount: number) {
  const q = curveOf(l, ch)
  const a = l.values[ch]!,
    b = r.values[ch]!
  if (q.mode !== 'bezier') return a + (b - a) * ease(amount, q.mode)
  const t = param(amount, q.a[0], q.b[0])
  // Constrain the handles as well as the result. This keeps opacity, gain,
  // and dimensions safe even for an imported or retargeted motion preset.
  return bound(ch, cubic(a, bound(ch, a + q.a[1]), bound(ch, b + q.b[1]), b, t))
}
export function atValue(i: Item, ch: Channel, at: number) {
  const line = track(i, ch)
  const j = previous(line, at),
    l = line[j],
    r = line[j + 1]
  if (!l) return r?.values[ch] ?? i[ch]
  if (!r) return l.values[ch]!
  // The panel can reuse a key within one 1e-7 s tick of the exact frame.
  // In/Out exports also round the sequence start separately. Allow both
  // ticks at a Hold transition, but never skip the left key itself.
  if (r.at - at < 2e-7 && at - l.at > 2e-7 && curveOf(l, ch).mode === 'hold') return r.values[ch]!
  return value(ch, l, r, (at - l.at) / (r.at - l.at))
}
export function speed(i: Item, ch: Channel, at: number) {
  const keys = track(i, ch),
    j = previous(keys, at)
  if (j < 0 || j + 1 >= keys.length) return 0
  const l = keys[j],
    r = keys[j + 1]
  if (curveOf(l, ch).mode === 'hold') return 0
  const c = controls(ch, l, r)
  const t = param((at - l.at) / (r.at - l.at), c.a[0], c.b[0])
  const dy = r.values[ch]! - l.values[ch]!
  return (
    derivative(0, c.a[1], dy + c.b[1], dy, t) /
    (Math.max(0.00001, derivative(0, c.a[0], c.b[0], 1, t)) * (r.at - l.at))
  )
}
function mix(a: Handle, b: Handle, t: number): Handle {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
}
function split([a, b, c, d]: Segment, t: number): [Segment, Segment] {
  const e = mix(a, b, t),
    f = mix(b, c, t),
    g = mix(c, d, t)
  const h = mix(e, f, t),
    j = mix(f, g, t),
    p = mix(h, j, t)
  return [
    [a, e, h, p],
    [p, j, g, d],
  ]
}
function normalize([a, b, c, d]: Segment): Bezier {
  const duration = Math.max(1e-12, d[0] - a[0])
  return {
    mode: 'bezier',
    a: [clamp((b[0] - a[0]) / duration, 0, 1), clamp(b[1] - a[1], -2e6, 2e6)],
    b: [clamp((c[0] - a[0]) / duration, 0, 1), clamp(c[1] - d[1], -2e6, 2e6)],
  }
}
// Keep an exact sub-curve for cuts and inserted keys. Reapplying a smooth
// ease on each half would introduce a false stop at every split.
export function portion(ch: Channel, left: Keyframe, right: Keyframe, from: number, to: number): Curve {
  const q = curveOf(left, ch)
  if (q.mode === 'hold' || q.mode === 'linear' || (from <= left.at && to >= right.at)) return q
  const p = segment(ch, left, right)
  const k = controls(ch, left, right),
    t = right.at - left.at
  const start = param((from - left.at) / t, k.a[0], k.b[0]),
    stop = param((to - left.at) / t, k.a[0], k.b[0])
  const first = stop < 1 ? split(p, stop)[0] : p
  return normalize(start > 0 ? split(first, start / Math.max(stop, 1e-12))[1] : first)
}
export function slicedKeys(i: Item, from: number, to: number) {
  if (!i.keys?.length) return i.keys
  const keys = i.keys
    .filter((k) => k.at >= from - 1e-8 && k.at <= to + 1e-8)
    .map((k) => ({ ...k, at: clamp(k.at - from, 0, to - from) }))
    .sort((a, b) => a.at - b.at)
  const first = from > 1e-8 && from < i.duration - 1e-8,
    last = to < i.duration - 1e-8 && to > 1e-8
  if (!first && !last) return keys
  function boundary(t: number) {
    const at = t - from,
      found = keys.findLast((k) => Math.abs(k.at - at) < 1e-8)
    if (found) return found
    const key: Keyframe = { id: nano(), at, ease: 'linear', values: {} }
    keys.push(key)
    return key
  }
  for (const ch of linearChannels) {
    const old = track(i, ch)
    if (!old.length) continue
    for (const t of [from, to]) {
      if (t === from ? !first : !last) continue
      const point = boundary(t)
      if (point.values[ch] === undefined) point.values = { ...point.values, [ch]: atValue(i, ch, t) }
    }
    const line = keys.filter((k) => k.values[ch] !== undefined).sort((a, b) => a.at - b.at)
    for (const j of new Set([0, line.length - 2])) {
      if (j < 0 || j >= line.length - 1) continue
      const a = line[j],
        b = line[j + 1],
        start = a.at + from,
        stop = b.at + from
      const pos = previous(old, start),
        left = old[pos],
        right = old[pos + 1]
      if (!left || !right) {
        // A hold before the first key or after the last has no hidden velocity.
        if (a.values[ch] === b.values[ch]) a.curves = { ...a.curves, [ch]: { mode: 'linear' } }
        continue
      }
      if (Math.abs(start - left.at) < 1e-8 && Math.abs(stop - right.at) < 1e-8) continue
      const q = portion(ch, left, right, start, stop)
      a.curves = { ...a.curves, [ch]: q }
    }
  }
  return keys.sort((a, b) => a.at - b.at)
}
export function scaleCurves(k: Keyframe, factor: Partial<Record<Channel, number>>) {
  if (!k.curves) return undefined
  const result = { ...k.curves }
  for (const ch of linearChannels) {
    const q = result[ch],
      scale = factor[ch]
    if (q?.mode !== 'bezier' || scale === undefined) continue
    result[ch] = {
      mode: 'bezier',
      a: [q.a[0], clamp(q.a[1] * scale, -2e6, 2e6)],
      b: [q.b[0], clamp(q.b[1] * scale, -2e6, 2e6)],
    }
  }
  return result
}
