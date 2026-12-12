import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { existsSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { fxCatalog, fxPresets, fxTypes, makeFx, makeFxPreset, fxTail } from '../src/fx'
import { fxSchema } from '../src/fxSchema'
import { blank } from '../src/music'
import { validateProject } from '../src/validate'

test('Insert data is bounded, deterministic aside from IDs, and optional on legacy sessions', () => {
  const project = blank()
  assert.deepEqual(validateProject(project), project)
  for (const type of fxTypes) {
    const f = makeFx(type)
    assert.deepEqual(fxSchema.parse(f), f)
    assert.ok(Number.isFinite(fxTail([f])))
    assert.equal(fxTail([{ ...f, bypass: true }]), 0)
    const key = Object.keys(f.params)[0]
    assert.throws(() =>
      fxSchema.parse({ ...f, params: { ...f.params, [key]: fxCatalog[type].params[key].max + 1 } }),
    )
  }
  for (const preset of fxPresets) {
    const list = makeFxPreset(preset.id)
    project.fx = list
    project.tracks[0].fx = makeFxPreset(preset.id)
    assert.deepEqual(validateProject(project), project)
    assert.notEqual(project.fx[0].id, project.tracks[0].fx[0].id)
  }
  assert.equal(makeFx('pitch', { pitch: 23 }).params.pitch, 12)
  assert.throws(() => fxSchema.parse({ ...makeFx('pitch'), params: {} }))
  assert.throws(() => fxSchema.parse({ ...makeFx('stutter'), mix: 2 }))
  assert.throws(() => fxSchema.parse({ ...makeFx('delay'), type: 'constructor' }))
  project.fx = Array.from({ length: 17 }, () => makeFx('eq'))
  assert.throws(() => validateProject(project), /fx/)
})

const executablePath = process.env.CHROMIUM_PATH || '/usr/bin/chromium'
test(
  'Every insert processes stereo audio. Bypass, order, tails, live parameter updates and cleanup work',
  { skip: existsSync(executablePath) ? false : 'Set CHROMIUM_PATH to exercise Web Audio inserts' },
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
    const measured = await page.evaluate(async () => {
      const { fxTypes, makeFx } = await import('/src/fx.ts')
      const { InsertChain, fxMonitor } = await import('/src/fxGraph.ts')
      const bypass = fxTypes.map((type) => ({ ...makeFx(type), bypass: true }))
      const pair = [makeFx('filter'), makeFx('wavefold')]
      // Eighth-note groups leave room to measure repeats after the short test signal.
      const groups = [
        ...fxTypes.map((t) => [makeFx(t, t === 'stutter' ? { division: 4 } : {})]),
        bypass,
        pair,
        [...pair].reverse(),
      ]
      const results = []
      for (const list of groups) {
        const ctx = new OfflineAudioContext(2, 44100, 44100)
        const chain = new InsertChain(ctx, 'track')
        chain.set(list, 144)
        chain.sync(0, 0)
        const src = ctx.createBufferSource()
        src.buffer = ctx.createBuffer(1, 18000, 44100)
        const data = src.buffer.getChannelData(0)
        let seed = 19
        for (let i = 0; i < data.length; i++) {
          seed = (Math.imul(seed, 1664525) + 1013904223) | 0
          data[i] =
            (0.24 * Math.sin((2 * Math.PI * i * 220) / 44100) + (0.12 * seed) / 2147483648) *
            (0.3 + 0.7 * ((i % 4100) / 4100))
        }
        src.connect(chain.input)
        chain.output.connect(ctx.destination)
        src.start()
        const output = await ctx.startRendering()
        let delta = 0,
          energy = 0,
          peak = 0,
          tail = 0
        for (let ch = 0; ch < 2; ch++) {
          const samples = output.getChannelData(ch)
          for (let i = 0; i < samples.length; i++) {
            peak = Math.max(peak, Math.abs(samples[i]))
            delta += Math.abs(samples[i] - (data[i] || 0))
            energy += samples[i] ** 2
            if (i > 21000) tail += samples[i] ** 2
          }
        }
        results.push({ delta, energy, peak, tail })
        chain.dispose()
      }
      const ctx = new AudioContext()
      const chain = new InsertChain(ctx, 'live')
      chain.output.connect(ctx.destination)
      for (const type of fxTypes) {
        const f = makeFx(type)
        chain.set([f], 120)
        chain.sync(3, ctx.currentTime)
        chain.set([{ ...f, bypass: true, mix: 0 }], 95)
        chain.set([{ ...f, mix: 0.73 }], 150)
        if (!fxMonitor('live', f.id)) throw new Error('Missing analyser')
      }
      chain.dispose()
      await new Promise((resolve) => setTimeout(resolve, 140))
      await ctx.close()
      return results
    })
    assert.deepEqual(errors, [])
    const reverse = measured.pop(),
      forward = measured.pop(),
      bypass = measured.pop()
    assert.equal(bypass.delta, 0)
    assert.notEqual(reverse.energy, forward.energy)
    fxTypes.forEach((type, i) => {
      const r = measured[i]
      assert.ok(r.peak > 0.001 && r.peak < 4 && r.energy > 0 && r.delta > 0.01, type)
      if (
        ['reverb', 'plate', 'reverse', 'shimmer', 'delay', 'pingpong', 'slapback', 'stutter'].includes(type)
      ) {
        assert.ok(r.tail > 0, type)
      }
    })
  },
)
