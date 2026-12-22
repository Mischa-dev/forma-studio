import { type MaskWindow, type WindowKey, type Item, nano } from './model'
import { canvas, draw } from './media'
import { sourceTime } from '../video/speed'

export const defaultPath: [number, number][] = [
  [0.5, 0],
  [0.95, 0.22],
  [1, 0.78],
  [0.55, 1],
  [0.06, 0.85],
  [0, 0.32],
]
export function createWindow(at = 0, index = 0, effect: MaskWindow['effect'] = 'Blur'): MaskWindow {
  return {
    id: nano(),
    name: 'Mask ' + (index + 1),
    effect,
    shape: 'Ellipse',
    strength: 0.62,
    feather: 0.09,
    color: '#20242e',
    keys: [{ x: 0.5, y: 0.5, w: 0.32, h: 0.49, at, angle: 0 }],
  }
}
export function windowAt(mask: MaskWindow, at: number): WindowKey {
  let a: WindowKey | undefined, b: WindowKey | undefined
  for (const key of mask.keys) {
    if (key.at <= at && (!a || key.at >= a.at)) a = key
    if (key.at > at && (!b || key.at < b.at)) b = key
  }
  if (!b || !a) return { ...(a || b!), at }
  const x = (at - a.at) / (b.at - a.at)
  const lerp = (v: number, w: number) => v + (w - v) * x
  return {
    at,
    x: lerp(a.x, b.x),
    y: lerp(a.y, b.y),
    w: lerp(a.w, b.w),
    h: lerp(a.h, b.h),
    angle: lerp(a.angle, b.angle),
  }
}
export function windowKey(mask: MaskWindow, key: WindowKey, fps: number) {
  const keys = mask.keys.filter((k) => Math.abs(k.at - key.at) >= 0.49 / fps)
  if (keys.length >= 4096) throw Error('This mask is at the keyframe limit. Start a new mask or remove keys.')
  return { ...mask, keys: [...keys, key].sort((a, b) => a.at - b.at) }
}
export function trimWindows(i: Item, a: number, b: number) {
  return i.windows?.map((mask) => {
    if (mask.keys.length === 1) return { ...mask, keys: [windowAt(mask, 0)] }
    const keep = mask.keys
      .filter((k) => k.at > a + 1e-7 && k.at < b - 1e-7)
      .map((k) => ({ ...k, at: k.at - a }))
    const keys = [{ ...windowAt(mask, a), at: 0 }, ...keep, { ...windowAt(mask, b), at: b - a }]
    if (keys.length > 4096) throw Error('Remove some tracking keys before extending this clip.')
    return { ...mask, keys }
  })
}
export function stillWindows(i: Item, at: number) {
  return i.windows?.map((mask) => ({
    ...mask,
    ...(mask.matte ? { still: sourceTime(i, i.start + at) } : {}),
    keys: [{ ...windowAt(mask, at), at: 0 }],
  }))
}
export function windowPath(
  c: CanvasRenderingContext2D,
  mask: MaskWindow,
  key: WindowKey,
  w: number,
  h: number,
) {
  c.save()
  c.translate(key.x * w, key.y * h)
  c.rotate((key.angle * Math.PI) / 180)
  const x = (key.w * w) / 2,
    y = (key.h * h) / 2
  c.beginPath()
  if (mask.shape === 'Ellipse') c.ellipse(0, 0, x, y, 0, 0, 2 * Math.PI)
  else if (mask.shape === 'Polygon') {
    for (const [u, v] of mask.points || defaultPath) c.lineTo((u * 2 - 1) * x, (v * 2 - 1) * y)
    c.closePath()
  } else c.rect(-x, -y, x * 2, y * 2)
  c.restore()
}
function matte(mask: MaskWindow, key: WindowKey, w: number, h: number) {
  const target = canvas(w, h),
    c = draw(target)
  const radius = mask.feather * Math.min(key.w * w, key.h * h) * 0.35
  if (radius > 0.25) c.filter = 'blur(' + Math.min(512, radius) + 'px)'
  windowPath(c, mask, key, w, h)
  c.fillStyle = '#fff'
  c.fill()
  return target
}
export const visibleWindows = (i: Item) =>
  i.windows?.some((mask) => !mask.disabled && mask.effect !== 'Track only' && mask.strength > 0)
/** Draws the outline of a tracked object, for masks that have one. */
export type Stencil = (mask: MaskWindow, w: number, h: number) => HTMLCanvasElement | undefined
export function applyWindows(
  source: HTMLCanvasElement,
  masks: MaskWindow[],
  at: number,
  showMatte?: string,
  object?: Stencil,
) {
  const w = source.width,
    h = source.height
  const ctx = draw(source)
  for (const mask of masks) {
    if (showMatte && mask.id !== showMatte) continue
    const { effect, strength: s } = mask
    if (!showMatte && (mask.disabled || effect === 'Track only' || s <= 0)) continue
    const location = windowAt(mask, at)
    const stencil = mask.shape === 'Object' ? object?.(mask, w, h) : matte(mask, location, w, h)
    if (!stencil) {
      // No object has been chosen yet, or its file is still loading.
      if (showMatte) {
        ctx.fillStyle = 'black'
        ctx.fillRect(0, 0, w, h)
      }
      continue
    }
    const outside = effect === 'Spotlight' ? !mask.invert : mask.invert
    if (showMatte) {
      ctx.save()
      ctx.clearRect(0, 0, w, h)
      ctx.drawImage(stencil, 0, 0)
      ctx.globalCompositeOperation = outside ? 'source-out' : 'destination-over'
      ctx.fillStyle = outside ? 'white' : 'black'
      ctx.fillRect(0, 0, w, h)
      if (outside) {
        ctx.globalCompositeOperation = 'destination-over'
        ctx.fillStyle = 'black'
        ctx.fillRect(0, 0, w, h)
      }
      ctx.restore()
      continue
    }
    if (effect === 'Cutout') {
      const m = draw(stencil)
      if (s < 1) {
        m.globalAlpha = 1 - s
        m.globalCompositeOperation = outside ? 'destination-out' : 'source-over'
        m.fillStyle = 'white'
        m.fillRect(0, 0, w, h)
      }
      ctx.save()
      ctx.globalCompositeOperation = outside ? 'destination-out' : 'destination-in'
      ctx.drawImage(stencil, 0, 0)
      ctx.restore()
      continue
    }
    const patch = canvas(w, h),
      g = draw(patch)
    if (effect === 'Color' || effect === 'Spotlight') {
      g.fillStyle = effect === 'Spotlight' ? '#000' : mask.color || '#111'
      g.globalAlpha = s
      g.fillRect(0, 0, w, h)
    } else if (effect === 'Mosaic') {
      const px = Math.max(1, Math.min(w, h) * (0.004 + 0.081 * s))
      const mini = canvas(w / px, h / px)
      draw(mini).drawImage(source, 0, 0, mini.width, mini.height)
      g.imageSmoothingEnabled = false
      g.drawImage(mini, 0, 0, w, h)
    } else {
      const radius = s * Math.min(w, h) * 0.052
      g.filter =
        effect === 'Blur'
          ? 'blur(' + radius + 'px)'
          : effect === 'Mono'
            ? 'grayscale(' + s + ')'
            : 'brightness(' + (1 + s * 1.8) + ')'
      g.drawImage(source, 0, 0)
    }
    g.globalAlpha = 1
    g.filter = 'none'
    g.globalCompositeOperation = outside ? 'destination-out' : 'destination-in'
    g.drawImage(stencil, 0, 0)
    ctx.save()
    ctx.globalCompositeOperation = 'source-atop'
    ctx.drawImage(patch, 0, 0)
    ctx.restore()
  }
}
