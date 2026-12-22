import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ObjectMatte, matteMime, squeeze, type MatteBox } from '../src/suite/objectMatte'
import { fromSource, toSource } from '../src/suite/objects'
import { answerOf, gridOf, joined, moments, pathOf, promptFor } from '../src/video/objectTrack'
import { ownTrack, saveMattes } from '../src/video/objectMasks'
import { createWindow } from '../src/suite/windows'
import { archive, unarchive } from '../src/suite/storage'
import { blank, docSchema, item, nano, type Source } from '../src/suite/model'
import { split } from '../src/video/timeline'

const W = 80,
  H = 40
/** A 10 × 10 square, with its middle at x. */
function square(at: number, x: number) {
  const alpha = new Uint8Array(W * H)
  for (let v = 15; v < 25; v++)
    for (let u = x - 5; u < x + 5; u++) if (u >= 0 && u < W) alpha[v * W + u] = 255
  const box: MatteBox = [(x - 5) / W, 15 / H, (x + 5) / W, 25 / H]
  return { at, box, data: squeeze(alpha) }
}
const middle = (a: Uint8ClampedArray, w: number) => {
  let n = 0,
    sum = 0
  a.forEach((v, k) => {
    n += v
    sum += v * ((k % w) + 0.5)
  })
  return n ? sum / n : NaN
}
const covered = (a: Uint8ClampedArray) => a.reduce((n, v) => n + v / 255, 0)

test('An object mask survives being saved and opened', async () => {
  const matte = new ObjectMatte(W, H, 1 / 25, [
    square(0.4, 40),
    square(0, 20),
    { at: 0.8, box: null, data: squeeze(new Uint8Array(W * H)) },
  ])
  const file = matte.pack()
  assert.equal(file.type, matteMime)
  const back = await ObjectMatte.read(file)
  assert.deepEqual(back.times, [0, 0.4, 0.8])
  assert.deepEqual(back.frame(1), matte.frame(1))
  assert.equal(back.boxes[2], null)
  const bytes = new Uint8Array(await file.arrayBuffer())
  assert.throws(() => ObjectMatte.open(bytes.subarray(0, bytes.length - 3)), /follow the object again/)
  assert.throws(() => ObjectMatte.open(new Uint8Array(40)), /damaged/)
})
test('Between two frames the outline moves instead of fading', () => {
  const matte = new ObjectMatte(W, H, 0, [square(0, 20), square(1, 40)])
  const half = matte.sample(0.5, W, H)
  assert.ok(Math.abs(middle(half, W) - 30) < 0.3)
  assert.ok(Math.abs(covered(half) - 100) < 12, 'It must stay one solid square: ' + covered(half))
  // At another size it covers the same share.
  assert.ok(Math.abs(covered(matte.sample(0, W * 3, H * 3)) / 900 - 1) < 0.1)
})
test('A mask stays with the picture that the footage shows', () => {
  const matte = new ObjectMatte(W, H, 0.1, [square(0, 20), square(0.1, 30), square(0.2, 40)])
  assert.ok(Math.abs(middle(matte.sample(0.09, W, H), W) - 20) < 0.1)
  assert.ok(Math.abs(middle(matte.sample(0.1, W, H), W) - 30) < 0.1)
  assert.equal(covered(matte.sample(2, W, H)), 0, 'Nothing is known about later footage')
})
test('The edge can move in and out', () => {
  const matte = new ObjectMatte(W, H, 0, [square(0, 40)])
  const usual = covered(matte.sample(0, W, H))
  assert.ok(covered(matte.sample(0, W, H, 1)) > usual * 1.1)
  assert.ok(covered(matte.sample(0, W, H, -1)) < usual * 0.9)
})
test('Clicks find the same place in a cropped or fitted picture', () => {
  const size = { width: 1600, height: 900 }
  for (const more of [
    {},
    { fit: 'cover' as const },
    { fit: 'contain' as const, sourceRect: [0.2, 0.1, 0.5, 0.6] as MatteBox },
  ]) {
    const i = { ...item('video', 'Clip', { w: 500, h: 700 }), ...more }
    const [x, y] = toSource(i, size, 0.3, 0.55)
    const [u, v] = fromSource(i, size, x, y)
    assert.ok(Math.abs(u - 0.3) < 1e-9 && Math.abs(v - 0.55) < 1e-9)
  }
  assert.deepEqual(
    toSource(item('video', 'Clip', { w: 500, h: 500, fit: 'cover' }), { width: 1000, height: 500 }, 0, 0),
    [0.25, 0],
  )
})
test('Following covers the whole range and corrections replace only what they cross', () => {
  assert.deepEqual(gridOf(1920, 1080), { width: 480, height: 270 })
  assert.deepEqual(
    moments(0, 1, 0.4).map((n) => +n.toFixed(2)),
    [0.4, 0.8, 1],
  )
  assert.deepEqual(moments(1, 0, 0.5), [0.5, 0])
  assert.deepEqual(moments(1, 1, 0.5), [])
  assert.equal(moments(0, 9000, 0.04).length, 2000)
  const old = new ObjectMatte(W, H, 0, [square(0, 20), square(0.5, 30), square(1, 40)])
  const next = joined(old, [square(0.5, 60), square(1, 70)], { width: W, height: H }, 0)
  assert.deepEqual(
    next.boxes.map((b) => Math.round(((b![0] + b![2]) / 2) * W)),
    [20, 60, 70],
  )
  const answer = answerOf(old, 0)
  assert.equal(answer.length, 256 * 256)
  assert.ok(answer[128 * 256 + 64] > 5 && answer[0] < -5)
  const { box } = promptFor(
    [
      { x: 0.9, y: 0.5, keep: true },
      { x: 0.01, y: 0.5, keep: false },
    ],
    [0.2, 0.2, 0.5, 0.6],
  )
  assert.deepEqual(
    box!.map((n) => +n.toFixed(2)),
    [0.2, 0.2, 0.91, 0.6],
  )
})
async function masked() {
  const d = blank('video')
  const src: Source = {
    id: nano(),
    name: 'Take',
    mime: 'video/mp4',
    bytes: 3,
    width: 160,
    height: 80,
    duration: 4,
  }
  const i = item('video', 'Take', {
    source: src.id,
    lane: d.lanes[2].id,
    w: 160,
    h: 80,
    duration: 2,
    offset: 1,
    start: 5,
    speed: 2,
  })
  const matte = new ObjectMatte(W, H, 0, [square(1, 20), square(3, 40), square(5, 60)])
  const id = nano()
  i.windows = [{ ...createWindow(), shape: 'Object', matte: id, keys: pathOf(i, matte) }]
  const blobs = new Map<string, Blob>([[src.id, new Blob(['abc'])]])
  const media = { files: { add: (s: { id: string }, b: Blob) => void blobs.set(s.id, b) }, mattes: new Map() }
  const doc = saveMattes(
    { ...d, sources: [src], items: [i] },
    new Map([
      [id, matte],
      [nano(), matte],
    ]),
    media as never,
  )
  return { doc, blobs, id }
}
test('The object’s path follows the clip’s own time', async () => {
  const { doc } = await masked()
  const keys = doc.items[0].windows![0].keys
  assert.deepEqual(
    keys.map((k) => [k.at, +k.x.toFixed(3)]),
    [
      [0, 0.25],
      [1, 0.5],
      [2, 0.75],
    ],
  )
})
test('A project keeps the masks it uses and drops the others', async () => {
  const { doc, id, blobs } = await masked()
  docSchema.parse(doc)
  assert.deepEqual(
    doc.sources.map((s) => s.name),
    ['Take', 'Object mask'],
  )
  assert.throws(() => docSchema.parse({ ...doc, sources: doc.sources.slice(0, 1) }))
  const halves = split(doc, [doc.items[0].id], 6)
  const result = 'doc' in halves ? (halves as { doc: typeof doc }).doc : (halves as typeof doc)
  assert.ok(result.items.every((i) => i.windows![0].matte === id))
  const cleared = saveMattes(
    { ...doc, items: doc.items.map((i) => ({ ...i, windows: undefined })) },
    new Map(),
    {} as never,
  )
  assert.equal(cleared.sources.length, 1)
  // A downloaded copy gets files of its own.
  const zip = await archive(doc, { blob: async (s) => blobs.get(s.id)! })
  const added = new Map<string, Blob>()
  const copy = await unarchive(new File([zip], 'a.forma'), { add: (s, b) => void added.set(s.id, b) })
  const next = copy.items[0].windows![0].matte!
  assert.notEqual(next, id)
  docSchema.parse(copy)
  assert.equal((await ObjectMatte.read(added.get(next)!)).times.length, 3)
})
test('An object on its own track leaves the clip whole beneath it', async () => {
  const { doc } = await masked()
  const next = docSchema.parse(ownTrack(doc, doc.items[0].id, doc.items[0].windows![0].id))
  assert.equal(next.lanes.length, doc.lanes.length + 1)
  assert.equal(next.items[0].windows, undefined)
  assert.equal(next.items[1].lane, next.lanes[0].id)
  assert.equal(next.items[1].muted, true)
  assert.equal(next.items[1].windows![0].effect, 'Cutout')
})
