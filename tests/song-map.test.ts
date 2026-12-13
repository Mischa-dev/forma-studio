import { test } from 'node:test'
import assert from 'node:assert/strict'
import { arrangement, songMaps, arrangementCSV, mapCSV, reviseMap, songStamps } from '../src/board/songMap'
import { blank, docSchema, item } from '../src/suite/model'
import { placeAsset } from '../src/suite/creative'
import { mergeDoc } from '../src/suite/merge'
import { planChanges } from '../src/suite/assist/actions'
import { localPlan } from '../src/suite/assist/local'

const song = () => placeAsset(blank('board'), 0, { id: 'arrangement', tempo: 120 }).doc
test('Meter-aware section timing follows order, hidden cards, independent annotations and portable round trips', () => {
  const d = song(),
    m = songMaps(d)[0]
  const [a, b] = arrangement(d, m)
  assert.equal(b.start, 8)
  const first = reviseMap(d, m, {
    type: 'set',
    id: a.head.id,
    name: 'Bridge',
    patch: { bars: 3, numerator: 7, denominator: 8, bpm: 105 },
  })
  const other = reviseMap(d, m, { type: 'set', id: b.head.id, name: 'Vox', patch: { bars: 5 } })
  const combined = docSchema.parse(mergeDoc(d, first, other))
  const rows = arrangement(combined, songMaps(combined)[0])
  assert.equal(rows[1].start, 6)
  assert.equal(rows[1].end, 16)
  assert.equal(rows[0].head.name, 'Bridge')
  assert.equal(rows[1].head.name, 'Vox')
  assert.equal(rows[1].bar, 4)
  const moved = reviseMap(combined, songMaps(combined)[0], { type: 'move', id: b.head.id, by: -1 })
  assert.equal(arrangement(moved, songMaps(moved)[0])[0].head.name, 'Vox')
  assert.equal(moved.items.find((i) => i.id === b.detail?.id)?.x, a.detail?.x)
  assert.equal(songStamps(moved).get(a.head.id), '10s · 3 bars\n7/8 · 105 bpm')
  assert.ok(arrangementCSV(moved, songMaps(moved)[0]).includes('"Bridge","6","3","7/8","105","10","16","6"'))
  const hidden = {
    ...moved,
    items: moved.items.map((i) => (i.id === b.head.id ? { ...i, hidden: true } : i)),
  }
  assert.equal(arrangement(hidden, songMaps(hidden)[0])[0].start, 0)
  const restored = mergeDoc(first, d, combined)
  assert.equal(arrangement(restored, songMaps(restored)[0])[1].section.bars, 5)
})
test('Reject stale and invalid changes; detach is non-destructive and locked details cannot be moved', () => {
  const d = song(),
    m = songMaps(d)[0]
  const row = arrangement(d, m)[1]
  const id = row.head.id
  assert.throws(() => reviseMap(d, songMaps(song())[0], { type: 'add' }), /changed/)
  assert.throws(() => reviseMap(d, m, { type: 'set', id, patch: { bpm: 0 } }), /BPM|minute/)
  const detached = reviseMap(d, m, { type: 'detach', id })
  assert.deepEqual(
    detached.items.map((i) => i.id),
    d.items.map((i) => i.id),
  )
  assert.equal(arrangement(detached, songMaps(detached)[0]).length, 5)
  row.detail!.locked = true
  assert.throws(() => reviseMap(d, m, { type: 'move', id, by: 1 }), /Unlock/)
})
test('Agent ideas stay connected to visible originals. Map export omits link destinations and neutralizes formulas', () => {
  const d = blank('board'),
    card = item('link', '=Source', { url: 'https://example.invalid/secret' })
  d.items = [card]
  const plan = localPlan(d, [card.id], 0, 'Brainstorm from this card')
  const after = planChanges(d, [card.id], 0, plan).doc
  assert.equal(after.items[1].from, card.id)
  assert.equal(after.items[1].to, after.items[2].id)
  const csv = mapCSV(after)
  assert.ok(csv.includes("'=Source") && !csv.includes('secret') && !csv.includes(card.id))
  assert.equal(d.items.length, 1)
  card.hidden = true
  assert.throws(() => planChanges(d, [], 0, plan), /visible/)
})

import { copyItems } from '../src/suite/geometry'
import { layerPlan } from '../src/suite/layerTransfer'
test('Copy, cut/paste and cross-board transfer preserve independent editable timing without stale IDs', () => {
  const d = song()
  const copy = copyItems(d.items)
  const both = { ...d, items: [...d.items, ...copy] }
  assert.equal(songMaps(both).length, 2)
  const transfer = layerPlan(
    blank('board'),
    d,
    d.items.map((i) => i.id),
    { mode: 'Original size', at: 0, seconds: 3, group: false, markers: false },
  )
  for (const doc of [{ ...d, items: copy }, transfer.doc]) {
    const map = songMaps(doc)[0]
    assert.notEqual(map.id, d.items[0].id)
    const rows = arrangement(doc, map)
    assert.equal(rows.length, 6)
    assert.equal(rows[1].start, 8)
    assert.ok(
      rows.every(
        (r) => r.detail && doc.items.includes(r.detail) && !d.items.some((i) => i.id === r.detail!.id),
      ),
    )
    assert.equal(songMaps({ ...doc, items: [] }).length, 0)
  }
})
test('Undo preserves another writer’s map and disjoint reorder. Hidden detail cards stay attached.', () => {
  const empty = blank('board'),
    d = placeAsset(empty, 0, { id: 'arrangement' }).doc
  const remote = placeAsset(d, 0, { id: 'arrangement' }).doc
  const undone = mergeDoc(d, empty, remote)
  assert.equal(songMaps(undone).length, 1)
  assert.equal(songMaps(undone)[0].id, songMaps(remote)[1].id)
  const m = songMaps(d)[0]
  const detail = d.items.find((i) => i.id === m.sections[0].detail)!
  detail.hidden = true
  const swap = (doc: typeof d, k: number) =>
    reviseMap(doc, songMaps(doc)[0], { type: 'move', id: m.sections[k].id, by: 1 })
  const first = swap(d, 0),
    both = swap(first, 3)
  assert.notEqual(first.items.find((i) => i.id === detail.id)!.x, detail.x)
  const result = mergeDoc(first, d, both)
  assert.deepEqual(songMaps(result), songMaps(swap(d, 3)))
  const id = m.sections[0].id
  const timed = reviseMap(d, m, { type: 'set', id, patch: { bpm: 89 } })
  const detached = reviseMap(timed, songMaps(timed)[0], { type: 'detach', id })
  assert.deepEqual(songMaps(mergeDoc(timed, d, detached)), songMaps(detached))
  assert.deepEqual(songMaps(mergeDoc(timed, detached, d)), songMaps(detached))
  assert.ok(docSchema.safeParse(result).success)
})
