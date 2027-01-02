import { build, type Plugin } from 'esbuild'
import { resolve } from 'node:path'

/** Lets a bundled test run the compressor and limiter. Other audio thread files are left out. */
export const worklets: Plugin = {
  name: 'worklets',
  setup(b) {
    b.onResolve({ filter: /\?/ }, (a) => ({ path: resolve(a.resolveDir, a.path), namespace: 'worklet' }))
    b.onLoad({ filter: /.*/, namespace: 'worklet' }, async (a) => {
      const file = a.path.split('?')[0]
      if (!file.endsWith('dynamics.worklet.ts')) return { contents: 'export default ""' }
      const made = await build({ entryPoints: [file], bundle: true, write: false, format: 'esm', target: 'es2022' })
      const url = 'data:text/javascript;base64,' + Buffer.from(made.outputFiles[0].text).toString('base64')
      return { contents: 'export default ' + JSON.stringify(url) }
    })
  },
}
