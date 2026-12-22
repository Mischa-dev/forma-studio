import { test } from 'node:test'
import assert from 'node:assert/strict'
import { depth, pack, saidMoments, shownMoments, stillAt } from '../src/search/footage'
import { tokenizer } from '../src/search/tokens'
import { placeRecording } from '../src/video/recorded'
import { blank, docSchema, nano, type Source } from '../src/suite/model'

const axis = (...on: [number, number][]) => {
  const v = new Float32Array(depth)
  for (const [k, n] of on) v[k] = n
  return v
}
test('Neighbouring pictures of the same thing become one moment', () => {
  const bus = axis([0, 0.4], [2, 0.92]),
    sea = axis([1, 0.4], [2, 0.92]),
    better = axis([0, 0.6], [2, 0.8])
  const data = new Int8Array(6 * depth)
  ;[sea, bus, better, sea, sea, bus].forEach((v, k) => data.set(pack(v), k * depth))
  const times = [1, 3, 5, 7, 9, 11]
  const list = shownMoments('a', 12, { times, every: 2, data, stills: [] }, axis([0, 1]), [axis([3, 1])])
  assert.deepEqual(
    list.map((m) => [m.from, m.to, m.at]),
    [
      [2, 6, 5],
      [10, 12, 11],
    ],
  )
})
test('Speech is found by phrase, by part of a word and across two lines', () => {
  const said = [
    { start: 0, end: 2, text: ' Welcome to the café,' },
    { start: 2.2, end: 4, text: ' where we don’t serve coffee.' },
    { start: 20, end: 22, text: 'Serve the ball.' },
  ]
  const find = (q: string) => saidMoments('a', said, q).map((m) => [m.from, m.to, m.score])
  assert.deepEqual(find('CAFE'), [[0, 2, 1]])
  assert.deepEqual(find('dont serv'), [[2.2, 4, 1]])
  assert.deepEqual(find('café where'), [[0, 4, 1]])
  assert.deepEqual(find('coffee ball'), [])
  assert.deepEqual(find('?!'), [])
  const early = new Blob(['a']),
    late = new Blob(['b'])
  assert.equal(stillAt({ times: [1, 5], every: 4, data: new Int8Array(), stills: [early, late] }, 4), late)
})
test('Words are cut into the pieces the model knows', () => {
  const vocab = { 'h</w>': 1, hi: 2, 'hi</w>': 3, '!</w>': 4, h: 5, 'i</w>': 6, 't</w>': 7, 'hit</w>': 8 }
  const cut = tokenizer(vocab, '#version: 0.2\nh i</w>\nh i\nhi t</w>\n')
  assert.deepEqual(cut('  HI hit! '), [49406, 3, 8, 4, 49407])
  assert.equal(cut('hi '.repeat(200)).length, 77)
})
const recorded = (name: string, width: number, height: number, duration: number): Source => ({
  id: nano(),
  name,
  mime: width ? 'video/webm' : 'audio/webm',
  bytes: 9,
  width,
  height,
  duration,
  hasAudio: true,
})
test('A recording goes on free tracks, with the camera above the screen', () => {
  const d = blank('video')
  const screen = recorded('Screen', 1920, 1080, 10),
    camera = recorded('Camera', 1280, 720, 9.8)
  const taken = [
    { part: 'screen' as const, at: 0, source: screen },
    { part: 'camera' as const, at: 0.2, source: camera },
  ]
  const { doc, placed } = placeRecording(d, taken, 3)
  docSchema.parse(doc)
  const row = (k: number) => doc.lanes.findIndex((l) => l.id === placed[k].lane)
  assert.ok(row(1) < row(0))
  assert.deepEqual([placed[0].start, placed[1].start], [3, 3.2])
  assert.ok(placed[1].w < d.width / 3 && placed[1].x > d.width / 2)
  // Again at the same time: nothing may land on top of the first recording.
  const again = placeRecording(doc, [{ part: 'screen', at: 0, source: { ...screen, id: nano() } }], 3)
  docSchema.parse(again.doc)
  assert.ok(!placed.some((i) => i.lane === again.placed[0].lane))
})
test('A long recording in two files plays on without a gap or an overlap', () => {
  const taken = [
    { part: 'voice' as const, at: 0, source: recorded('Voice', 0, 0, 10.4) },
    { part: 'voice' as const, at: 10, source: recorded('Voice part 2', 0, 0, 5) },
  ]
  const { placed } = placeRecording(blank('video'), taken, 0)
  assert.equal(placed[0].start + placed[0].duration, placed[1].start)
  assert.equal(placed[0].lane, placed[1].lane)
})
