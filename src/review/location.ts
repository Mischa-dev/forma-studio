import type { Anchor, Point } from './model'
import { type Doc, type Item, clamp, getTime, round, timecode } from '../suite/model'
import { rotate } from '../suite/geometry'
import { timeOf } from '../video/speed'
import { active, sourceTime, frame, tween } from '../video/timeline'
import { type Project, endBeat } from '../model'
import { meter } from '../conductor'
const clean = (p: Point) => ({ x: round(p.x, 2), y: round(p.y, 2) })
function pose(i: Item, t: number) {
  const v = tween(i, t)
  return {
    x: v.x,
    y: v.y,
    w: v.w * v.scale,
    h: v.h * v.scale,
    angle: v.rotation,
    flipX: !!v.flipX,
    flipY: !!v.flipY,
  }
}
function shift(p: Point, a: NonNullable<Anchor['pose']>, b: NonNullable<Anchor['pose']>) {
  const local = rotate(p.x - a.x, p.y - a.y, -a.angle)
  const before = rotate(
    ((local.x * b.w) / a.w) * (a.flipX === b.flipX ? 1 : -1),
    ((local.y * b.h) / a.h) * (a.flipY === b.flipY ? 1 : -1),
    b.angle,
  )
  return clean({ x: b.x + before.x, y: b.y + before.y })
}
export function lastFrame(d: Doc) {
  return frame(Math.max(0, getTime(d) - 1 / d.fps), d.fps)
}
export function linkVisual(d: Doc, a: Anchor, layer?: Item): Anchor {
  const at = d.kind === 'video' ? clamp(frame(a.at || 0, d.fps), 0, lastFrame(d)) : undefined
  const i = layer && (at === undefined || active(layer, at)) ? layer : undefined
  const clock = i && at !== undefined && i.source && i.speed > 0 ? sourceTime(i, at) : undefined
  const pin = a.pin || a.drawing?.[0]?.points[0]
  const label = [
    at !== undefined ? timecode(at, d.fps) : '',
    i?.name,
    !i && pin ? '(' + Math.round(pin.x) + ', ' + Math.round(pin.y) + ')' : '',
  ]
    .filter(Boolean)
    .join(' · ')
  return {
    ...a,
    kind: d.kind,
    label: (label || (d.kind === 'board' ? 'Board' : 'Artwork')).slice(0, 160),
    w: d.width,
    h: d.height,
    item: i?.id,
    name: i?.name,
    pose: i ? pose(i, at || 0) : undefined,
    at,
    clock,
    source: i?.source,
    offset: i && at !== undefined ? Math.max(0, at - i.start) : undefined,
  }
}
export function locateVisual(d: Doc, a: Anchor) {
  const movie = d.kind === 'video'
  let i = a.item ? d.items.find((v) => v.id === a.item) : undefined
  const source = a.clock
  const wasClip = !!(a.item && a.source && source !== undefined)
  const mediaAt = (v: Item) => timeOf(v, source!)
  if (wasClip) {
    const has = (v: Item) => v.source === a.source && v.speed > 0 && active(v, mediaAt(v))
    if (!i || !has(i)) {
      // A split leaves two regions from the same file. Only follow a unique
      // match so that a removed clip never jumps to an arbitrary repetition.
      const matches = d.items.filter(has)
      i = matches.length === 1 ? matches[0] : undefined
    }
  }
  let at = movie ? a.at || 0 : 0
  if (i && movie && a.offset !== undefined)
    at = wasClip ? mediaAt(i) : i.start + Math.min(Math.max(0, i.duration - 1 / d.fps), a.offset)
  if (movie) at = clamp(frame(at, d.fps), 0, lastFrame(d))
  const next = i ? pose(i, at) : undefined
  function move(p: Point) {
    if (next && a.pose) return shift(p, a.pose, next)
    if (!a.w || !a.h || d.kind === 'board') return p
    return clean({ x: (p.x * d.width) / a.w, y: (p.y * d.height) / a.h })
  }
  const result = linkVisual(
    d,
    {
      ...a,
      at,
      pin: a.pin && move(a.pin),
      drawing: a.drawing?.map((line) => ({ ...line, points: line.points.map(move) })),
    },
    i,
  )
  return { missing: !!a.item && !i, anchor: result }
}
export function center(a: Anchor): Point | undefined {
  if (a.pin) return a.pin
  for (const line of a.drawing || []) {
    if (line.kind === 'Arrow') return line.points.at(-1)
    if (line.points.length) {
      const x = line.points.map((p) => p.x),
        y = line.points.map((p) => p.y)
      return { x: (Math.max(...x) + Math.min(...x)) / 2, y: (Math.max(...y) + Math.min(...y)) / 2 }
    }
  }
  if (a.pose) return { x: a.pose.x, y: a.pose.y }
}
export function reducePath(points: Point[], max: number) {
  if (max < 2) return []
  if (points.length <= max) return points.map(clean)
  return Array.from({ length: max }, (_, i) =>
    clean(points[Math.round((i * (points.length - 1)) / (max - 1))]),
  )
}
export function musicSpot(p: Project, at: number, until?: number, id?: string, item?: string): Anchor {
  const grid = meter(p),
    duration = Math.max(p.loopEnd, endBeat(p))
  const t = p.tracks.find((t) => t.id === id)
  const c = t?.clips.find((c) => c.id === item && c.start <= at + 0.0001 && c.start + c.duration > at)
  at = clamp(at, 0, duration)
  until = until && until > at ? Math.min(until, duration) : undefined
  const tag = grid.position(at) + (until ? ' – ' + grid.position(until) : '')
  const name = (c || t)?.name
  return {
    kind: 'studio',
    label: (tag + (name ? ' · ' + name : '')).slice(0, 160),
    track: t?.id,
    at,
    until,
    name,
    item: c?.id,
    offset: c ? at - c.start : undefined,
  }
}
export function locateMusic(p: Project, a: Anchor) {
  let t = p.tracks.find((t) => t.id === a.track)
  let c = t?.clips.find((c) => c.id === a.item)
  if (a.item && !c) {
    const rows = p.tracks.filter((t) => t.clips.some((c) => c.id === a.item))
    if (rows.length === 1) {
      t = rows[0]
      c = t.clips.find((c) => c.id === a.item)
    }
  }
  const at = c ? c.start + Math.min(a.offset || 0, Math.max(0, c.duration - 0.001)) : a.at || 0
  const until = a.until !== undefined && a.at !== undefined ? at + (a.until - a.at) : undefined
  return { missing: a.item ? !c : a.track ? !t : false, anchor: musicSpot(p, at, until, t?.id, c?.id) }
}
