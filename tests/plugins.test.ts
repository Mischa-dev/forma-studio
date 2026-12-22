import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { Feed, type Piece } from '../src/plugins/feed'
import { bendEvents, songMarks } from '../src/plugins/score'
import { partFor } from '../src/plugins/print'
import { hosted, pluginPatch, pluginSchema } from '../src/plugins/schema'
import { noteOff, noteOn, pitchBend } from '../src/plugins/wire'
import { engineFor } from '../src/orbit/output'
import { voices } from '../src/monk/presets'
import { monkPatch } from '../src/monk/schema'
import { timing } from '../src/conductor'
import { makeTrack } from '../src/music'
import { Tone, latency, tone } from './fixtures/pluginHelper'

const rate = 48000
/** A feed, a plugin and an audio clock. Replies take `delay` ticks to come back. */
function rig(delay = 0) {
  const plugin = new Tone(),
    out = new Float32Array(rate * 4),
    waiting: { data: ArrayBuffer; due: number }[] = []
  let ticks = 0,
    now = 0
  const feed = new Feed(
    rate,
    (data) => waiting.push({ data, due: ticks + delay }),
    ({ at, left }: Piece) => out.set(left, at),
  )
  feed.latency = latency
  return {
    feed,
    plugin,
    out,
    now: () => now,
    run(until: number) {
      for (; now < until; now += 256, ticks++) {
        feed.tick(now)
        while (waiting[0]?.due <= ticks) feed.receive(plugin.answer(waiting.shift()!.data), now)
      }
    },
  }
}
const starts = (data: Float32Array) => {
  const found: number[] = []
  for (let i = 1; i < data.length; i++)
    if (data[i] && !data[i - 1] && !data[Math.max(0, i - 2)]) found.push(i)
  return found
}

test('song notes land on their exact frame, whatever the plugin or connection delays', () => {
  for (const delay of [0, 2]) {
    const { feed, run, out } = rig(delay)
    run(1024)
    feed.mark(songMarks(timing(120), 0, 0.2, Infinity, rate), 1024)
    feed.add(
      [9600, 33600, 57611].flatMap((at) => [
        { at, bytes: noteOn(69, 1), take: 1 },
        { at: at + 6000, bytes: noteOff(69), take: 1 },
      ]),
      1024,
    )
    run(80000)
    assert.deepEqual(starts(out), [9600, 33600, 57611])
    // At most the silence at the very start, while it learns how slow the connection is.
    assert.ok(feed.late <= (delay ? 1 : 0), 'late ' + feed.late)
    assert.ok(out[15599] && !out[15601], 'and end on time')
  }
})

test('a note played by hand is heard within a sixtieth of a second or so', () => {
  const { feed, run, out, now, plugin } = rig()
  run(rate * 2.2)
  const idle = plugin.frame
  run(rate * 3)
  assert.equal(plugin.frame - idle, 0, 'nothing runs while nobody plays')
  const at = now()
  feed.add([{ at, bytes: noteOn(60, 0.8) }], at)
  run(at + 4096)
  const [first] = starts(out)
  assert.ok(first >= at && first - at < 0.02 * rate + latency, 'heard after ' + (first - at))
})

test('stopping forgets the song and lets go of held notes', () => {
  const { feed, run, out, plugin } = rig()
  feed.mark(songMarks(timing(120), 0, 0.1, Infinity, rate), 0)
  feed.add(
    [
      { at: 4800, bytes: noteOn(60, 1), take: 1 },
      { at: 90000, bytes: noteOff(60), take: 1 },
      { at: 24000, bytes: noteOn(64, 1), take: 1 },
    ],
    0,
  )
  run(12000)
  feed.cut(12000)
  out.fill(0)
  run(60000)
  assert.ok(out.every((v) => !v))
  assert.deepEqual(
    plugin.heard.map((h) => h.bytes.slice(0, 2)),
    [
      [0x90, 60],
      [0x80, 60],
    ],
  )
})

test('replacing one take keeps notes that are still sounding until their end', () => {
  const { feed, run, plugin } = rig()
  feed.add(
    [
      { at: 2000, bytes: noteOn(60, 1), take: 1 },
      { at: 20000, bytes: noteOff(60), take: 1 },
      { at: 30000, bytes: noteOn(60, 1), take: 1 },
      { at: 40000, bytes: noteOff(60), take: 1 },
      { at: 30000, bytes: noteOn(67, 1), take: 2 },
    ],
    0,
  )
  run(8000)
  feed.withdraw(1, 8000)
  run(60000)
  assert.deepEqual(
    plugin.heard.map((h) => h.bytes.slice(0, 2)),
    [
      [0x90, 60],
      [0x80, 60],
      [0x90, 67],
    ],
  )
})

test('plugins hear the tempo and song position', () => {
  const map = timing({ bpm: 120, tempos: [{ id: 'a', beat: 4, bpm: 60 }] })
  const { feed, run, plugin } = rig()
  feed.mark(songMarks(map, 2, 0.1, Infinity, rate), 0)
  const at = Math.round((0.1 + map.span(2, 5)) * rate)
  feed.add([{ at, bytes: noteOn(60, 1), take: 1 }], 0)
  run(at + 4000)
  const [note] = plugin.heard
  assert.ok(note.playing && note.bpm === 60)
  assert.ok(Math.abs(note.beat - 5) < 0.001, String(note.beat))
})

test('a drawn pitch bend becomes a smooth wheel', () => {
  const points = [
    { beat: 0, value: 0.5 },
    { beat: 1, value: 1 },
  ]
  const events = bendEvents(points, timing(120), 0, 0, Infinity, rate)
  assert.ok(events.length > 40 && events.length < 60)
  assert.deepEqual(events[0].bytes, [0xe0, 0, 64])
  assert.deepEqual(events.at(-1)!.bytes, pitchBend(200))
  assert.ok(events.every((e, i) => !i || e.at > events[i - 1].at))
})

test('an export describes the same part from any starting point', () => {
  const t = { ...makeTrack('lead'), ...pluginPatch(makeTrack('lead'), tone) }
  t.clips = [
    {
      id: 'c',
      name: 'Part',
      start: 4,
      duration: 4,
      notes: [
        { id: 'a', pitch: 60, start: 0, duration: 1, velocity: 0.5 },
        { id: 'b', pitch: 60, start: 1, duration: 9, velocity: 1 },
      ],
    },
  ]
  const project = { bpm: 120, beats: 3, tracks: [t] } as never
  const { events, marks } = partFor(project, t, { rate, length: 0, from: 0 })
  assert.deepEqual(events, [
    { at: 96000, bytes: noteOn(60, 0.5) },
    { at: 120000, bytes: noteOff(60) },
    { at: 120000, bytes: noteOn(60, 1) },
    { at: 192000, bytes: noteOff(60) },
  ])
  assert.equal(marks[0].beats, 3)
  assert.equal(partFor(project, t, { rate, length: 0, from: 5 }).events[0].at, 0)
})

test('a plugin takes the place of any other instrument, and the other way round', () => {
  const lead = makeTrack('lead')
  const sung = { ...lead, ...monkPatch(lead, voices[0].preset) }
  const played = { ...sung, ...pluginPatch(sung, tone) }
  assert.equal(engineFor(played), 'plugin')
  assert.equal(engineFor({ ...played, ...monkPatch(played, voices[0].preset) }), 'monk')
  assert.equal(hosted({ ...played, program: 4 }), undefined)
  assert.ok(pluginSchema.safeParse({ ...tone, settings: 'AAEC' }).success)
  assert.ok(!pluginSchema.safeParse({ ...tone, settings: '<script>' }).success)
})
