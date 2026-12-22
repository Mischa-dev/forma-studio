import { type Item, clamp } from './model'

// 'Letters' and 'Words' type the text out and are handled by cutting it short.
const typed = new Set(['Letters', 'Words'])
const each = 0.45
const splitter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
/** Seconds until every letter of an animated title is in place. */
export const revealTime = (i: Pick<Item, 'duration'>) => Math.min(1.5, i.duration * 0.5)
export const revealing = (i: Item, time: number) =>
  i.type === 'text' && !!i.titleReveal && !typed.has(i.titleReveal) && time - i.start < revealTime(i)
function pieces(i: Item, line: string) {
  // Joined scripts change shape when their letters are drawn apart.
  const words =
    i.titleReveal === 'Fade' ||
    /[\p{sc=Arab}\p{sc=Deva}\p{sc=Beng}\p{sc=Thai}\p{sc=Mong}\p{sc=Syrc}\p{sc=Hebr}]/u.test(line)
  return words ? line.match(/\s*\S+/gu) || [] : Array.from(splitter.segment(line), (v) => v.segment)
}
/** Draws one line at a time with each letter or word on its way in. */
export function revealParts(ctx: CanvasRenderingContext2D, i: Item, time: number, lines: string[]) {
  if (!revealing(i, time)) return
  const total = lines.reduce((n, l) => n + pieces(i, l).length, 0)
  const span = revealTime(i),
    length = Math.min(each, span * 0.6),
    gap = (span - length) / Math.max(1, total - 1)
  const size = i.size || 48,
    at = time - i.start
  let n = 0
  return (line: string, left: number, y: number) => {
    let before = ''
    for (const part of pieces(i, line)) {
      const raw = clamp((at - n++ * gap) / length, 0, 1)
      // Measuring the text so far keeps kerning and tracking as in the finished title.
      const from = ctx.measureText(before).width
      before += part
      if (raw <= 0) continue
      const width = ctx.measureText(before).width - from
      const x = 1 - (1 - raw) ** 3,
        over = 1 + 2.2 * (raw - 1) ** 3 + 1.2 * (raw - 1) ** 2
      ctx.save()
      ctx.textAlign = 'left'
      ctx.globalAlpha *= Math.min(1, raw * 2)
      ctx.translate(left + from + width / 2, y)
      if (i.titleReveal === 'Rise') ctx.translate(0, (1 - x) * size * 0.8)
      if (i.titleReveal === 'Drop') ctx.translate(0, (over - 1) * size * 0.9)
      if (i.titleReveal === 'Pop') ctx.scale(Math.max(0.01, over), Math.max(0.01, over))
      if (i.titleReveal === 'Spin') {
        ctx.translate(0, -size * 0.35)
        ctx.rotate((1 - x) * -1.6)
        ctx.scale(Math.max(0.01, x), Math.max(0.01, x))
        ctx.translate(0, size * 0.35)
      }
      if (i.outline) ctx.strokeText(part, -width / 2, 0)
      ctx.fillText(part, -width / 2, 0)
      ctx.restore()
    }
  }
}
