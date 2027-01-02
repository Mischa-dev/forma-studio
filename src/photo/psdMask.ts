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
/** Whether a mask does anything this close to its edges. */
function meetsEdge(c: HTMLCanvasElement, i: Item, reach: number) {
  if ((i.maskDensity ?? 1) < 1) return true
  const ctx = draw(c),
    { width: w, height: h } = c,
    x = Math.min(w, Math.ceil(reach)),
    y = Math.min(h, Math.ceil(reach)),
    idle = i.maskInverted ? 255 : 0
  return [
    [0, 0, w, y],
    [0, h - y, w, y],
    [0, 0, x, h],
    [w - x, 0, x, h],
  ].some(([left, top, width, height]) => {
    const { data } = ctx.getImageData(left, top, width, height)
    for (let k = 3; k < data.length; k += 4) if (data[k] !== idle) return true
    return false
  })
}
export function writeMask(
  i: Item,
  painter: Painter,
  left: number,
  top: number,
  width: number,
  height: number,
  /** The mask covers the page, so its soft edge can meet the edge of the page. */
  page = false,
): LayerMaskData {
  const base = i.maskSource ? painter.resources.images.get(i.maskSource) : undefined
  const cut = (more: Partial<Item>) => {
    const { c, scale } = dimensions(i)
    const ctx = draw(c)
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, c.width, c.height)
    applyStrokes(c, { ...i, maskDisabled: false, ...more }, scale, true, base)
    return { c, scale }
  }
  let { c, scale } = cut({ maskFeather: 0, maskDensity: 1 })
  // Forma fades a soft mask out at the edge of the page, and Photoshop carries
  // it on. Where that shows, the softness goes into the pixels of the mask.
  const baked = page && !!i.maskFeather && meetsEdge(c, i, 3 * i.maskFeather * scale)
  if (baked) c = cut({}).c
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
    userMaskDensity: baked ? 1 : (i.maskDensity ?? 1),
    userMaskFeather: baked ? 0 : (i.maskFeather || 0) * i.scale,
  }
}
