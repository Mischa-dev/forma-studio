import type { Item, Keyframe, MaskWindow } from '../suite/model'
import { nano } from '../suite/model'
import { toWorld } from '../suite/geometry'
import { tween } from './timeline'
import { windowAt } from '../suite/windows'

export type Steady = 'Smooth' | 'Pin'
export function stabilize(i: Item, mask: MaskWindow, mode: Steady, strength: number, margin: number) {
  if (i.type !== 'video' || i.locked || mask.keys.length < 2)
    throw Error('Track a point across at least two frames first.')
  if (
    !Number.isFinite(strength) ||
    !Number.isFinite(margin) ||
    strength < 0 ||
    strength > 100 ||
    margin < 0 ||
    margin > 40
  )
    throw Error('Check the correction and crop amounts.')
  if (
    i.keys?.some(
      (k) =>
        k.values.x !== undefined || k.values.y !== undefined || (margin > 0 && k.values.scale !== undefined),
    )
  )
    throw Error(
      'This clip already has position or crop animation. Use a clean copy or turn off extra zoom for a scale-only animation.',
    )
  const scaled = { ...i, scale: i.scale * (1 + margin / 100) }
  if (scaled.scale > 100) throw Error('Reduce the zoom amount.')
  const times = [...new Set(mask.keys.map((k) => k.at).filter((t) => t >= 0 && t <= i.duration))].sort(
    (a, b) => a - b,
  )
  if (times.length < 2) throw Error('Track inside the current clip first.')
  const first = times[0],
    last = times.at(-1)!
  const keys = new Map<number, Keyframe>((i.keys || []).map((k) => [k.at, k]))
  if (keys.size !== (i.keys?.length || 0))
    throw Error('Combine keys at the same timestamp before stabilizing.')
  const at = (t: number) => {
    const target = tween(scaled, i.start + t),
      m = windowAt(mask, t)
    return toWorld(target, { x: target.w * m.x, y: target.h * m.y })
  }
  const points = times.map((t) => ({ t, ...at(t) }))
  // Smooth short excursions while retaining the broad camera pan. A pin
  // instead holds the tracked feature at its original world position.
  const correction = (t: number) => {
    const pos = at(t)
    let x = points[0].x,
      y = points[0].y
    if (mode === 'Smooth') {
      let sum = 0
      x = 0
      y = 0
      for (const p of points) {
        const delta = Math.abs(t - p.t)
        if (delta > 0.28) continue
        const weight = Math.exp(-0.5 * (delta / 0.11) ** 2)
        x += p.x * weight
        y += p.y * weight
        sum += weight
      }
      if (!sum) return { x: i.x, y: i.y }
      x /= sum
      y /= sum
    }
    return { x: i.x + ((x - pos.x) * strength) / 100, y: i.y + ((y - pos.y) * strength) / 100 }
  }
  const all = new Set([...times, ...[...keys.keys()].filter((t) => t >= first && t <= last)])
  for (const t of all) {
    const prev = keys.get(t)
    const { x, y } = correction(t)
    if (!Number.isFinite(x) || !Number.isFinite(y) || Math.max(Math.abs(x), Math.abs(y)) > 1e6)
      throw Error('Move the video closer to the frame before correcting it.')
    keys.set(t, {
      id: prev?.id || nano(),
      at: t,
      ease: prev?.ease || 'linear',
      curves: { ...prev?.curves, x: { mode: 'linear' }, y: { mode: 'linear' } },
      values: { ...prev?.values, x, y },
    })
  }
  if (keys.size > 4096) throw Error('Split this shot before adding more than 4,096 keys.')
  return { ...scaled, keys: [...keys.values()].sort((a, b) => a.at - b.at) }
}
