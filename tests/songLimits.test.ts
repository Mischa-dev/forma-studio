import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Clip } from '../src/model'
import { makeTrack } from '../src/music'
import { editSizeError, notesRemaining, takeSizeError } from '../src/songLimits'

// Only array lengths are needed to budget a candidate edit.
const row = makeTrack('piano')
const part = (id: string, count = 0): Clip => ({
  id,
  start: 0,
  duration: 1,
  name: 'Part',
  notes: new Array(count),
})
function lane(count: number, id = row.id) {
  return { ...row, id, clips: Array.from({ length: count }, (_, i) => part('c' + i)) }
}
const empty = [row]
function song(notes: number) {
  return [
    { ...row, clips: Array.from({ length: 10 }, (_, i) => part('c' + i, 25000 + (i === 0 ? notes : 0))) },
  ]
}

test('Preflight checks local and total clip and note counts together, before saving', () => {
  const full = Array.from({ length: 8 }, (_, i) => lane(2048, 't' + i))
  assert.equal(editSizeError(empty, full), undefined)
  assert.match(editSizeError(empty, [...full, lane(1, 'extra')])!, /16,384/)
  assert.match(editSizeError(empty, [lane(2049)])!, /2,048/)
  assert.equal(notesRemaining(song(-1)), 1)
  assert.equal(notesRemaining(song(0)), 0)
  assert.equal(notesRemaining(song(1)), 0)
  assert.equal(editSizeError(empty, song(0)), undefined)
  assert.match(editSizeError(empty, song(1))!, /250,000/)
  assert.match(editSizeError(empty, [{ ...row, clips: [part('take', 32769)] }])!, /32,768/)
  assert.match(
    editSizeError(
      empty,
      Array.from({ length: 129 }, (_, i) => lane(0, 't' + i)),
    )!,
    /128/,
  )
})

test('A take can exceed one clip before exhausting the available song budget', () => {
  assert.equal(takeSizeError(empty, 32768), undefined)
  assert.match(takeSizeError(empty, 32769)!, /32,768/)
  assert.equal(takeSizeError(song(0), 0), undefined)
  assert.match(takeSizeError(song(-1), 2)!, /250,000/)
})

test('A device draft above a limit can be repaired without growing any overflowing part', () => {
  const take = (notes: number, id = 'take') => [{ ...row, clips: [part(id, notes)] }]
  assert.equal(editSizeError(take(32770), take(32769)), undefined)
  assert.equal(editSizeError(take(32769), take(32768)), undefined)
  assert.match(editSizeError(take(32769), take(32770))!, /32,768/)
  assert.match(editSizeError(take(32770), take(32769, 'other'))!, /32,768/)
  assert.equal(editSizeError(song(2), song(1)), undefined)
  assert.match(editSizeError(song(1), song(2))!, /250,000/)
  assert.equal(editSizeError([lane(2050)], [lane(2049)]), undefined)
  assert.match(editSizeError([lane(2049)], [lane(2050)])!, /2,048/)
})
