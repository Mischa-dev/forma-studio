import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { timing, meter, transportBeat } from '../src/conductor'
import { joinTempo, captureTiming } from '../src/tempoEdits'
import { loopProject, editRange } from '../src/range'
import { sliceClip } from '../src/utils'
import { makeTrack, blank, makePattern } from '../src/music'
import { type Project, type Clip } from '../src/model'
import { validateProject } from '../src/validate'
import { projectDelta, applyDelta } from '../src/delta'
import { queue } from '../src/scenes'
import { exportMidi, importMidi } from '../src/media'
const close = (a: number, b: number, tol = 1e-7) => assert.ok(Math.abs(a - b) < tol, a + ' ≠ ' + b)
function song(): Project {
  const p = blank()
  p.bpm = 120
  p.tempos = [
    { beat: 4, id: 'fast', bpm: 240, ramp: true },
    { beat: 7, id: 'half', bpm: 72 },
    { beat: 10, id: 'ramp', bpm: 120, ramp: true },
    { beat: 14, id: 'close', bpm: 118 },
  ]
  p.meters = [
    { id: 'break', beat: 4, beats: 6, unit: 8 },
    { id: 'verse', beat: 10, beats: 3, unit: 4 },
  ]
  p.loopStart = 2
  p.loopEnd = 8
  const track = makeTrack('piano')
  track.clips = [makePattern(track, p, 0, 5)]
  p.tracks = [track]
  return p
}
test('tempo ramps integrate analytically and support elapsed-time chasing across repeated loops', () => {
  const p = song(),
    map = timing(p)
  close(map.seconds(4), 2 * Math.log(2))
  close(map.seconds(7), 2 * Math.log(2) + 0.75)
  close(map.tempo(3), 210)
  close(map.tempo(7), 72)
  for (let n = -200; n < 2000; n++) close(map.beat(map.seconds(n / 60)), n / 60)
  const long = timing({ bpm: 35, tempos: [{ beat: 32768, bpm: 35.00001, id: 'a', ramp: true }] })
  for (const v of [0, 0.003, 21, 30000, 32767]) close(long.beat(long.seconds(v)), v)
  const loop = map.span(2, 8)
  close(transportBeat(p, 0, map.seconds(8) + 257 * loop, true), 2)
  close(transportBeat(p, 1, map.span(1, 8) + 5 * loop + map.span(2, 3.8), true), 3.8)
  close(transportBeat(p, 0, map.seconds(11), false), 11)
})
test('fractional bars, changing meters, click placement, patterned regions and Live Grid', () => {
  const p = song(),
    grid = meter(p)
  assert.equal(grid.start(1), 4)
  assert.equal(grid.start(3), 10)
  assert.equal(grid.position(5.25), '02.03.03')
  assert.equal(grid.position(10), '04.01.01')
  assert.equal(grid.ceil(7.1), 10)
  assert.equal(p.tracks[0].clips[0].duration, 16)
  const clicks: number[] = [],
    down: number[] = []
  grid.clicks(3.6, 11, (t, is) => {
    clicks.push(t)
    if (is) down.push(t)
  })
  assert.deepEqual(down, [4, 7, 10])
  assert.deepEqual(clicks.slice(0, 4), [4, 4.5, 5, 5.5])
  const t = p.tracks[0]
  assert.equal(queue(p, {}, { [t.id]: { clip: 'take', at: 0 } }, 5, true)[t.id].at, 7)
  const short = meter({ beats: 4, meters: [{ beat: 6.25, id: 'a', beats: 7, unit: 8 }] })
  for (let beat = 0; beat < 35; beat += 0.02) close(short.beatAt(short.barsAt(beat)), beat)
  close(short.start(2), 6.25)
})
test('loop and arrangement edits preserve exact ramp spans at both edges', () => {
  for (const [a, b] of [
    [2, 8],
    [0, 2],
    [0, 4],
    [3, 7],
    [1, 3],
    [7, 10],
    [8, 9.1],
    [4, 10],
    [3, 14],
    [16, 18],
  ]) {
    const p = song()
    p.loopStart = a
    p.loopEnd = b
    const map = timing(p),
      cycle = loopProject(p)
    const duration = map.span(a, b)
    close(timing(cycle).seconds(b - a), duration)
    for (const op of ['duplicate', 'insert', 'remove'] as const) {
      const out = editRange(p, op)
      const c = timing(out)
      validateProject(out)
      const length = b - a
      if (op === 'duplicate') {
        close(c.span(b, b + length), duration)
        close(c.seconds(20 + length), map.seconds(20) + duration)
      } else if (op === 'insert') {
        close(c.span(a, b), (60 * length) / map.tempo(a))
        close(c.span(b, 20 + length), map.span(a, 20))
      } else {
        close(c.seconds(a), map.seconds(a))
        close(c.seconds(20 - length), map.seconds(20) - duration)
      }
    }
  }
})

test('a take stores the tempo it heard, including correct original sample offsets on splits', () => {
  const p = song(),
    map = timing(p)
  const take = captureTiming(p, 2, map.span(2, 12))
  close(take.duration, 10)
  const clip: Clip = { ...take, notes: [], name: 'Take', id: 'a', start: 2, audio: '/loops/demo.wav' }
  const sub = sliceClip(clip, 1, 4, p.bpm)
  close(sub.offset!, map.span(2, 3))
  close(timing({ bpm: sub.sourceBpm!, tempos: sub.sourceTempos }).seconds(4), map.span(3, 7))
  const rev = sliceClip({ ...clip, reverse: true }, 1, 4, p.bpm)
  close(rev.offset!, map.span(2, 7))
  close(timing({ bpm: rev.sourceBpm!, tempos: rev.sourceTempos }).seconds(4), map.span(7, 11))
})
test('MIDI playback reconstructs step and ramp timing, marker cues and meter changes', async () => {
  const p = song()
  p.markers = [{ id: 'cue', name: 'Act II', beat: 5.5, color: '#fafafa' }]
  const loaded = await importMidi(exportMidi(p))
  assert.equal(loaded.beats, p.beats)
  assert.equal(loaded.meters?.length, 2)
  assert.equal(loaded.meters?.[0].unit, 8)
  assert.equal(loaded.meters?.[1].beats, 3)
  assert.equal(loaded.markers?.[0].name, 'Act II')
  assert.equal(loaded.markers?.[0].beat, 5.5)
  assert.ok(loaded.tempos && loaded.tempos?.length >= 24)
  const c = timing({ bpm: loaded.bpm!, tempos: loaded.tempos })
  for (let n = 0; n <= 16; n += 0.125) close(c.seconds(n), timing(p).seconds(n), 0.002)
})
test('collaborators can move different tempo or meter points independently', () => {
  const p = song(),
    a = structuredClone(p),
    b = structuredClone(p)
  a.tempos![0].bpm = 172
  a.meters![0].beats = 5
  b.tempos![1].bpm = 96
  b.meters![1].unit = 2
  const merged = validateProject(applyDelta(b, projectDelta(p, a)))
  assert.deepEqual(
    merged.tempos?.map((t) => t.bpm),
    [172, 96, 120, 118],
  )
  assert.deepEqual(
    merged.meters?.map((t) => t.beats + '/' + t.unit),
    ['5/8', '3/2'],
  )
})

import { existsSync } from 'node:fs'
import { createServer } from 'vite'
import { chromium } from 'playwright-core'
const executablePath = process.env.CHROMIUM_PATH || '/usr/bin/chromium'
test(
  'offline Web Audio keeps beat attacks aligned across scheduler blocks and preserves pitch through tempo ramps',
  { skip: existsSync(executablePath) ? false : 'Set CHROMIUM_PATH for rendering' },
  async (t) => {
    const server = await createServer({
      configFile: false,
      logLevel: 'error',
      optimizeDeps: { noDiscovery: true },
      server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
    })
    t.after(() => server.close())
    await server.listen()
    const browser = await chromium.launch({ executablePath })
    t.after(() => browser.close())
    const page = await browser.newPage()
    await page.goto(new URL('src/model.ts', server.resolvedUrls!.local[0]).href)
    await page.addScriptTag({ content: 'globalThis.__name=(v)=>v' })
    const p = song()
    p.loopEnd = 16
    p.master = 1
    p.masterMode = 'clean'
    const times = Array.from({ length: 16 }, (_, k) => timing(p).seconds(k))
    const test = await page.evaluate(
      async ({ p, times }) => {
        const { engine } = await import('/src/audio.ts')
        const { makeTrack } = await import('/src/music.ts')
        const { masterWav } = await import('/src/mastering.ts')
        const tone = makeTrack('lead')
        Object.assign(tone, {
          wave: 'sine',
          detune: 0,
          sustain: 1,
          reverb: 0,
          delay: 0,
          drive: 0,
          volume: 0.4,
          pan: 0,
          attack: 0.001,
          release: 0.01,
        })
        const notes = times.map((t, n) => ({ start: n, id: 'k' + n, pitch: 69, duration: 0.12, velocity: 1 }))
        tone.clips = [{ id: 'keys', name: 'Pulses', notes, start: 0, duration: 16 }]
        const options = { fixed: true, bits: 32, rate: 48000 }
        const keyboard = await engine.render({ ...p, tracks: [tone] }, options)
        const data = new Float32Array(await keyboard.slice(58).arrayBuffer())
        const hits = times.map((t) => {
          const index = Math.max(0, Math.floor((t - 0.04) * 48000))
          for (let j = index; j < index + 4800; j++) if (Math.abs(data[2 * j]) > 0.001) return j / 48000 - t
          return -999
        })
        const { makeFx } = await import('/src/fx.ts')
        const echo = await engine.render(
          { ...p, tracks: [{ ...tone, fx: [makeFx('delay', { division: 6, feedback: 0 }, 1)] }] },
          options,
        )
        const taps = new Float32Array(await echo.slice(58).arrayBuffer())
        const repeats = times.slice(1).map((t) => {
          const index = Math.max(0, Math.floor((t - 0.045) * 48000))
          for (let j = index; j < index + 4800; j++) if (Math.abs(taps[2 * j]) > 0.001) return j / 48000 - t
          return -999
        })
        const source = new AudioBuffer({ sampleRate: 48000, numberOfChannels: 2, length: 8 * 48000 })
        for (let ch = 0; ch < 2; ch++) {
          const a = source.getChannelData(ch)
          for (let i = 0; i < a.length; i++) a[i] = 0.21 * Math.sin((Math.PI * 2 * 440 * i) / 48000)
        }
        const wav = await masterWav(source, { bits: 16 })
        const url = await new Promise<string>((resolve) => {
          const reader = new FileReader()
          reader.onload = () => resolve(String(reader.result))
          reader.readAsDataURL(wav)
        })
        const take = makeTrack('audio')
        Object.assign(take, { volume: 0.6, drive: 0, reverb: 0, delay: 0, pan: 0 })
        take.clips = [
          { id: 'sine', name: '440 Hz', notes: [], start: 0, duration: 16, audio: url, sourceBpm: 120 },
        ]
        const audio = await engine.render({ ...p, tracks: [take] }, options)
        const samples = new Float32Array(await audio.slice(58).arrayBuffer())
        const pitches = [0.14, 1.7, 2.4, 3.7, 5].map((at) => {
          const n = Math.floor(at * 48000)
          let count = 0,
            power = 0
          for (let j = n; j < n + 24000; j++) {
            if (samples[2 * j] < 0 && samples[2 * j + 2] >= 0) count++
            power += samples[2 * j] ** 2
          }
          return { hz: 2 * count, rms: Math.sqrt(power / 24000) }
        })
        return { hits, repeats, pitches, length: samples.length / 2, keys: data.length / 2 }
      },
      { p, times },
    )
    for (const v of test.hits) assert.ok(v >= -0.00005 && v < 0.008, JSON.stringify(test.hits))
    for (const v of test.repeats) assert.ok(v >= -0.002 && v < 0.016, JSON.stringify(test.repeats))
    for (const p of test.pitches) {
      assert.ok(p.rms > 0.01)
      close(p.hz, 440, 4)
    }
    assert.equal(test.length, Math.ceil(timing(p).seconds(16) * 48000))
    assert.equal(test.keys, test.length)
  },
)

import { localCommand } from '../src/assistant'
import { summary, execute } from '../src/cloud'
test('the music assistant maps bar instructions through meter changes without mutating undo history', () => {
  const p = blank()
  p.tracks = [makeTrack('bass'), makeTrack('drums'), makeTrack('piano')]
  const sel = { trackId: p.tracks[0].id }
  const perform = (s: string, x = p) => {
    const r = localCommand(s, x, sel, 0)
    assert.ok(r?.project, r?.message ?? s)
    return validateProject(r.project)
  }
  const a = perform(
    'switch to 6/8 at bar 3 then ramp to 160 bpm by bar 5 then set tempo to 90 at bar 7 then loop bars 3 to 6',
  )
  assert.deepEqual(
    a.tempos?.map((t) => [t.beat, t.bpm, !!t.ramp]),
    [
      [14, 160, true],
      [20, 90, false],
    ],
  )
  assert.deepEqual([a.loopStart, a.loopEnd], [8, 20])
  assert.equal(p.tempos, undefined)
  const second = perform('remove the tempo change at bar 7 then add a marker called chorus at bar 8', a)
  assert.equal(a.tempos?.length, 2)
  assert.equal(second.tempos?.length, 1)
  assert.equal(second.markers!.at(-1)!.beat, 23)
  assert.equal(summary(a, sel, 9).position, '03.03.01')
  const plan = execute(
    { answer: '', actions: [{ instrument: 'guitar', bar: 3, bars: 4, notes: [[60, 0, 0.3]] }] },
    a,
    sel,
    0,
    'test',
  )
  assert.equal(plan.project!.tracks.at(-1)!.clips[0].duration, 12)
  const mix = perform(
    'duck the bass under the drums by 70% then group tracks 2 and 3 into Rhythm then add a plate send on track 2 at 25% then apply channel EQ vocal presence on track 3',
  )
  assert.equal(mix.tracks[0].duck?.source, mix.tracks[1].id)
  assert.equal(mix.tracks[0].duck?.depth, 0.7)
  assert.equal(mix.buses?.[0].name, 'Rhythm')
  assert.equal(mix.tracks[2].output, mix.buses?.[0].id)
  assert.equal(mix.tracks[1].sends?.[0].level, 0.25)
  assert.equal(mix.tracks[2].eq?.length, 7)
  assert.ok(p.tracks.every((t) => !t.duck && !t.output && !t.sends && !t.eq))
  assert.equal(localCommand('ramp to 1000 bpm by bar 9', p, sel, 0)?.project, undefined)
})
