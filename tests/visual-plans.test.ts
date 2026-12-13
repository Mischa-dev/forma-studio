import { test } from 'node:test'
import assert from 'node:assert/strict'
import { blank, item, docSchema, type Doc } from '../src/suite/model'
import { contextFor, visualPlan, type Operation } from '../src/suite/assist/protocol'
import { planChanges } from '../src/suite/assist/actions'
import { prompts, localPlan } from '../src/suite/assist/local'
import { cover } from '../src/photo/demo'
import { mood } from '../src/board/demo'
import { motionDemo } from '../src/video/demo'
import { mergeDoc } from '../src/suite/merge'
const run = (d: Doc, actions: Operation[], ids: string[] = [], at = 0) =>
  planChanges(d, ids, at, { answer: '', actions })

test('All suggested local prompts produce typed editable operations on a real selection', () => {
  const photo = cover(),
    video = motionDemo(),
    board = mood()
  for (const d of [photo, video, board]) {
    const ids =
      d.kind === 'photo'
        ? [d.items[1].id]
        : d.kind === 'video'
          ? [d.items.find((i) => i.type === 'video')!.id]
          : d.items.slice(2, 4).map((i) => i.id)
    for (const prompt of prompts[d.kind]) {
      const plan = localPlan(d, ids, 1, prompt)
      assert.ok(plan.actions.length, prompt)
      const change = planChanges(d, ids, 1, plan)
      assert.ok(change.steps.length, prompt)
      assert.ok(docSchema.safeParse(change.doc).success, prompt)
      assert.notEqual(change.doc, d)
    }
  }
})

test('A plan preserves the original, respects locks and does not partially apply bad actions', () => {
  const photo = cover(),
    before = JSON.stringify(photo)
  const copy = run(photo, [
    { op: 'duplicate', target: 3 },
    { op: 'set', props: { text: 'Another title', color: '#ccff56' } },
    { op: 'move', y: 100 },
    { op: 'look', values: { warmth: 12 } },
  ])
  const title = copy.doc.items.at(-1)!
  assert.equal(title.text, 'Another title')
  assert.equal(title.y, photo.items[2].y + 100 + 26)
  assert.deepEqual(copy.selection, [title.id])
  assert.throws(
    () =>
      run(photo, [
        { op: 'set', target: 3, props: { opacity: 0.2 } },
        { op: 'remove', target: 1 },
      ]),
    /locked/,
  )
  assert.throws(() => run(photo, [{ op: 'key', target: 3, at: 5, values: { x: 20 } }]), /Open Video/)
  assert.throws(() => run(photo, [{ op: 'set', target: 3, props: { opacity: 4 } }]), /unsupported/)
  for (const bad of [
    { op: 'publish' },
    { op: 'set', props: { locked: false } },
    { op: 'set', props: { source: 'new' } },
    { op: 'add', type: 'image', props: { url: 'https://example.org' } },
  ])
    assert.equal(visualPlan.safeParse({ answer: '', actions: [bad] }).success, false)
  assert.equal(JSON.stringify(photo), before)
})

test('The model outline excludes media, bodies and identifiers until item text is requested', () => {
  const d = mood()
  const token = 'one phrase on a private board'
  d.items[4].text = token + ' https://example.org/path'
  const off = JSON.stringify(contextFor(d, [d.items[2].id], 0))
  const on = JSON.stringify(contextFor(d, [], 0, true))
  assert.ok(!off.includes(token) && on.includes(token))
  assert.ok(!on.includes('example.org'))
  for (const value of [off, on])
    for (const key of [
      d.sources[0].id,
      d.sources[0].name,
      d.items[0].id,
      d.name,
      'builtin',
      'checks',
      'strokes',
    ])
      assert.ok(!value.includes(key), key)
})

test('Time-based plans retain frame boundaries, audio automation and track controls', () => {
  const d = motionDemo()
  const idx = 1 + d.items.findIndex((i) => i.type === 'video')
  const next = run(d, [
    { op: 'split', at: 2, target: idx },
    { op: 'key', at: 2.5, values: { volume: 0.27 } },
    { op: 'animate', style: 'zoom in', amount: 0.14 },
    { op: 'speed', value: 0.5 },
    { op: 'marker', name: 'Hit', at: 1.247 },
    { op: 'lane', number: 1, volume: 0.8 },
  ])
  const row = next.doc.items.find((i) => i.id === next.selection[0])!
  assert.ok(row.keys?.some((k) => k.at === 1 && k.values.volume === 0.27))
  assert.ok(row.keys?.some((k) => k.values.scale === 1.14 || Math.abs((k.values.scale || 0) - 1.14) < 0.0001))
  assert.ok(next.doc.markers.some((m) => m.name === 'Hit' && m.at === 1.25))
  assert.equal(next.doc.lanes[0].volume, 0.8)
})

test('Collaboration merges object attributes, strokes, insertions and removal with local undo', () => {
  const base = cover(),
    local = structuredClone(base),
    remote = structuredClone(base)
  local.items[1].grade!.grain = 76
  remote.items[1].grade!.vignette = 44
  const stroke = {
    id: 'blue',
    color: '#2525ff',
    size: 10,
    opacity: 1,
    softness: 0,
    mode: 'hide' as const,
    points: [{ x: 3, y: 2 }],
  }
  local.items[0].strokes = [stroke]
  remote.items[0].strokes = [{ ...stroke, id: 'red', color: '#ff4444' }]
  const left = item('shape', 'L'),
    right = item('shape', 'R')
  local.items.push(left)
  remote.items.push(right)
  local.items[3].text = 'Change'
  remote.items.splice(3, 1)
  const result = mergeDoc(base, local, remote)
  assert.equal(result.items[0].strokes?.length, 2)
  assert.equal(result.items[1].grade?.vignette, 44)
  assert.equal(result.items[1].grade?.grain, 76)
  assert.ok(result.items.includes(left) && result.items.includes(right))
  assert.ok(!result.items.some((i) => i.id === base.items[3].id))
  assert.ok(docSchema.safeParse(result).success)
  const undo = mergeDoc(base, base, remote)
  assert.equal(undo, remote)
})

test('Step and repeat preserves editable copies and transforms video keyframes', () => {
  const video = blank('video')
  const layer = item('text', 'Echo', {
    lane: video.lanes[0].id,
    x: 100,
    y: 200,
    opacity: 0.8,
    keys: [{ id: 'key1', at: 0, ease: 'linear', values: { x: 50, opacity: 0.4, rotation: 4 } }],
  })
  const d = { ...video, items: [layer] }
  const result = run(
    d,
    [{ op: 'repeat', copies: 2, dx: 40, scale: 0.8, rotate: 8, fade: 0.5, delay: 0.25 }],
    [layer.id],
  )
  const last = result.doc.items[2]
  assert.equal(last.x, 180)
  assert.equal(last.start, 0.5)
  assert.equal(last.keys![0].values.x, 130)
  assert.equal(last.keys![0].values.rotation, 20)
  assert.equal(last.keys![0].values.opacity, 0.1)
  assert.equal(layer.keys![0].values.opacity, 0.4)
  assert.equal(new Set(result.doc.items.map((x) => x.id)).size, 3)
  const board = mood()
  const ids = [board.items[2].id]
  const command = localPlan(board, ids, 0, 'Repeat this 5 times in 3 columns')
  const grid = planChanges(board, ids, 0, command)
  assert.equal(grid.doc.items.at(-1)!.y, board.items[2].y + 300)
  assert.equal(grid.selection.length, 5)
})
