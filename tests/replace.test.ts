import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nano, blank, item, docSchema, type Source } from '../src/suite/model'
import { replaceMedia } from '../src/suite/replace'
import { mergeDoc } from '../src/suite/merge'
import { split, setKey } from '../src/video/timeline'

function fixture() {
  const old: Source = {
    id: nano(),
    name: 'Picture',
    mime: 'video/webm',
    bytes: 2000,
    width: 1280,
    height: 720,
    duration: 10,
    hasAudio: true,
  }
  const next = { ...old, id: nano(), name: 'Replacement' }
  const d = blank('video')
  let i = item('video', old.name, {
    duration: 10,
    start: 2,
    source: old.id,
    lane: d.lanes[1].id,
    opacity: 0.5,
    grade: { brightness: 8 },
    sourceRect: [0.1, 0, 0.5, 0.6],
    fadeOut: 4,
    audioIn: 6,
  })
  i = setKey(i, 2, 30, { x: 0, volume: 1 }, 'linear')
  i = setKey(i, 12, 30, { x: 100, volume: 0 }, 'linear')
  d.items.push(i)
  d.sources.push(old)
  return { d, i, old, next }
}

test('Refresh follows the cuts, does not alter previous versions and validates all clips against the new duration', () => {
  const { d, i, old, next } = fixture()
  const parts = split(d, [i.id], 7).doc
  const before = JSON.stringify(parts)
  assert.throws(() => replaceMedia(parts, old, { ...next, duration: 4 }, true), /beyond/)
  assert.throws(() => replaceMedia(parts, old, { ...next, duration: 8 }), /shorter/)
  const update = replaceMedia(parts, old, { ...next, duration: 8 }, true)
  assert.equal(update.items[0].duration, 5)
  assert.equal(update.items[1].duration, 3)
  assert.equal(update.items[1].offset, 5)
  assert.equal(update.items[1].fadeOut, 3)
  assert.equal(update.items[1].keys?.at(-1)?.at, 3)
  assert.equal(update.items[1].keys?.at(-1)?.values.x, 80)
  assert.equal(update.items[1].keys?.at(-1)?.values.volume, 0.2)
  assert.deepEqual(update.items[0].sourceRect, i.sourceRect)
  assert.deepEqual(update.items[0].grade, i.grade)
  assert.ok(docSchema.safeParse(update).success)
  assert.equal(JSON.stringify(parts), before)
  assert.equal(replaceMedia(d, old, { ...next, duration: 12 }, true).items[0].duration, 12)
  assert.equal(replaceMedia(d, old, { ...next, duration: 12 }).items[0].duration, 10)
})

test('Replacing a subset keeps the other linked media and cannot overwrite locked layers', () => {
  const { d, i, old, next } = fixture()
  const parts = split(d, [i.id], 7).doc
  const target = parts.items[1]
  target.locked = true
  assert.throws(() => replaceMedia(parts, old, next), /Unlock/)
  const one = replaceMedia(parts, old, next, false, [i.id])
  assert.equal(one.sources.length, 2)
  assert.equal(one.items[1], target)
  assert.equal(one.items[1].source, old.id)
  assert.equal(one.items[0].source, next.id)
  assert.equal(replaceMedia(one, next, old).sources.length, 1)
  assert.throws(() => replaceMedia(d, old, { ...next, mime: 'image/png' }), /media type/)
  d.lanes[1].locked = true
  assert.throws(() => replaceMedia(d, old, next), /Unlock/)
})

test('Simultaneous split and footage refresh retain the new edit, its referenced bytes and valid project structure in either order', () => {
  const { d, i, old, next } = fixture()
  const parts = split(d, [i.id], 7).doc
  const change = replaceMedia(d, old, next)
  for (const [a, b] of [
    [change, parts],
    [parts, change],
  ]) {
    const merged = mergeDoc(d, a, b)
    assert.equal(merged.items.length, 2)
    assert.deepEqual(
      merged.items.map((q) => q.source),
      [next.id, old.id],
    )
    assert.equal(merged.sources.length, 2)
    assert.ok(docSchema.safeParse(merged).success)
  }
})

test('Mask-only replacement and detached-audio checks work independently', () => {
  const { d, i, old, next } = fixture()
  const mask = { ...old, id: nano(), mime: 'image/png', duration: 0 }
  d.sources.push(mask)
  i.maskSource = mask.id
  const other = { ...mask, id: nano() }
  assert.equal(replaceMedia(d, mask, other).items[0].maskSource, other.id)
  i.type = 'audio'
  assert.throws(() => replaceMedia(d, old, { ...next, hasAudio: false }), /detached/)
})
