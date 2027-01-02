// The compressor and limiter in real songs: new and old, played, frozen and exported.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { createServer } from 'vite'
import { chromium } from 'playwright-core'
import { startSong } from '../src/templates'

// Chosen because its template puts Parallel crush on the drums.
const pack = 'Candy Circuit'
const executablePath = process.env.CHROMIUM_PATH || '/usr/bin/chromium'
test(
  'New songs follow their dynamics settings. Older songs, freezes and exports keep their sound',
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
      args: ['--autoplay-policy=no-user-gesture-required'],
    })
    t.after(() => browser.close())
    const page = await browser.newPage()
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.addInitScript('globalThis.__name ??= (f) => f')
    await page.goto(new URL('src/model.ts', server.resolvedUrls!.local[0]).href)
    const m = await page.evaluate(async (starters) => {
      const { engine } = await import('/src/audio.ts')
      const { makeFx } = await import('/src/fx.ts')
      const { InsertChain } = await import('/src/fxGraph.ts')
      const { dynamicsReady, usesDynamics } = await import('/src/dynamics.ts')
      const { blank, makeTrack } = await import('/src/music.ts')
      const { masterWav } = await import('/src/mastering.ts')
      const { toFreeze } = await import('/src/freeze.ts')
      const { mixLatency } = await import('/src/latency.ts')
      const rate = 44100
      const old = (f: any) => {
        const { exact: _, ...rest } = f
        return rest
      }
      const db = (v: number) => 20 * Math.log10(v)
      const song = async (fn: (t: number, i: number) => number, seconds = 1.5) => {
        const data = Float32Array.from({ length: rate * seconds }, (_, i) => fn(i / rate, i))
        const wav = await masterWav(
          { sampleRate: rate, length: data.length, numberOfChannels: 1, getChannelData: () => data } as any,
          { bits: 32 },
        )
        const track = makeTrack('audio')
        Object.assign(track, { volume: 1, pan: 0, reverb: 0, delay: 0, drive: 0, cutoff: 24000 })
        const audio = await new Promise<string>((resolve) => {
          const reader = new FileReader()
          reader.onload = () => resolve(String(reader.result))
          reader.readAsDataURL(wav)
        })
        track.clips = [{ id: 'x', name: 'x', notes: [], start: 0, duration: seconds * 2, audio, sourceBpm: 120 }]
        return { ...blank(), tracks: [track], masterMode: 'clean', master: 1, bpm: 120 } as any
      }
      const render = async (p: any, options = {}) => {
        const file = await engine.render(p, { bits: 32, rate, ...options })
        const all = new Float32Array(await file.slice(58).arrayBuffer())
        return all.filter((_, i) => i % 2 === 0)
      }
      const top = (d: Float32Array, from = 0, to = d.length) => d.subarray(from, to).reduce((m, v) => Math.max(m, Math.abs(v)), 0)
      const put = (p: any, fx: any[]) => ({ ...p, tracks: p.tracks.map((t: any) => ({ ...t, fx })) })
      const apart = (a: Float32Array, b: Float32Array) => a.reduce((m, v, i) => Math.max(m, Math.abs(v - (b[i] || 0))), 0)

      // A frozen recording keeps the delay of the effects it went through.
      const print = async (p: any) => (await render(toFreeze(p, p.tracks[0]), { print: true })).subarray(mixLatency(p, rate).tracks)

      // A steady note at several levels, through each effect with no makeup.
      const curve: Record<string, number[]> = {}
      const limits: Record<string, number> = {}
      for (const level of [-40, -6]) {
        const p = await song((t) => (10 ** (level / 20) / 0.8) * Math.sin(2 * Math.PI * 300 * t))
        const plain = top(await print(p), rate, rate * 1.4)
        for (const [name, fx] of Object.entries({
          compressor: makeFx('compressor', { threshold: -18, ratio: 4, makeup: 0 }),
          parallel: makeFx('parallel', { threshold: -28, makeup: 0 }, 1),
          limiter: makeFx('limiter', { input: 0, ceiling: -9 }),
        }))
          for (const [age, f] of [['new', fx], ['old', old(fx)]] as const) {
            const out = top(await print(put(p, [f])), rate, rate * 1.4)
            ;(curve[age + ' ' + name] ??= []).push(db(out / plain))
          }
      }
      // Each sample of this sits beside a peak 3 dB higher.
      const between = await song((_, i) => (1.9 / 0.8) * Math.sin((Math.PI / 2) * i + Math.PI / 4))
      for (const [age, f] of [['new', makeFx('limiter', { input: 0, ceiling: -1 })], ['old', old(makeFx('limiter', { input: 0, ceiling: -1 }))]] as const) {
        let report: any
        await engine.render({ ...between, fx: [f] }, { bits: 24, rate, fixed: true, onReport: (r: any) => (report = r) })
        limits[age] = report.outputPeakDb
      }

      // Hits with room to recover, for the remaining checks.
      const hits = await song((t) => Math.exp(-(t % 0.25) * 14) * Math.sin(2 * Math.PI * 110 * t) * 1.1 + 0.02 * Math.sin(2 * Math.PI * 3000 * t))
      const rack = [makeFx('compressor'), makeFx('parallel'), makeFx('limiter')]
      const earlier = rack.map(old)
      const before = await print(put(hits, earlier))

      // What an older song played, wired by hand from the browser's own parts.
      const source = await print(hits)
      const ctx = new OfflineAudioContext(2, source.length + 3 * 264, rate)
      const buffer = ctx.createBuffer(1, source.length, rate)
      buffer.copyToChannel(source, 0)
      const play = ctx.createBufferSource()
      play.buffer = buffer
      play.start()
      const gain = (v: number) => new GainNode(ctx, { gain: v })
      const linear = (v: number) => 10 ** (v / 20)
      const squeeze = (threshold: number, ratio: number, attack: number, release: number, knee: number) =>
        new DynamicsCompressorNode(ctx, { threshold, ratio, attack, release, knee })
      const [c, q, l] = rack.map((f) => f.params) as any[]
      let at: AudioNode = play
        .connect(squeeze(c.threshold, c.ratio, c.attack / 1000, c.release / 1000, 7))
        .connect(gain(linear(c.makeup + 0.6 * c.threshold * (1 - 1 / c.ratio))))
      const mixed = gain(1)
      at.connect(squeeze(q.threshold, 12, q.attack / 1000, q.release / 1000, 12))
        .connect(gain(linear(q.makeup + 0.6 * q.threshold * (1 - 1 / 12))))
        .connect(gain(rack[1].mix))
        .connect(mixed)
      at.connect(new DelayNode(ctx, { delayTime: 264 / rate })).connect(gain(1 - rack[1].mix)).connect(mixed)
      const clip = new WaveShaperNode(ctx, { curve: Float32Array.from({ length: 4097 }, (_, i) => i / 2048 - 1) })
      mixed
        .connect(gain(linear(l.input)))
        .connect(squeeze(l.ceiling - 2, 20, 0.001, l.release / 1000, 1))
        .connect(gain(1 / linear(l.ceiling)))
        .connect(clip)
        .connect(gain(linear(l.ceiling)))
        .connect(ctx.destination)
      const reference = (await ctx.startRendering()).getChannelData(0).subarray(3 * 264)

      // Frozen, a track must sound as it does live, whichever version it uses.
      const freeze: Record<string, number> = {}
      for (const [age, fx] of [['new', rack], ['old', earlier]] as const) {
        const p = put(hits, fx)
        // A centered mono track is 3 dB lower on each side. The browser's own compressor made every track stereo.
        const frozen = (await print(p)).map((v) => v * (age === 'new' ? Math.SQRT1_2 : 1))
        freeze[age] = apart(await render(p), frozen)
      }

      // Played live, before and after the processor has loaded.
      const live = new AudioContext({ sampleRate: rate })
      const chain = new InsertChain(live, 'live')
      const tone = new OscillatorNode(live, { frequency: 300 })
      const meter = new AnalyserNode(live, { fftSize: 8192 })
      tone.connect(gainOf(live, 0.5)).connect(chain.input)
      chain.output.connect(meter).connect(gainOf(live, 0)).connect(live.destination)
      tone.start()
      function gainOf(c: BaseAudioContext, v: number) {
        return new GainNode(c, { gain: v })
      }
      const f = makeFx('compressor', { threshold: -18, ratio: 4, makeup: 0 })
      const level = async () => {
        await new Promise((r) => setTimeout(r, 1300))
        const d = new Float32Array(8192)
        meter.getFloatTimeDomainData(d)
        return db(top(d) / 0.5)
      }
      const atFirst = dynamicsReady(live)
      chain.set([f])
      const loaded = await level()
      chain.set([old(f)])
      const switchedBack = await level()
      chain.set([{ ...f, bypass: true }])
      const bypassed = await level()
      chain.set([f])
      const again = await level()
      chain.set([{ ...f, params: { ...f.params, threshold: -30 } }])
      const turned = await level()
      chain.dispose()
      await live.close()

      const starter = await render(starters, { fixed: true })
      return {
        curve,
        limits,
        same: apart(before, reference.subarray(0, before.length)),
        loudest: top(before),
        changed: apart(before, await print(put(hits, rack))),
        freeze,
        latency: { new: mixLatency(put(hits, rack), rate).tracks, old: mixLatency(put(hits, earlier), rate).tracks },
        live: { atFirst, loaded, switchedBack, bypassed, again, turned },
        starter: { uses: usesDynamics(starters), peak: top(starter) },
      }
    }, startSong(pack))
    t.diagnostic(JSON.stringify(m))
    assert.deepEqual(errors, [])
    const close = (a: number, b: number, by: number, what: string) => assert.ok(Math.abs(a - b) <= by, what + ': ' + a + ', not ' + b)
    close(m.curve['new compressor'][0], 0, 0.01, 'quiet, compressor')
    close(m.curve['new compressor'][1], -9, 0.15, 'loud, compressor')
    close(m.curve['new parallel'][0], 0, 0.01, 'quiet, parallel')
    close(m.curve['new parallel'][1], (-22 * 11) / 12, 0.2, 'loud, parallel')
    close(m.curve['new limiter'][0], 0, 0.01, 'quiet, limiter')
    close(m.curve['new limiter'][1], -3, 0.3, 'loud, limiter')
    assert.ok(m.limits.new <= -1 && m.limits.new > -1.5, 'ceiling: ' + m.limits.new)
    assert.ok(m.same < 1e-6, 'an older song changed by ' + m.same)
    assert.ok(m.changed > 0.01)
    assert.ok(m.freeze.new < 1e-5 && m.freeze.old < 1e-5, JSON.stringify(m.freeze))
    assert.deepEqual(m.latency, { new: 264, old: 792 })
    close(m.live.loaded, -9, 0.4, 'live')
    close(m.live.bypassed, 0, 0.1, 'bypassed')
    close(m.live.again, -9, 0.4, 'live again')
    close(m.live.turned, -18, 0.4, 'live, turned')
    assert.ok(m.live.switchedBack > m.live.loaded + 1)
    assert.ok(m.starter.uses && m.starter.peak > 0.05)
  },
)
