import { type Item } from './model'
import { canvas, draw } from './media'
import { paper, readDeep, writeDeep } from './paper'

type Mode = Item['blend']
const lum = (r: number, g: number, b: number) => 0.3 * r + 0.59 * g + 0.11 * b
const burn = (b: number, s: number) => (b >= 1 ? 1 : s <= 0 ? 0 : Math.max(0, 1 - (1 - b) / s))
const dodge = (b: number, s: number) => (b <= 0 ? 0 : s >= 1 ? 1 : Math.min(1, b / (1 - s)))
const vivid = (b: number, s: number) => (s < 0.5 ? burn(b, 2 * s) : dodge(b, 2 * s - 1))
// Photoshop's modes that browsers don't have. `b` is the picture below and `s`
// the layer, both from 0 to 1.
const mixes: Partial<Record<Mode, (b: number, s: number) => number>> = {
  'linear-burn': (b, s) => Math.max(0, b + s - 1),
  'linear-light': (b, s) => Math.min(1, Math.max(0, b + 2 * s - 1)),
  'vivid-light': vivid,
  'pin-light': (b, s) => (s < 0.5 ? Math.min(b, 2 * s) : Math.max(b, 2 * s - 1)),
  'hard-mix': (b, s) => (b + s >= 1 ? 1 : 0),
  subtract: (b, s) => Math.max(0, b - s),
  divide: (b, s) => (s <= 0 ? (b <= 0 ? 0 : 1) : Math.min(1, b / s)),
}
/** Whether a mode has to be worked out here, because the browser can't draw it. */
export const ownBlend = (mode: Mode) => mode in mixes || mode === 'darker-color' || mode === 'lighter-color'

/** Mix a layer's pixels into the picture below, both 0 to 255. Changes `below`. */
export function mixPixels(
  below: Uint8ClampedArray | Float32Array,
  layer: Uint8ClampedArray | Float32Array,
  mode: Mode,
) {
  const mix = mixes[mode],
    lighter = mode === 'lighter-color'
  for (let j = 0; j < below.length; j += 4) {
    const a = layer[j + 3] / 255
    if (!a) continue
    const under = below[j + 3] / 255,
      all = a + under - a * under
    const other =
      !mix &&
      lum(layer[j], layer[j + 1], layer[j + 2]) > lum(below[j], below[j + 1], below[j + 2]) !== lighter
    for (let k = j; k < j + 3; k++) {
      const b = below[k] / 255,
        s = layer[k] / 255
      const mixed = mix ? mix(b, s) : other ? b : s
      below[k] = (255 * (a * (1 - under) * s + under * (1 - a) * b + a * under * mixed)) / all
    }
    below[j + 3] = 255 * all
  }
}
/** Draw a finished layer, as large as the canvas, onto it in any mode. */
export function putBlended(ctx: CanvasRenderingContext2D, layer: HTMLCanvasElement, mode: Mode, x = 0, y = 0) {
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  if (!ownBlend(mode)) {
    ctx.globalCompositeOperation = mode as GlobalCompositeOperation
    ctx.drawImage(layer, x, y)
  } else {
    const { width: w, height: h } = layer,
      out = canvas(w, h),
      to = draw(out, true),
      top = layer.getContext('2d')!
    // Pixels are put back through a canvas, so a clipped area stays clipped.
    if (paper().deep) {
      const below = readDeep(ctx, x, y, w, h)
      mixPixels(below.data, readDeep(top, 0, 0, w, h).data, mode)
      writeDeep(to, below)
    } else {
      const below = ctx.getImageData(x, y, w, h)
      mixPixels(below.data, top.getImageData(0, 0, w, h).data, mode)
      to.putImageData(below, 0, 0)
    }
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
    ctx.shadowColor = 'transparent'
    ctx.clearRect(x, y, w, h)
    ctx.drawImage(out, x, y)
  }
  ctx.restore()
}
/** Draw on a separate canvas in the same place, then blend that onto this one. */
export function apart(ctx: CanvasRenderingContext2D, mode: Mode, paint: (ctx: CanvasRenderingContext2D) => void) {
  const c = canvas(ctx.canvas.width, ctx.canvas.height),
    to = draw(c)
  to.imageSmoothingQuality = ctx.imageSmoothingQuality
  to.setTransform(ctx.getTransform())
  paint(to)
  putBlended(ctx, c, mode)
}
