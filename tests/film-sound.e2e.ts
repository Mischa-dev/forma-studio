import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { zipSync, strToU8 } from 'fflate'
import { blank, nano, item, lane } from '../src/suite/model'
import { masterWav } from '../src/mastering'

const url = process.env.STUDIO_URL || 'http://127.0.0.1:34678'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const page = await browser.newPage({ viewport: { width: 1400, height: 890 } })
const errors: string[] = []
page.on('pageerror', (e) => {
  errors.push(e.message)
  console.log(e.message)
})
page.on('console', (e) => {
  if (e.type() === 'error') console.log(e.text().slice(0, 250))
})
page.setDefaultTimeout(14000)
const btn = (name: string) => page.getByRole('button', { name, exact: true }).first()
const click = (name: string) => btn(name).click()
const shot = async (name: string) => {
  if (process.env.TEST_SHOTS) await page.screenshot({ path: '/tmp/' + name + '.png' })
}
const label = (name: string) => page.getByLabel(name, { exact: true }).first()
async function fill(name: string, value: number) {
  const field = label(name)
  await field.fill(String(value))
  await field.press('Enter')
}
const fixture = async () => {
  const d = blank('video', 320, 180)
  d.name = 'Night bus'
  d.fps = 15
  const files: Record<string, Uint8Array> = {}
  const bed = d.lanes.at(-1)!
  bed.name = 'Music'
  const voice = lane('audio', 'Voice', '#fba880')
  voice.volume = 0
  d.lanes.push(voice)
  d.items = [
    item('text', 'Night bus', {
      lane: d.lanes[0].id,
      x: 160,
      y: 90,
      w: 320,
      h: 180,
      text: 'NIGHT BUS',
      font: 'Anton',
      size: 48,
      duration: 6,
      color: '#ffcf72',
    }),
  ]
  for (const track of [bed, voice]) {
    const id = nano()
    const rate = 48000
    const pcm = Float32Array.from({ length: rate * 6 }, (_, k) => {
      const t = k / rate
      if (track === voice && (t < 1 || t > 4)) return 0
      return Math.sin(2 * Math.PI * t * (track === voice ? 220 : 440)) * 0.32
    })
    const data = await masterWav(
      { numberOfChannels: 2, length: pcm.length, sampleRate: rate, getChannelData: () => pcm },
      { bits: 16 },
    )
    files['media/' + id] = new Uint8Array(await data.arrayBuffer())
    d.sources.push({
      id,
      name: track.name + '.wav',
      width: 0,
      height: 0,
      bytes: data.size,
      duration: 6,
      hasAudio: true,
      mime: 'audio/wav',
    })
    d.items.push(item('audio', track.name, { lane: track.id, duration: 6, source: id }))
  }
  files['project.json'] = strToU8(JSON.stringify(d))
  return {
    name: 'Night bus.forma.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(zipSync(files, { level: 0 })),
  }
}
async function output(format: string) {
  await click('Save or share')
  await click(format)
  if (format === 'WebM') await label('Frame size').selectOption('Source')
  const [file] = await Promise.all([
    page.waitForEvent('download', { timeout: 70000 }),
    click('Export ' + format),
  ])
  const bytes = await readFile(await file.path())
  const levels = await page.evaluate(async (encoded) => {
    const buf = Uint8Array.from(atob(encoded), (x) => x.charCodeAt(0))
    const ctx = new OfflineAudioContext(2, 1, 48000)
    const audio = await ctx.decodeAudioData(buf.buffer)
    const left = audio.getChannelData(0)
    return [0.45, 1.7, 2.92, 2.995, 3.03, 3.6, 5.7].map((t) => {
      const span = left.subarray(Math.round(t * 48000), Math.round((t + 0.05) * 48000))
      const power = span.reduce((p, n) => p + n * n, 0) / span.length
      return 10 * Math.log10(power)
    })
  }, bytes.toString('base64'))
  console.log(
    format,
    'dB RMS',
    levels.map((n) => n.toFixed(2)),
  )
  assert.ok(levels[0] > -13.2 && levels[0] < -12.5)
  assert.ok(Math.abs(levels[0] - levels.at(-1)!) < 0.08)
  assert.ok(
    levels.slice(1, -1).every((n) => Math.abs(n - levels[0] + 15) < 0.14),
    'Level must be stable across the cut at 3s.',
  )
}
try {
  await page.goto(url + '/?video')
  await page.locator('.vm-frame').waitFor()
  await page.locator('.suite>input[type=file]').setInputFiles(await fixture())
  await page.locator('.s-title', { hasText: 'Night bus' }).waitFor()
  await page.keyboard.press('Shift+x')
  await click('Mix Music')
  await click('Ducking')
  await label('Listen to').selectOption({ label: 'Voice' })
  await fill('Reduction', 15)
  await fill('Recovery', 120)
  await click('Mix Voice')
  await label('Preset').selectOption('Clean voice')
  await click('Dynamics')
  await shot('mix-dynamics')
  await click('Mix Music')
  await click('Ducking')
  await click('Play mix')
  await page.waitForFunction(
    () => Number(document.querySelector('.vmx-gr strong')?.textContent?.split(' ')[0]) > 14,
  )
  await shot('mix-playing')
  await click('Pause mix')
  await click('Loudness')
  await click('Peak limiter')
  await click('Measure range')
  const report = page.locator('.vmx-stats b').first()
  await page.waitForFunction(() => !isNaN(Number(document.querySelector('.vmx-stats b')?.textContent)))
  assert.ok(Number(await report.innerText()) < -10)
  await shot('mix-delivery')
  await page.setViewportSize({ width: 360, height: 762 })
  await shot('mix-delivery-phone')
  assert.ok(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth === window.innerWidth &&
        [...document.querySelectorAll('.vmx-body,.vmx-mix,.vmx-details')].every(
          (n) => n.scrollWidth <= n.clientWidth + 1,
        ),
    ),
  )
  await click('Mix Music')
  await click('Dynamics')
  await shot('mix-dynamics-phone')
  await click('Close')
  await page.setViewportSize({ width: 1400, height: 890 })
  await page.locator('.s-title small').filter({ hasText: 'Saved' }).waitFor()
  await page.reload()
  await page.locator('.vm-frame').waitFor()
  await output('WAV')
  await output('WebM')
  assert.deepEqual(errors, [])
  console.log(
    'PASS · Film mixer with live worklet reduction, 48 kHz mix, loudness, WebM chunk continuity and mobile controls.',
  )
} catch (e) {
  await page.screenshot({ path: process.env.TEST_SHOTS || '/tmp/mix-fail.png' })
  console.log((await page.locator('body').innerText()).slice(-540))
  throw e
} finally {
  await browser.close()
}
