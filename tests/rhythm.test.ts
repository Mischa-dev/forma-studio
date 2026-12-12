import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { meter, clipPages } from '../src/conductor'
import { rhythm, writeStep, pulseSteps, rowNotes, cellSettings } from '../src/rhythm'

test('Drum pages follow a pickup, odd meters and a partial ending', () => {
  const grid = meter({
    beats: 4,
    beatUnit: 4,
    meters: [
      { id: 'm', beat: 4, unit: 8, beats: 7 },
      { id: 'n', beat: 11, unit: 4, beats: 3 },
    ],
  })
  const { offsetAt, pageAt, count } = clipPages(grid, { start: 3.375, duration: 8.625 })
  assert.equal(count, 4)
  assert.deepEqual([0, 1, 2, 3, 4].map(offsetAt), [0, 0.625, 4.125, 7.625, 8.625])
  assert.deepEqual([0, 0.625, 5, 8].map(pageAt), [0, 1, 2, 3])
  assert.equal(rhythm(offsetAt(1), offsetAt(2), 4).count, 14)
})
test('Evenly spread drum pulses preserve their count with any rotation', () => {
  for (let len = 1; len <= 40; len++)
    for (let n = 1; n <= len; n++) {
      const seq = pulseSteps(len, n, -5)
      assert.equal(new Set(seq).size, n)
      const gaps = seq.map((a, i) => (seq[i + 1] ?? seq[0] + len) - a)
      assert.ok(Math.max(...gaps) - Math.min(...gaps) <= 1)
    }
})
test('Rolls use ordinary events with stable IDs and a velocity slope, including late hits and tuplets', () => {
  for (const division of [2, 3, 4, 6, 8]) {
    const grid = rhythm(3.125, 7.75, division)
    for (let index = 0; index < grid.count; index++)
      for (const shift of [-14, 0, 35, 70]) {
        const settings = { velocity: 112, tail: 17, repeats: 8, shift }
        const beats = writeStep(grid, index, 36, [], settings)
        for (const n of beats) {
          assert.equal(grid.step(n), index)
          assert.ok(grid.includes(n))
          assert.ok(n.duration > 0 && n.duration + n.start <= grid.end + 1e-9)
        }
        const get = cellSettings(grid, index, beats, 100)
        assert.equal(get.velocity, 112)
        if (beats.length > 1) assert.equal(get.tail, 17)
        const later = writeStep(grid, index, 36, beats, { ...get, velocity: 66 })
        assert.deepEqual(
          later.map((v) => v.id),
          beats.map((v) => v.id),
        )
      }
  }
})
test('A drum row edit keeps rolls grouped, preserving other rows and adjacent bars', () => {
  const grid = rhythm(4, 8, 4)
  const cell = { velocity: 110, tail: 34, repeats: 3, shift: 0 }
  const notes = writeStep(grid, 15, 60, [], cell)
  const hat = { ...notes[1], pitch: 42, id: 'hat' },
    other = { ...notes[1], start: 2, id: 'previous' }
  const all = [...notes, hat, other]
  const shifted = rowNotes(grid, all, 36, 'right')
  assert.ok(shifted.includes(hat) && shifted.includes(other))
  for (const n of shifted.slice(2)) assert.equal(grid.step(n), 0)
  const back = rowNotes(grid, shifted, 36, 'left')
  for (const n of notes) assert.ok(Math.abs(back.find((q) => q.id === n.id)!.start - n.start) < 1e-8)
  const clean = rowNotes(grid, all, 36, 'clear')
  assert.deepEqual(clean, [hat, other])
})
