// Generate a listening test through the same SDK, sampler and WAV export used by the studio.
import { createServer } from 'vite'
import { chromium } from 'playwright-core'
import { writeFile } from 'node:fs/promises'
const server = await createServer({
  configFile: false,
  logLevel: 'error',
  optimizeDeps: { noDiscovery: true, include: ['midi-file', 'fflate', '@tonejs/midi'] },
  server: { host: '127.0.0.1', port: 0, watch: null, hmr: false },
})
await server.listen()
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
try {
  const page = await browser.newPage()
  await page.goto(server.resolvedUrls.local[0] + 'src/music.ts')
  const { json, audio } = await page.evaluate(async () => {
    const { createMusic, execute, drumPrograms } = await import('/src/sdk/index.ts')
    const { engine } = await import('/src/audio.ts')
    const { writeProject } = await import('/src/media.ts')
    const song = { ...createMusic(), name: 'Seven Rooms', bpm: 114, loopEnd: 60 }
    const actions = []
    const markers = []
    for (const [i, kit] of drumPrograms.entries()) {
      const notes = []
      const hit = (pitch, step, v) => notes.push([pitch, step / 4, 0.16, v])
      for (const step of [0, 6, 10, 15, 16, 22, 25]) hit(36, step, 0.92)
      for (const step of [4, 12, 20, 28]) hit(38, step, 0.88)
      for (const step of [0, 2, 4, 6, 8, 10, 12, 16, 18, 20, 22, 24, 26])
        hit(42, step, step % 4 ? 0.56 : 0.74)
      hit(46, 14, 0.64)
      hit(44, 15.5, 0.78)
      hit(51, 18, 0.62)
      hit(53, 22, 0.68)
      hit(38, 23.2, 0.34)
      for (const [j, n] of [50, 48, 45, 41].entries()) hit(n, 28 + j, 0.82)
      if (!i) for (const [j, n] of [42, 44, 46, 53].entries()) notes.push([n, 8 + j, 0.5, 0.85])
      const bar = i ? 2 * i + 2 : 1
      actions.push({ instrument: 'drums', name: kit, bar, bars: i ? 2 : 3, notes }, { kit })
      markers.push({ id: 'kit' + i, beat: 4 * (bar - 1), name: kit, color: '#96c6fa' })
    }
    const draft = execute({ actions }, song, { trackId: song.tracks[0].id }, 0, 'SDK').project
    const final = { ...draft, tracks: draft.tracks.slice(1), markers }
    const wav = await engine.render(final, { bits: 16 })
    const audio = await new Promise((resolve) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result.split(',')[1])
      reader.readAsDataURL(wav)
    })
    return { json: await writeProject(final).text(), audio }
  })
  await writeFile('Seven-Rooms.forma', json)
  await writeFile('Seven-Rooms.wav', Buffer.from(audio, 'base64'))
} finally {
  await browser.close()
  await server.close()
}
