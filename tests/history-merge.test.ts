import { test } from 'node:test'
import assert from 'node:assert/strict'
import { layerChoices, trackChoices, describeHistory } from '../src/historyMerge'
import { blank, item, lane, nano } from '../src/suite/model'
import { createMusic } from '../src/sdk'
import { mergeDoc } from '../src/suite/merge'
test('Only the chosen group is restored, preserving intervening changes and their undo', () => {
  for (const kind of ['photo', 'video', 'board'] as const) {
    const d = blank(kind)
    const old = item('text', 'Credit', { x: 15, text: 'Before', color: '#abcdef' })
    const latest = { ...old, x: 142, text: 'After', color: '#ffffff' }
    d.items = [latest]
    const revised = layerChoices(d, old).find((x) => x.title === 'Text')!.revised
    assert.deepEqual(revised, { ...latest, text: 'Before' })
    const edited = { ...d, items: [revised] }
    const remote = { ...edited, items: [{ ...revised, opacity: 0.5 }] }
    assert.deepEqual(mergeDoc(edited, d, remote).items, [{ ...latest, opacity: 0.5 }])
    const track = lane('title', 'Captions')
    d.lanes = [{ ...track, locked: true }]
    for (const patch of [{ lane: track.id }, { component: nano() }, { locked: true }, { id: nano() }]) {
      assert.deepEqual(layerChoices({ ...d, items: [{ ...latest, ...patch }] }, old), [])
    }
  }
})
test('Only the same track can take a prior level, never edits or other settings', () => {
  const p = createMusic()
  const now = p.tracks[0]
  now.volume = 0.8
  now.pan = 0.3
  now.automation = [{ beat: 8, value: 0.2 }]
  const saved = { ...now, volume: 0.15, pan: -0.4, mute: true, automation: [], clips: [] }
  const revised = trackChoices(p, saved).find((x) => x.title === 'Level')!.revised
  assert.deepEqual(revised, { ...now, volume: 0.15 })
  assert.deepEqual(trackChoices(p, { ...saved, id: 'missing' }), [])
  assert.deepEqual(trackChoices(p, { ...saved, instrument: 'audio' }), [])
  assert.equal(now.volume, 0.8)
})
test('Restoring dimensions scales the current shape instead of replacing its newer strokes', () => {
  const path = item('draw', 'Sketch', {
    w: 200,
    h: 240,
    path: [
      { x: 30, y: 30 },
      { x: 140, y: 190 },
    ],
  })
  const original = {
    ...path,
    w: 100,
    h: 120,
    path: [
      { x: 0, y: 0 },
      { x: 10, y: 10 },
    ],
  }
  const resized = layerChoices({ ...blank('photo'), items: [path] }, original).find(
    (x) => x.title === 'Dimensions',
  )!.revised
  assert.deepEqual(resized.path, [
    { x: 15, y: 15 },
    { x: 70, y: 95 },
  ])
})
test('History counts additions, property changes, removal and order independently', () => {
  const items = [item('text', 'One'), item('note', 'Two'), item('shape', 'Three')]
  assert.equal(
    describeHistory([items[1], { ...items[0], x: 30 }, item('text', 'Four')], items),
    '1 added · 1 changed · 1 removed · reordered',
  )
  assert.equal(describeHistory(structuredClone(items), items), '0 added · 0 changed · 0 removed')
})
