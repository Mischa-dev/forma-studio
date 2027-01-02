import { defineConfig } from 'vite'
import { notices } from './scripts/notices.ts'
import { themes } from './scripts/themes.ts'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => ({
  define: { __FORMA_DEMO__: JSON.stringify(mode === 'demo') },
  plugins: [
    react(),
    {
      name: 'forma-credits',
      configureServer(server) {
        server.middlewares.use('/credits.txt', (_, res) => {
          res.setHeader('Content-Type', 'text/plain; charset=utf-8')
          res.end(notices(process.cwd()))
        })
      },
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'credits.txt', source: notices(process.cwd()) })
      },
    },
  ],
  css: { postcss: { plugins: [themes()] } },
  server: { port: 3000 },
  optimizeDeps: { include: ['pathkit-wasm', 'svgpath', 'fontkit', '@colorhythm/libraw-wasm'] },
  worker: { format: 'es' },
  build: {
    // light-dark() must reach the browser as written, so a dark area inside a light page works.
    cssTarget: ['chrome123', 'edge123', 'firefox128', 'safari17.5'],
    rolldownOptions: {
      output: {
        // Keep stable runtime and schema dependencies browser-cached across studio updates.
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[\\/](?:react-dom|react|scheduler)[\\/]/ },
            { name: 'formats', test: /node_modules[\\/](?:zod|@tonejs|midi-file)[\\/]/ },
          ],
        },
      },
    },
  },
}))
