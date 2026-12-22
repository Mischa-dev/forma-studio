import type { Item, MaskWindow } from './model'
import { type Resources, canvas, draw } from './media'
import { drawSource } from './render'
import { distort } from './warp'
import { sourceTime } from '../video/speed'

/** The object under a mask as white on nothing, at the size of the clip's picture. */
export function objectStencil(
  media: { mattes: Pick<Resources['mattes'], 'get'> },
  i: Item,
  mask: MaskWindow,
  t: number,
  w: number,
  h: number,
) {
  const matte = mask.matte ? media.mattes.get(mask.matte) : undefined
  if (!matte) return
  const at = i.type === 'video' ? sourceTime(i, t) : (mask.still ?? matte.times[0])
  const [, , sw, sh] = i.sourceRect || [0, 0, 1, 1]
  // Large pictures are followed at 1600 pixels at most, which the eye can't tell from more.
  const long = Math.min(1600, Math.max(w / sw, h / sh)),
    k = long / Math.max(matte.width, matte.height)
  const W = Math.max(1, Math.round(matte.width * k)),
    H = Math.max(1, Math.round(matte.height * k))
  const alpha = matte.sample(at, W, H, mask.edge)
  const small = canvas(W, H),
    g = draw(small, true)
  const image = g.createImageData(W, H)
  const pixels = new Uint32Array(image.data.buffer)
  for (let n = 0; n < alpha.length; n++) if (alpha[n]) pixels[n] = (alpha[n] << 24) | 0xffffff
  g.putImageData(image, 0, 0)
  const out = canvas(w, h),
    ctx = draw(out)
  const radius = mask.feather * Math.min(w, h) * 0.06
  if (radius > 0.25) ctx.filter = 'blur(' + radius + 'px)'
  ctx.scale(w / i.w, h / i.h)
  ctx.imageSmoothingQuality = 'high'
  drawSource(ctx, i, small)
  if (i.warp) distort(out, i.warp)
  return out
}

/** Where the source picture lands in the clip, for a source of this shape. Both run from 0 to 1. */
function mapping(i: Item, width: number, height: number) {
  const [sx, sy, sw, sh] = i.sourceRect || [0, 0, 1, 1]
  const a = sw * width,
    b = sh * height
  const m = (i.fit === 'cover' ? Math.max : Math.min)(i.w / a, i.h / b)
  const fill = !i.fit || i.fit === 'stretch'
  const kx = (fill ? 1 : (m * a) / i.w) / sw,
    ky = (fill ? 1 : (m * b) / i.h) / sh
  return { kx, ky, x: 0.5 - kx * (sx + sw / 2), y: 0.5 - ky * (sy + sh / 2) }
}
type Size = { width: number; height: number }
export function toSource(i: Item, { width, height }: Size, x: number, y: number): [number, number] {
  const m = mapping(i, width, height)
  return [(x - m.x) / m.kx, (y - m.y) / m.ky]
}
export function fromSource(i: Item, { width, height }: Size, x: number, y: number): [number, number] {
  const m = mapping(i, width, height)
  return [m.x + x * m.kx, m.y + y * m.ky]
}
