import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import init from 'pathkit-wasm'
import { type Contour, blank, item, docSchema } from '../src/suite/model'
import {
  at,
  splitAt,
  pathD,
  measureCurve,
  curveBounds,
  vectorHit,
  nearest,
  reverseCurve,
  point,
  control,
  shiftNode,
} from '../src/vector/curves'
import {
  ellipse,
  boxPath,
  globalCurves,
  fitCurves,
  makeVector,
  convert,
  curvesOf,
} from '../src/vector/shapes'
import { parseD } from '../src/vector/svgPaths'
import { operate } from '../src/vector/pathOps'
import { toLocal, sized } from '../src/suite/geometry'

const near = (a: number, b: number, e = 1e-6) => assert.ok(Math.abs(a - b) < e, a + ' != ' + b)
const bez: Contour = {
  closed: false,
  nodes: [
    { x: 15, y: 0, out: { x: 0, y: 40 } },
    { x: 75, y: 0, in: { x: 90, y: 40 } },
  ],
}
test('Cubic subdivision, insertion and reversal preserve shape and measure true extrema', () => {
  const [a, b] = bez.nodes
  const s = splitAt(bez, 0, 0.43)
  const reverse = reverseCurve(bez)
  for (let j = 0; j <= 30; j++) {
    const t = j / 30,
      p = at(a, b, t),
      r = at(reverse.nodes[0], reverse.nodes[1], 1 - t)
    const q = t <= 0.43 ? at(s.nodes[0], s.nodes[1], t / 0.43) : at(s.nodes[1], s.nodes[2], (t - 0.43) / 0.57)
    near(p.x, q.x)
    near(p.y, q.y)
    near(p.x, r.x)
    near(p.y, r.y)
  }
  const box = curveBounds([bez])
  near(box.h, 30)
  assert.ok(box.w < 90 && box.w > 60)
  const n = nearest(bez, { x: 45, y: 29 })
  near(n.t, 0.5, 0.01)
  near(n.distance, 1, 0.01)
  const c = ellipse(0, 0, 200, 200)
  const circle = measureCurve(c, 0.005)
  near(circle.length, Math.PI * 200, 0.1)
  near(circle.sample(circle.length * 0.25).x, 200, 0.02)
  near(circle.sample(circle.length * 1.25).y, 100, 0.02)
  const reflected = control(point(20, 20), 'out', point(30, 20), 'reflect')
  assert.deepEqual(reflected.in, point(10, 20))
  assert.deepEqual(control(reflected, 'out', point(20, 0)).in, point(20, 30))
})
test('Path transforms retain world coordinates and curve handles at nonuniform sizes', () => {
  const seed = item('shape', 'Flipped', {
    shape: 'ellipse',
    w: 361,
    h: 218,
    x: 82,
    y: 64,
    rotation: 63,
    scale: 1.6,
    flipY: true,
  })
  const i = convert(seed),
    source = globalCurves(i)
  const nodes = curvesOf(i)[0].nodes.slice()
  nodes[0] = shiftNode(nodes[0], -40, -28)
  const next = { ...i, ...fitCurves(i, [{ closed: true, nodes }]) }
  const result = globalCurves(next)
  for (let j = 1; j <= 3; j++) {
    near(result[0].nodes[j].x, source[0].nodes[j].x)
    near(result[0].nodes[j].in!.y, source[0].nodes[j].in!.y)
  }
  const stretched = sized(next, 2 * next.w, next.h * 0.5)
  const last = stretched.contours![0].nodes[3]
  near(last.in!.y, next.contours![0].nodes[3].in!.y * 0.5)
  near(last.out!.x, next.contours![0].nodes[3].out!.x * 2)
  assert.doesNotThrow(() => docSchema.parse({ ...blank('photo'), items: [next, stretched].slice(1) }))
})
test('Cubic path import preserves closure handles, relative curves, arcs and compound winding', () => {
  const compound = parseD('M0 0h200v200h-200zM50 100a50 50 0 1 1 100 0a50 50 0 1 1 -100 0z')
  assert.equal(compound.length, 2)
  assert.equal(compound[1].nodes.length, 4)
  assert.ok(compound[1].nodes[0].in)
  assert.equal(pathD(parseD(pathD(compound))), pathD(compound))
  const i = makeVector(compound, 'Ring', { rule: 'evenodd' })
  assert.ok(vectorHit(i, toLocal(i, point(12, 12)), 1))
  assert.ok(!vectorHit(i, toLocal(i, point(101, 99)), 2))
  const q = parseD('M30 10q20 -12 60 -4t60 4S255 33 260 40')
  assert.equal(q[0].nodes.length, 4)
  assert.throws(() => parseD('wrong path'))
})
test('Path engine performs four geometric boolean operations and stroke expansion', async () => {
  const path = createRequire(import.meta.url).resolve('pathkit-wasm/bin/pathkit.wasm')
  const kit = await init({ wasmBinary: readFileSync(path) })
  const rows = [makeVector([boxPath(0, 0, 100, 100)], 'A'), makeVector([ellipse(50, 0, 100, 100)], 'B')]
  const expected = {
    Union: [true, true, true],
    Subtract: [true, false, false],
    Intersect: [false, true, false],
    Exclude: [true, false, true],
  }
  for (const op of ['Union', 'Subtract', 'Intersect', 'Exclude'] as const) {
    const { contours, rule } = operate(kit, { rows, op })
    const result = makeVector(contours, op, { rule })
    assert.deepEqual(
      [25, 75, 125].map((x) => vectorHit(result, toLocal(result, point(x, 50)), 0)),
      expected[op],
    )
    assert.ok(contours.some((c) => c.nodes.some((n) => n.in || n.out)))
  }
  const open = makeVector([bez], 'Arc', { outline: 10, fill: false })
  const shape = operate(kit, { rows: [open], op: 'Outline' })
  assert.ok(shape.contours.every((c) => c.closed))
  assert.ok(curveBounds(shape.contours).h > 36)
})
