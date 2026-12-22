import { scaleCurves } from '../video/animation/curves'
import { mapCurves, vectorHit } from '../vector/curves'
import { type Point, type Item, type Doc, nano, clamp } from './model'
import { freshGroups, pathOf, withPath } from './groups'
import { effectReach, scaleEffects } from './effectModel'

export type Box = { x: number; y: number; w: number; h: number }
export type View = { x: number; y: number; zoom: number }
export const radians = (angle: number) => (angle * Math.PI) / 180
export const dist = (p: Point, q: Point) => Math.hypot(p.x - q.x, p.y - q.y)
export function rotate(x: number, y: number, degrees: number) {
  const a = radians(degrees)
  return { x: x * Math.cos(a) - y * Math.sin(a), y: y * Math.cos(a) + x * Math.sin(a) }
}
export const area = (p: Point, q: Point): Box => ({
  x: Math.min(p.x, q.x),
  y: Math.min(p.y, q.y),
  w: Math.abs(p.x - q.x),
  h: Math.abs(p.y - q.y),
})
export const middle = (b: Box) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 })
export const overlap = (a: Box, b: Box) =>
  a.x <= b.x + b.w && a.x + a.w >= b.x && a.y <= b.y + b.h && a.y + a.h >= b.y
export function enclose(boxes: Box[]): Box {
  if (!boxes.length) return { x: 0, y: 0, w: 1, h: 1 }
  const x = Math.min(...boxes.map((b) => b.x)),
    y = Math.min(...boxes.map((b) => b.y))
  return {
    x,
    y,
    w: Math.max(0.1, Math.max(...boxes.map((b) => b.x + b.w)) - x),
    h: Math.max(0.1, Math.max(...boxes.map((b) => b.y + b.h)) - y),
  }
}
export function bounds(i: Item) {
  const a = radians(i.rotation),
    c = Math.abs(Math.cos(a)),
    s = Math.abs(Math.sin(a)),
    w = (c * i.w + s * i.h) * i.scale,
    h = (s * i.w + c * i.h) * i.scale
  return { x: i.x - w / 2, y: i.y - h / 2, w, h }
}
/** Where a layer can draw, including its shadow and effects. */
export function drawnBounds(i: Item) {
  const b = bounds(i),
    pad = effectReach(i) * i.scale
  return { x: b.x - pad, y: b.y - pad, w: b.w + 2 * pad, h: b.h + 2 * pad }
}
export function toLocal(i: Item, p: Point) {
  const { x, y } = rotate(p.x - i.x, p.y - i.y, -i.rotation)
  return { x: (x / i.scale) * (i.flipX ? -1 : 1) + i.w / 2, y: (y / i.scale) * (i.flipY ? -1 : 1) + i.h / 2 }
}
export function toWorld(i: Item, p: Point) {
  const { x, y } = rotate(
    (p.x - i.w / 2) * i.scale * (i.flipX ? -1 : 1),
    (p.y - i.h / 2) * i.scale * (i.flipY ? -1 : 1),
    i.rotation,
  )
  return { x: x + i.x, y: y + i.y }
}
export function contains(i: Item, p: Point, pad = 0) {
  const l = toLocal(i, p),
    m = pad / i.scale
  if (i.contours && i.type === 'path') return vectorHit(i, l, m)
  if (i.shape === 'ellipse')
    return Math.hypot((l.x - i.w / 2) / (i.w / 2 + m), (l.y - i.h / 2) / (i.h / 2 + m)) <= 1
  if (i.type === 'path' && i.path && !i.closed) {
    for (let k = 1; k < i.path.length; k++) {
      const a = i.path[k - 1],
        b = i.path[k],
        dx = b.x - a.x,
        dy = b.y - a.y
      const t = clamp(((l.x - a.x) * dx + (l.y - a.y) * dy) / (dx * dx + dy * dy || 1), 0, 1)
      if (Math.hypot(l.x - a.x - t * dx, l.y - a.y - t * dy) <= m + (i.outline || 3) / 2) return true
    }
    return false
  }
  return l.x >= -m && l.y >= -m && l.x <= i.w + m && l.y <= i.h + m
}
export function pick(items: Item[], p: Point, zoom = 1) {
  return items.findLast(
    (i) => !i.locked && !i.hidden && i.type !== 'adjust' && i.type !== 'audio' && contains(i, p, 4 / zoom),
  )
}
export function fromScreen(v: View, x: number, y: number) {
  return { x: (x - v.x) / v.zoom, y: (y - v.y) / v.zoom }
}
export function toScreen(v: View, p: Point) {
  return { x: v.x + p.x * v.zoom, y: v.y + p.y * v.zoom }
}
export function fitBox(b: Box, w: number, h: number, pad = 40) {
  const zoom = clamp(Math.min((w - 2 * pad) / b.w, (h - 2 * pad) / b.h), 0.008, 24)
  return { zoom, x: (w - b.w * zoom) / 2 - b.x * zoom, y: (h - b.h * zoom) / 2 - b.y * zoom }
}
export function zoomAt(v: View, p: Point, zoom: number) {
  zoom = clamp(zoom, 0.008, 64)
  return { zoom, x: p.x - ((p.x - v.x) * zoom) / v.zoom, y: p.y - ((p.y - v.y) * zoom) / v.zoom }
}
export function move(i: Item, dx: number, dy: number): Item {
  return {
    ...i,
    x: i.x + dx,
    y: i.y + dy,
    keys: i.keys?.map((k) => ({
      ...k,
      values: {
        ...k.values,
        ...(k.values.x !== undefined ? { x: k.values.x + dx } : {}),
        ...(k.values.y !== undefined ? { y: k.values.y + dy } : {}),
      },
    })),
  }
}
export function sized(i: Item, w: number, h: number, content = true): Item {
  w = clamp(w, 0.1, 1e6)
  h = clamp(h, 0.1, 1e6)
  const x = w / i.w,
    y = h / i.h,
    k = Math.min(x, y)
  const point = (p: Point) => ({ ...p, x: p.x * x, y: p.y * y })
  return {
    ...i,
    w,
    h,
    path: i.path?.map(point),
    contours: i.contours && mapCurves(i.contours, (p) => ({ x: p.x * x, y: p.y * y })),
    lettering:
      i.lettering && content
        ? { ...i.lettering, rise: clamp(i.lettering.rise * k, -32768, 32768) }
        : i.lettering,
    dash: i.dash && content ? i.dash.map((n) => Math.min(100000, n * k)) : i.dash,
    strokes: i.strokes?.map((b) => ({
      ...b,
      points: b.points.map(point),
      size: clamp(b.size * k, 0.05, 4000),
      ...(b.brush ? { brush: { ...b.brush, grainSize: clamp(b.brush.grainSize * k, 0.1, 100000) } } : {}),
      offsetX: (b.offsetX || 0) * x,
      offsetY: (b.offsetY || 0) * y,
    })),
    ...(content
      ? {
          size: i.size && clamp(i.size * k, 1, 8192),
          tracking: i.tracking && clamp(i.tracking * k, -1024, 1024),
          styles: i.styles?.map((s) => ({
            ...s,
            ...(s.size ? { size: clamp(s.size * k, 1, 8192) } : {}),
            ...(s.tracking ? { tracking: clamp(s.tracking * k, -1024, 1024) } : {}),
          })),
          inside: i.inside && { pad: clamp(i.inside.pad * k, 0, 32768) },
          outline: i.outline && clamp(i.outline * k, 0, 1024),
          radius: i.radius && clamp(i.radius * k, 0, 10000),
          shadow: i.shadow && clamp(i.shadow * k, 0, 1000),
          shadowX: i.shadowX && i.shadowX * k,
          shadowY: i.shadowY && i.shadowY * k,
          effects: scaleEffects(i.effects, k),
        }
      : {}),
  }
}
export function resizeDoc(
  d: Doc,
  width: number,
  height: number,
  mode: 'scale' | 'canvas' | 'contain' | 'cover',
  anchor: Point = { x: 0.5, y: 0.5 },
): Doc {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > 16384 ||
    height > 16384 ||
    width * height > 64 * 1024 ** 2
  )
    throw Error('Use 1–16,384 pixels per side, up to 64 megapixels.')
  const x = width / d.width,
    y = height / d.height
  const scale =
    mode === 'canvas' ? 1 : mode === 'contain' ? Math.min(x, y) : mode === 'cover' ? Math.max(x, y) : 0
  const kx = scale || x,
    ky = scale || y
  const dx = (width - d.width * kx) * anchor.x,
    dy = (height - d.height * ky) * anchor.y
  const items = d.items.map((i) =>
    i.type === 'audio'
      ? i
      : {
          ...sized(i, i.w * kx, i.h * ky),
          x: i.x * kx + dx,
          y: i.y * ky + dy,
          keys: i.keys?.map((k) => {
            const v = { ...k.values }
            if (v.x !== undefined) v.x = v.x * kx + dx
            if (v.y !== undefined) v.y = v.y * ky + dy
            if (v.w !== undefined) v.w *= kx
            if (v.h !== undefined) v.h *= ky
            return { ...k, values: v, curves: scaleCurves(k, { x: kx, y: ky, w: kx, h: ky }) }
          }),
        },
  )
  const artboards = d.artboards?.map((a) => ({
    ...a,
    ...(a.stack ? { stack: a.stack.map((s) => ({ ...s, dx: (s.dx ?? 0) * kx, dy: (s.dy ?? 0) * ky })) } : {}),
    x: Math.round(a.x * kx + dx),
    y: Math.round(a.y * ky + dy),
    w: Math.max(1, Math.round(a.w * kx)),
    h: Math.max(1, Math.round(a.h * ky)),
  }))
  if (artboards?.some((a) => a.w > 16384 || a.h > 16384 || a.w * a.h > 64 * 1024 * 1024))
    throw Error('An artboard would be too large. Reduce the resize factor.')
  return { ...d, width, height, items, ...(artboards ? { artboards } : {}) }
}
// A shot's boundary is a viewport. Moving it carries the cards whose
// centres are inside it. Resizing still reframes the picture in place.
export function withFrameContents(items: Item[], selected: Item[], copy = false) {
  const frames = selected.filter((f) => f.type === 'frame' && f.carry !== false)
  if (!frames.length) return selected
  const ids = new Set(selected.map((i) => i.id))
  for (const i of items)
    if (i.type !== 'frame' && !i.from && (copy || !i.locked) && frames.some((f) => contains(f, i)))
      ids.add(i.id)
  if (copy) for (const i of items) if (i.from && i.to && ids.has(i.from) && ids.has(i.to)) ids.add(i.id)
  return items.filter((i) => ids.has(i.id))
}
// Copy a map independently, including a partial map without its heading.
// Missing notes must never point back at the original board's detail cards.
export function copySections(items: Item[], ids: Map<string, string>) {
  const maps = new Map<string, string>()
  for (const i of items)
    if (i.section && !maps.has(i.section.map)) maps.set(i.section.map, ids.get(i.section.map) ?? nano())
  return (v: Item['section']) =>
    v ? { ...v, map: maps.get(v.map)!, detail: ids.get(v.detail) ?? nano() } : undefined
}
export function copyItems(items: Item[], dx = 24, dy = 24): Item[] {
  const ids = new Map(items.map((i) => [i.id, nano()]))
  const section = copySections(items, ids)
  const nests = new Map(items.flatMap((i) => (i.sequence || []).map((q) => [q.id, nano()] as const)))
  const regroup = freshGroups()
  return items.map((i) => ({
    ...withPath(move(i, dx, dy), pathOf(i).map(regroup)),
    id: ids.get(i.id)!,
    section: section(i.section),
    ...(i.sequence ? { sequence: i.sequence.map((q) => ({ ...q, id: nests.get(q.id)! })) } : {}),
    name: (i.name + ' copy').slice(0, 255),
    locked: false,
    shotLabel:
      i.shotLabel && ids.has(i.shotLabel.frame)
        ? { ...i.shotLabel, frame: ids.get(i.shotLabel.frame)! }
        : undefined,
    from: i.from && (ids.get(i.from) || i.from),
    to: i.to && (ids.get(i.to) || i.to),
  }))
}
export type RepeatOptions = {
  copies: number
  dx?: number
  dy?: number
  rotate?: number
  scale?: number
  fade?: number
  delay?: number
  columns?: number
}
export function repeatItems(d: Doc, rows: Item[], o: RepeatOptions) {
  if (!rows.length || rows.length * o.copies > 300 || rows.length * o.copies + d.items.length > 3000)
    throw Error('Repeat up to 300 items at once, within the project limit.')
  const video = d.kind === 'video'
  const delay = video
    ? (o.delay ?? Math.max(...rows.map((i) => i.start + i.duration)) - Math.min(...rows.map((i) => i.start)))
    : 0
  return Array.from({ length: o.copies }, (_, n) => {
    const k = n + 1
    const x = o.columns ? k % o.columns : k
    const y = o.columns ? Math.floor(k / o.columns) : k
    const angle = k * (o.rotate ?? 0),
      scale = (o.scale ?? 1) ** k,
      opacity = (o.fade ?? 1) ** k
    const adjust = (v: Partial<Item>) => ({
      ...(v.scale === undefined ? {} : { scale: clamp(v.scale * scale, 0.001, 100) }),
      ...(v.rotation === undefined ? {} : { rotation: clamp(v.rotation + angle, -36000, 36000) }),
      ...(v.opacity === undefined ? {} : { opacity: v.opacity * opacity }),
    })
    return copyItems(rows, x * (o.dx ?? (video ? 0 : 48)), y * (o.dy ?? 0)).map((i) => ({
      ...i,
      ...adjust(i),
      start: i.start + k * delay,
      keys: i.keys?.map((key) => ({ ...key, values: { ...key.values, ...adjust(key.values) } })),
    }))
  }).flat()
}
export function alignItems(items: Item[], how: string, reference?: Box) {
  const b = reference || enclose(items.map(bounds))
  if (how === 'spaceX' || how === 'spaceY') {
    const k = how === 'spaceX' ? 'x' : 'y',
      s = k === 'x' ? 'w' : 'h'
    const sorted = [...items].sort((a, b) => bounds(a)[k] - bounds(b)[k])
    const spacing = (b[s] - sorted.reduce((n, x) => n + bounds(x)[s], 0)) / Math.max(1, sorted.length - 1)
    let at = b[k]
    return sorted.map((i) => {
      const box = bounds(i),
        delta = at - box[k]
      at += box[s] + spacing
      return move(i, k === 'x' ? delta : 0, k === 'y' ? delta : 0)
    })
  }
  return items.map((i) => {
    const a = bounds(i)
    const x =
      how === 'left'
        ? b.x - a.x
        : how === 'right'
          ? b.x + b.w - a.x - a.w
          : how === 'center'
            ? b.x + b.w / 2 - i.x
            : 0
    const y =
      how === 'top'
        ? b.y - a.y
        : how === 'bottom'
          ? b.y + b.h - a.y - a.h
          : how === 'middle'
            ? b.y + b.h / 2 - i.y
            : 0
    return move(i, x, y)
  })
}
export function replaceItems(d: Doc, changed: Item[]) {
  const byID = new Map(changed.map((i) => [i.id, i]))
  return { ...d, items: d.items.map((i) => byID.get(i.id) || i) }
}
export function reorder(items: Item[], ids: string[], how: 'front' | 'back' | 'up' | 'down') {
  const selected = new Set(ids)
  if (how === 'front' || how === 'back') {
    const a = items.filter((i) => selected.has(i.id)),
      b = items.filter((i) => !selected.has(i.id))
    return how === 'front' ? [...b, ...a] : [...a, ...b]
  }
  const out = items.slice()
  const step = how === 'up' ? 1 : -1
  for (let i = step === 1 ? out.length - 2 : 1; i >= 0 && i < out.length; i -= step) {
    if (selected.has(out[i].id) && out[i + step] && !selected.has(out[i + step].id)) {
      ;[out[i], out[i + step]] = [out[i + step], out[i]]
    }
  }
  return out
}

export type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'rotate'
export function handles(i: Item, z: number) {
  const x = (i.w * i.scale) / 2,
    y = (i.h * i.scale) / 2
  const raw: Record<Handle, [number, number]> = {
    nw: [-x, -y],
    n: [0, -y],
    ne: [x, -y],
    e: [x, 0],
    se: [x, y],
    s: [0, y],
    sw: [-x, y],
    w: [-x, 0],
    rotate: [0, -y - 26 / z],
  }
  return (Object.keys(raw) as Handle[])
    .filter((k) => k.length > 1 || (k === 'n' || k === 's' ? x : y) * z > 22)
    .map((k) => {
      const p = rotate(...raw[k], i.rotation)
      return { x: p.x + i.x, y: p.y + i.y, k }
    })
}
export function hitHandle(i: Item, p: Point, z: number, touch = false) {
  return handles(i, z).find((h) => dist(h, p) * z < (touch ? 14 : 7))?.k
}
export function transformItem(
  i: Item,
  k: Handle,
  start: Point,
  at: Point,
  constrain: boolean,
  center: boolean,
  resizeText = true,
) {
  if (k === 'rotate') {
    const a = Math.atan2(at.y - i.y, at.x - i.x) - Math.atan2(start.y - i.y, start.x - i.x)
    const r = i.rotation + (a * 180) / Math.PI
    return { ...i, rotation: (constrain ? Math.round(r / 15) * 15 : r) % 360 }
  }
  const dx = k.includes('w') ? -1 : k.includes('e') ? 1 : 0,
    dy = k.includes('n') ? -1 : k.includes('s') ? 1 : 0
  const delta = rotate(at.x - start.x, at.y - start.y, -i.rotation)
  const mult = (center ? 2 : 1) / i.scale
  let w = Math.max(1, i.w + dx * delta.x * mult),
    h = Math.max(1, i.h + dy * delta.y * mult)
  if (constrain) {
    const r =
      dx && dy ? (Math.abs(w / i.w - 1) > Math.abs(h / i.h - 1) ? w / i.w : h / i.h) : dx ? w / i.w : h / i.h
    w = i.w * r
    h = i.h * r
  }
  const offset = rotate((dx * (w - i.w)) / 2, (dy * (h - i.h)) / 2, i.rotation)
  return {
    ...sized(i, w, h, resizeText),
    x: i.x + (center ? 0 : offset.x * i.scale),
    y: i.y + (center ? 0 : offset.y * i.scale),
  }
}
export function smartSnap(box: Box, targets: Box[], zoom: number) {
  let dx = 0,
    dy = 0,
    gx: number | undefined,
    gy: number | undefined
  const threshold = 5 / zoom
  for (const b of targets) {
    for (const x of [box.x, box.x + box.w / 2, box.x + box.w])
      for (const tx of [b.x, b.x + b.w / 2, b.x + b.w]) {
        if (Math.abs(x - tx) < (gx === undefined ? threshold : Math.abs(dx))) {
          gx = tx
          dx = tx - x
        }
      }
    for (const y of [box.y, box.y + box.h / 2, box.y + box.h])
      for (const ty of [b.y, b.y + b.h / 2, b.y + b.h]) {
        if (Math.abs(y - ty) < (gy === undefined ? threshold : Math.abs(dy))) {
          gy = ty
          dy = ty - y
        }
      }
  }
  return { dx, dy, gx, gy }
}

// A transient transform box keeps each member's original content, mask and
// intrinsic size. Uniform scaling avoids introducing shear in rotated items.
export function sharedBox(items: Item[]): Item | undefined {
  if (items.length < 2) return
  const box = enclose(items.map(bounds))
  return {
    id: 'selection',
    name: 'Selection',
    type: 'shape',
    ...box,
    ...middle(box),
    rotation: 0,
    scale: 1,
    color: '#ffffff',
    hidden: false,
    locked: false,
    opacity: 1,
    blend: 'source-over',
    start: 0,
    duration: 1,
    speed: 1,
    volume: 1,
    offset: 0,
  }
}
export function transformSet(
  items: Item[],
  box: Item,
  next: Pick<Item, 'x' | 'y' | 'w' | 'rotation' | 'flipX' | 'flipY'>,
) {
  const factor = clamp(
    next.w / box.w,
    Math.max(...items.map((i) => 0.001 / i.scale)),
    Math.min(...items.map((i) => 100 / i.scale)),
  )
  const signX = next.flipX ? -1 : 1,
    signY = next.flipY ? -1 : 1
  return items.map((i) => {
    const v = rotate((i.x - box.x) * factor * signX, (i.y - box.y) * factor * signY, next.rotation)
    return {
      ...i,
      x: clamp(next.x + v.x, -1e6, 1e6),
      y: clamp(next.y + v.y, -1e6, 1e6),
      scale: clamp(i.scale * factor, 0.001, 100),
      rotation: (i.rotation * signX * signY + next.rotation) % 360,
      flipX: next.flipX ? !i.flipX : i.flipX,
      flipY: next.flipY ? !i.flipY : i.flipY,
    }
  })
}
