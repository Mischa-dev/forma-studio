import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: { port: 3000 },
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
