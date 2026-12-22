import { stretches, dressed } from '../suite/richText'
import { typeset } from '../suite/textLayout'
import { faded, isWide } from '../suite/paper'
import { type Item, type Ink, type Point, clamp } from '../suite/model'
import { measureCurve, reverseCurve, distance, point } from './curves'
type Ctx = CanvasRenderingContext2D
export const alphaColor = (color: string, a: number) =>
  isWide(color)
    ? faded(color, clamp(a, 0, 1))
    : color +
      Math.round(clamp(a, 0, 1) * 255)
        .toString(16)
        .padStart(2, '0')
export function inkCoords(i: Item, g: Ink) {
  const scale = (p: Point) => point(p.x * i.w, p.y * i.h),
    a = scale(g.a),
    b = scale(g.b)
  return { a, b, r: Math.max(0.001, distance(a, b)) }
}
export function colorStyle(ctx: Ctx, i: Item, edge = false) {
  const ink = edge ? i.strokeInk : i.ink
  const opacity = (edge ? i.strokeAlpha : i.fillAlpha) ?? 1
  if (!ink) return alphaColor((edge ? i.strokeColor : undefined) || i.color, opacity)
  const { a, b, r } = inkCoords(i, ink)
  const style =
    ink.kind === 'Linear'
      ? ctx.createLinearGradient(a.x, a.y, b.x, b.y)
      : ctx.createRadialGradient(a.x, a.y, 0, a.x, a.y, r)
  for (const stop of ink.stops) style.addColorStop(stop.pos, alphaColor(stop.color, stop.alpha * opacity))
  return style
}
export function strokeStyle(ctx: Ctx, i: Item) {
  ctx.lineWidth = i.outline || 3
  ctx.strokeStyle = colorStyle(ctx, i, true)
  ctx.lineJoin = i.join || 'round'
  ctx.lineCap = i.cap || 'round'
  if (i.dash?.some((n) => n > 0)) ctx.setLineDash(i.dash)
  ctx.lineDashOffset = i.dashOffset || 0
}
// Segment grapheme clusters, so an accent or emoji stays on the same tangent
// as its base. Arc length, not the cubic parameter, controls letter spacing.
export function pathGlyphs(ctx: Ctx, i: Item) {
  const c = i.contours![0],
    style = i.lettering!
  const path = measureCurve(style.reverse ? reverseCurve(c) : c, 0.16)
  if (path.length < 0.1) return []
  // Every stretch has one look. Plain text is a single stretch.
  const chars: string[] = [],
    looks: Item[] = [],
    widths: number[] = []
  for (const s of stretches(i, 0, Math.min(4096, i.text?.length || 0))) {
    const look = dressed(i, s)
    if (i.styles) {
      typeset(ctx, look)
      ctx.letterSpacing = '0px'
    }
    const line = i.text!.slice(s.from, s.to).replace(/[\r\n]+/g, ' ')
    for (const char of typeof Intl.Segmenter === 'function'
      ? Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(line), (g) => g.segment)
      : Array.from(line)) {
      chars.push(char)
      looks.push(look)
      widths.push(ctx.measureText(char).width)
    }
  }
  const track = (j: number) => looks[j].tracking || 0
  const total = widths.reduce((n, m, j) => n + m + (j < widths.length - 1 ? track(j) : 0), 0)
  const length = c.closed ? path.length : path.length * (1 - style.offset)
  const scale = style.fit && total > 0.001 ? clamp(length / total, 0.01, 32) : 1
  const align = i.align === 'left' ? 0 : i.align === 'right' ? 1 : 0.5
  let cursor = path.length * style.offset + (length - total * scale) * align
  const glyphs: {
    x: number
    y: number
    scale: number
    angle: number
    char: string
    width: number
    look: Item
  }[] = []
  for (const [j, char] of chars.entries()) {
    const width = widths[j]
    const pos = cursor + (width * scale) / 2
    if (c.closed || (pos >= 0 && pos <= path.length)) {
      const { x, y, angle } = path.sample(pos)
      glyphs.push({
        x: x + Math.sin(angle) * style.rise,
        y: y - Math.cos(angle) * style.rise,
        angle,
        scale,
        width,
        char,
        look: looks[j],
      })
    }
    cursor += (width + track(j)) * scale
  }
  return glyphs
}
export function paintType(ctx: Ctx, i: Item) {
  ctx.fillStyle = colorStyle(ctx, i)
  ctx.strokeStyle = i.strokeColor || '#000000'
  ctx.textAlign = 'center'
  ctx.lineWidth = i.outline || 1
  ctx.lineJoin = 'round'
  for (const g of pathGlyphs(ctx, i)) {
    const size = g.look.size || 48
    ctx.save()
    if (i.styles) {
      typeset(ctx, g.look)
      ctx.letterSpacing = '0px'
      ctx.fillStyle = colorStyle(ctx, g.look)
    }
    ctx.translate(g.x, g.y)
    ctx.rotate(g.angle)
    ctx.scale(g.scale, 1)
    if (i.outline) ctx.strokeText(g.char, 0, 0)
    ctx.fillText(g.char, 0, 0)
    if (g.look.underline) ctx.fillRect(-g.width / 2, size * 0.09, g.width, size * 0.055)
    ctx.restore()
  }
}
