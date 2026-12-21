import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { projectDelta, applyDelta } from '../src/delta'
import { blank, makeTrack } from '../src/music'
import { type SampleSource, type Project, type Track } from '../src/model'
import { readProject, writeProject } from '../src/media'
import { defaultPad, patchPad, readPad } from '../src/drumVoice'
import { kitProject, presets, soundList } from '../src/kits'
import { validateProject } from '../src/validate'
import { encodePacket, decodePacket } from '../src/syncPacket'
import { readFileSync, existsSync } from 'node:fs'
import { createServer } from 'vite'
import { chromium } from 'playwright-core'

const sample: SampleSource = {
  name: 'Clap',
  audio: 'data:audio/wav;base64,YWJj',
  peaks: [0, 0.2, 1, 0.3],
  offset: 0,
  length: 1,
}
function kit(): Project {
  const t = makeTrack('drums')
  t.pads = [
    { ...defaultPad(36), sample },
    { ...defaultPad(38), sample },
  ]
  return { ...blank(), tracks: [t, makeTrack('lead')] }
}
test('a kit file, local song, and multiplayer packet share duplicate samples', async () => {
  const p = kit()
  const kitText = await kitProject(p.tracks[0]).text()
  assert.equal(readProject(kitText).tracks.length, 1)
  const file = await writeProject(p).text()
  assert.equal(file.split(sample.audio).length, 2)
  assert.deepEqual(readProject(file), validateProject(p))
  const packet = encodePacket(p)
  assert.equal(packet.split(sample.audio).length, 2)
  assert.equal(decodePacket(packet).tracks[0].pads[1].sample.audio, sample.audio)
  assert.doesNotThrow(() => validateProject(p, sample.audio.length))
  assert.throws(() => validateProject(p, sample.audio.length - 1))
  const pad = p.tracks[0].pads![0]
  pad.sample = { ...sample, audio: 'https://example.invalid/s.wav' }
  assert.throws(() => validateProject(p))
  pad.sample = sample
  pad.to = 0
  assert.throws(() => validateProject(p))
})
test('two musicians adjust different pads and knobs concurrently without resending samples', () => {
  const a = kit()
  const update = (p: Project, row: number, changes: Parameters<typeof patchPad>[2]): Project => ({
    ...p,
    tracks: p.tracks.map((t, i) => (i ? t : { ...t, ...patchPad(t, row, changes) })),
  })
  const mine = update(a, 36, { tune: 4 }),
    theirs = update(update(a, 38, { pan: 0.4 }), 36, { level: 0.2 })
  const change = projectDelta(a, mine)
  assert.ok(!JSON.stringify(change).includes('audio'))
  const merged = validateProject(applyDelta(theirs, change))
  assert.equal(readPad(merged.tracks[0], 36).tune, 4)
  assert.equal(readPad(merged.tracks[0], 36).level, 0.2)
  assert.equal(readPad(merged.tracks[0], 38).pan, 0.4)
  const undo = applyDelta(merged, projectDelta(mine, a))
  assert.deepEqual(undo, validateProject(theirs))
})
test('each built-in sample kit uses available licensed content with distinct hat articulations', () => {
  const bank = JSON.parse(readFileSync('public/sounds/catalog.json', 'utf8'))
  for (const name of presets.slice(1)) {
    const list = soundList(bank, name)
    assert.equal(list.length, 22, name)
    const hats = [42, 44, 46].map((n) => list.find((x) => x.row === n)!.sample)
    assert.equal(new Set(hats.map((x) => x.id)).size, 3, name)
    assert.match(hats[1].name, /pedal/i)
    assert.match(hats[2].name, /open/i)
    if (name.startsWith('Fluid ')) {
      for (const hit of list) assert.equal(hit.sample.license, 'MIT')
      assert.match(list.find((x) => x.row === 53)!.sample.name, /Ride bell/)
      assert.match(list.find((x) => x.row === 43)!.sample.name, /High floor tom/)
    }
    for (const { row, sample } of list) {
      assert.ok(sample.credit && sample.license && existsSync('public' + sample.url), sample.name)
      if (row === 42) assert.ok(!/open/i.test(sample.name), name)
    }
  }
})
const executablePath = process.env.CHROMIUM_PATH || '/usr/bin/chromium'
test(
  'pad samples render pitch, stereo placement and out-of-order choke groups in actual PCM',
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
    const result = await page.evaluate(async () => {
      const { engine } = await import('/src/audio.ts')
      const { blank, makeTrack } = await import('/src/music.ts')
      const { masterWav } = await import('/src/mastering.ts')
      const { defaultPad } = await import('/src/drumVoice.ts')
      const rate = 48000
      const buf = new AudioBuffer({ sampleRate: rate, length: rate * 2, numberOfChannels: 2 })
      for (let ch = 0; ch < 2; ch++)
        for (let i = 0; i < buf.length; i++)
          buf.getChannelData(ch)[i] = 0.15 * Math.sin((2 * Math.PI * 220 * i) / rate)
      const blob = await masterWav(buf, { bits: 16 })
      const audio = await new Promise<string>((resolve) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.readAsDataURL(blob)
      })
      const sample = { audio, name: 'Test', length: 2, offset: 0, peaks: [1] }
      const t = makeTrack('drums')
      Object.assign(t, {
        drive: 0,
        volume: 0.7,
        pan: 0,
        reverb: 0,
        delay: 0,
        detune: 0,
        pads: [
          { ...defaultPad(46), sample, tune: 12, pan: -1, choke: 1 },
          { ...defaultPad(42), sample, tune: 0, pan: 1, choke: 1 },
          { ...defaultPad(36), sample, mute: true },
        ],
      })
      t.clips = [
        {
          id: 'c',
          name: 'c',
          start: 0,
          duration: 4,
          notes: [
            [42, 1],
            [36, 1.3],
            [46, 0],
          ].map(([pitch, start], i) => ({ pitch, id: 'p' + i, velocity: 0.8, start, duration: 0.25 })),
        },
      ]
      const wav = await engine.render(
        { ...blank(), tracks: [t], masterMode: 'clean', master: 0.65, bpm: 120, loopEnd: 4 },
        { fixed: true, rate, bits: 32 },
      )
      const data = new Float32Array(await wav.slice(58).arrayBuffer())
      return [0, 0.5].map((at) =>
        [0, 1].map((ch) => {
          let n = 0,
            energy = 0
          for (let i = (at + 0.1) * rate; i < (at + 0.4) * rate; i++) {
            const p = i * 2 + ch
            if (data[p] <= 0 && data[p + 2] > 0) n++
            energy += data[p] ** 2
          }
          return { energy, hz: n / 0.3 }
        }),
      )
    })
    const reason = JSON.stringify(result)
    assert.ok(result[0][0].energy > 10 && result[1][1].energy > 10, reason)
    assert.ok(result[0][1].energy < 0.001 && result[1][0].energy < 0.001, reason)
    assert.ok(Math.abs(result[0][0].hz - 440) < 4 && Math.abs(result[1][1].hz - 220) < 4, reason)
  },
)
import { bundledKit, chooseHit, hitVariants, layeredKits, standardKit } from '../src/percussion'
import { kitGroups } from '../src/kits'
import { drums } from '../src/rhythm'
test('layered kits ship every take, answer to velocity and stay small in a project', () => {
  assert.equal(makeTrack('drums').instrument, 'drums')
  assert.equal(standardKit, layeredKits[0])
  for (const name of layeredKits) {
    const { pads } = bundledKit(name)
    assert.deepEqual(new Set(pads.map((p) => p.id)), new Set(Object.keys(drums)), name)
    const track = { ...makeTrack('drums'), pads, kitName: name }
    assert.doesNotThrow(() => validateProject({ ...blank(), tracks: [track] }))
    assert.ok(JSON.stringify(pads).length < 16000, name)
    for (const { sample, level } of pads) {
      assert.ok(level >= 0.12 && level <= 1.25)
      assert.ok(sample.peaks.length === 48 && Math.max(...sample.peaks) > 0.4, name)
      for (const take of hitVariants(sample.audio)?.flat() || [sample]) {
        assert.ok(existsSync('public' + take.audio), take.audio)
        assert.ok(take.length > 0 && take.length < 4)
      }
    }
  }
  const kick = bundledKit('Big Studio').pads.find((p) => p.id === '36')!.sample.audio
  const pick = (velocity: number, turn: number) => chooseHit(kick, velocity, turn)!.audio
  assert.equal(new Set([0.2, 0.6, 1].map((v) => pick(v, 0))).size, 3)
  assert.notEqual(pick(1, 0), pick(1, 1))
  assert.equal(pick(1, 0), pick(1, 2))
  assert.equal(pick(1, 0), kick)
  assert.equal(chooseHit('/sounds/unknown.mp3', 1, 0), undefined)
  const listed = kitGroups.flatMap((g) => [...g.kits])
  assert.deepEqual([...listed].sort(), [...presets].sort())
})
