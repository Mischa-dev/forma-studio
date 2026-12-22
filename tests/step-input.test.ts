import { test } from 'node:test'
import assert from 'node:assert/strict'
import { StepInput } from '../src/stepInput'
import { closeMarks } from '../src/CloseUp'
import { deepestZoom, fineSnap } from '../src/zoom'
import { range, type WaveData } from '../src/waveData'
import { meter } from '../src/conductor'
import type { Note } from '../src/model'

function desk(end = Infinity) {
  const d = { at: 0, step: 0.25, notes: [] as Note[], groups: [] as string[] }
  const input = new StepInput({
    position: () => d.at,
    seek: (beat) => (d.at = beat),
    step: () => d.step,
    room: (beat) => beat <= end,
    edit(change, group) {
      d.notes = change(d.notes)
      d.groups.push(group)
      return true
    },
  })
  const play = (...pitches: number[]) => {
    for (const p of pitches) input.press(p, 0.8)
    for (const p of pitches) input.release(p)
  }
  return { d, input, play, list: () => d.notes.map((n) => [n.pitch, n.start, n.duration]) }
}
test('Each note or chord lands on the next step', () => {
  const { d, play, list } = desk()
  play(60)
  play(62, 65)
  assert.deepEqual(list(), [
    [60, 0, 0.25],
    [62, 0.25, 0.25],
    [65, 0.25, 0.25],
  ])
  assert.equal(d.at, 0.5)
  assert.equal(d.groups[1], d.groups[2], 'A chord is one undo')
  assert.notEqual(d.groups[0], d.groups[1])
})
test('Forward is a rest, or a longer note while one is held', () => {
  const { d, input, play, list } = desk()
  input.forward()
  input.press(60, 0.8)
  input.forward()
  input.release(60)
  play(62)
  assert.deepEqual(list(), [
    [60, 0.25, 0.5],
    [62, 0.75, 0.25],
  ])
  input.erase()
  assert.deepEqual(list(), [[60, 0.25, 0.5]])
  assert.equal(d.at, 0.75)
  input.erase()
  assert.equal(d.at, 0.25)
  input.back()
  input.back()
  assert.equal(d.at, 0)
})
test('Playing a note again replaces it, and nothing is written past the end', () => {
  const { d, play, list } = desk(0.5)
  play(60)
  d.at = 0
  d.step = 0.5
  play(60)
  assert.deepEqual(list(), [[60, 0, 0.5]])
  play(64)
  assert.equal(d.notes.length, 1)
  assert.equal(d.at, 0.5)
})
test('Zoom reaches single samples, and snap gets finer on the way', () => {
  assert.equal(deepestZoom(1000, 60) * 1000, 60 * 96000)
  assert.ok(deepestZoom(1000, 36000) * 1000 <= 16e6)
  assert.equal(fineSnap(1, 100, 1000), 1)
  assert.equal(fineSnap(1, 100, 480000), 0.25)
  assert.ok(fineSnap(0.01, 100, 9.6e6) <= 1 / 96000)
})
test('The ruler counts beats, then sixteenths, then time', () => {
  const grid = meter({ beats: 4 })
  const seconds = (beat: number) => beat / 2
  assert.deepEqual(
    closeMarks(grid, seconds, 4, 5, 400).map((m) => m.label),
    ['2', '2.1.2', '2.1.3', '2.1.4'],
  )
  const near = closeMarks(grid, seconds, 4, 4.1, 5000).map((m) => m.label)
  assert.equal(near[0], '2')
  assert.match(near[1], /^\+[\d.]+ ms$/)
})
test('A recording drawn from far away keeps its loudest samples', () => {
  const data = new Float32Array(1024)
  data[700] = 0.9
  data[701] = -0.5
  const block = (pick: (...n: number[]) => number) =>
    Float32Array.from({ length: 8 }, (_, b) => pick(...data.slice(b * 128, b * 128 + 128)))
  const wave: WaveData = {
    rate: 44100,
    length: 1024,
    main: data,
    channels: [data],
    low: block(Math.min),
    high: block(Math.max),
    peak: 0.9,
  }
  const near = (a: number[], b: number[]) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-6))
  near(range(wave, 0, 1024), [-0.5, 0.9])
  near(range(wave, 0, 512), [0, 0])
  near(range(wave, 700, 701), [0.9, 0.9])
})
