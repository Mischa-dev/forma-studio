// A take is kept without loss while the song has room for it, and made smaller when it hasn't.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { createServer } from 'vite'
import { chromium } from 'playwright-core'
import { soundsIn, swapSounds } from '../src/stemImport/lighten'
import { blank, makeTrack } from '../src/music'
import { writeProject } from '../src/media'
import { stored, wholeTakes } from '../src/stemImport/song'
import { LOCAL_LIMIT } from '../src/validate'

test('Sounds are found and swapped wherever a song uses them', () => {
  const song = blank()
  const clip = (id: string, audio: string) => ({ id, name: id, start: 0, duration: 4, notes: [], audio })
  const plain = makeTrack('piano')
  song.tracks = [{ ...makeTrack('audio'), clips: [clip('a', 'data:one'), clip('b', 'data:one')] }, { ...makeTrack('audio'), clips: [clip('c', 'data:two')] }, plain]
  assert.deepEqual([...soundsIn(song)], [['data:one', 'a'], ['data:two', 'c']])
  const next = swapSounds(song.tracks, new Map([['data:one', 'data:small']]))
  assert.deepEqual(next.map((t) => t.clips.map((c) => c.audio)), [['data:small', 'data:small'], ['data:two'], []])
  assert.equal(next[1], song.tracks[1])
  assert.equal(next[2], plain)
  assert.equal(song.tracks[0].clips[0].audio, 'data:one')
})

test('A song with many long takes can still be downloaded', () => {
  // Four-minute takes: FLAC and the smaller copy, in bytes, as measured from voice-like sound.
  for (const whole of [23.6e6, 45.6e6]) {
    const song = blank()
    song.tracks = [makeTrack('audio')]
    let kept = 0
    for (let i = 0; i < 20; i++) {
      const fits = stored(whole) <= wholeTakes(song)
      if (fits) kept++
      const audio = 'data:audio/ogg;base64,' + String(i).padStart(4, 'A') + 'A'.repeat(stored(fits ? whole : 5.8e6) - 4)
      song.tracks[0].clips.push({ id: 't' + i, name: 'Take ' + i, start: i * 480, duration: 480, notes: [], audio })
    }
    assert.ok(kept >= 1, 'The first takes are kept without loss')
    assert.ok(writeProject(song).size < LOCAL_LIMIT)
  }
})

const executablePath = process.env.CHROMIUM_PATH || '/usr/bin/chromium'
test(
  'A take becomes a smaller copy only when the song holds a lot of sound or is on a server',
  { skip: existsSync(executablePath) ? false : 'Set CHROMIUM_PATH to record' },
  async (t) => {
    const server = await createServer({
      configFile: false,
      logLevel: 'error',
      optimizeDeps: { noDiscovery: true, include: ['mediabunny', 'midi-file', '@tonejs/midi', 'react'] },
      server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
    })
    t.after(() => server.close())
    await server.listen()
    const browser = await chromium.launch({
      executablePath,
      args: ['--autoplay-policy=no-user-gesture-required', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
    })
    t.after(() => browser.close())
    const page = await browser.newPage()
    await page.addInitScript('globalThis.__name ??= (f) => f')
    await page.goto(new URL('src/model.ts', server.resolvedUrls!.local[0]).href)
    const types = await page.evaluate(async () => {
      const { recordMic } = await import('/src/recorder/mic.ts')
      const out: string[] = []
      for (const [compact, room] of [[false, 1e8], [false, 1000], [true, 0]] as const) {
        const ctx = new AudioContext()
        const mic = await recordMic(ctx, () => {})
        const from = ctx.currentTime
        await new Promise((r) => setTimeout(r, 700))
        out.push((await mic.stop(from, ctx.currentTime, 0, compact, room)).file.type)
        await ctx.close()
      }
      return out
    })
    assert.deepEqual(types, ['audio/flac', 'audio/ogg', 'audio/ogg'])
  },
)
