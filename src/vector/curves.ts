import { type Point, type Anchor, type Contour, type Item, clamp, round } from '../suite/model'
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
export const point = (x: number, y: number) => ({ x, y })
const plain = (p: Point) => point(p.x, p.y)
const add = (a: Point, b: Point, s = 1) => point(a.x + b.x * s, a.y + b.y * s)
const sub = (a: Point, b: Point) => point(a.x - b.x, a.y - b.y)
const lerp = (a: Point, b: Point, t: number) => point(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t)
export function mapCurves(c: Contour[], fn: (p: Point) => Point) {
  return c.map(({ closed, nodes }) => ({
    closed,
    nodes: nodes.map((p) => ({ ...fn(p), in: p.in && fn(p.in), out: p.out && fn(p.out), smooth: p.smooth })),
  }))
}
export function reverseCurve(c: Contour): Contour {
  const reversed = c.nodes
    .slice()
    .reverse()
    .map((n) => ({ ...n, out: n.in, in: n.out }))
  if (c.closed) reversed.unshift(reversed.pop()!)
  return { ...c, nodes: reversed }
}
export function shiftNode(n: Anchor, dx: number, dy: number) {
  const move = (p: Point) => point(p.x + dx, p.y + dy)
  return { ...move(n), in: n.in && move(n.in), out: n.out && move(n.out), smooth: n.smooth }
}
export function control(
  n: Anchor,
  handle: 'in' | 'out',
  position: Point,
  kind: 'follow' | 'break' | 'reflect' = 'follow',
): Anchor {
  const other = handle === 'in' ? 'out' : 'in'
  const smooth = kind === 'reflect' || (kind === 'follow' && n.smooth)
  const len = distance(position, n)
  const k = kind === 'reflect' ? -1 : n[other] && len > 0 ? -distance(n[other], n) / len : 0
  return {
    ...n,
    [handle]: plain(position),
    [other]: smooth && k ? add(n, sub(position, n), k) : n[other],
    smooth,
  }
}
export function soften(c: Contour, index: number, on = true): Anchor {
  const a = c.nodes[index],
    n = c.nodes.length
  if (!on || n < 2) return plain(a)
  const before = index || c.closed ? c.nodes[(index + n - 1) % n] : undefined
  const after = index + 1 < n || c.closed ? c.nodes[(index + 1) % n] : undefined
  let tangent = sub(after || a, before || a)
  const len = Math.hypot(tangent.x, tangent.y)
  if (len < 0.000001) tangent = point(1, 0)
  else tangent = point(tangent.x / len, tangent.y / len)
  return {
    ...plain(a),
    smooth: true,
    in: before && add(a, tangent, -distance(before, a) / 3),
    out: after && add(a, tangent, distance(after, a) / 3),
  }
}
export function smoothed(c: Contour): Contour {
  return { ...c, nodes: c.nodes.map((_, j) => soften(c, j)) }
}
export const edges = (c: Contour) => c.nodes.length - (c.closed ? 0 : 1)
export function at(a: Anchor, b: Anchor, t: number) {
  if (!a.out && !b.in) return lerp(a, b, t)
  const p = a.out || a,
    q = b.in || b
  const u = 1 - t,
    k0 = u ** 3,
    k1 = 3 * u * u * t,
    k2 = 3 * u * t * t,
    k3 = t ** 3
  return point(a.x * k0 + p.x * k1 + q.x * k2 + b.x * k3, a.y * k0 + p.y * k1 + q.y * k2 + b.y * k3)
}
function cut(a: Anchor, b: Anchor, t: number): [Anchor, Anchor, Anchor] {
  if (!a.out && !b.in) return [a, lerp(a, b, t), b]
  const p = a.out || a,
    q = b.in || b
  const h = lerp(a, p, t),
    j = lerp(p, q, t),
    k = lerp(q, b, t)
  const x = lerp(h, j, t),
    y = lerp(j, k, t)
  return [
    { ...a, out: h },
    { ...lerp(x, y, t), in: x, out: y, smooth: true },
    { ...b, in: k },
  ]
}
export function splitAt(c: Contour, index: number, t: number) {
  const nodes = c.nodes.slice()
  const next = (index + 1) % nodes.length
  const [a, mid, b] = cut(nodes[index], nodes[next], t)
  nodes[index] = a
  nodes[next] = b
  nodes.splice(index + 1, 0, mid)
  return { ...c, nodes }
}
export function breakAt(c: Contour, j: number): Contour[] {
  const a = c.nodes[j]
  const head = { ...a, in: undefined, smooth: false },
    tail = { ...a, out: undefined, smooth: false }
  if (c.closed)
    return [{ closed: false, nodes: [head, ...c.nodes.slice(j + 1), ...c.nodes.slice(0, j), tail] }]
  if (j === 0 || j === c.nodes.length - 1) return [c]
  return [
    { closed: false, nodes: [...c.nodes.slice(0, j), tail] },
    { closed: false, nodes: [head, ...c.nodes.slice(j + 1)] },
  ]
}
function extrema(a: number, b: number, c: number, d: number) {
  // Cubic extrema are roots of the quadratic derivative.
  const x = -a + 3 * b - 3 * c + d,
    y = 2 * (a - 2 * b + c),
    z = b - a
  if (Math.abs(x) < 1e-12) return Math.abs(y) < 1e-12 ? [] : [-z / y]
  const n = y * y - 4 * x * z
  return n < 0 ? [] : [(-y + Math.sqrt(n)) / (2 * x), (-y - Math.sqrt(n)) / (2 * x)]
}
export function curveBounds(curves: Contour[], margin = 0) {
  let x = Infinity,
    y = Infinity,
    r = -Infinity,
    b = -Infinity
  function add(q: Point) {
    x = Math.min(x, q.x)
    y = Math.min(y, q.y)
    r = Math.max(r, q.x)
    b = Math.max(b, q.y)
  }
  for (const c of curves) {
    c.nodes.forEach(add)
    for (let j = 0; j < edges(c); j++) {
      const a = c.nodes[j],
        z = c.nodes[(j + 1) % c.nodes.length],
        p = a.out || a,
        q = z.in || z
      if (!a.out && !z.in) continue
      for (const k of ['x', 'y'] as const)
        for (const t of extrema(a[k], p[k], q[k], z[k])) if (t > 0 && t < 1) add(at(a, z, t))
    }
  }
  if (!Number.isFinite(x)) return { x: 0, y: 0, w: 1, h: 1 }
  return {
    x: x - margin,
    y: y - margin,
    w: Math.max(0.01, r - x + 2 * margin),
    h: Math.max(0.01, b - y + 2 * margin),
  }
}
export function pathD(curves: Contour[], digits = 4) {
  const pair = (p: Point) => round(p.x, digits) + ' ' + round(p.y, digits)
  let text = ''
  for (const c of curves) {
    const { nodes } = c
    if (!nodes.length) continue
    text += 'M' + pair(nodes[0])
    for (let j = 0; j < edges(c); j++) {
      const a = nodes[j],
        b = nodes[(j + 1) % nodes.length]
      if (a.out || b.in) text += 'C' + pair(a.out || a) + ' ' + pair(b.in || b) + ' ' + pair(b)
      else if (j + 1 < nodes.length) text += 'L' + pair(b)
    }
    if (c.closed) text += 'Z'
  }
  return text
}
type Trace = Pick<CanvasRenderingContext2D, 'moveTo' | 'bezierCurveTo' | 'lineTo' | 'closePath'>
export function trace(ctx: Trace, curves: Contour[]) {
  for (const c of curves) {
    const { nodes } = c
    if (!nodes.length) continue
    ctx.moveTo(nodes[0].x, nodes[0].y)
    for (let j = 0; j < edges(c); j++) {
      const a = nodes[j],
        b = nodes[(j + 1) % nodes.length]
      if (a.out || b.in) {
        const l = a.out || a,
          r = b.in || b
        ctx.bezierCurveTo(l.x, l.y, r.x, r.y, b.x, b.y)
      } else if (j + 1 < nodes.length) ctx.lineTo(b.x, b.y)
    }
    if (c.closed) ctx.closePath()
  }
}
export type Segment = { a: Point; b: Point; edge: number; from: number; to: number }
export function visit(c: Contour, epsilon: number, fn: (s: Segment) => void) {
  function step(a: Anchor, b: Anchor, edge: number, t: number, v: number, depth: number) {
    if ((a.out || b.in) && depth < 10) {
      // Adaptive subdivision also handles loops with coincident endpoints.
      const flat = distance(a.out || a, lerp(a, b, 1 / 3)) + distance(b.in || b, lerp(a, b, 2 / 3))
      if (flat > epsilon * 2) {
        const [p, q, r] = cut(a, b, 0.5),
          u = (t + v) / 2
        step(p, q, edge, t, u, depth + 1)
        step(q, r, edge, u, v, depth + 1)
        return
      }
    }
    fn({ a, b, edge, from: t, to: v })
  }
  for (let j = 0; j < edges(c); j++) step(c.nodes[j], c.nodes[(j + 1) % c.nodes.length], j, 0, 1, 0)
}
export function nearest(c: Contour, cursor: Point, precision = 0.25) {
  let dist = Infinity,
    edge = 0,
    t = 0
  visit(c, precision, ({ a, b, edge: j, from, to }) => {
    const dx = b.x - a.x,
      dy = b.y - a.y
    const u = clamp(((cursor.x - a.x) * dx + (cursor.y - a.y) * dy) / (dx * dx + dy * dy || 1), 0, 1)
    const err = Math.hypot(cursor.x - a.x - dx * u, cursor.y - a.y - dy * u)
    if (err < dist) {
      dist = err
      edge = j
      t = from + u * (to - from)
    }
  })
  return { distance: dist, edge, t }
}
export function vectorHit(i: Item, p: Point, padding: number) {
  const radius = padding + (i.outline || 0) / 2
  if (p.x < -radius || p.y < -radius || p.x > i.w + radius || p.y > i.h + radius) return false
  let winding = 0,
    near = false
  for (const c of i.contours || []) {
    visit(c, Math.max(0.2, padding / 5), ({ a, b }) => {
      if (
        i.fill !== false &&
        c.closed &&
        a.y > p.y !== b.y > p.y &&
        p.x < a.x + ((p.y - a.y) * (b.x - a.x)) / (b.y - a.y)
      )
        winding += a.y > b.y ? 1 : -1
      if (near) return
      const dx = b.x - a.x,
        dy = b.y - a.y
      const t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1), 0, 1)
      near = Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t) <= radius
    })
    if (near) return true
  }
  return !!(i.rule === 'evenodd' ? winding % 2 : winding)
}
export function measureCurve(c: Contour, precision = 0.22) {
  const parts: (Segment & { start: number; end: number })[] = []
  let length = 0
  visit(c, precision, (s) => {
    const start = length
    length += distance(s.a, s.b)
    if (length > start) parts.push({ ...s, start, end: length })
  })
  function sample(x: number) {
    if (!parts.length) return { x: c.nodes[0].x, y: c.nodes[0].y, angle: 0 }
    let lo = 0,
      hi = parts.length - 1
    x = c.closed ? ((x % length) + length) % length : clamp(x, 0, length)
    while (hi > lo) {
      const m = (lo + hi) >> 1
      if (parts[m].end < x) lo = m + 1
      else hi = m
    }
    const s = parts[lo]
    return {
      ...lerp(s.a, s.b, (x - s.start) / (s.end - s.start)),
      angle: Math.atan2(s.b.y - s.a.y, s.b.x - s.a.x),
    }
  }
  return { length, sample }
}
