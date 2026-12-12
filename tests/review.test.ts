import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { blank, item, nano } from '../src/suite/model'
import { demo } from '../src/music'
import { anchorSchema, threads, type Anchor } from '../src/review/model'
import { linkVisual, locateVisual, musicSpot, locateMusic, reducePath } from '../src/review/location'
import { review, reviewTables } from '../server/review'
test('Layer pin and markup follow translation, rotation, scaling and reflection', () => {
  const d = blank('photo', 400, 200)
  const layer = item('image', 'Photo', { x: 110, y: 150, w: 120, h: 50 })
  d.items = [layer]
  const pin = { x: 135, y: 150 }
  const a = linkVisual(
    d,
    {
      kind: 'photo',
      label: '',
      pin,
      drawing: [{ kind: 'Arrow', color: '#ccff66', points: [{ x: 105, y: 150 }, pin] }],
    },
    layer,
  )
  const parsed = anchorSchema.parse(a)
  const updated = locateVisual(
    { ...d, items: [{ ...layer, x: 150, y: 160, w: 240, h: 100, flipX: true, rotation: 90 }] },
    parsed,
  )
  assert.equal(updated.missing, false)
  assert.deepEqual(updated.anchor.pin, { x: 150, y: 110 })
  assert.deepEqual(updated.anchor.drawing![0].points, [
    { x: 150, y: 170 },
    { x: 150, y: 110 },
  ])
  const missing = locateVisual({ ...d, items: [], width: 800 }, parsed)
  assert.ok(missing.missing)
  assert.equal(missing.anchor.pin?.x, 270)
  const reduced = reducePath(
    Array.from({ length: 4000 }, (_, j) => ({ x: j, y: 0 })),
    200,
  )
  assert.equal(reduced.length, 200)
  assert.equal(reduced[199].x, 3999)
})
test('A source frame follows the unique surviving portion after a split and a speed change', () => {
  const d = blank('video', 640, 480)
  const clip = item('video', 'Shot', { start: 3, duration: 16, source: nano(), offset: 1, speed: 1.5 })
  d.items = [clip]
  const a = linkVisual(d, { kind: 'video', label: '', at: 10, pin: { x: 25, y: 100 } }, clip)
  assert.equal(a.clock, 11.5)
  const next = { ...clip, id: nano(), start: 7, duration: 15, offset: 7, speed: 0.5 }
  const right = { ...d, items: [{ ...clip, duration: 4 }, next] }
  const result = locateVisual(right, a)
  assert.equal(result.anchor.item, next.id)
  assert.equal(result.anchor.at, 16)
  assert.equal(locateVisual({ ...d, items: [...right.items, { ...next, id: nano() }] }, a).missing, true)
})
test('Music feedback keeps its relative position inside a moved clip', () => {
  const p = demo(),
    t = p.tracks[0],
    c = t.clips[0],
    u = p.tracks[1]
  const target = musicSpot(p, c.start + 1, c.start + 3, t.id, c.id)
  const next = {
    ...p,
    tracks: [
      { ...t, clips: t.clips.slice(1) },
      { ...u, clips: [...u.clips, { ...c, start: 10 }] },
    ],
  }
  const result = locateMusic(next, target)
  assert.equal(result.anchor.at, 11)
  assert.equal(result.anchor.until, 13)
  assert.equal(result.anchor.track, u.id)
  assert.ok(locateMusic({ ...p, tracks: [u] }, target).missing)
})
test('Legacy project notes migrate once. Replies survive removal of the parent body, and on another song all operations stay independent', (t) => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  db.exec(
    "CREATE TABLE notes(seq INTEGER PRIMARY KEY,song TEXT,author TEXT,message TEXT,created INTEGER); INSERT INTO notes VALUES(6,'a','one','old message',1);",
  )
  reviewTables(db)
  reviewTables(db)
  const [old] = review(db, 'a', 'two', { action: 'list' }).rows!
  assert.equal(old.message, 'old message')
  assert.throws(() => review(db, 'a', 'two', { action: 'edit', seq: 6, stamp: 1, message: 'replacement' }))
  const reply = review(db, 'a', 'two', { action: 'post', message: 'feedback', parent: 6 })
  assert.equal(reply.rows?.length, 2)
  assert.throws(() => review(db, 'b', 'one', { action: 'post', message: 'test', parent: 6 }))
  const resolved = review(db, 'a', 'two', { action: 'resolve', seq: 6, resolved: true })
  assert.equal(threads(resolved.rows!)[0].resolvedBy, 'two')
  assert.throws(() => review(db, 'a', 'one', { action: 'post', parent: 6, message: 'test' }))
  const removed = review(db, 'a', 'one', { action: 'remove', seq: 6 })
  const th = threads(removed.rows!)[0]
  assert.equal(th.message, '')
  assert.equal(th.replies[0].message, 'feedback')
  assert.deepEqual(review(db, 'a', 'two', { action: 'list', since: removed.stamp }), { stamp: removed.stamp })
  assert.equal(review(db, 'a', 'two', { action: 'remove', seq: 7 }).rows?.length, 0)
})
