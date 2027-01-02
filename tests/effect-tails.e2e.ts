// Every effect must calm down after the sound going into it stops.
import { build } from 'esbuild'
import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { worklets } from './worklet-plugin'

const bundle = await build({
  stdin: {
    contents: `export { InsertChain } from './src/fxGraph'
      export { prepareDynamics } from './src/dynamics'
      export { fxCatalog, fxTypes, makeFx } from './src/fx'`,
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
  const results = await page.evaluate(async () => {
    const { InsertChain, prepareDynamics, fxCatalog, fxTypes, makeFx } = (globalThis as any).forma ?? (0, eval)('forma')
    const rate = 44100,
      seconds = 12
    const out: { name: string; start: number; end: number; ok: boolean }[] = []
    for (const type of fxTypes)
      for (const most of [false, true]) {
        const params: Record<string, number> = {}
        if (most) for (const k of ['decay', 'feedback', 'resonance']) if (fxCatalog[type].params[k]) params[k] = fxCatalog[type].params[k].max
        if (most && !Object.keys(params).length) continue
        const ctx = new OfflineAudioContext(2, rate * seconds, rate)
        await prepareDynamics(ctx)
        const chain = new InsertChain(ctx, 'test')
        chain.set([makeFx(type, params, 1)])
        const burst = ctx.createBuffer(2, rate * 0.3, rate)
        let seed = 7
        for (const ch of [0, 1]) burst.getChannelData(ch).forEach((_, i, d) => (d[i] = ((seed = (Math.imul(seed, 1664525) + 1013904223) | 0) / 2147483648) * 0.3))
        const src = ctx.createBufferSource()
        src.buffer = burst
        src.connect(chain.input)
        chain.output.connect(ctx.destination)
        src.start()
        const data = (await ctx.startRendering()).getChannelData(0)
        const level = (from: number, to: number) => {
          let sum = 0
          for (let i = from * rate; i < to * rate; i++) sum += data[i] ** 2
          return Math.sqrt(sum / ((to - from) * rate))
        }
        out.push({ name: type + (most ? ' at its longest' : ''), start: level(0, 2), end: level(10, 12), ok: data.every(Number.isFinite) })
      }
    return out
  })
  assert.ok(results.length > 40)
  for (const r of results) assert.ok(r.ok && r.end <= r.start * 0.3, r.name + ' keeps sounding: ' + r.start.toFixed(4) + ' at first, ' + r.end.toFixed(4) + ' ten seconds later')
  console.log('PASS ' + results.length + ' effects die away')
} finally {
  await browser.close()
}
