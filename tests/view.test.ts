import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nearby, nearbyRows, overlaps } from '../src/visible'
import { View } from '../src/view'
import type { Studio } from '../src/studio'

test('The drawn part of a song covers the screen with room to spare, and moves in steps', () => {
  for (const at of [0, 130, 499, 2500, 5000]) {
    const [from, to] = nearby(at, 1000, 6000)
    assert.ok(from === 0 || from * 6000 <= at - 500)
    assert.ok(to === 1 || to * 6000 >= at + 1500)
  }
  assert.deepEqual(nearby(510, 1000, 6000), nearby(740, 1000, 6000))
  assert.deepEqual(nearby(0, 1000, 1000), [0, 1])
  // Before the first layout there is nothing to measure.
  assert.deepEqual(nearby(0, 0, 0), [0, 1])
  for (const top of [0, 77, 3000]) {
    const [first, last] = nearbyRows(top, 480, 56)
    assert.ok(first * 56 <= top && last * 56 >= top + 480 + 4 * 56)
    assert.ok(last - first <= 24)
  }
})
test('A region that only reaches into the drawn part still counts', () => {
  assert.ok(overlaps(0, 100, 50, 60))
  assert.ok(overlaps(40, 10, 50, 60))
  assert.ok(!overlaps(0, 49, 50, 60))
  assert.ok(!overlaps(61, 5, 50, 60))
})
test('A view only goes stale when a field it read has changed, and stays consistent until then', () => {
  const studio = (values: object) => values as unknown as Studio
  const source = { current: studio({ zoom: 1, snap: 1, tool: 'Select' }) }
  const view = new View(source)
  assert.equal(view.studio.zoom, 1)
  source.current = studio({ zoom: 1, snap: 0.5, tool: 'Draw' })
  assert.ok(view.fresh)
  // A click handler can ask for something the drawing never needed.
  assert.equal(view.studio.snap, 0.5)
  // A component passes its view on, so what the child follows, it follows too.
  const child = new View({ current: view.studio })
  assert.equal(child.studio.tool, 'Draw')
  source.current = studio({ zoom: 1, snap: 0.5, tool: 'Split' })
  assert.equal(view.fresh, false)
  assert.equal(view.studio.tool, 'Draw')
})
