import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  convex,
  square,
  matrix,
  project,
  liquify,
  unpackField,
  packField,
  warpRows,
  fieldSize,
  type Quad,
} from '../src/suite/warp'
import { item, itemSchema } from '../src/suite/model'

test('Corner pin and perspective correction are inverses and reject crossed points', () => {
  const corners: Quad = [
    [0.2, 0.1],
    [0.77, 0.06],
    [0.9, 0.96],
    [0, 0.8],
  ]
  const m = matrix({ corners }),
    q = matrix({ corners, rectify: true })
  for (const [j, p] of corners.entries()) {
    const a = project(m, ...p),
      b = project(q, ...square()[j])
    for (let i = 0; i < 2; i++) {
      assert.ok(Math.abs(a[i] - square()[j][i]) < 1e-6)
      assert.ok(Math.abs(b[i] - p[i]) < 1e-6)
    }
  }
  assert.equal(convex([corners[0], corners[2], corners[1], corners[3]]), false)
})
test('Liquify composes and restores a compact displacement grid', () => {
  const mesh = liquify(unpackField(), 'Push', [0.5, 0.44], [0.55, 0.52], 1, 0.25, 1)
  assert.equal(mesh.length, fieldSize)
  const field = packField(mesh)
  assert.ok(field && field.length < 52000)
  assert.ok(itemSchema.safeParse(item('image', 'Tilt', { warp: { field } })).success)
  const result = unpackField(field)
  assert.ok(result.every((n, k) => Math.abs(n - mesh[k]) < 0.00002))
  const restored = liquify(mesh, 'Restore', [0.5, 0.44], [0.5, 0.44], 1, 0.5, 1)
  const max = (v: Float32Array) => v.reduce((n, x) => Math.max(n, Math.abs(x)), 0)
  assert.ok(max(restored) < max(mesh) * 0.17)
  assert.ok(!packField(unpackField()))
})
test('Bilinear resampling interpolates alpha without introducing colors from invisible pixels', () => {
  const src = { width: 2, height: 1, data: new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 0]) }
  const out = { ...src, data: src.data.slice() }
  warpRows(src, out, 0, { zoom: 2 })
  assert.deepEqual([...out.data], [255, 0, 0, 191, 255, 0, 0, 64])
})
