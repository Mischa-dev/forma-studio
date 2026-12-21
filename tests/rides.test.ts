import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { Session, type Transport } from '../src/rides/Session'
import {
  Gesture,
  split,
  travel,
  mergePass,
  curveFor,
  spliceCurve,
  reduce,
  type Take,
  type Channel,
} from '../src/rides/moves'
import { timing } from '../src/conductor'
import { validateProject } from '../src/validate'
import { initial, valueAt } from '../src/automation'
import { demo } from '../src/music'
import { type AutomationPoint } from '../src/model'

const near = (a: number, b: number, m = 0.00001) => assert.ok(Math.abs(a - b) < m, a + ' != ' + b)
const target: Channel = { track: 'fader', key: 'pan', mode: 'Latch' }
const take = (segments: Take['segments']): Take => ({ duration: 5, loops: 1, segments })
test('A fade crossing a loop preserves continuity and returns to a pre-existing ramp in real time', () => {
  const p = demo()
  p.tempos = [
    { id: 'a', beat: 0, bpm: 120, ramp: true },
    { id: 'b', beat: 9, bpm: 230 },
  ]
  p.bpm = 120
  const map = timing(p)
  const range = { start: 4, end: 8 }
  const gesture = new Gesture(target, 7, 1)
  gesture.capture(9, 0.2)
  const pieces = split(gesture, map, range, 9, 0.2)
  assert.equal(pieces.length, 2)
  const [a, b] = pieces
  near(a.values.at(-1)!.beat, 8)
  near(a.values.at(-1)!.value, 0.6)
  near(b.values[0].beat, 4)
  near(b.values[0].value, 0.6)
  near(b.values.at(-1)!.beat, 5)
  near(b.values.at(-1)!.value, 0.2)
  near(map.span(5, b.range.end), 0.2)
  const input = [
    { beat: 0, value: 0 },
    { beat: 12, value: 1 },
  ]
  let out = input
  for (const part of pieces) out = spliceCurve(out, part, 0.5)
  for (const x of [2, 3.9, 6, 6.87, 8.1, 11]) near(valueAt(input, x), valueAt(out, x))
  near(valueAt(out, 7.5), 0.8)
  near(valueAt(out, 4.5), 0.4)
  const pos = travel(map, range, 3 * map.span(4, 8) + map.span(4, 6.5), true)
  near(pos.beat, 6.5)
  near(pos.absolute, 18.5)
  assert.equal(pos.loops, 3)
})
test('Long continuous holds use the newest trip through the range', () => {
  const r = { start: 12, end: 16 }
  const a = new Gesture(target, 13, 1)
  a.capture(20, 0.3)
  a.capture(26, 0.9)
  const parts = split(a, timing(120), r, 26, 0.02)
  assert.equal(parts.length, 2)
  assert.deepEqual(
    parts.map((p) => p.values.map((v) => v.beat)),
    [
      [14, 16],
      [12, 14],
    ],
  )
  near(parts[0].values[0].value, 0.5)
  near(parts[1].values[1].value, 0.9)
  const raw = Array.from({ length: 500 }, (_, k) => ({
    beat: k,
    value: k <= 250 ? k / 250 : (500 - k) / 250,
  }))
  const compact = reduce(raw)
  assert.deepEqual(compact, [raw[0], raw[250], raw[499]])
})
test('Overlapping edits are flagged, and applying a pass preserves untouched parameters and late edits outside the range', () => {
  const p = demo(),
    t = p.tracks[0],
    u = p.tracks[1]
  t.curves = {
    pan: [
      { beat: 0, value: 0.4 },
      { beat: 4, value: 0.3 },
      { beat: 10, value: 0.7 },
      { beat: 12, value: 0.7 },
    ],
  }
  const a = new Gesture({ ...target, track: t.id }, 5, 1)
  a.capture(6, 0)
  const data = take(split(a, timing(p), { start: 0, end: 16 }, 7, 0.2))
  const latest = {
    ...p,
    tracks: p.tracks.map((q) =>
      q === t
        ? {
            ...q,
            volume: 0.22,
            curves: {
              pan: [...t.curves!.pan!, { beat: 18, value: 0 }],
              drive: [{ beat: 3, value: 0.4 }],
            },
          }
        : q,
    ),
  }
  const applied = mergePass(p, latest, [data])
  assert.equal(applied.changes, 1)
  assert.equal(applied.project.tracks[1], u)
  assert.equal(applied.project.tracks[0].volume, 0.22)
  assert.equal(applied.project.tracks[0].curves!.drive, latest.tracks[0].curves!.drive)
  assert.equal(applied.project.tracks[0].curves!.pan!.at(-1)!.beat, 18)
  const conflict = {
    ...latest,
    tracks: latest.tracks.map((q, j) => (j ? q : { ...q, curves: { pan: [{ beat: 5, value: 0.8 }] } })),
  }
  assert.equal(mergePass(p, conflict, [data]).conflicts.length, 1)
  const forced = mergePass(p, conflict, [data], true)
  assert.equal(forced.changes, 1)
  validateProject(forced.project)
  near(valueAt(forced.project.tracks[0].curves!.pan!, 6.8), 0)
  near(valueAt(forced.project.tracks[0].curves!.pan!, 8), 0.8)
  assert.throws(() => mergePass(p, { ...latest, tracks: [u] }, [data]))
})
test('Pass recorder keeps Touch and Latch gestures local until confirmed. A second take can be backed out independently.', async () => {
  const p = demo(),
    old = structuredClone(p),
    t = p.tracks[0]
  let elapsed = 0,
    played = p
  const events: (AutomationPoint[] | number)[] = []
  const player: Transport = {
    elapsed: () => elapsed,
    level: () => 0,
    ride: (id, k, n) => events.push(n),
    stop: () => {},
    dispose: () => {},
    play: (q) => {
      played = q
    },
    ready: async () => {},
  }
  const desk = new Session(p, t, 'volume', false, player)
  const { window: oldWindow } = globalThis
  Object.assign(globalThis, { window: { setInterval: () => 0, clearInterval: () => {} } })
  try {
    desk.mode('Latch', desk.snapshot().lanes[1])
    const [touch, latch] = desk.snapshot().lanes
    await desk.start('Record')
    elapsed = 0.1
    desk.set(touch, 0.4)
    desk.set(latch, 0.8)
    elapsed = 0.7
    desk.set(touch, 0.2)
    desk.end(touch)
    desk.end(latch)
    assert.equal(desk.snapshot().writing, 1)
    assert.ok(Array.isArray(events.at(-1)))
    elapsed = 1.4
    desk.punch()
    assert.equal(desk.snapshot().writing, 0)
    desk.stop()
    assert.equal(desk.takes.length, 1)
    assert.deepEqual(p, old)
    near(valueAt(desk.curve(latch), timing(p).beat(1)), 0.8)
    near(valueAt(desk.curve(touch), timing(p).beat(1)), 1)
    const gesture = desk.curve(touch)
    elapsed = 0
    await desk.start('Preview')
    assert.deepEqual(played.tracks[0].automation, gesture)
    desk.stop()
    await desk.start('Original')
    assert.equal(played.tracks[0].automation, t.automation)
    desk.stop()
    await desk.start('Record')
    desk.learn(touch)
    desk.input({ channel: 1, device: 'key', cc: 14, raw: 20 })
    elapsed = 0.43
    desk.input({ channel: 1, device: 'key', cc: 14, raw: 127 })
    near(desk.value(touch), 2)
    elapsed = 0.8
    desk.tick()
    assert.equal(desk.snapshot().writing, 0)
    desk.stop()
    assert.equal(desk.snapshot().takes, 2)
    desk.history()
    assert.deepEqual(desk.curve(touch), gesture)
    desk.history(true)
    near(valueAt(desk.curve(touch), timing(p).beat(0.47)), 2)
    validateProject(mergePass(p, p, desk.takes).project)
    assert.deepEqual(p, old)
  } finally {
    desk.dispose()
    Object.assign(globalThis, { window: oldWindow })
  }
})

import { existsSync } from 'node:fs'
import { createServer } from 'vite'
import { chromium } from 'playwright-core'
const executablePath = process.env.CHROMIUM_PATH || '/usr/bin/chromium'
test(
  'Real-time pass changes reach PCM and preserve pitched voices through fader release and loop chases',
  { skip: existsSync(executablePath) ? false : 'Chromium is required' },
  async (t) => {
    const server = await createServer({
      configFile: false,
      logLevel: 'error',
      optimizeDeps: { noDiscovery: true },
      server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
    })
    t.after(() => server.close())
    await server.listen()
    const browser = await chromium.launch({
      executablePath,
      args: ['--autoplay-policy=no-user-gesture-required'],
    })
    t.after(() => browser.close())
    const page = await browser.newPage()
    await page.goto(new URL('src/model.ts', server.resolvedUrls!.local[0]).href)
    await page.addScriptTag({ content: 'globalThis.__name=v=>v' })
    const result = await page.evaluate(async () => {
      const { AudioEngine } = await import('/src/audio.ts')
      const { blank } = await import('/src/music.ts')
      const p = blank(),
        t = p.tracks[0],
        engine = new AudioEngine()
      p.tracks = [t]
      p.bpm = 120
      p.loopStart = 0
      p.loopEnd = 3
      Object.assign(t, {
        wave: 'sine',
        attack: 0.002,
        decay: 0.01,
        sustain: 1,
        volume: 0.55,
        reverb: 0,
        delay: 0,
        drive: 0,
        detune: 0,
      })
      t.clips = []
      t.automation = [
        { beat: 0, value: 1 },
        { beat: 19, value: 1 },
      ]
      t.curves = {
        bend: [
          { beat: 0, value: 0.5 },
          { beat: 3, value: 0.5 },
        ],
        pan: [{ beat: 0, value: 0.5 }],
      }
      await engine.ready(p)
      engine.play(p, 0, true, false)
      const channel = engine.mixer.channels.get(t.id)
      const link = channel.sequence,
        monitor = channel.monitor.node
      const { linkBend } = await import('/src/bend.ts')
      const tone = monitor.context.createOscillator()
      tone.frequency.value = 440
      tone.type = 'sine'
      linkBend(link, tone)
      tone.connect(link)
      tone.start()
      // The engine didn't schedule this tone, so say how long the track is busy.
      const { sounding } = await import('/src/activity.ts')
      sounding(link, Infinity)
      monitor.fftSize = 4096
      monitor.smoothingTimeConstant = 0
      const pcm = new Float32Array(4096),
        freq = new Float32Array(2048)
      function sample() {
        monitor.getFloatTimeDomainData(pcm)
        monitor.getFloatFrequencyData(freq)
        return {
          hz: (freq.indexOf(Math.max(...freq)) * monitor.context.sampleRate) / monitor.fftSize,
          rms: Math.sqrt(pcm.reduce((acc, v) => acc + v * v, 0) / pcm.length),
          gain: link.gain.value,
        }
      }
      async function wait(seconds: number) {
        for (let i = 0; engine.elapsed() < seconds; i++) {
          if (i > 230) throw Error('Web Audio stalled')
          await new Promise((res) => setTimeout(res, 10))
        }
      }
      await wait(0.34)
      const before = sample()
      engine.ride(t.id, 'volume', 0.25)
      engine.ride(t.id, 'bend', 1)
      await wait(0.75)
      const held = sample()
      await wait(1.8)
      const wrapped = sample()
      engine.ride(t.id, 'bend', [{ beat: 0, value: 0.5 }])
      engine.ride(t.id, 'volume', [{ beat: 0, value: 0.75 }])
      await wait(2.17)
      const released = sample()
      await wait(3.32)
      const loop = sample()
      const same = link === channel.sequence
      engine.dispose()
      return { before, held, wrapped, released, loop, same }
    })
    assert.equal(result.same, true)
    near(result.before.hz, 440, 10)
    assert.ok(result.before.rms > 0.01)
    for (const move of [result.held, result.wrapped]) {
      near(move.gain, 0.25, 0.001)
      near(move.hz, 493.88, 12)
      near(move.rms / result.before.rms, 0.25, 0.05)
    }
    for (const move of [result.released, result.loop]) {
      near(move.gain, 0.75, 0.001)
      near(move.hz, 440, 10)
      near(move.rms / result.before.rms, 0.75, 0.05)
    }
  },
)
