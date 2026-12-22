import test from 'node:test'
import { strict as assert } from 'node:assert'
import { distances } from '../src/suite/effects'
import { effectReach, hasEffects, newEffect, scaleEffects } from '../src/suite/effectModel'
import { blank, docSchema, item, itemSchema, mediaOf, allItems, nano, smartDepth, type Doc, type Item } from '../src/suite/model'
import { releaseItems, replaceContents, setContents, sharing, wrapItems } from '../src/photo/smart'
import { mergeDoc } from '../src/suite/merge'
import { replaceMedia } from '../src/suite/replace'
import { layerPlan } from '../src/suite/layerTransfer'
import { copyItems, sized, toWorld } from '../src/suite/geometry'

const source = (width = 800, height = 600) => ({
  id: nano(),
  name: 'Photo.png',
  mime: 'image/png',
  bytes: 9,
  width,
  height,
  duration: 0,
})
const near = (a: number, b: number, by = 0.01) => assert.ok(Math.abs(a - b) <= by, a + ' is not ' + b)
function sample() {
  const src = source()
  const photo = item('image', 'Photo', { x: 300, y: 250, w: 400, h: 300, rotation: 20, source: src.id })
  const title = item('text', 'Title', { x: 420, y: 330, w: 300, h: 80, text: 'Hi', size: 40 })
  const top = item('shape', 'Top', { x: 90, y: 90, w: 50, h: 50 })
  const d: Doc = { ...blank('photo', 900, 700), items: [photo, title, top], sources: [src] }
  return { d, src, photo, title, top }
}

test('edge distances match a slow search, inside and out', () => {
  const w = 37,
    h = 29,
    alpha = new Uint8Array(w * h)
  for (let y = 8; y < 20; y++) for (let x = 5; x < 24; x++) if (x + y < 38) alpha[y * w + x] = 255
  alpha[3 * w + 33] = 255
  for (const inside of [false, true]) {
    const found = distances(alpha, w, h, inside)
    for (let k = 0; k < found.length; k++) {
      let best = Infinity
      for (let j = 0; j < alpha.length; j++)
        if (!!alpha[j] !== inside)
          best = Math.min(best, Math.hypot((k % w) - (j % w), Math.floor(k / w) - Math.floor(j / w)))
      near(found[k], Math.max(0, best - 0.5), 1e-4)
    }
  }
  // An empty layer has no edge anywhere near.
  assert.ok(distances(new Uint8Array(25), 5, 5, false).every((n) => n > 1e6))
})
test('a soft edge pixel says where the edge crosses it', () => {
  const row = distances(Uint8Array.from([255, 255, 64, 0, 0]), 5, 1, false)
  near(row[3], 1.25, 0.1)
  near(row[4], 2.25, 0.1)
  // A slow fade has its edge halfway, wherever its faintest pixel is.
  const fade = Uint8Array.from({ length: 60 }, (_, n) => Math.max(0, 250 - n * 5))
  near(distances(fade, 60, 1, false)[40], 15.5, 0.6)
})
test('effects are valid, scale with their layer and reserve room', () => {
  const i = item('shape', 'Box', { w: 200, h: 100 })
  assert.equal(hasEffects(i), false)
  i.effects = {
    outline: { ...newEffect('outline', i), size: 10 },
    glow: { ...newEffect('glow', i), off: true },
    bevel: newEffect('bevel', i),
    innerShadow: newEffect('innerShadow', i),
    innerGlow: newEffect('innerGlow', i),
    gradient: newEffect('gradient', i),
  }
  assert.ok(itemSchema.safeParse(i).success)
  assert.equal(effectReach(i), 10)
  assert.equal(sized(i, 400, 200).effects!.outline!.size, 20)
  assert.equal(sized(i, 400, 200, false).effects!.outline!.size, 10)
  assert.equal(scaleEffects(i.effects, 1e6)!.outline!.size, 1000)
  assert.equal(hasEffects({ ...i, effects: { ...i.effects, hidden: true } }), false)
  assert.equal(hasEffects({ ...i, effects: { fill: 0.5 } }), true)
})
test('layers go into a smart object and come back to the same place', () => {
  const { d, photo, title, top } = sample()
  const { doc, layer } = wrapItems(d, [photo.id, title.id])
  assert.ok(docSchema.safeParse(doc).success)
  assert.deepEqual(
    doc.items.map((i) => i.type),
    ['smart', 'shape'],
  )
  const inner = layer.smart!.items[0]
  const at = toWorld(layer, inner)
  near(at.x, photo.x)
  near(at.y, photo.y)
  // Move, turn, flip and enlarge it, then release it.
  const turned = { ...layer, x: 500, y: 400, rotation: 90, scale: 2, flipX: true }
  const back = releaseItems({ ...doc, items: [turned, top] }, turned)
  assert.ok(docSchema.safeParse(back.doc).success)
  assert.equal(back.doc.items.length, 3)
  for (const [n, i] of layer.smart!.items.entries()) {
    const corner = toWorld(turned, toWorld(i, { x: 0, y: 0 }))
    const now = toWorld(back.items[n], { x: 0, y: 0 })
    near(now.x, corner.x)
    near(now.y, corner.y)
  }
  assert.throws(() => releaseItems(doc, { ...layer, w: layer.w * 2 }), /stretched/)
})
test('one layer keeps its blending outside, and very large layers still fit', () => {
  const big = item('shape', 'Big', { w: 40000, h: 9000, x: 5000, y: 100, blend: 'multiply', opacity: 0.4 })
  const { doc, layer } = wrapItems({ ...blank('photo'), items: [big] }, [big.id])
  assert.ok(docSchema.safeParse(doc).success)
  assert.equal(layer.blend, 'multiply')
  assert.equal(layer.opacity, 0.4)
  assert.equal(layer.smart!.items[0].opacity, 1)
  near(layer.w * layer.scale, 40000, 4)
})
test('smart objects nest only so deep, and hostile nesting is refused', () => {
  let d: Doc = { ...blank('photo'), items: [item('shape', 'Box', { x: 100, y: 100 })] }
  for (let n = 0; n < smartDepth; n++) d = wrapItems(d, [d.items[0].id]).doc
  assert.ok(docSchema.safeParse(d).success)
  assert.throws(() => wrapItems(d, [d.items[0].id]), /nested/)
  let deep = item('shape', 'Box')
  for (let n = 0; n < 3000; n++)
    deep = item('smart', 'S', { smart: { id: nano(), width: 9, height: 9, items: [deep] } })
  assert.equal(docSchema.safeParse({ ...blank('photo'), items: [deep] }).success, false)
  assert.equal(docSchema.safeParse({ ...blank('photo'), items: [item('smart', 'Empty')] }).success, false)
})
test('files used inside a smart object stay with the project', () => {
  const { d, src, photo } = sample()
  const { doc, layer } = wrapItems(d, [photo.id])
  assert.deepEqual(mediaOf(layer), [src.id])
  assert.equal(docSchema.safeParse({ ...doc, sources: [] }).success, false)
  const next = source(1000, 1000)
  const swapped = replaceMedia(doc, src, next)
  assert.deepEqual(swapped.sources, [next])
  assert.equal(allItems(swapped.items).find((i) => i.type === 'image')!.source, next.id)
  // Someone else drops the file while this copy still uses it.
  const merged = mergeDoc(d, doc, { ...d, items: [], sources: [] })
  assert.ok(docSchema.safeParse(merged).success)
})
test('copies share their contents until one is made independent', () => {
  const { d, photo } = sample()
  const first = wrapItems(d, [photo.id])
  const [copy] = copyItems([first.layer])
  const shared = { ...first.doc, items: [...first.doc.items, { ...copy, scale: 3 }] }
  assert.equal(sharing(shared, copy), 2)
  const picture = source(500, 250)
  const next = replaceContents(shared, copy, picture)
  assert.ok(docSchema.safeParse(next).success)
  const both = next.items.filter((i) => i.type === 'smart')
  assert.ok(both.every((i) => i.smart!.items[0].source === picture.id && Math.abs(i.w / i.h - 2) < 0.001))
  assert.equal(both[1].scale, 3)
  // Contents nested inside another smart object are found too.
  const outer = wrapItems(shared, [copy.id]).doc
  const edited = { ...first.layer.smart!, items: [] as Item[] }
  const rows = allItems(setContents(outer.items, edited.id, edited)).filter((i) => i.smart?.id === edited.id)
  assert.equal(rows.length, 2)
  assert.ok(rows.every((i) => !i.smart!.items.length))
})
test('two people can edit different layers inside one smart object', () => {
  const { d, photo, title } = sample()
  const { doc, layer } = wrapItems(d, [photo.id, title.id])
  const edit = (id: string, patch: Partial<Item>) => ({
    ...doc,
    items: setContents(doc.items, layer.smart!.id, {
      ...layer.smart!,
      items: layer.smart!.items.map((i) => (i.id === id ? { ...i, ...patch } : i)),
    }),
  })
  const merged = mergeDoc(doc, edit(photo.id, { opacity: 0.3 }), edit(title.id, { text: 'Bye' }))
  const inner = merged.items[0].smart!.items
  assert.equal(inner[0].opacity, 0.3)
  assert.equal(inner[1].text, 'Bye')
})
test('a smart object copies into a movie with its files', () => {
  const { d, photo, src } = sample()
  const { doc, layer } = wrapItems(d, [photo.id])
  const plan = layerPlan(blank('video'), doc, [layer.id], {
    mode: 'Fit canvas',
    at: 0,
    seconds: 4,
    group: false,
    markers: false,
  })
  assert.deepEqual(
    plan.sources.map((s) => s.id),
    [src.id],
  )
  assert.notEqual(plan.items[0].smart!.id, layer.smart!.id)
  assert.equal(plan.items[0].smart!.items[0].source, src.id)
})
