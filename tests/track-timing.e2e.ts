// Tracks must stay in time with each other whatever effects are on them.
import { build } from 'esbuild'
import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { worklets } from './worklet-plugin'

const bundle = await build({
  stdin: {
    contents: `export { Mixer } from './src/mixer'
      export { mixLatency } from './src/latency'
      export { makeFx } from './src/fx'
      export { prepareDynamics } from './src/dynamics'
      export { timing } from './src/conductor'
      export { createBus } from './src/routing'
      export { blank, makeTrack } from './src/music'`,
    resolveDir: process.cwd(),
    loader: 'ts',
  },
  plugins: [worklets],
  bundle: true,
  write: false,
  format: 'iife',
  globalName: 'forma',
  target: 'es2022',
})
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
try {
  const page = await browser.newPage()
  await page.addInitScript('globalThis.__name = (f) => f')
  await page.goto(process.env.STUDIO_URL || 'http://127.0.0.1:34678')
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  const measured = await page.evaluate(async () => {
    const { Mixer, mixLatency, prepareDynamics, makeFx, createBus, blank, makeTrack, timing } =
      (globalThis as any).forma ?? (0, eval)('forma')
    const rate = 44100
    const burst = new Float32Array(rate / 2)
    let seed = 7
    for (let i = 4410; i < 13230; i++)
      burst[i] = ((seed = (Math.imul(seed, 1664525) + 1013904223) | 0) / 2147483648) * 0.03
    // Where the burst comes out: the lag at which it matches best.
    const lag = (out: Float32Array) => {
      let best = 0,
        at = 0
      for (let k = -100; k < 3000; k++) {
        let sum = 0
        for (let i = 4410; i < 13230; i++) sum += burst[i] * (out[i + k] || 0)
        if (Math.abs(sum) > best) {
          best = Math.abs(sum)
          at = k
        }
      }
      return at
    }
    const run = async (name: string, change: (p: any, left: any, right: any) => void) => {
      const p = { ...blank(), masterMode: 'clean', master: 1 }
      const [left, right] = [-1, 1].map((pan) => ({
        ...makeTrack('audio'),
        id: 'side' + pan,
        pan,
        volume: 1,
        reverb: 0,
        delay: 0,
        drive: 0,
        cutoff: 20000,
      }))
      p.tracks = [left, right]
      change(p, left, right)
      const ctx = new OfflineAudioContext(2, rate, rate)
      await prepareDynamics(ctx)
      const mixer = new Mixer(ctx)
      mixer.set(p)
      const buffer = ctx.createBuffer(1, burst.length, rate)
      buffer.copyToChannel(burst, 0)
      for (const t of p.tracks) {
        const src = ctx.createBufferSource()
        src.buffer = buffer
        src.connect(mixer.channels.get(t.id).sequence)
        src.start()
      }
      const out = await ctx.startRendering()
      const { tracks, buses, master } = mixLatency(p, rate)
      return {
        name,
        left: lag(out.getChannelData(0)),
        right: lag(out.getChannelData(1)),
        promised: tracks + buses + master,
      }
    }
    const older = ({ exact: _, ...fx }: any) => fx
    const limiter = () => [makeFx('limiter', {}, 1)]
    const group = (p: any, t: any) => {
      const bus = { ...createBus(p, 'group'), fx: limiter() }
      p.buses = [bus]
      t.output = bus.id
    }
    // A note played by hand on a plain track, beside one with a pitch effect.
    const hand = async () => {
      const p = { ...blank(), masterMode: 'clean', master: 1 }
      const plain = { ...makeTrack('piano'), id: 'hand', volume: 1, reverb: 0, delay: 0, drive: 0, cutoff: 20000 }
      p.tracks = [plain, { ...makeTrack('piano'), id: 'slow', fx: [makeFx('pitch', {}, 1)] }]
      const ctx = new OfflineAudioContext(2, rate, rate)
      await prepareDynamics(ctx)
      const mixer = new Mixer(ctx)
      mixer.set(p)
      const buffer = ctx.createBuffer(1, burst.length, rate)
      buffer.copyToChannel(burst, 0)
      const src = ctx.createBufferSource()
      src.buffer = buffer
      src.connect(mixer.channels.get('hand').input)
      src.start()
      const out = await ctx.startRendering()
      return {
        lag: lag(out.getChannelData(0)),
        wait: Math.round(mixer.behind('hand') * rate),
        own: Math.round(mixer.behind('slow') * rate),
      }
    }
    // Automation and tempo-locked effects still meet the same notes when the track has to wait.
    const moving = async (slow: boolean) => {
      const p = { ...blank(), masterMode: 'clean', master: 1 }
      const curve = (...rows: number[][]) => rows.map(([beat, value]) => ({ beat, value }))
      const plain = {
        ...makeTrack('piano'),
        id: 'moves',
        volume: 1,
        reverb: 0,
        delay: 0,
        drive: 0,
        fx: [makeFx('stutter', {}, 1)],
        curves: { pan: curve([0, 0.2], [0.5, 0.8], [1, 0.1]), cutoff: curve([0, 0.3], [0.6, 1], [1, 0.4]) },
      }
      p.tracks = [plain, { ...makeTrack('piano'), id: 'slow', fx: slow ? [makeFx('pitch', {}, 1)] : [] }]
      const ctx = new OfflineAudioContext(2, rate, rate)
      await prepareDynamics(ctx)
      const mixer = new Mixer(ctx)
      mixer.set(p)
      const map = timing(p)
      const strip = mixer.channels.get('moves')
      strip.automate(p.tracks[0], 0, 0, map, Infinity)
      mixer.scheduleEffects({ map, from: 0, to: 4, at: 0, chase: true })
      const buffer = ctx.createBuffer(1, burst.length, rate)
      buffer.copyToChannel(burst, 0)
      const src = ctx.createBufferSource()
      src.buffer = buffer
      src.connect(strip.sequence)
      src.start()
      const out = await ctx.startRendering()
      const wait = mixLatency(p, rate).tracks
      return { wait, data: [0, 1].map((k) => out.getChannelData(k).subarray(wait)) }
    }
    const [still, held] = [await moving(false), await moving(true)]
    let off = 0,
      power = 0
    for (const k of [0, 1])
      for (let i = 4410; i < 20000; i++) {
        off += (still.data[k][i] - held.data[k][i]) ** 2
        power += still.data[k][i] ** 2
      }
    const rows: any = [
      await run('no effects', () => {}),
      await run('older compressor', (_, __, right) => (right.fx = [older(makeFx('compressor', {}, 1))])),
      await run('compressor', (_, __, right) => (right.fx = [makeFx('compressor', {}, 0.5)])),
      await run('older and newer', (_, left, right) => {
        left.fx = [older(limiter()[0]), makeFx('compressor', {}, 1)]
        right.fx = [makeFx('parallel')]
      }),
      await run('two limiters', (_, __, right) => (right.fx = [...limiter(), ...limiter()])),
      await run('overdrive', (_, __, right) => (right.fx = [makeFx('overdrive', {}, 1)])),
      await run('switched off', (_, __, right) => (right.fx = [{ ...limiter()[0], bypass: true }])),
      await run('group effect', (p, _, right) => group(p, right)),
      await run('everywhere', (p, left, right) => {
        group(p, right)
        left.fx = limiter()
        p.fx = limiter()
      }),
    ]
    return { rows, hand: await hand(), moved: { wait: held.wait, db: 10 * Math.log10(off / power) } }
  })
  const { rows: results, hand, moved } = measured
  // Tone filters around an effect can move its best match by a few samples.
  for (const r of results) {
    assert.ok(Math.abs(r.left - r.right) <= 4, r.name + ' put the tracks apart: ' + JSON.stringify(r))
    assert.ok(Math.abs(r.left - r.promised) <= 1, r.name + ' missed its stated delay: ' + JSON.stringify(r))
  }
  assert.equal(results[0].promised, 0)
  assert.equal(results.find((r) => r.name === 'switched off')!.promised, 0)
  assert.equal(results[2].promised, 0)
  assert.ok(results[1].promised > 200)
  assert.ok(Math.abs(hand.lag) <= 1 && hand.wait > 1600, 'A note played by hand had to wait: ' + JSON.stringify(hand))
  assert.equal(hand.own, 0)
  assert.ok(moved.wait > 1600 && moved.db < -40, 'Automation moved away from its notes: ' + JSON.stringify(moved))
  console.log('Played by hand', JSON.stringify(hand), 'automation', JSON.stringify(moved))
  console.log('PASS tracks stay together', results.map((r) => r.name + ' ' + r.promised).join(', '))
} finally {
  await browser.close()
}
