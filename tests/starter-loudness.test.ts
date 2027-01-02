// Starting songs are about equally loud, so choosing another one is no jump in volume.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { createServer } from 'vite'
import { chromium } from 'playwright-core'
import { exampleSong, songTemplates, styleTemplates } from '../src/start/songs'
import { starterMaster } from '../src/templates'

const executablePath = process.env.CHROMIUM_PATH || '/usr/bin/chromium'
test('Every style has a measured level', () => {
  for (const { id } of styleTemplates) assert.ok(starterMaster[id.slice(6)], id + ' needs a master volume')
})
test(
  'Starting songs are about equally loud',
  { skip: existsSync(executablePath) ? false : 'Set CHROMIUM_PATH to measure the songs' },
  async (t) => {
    const server = await createServer({
      configFile: false,
      logLevel: 'error',
      optimizeDeps: { noDiscovery: true },
      server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
    })
    t.after(() => server.close())
    await server.listen()
    const browser = await chromium.launch({ executablePath })
    t.after(() => browser.close())
    const page = await browser.newPage()
    await page.addInitScript('globalThis.__name ??= (f) => f')
    await page.goto(new URL('src/model.ts', server.resolvedUrls!.local[0]).href)
    // The ones that used to be loudest and quietest.
    const style = (pack: string) => styleTemplates.find((s) => s.id === 'style:' + pack)!.make()
    const songs = [exampleSong(), ...songTemplates.map((s) => s.make()), style('Late Checkout'), style('Front Porch')]
    for (const song of songs) {
      const loudness = await page.evaluate(async (song) => {
        const { engine } = await import('/src/audio.ts')
        const { gainReport } = await import('/src/mastering.ts')
        const file = await engine.render(song, { bits: 32 })
        const sound = await new OfflineAudioContext(2, 1, 44100).decodeAudioData(await file.arrayBuffer())
        return (await gainReport(sound, undefined)).inputLufs
      }, song)
      t.diagnostic(song.name + ': ' + loudness.toFixed(1) + ' LUFS')
      assert.ok(Math.abs(loudness + 17) < 1.6, song.name + ' is ' + loudness.toFixed(1) + ' LUFS')
    }
  },
)
