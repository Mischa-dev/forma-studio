import { type Doc } from '../suite/model'
import { canvas, draw } from '../suite/media'

export const fits = ['Blurred edges', 'Fill', 'Bars'] as const
export type Framing = {
  fit: (typeof fits)[number]
  /** The part to keep when filling, from 0 (left or top) to 1. */
  focus: number
}
/** The movie's own size once it is placed in the new frame. */
export function innerSize(d: Pick<Doc, 'width' | 'height'>, w: number, h: number, fit: Framing['fit']) {
  const k = (fit === 'Fill' ? Math.max : Math.min)(w / d.width, h / d.height)
  return { w: Math.max(1, Math.round(d.width * k)), h: Math.max(1, Math.round(d.height * k)) }
}
let soft: HTMLCanvasElement | undefined
export function putInFrame(target: HTMLCanvasElement, movie: HTMLCanvasElement, { fit, focus }: Framing) {
  const ctx = draw(target),
    { width: w, height: h } = target
  const at = fit === 'Fill' ? focus : 0.5
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.fillStyle = '#000000'
  ctx.fillRect(0, 0, w, h)
  ctx.imageSmoothingQuality = 'high'
  if (fit === 'Blurred edges' && (movie.width < w || movie.height < h)) {
    // Shrinking and growing again blurs in every browser, at little cost.
    soft ??= canvas(24, 24)
    const small = draw(soft)
    small.imageSmoothingQuality = 'high'
    small.globalCompositeOperation = 'copy'
    small.drawImage(movie, 0, 0, 24, 24)
    const k = Math.max(w / movie.width, h / movie.height) * 1.1,
      bw = movie.width * k,
      bh = movie.height * k
    ctx.drawImage(soft, (w - bw) / 2, (h - bh) / 2, bw, bh)
    ctx.fillStyle = '#00000059'
    ctx.fillRect(0, 0, w, h)
  }
  ctx.drawImage(movie, Math.round((w - movie.width) * at), Math.round((h - movie.height) * at))
  ctx.restore()
}
