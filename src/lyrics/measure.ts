import { canvas, draw } from '../suite/media'
import type { Measure } from './film'

let ctx: CanvasRenderingContext2D | undefined
/** Sizes of text as Forma's own drawing sees them. Fonts must be loaded first. */
export const measure: Measure = (text, type) => {
  ctx ??= draw(canvas(8, 8))
  ctx.font = `${type.italic ? 'italic ' : ''}${type.weight || 400} 200px "${type.font}"`
  const m = ctx.measureText(text)
  return { width: m.width / 200, rise: m.actualBoundingBoxAscent / 200, fall: m.actualBoundingBoxDescent / 200 }
}
