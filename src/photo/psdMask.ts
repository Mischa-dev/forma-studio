import type { Layer, LayerMaskData } from 'ag-psd'
import type { Item } from '../suite/model'
import { canvas, draw } from '../suite/media'
import { type Painter, place } from '../suite/render'
import { applyStrokes } from '../suite/strokes'

export function masked(i: Item) {
  return !!(i.maskSource || i.maskInverted || i.strokes?.some((s) => s.mode === 'show' || s.mode === 'hide'))
}
function dimensions(i: Item) {
  const scale = Math.min(1, Math.sqrt(32e6 / (i.w * i.h)), 8192 / Math.max(i.w, i.h))
  const c = canvas(i.w * scale, i.h * scale)
  return { c, scale }
}
export function readMask(l: Layer, i: Item) {
  const mask = l.mask
  if (!mask?.canvas) return
  const { c } = dimensions(i)
  const ctx = draw(c, true)
  ctx.fillStyle = mask.defaultColor ? 'white' : 'black'
  ctx.fillRect(0, 0, c.width, c.height)
  // Photoshop stores the mask in document coordinates, Forma paints in the
  // untransformed local box. This also aligns rotated live type layers.
  ctx.save()
  place(ctx, i)
  const inverse = ctx.getTransform().inverse()
  ctx.restore()
  ctx.scale(c.width / i.w, c.height / i.h)
  ctx.transform(inverse.a, inverse.b, inverse.c, inverse.d, inverse.e, inverse.f)
  ctx.drawImage(mask.canvas, mask.left ?? l.left ?? 0, mask.top ?? l.top ?? 0)
  const pixels = ctx.getImageData(0, 0, c.width, c.height)
  for (let n = 0; n < pixels.data.length; n += 4) {
    pixels.data[n + 3] = pixels.data[n]
    pixels.data[n] = pixels.data[n + 1] = pixels.data[n + 2] = 255
  }
  ctx.putImageData(pixels, 0, 0)
  return c
}
export function writeMask(
  i: Item,
  painter: Painter,
  left: number,
  top: number,
  width: number,
  height: number,
): LayerMaskData {
  const { c, scale } = dimensions(i)
  const ctx = draw(c)
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, c.width, c.height)
  const base = i.maskSource ? painter.resources.images.get(i.maskSource) : undefined
  applyStrokes(c, { ...i, maskDisabled: false, maskFeather: 0, maskDensity: 1 }, scale, true, base)
  const mask = canvas(width, height),
    dst = draw(mask)
  dst.fillStyle = 'black'
  dst.fillRect(0, 0, width, height)
  dst.translate(-left, -top)
  place(dst, i)
  dst.drawImage(c, 0, 0, i.w, i.h)
  return {
    left,
    top,
    canvas: mask,
    disabled: i.maskDisabled,
    defaultColor: 0,
    userMaskDensity: i.maskDensity ?? 1,
    userMaskFeather: (i.maskFeather || 0) * i.scale,
  }
}
