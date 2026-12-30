// Tracks must stay in time with each other whatever effects are on them.
import { build } from 'esbuild'
import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'

const bundle = await build({
  stdin: {
    contents: `export { Mixer } from './src/mixer'
      export { mixLatency } from './src/latency'
      export { makeFx } from './src/fx'
      export { createBus } from './src/routing'
      export { blank, makeTrack } from './src/music'`,
    resolveDir: process.cwd(),
    loader: 'ts',
  },
  plugins: [
    {
      // Instruments aren't played here, so their audio thread files aren't needed.
      name: 'no-worklets',
      setup(b) {
        b.onResolve({ filter: /\?/ }, (a) => ({ path: a.path, namespace: 'none' }))
        b.onLoad({ filter: /.*/, namespace: 'none' }, () => ({ contents: 'export default ""' }))
      },
    },
  ],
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
  const results = await page.evaluate(async () => {
    const { Mixer, mixLatency, makeFx, createBus, blank, makeTrack } =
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
      const mixer = new Mixer(ctx)
      mixer.set(p)
      const buffer = ctx.createBuffer(1, burst.length, rate)
      buffer.copyToChannel(burst, 0)
      for (const t of p.tracks) {
        const src = ctx.createBufferSource()
        src.buffer = buffer
        src.connect(mixer.channels.get(t.id).input)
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
    const limiter = () => [makeFx('limiter', {}, 1)]
    const group = (p: any, t: any) => {
      const bus = { ...createBus(p, 'group'), fx: limiter() }
      p.buses = [bus]
      t.output = bus.id
    }
    return [
      await run('no effects', () => {}),
      await run('compressor', (_, __, right) => (right.fx = [makeFx('compressor', {}, 1)])),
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
  })
  // Tone filters around an effect can move its best match by a few samples.
  for (const r of results) {
    assert.ok(Math.abs(r.left - r.right) <= 4, r.name + ' put the tracks apart: ' + JSON.stringify(r))
    assert.ok(Math.abs(r.left - r.promised) <= 1, r.name + ' missed its stated delay: ' + JSON.stringify(r))
  }
  assert.equal(results[0].promised, 0)
  assert.equal(results[4].promised, 0)
  assert.ok(results[1].promised > 200)
  console.log('PASS tracks stay together', results.map((r) => r.name + ' ' + r.promised).join(', '))
} finally {
  await browser.close()
}
