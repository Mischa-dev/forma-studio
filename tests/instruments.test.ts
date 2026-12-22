import { strict as assert } from 'node:assert'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { test } from 'node:test'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { catalog } from '../src/instruments'
import { blank, makeTrack } from '../src/music'
import { readProject, writeProject } from '../src/media'
import { firstStudio, gmProgram, lastProgram, richest, studioPatches } from '../src/studioPatches'
import { soundChange, soundFor } from '../src/players/band'
import { styles } from '../src/players/styles'
import type { Player } from '../src/players/model'

test('GM patch table, MP3 assets, and sample frames agree', () => {
  const dir = new URL('../public/instruments/', import.meta.url)
  const index = JSON.parse(readFileSync(new URL('zones.json', dir), 'utf8'))
  assert.equal(index.length, 128)
  assert.equal(new Set(catalog.map((p) => p.family)).size, 16)
  assert.equal(new Set(catalog.map((p) => p.name)).size, catalog.length)
  assert.match(readFileSync(new URL('LICENSE.txt', dir), 'utf8'), /Frank Wen/)
  let bytes = 0,
    count = 0
  for (const [id, patch] of catalog.slice(0, 128).entries()) {
    assert.equal(patch.program, id)
    const path = new URL(String(id).padStart(3, '0') + '.mp3', dir)
    const size = statSync(path).size
    assert.ok(size > 1024)
    bytes += size
    let end = 0
    for (const [pitch, velocity, start, length, loop, decay] of index[id].zones) {
      assert.ok(pitch >= 0 && pitch <= 127)
      assert.ok(velocity > 0 && velocity <= 127)
      assert.ok(start > end && length > 0 && start + length < index[id].length)
      assert.ok(loop >= 0 && loop < length)
      assert.ok(decay >= 0)
      end = start + length
      count++
    }
    assert.ok(end > 0)
  }
  assert.equal(count, 2002)
  assert.ok(bytes < 50 * 1024 * 1024)
})

test('Studio Instruments have real layers, takes and loops, within a sensible size', () => {
  const dir = new URL('../public/instruments/', import.meta.url)
  const index = JSON.parse(readFileSync(new URL('studio.json', dir), 'utf8'))
  assert.equal(index.length, studioPatches.length)
  assert.equal(catalog.length, lastProgram + 1)
  assert.match(readFileSync(new URL('STUDIO-CREDITS.txt', dir), 'utf8'), /CC0 1\.0/)
  // Songs store these numbers, so the order can only ever grow.
  assert.equal(catalog[128].name, 'Studio Grand Piano')
  assert.equal(catalog[152].name, 'Studio Tuba')
  let bytes = 0
  for (const [i, patch] of studioPatches.entries()) {
    const { length, zones } = index[i]
    assert.equal(catalog[firstStudio + i].name, patch.name)
    assert.ok(patch.gm >= 0 && patch.gm < 128)
    bytes += statSync(new URL(firstStudio + i + '.mp3', dir)).size
    let end = 0
    for (const [pitch, velocity, start, size, loop, decay] of zones) {
      assert.ok(pitch >= 20 && pitch <= 108 && velocity > 0 && velocity <= 127)
      assert.ok(start > end && start + size < length)
      assert.ok(loop >= 0 && loop < size && decay >= 0)
      end = start + size
    }
    if (!/Harp|Nylon/.test(patch.name))
      assert.ok(new Set(zones.map((z: number[]) => z[1])).size > 1, patch.name + ' has soft and loud layers')
  }
  assert.ok(bytes < 60 * 1024 * 1024)
})

test('Older songs keep their sounds, and exports name standard instruments', async () => {
  const player = { role: 'keys', style: 'ballad' } as const
  assert.equal(richest(0), 128)
  assert.equal(richest(73), 73)
  assert.equal(gmProgram(141), 25)
  assert.equal(gmProgram(33), 33)
  const project = blank()
  project.tracks = [
    { ...makeTrack('piano'), program: 0 },
    { ...makeTrack('guitar'), program: 141 },
  ]
  const saved = readProject(await writeProject(project).text())
  assert.deepEqual(
    saved.tracks.map((t) => t.program),
    [0, 141],
  )
  // A style with the same kind of sound leaves an older track's piano alone.
  const keys = Object.entries(styles.keys)
  const [a, b] = keys.filter(([, s]) => s.sound === 0).map(([id]) => id)
  const other = keys.find(([, s]) => s.sound === 4)![0]
  const track = { ...makeTrack('piano'), program: 0 }
  const as = (style: string) => ({ ...player, style }) as unknown as Player
  assert.deepEqual(soundChange(track, as(a), as(b)), {})
  assert.equal(soundChange(track, as(a), as(other)).program, 4)
  assert.equal(soundFor(as(a)).program, 128)
})

const executablePath = process.env.CHROMIUM_PATH || '/usr/bin/chromium'
test(
  'Web Audio plays multisamples, sustains, releases, seeks and auditions',
  {
    skip: existsSync(executablePath) ? false : 'Set CHROMIUM_PATH to run Web Audio tests',
  },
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
      headless: true,
      args: ['--autoplay-policy=no-user-gesture-required'],
    })
    t.after(() => browser.close())
    const page = await browser.newPage()
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto(new URL('src/model.ts', server.resolvedUrls!.local[0]).href)
    const programs = process.env.FULL_GM_TEST
      ? catalog.map((p) => p.program)
      : [0, 24, 40, 48, 73, 119, 127, 128, 130, 131, 140, 146, 147, 148]
    const results = await page.evaluate(async (ids) => {
      const { loadInstruments, loadInstrument, audition, stopAudition } = await import('/src/instruments.ts')
      const { voice } = await import('/src/synthesis.ts')
      const { blank } = await import('/src/music.ts')
      const project = blank()
      const track = project.tracks[0]
      Object.assign(track, { detune: 0, attack: 0.003, decay: 0.1, sustain: 1, release: 0.05 })
      const rate = 44100
      const results = []
      for (const program of ids) {
        const ctx = new OfflineAudioContext(1, rate * 2, rate)
        track.program = program
        await loadInstruments(ctx, project)
        voice(ctx.destination, track, 60, 0.8, 0, 1.75)
        const samples = (await ctx.startRendering()).getChannelData(0)
        let peak = 0
        for (const x of samples) peak = Math.max(peak, Math.abs(x))
        const silent = samples.subarray(Math.ceil(rate * 1.85)).every((x) => x === 0)
        results.push({ program, peak, silent })
      }
      const ctx = new OfflineAudioContext(2, rate * 6, rate)
      track.program = 16
      await loadInstrument(ctx, 16)
      voice(ctx.destination, track, 69, 0.9, 0, 3)
      voice(ctx.destination, track, 69, 0.25, 4, 1, 4)
      const organ = (await ctx.startRendering()).getChannelData(0)
      const levels = []
      for (const t of [2.5, 3.5, 4.5]) {
        const section = organ.subarray(t * rate, t * rate + 4000)
        levels.push(Math.sqrt(section.reduce((sum, v) => sum + v * v, 0) / section.length))
      }
      await audition(16)
      stopAudition()
      // Play an unprepared patch straight from the keyboard, then bounce a
      // different instrument to prove both engine paths resolve their assets.
      const { engine } = await import('/src/audio.ts')
      Object.assign(track, { program: 22, reverb: 0, delay: 0, drive: 0 })
      engine.noteOn(track, 67, 0.8)
      let live = 0
      for (let i = 0; i < 120 && live < 0.001; i++) {
        await new Promise((resolve) => setTimeout(resolve, 25))
        live = engine.level(track.id)
      }
      engine.noteOff(track.id, 67)
      track.program = 11
      track.clips = [
        {
          id: 'a',
          name: 'Vibes',
          start: 0,
          duration: 2,
          notes: [{ id: 'c', start: 0, pitch: 60, velocity: 0.9, duration: 1 }],
        },
      ]
      const file = await engine.render(project)
      const pcm = new Int16Array(await file.arrayBuffer(), 44)
      const bounced = pcm.some((x) => Math.abs(x) > 500)
      return { results, levels, live, bounced }
    }, programs)
    for (const { program, peak, silent } of results.results) {
      assert.ok(peak > 0.005 && peak < 1, program + ' peak ' + peak)
      assert.ok(silent, program + ' did not release')
    }
    const [held, gap, quiet] = results.levels
    assert.ok(held > 0.01 && gap === 0 && quiet > 0 && quiet < held)
    assert.ok(results.live > 0.001, 'Live keyboard failed')
    assert.ok(results.bounced, 'Offline instrument WAV was silent')
    assert.deepEqual(errors, [])
  },
)
