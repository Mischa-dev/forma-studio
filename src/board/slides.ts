import { type Doc, type Item } from '../suite/model'
import { type Box, type View, bounds, enclose, fitBox } from '../suite/geometry'
import { story, shotName } from '../suite/shotPlan'
import { boardBounds } from './operations'

export type Slide = { id: string; name: string; box: Box; notes?: string; framed: boolean }
/** Frames in order. Without any, the board itself: first all of it, then each group of cards. */
export function slidesOf(d: Doc): Slide[] {
  const frames = story(d)
  if (frames.length)
    return frames.map((f, n) => ({
      id: f.id,
      name: shotName(f, n),
      box: bounds(f),
      notes: f.shot?.direction,
      framed: true,
    }))
  const all: Slide = { id: 'all', name: d.name, box: boardBounds(d), framed: false }
  const clusters = groups(d.items.filter((i) => !i.hidden && !i.from))
  if (clusters.length < 2) return clusters.length ? [all] : []
  return [
    all,
    ...clusters.map((rows) => {
      const lead = rows.reduce((a, b) => (b.w * b.h * b.scale ** 2 > a.w * a.h * a.scale ** 2 ? b : a))
      return { id: rows[0].id, name: lead.name, box: enclose(rows.map(bounds)), framed: false }
    }),
  ]
}
/** Cards that touch, or that someone grouped, belong together. Read in rows, left to right. */
function groups(items: Item[]) {
  const box = items.map(bounds),
    parent = items.map((_, n) => n)
  const root = (n: number): number => (parent[n] === n ? n : (parent[n] = root(parent[n])))
  const near = (a: Box, b: Box) => {
    const gap = 64
    return a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap
  }
  for (let a = 0; a < items.length; a++)
    for (let b = a + 1; b < items.length; b++)
      if ((items[a].group && items[a].group === items[b].group) || near(box[a], box[b]))
        parent[root(b)] = root(a)
  const found = new Map<number, Item[]>()
  items.forEach((i, n) => found.set(root(n), [...(found.get(root(n)) || []), i]))
  const rows = [...found.values()].map((rows) => ({ rows, box: enclose(rows.map(bounds)) }))
  rows.sort((a, b) => a.box.y - b.box.y)
  const sorted: typeof rows = []
  while (rows.length) {
    const first = rows[0].box,
      line = rows.filter((r) => r.box.y + r.box.h / 2 < first.y + first.h || r === rows[0])
    sorted.push(...line.sort((a, b) => a.box.x - b.box.x))
    for (const r of line) rows.splice(rows.indexOf(r), 1)
  }
  return sorted.map((r) => r.rows)
}
export function slideView({ box, framed }: Pick<Slide, 'box' | 'framed'>, w: number, h: number): View {
  return fitBox(box, w, h, framed ? 0 : Math.min(w, h) * 0.07)
}
/** Move the camera along a curve that pulls back between far apart places. */
export function glide(a: View, b: View, t: number, w: number, h: number): View {
  const s = t * t * t * (t * (6 * t - 15) + 10)
  const from = { x: (w / 2 - a.x) / a.zoom, y: (h / 2 - a.y) / a.zoom },
    to = { x: (w / 2 - b.x) / b.zoom, y: (h / 2 - b.y) / b.zoom }
  const travel = Math.hypot(to.x - from.x, to.y - from.y) * Math.min(a.zoom, b.zoom),
    away = 1 + Math.min(1.4, travel / Math.hypot(w, h) / 1.6) * Math.sin(Math.PI * s) ** 2
  const zoom = Math.exp(Math.log(a.zoom) * (1 - s) + Math.log(b.zoom) * s) / away
  const x = from.x + (to.x - from.x) * s,
    y = from.y + (to.y - from.y) * s
  return { zoom, x: w / 2 - x * zoom, y: h / 2 - y * zoom }
}
