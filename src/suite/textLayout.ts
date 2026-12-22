import type { Contour, Item } from './model'
import { fontFor } from './media'
import { at, edges } from '../vector/curves'
import { dressed, stretches } from './richText'

// Places text that mixes styles or fills a shape. Plain text keeps its own,
// simpler path in render.ts, and a layer with one look comes out the same here.
type Ctx = CanvasRenderingContext2D
export type Piece = { text: string; from: number; x: number; width: number; look: Item }
export type Line = {
  pieces: Piece[]
  y: number
  x: number
  width: number
  from: number
  to: number
  size: number
}
type Room = { x: number; w: number }

/** Set up a canvas to draw or measure one stretch. */
export function typeset(ctx: Ctx, look: Item) {
  ctx.font = fontFor(look)
  if ('letterSpacing' in ctx) ctx.letterSpacing = (look.tracking || 0) + 'px'
}

/** Rows of points along closed curves, for finding what is inside them. */
function flatten(contours: Contour[]) {
  return contours
    .filter((c) => c.closed && c.nodes.length > 1)
    .map((c) => {
      const points: { x: number; y: number }[] = []
      for (let j = 0; j < edges(c); j++) {
        const a = c.nodes[j],
          b = c.nodes[(j + 1) % c.nodes.length],
          steps = a.out || b.in ? 24 : 1
        for (let k = 0; k < steps; k++) points.push(at(a, b, k / steps))
      }
      return points
    })
}
/** The stretches of one horizontal line that are inside the shape. */
function crossings(rows: { x: number; y: number }[][], y: number): [number, number][] {
  const xs: number[] = []
  for (const p of rows)
    for (let j = 0; j < p.length; j++) {
      const a = p[j],
        b = p[(j + 1) % p.length]
      if (a.y <= y !== b.y <= y) xs.push(a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x))
    }
  xs.sort((a, b) => a - b)
  const out: [number, number][] = []
  for (let j = 0; j + 1 < xs.length; j += 2) out.push([xs[j], xs[j + 1]])
  return out
}
/** The widest room for a line that stays inside the shape from its top to its bottom. */
function roomIn(
  rows: { x: number; y: number }[][],
  top: number,
  bottom: number,
  pad: number,
): Room | undefined {
  let open: [number, number][] | undefined
  for (let k = 0; k <= 4; k++) {
    const now = crossings(rows, top + ((bottom - top) * k) / 4)
    open = !open
      ? now
      : open.flatMap(([a, b]) =>
          now.flatMap(([c, d]): [number, number][] =>
            Math.min(b, d) > Math.max(a, c) ? [[Math.max(a, c), Math.min(b, d)]] : [],
          ),
        )
  }
  let best: Room | undefined
  for (const [a, b] of open || [])
    if (b - a - 2 * pad > (best?.w || 0)) best = { x: a + pad, w: b - a - 2 * pad }
  return best
}

export function layoutText(ctx: Ctx, i: Item): Line[] {
  const text = i.text || '',
    leading = i.leading || 1.14,
    looks = stretches(i).map((s) => ({ ...s, look: dressed(i, s) }))
  if (!looks.length) return []
  const widths = looks.map(() => new Map<string, number>())
  const lookIndex = (k: number) => {
    let lo = 0,
      hi = looks.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (looks[mid].from <= k) lo = mid
      else hi = mid - 1
    }
    return lo
  }
  let current = -1
  const measure = (n: number, s: string) => {
    let w = widths[n].get(s)
    if (w === undefined) {
      if (current !== n) typeset(ctx, looks[(current = n)].look)
      w = ctx.measureText(s).width
      widths[n].set(s, w)
    }
    return w
  }
  const each = (from: number, to: number, fn: (n: number, a: number, b: number) => void) => {
    for (let n = lookIndex(from); n < looks.length && looks[n].from < to; n++)
      fn(n, Math.max(from, looks[n].from), Math.min(to, looks[n].to))
  }
  const width = (from: number, to: number) => {
    let w = 0
    if (to > from) each(from, to, (n, a, b) => (w += measure(n, text.slice(a, b))))
    return w
  }
  const sizeOf = (from: number, to: number) => {
    let size = 0
    each(from, Math.max(to, from + 1), (n) => (size = Math.max(size, looks[n].look.size || 48)))
    return size || i.size || 48
  }
  const centers = new Map<number, number>()
  /** From the middle of a line down to its baseline. */
  const center = (size: number) => {
    let c = centers.get(size)
    if (c === undefined) {
      typeset(ctx, { ...i, size })
      current = -1
      const m = ctx.measureText('Hj')
      centers.set(size, (c = (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2))
    }
    return c
  }
  /** Where a line starting at `from` has to end, and where the next one starts. */
  const breakAt = (from: number, end: number, room: number): [number, number] => {
    if (width(from, end) <= room) return [end, end]
    let stop = from
    const words = /\s+|\S+/g
    words.lastIndex = from
    for (let m = words.exec(text); m && m.index < end; m = words.exec(text)) {
      const next = Math.min(end, m.index + m[0].length)
      if (/\s/.test(m[0])) continue
      if (width(from, next) <= room) {
        stop = next
        continue
      }
      if (stop > from) break
      // A word wider than the line is cut between letters.
      for (const ch of text.slice(m.index, next)) {
        const to = Math.max(stop, m.index) + ch.length
        if (width(from, to) > room && stop > from) break
        stop = to
      }
      break
    }
    if (stop === from) return [end, end]
    let next = stop
    while (next < end && /\s/.test(text[next])) next++
    // Plain text moves a space that has no room to the next line, so do the same.
    if (!shape && width(from, next) > room) next = stop
    return [stop, next]
  }
  const inset = i.textBox && !i.inside ? (i.size || 48) * 0.32 : 0
  const shape = i.inside && i.contours ? flatten(i.contours) : undefined,
    pad = i.inside?.pad || 0
  type Row = { from: number; to: number; top: number; height: number; size: number; room: Room }
  const flow = (start: number, limit: number) => {
    const rows: Row[] = []
    let y = start,
      done = true,
      from = 0
    for (const paragraph of text.split('\n')) {
      const end = from + paragraph.length
      let k = from
      do {
        let size = sizeOf(k, k),
          room: Room | undefined,
          to = end,
          next = end
        // A larger letter further along makes the line taller, and its room may change.
        for (let tries = 0; ; tries++) {
          const height = size * leading
          const need = Math.min(size, width(k, Math.min(end, k + 1)) || size)
          while (true) {
            const middle = y + height / 2
            room = shape
              ? roomIn(shape, middle - size * 0.42 - pad, middle + size * 0.42 + pad, pad)
              : { x: inset, w: Math.max(1, i.w - 2 * inset) }
            if ((room && room.w >= need) || y > limit) break
            y += Math.max(0.5, size * 0.1)
          }
          if (!room || y > limit) break
          ;[to, next] = breakAt(k, end, room.w + 0.5)
          const tallest = sizeOf(k, to)
          if (tallest === size || tries > 3) break
          size = tallest
        }
        if (!room || (shape && y + size * leading > limit + 0.5)) {
          done = false
          return { rows, y, done }
        }
        rows.push({ from: k, to, top: y, height: size * leading, size, room })
        y += size * leading
        k = next
      } while (k < end)
      from = end + 1
    }
    return { rows, y, done }
  }
  let rows: Row[]
  if (!shape) {
    const all = flow(0, Infinity),
      shift = (i.h - all.y) / 2
    rows = all.rows.map((r) => ({ ...r, top: r.top + shift }))
  } else {
    // Lines differ in length with their height in the shape. Find the shortest
    // band around its middle that holds them all.
    const ys = shape.flatMap((p) => p.map((q) => q.y))
    if (!ys.length) return []
    const top = ys.reduce((a, b) => Math.min(a, b)),
      bottom = ys.reduce((a, b) => Math.max(a, b)),
      middle = (top + bottom) / 2
    let best = flow(top, bottom)
    if (best.done) {
      let lo = 0,
        hi = bottom - top
      for (let k = 0; k < 12 && hi - lo > 0.5; k++) {
        const h = (lo + hi) / 2,
          found = flow(middle - h / 2, middle + h / 2)
        if (found.done) {
          hi = h
          best = found
        } else lo = h
      }
    }
    rows = best.rows
  }
  const align = i.align === 'left' ? 0 : i.align === 'right' ? 1 : 0.5
  return rows.map((r) => {
    const w = width(r.from, r.to)
    let x = r.room.x + (r.room.w - w) * align
    const line: Line = {
      pieces: [],
      x,
      width: w,
      y: r.top + r.height / 2 + center(r.size),
      from: r.from,
      to: r.to,
      size: r.size,
    }
    if (r.to > r.from)
      each(r.from, r.to, (n, a, b) => {
        const s = text.slice(a, b),
          wide = measure(n, s)
        line.pieces.push({ text: s, from: a, x, width: wide, look: looks[n].look })
        x += wide
      })
    return line
  })
}
/** Boxes around some letters, in the layer's own units. */
export function letterBoxes(ctx: Ctx, i: Item, from: number, to: number) {
  if (i.lettering) return []
  ctx.save()
  const boxes = layoutText(ctx, i).flatMap((line) =>
    line.pieces.flatMap((p) => {
      const a = Math.max(from, p.from),
        b = Math.min(to, p.from + p.text.length)
      if (b <= a) return []
      typeset(ctx, p.look)
      const x = p.x + ctx.measureText(p.text.slice(0, a - p.from)).width
      const w = p.x + ctx.measureText(p.text.slice(0, b - p.from)).width - x
      return [{ x, y: line.y - line.size * 0.82, w, h: line.size * 1.08 }]
    }),
  )
  ctx.restore()
  return boxes
}
