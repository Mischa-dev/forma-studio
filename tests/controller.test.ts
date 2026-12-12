import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { makeTrack, blank } from '../src/music'
import { exportMidi, importMidi, connectMidi } from '../src/media'
import {
  type Performance,
  Controller,
  capture,
  recorded,
  resolveControl,
  moveControl,
  loadRig,
  standard,
  type Binding,
  type Travel,
} from '../src/controller'
import { makeFx } from '../src/fx'
import { validateProject } from '../src/validate'
import { existsSync } from 'node:fs'
import { createServer } from 'vite'
import { chromium } from 'playwright-core'

test('MIDI messages respect input and channel, learn CC once, pass pitch and leave sustain reserved', async (t) => {
  const port = Object.assign(new EventTarget(), { name: 'Test', id: 'dev', state: 'connected' })
  const access = Object.assign(new EventTarget(), { inputs: new Map([['dev', port]]) })
  t.mock.method(Object.assign(navigator, { requestMIDIAccess: async () => access }), 'requestMIDIAccess')
  t.after(() => {
    Reflect.deleteProperty(navigator, 'requestMIDIAccess')
  })
  const rig = new Controller('test')
  const notes: number[] = [],
    change: number[] = []
  const off = await connectMidi(
    (n, v) => notes.push(v ? n : -n),
    () => {},
    rig,
  )
  const play = (...bytes: number[]) =>
    port.dispatchEvent(Object.assign(new Event('midimessage'), { data: new Uint8Array(bytes) }))
  rig.onInput = ({ raw }) => {
    change.push(raw)
  }
  rig.configure({ channel: 5 })
  rig.learn(standard('pan'))
  play(0x93, 60, 127)
  play(0x94, 62, 110)
  play(0xb4, 64, 127)
  play(0x84, 62, 0)
  play(0xb4, 64, 0)
  play(0xb3, 74, 1)
  play(0xb4, 74, 2)
  assert.equal(rig.rig.maps[0].cc, 74)
  play(0xb4, 74, 100)
  play(0xe4, 0, 64)
  play(0xb4, 11, 32)
  assert.deepEqual(change, [100, 8192])
  assert.deepEqual(notes, [62, -62])
  assert.deepEqual(loadRig(JSON.stringify(rig.rig)), rig.rig)
  off()
  play(0xb4, 74, 50)
  assert.equal(change.length, 2)
})
test('Absolute, pickup, relative and button motions are reversible and bounded', () => {
  let state: Travel = {}
  const b: Binding = { ...standard('pan'), mode: 'Pickup' }
  assert.equal(moveControl(b, 1, 0.5, state), undefined)
  assert.equal(moveControl(b, 70, 0.5, state), 70 / 127)
  assert.equal(moveControl(b, 110, 70 / 127, state), 110 / 127)
  assert.equal(moveControl(b, 100, 0.2, state), undefined)
  assert.equal(moveControl({ ...b, mode: 'Relative' }, 127, 0.25, {}), 0.24)
  assert.equal(moveControl({ ...b, mode: 'Relative' }, 3, 0.99, {}), 1)
  assert.equal(moveControl({ ...b, mode: 'Relative', inverse: true }, 3, 0.01, {}), 0)
  state = {}
  const button = standard('play')
  assert.deepEqual(
    [127, 127, 0, 127, 10].map((raw) => moveControl(button, raw, 0, state)),
    [1, undefined, undefined, 1, undefined],
  )
  const p = blank(),
    t = makeTrack('guitar')
  t.fx = [makeFx('delay')]
  const control = resolveControl({ ...standard('insert'), param: 'division' }, p, t)
  assert.ok(Number.isInteger(control.edit(0.67).fx?.[0].params.division))
  assert.equal(resolveControl(standard('cutoff'), p, t).edit(1).cutoff, 24000)
})
test('MIDI automation punch maintains the previous curve at its boundaries and round-trips the wheel', async () => {
  const p = blank(),
    t = makeTrack('lead')
  t.clips = [
    {
      id: 'clip',
      name: 'Test',
      start: 0,
      duration: 8,
      notes: [{ id: 'note', pitch: 69, start: 0, duration: 5, velocity: 0.7 }],
    },
  ]
  t.curves = {
    pan: [
      { beat: 0, value: 0.1 },
      { beat: 8, value: 0.9 },
    ],
  }
  const moves: Performance = new Map()
  capture(moves, 'pan', 2, 0.8)
  capture(moves, 'pan', 2.001, 0.81)
  assert.equal(moves.get('pan')!.length, 1)
  capture(moves, 'pan', 3, 0.4)
  capture(moves, 'bend', 2, 0.5)
  capture(moves, 'bend', 3, 0.75)
  capture(moves, 'bend', 3.8, 0)
  const track = recorded(t, moves, 2, 4)
  assert.equal(track.curves?.pan?.at(-1)?.value, 0.9)
  assert.equal(track.curves?.pan?.at(-2)?.value, 0.5)
  const doc = validateProject({ ...p, tracks: [track] })
  const check = (await importMidi(exportMidi(doc))).tracks[0]
  const events = check.curves!.bend!
  assert.equal(events.find((b) => b.beat === 3)?.value, 0.75)
  assert.equal(events.find((b) => b.beat === 3.8)?.value, 0)
})
const executablePath = process.env.CHROMIUM_PATH || '/usr/bin/chromium'
test(
  'pitch wheel automation moves a rendered A4 through a whole tone and back',
  { skip: existsSync(executablePath) ? false : 'Set CHROMIUM_PATH' },
  async (t) => {
    const server = await createServer({
      configFile: false,
      logLevel: 'error',
      optimizeDeps: { noDiscovery: true },
      server: { host: '127.0.0.1', port: 0, watch: null, hmr: false },
    })
    t.after(() => server.close())
    await server.listen()
    const browser = await chromium.launch({ executablePath })
    t.after(() => browser.close())
    const page = await browser.newPage()
    await page.goto(new URL('src/model.ts', server.resolvedUrls!.local[0]).href)
    await page.addScriptTag({ content: 'globalThis.__name=v=>v' })
    const measured = await page.evaluate(async () => {
      const { engine } = await import('/src/audio.ts')
      const { blank, makeTrack } = await import('/src/music.ts')
      const t = makeTrack('lead')
      Object.assign(t, {
        wave: 'sine',
        drive: 0,
        volume: 0.5,
        pan: 0,
        reverb: 0,
        delay: 0,
        attack: 0.003,
        detune: 0,
        sustain: 1,
        release: 0.02,
      })
      t.clips = [
        {
          id: 'c',
          start: 0,
          duration: 8,
          notes: [{ id: 'a', pitch: 69, velocity: 0.8, start: 0, duration: 8 }],
        },
      ]
      t.curves = {
        bend: [
          { beat: 0, value: 0.5 },
          { beat: 1.9, value: 0.5 },
          { beat: 2, value: 1 },
          { beat: 3.9, value: 1 },
          { beat: 4, value: 0 },
          { beat: 5.9, value: 0 },
          { beat: 6, value: 0.5 },
        ],
      }
      const wav = await engine.render(
        { ...blank(), tracks: [t], masterMode: 'clean', master: 0.65, bpm: 120, loopEnd: 8 },
        { fixed: true, rate: 48000, bits: 32 },
      )
      const data = new Float32Array(await wav.slice(58).arrayBuffer())
      return [0, 1, 2, 3].map((at) => {
        let n = 0
        for (let i = (at + 0.25) * 48000; i < (at + 0.75) * 48000; i++)
          if (data[2 * i] <= 0 && data[2 * i + 2] > 0) n++
        return n * 2
      })
    })
    for (const [n, hz] of [440, 493.88, 392, 440].entries())
      assert.ok(Math.abs(measured[n] - hz) < 3, JSON.stringify(measured))
  },
)
test('a late knob movement leaves earlier automation intact, latches and returns', async () => {
  const { valueAt } = await import('../src/automation')
  const t = makeTrack('guitar')
  t.curves = {
    pan: [
      { beat: 0, value: 0.1 },
      { beat: 2, value: 0.3 },
      { beat: 8, value: 0.9 },
    ],
  }
  const moves: Performance = new Map()
  capture(moves, 'pan', 5, 0.99)
  const pan = recorded(t, moves, 1, 7).curves!.pan!
  for (const beat of [0, 1, 2, 3, 4, 4.99, 7, 7.25, 8]) {
    assert.ok(Math.abs(valueAt(pan, beat) - valueAt(t.curves.pan!, beat)) < 1e-9)
  }
  assert.equal(valueAt(pan, 6), 0.99)
})
