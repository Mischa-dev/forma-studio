import { type Item, type Point } from './model'
import { type Ctx } from './render'
import { layoutText, typeset, type Line } from './textLayout'
import { bounds } from './geometry'

// Typing happens in the text field of the properties panel, which handles every
// keyboard, language and screen reader. These work out where its caret and its
// selection are on the picture, and where in the text a click on the picture is.
let shared: Ctx | undefined
const measuring = () => (shared ??= document.createElement('canvas').getContext('2d')!)

/** Bent letters follow a path, and warped ones move after layout, so neither has a caret on the picture. */
export const typesInPlace = (i: Item) => i.type === 'text' && !i.lettering && !i.warp && !i.hidden && !i.locked

type Row = { from: number; to: number; y: number; h: number; stops: number[] }
/** The edge of every letter on a line, from its start to its end. */
function stops(ctx: Ctx, line: Line) {
  const xs = [line.x]
  for (const p of line.pieces) {
    typeset(ctx, p.look)
    for (let k = 1; k <= p.text.length; k++) xs.push(p.x + ctx.measureText(p.text.slice(0, k)).width)
  }
  return xs
}
export function rows(i: Item, ctx = measuring()): Row[] {
  ctx.save()
  // An empty layer still shows where the first letter will be.
  const lines = layoutText(ctx, i.text ? i : { ...i, text: ' ', styles: undefined })
  const found = lines.map((line) => ({
    from: line.from,
    to: i.text ? line.to : 0,
    y: line.y - line.size * 0.82,
    h: line.size * 1.08,
    stops: i.text ? stops(ctx, line) : [line.x + line.width / 2],
  }))
  ctx.restore()
  return found
}
/** A place in the text that sits between two lines belongs to the later one. */
const rowOf = (list: Row[], at: number) => {
  let found = 0
  for (const [k, r] of list.entries()) if (r.from <= at) found = k
  return found
}
const stop = (r: Row, at: number) => r.stops[Math.max(0, Math.min(r.stops.length - 1, at - r.from))]
export function caretAt(list: Row[], at: number) {
  const r = list[rowOf(list, at)]
  return r && { x: stop(r, at), y: r.y, h: r.h }
}
export function marked(list: Row[], from: number, to: number) {
  return list.flatMap((r) => {
    const a = Math.max(from, r.from),
      b = Math.min(to, r.to)
    return b > a ? [{ x: stop(r, a), y: r.y, w: stop(r, b) - stop(r, a), h: r.h }] : []
  })
}
function nearest(r: Row, x: number) {
  let best = 0
  for (const [k, at] of r.stops.entries()) if (Math.abs(at - x) < Math.abs(r.stops[best] - x)) best = k
  return Math.min(r.to, r.from + best)
}
/** Which letter a point in the layer's own units is next to. */
export function letterAt(list: Row[], p: Point) {
  if (!list.length) return 0
  const r = list.find((r) => p.y < r.y + r.h) || list.at(-1)!
  return nearest(r, p.x)
}
/** Where an arrow, Home or End goes, following the lines on the picture. */
export function step(list: Row[], at: number, key: string) {
  const k = rowOf(list, at),
    r = list[k]
  if (!r) return at
  if (key === 'Home') return r.from
  if (key === 'End') {
    const next = list[k + 1]
    // The end of a wrapped line is also the start of the next one.
    return next && next.from === r.to ? Math.max(r.from, r.to - 1) : r.to
  }
  const to = list[k + (key === 'ArrowUp' ? -1 : 1)]
  if (!to) return key === 'ArrowUp' ? 0 : list.at(-1)!.to
  return nearest(to, stop(r, at))
}

/**
 * Make room for every line. The box grows and shrinks at its bottom edge, moves to stay
 * on the picture, and only when it fills the picture do the letters get smaller.
 */
export function fitText(
  i: Item,
  page: { width: number; height: number },
  /** Set while typing: the height before it began, which the box goes back to when words are taken out again. */
  least?: number,
  /** The layer before this change. Nothing moves unless its lines now need a different amount of room. */
  before?: Item,
  /** The font size before typing made it smaller. It comes back as far as the words leave room for it. */
  full?: number,
  ctx = measuring(),
): Partial<Item> {
  if (i.type !== 'text' || i.inside || i.lettering || i.warp) return {}
  ctx.save()
  const needed = (q: Item) => layoutText(ctx, q).reduce((n, l) => n + l.size * (q.leading || 1.14), 0) + (q.textBox ? (q.size || 48) * 0.64 : 0)
  let next = full && !i.styles ? { ...i, size: full } : i,
    h = needed(next)
  const used = before ? needed(before) : 0
  if (before && next.size === i.size && Math.abs(h - used) < 0.5) {
    ctx.restore()
    return {}
  }
  const room = (page.height * 0.96) / i.scale
  if (least !== undefined && h > room && !i.styles) {
    let lo = 1,
      hi = next.size || 48
    while (hi - lo > 0.25) {
      const size = (lo + hi) / 2
      if (needed({ ...i, size }) > room) hi = size
      else lo = size
    }
    next = { ...i, size: Math.floor(lo * 10) / 10 }
    h = needed(next)
  }
  ctx.restore()
  const out: Partial<Item> = next.size !== i.size ? { size: next.size } : {}
  h = Math.max(h, least ?? i.h)
  if (Math.abs(h - i.h) < 0.5) return out
  // Keep the top line where it is, whichever way the layer is turned. Lines too tall for their box stick out
  // of it evenly, so then the top line starts above the box.
  const down = ((h - Math.max(i.h, used)) / 2) * i.scale * (i.flipY ? -1 : 1),
    turn = (i.rotation * Math.PI) / 180
  const grown = { ...next, h, x: i.x - Math.sin(turn) * down, y: i.y + Math.cos(turn) * down }
  const b = bounds(grown),
    old = bounds(i)
  // Words near the bottom keep their distance from it and grow upward.
  const floor = Math.min(page.height, Math.max(old.y + old.h, page.height * 0.97))
  if (b.h <= floor) grown.y -= Math.max(0, b.y + b.h - floor) || Math.min(0, b.y)
  return { ...out, h, x: grown.x, y: grown.y }
}
