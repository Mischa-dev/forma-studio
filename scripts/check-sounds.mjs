// Optional audio check. Run from source with CHROMIUM_PATH set to a Chromium executable.
import { chromium } from 'playwright-core'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dirname, '..', 'public')
const sounds = JSON.parse(readFileSync(join(root, 'sounds', 'catalog.json'), 'utf8'))
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
  headless: true,
})
try {
  const page = await browser.newPage()
  await page.evaluate(() => {
    window.decoder = new OfflineAudioContext(1, 1, 44100)
  })
  const failures = []
  for (let index = 0; index < sounds.length; index += 10) {
    const batch = sounds.slice(index, index + 10).map(({ url, name, bpm }) => ({
      name,
      bpm,
      bytes: readFileSync(join(root, url)).toString('base64'),
    }))
    const reports = await page.evaluate(
      (items) =>
        Promise.all(
          items.map(async ({ name, bytes, bpm }) => {
            try {
              const data = Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0))
              const audio = await window.decoder.decodeAudioData(data.buffer)
              let peak = 0
              for (let ch = 0; ch < audio.numberOfChannels; ch++) {
                const channel = audio.getChannelData(ch)
                for (let i = 0; i < channel.length; i++) peak = Math.max(peak, Math.abs(channel[i]))
              }
              if (!Number.isFinite(peak) || peak < 0.002 || peak > 1.25) return name + ' has peak ' + peak
              if (bpm) {
                const beats = (audio.duration * bpm) / 60
                if (Math.abs(beats - Math.round(beats)) > 0.025) return name + ' spans ' + beats + ' beats'
              }
            } catch (error) {
              return name + ' failed to decode. ' + error.message
            }
          }),
        ),
      batch,
    )
    failures.push(...reports.filter(Boolean))
  }
  console.log('Checked ' + sounds.length + ' sounds. ' + failures.length + ' errors.')
  if (failures.length) {
    for (const issue of failures) console.error(issue)
    process.exitCode = 1
  }
} finally {
  await browser.close()
}
