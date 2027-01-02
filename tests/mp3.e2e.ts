import { strict as assert } from 'node:assert'
import { readFile, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'

// A song exports as an MP3 that plays, lasts as long as the WAV and sounds the same.
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const url = process.env.STUDIO_URL || 'http://127.0.0.1:3000'
const errors: string[] = []
try {
  const p = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
  p.setDefaultTimeout(40000)
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto(url + '/?studio&new')
  await p.getByRole('checkbox', { name: /Show me around/ }).uncheck()
  await p.getByRole('button', { name: 'Write a song', exact: true }).click()
  await p.getByRole('button', { name: 'Create project' }).click()
  const save = async (name: string) => {
    await p.getByRole('button', { name: 'Save or share', exact: true }).first().click()
    if (process.env.TEST_SHOTS) await p.screenshot({ path: '/tmp/mp3-export.png' })
    const [dl] = await Promise.all([
      p.waitForEvent('download'),
      p.getByRole('dialog').locator('button', { hasText: name }).first().click(),
    ])
    return { name: dl.suggestedFilename(), bytes: await readFile(await dl.path()) }
  }
  // The message can be gone by the time the file is saved.
  const message = p.locator('.toast', { hasText: 'MP3' }).first()
  const [said, mp3] = await Promise.all([
    message.waitFor().then(() => message.innerText()),
    save('MP3'),
  ])
  const wav = await save('Stereo WAV')
  assert.match(mp3.name, /\.mp3$/)
  if (process.env.TEST_SHOTS) await writeFile('/tmp/song.mp3', mp3.bytes)
  assert.equal(mp3.bytes.subarray(0, 3).toString('latin1'), 'ID3', 'the title is in the file')
  const result = await p.evaluate(
    async (files) => {
      const [a, b] = await Promise.all(
        files.map((f) =>
          new OfflineAudioContext(2, 1, 44100).decodeAudioData(Uint8Array.from(atob(f), (c) => c.charCodeAt(0)).buffer),
        ),
      )
      const x = a.getChannelData(0),
        y = b.getChannelData(0)
      // How alike they are, allowing for a change of level but not for a shift in time.
      const at = Math.floor(y.length / 3),
        size = 44100 * 4
      let best = { like: 0, shift: 0, gain: 1 }
      for (let shift = -1200; shift <= 1200; shift++) {
        let xy = 0,
          xx = 0,
          yy = 0
        for (let n = at; n < at + size; n += 7) {
          xy += x[n + shift] * y[n]
          xx += x[n + shift] ** 2
          yy += y[n] ** 2
        }
        const like = xy / Math.sqrt(xx * yy)
        if (like > best.like) best = { like, shift, gain: Math.sqrt(xx / yy) }
      }
      return { ...best, mp3: a.duration, wav: b.duration, channels: a.numberOfChannels }
    },
    [mp3.bytes, wav.bytes].map((f) => f.toString('base64')),
  )
  console.log(JSON.stringify({ ...result, said, kb: Math.round(mp3.bytes.length / 1024), wavKb: Math.round(wav.bytes.length / 1024) }))
  assert.equal(result.channels, 2)
  assert.ok(result.like > 0.99, 'sounds like the WAV')
  assert.ok(Math.abs(result.shift) < 1200 && Math.abs(result.mp3 - result.wav) < 0.08)
  assert.ok(result.gain > 0.3 && result.gain < 1.02)
  assert.ok(mp3.bytes.length < wav.bytes.length / 4)
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
