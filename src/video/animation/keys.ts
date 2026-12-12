import { type Channel, type Curve, type Keyframe, type Item, nano, clamp } from '../../suite/model'
import {
  atValue,
  track,
  bound,
  controls,
  portion,
  curveOf,
  previous,
  type Bezier,
  type Handle,
} from './curves'

export type Clip = Pick<Item, 'keys'>
export const channelNames: Record<Channel, string> = {
  x: 'Position X',
  y: 'Position Y',
  scale: 'Scale',
  opacity: 'Opacity',
  rotation: 'Rotation',
  w: 'Width',
  h: 'Height',
  volume: 'Volume',
}
export const colors: Record<Channel, string> = {
  x: '#ff877c',
  y: '#7edac1',
  scale: '#80cbff',
  rotation: '#ffad56',
  opacity: '#c0aaff',
  volume: '#c7f478',
  w: '#ffcd85',
  h: '#ec91c9',
}
export const units: Record<Channel, string> = {
  x: 'px',
  y: 'px',
  w: 'px',
  h: 'px',
  scale: '%',
  opacity: '%',
  volume: '%',
  rotation: '°',
}
export const factor = (ch: Channel) => (units[ch] === '%' ? 100 : 1)
export function channels(i: Item) {
  const picture: Channel[] = ['x', 'y', 'scale', 'rotation', 'opacity', 'w', 'h']
  if (i.type === 'audio') return ['volume'] as Channel[]
  if (i.type === 'video') picture.push('volume')
  if (i.type === 'adjust') return ['opacity'] as Channel[]
  return picture
}
export function startOn(i: Item) {
  const axes = channels(i)
  return axes.find((ch) => track(i, ch).length > 1) || axes.find((ch) => track(i, ch).length) || axes[0]
}
export function closest(line: Keyframe[], at: number) {
  if (!line.length) return
  const n = previous(line, at)
  if (n < 0) return line[0]
  const l = line[n],
    r = line[n + 1]
  return r && r.at - at < at - l.at ? r : l
}
function checked(keys: Keyframe[]) {
  if (keys.length > 4096) throw Error('Split the clip to add more than 4,096 keys.')
  return keys.sort((a, b) => a.at - b.at)
}
export function clean(k: Keyframe, ch: Channel) {
  if (k.values[ch] === undefined) return k
  const values = { ...k.values },
    curves = { ...k.curves }
  delete values[ch]
  delete curves[ch]
  return { ...k, values, curves: Object.keys(curves).length ? curves : undefined }
}
export function drop(i: Clip, ch: Channel, id?: string) {
  return (i.keys || [])
    .map((k) => (!id || id === k.id ? clean(k, ch) : k))
    .filter((k) => Object.keys(k.values).length)
}
function withCurve(k: Keyframe, ch: Channel, curve: Curve) {
  return { ...k, curves: { ...k.curves, [ch]: curve } }
}
export function setCurve(i: Clip, ch: Channel, id: string, curve: Curve) {
  return (i.keys || []).map((k) => (k.id === id && k.values[ch] !== undefined ? withCurve(k, ch, curve) : k))
}
function write(keys: Keyframe[], ch: Channel, id: string, at: number, n: number, curve: Curve) {
  const target = keys.find((q) => Math.abs(q.at - at) < 1e-7)
  const key: Keyframe = target || { at, id, ease: 'linear', values: {} }
  const next = withCurve({ ...key, values: { ...key.values, [ch]: bound(ch, n) } }, ch, curve)
  return checked([...keys.filter((k) => k !== target), next])
}
export function addKey(i: Item, ch: Channel, at: number, n?: number) {
  at = clamp(at, 0, i.duration)
  const line = track(i, ch),
    j = previous(line, at),
    a = line[j],
    b = line[j + 1]
  const here = closest(line, at)
  if (here && Math.abs(here.at - at) < 1e-7) {
    if (n === undefined) return i.keys || []
    return (i.keys || []).map((k) =>
      k.id === here.id ? { ...k, values: { ...k.values, [ch]: bound(ch, n) } } : k,
    )
  }
  let keys = i.keys || [],
    curve: Curve = { mode: 'smooth' }
  const original = atValue(i, ch, at)
  if (a && b) {
    keys = setCurve(i, ch, a.id, portion(ch, a, b, a.at, at))
    curve = portion(ch, a, b, at, b.at)
  }
  return write(keys, ch, nano(), at, n ?? original, curve)
}
export function span(i: Item, ch: Channel, id: string, fps: number) {
  const line = track(i, ch)
  const j = line.findIndex((k) => k.id === id),
    key = line[j]
  if (j < 0) return [0, i.duration]
  const a = line[j - 1],
    b = line[j + 1]
  return [
    a ? Math.min(key.at, (Math.floor(a.at * fps + 0.00001) + 1) / fps) : 0,
    b ? Math.max(key.at, (Math.ceil(b.at * fps - 0.00001) - 1) / fps) : i.duration,
  ]
}
export function shift(i: Item, ch: Channel, id: string, at: number, n: number, fps: number, newId = nano()) {
  const k = i.keys?.find((k) => k.id === id)
  if (!k || k.values[ch] === undefined) return i.keys || []
  const [lo, hi] = span(i, ch, id, fps)
  const where = clamp(at, lo, hi)
  if (Math.abs(k.at - where) < 1e-7) return addKey(i, ch, k.at, n)
  // Split a shared time knot when only one channel moves. If there is
  // already an unrelated knot at the destination, join it without retiming.
  const rest = drop(i, ch, id)
  return write(rest, ch, Object.keys(k.values).length > 1 ? newId : k.id, where, n, curveOf(k, ch))
}
export function bend(
  i: Item,
  ch: Channel,
  id: string,
  handle: 'a' | 'b',
  at: number,
  value: number,
  join = false,
) {
  const keys = track(i, ch),
    j = keys.findIndex((k) => k.id === id)
  const a = keys[j],
    b = keys[j + 1]
  if (!a || !b) return i.keys || []
  const c = controls(ch, a, b)
  const t = (at - a.at) / (b.at - a.at)
  const left = handle === 'a',
    end = left ? a : b,
    start = end.values[ch]!,
    v = bound(ch, value),
    dt = b.at - a.at
  const p: Handle = [left ? clamp(t, 0, c.b[0]) : clamp(t, c.a[0], 1), v - start]
  const next: Bezier = { ...c, [handle]: p }
  const updated = setCurve(i, ch, a.id, next)
  const offset = dt * (left ? p[0] : p[0] - 1)
  const u = keys[left ? j - 1 : j + 1],
    w = keys[left ? j : j + 2]
  if (!join || !u || !w || Math.abs(offset) < 1e-8) return updated
  const other = controls(ch, u, w)
  const k = left ? 'b' : 'a'
  const size = (left ? other.b[0] - 1 : other.a[0]) * (w.at - u.at)
  const dy = bound(ch, start + (size * p[1]) / offset) - start
  return setCurve({ keys: updated }, ch, u.id, { ...other, [k]: [other[k][0], dy] })
}
export const presets = [
  'Linear',
  'Ease',
  'Ease in',
  'Ease out',
  'Hold',
  'Whip',
  'Snap',
  'Back',
  'Spring',
] as const
export type Preset = (typeof presets)[number]
export function preset(ch: Channel, a: Keyframe, b: Keyframe, name: Preset): Curve {
  const first = a.values[ch]!,
    last = b.values[ch]!,
    d = last - first
  function custom(x: number, u: number, y: number, v: number): Curve {
    return {
      mode: 'bezier',
      a: [x, bound(ch, first + d * u) - first],
      b: [y, bound(ch, first + d * v) - last],
    }
  }
  switch (name) {
    case 'Whip':
      return custom(0.49, -0.12, 0.51, 1.12)
    case 'Snap':
      return custom(0.07, 0.91, 0.15, 1)
    case 'Spring':
      return custom(0.17, 1.78, 0.52, 0.86)
    case 'Back':
      return custom(0.44, -0.59, 0.78, 1)
    case 'Ease in':
      return { mode: 'in' }
    case 'Ease out':
      return { mode: 'out' }
    case 'Linear':
      return { mode: 'linear' }
    case 'Hold':
      return { mode: 'hold' }
    default:
      return { mode: 'smooth' }
  }
}
export function shapeAll(i: Clip, ch: Channel, name: Preset) {
  const keys = track(i, ch)
  const changes = new Map(keys.slice(0, -1).map((k, j) => [k.id, preset(ch, k, keys[j + 1], name)]))
  return (i.keys || []).map((k) => (changes.has(k.id) ? withCurve(k, ch, changes.get(k.id)!) : k))
}
export function automatic(i: Clip, ch: Channel) {
  const line = track(i, ch)
  const slope = (k: Keyframe, j: number) =>
    j + 1 < line.length ? (line[j + 1].values[ch]! - k.values[ch]!) / (line[j + 1].at - k.at) : 0
  const v = line.map(slope)
  // Harmonic mean keeps changing slopes continuous, with flat tangents at
  // direction changes. No unwanted overshoot or little stops on a long pan.
  const tangent = v.map((speed, j) =>
    j === 0 || speed * v[j - 1] <= 0 ? 0 : (2 * speed * v[j - 1]) / (speed + v[j - 1]),
  )
  const map = new Map<string, Bezier>()
  for (let j = 0; j + 1 < line.length; j++) {
    const length = (line[j + 1].at - line[j].at) / 3
    map.set(line[j].id, {
      mode: 'bezier',
      a: [1 / 3, tangent[j] * length],
      b: [2 / 3, -tangent[j + 1] * length],
    })
  }
  return (i.keys || []).map((k) => (map.has(k.id) ? withCurve(k, ch, map.get(k.id)!) : k))
}
export function unitCurve(ch: Channel, a: Keyframe, b: Keyframe) {
  const q = curveOf(a, ch)
  const d = b.values[ch]! - a.values[ch]!
  if (q.mode !== 'bezier') return q
  return {
    mode: 'bezier' as const,
    a: [q.a[0], q.a[1] / (d || 1)] as Handle,
    b: [q.b[0], q.b[1] / (d || 1)] as Handle,
  }
}
export function scaleTo(ch: Channel, a: Keyframe, b: Keyframe, q: Curve): Curve {
  if (q.mode !== 'bezier') return q
  const x = a.values[ch]!,
    y = b.values[ch]!,
    d = y - x
  return {
    mode: 'bezier',
    a: [q.a[0], bound(ch, x + q.a[1] * d) - x],
    b: [q.b[0], bound(ch, y + q.b[1] * d) - y],
  }
}
export function copyLine(i: Item, ch: Channel) {
  return {
    ch,
    keys: track(i, ch).map((k) => ({ position: k.at / i.duration, n: k.values[ch]!, curve: curveOf(k, ch) })),
  }
}
export type Line = ReturnType<typeof copyLine>
export function paste(i: Item, copy: Line) {
  const { ch } = copy
  const keys = drop(i, ch)
  const targets = new Map(keys.map((k) => [Math.round(k.at * 1e7), k]))
  for (const key of copy.keys) {
    const t = clamp(key.position, 0, 1) * i.duration
    const old = targets.get(Math.round(t * 1e7)) || { at: t, id: nano(), ease: 'linear' as const, values: {} }
    const next = withCurve({ ...old, values: { ...old.values, [ch]: bound(ch, key.n) } }, ch, key.curve)
    targets.set(Math.round(t * 1e7), next)
  }
  return checked([...targets.values()])
}
