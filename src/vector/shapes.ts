import { type Anchor, type Contour, type Item, type Ink, item, clamp, nano } from '../suite/model'
import { looksOf } from '../suite/richText'
import { toWorld } from '../suite/geometry'
import { curveBounds, mapCurves, point, measureCurve } from './curves'
const quarter = 0.5522847498307936
export const isVector = (i: Item) => i.type === 'path' || i.type === 'shape'
export const editable = (i?: Item): i is Item =>
  !!i && !i.hidden && !i.locked && (isVector(i) || !!((i.lettering || i.inside) && i.contours))
export function ellipse(x: number, y: number, w: number, h: number): Contour {
  const l = x,
    r = x + w,
    t = y,
    b = y + h,
    c = x + w / 2,
    d = y + h / 2,
    rx = (quarter * w) / 2,
    ry = (quarter * h) / 2
  return {
    closed: true,
    nodes: [
      { x: c, y: t, in: point(c - rx, t), out: point(c + rx, t), smooth: true },
      { x: r, y: d, in: point(r, d - ry), out: point(r, d + ry), smooth: true },
      { x: c, y: b, in: point(c + rx, b), out: point(c - rx, b), smooth: true },
      { x: l, y: d, in: point(l, d + ry), out: point(l, d - ry), smooth: true },
    ],
  }
}
export function boxPath(x: number, y: number, w: number, h: number, rx = 0, ry = rx): Contour {
  if (rx <= 0 || ry <= 0)
    return { closed: true, nodes: [point(x, y), point(x + w, y), point(x + w, y + h), point(x, y + h)] }
  const ratio = Math.min(1, w / (2 * rx), h / (2 * ry))
  rx *= ratio
  ry *= ratio
  const right = x + w,
    bottom = y + h,
    dx = rx * (1 - quarter),
    dy = ry * (1 - quarter)
  return {
    closed: true,
    nodes: [
      { x: x + rx, y, in: point(x + dx, y) },
      { x: right - rx, y, out: point(right - dx, y) },
      { x: right, y: y + ry, in: point(right, y + dy) },
      { x: right, y: bottom - ry, out: point(right, bottom - dy) },
      { x: right - rx, y: bottom, in: point(right - dx, bottom) },
      { x: x + rx, y: bottom, out: point(x + dx, bottom) },
      { x, y: bottom - ry, in: point(x, bottom - dy) },
      { x, y: y + ry, out: point(x, y + dy) },
    ],
  }
}
export function oldPath(i: Item): Contour {
  const p = i.path || []
  const nodes: Anchor[] = p.length ? [{ ...p[0] }] : []
  for (let j = 1; j < p.length; j++) {
    const a = p[j],
      b = p[j + 1]
    if (!i.smooth || !b) nodes.push({ ...a })
    else {
      const prev = nodes.at(-1)!,
        end = point((a.x + b.x) / 2, (a.y + b.y) / 2)
      prev.out = point((prev.x + 2 * a.x) / 3, (prev.y + 2 * a.y) / 3)
      nodes.push({ ...end, in: point((end.x + 2 * a.x) / 3, (end.y + 2 * a.y) / 3), smooth: true })
    }
  }
  return { closed: !!i.closed, nodes }
}
export function curvesOf(i: Item): Contour[] {
  if (i.contours) return i.contours
  if (i.type === 'path' && i.path) return [oldPath(i)]
  const w = i.w,
    h = i.h,
    p = Math.min((i.outline || 0) / 2, w * 0.499, h * 0.499)
  if (i.shape === 'ellipse') return [ellipse(p, p, w - p * 2, h - p * 2)]
  if (i.shape === 'line' || i.shape === 'arrow') {
    const paths: Contour[] = [{ closed: false, nodes: [point(0, h / 2), point(w, h / 2)] }]
    if (i.shape === 'arrow') {
      const head = Math.min(w / 3, h * 0.7)
      paths.push({
        closed: false,
        nodes: [
          point(w - head, h / 2 - head * 0.6),
          point(w - p, h / 2),
          point(w - head, h / 2 + head * 0.6),
        ],
      })
    }
    return paths
  }
  if (i.shape === 'star' || i.shape === 'polygon' || i.shape === 'triangle' || i.shape === 'diamond') {
    const count = i.shape === 'star' ? 10 : i.shape === 'polygon' ? 6 : i.shape === 'triangle' ? 3 : 4
    return [
      {
        closed: true,
        nodes: Array.from({ length: count }, (_, j) => {
          const r = i.shape === 'star' && j % 2 ? 0.45 : 1,
            t = (2 * Math.PI * j) / count - Math.PI / 2
          return point(w / 2 + (w / 2 - p) * r * Math.cos(t), h / 2 + (h / 2 - p) * r * Math.sin(t))
        }),
      },
    ]
  }
  return [boxPath(p, p, w - p * 2, h - p * 2, i.radius)]
}
export function globalCurves(i: Item) {
  return mapCurves(curvesOf(i), (p) => toWorld(i, p))
}
export function gradient(i: Item): Ink {
  const theta = ((i.gradientAngle ?? 45) * Math.PI) / 180
  const x = Math.cos(theta),
    y = Math.sin(theta)
  const r = (Math.abs(x) * i.w + Math.abs(y) * i.h) / 2
  const a = point(0.5 - (x * r) / i.w, 0.5 - (y * r) / i.h)
  const colors =
    i.colors?.length && i.colors.length >= 2 ? i.colors.slice(0, 32) : [i.color, i.strokeColor || '#000000']
  return {
    kind: 'Linear',
    a,
    b: point(1 - a.x, 1 - a.y),
    stops: colors.map((color, j) => ({ pos: j / Math.max(1, colors.length - 1), color, alpha: 1 })),
  }
}
export function convert(i: Item): Item {
  if (i.contours?.length) return i
  const contours = curvesOf(i)
  const closed = contours.some((c) => c.closed)
  return {
    ...i,
    type: 'path',
    closed,
    ink: i.ink || (i.shape === 'gradient' ? gradient(i) : undefined),
    shape: undefined,
    smooth: undefined,
    path: undefined,
    contours,
    outline: closed ? i.outline : i.outline || 3,
    fill: closed ? i.fill : false,
  }
}
// Move the layer origin when its path changes bounds without shifting the
// artwork in world space, even when the layer is rotated or mirrored.
export function fitCurves(i: Item, contours: Contour[], pad?: number): Partial<Item> {
  if (!contours.length || !contours.some((c) => c.nodes.length)) throw Error('The result is empty.')
  const stroke = i.outline || 0
  const margin =
    pad ??
    (i.lettering
      ? Math.abs(i.lettering.rise) + Math.max(...looksOf(i).map((q) => q.size || 48)) * 1.6 + stroke / 2
      : Math.max(1, stroke * (i.join === 'miter' ? 2 : 0.5) + 0.5))
  const b = curveBounds(contours, margin)
  const center = toWorld(i, point(b.x + b.w / 2, b.y + b.h / 2))
  const rows = mapCurves(contours, (p) => point(p.x - b.x, p.y - b.y))
  return { x: center.x, y: center.y, w: b.w, h: b.h, contours: rows, closed: rows.some((c) => c.closed) }
}
export function makeVector(contours: Contour[], name: string, props: Partial<Item> = {}) {
  const seed = item('path', name, { w: 1, h: 1, x: 0.5, y: 0.5, outline: 0, ...props })
  return { ...seed, ...fitCurves(seed, contours) }
}
export function pathText(i: Item, color: string) {
  const c = curvesOf(i)[0]
  const size = Math.round(clamp(measureCurve(c).length / 15, 8, 320))
  const t = item('text', 'Type on path', {
    x: i.x,
    y: i.y,
    w: i.w,
    h: i.h,
    scale: i.scale,
    rotation: i.rotation,
    flipX: i.flipX,
    flipY: i.flipY,
    text: 'Type on a path',
    weight: 660,
    font: 'Space Grotesk Variable',
    color,
    size,
    align: 'center',
    tracking: Math.round(size * 0.02),
    lettering: { offset: c.closed ? 0.5 : 0, rise: size * 0.1, reverse: false, fit: false },
  })
  return { ...t, ...fitCurves(t, [c]) }
}
/** Text that fills a closed shape, line by line. */
export function textInside(i: Item, color: string) {
  const curves = curvesOf(i).filter((c) => c.closed)
  if (!curves.length) throw Error('Close this path first, so there is an inside to fill.')
  const b = curveBounds(curves)
  const size = Math.round(clamp(Math.sqrt(b.w * b.h) / 11, 8, 320))
  const { x, y, w, h, scale, rotation, flipX, flipY } = i
  const t = item('text', 'Text inside shape', {
    ...{ x, y, w, h, scale, rotation, flipX, flipY },
    text: 'Type here and the words fill the shape, however it bends',
    weight: 500,
    font: 'Space Grotesk Variable',
    color,
    size,
    align: 'center',
    inside: { pad: Math.round(size * 0.35) },
  })
  return { ...t, ...fitCurves(t, curves, 1) }
}
export const bends = ['Arch', 'Bowl', 'Wave', 'Circle'] as const
/** Bend a line of text along a ready-made curve, about as long as the text is. */
export function bendText(i: Item, bend: (typeof bends)[number], width: number): Partial<Item> {
  const size = i.size || 48,
    w = Math.max(size, width * 1.04),
    cx = i.w / 2,
    cy = i.h / 2
  const lettering = { offset: 0, rise: 0, reverse: false, fit: false }
  let c: Contour
  if (bend === 'Circle') {
    // Start at the bottom, so that centered text sits on top.
    const r = Math.max(size * 0.8, (w * 1.12) / (2 * Math.PI)),
      whole = ellipse(cx - r, cy - r, 2 * r, 2 * r)
    c = { ...whole, nodes: [...whole.nodes.slice(2), ...whole.nodes.slice(0, 2)] }
  } else if (bend === 'Wave') {
    const a = w * 0.16
    c = {
      closed: false,
      nodes: [
        { x: cx - w / 2, y: cy, out: point(cx - w / 3, cy - a) },
        { x: cx, y: cy, in: point(cx - w / 6, cy - a), out: point(cx + w / 6, cy + a), smooth: true },
        { x: cx + w / 2, y: cy, in: point(cx + w / 3, cy + a) },
      ],
    }
  } else {
    const a = w * 0.2 * (bend === 'Arch' ? -1 : 1),
      half = w * 0.47
    c = {
      closed: false,
      nodes: [
        { x: cx - half, y: cy - a / 2, out: point(cx - half * 0.55, cy + a * 0.6) },
        { x: cx + half, y: cy - a / 2, in: point(cx + half * 0.55, cy + a * 0.6) },
      ],
    }
  }
  // The box follows the letters. A layer that already bends keeps its middle.
  return {
    lettering,
    inside: undefined,
    align: 'center',
    ...fitCurves({ ...i, lettering, inside: undefined }, [c]),
    ...(i.contours ? { x: i.x, y: i.y } : {}),
  }
}
export function splitPaths(i: Item) {
  const converted = convert(i)
  return curvesOf(converted).map((c, j) => ({
    ...converted,
    ...fitCurves(converted, [c]),
    id: nano(),
    name: (i.name + ' ' + (j + 1)).slice(0, 256),
  }))
}
