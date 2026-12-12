import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { demo } from '../src/music'
import { type Project, type Scene, type Track } from '../src/model'
import { meter, timing } from '../src/conductor'
import { validateProject } from '../src/validate'
import { readProject, writeProject } from '../src/media'
import { applyDelta, projectDelta } from '../src/delta'
import {
  sceneList,
  scene,
  launchTime,
  playCue,
  liveAt,
  liveProject,
  captureSet,
  withSlot,
  barCount,
  fromMix,
} from '../src/scenes'
import { sourceMap } from '../src/tempoEdits'
import { orderedPoints, valueAt } from '../src/automation'
import { loopProject } from '../src/range'
const near = (actual: number, expected: number, tol = 0.000001) =>
  assert.ok(Math.abs(actual - expected) < tol, actual + ' vs ' + expected)
function song() {
  const p = demo()
  const [lead, vocal, bass, drums] = p.tracks
  const [a, b, c] = sceneList(p)
  const intro: Scene = { ...a, name: 'Opening', bars: 2, follow: 'next' }
  const chorus: Scene = {
    ...withSlot(withSlot(b, { id: drums.id, mode: 'hold' }), {
      id: bass.id,
      clip: bass.clips[0].id,
      mode: 'once',
    }),
    name: 'Drop',
    bars: 4,
    follow: 'jump',
    target: c.id,
  }
  const bridge: Scene = { ...c, name: 'Bridge', bars: 1, follow: 'stop' }
  return validateProject({ ...p, scenes: [intro, chorus, bridge] }) as Project & { scenes: Scene[] }
}
test('Named scenes round-trip, retain references after timeline edits and merge cell changes independently', async () => {
  const p = song()
  const copy = readProject(await writeProject(p).text())
  assert.deepEqual(copy.scenes, p.scenes)
  const [t, u] = p.tracks
  const expected = scene(p, 0)[t.id]
  const reordered = {
    ...p,
    tracks: [{ ...t, clips: t.clips.map((c) => ({ ...c, start: 200 - c.start })) }, u],
  }
  assert.deepEqual(scene(reordered, 0)[t.id], expected)
  const first = {
    ...p,
    scenes: p.scenes.map((s, i) => (i ? s : withSlot(s, { id: t.id, clip: t.clips[1].id }))),
  }
  const second = {
    ...p,
    scenes: p.scenes.map((s, i) => (i ? s : withSlot({ ...s, name: 'A' }, { id: u.id, mode: 'hold' }))),
  }
  const result = validateProject(applyDelta(first, projectDelta(p, second)))
  assert.equal(scene(result, 0)[t.id].clip, t.clips[1].id)
  assert.equal(scene(result, 0)[u.id], undefined)
  assert.equal(result.scenes![0].name, 'A')
  assert.throws(() => validateProject({ ...p, scenes: [{ ...p.scenes[0], bars: 0 }] }))
  assert.throws(() => validateProject({ ...p, scenes: [p.scenes[0], p.scenes[0]] }))
})
test('Timing follows the active meter, including short bars, and advances a full chain with hold, stop and one-shot cells', () => {
  const p = song()
  p.meters = [
    { id: 'v', beat: 4, beats: 7, unit: 8 },
    { id: 'x', beat: 10, beats: 3, unit: 4 },
  ]
  near(launchTime(p, 4.14, 'Beat'), 4.5)
  near(launchTime(p, 4.14, 'Bar'), 7.5)
  near(launchTime(p, 7.91, '2 bars'), 13)
  near(launchTime(p, 1, '4 bars'), 13)
  const list = playCue(p, [], scene(p, 0), 0, true, p.scenes[0])
  assert.deepEqual(
    list.map((c) => c.at),
    [0, 7.5, 19, 22],
  )
  const [lead, vocal, bass, drums] = p.tracks
  assert.equal(liveAt(p, list, 8)[drums.id].at, 0)
  assert.equal(liveAt(p, list, 8)[bass.id].once, true)
  assert.equal(liveAt(p, list, 17)[bass.id], undefined)
  assert.equal(Object.keys(liveAt(p, list, 23)).length, 0)
  const repeat = playCue(
    { ...p, scenes: [{ ...p.scenes[0], follow: 'first', bars: 1 }] },
    [],
    scene(p, 0),
    0,
    true,
    { ...p.scenes[0], follow: 'first', bars: 1 },
  )
  assert.equal(repeat.length, barCount)
  const mix = playCue(p, list, { [lead.id]: scene(p, 2)[lead.id] }, 4, false)
  assert.equal(liveAt(p, mix, 6)[lead.id].clip, lead.clips[2].id)
  assert.equal(liveAt(p, mix, 8)[lead.id].clip, lead.clips[1].id)
  const custom = playCue(p, mix, { [vocal.id]: { at: 0, clip: '' } }, 4, false)
  assert.equal(liveAt(p, custom, 6)[vocal.id], undefined)
  assert.equal(fromMix(liveAt(p, custom, 6)).find((x) => x.id === lead.id)?.clip, lead.clips[2].id)
  const original = liveProject(p, list)
  const modified = liveProject(p, custom)
  assert.equal(modified.tracks[2].clips, original.tracks[2].clips)
  assert.notEqual(modified.tracks[0].clips, original.tracks[0].clips)
})
test('Trim a live performance with tempo and meter changes, a reversed source and a final gain fade', () => {
  const p = song()
  const [lead, t] = p.tracks
  t.automation = [
    { beat: 0, value: 0.1 },
    { beat: 500, value: 0.9 },
  ]
  t.curves = { pan: [{ beat: 0, value: 0.25 }] }
  t.clips[0] = {
    ...t.clips[0],
    duration: 16,
    reverse: true,
    offset: 0.8,
    sourceBpm: 100,
    sourceTempos: [{ id: 'z', beat: 12, bpm: 125, ramp: true }],
  }
  p.tempos = [
    { id: 'x', beat: 10, bpm: 84, ramp: true },
    { id: 'y', beat: 42, bpm: 160, ramp: true },
  ]
  p.meters = [{ id: 'u', beat: 8, beats: 5, unit: 8 }]
  const list = playCue(p, [], scene(p, 0), 0, true, p.scenes[0])
  const from = 4,
    to = 18
  const printed = validateProject(captureSet(p, list, { from, to, conductor: true, markers: true }))
  const offset = printed.loopStart
  const b = loopProject(printed)
  assert.equal(b.loopEnd, to - from)
  const grid = meter(p)
  near(grid.floor(offset), offset)
  for (let i = 0; i < to - from; i += 0.1) {
    near(timing(p).span(from, from + i), timing(b).seconds(i))
    near(timing(p).span(from, from + i), timing(printed).span(offset, offset + i))
  }
  near(timing(p).span(0, offset), timing(printed).span(0, offset))
  assert.equal(meter(b).at(5).beats, 5)
  assert.deepEqual(
    b.markers?.map((m) => [m.name, m.beat]),
    [
      ['Opening', 0],
      ['Drop', 4],
    ],
  )
  const clip = b.tracks[1].clips[0]
  near(clip.duration, 4)
  near(clip.offset!, t.clips[0].offset! + sourceMap(t.clips[0], p.bpm).seconds(8))
  near(valueAt(orderedPoints(b.tracks[1].automation!), 1), 1)
  near(valueAt(orderedPoints(b.tracks[1].curves!.pan!), 1), (t.pan + 1) / 2)
  near(valueAt(orderedPoints(printed.tracks[1].automation!), 4), valueAt(t.automation!, 4))
  assert.equal(lead.clips.length, 3)
})

import { existsSync } from 'node:fs'
import { createServer } from 'vite'
import { chromium } from 'playwright-core'
const executablePath = process.env.CHROMIUM_PATH || '/usr/bin/chromium'
test(
  'Queuing a new Live scene leaves a sustained voice in place until the audio-clock boundary',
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
      const { engine } = await import('/src/audio.ts')
      const { blank } = await import('/src/music.ts')
      const { scene, playCue, liveProject } = await import('/src/scenes.ts')
      const p = blank(),
        track = p.tracks[0]
      Object.assign(track, {
        wave: 'sine',
        attack: 0.005,
        sustain: 1,
        release: 0.1,
        detune: 0,
        drive: 0,
        reverb: 0,
        delay: 0,
      })
      track.clips = [69, 81, 57].map((pitch, i) => ({
        id: 'r' + i,
        name: 'Phrase',
        duration: 12,
        start: i * 12,
        notes: [{ id: 'n', pitch, velocity: 0.8, start: 0, duration: 12 }],
      }))
      const a = playCue(p, [], scene(p, 0), 0)
      const initial = liveProject(p, a)
      await engine.ready(initial)
      engine.play(initial, 0, false, false)
      const channel = engine.mixer.channels.get(track.id)
      const original = channel.sequence
      const first = playCue(p, a, scene(p, 2), 2)
      engine.update(liveProject(p, first), false, false)
      const stable = channel.sequence === original
      const until = async (beat: number) => {
        for (let i = 0; engine.position() < beat; i++) {
          if (i > 250) throw Error('Audio clock did not advance')
          await new Promise((r) => setTimeout(r, 12))
        }
      }
      const node = channel.monitor.node
      node.fftSize = 4096
      node.smoothingTimeConstant = 0
      function pitch() {
        const row = new Float32Array(node.frequencyBinCount)
        node.getFloatFrequencyData(row)
        return (row.indexOf(Math.max(...row)) * node.context.sampleRate) / node.fftSize
      }
      await until(0.5)
      const firstHz = pitch()
      const second = playCue(p, first, scene(p, 1), 2)
      engine.update(liveProject(p, second), false, false)
      const preserved = original.gain.value
      await until(2.5)
      const secondHz = pitch(),
        retired = original.gain.value
      const at = engine.position() + 0.25
      const third = playCue(p, second, scene(p, 2), at)
      const obsolete = channel.sequence
      engine.update(liveProject(p, third), false, false)
      const before = obsolete.gain.value
      await until(at + 0.6)
      const thirdHz = pitch()
      engine.stop()
      return { stable, preserved, before, retired, firstHz, secondHz, thirdHz }
    })
    assert.equal(result.stable, true)
    near(result.preserved, 1)
    near(result.retired, 0)
    near(result.before, 1)
    near(result.firstHz, 440, 14)
    near(result.secondHz, 880, 14)
    near(result.thirdHz, 220, 14)
  },
)
