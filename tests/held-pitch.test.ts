import { test } from 'node:test'
import assert from 'node:assert/strict'
import { HeldClip, HeldPitch, flows, heldClip, land, type Sound } from '../src/video/heldPitch'
import { item, docSchema, blank, nano } from '../src/suite/model'
import { holdsPitch, setRamp, shapeRamp, sourceTime, timeOf } from '../src/video/speed'
import { changeSpeed, end, split } from '../src/video/timeline'

const rate = 48000
const sound = (seconds: number, fn: (t: number) => number, r = rate): Sound => ({
  channels: [Float32Array.from({ length: seconds * r }, (_, i) => fn(i / r))],
  rate: r,
  origin: 0,
})
const clip = (speed: number, duration = 4) => ({ ...item('audio', 'Voice', { source: nano() }), start: 0, offset: 0, speed, duration, holdPitch: true })
const play = (i: ReturnType<typeof clip>, s: Sound) =>
  new HeldPitch(rate, 0, (t) => sourceTime(i, i.start + t)).until(Math.round(i.duration * rate), s)
/** Cycles a second, from the first to the last time the wave rises through zero. */
function hz(d: Float32Array, from: number, to: number) {
  let first = -1,
    last = -1,
    n = 0
  for (let i = Math.round(from * rate); i < to * rate; i++)
    if (d[i] < 0 && d[i + 1] >= 0) {
      const x = i - d[i] / (d[i + 1] - d[i])
      if (first < 0) first = x
      else n++
      last = x
    }
  return (n * rate) / (last - first)
}

test('A note keeps its pitch and level at any speed', () => {
  for (const r of [48000, 44100])
    for (const note of [110, 440, 2500])
      for (const speed of [0.25, 0.5, 0.8, 1.25, 2, 4]) {
        const [out] = play(clip(speed), sound(17, (t) => 0.5 * Math.sin(2 * Math.PI * note * t), r))
        const got = hz(out, 0.2, 3.8)
        assert.ok(Math.abs(got / note - 1) < 0.002, [r, note, speed, got].join(' '))
        for (let t = 0.2; t < 3.7; t += 0.05) {
          const top = out.subarray(t * rate, (t + 0.02) * rate).reduce((m, v) => Math.max(m, Math.abs(v)), 0)
          assert.ok(top > 0.44 && top < 0.52, [r, note, speed, t, top].join(' '))
        }
      }
})

test('Sounds land with their picture, in steady and changing speed', () => {
  // A short tone burst every second of the footage.
  const s = sound(20, (t) => (t % 1 < 0.04 ? Math.sin(2 * Math.PI * 700 * t) : 0))
  const base = clip(1, 12)
  for (const i of [clip(0.5, 8), clip(2, 8), setRamp({ ...base, holdPitch: true }, shapeRamp(base, 'Slow moment', nano)), setRamp({ ...base, holdPitch: true }, shapeRamp(base, 'Hero', nano))]) {
    const [out] = play(i as ReturnType<typeof clip>, s)
    for (let n = 1; n < 11; n++) {
      const t = timeOf(i, n)
      if (t > end(i) - 0.2) break
      let at = Math.round((t - 0.1) * rate)
      while (Math.abs(out[at]) < 0.1 && at < (t + 0.2) * rate) at++
      // Slow footage shows each moment for longer, so measure there when that is kinder.
      const off = Math.min(Math.abs(at / rate - t), Math.abs(sourceTime(i, at / rate) - n))
      assert.ok(off < 0.03, 'burst ' + n + ' at ' + at / rate + ', not ' + t)
    }
  }
})

test('A film mixed in pieces matches one mixed in one go', () => {
  const s = sound(20, (t) => 0.3 * Math.sin(2 * Math.PI * 220 * t) + 0.3 * Math.sin(2 * Math.PI * (300 + 20 * t) * t))
  const i = clip(0.7, 9)
  const [whole] = play(i, s)
  const held = new HeldClip(rate, (t) => sourceTime(i, t))
  // Later pieces read only the footage near them, and begin a little early to warm effects up.
  for (let from = 0; from < 9; from += 3) {
    const begin = Math.max(0, from - 0.5)
    const a = Math.max(0, Math.floor((sourceTime(i, begin) - 0.1) * rate)),
      b = Math.ceil((sourceTime(i, from + 3.06) + 0.1) * rate)
    const [part] = held.read(begin * rate, (from + 3 - begin) * rate, { channels: [s.channels[0].slice(a, b)], rate, origin: a / rate })
    assert.deepEqual(part, whole.slice(begin * rate, (from + 3) * rate))
  }
})

test('Clips retimed from now on keep their pitch. Ones from before stay as they were', () => {
  const plain = { ...clip(1), holdPitch: undefined }
  assert.ok(!holdsPitch(plain))
  assert.ok(holdsPitch(changeSpeed(plain, 2)))
  assert.ok(holdsPitch(setRamp(plain, shapeRamp(plain, 'Hero', nano))))
  const older = { ...clip(2), holdPitch: undefined }
  assert.ok(!holdsPitch(older))
  // Dragging an older clip through normal speed doesn't switch it over.
  assert.ok(!holdsPitch(changeSpeed(changeSpeed(changeSpeed(older, 1.5), 1), 0.5)))
  assert.ok(!holdsPitch(setRamp(older, shapeRamp(older, 'Hero', nano))))
  const chosen = { ...changeSpeed(plain, 2), holdPitch: false }
  assert.ok(!holdsPitch(changeSpeed(changeSpeed(chosen, 1), 3)))
  const d = blank('video')
  const picture = changeSpeed(item('image', 'Still', {}), 2)
  assert.equal(picture.holdPitch, undefined)
  const saved = docSchema.parse({ ...d, items: [{ ...older, lane: d.lanes[0].id, source: undefined }] })
  assert.equal(saved.items[0].holdPitch, undefined)
})

/** Every clip one after another, as the mixer lays them down. */
function film(items: ReturnType<typeof clip>[], s: Sound, seconds: number) {
  const out = new Float32Array(seconds * rate),
    flow = flows(items),
    held = new Map<string, HeldClip>()
  for (const i of items.slice().sort((a, b) => a.start - b.start)) {
    const first = Math.round(i.start * rate),
      last = Math.round(end(i) * rate)
    if (!holdsPitch(i)) {
      for (let n = first; n < last; n++) out[n] = s.channels[0][Math.round(sourceTime(i, n / rate) * rate)]
      continue
    }
    const { head, lands } = flow.get(i.id)!
    const made = held.get(head.id) || heldClip(rate, head)
    held.set(head.id, made)
    const part = made.read(first - Math.round(head.start * rate), last - first, s)
    if (lands) land(part, rate, last - first, sourceTime(i, end(i)), s)
    out.set(part[0], first)
  }
  return out
}
const jump = (d: Float32Array, at: number) => {
  let most = 0
  for (let n = Math.round((at - 0.03) * rate); n < (at + 0.03) * rate; n++) most = Math.max(most, Math.abs(d[n + 1] - d[n]))
  return most
}
test('Cutting a clip changes nothing that is heard', () => {
  const s = sound(30, (t) => 0.5 * Math.sin(2 * Math.PI * 437 * t))
  const d = blank('video', 160, 90)
  const lane = d.lanes.find((l) => l.type === 'audio')!.id
  for (const speed of [0.5, 0.8, 1.5, 2]) {
    const whole = { ...clip(speed, 9), lane }
    const file = { id: whole.source!, name: 'Tone.wav', mime: 'audio/wav', bytes: 9, width: 0, height: 0, duration: 30, hasAudio: true }
    let cut = { ...d, sources: [file], items: [whole] as typeof d.items }
    for (const at of [1.0417, 4.25, 4.3, 6]) cut = split(cut, [], at).doc
    assert.equal(cut.items.length, 5)
    // In any order in the project.
    const a = film([whole], s, 9),
      b = film(cut.items.reverse() as ReturnType<typeof clip>[], s, 9)
    assert.ok(a.every((v, n) => Math.abs(v - b[n]) < 1e-3), 'at ' + speed)
  }
})
test('Slowing one part of a cut clip has no click on either side', () => {
  const s = sound(30, (t) => 0.5 * Math.sin(2 * Math.PI * 437 * t))
  for (const speeds of [[1, 0.5, 1], [0.5, 1, 2], [0.5, 2, 0.8]]) {
    let start = 0,
      offset = 1.0013
    const cuts: number[] = []
    const items = speeds.map((speed) => {
      const i = { ...clip(speed, 2.02), lane: 'sound', source: 'same', start, offset }
      start = end(i)
      cuts.push(start)
      offset += speed * i.duration
      return i
    })
    const out = film(items, s, 7)
    for (const at of cuts.slice(0, 2)) assert.ok(jump(out, at) < 0.06, speeds + ' at ' + at + ': ' + jump(out, at))
  }
})
