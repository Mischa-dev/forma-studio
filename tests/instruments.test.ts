import { strict as assert } from 'node:assert'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { test } from 'node:test'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { catalog } from '../src/instruments'

test('GM patch table, MP3 assets, and sample frames agree', () => {
  const dir = new URL('../public/instruments/', import.meta.url)
  const index = JSON.parse(readFileSync(new URL('zones.json', dir), 'utf8'))
  assert.equal(index.length, 128)
  assert.equal(catalog.length, 128)
  assert.equal(new Set(catalog.map((p) => p.family)).size, 16)
  assert.equal(new Set(catalog.map((p) => p.name)).size, 128)
  assert.match(readFileSync(new URL('LICENSE.txt', dir), 'utf8'), /Frank Wen/)
  let bytes = 0,
    count = 0
  for (const [id, patch] of catalog.entries()) {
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
    const programs = process.env.FULL_GM_TEST ? catalog.map((p) => p.program) : [0, 24, 40, 48, 73, 119, 127]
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
