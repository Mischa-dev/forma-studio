import test from 'node:test'
import assert from 'node:assert/strict'
import { type BrushStyle, type Stroke, item } from '../src/suite/model'
import { type Marks, brushReach, marksOf } from '../src/suite/brush'
import { feel, leanOf, SpeedPressure, Steady } from '../src/suite/pen'
import { brushes, strokeOf } from '../src/photo/brushes'
import { sized } from '../src/suite/geometry'

const points = Array.from({ length: 60 }, (_, k) => ({
  x: k * 7,
  y: 100 + Math.sin(k / 4) * 60,
  p: 0.5 + 0.5 * Math.sin(k / 6),
  t: k > 30 ? 0.5 : 0,
  a: 1,
}))
const stroke = (style: BrushStyle, n = points.length): Stroke => ({
  id: 'one',
  mode: 'paint',
  color: '#ffffff',
  size: 30,
  softness: 0.2,
  opacity: 1,
  brush: style,
  points: points.slice(0, n),
})
const styled = brushes.filter((b) => b.style)

test('drawing a stroke bit by bit leaves the same marks as drawing it at once', () => {
  for (const { name, style } of styled) {
    let live: Marks | undefined
    let kept = 0
    for (let n = 1; n <= points.length; n += n % 3 ? 1 : 2) {
      const before = live
      live = marksOf(stroke(style!, n), live)
      if (n > 4) {
        assert.equal(live, before, name + ' starts over')
        assert.ok(live.settled.length >= kept, name + ' takes back a finished mark')
      }
      kept = live.settled.length
      const whole = marksOf(stroke(style!, n))
      assert.deepEqual([...live.settled, ...live.tail], [...whole.settled, ...whole.tail], name + ' at ' + n)
    }
  }
})
test('shortening or changing a stroke starts its marks again', () => {
  const style = styled[0].style!
  const long = marksOf(stroke(style)),
    settled = [...long.settled]
  const short = marksOf(stroke(style, 20), long)
  assert.notEqual(short, long)
  assert.ok(short.settled.length < settled.length)
  const other = { ...stroke(style), size: 12 }
  assert.deepEqual(marksOf(other, marksOf(stroke(style))), marksOf(other))
})
test('marks never leave the area that gets redrawn', () => {
  for (const { name, style } of styled) {
    const s = stroke(style!),
      { settled, tail } = marksOf(s)
    for (const d of [...settled, ...tail]) {
      const near = Math.min(...points.map((p) => Math.hypot(p.x - d.x, p.y - d.y)))
      // Points are up to 17 apart, so a mark on the line can be 9 from the nearest one.
      assert.ok(near + d.d / 2 <= brushReach(s) + 9, name + ' strays')
    }
  }
})
test('a tap leaves one mark, and lighter pressure a smaller one', () => {
  const style = brushes.find((b) => b.name === 'Ink pen')!.style!
  const tap = (p: number) => marksOf({ ...stroke(style), points: [{ x: 5, y: 5, p }] }).tail
  assert.equal(tap(1).length, 1)
  assert.ok(tap(0.3)[0].d < tap(1)[0].d / 2)
})
test('resizing a layer keeps the paper grain in proportion', () => {
  const chalk = brushes.find((b) => b.name === 'Chalk')!
  const s = { ...stroke(chalk.style!), ...strokeOf(chalk) }
  const big = sized(item('draw', 'Paint', { w: 400, h: 300, strokes: [s] }), 800, 600).strokes![0]
  assert.equal(big.size, s.size * 2)
  assert.equal(big.brush!.grainSize, s.brush!.grainSize * 2)
  assert.equal(marksOf(big).settled.length, marksOf(s).settled.length)
})

test('smoothing gives one line however often the pen reports, and ends at the hand', () => {
  const run = (step: number) => {
    const pen = new Steady({ x: 0, y: 0 }, 30)
    let last = { x: 0, y: 0 }
    for (let x = step; x <= 120; x += step) last = pen.add({ x, y: 0 }).at(-1)!
    for (let y = step; y <= 40; y += step) last = pen.add({ x: 120, y }).at(-1)!
    return { last, end: pen.finish().at(-1)! }
  }
  const slow = run(1),
    fast = run(40)
  assert.ok(Math.hypot(slow.last.x - fast.last.x, slow.last.y - fast.last.y) < 1e-6)
  assert.deepEqual([fast.end.x, fast.end.y], [120, 40])
  assert.ok(fast.last.y < 40 - 5, 'the paint runs behind the hand')
})
test('smoothing calms a shaky line', () => {
  const pen = new Steady({ x: 0, y: 0 }, 30)
  let most = 0
  for (let k = 1; k < 100; k++)
    for (const q of pen.add({ x: k * 3, y: k % 2 ? 4 : -4 })) most = Math.max(most, Math.abs(q.y))
  assert.ok(most < 1.5, 'still ' + most)
  const plain = new Steady({ x: 0, y: 0 }, 0)
  assert.deepEqual(plain.add({ x: 3, y: 4 }), [{ x: 3, y: 4 }])
  assert.deepEqual(plain.finish(), [])
})
test('pressure and lean follow the pen', () => {
  assert.ok(feel(0.3, 'Light') > feel(0.3, 'Normal') && feel(0.3, 'Normal') > feel(0.3, 'Firm'))
  assert.equal(feel(1, 'Firm'), 1)
  const e = (up: number, a: number) => leanOf({ altitudeAngle: up, azimuthAngle: a } as PointerEvent)
  assert.equal(e(1.2, 1), undefined)
  assert.ok(e(0.4, 2)!.t > 0.5 && e(0.4, 2)!.a === 2)
  // Older browsers only report the two tilts.
  const old = leanOf({ tiltX: 60, tiltY: 0 } as PointerEvent)!
  assert.ok(Math.abs(old.t - e(Math.PI / 6, 0)!.t) < 1e-9 && Math.abs(old.a) < 1e-9)
})
test('a fast mouse draws a thinner line than a slow one', () => {
  const draw = (ms: number) => {
    const s = new SpeedPressure({ x: 0, y: 0 }, 0)
    for (let k = 1; k < 30; k++) s.add({ x: k * 12, y: 0 }, k * ms)
    return s.now
  }
  assert.ok(draw(3) < 0.4 && draw(40) > 0.85)
})
