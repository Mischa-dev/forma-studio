import { type Doc, type Item, type MaskWindow, type Keyframe, nano, clamp } from '../suite/model'
import { windowAt } from '../suite/windows'
import { toWorld } from '../suite/geometry'
import { end, tween, unlocked } from './timeline'

export function followers(d: Doc, source: Item) {
  return d.items.filter(
    (q) =>
      q !== source &&
      q.id !== source.id &&
      ['image', 'text', 'caption', 'shape', 'motion', 'path', 'video'].includes(q.type) &&
      unlocked(d, q) &&
      q.start < end(source) &&
      end(q) > source.start,
  )
}
// Bake in document coordinates. A label keeps its own rotation, opacity,
// scale and timing, and the result remains editable even if the source
// clip or tracking mask is later removed.
export function copyMotion(d: Doc, source: Item, mask: MaskWindow, to: string, center: boolean) {
  const target = followers(d, source).find((q) => q.id === to)
  if (!target || !unlocked(d, source))
    throw Error('The target must be an unlocked graphic that overlaps the clip.')
  const a = Math.max(source.start, target.start),
    b = Math.min(end(target), end(source))
  const position = (t: number) => {
    const i = tween(source, t),
      m = windowAt(mask, t - source.start)
    return toWorld(i, { x: i.w * m.x, y: i.h * m.y })
  }
  const origin = position(a),
    old = tween(target, a)
  const dx = center ? 0 : old.x - origin.x,
    dy = center ? 0 : old.y - origin.y
  // For long shots keep all manually/sampled keys, adding intermediate
  // samples between them for source transforms and smooth motion curves.
  const times = new Set<number>([a, b])
  for (const k of [...mask.keys, ...(source.keys || [])]) {
    const t = source.start + k.at
    if (t > a && t < b) times.add(t)
  }
  const stride = Math.max(1, Math.ceil(((b - a) * d.fps) / 2000))
  if (source.keys?.length) for (let j = stride; j < (b - a) * d.fps; j += stride) times.add(a + j / d.fps)
  const keys: Keyframe[] = []
  const oldKeys = new Map<number, Keyframe>()
  for (const k of target.keys || []) {
    const t = target.start + k.at
    if (t < a - 1e-7 || t > b + 1e-7) {
      keys.push(k)
      continue
    }
    oldKeys.set(Math.round((t - a) * d.fps), k)
    times.add(t)
  }
  const marked = new Map<number, number>()
  for (const t of [...times].sort((x, y) => x - y)) marked.set(Math.round((t - a) * d.fps), t)
  if (marked.size + keys.length > 4096)
    throw Error('Split the target at a cut before copying a motion path with over 4,096 keys.')
  for (const [frame, t] of marked) {
    const q = oldKeys.get(frame)
    const p = position(t)
    const x = clamp(p.x + dx, -1e6, 1e6),
      y = clamp(p.y + dy, -1e6, 1e6)
    keys.push({
      curves: q?.curves ? { ...q.curves, x: { mode: 'linear' }, y: { mode: 'linear' } } : undefined,
      id: q?.id || nano(),
      at: clamp(t - target.start, 0, target.duration),
      ease: q?.ease || 'linear',
      values: { ...q?.values, x, y },
    })
  }
  return { ...target, keys: keys.sort((a, b) => a.at - b.at) }
}
