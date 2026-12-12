import svgPath from 'svgpath'
import { type Anchor, type Contour } from '../suite/model'
import { distance, point } from './curves'

// Normalize SVG arcs, quadratic and shorthand commands into editable cubics.
// A final Bézier back to the starting point belongs to that point's in-handle.
export function parseD(d: string) {
  if (d.length > 1800000) throw Error('This SVG path is too long.')
  const parser = svgPath(d)
  if (parser.err || parser.segments.length > 28000)
    throw Error('This path is invalid or contains too many segments.')
  const path = parser.abs().unshort().unarc()
  const contours: Contour[] = []
  let nodes: Anchor[] = []
  let x = 0,
    y = 0
  function finish(closed: boolean) {
    if (nodes.length >= 2) {
      if (closed && distance(nodes[0], nodes.at(-1)!) < 0.00001) {
        const last = nodes.pop()!
        nodes[0].in = last.in
      }
      for (const node of nodes) {
        if (!node.in || !node.out) continue
        const a = node.in,
          b = node.out
        const m = (a.x - node.x) * (b.y - node.y) - (a.y - node.y) * (b.x - node.x)
        node.smooth =
          Math.abs(m) < 0.0001 * distance(node, a) * distance(node, b) &&
          (a.x - node.x) * (b.x - node.x) + (a.y - node.y) * (b.y - node.y) < 0
      }
      if (nodes.length > 1 || nodes[0]?.in || nodes[0]?.out) contours.push({ nodes, closed })
    }
    nodes = []
  }
  for (const s of path.segments) {
    const op = s[0]
    if (op === 'M') {
      finish(false)
      x = s[1]
      y = s[2]
      nodes.push(point(x, y))
      continue
    }
    if (op === 'Z' || op === 'z') {
      if (nodes.length) {
        x = nodes[0].x
        y = nodes[0].y
        finish(true)
      }
      continue
    }
    if (!nodes.length) nodes.push(point(x, y))
    const last = nodes.at(-1)!
    if (op === 'C') {
      last.out = point(s[1], s[2])
      x = s[5]
      y = s[6]
      nodes.push({ x, y, in: point(s[3], s[4]) })
    } else if (op === 'Q') {
      last.out = point((x + 2 * s[1]) / 3, (y + 2 * s[2]) / 3)
      x = s[3]
      y = s[4]
      nodes.push({ x, y, in: point((x + 2 * s[1]) / 3, (y + 2 * s[2]) / 3) })
    } else {
      if (op === 'L') {
        x = s[1]
        y = s[2]
      } else if (op === 'H') {
        x = s[1]
      } else if (op === 'V') {
        y = s[1]
      } else throw Error('Unsupported SVG path command.')
      nodes.push({ x, y })
    }
  }
  finish(false)
  if (contours.length > 1200 || contours.reduce((v, c) => v + c.nodes.length, 0) > 12000)
    throw Error('Simplify this path to 12,000 anchors or fewer.')
  return contours
}
