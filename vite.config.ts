import { defineConfig } from 'vite'
import { notices } from './scripts/notices.ts'
import react from '@vitejs/plugin-react'

export default defineConfig({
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
  server: { port: 3000 },
  optimizeDeps: { include: ['pathkit-wasm', 'svgpath', 'fontkit', '@colorhythm/libraw-wasm'] },
  worker: { format: 'es' },
  build: {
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
})
