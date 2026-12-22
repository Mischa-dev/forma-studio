import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nano, blank, item, docSchema, type Source } from '../src/suite/model'
import { swapRender, restFor } from '../src/suite/live'
import { inOrder } from '../src/suite/bundle'
import { freeTitle, titleLimit } from '../src/suite/projectFolders'
import { fileProjects } from '../src/suite/storage'

const source = (more: Partial<Source> = {}): Source => ({
  id: nano(),
  name: 'Cover.png',
  mime: 'image/png',
  bytes: 100,
  width: 1000,
  height: 1000,
  duration: 0,
  ...more,
})
const ref = (more = {}) => ({ id: nano(), kind: 'photo' as const, version: 1, mode: 'image' as const, ...more })

test('A project link without the live flag is still read, and stays manual', () => {
  const d = blank('photo')
  d.sources.push(source({ project: ref() }))
  const read = docSchema.parse(JSON.parse(JSON.stringify(d)))
  assert.equal(read.sources[0].project!.live, undefined)
  d.sources[0].project!.live = true
  assert.equal(docSchema.parse(JSON.parse(JSON.stringify(d))).sources[0].project!.live, true)
})

test('A new render reaches locked layers, keeps their place and fits a new shape', () => {
  const old = source(),
    d = blank('photo')
  d.sources.push(old)
  d.items.push(item('image', old.name, { source: old.id, x: 300, y: 200, w: 400, h: 400, locked: true }))
  const next = swapRender(d, old.id, source({ width: 2000, height: 1000 }))
  assert.equal(next.items[0].source, next.sources[0].id)
  assert.deepEqual(
    [next.items[0].x, next.items[0].y, next.items[0].w, next.items[0].h, next.items[0].locked],
    [300, 200, 400, 200, true],
  )
  // A picture someone stretched on purpose keeps its box.
  d.items[0] = { ...d.items[0], h: 100 }
  assert.equal(swapRender(d, old.id, source({ width: 2000 })).items[0].h, 100)
  assert.equal(swapRender(d, nano(), next.sources[0]), d)
})

test('A longer song grows into free space but never over the next clip', () => {
  const mix = (duration: number) =>
    source({ name: 'Mix.wav', mime: 'audio/wav', width: 0, height: 0, duration, hasAudio: true })
  const old = mix(10),
    d = blank('video'),
    lane = d.lanes.find((l) => l.type === 'audio')!.id
  d.sources.push(old)
  d.items.push(item('audio', old.name, { source: old.id, start: 0, duration: 10, lane }))
  assert.equal(swapRender(d, old.id, mix(14)).items[0].duration, 14)
  assert.equal(swapRender(d, old.id, mix(6)).items[0].duration, 6)
  d.items.push(item('audio', 'Voice', { source: old.id, start: 10, offset: 2, duration: 3, lane }))
  assert.equal(swapRender(d, old.id, mix(14)).items[0].duration, 10)
  // A lock protects timing, so a different length has to wait.
  d.items[0] = { ...d.items[0], locked: true }
  assert.throws(() => swapRender(d, old.id, mix(6)), /Unlock/)
  assert.ok(restFor({ mode: 'mix' }) > restFor({ mode: 'image' }))
})

test('A folder download is opened sources first, even when projects show each other', () => {
  const entry = (id: string, from: string[] = [], picture?: string) => ({
    id,
    picture,
    links: from.map((id, source) => ({ source, project: ref({ id }) })),
  })
  const order = (list: ReturnType<typeof entry>[]) => inOrder(list).map((e) => e.id)
  assert.deepEqual(order([entry('board', ['video']), entry('video', ['photo']), entry('photo')]), [
    'photo',
    'video',
    'board',
  ])
  assert.deepEqual(order([entry('song', [], 'video'), entry('video')]), ['video', 'song'])
  assert.equal(order([entry('a', ['b']), entry('b', ['a', 'gone'])]).length, 2)
})

test('A project is in one folder at a time, and new folder names never clash', () => {
  const list = [
    { id: 1, title: 'Night Drive', items: ['a', 'b'] },
    { id: 2, title: 'Night Drive 2', items: ['c'] },
  ]
  assert.deepEqual(
    fileProjects(list, ['a'], 2).map((f) => f.items),
    [['b'], ['c', 'a']],
  )
  assert.deepEqual(
    fileProjects(list, ['a', 'c'], 0).map((f) => f.items),
    [['b'], []],
  )
  assert.equal(freeTitle('night drive', list), 'night drive 3')
  assert.equal(freeTitle('  ', list), 'New project')
  assert.ok(freeTitle('x'.repeat(90), [{ title: 'x'.repeat(titleLimit) }]).length <= titleLimit)
})
