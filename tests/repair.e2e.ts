import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { zipSync, strToU8 } from 'fflate'
import { blank, nano, item } from '../src/suite/model'
import { masterWav } from '../src/mastering'
import { readProject } from '../src/media'

const url = process.env.STUDIO_URL || 'http://127.0.0.1:34678'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const page = await browser.newPage({ viewport: { width: 1366, height: 840 } })
await page.addInitScript('window.__name = fn => fn')
const errors: string[] = []
page.on('pageerror', (e) => {
  errors.push(e.message)
  console.log(e.message)
})
page.on('console', (e) => {
  if (e.type() === 'error') console.log(e.text().slice(0, 250))
})
page.setDefaultTimeout(13000)
const btn = (name: string) => page.getByRole('button', { name, exact: true }).first()
const click = (name: string) => btn(name).click()
const shot = async (name: string) => {
  if (process.env.TEST_SHOTS) await page.screenshot({ path: '/tmp/repair-' + name + '.png' })
}
const modal = page.getByRole('dialog', { name: 'Audio repair', exact: true })
const hit = (name: string) => modal.getByRole('button', { name, exact: true }).first().click()
const label = (name: string) => modal.getByLabel(name, { exact: true }).first()
async function fill(name: string, value: number) {
  const field = label(name)
  await field.fill(String(value))
  await field.press('Enter')
}

const rate = 44100
const pcm = Float32Array.from({ length: rate * 3 }, (_, k) => {
  const t = k / rate
  return (
    (0.82 + Math.sin(t * Math.PI * 5) * 0.15) *
    (0.24 * Math.sin(2 * Math.PI * t * 330) + 0.24 * Math.sin(2 * Math.PI * t * 1500))
  )
})
const data = await masterWav(
  { numberOfChannels: 2, length: pcm.length, sampleRate: rate, getChannelData: () => pcm },
  { bits: 16 },
)
const bytes = Buffer.from(await data.arrayBuffer())
async function video() {
  const d = blank('video', 320, 180)
  d.name = 'Day trip'
  d.fps = 15
  const track = d.lanes.at(-1)!,
    id = nano()
  track.name = 'Music'
  d.sources.push({
    id,
    name: 'Music.wav',
    width: 0,
    height: 0,
    bytes: data.size,
    duration: 3,
    hasAudio: true,
    mime: 'audio/wav',
  })
  d.items = [item('audio', 'Music', { lane: track.id, duration: 3, source: id })]
  const buffer = Buffer.from(
    zipSync({ 'project.json': strToU8(JSON.stringify(d)), ['media/' + id]: bytes }, { level: 0 }),
  )
  await page.goto(url + '/?video')
  await page.locator('.vm-frame').waitFor()
  await page
    .locator('.suite>input[type=file]')
    .setInputFiles({ name: 'Day trip.forma.zip', mimeType: 'application/zip', buffer })
  await page.locator('.s-title', { hasText: 'Day trip' }).waitFor()
  await page.locator('.vt-clip').first().click()
  await click('Sound')
}
async function music() {
  await page.goto(url + '/?studio')
  await click('File menu')
  await click('New project')
  await page.getByLabel('Name', { exact: true }).fill('Work song')
  await click('Create project')
  await page
    .locator('input[type=file][accept*=".forma"]')
    .setInputFiles({ name: 'Music.wav', mimeType: 'audio/wav', buffer: bytes })
  await page.locator('.region').first().waitFor()
}
async function download(start: () => Promise<any>) {
  const [file] = await Promise.all([page.waitForEvent('download', { timeout: 50000 }), start()])
  return readFile(await file.path())
}
async function check(file: Buffer, selection = false) {
  if (selection) assert.equal(file.readUInt16LE(34), 24)
  const stats = await page.evaluate(
    async ({ encoded, selection }) => {
      const buffer = Uint8Array.from(atob(encoded), (x) => x.charCodeAt(0))
      const ctx = new OfflineAudioContext(2, 1, 44100)
      const a = await ctx.decodeAudioData(buffer.buffer)
      function ratio(t: number) {
        const x = a.getChannelData(0)
        const start = Math.round(t * a.sampleRate)
        const level = (hz: number) => {
          let re = 0,
            im = 0
          const delta = (2 * Math.PI * hz) / a.sampleRate
          for (let i = 0; i < a.sampleRate * 0.2; i++) {
            re += x[i + start] * Math.cos(delta * i)
            im += x[i + start] * Math.sin(delta * i)
          }
          return Math.hypot(re, im)
        }
        return 20 * Math.log10(level(1500) / level(330))
      }
      return { duration: a.duration, ratios: (selection ? [0.4] : [0.14, 0.85, 1.88, 2.62]).map(ratio) }
    },
    { encoded: file.toString('base64'), selection },
  )
  console.log(
    'Duration',
    stats.duration,
    'Relative tone levels',
    stats.ratios.map((n) => n.toFixed(2)),
  )
  if (selection) assert.ok(Math.abs(stats.duration - 2) < 0.002)
  else for (const r of [stats.ratios[0], stats.ratios.at(-1)!]) assert.ok(Math.abs(r) < 1.5)
  for (const r of selection ? stats.ratios : stats.ratios.slice(1, -1)) assert.ok(Math.abs(r + 30) < 1.5)
}
async function resize(w: number, h: number) {
  await page.setViewportSize({ width: w, height: h })
  await page.waitForTimeout(170)
  const clipped = await modal.evaluate((m) =>
    [
      m,
      ...m.querySelectorAll(
        '.rp-main,.rp-tools,.rp-actions,.rp-coordinates,.rp-transport,.rp-options,.rp-side,.rp-settings,.rp-entry,.rp-new,.rp-bottom',
      ),
    ]
      .filter((v) => v.scrollWidth > v.clientWidth + 1)
      .map((v) => [v.className, v.scrollWidth, v.clientWidth]),
  )
  assert.deepEqual(clipped, [])
}
async function exercise(app: 'music' | 'video') {
  await click('Audio repair')
  await page.waitForFunction(() => {
    const c = document.querySelector<HTMLCanvasElement>('.rp-heat canvas')
    if (!c || c.width < 320) return false
    const data = c.getContext('2d')!.getImageData(10, 0, 1, c.height).data
    return data.some((x, k) => !(k % 4) && x > 128)
  })
  const heat = await modal.locator('.rp-heat').boundingBox()
  assert.ok(heat)
  const { x, y, width: w, height: h } = heat
  await page.mouse.move(x + 0.2 * w, y + h * 0.31)
  await page.mouse.down()
  await page.mouse.move(x + 0.78 * w, y + h * 0.66, { steps: 5 })
  await page.mouse.up()
  assert.ok(+(await label('From').inputValue()) > 0.58)
  assert.ok(+(await label('Low').inputValue()) > 100)
  await hit('Zoom to selection')
  await hit('Show full region')
  await fill('From', 0.5)
  await fill('To', 2.5)
  await fill('Low', 1190)
  await fill('High', 1900)
  await hit('Add repair')
  await fill('Gain', -30)
  await modal.locator('.rp-bottom .s-action:enabled').waitFor()
  if (app === 'music') {
    await hit('Finish edit')
    await label('Repair tool').selectOption('Tonal')
    await hit('Add repair')
    await modal.getByLabel('Edit Separate · sustained 2').waitFor()
    await modal.locator('.rp-bottom .s-action:enabled').waitFor()
    await hit('Remove repair 2')
    await hit('Edit Spectral gain 1')
    await hit('Spectrogram settings')
    await label('FFT size').selectOption('2048')
    await hit('Play repair preview')
    await modal.locator('.rp-live').waitFor()
    await hit('Difference')
    await page.waitForTimeout(260)
    await shot('music')
    await hit('Original')
    await hit('Repaired')
    await hit('Stop repair preview')
    await hit('Bypass repair 1')
    await hit('Enable repair 1')
    await hit('Finish edit')
    await label('Repair tool').selectOption('Denoise')
    await fill('To', 0.25)
    await hit('Learn selection')
    await hit('Add repair')
    await hit('Earlier repair 2')
    await hit('Undo repair')
    await hit('Redo repair')
    await modal.getByLabel('Edit Noise reduction 1').waitFor()
    await shot('stack')
    await resize(900, 660)
    await resize(375, 780)
    await shot('mobile')
    await resize(320, 670)
    await hit('Remove repair 1')
    await hit('Edit Spectral gain 1')
    await resize(1366, 840)
  }
  const file = await download(() => hit('WAV'))
  await check(file, true)
  await hit('Apply to clip')
  await modal.waitFor({ state: 'detached' })
}
try {
  await music()
  await exercise('music')
  const before = readProject((await download(() => page.keyboard.press('Control+Shift+s'))).toString())
    .tracks.flatMap((t) => t.clips)
    .find((c) => c.audio)!
  assert.equal(before.repair?.length, 1)
  assert.equal(before.repair?.[0].amount, -30)
  assert.equal(before.audio?.split(',')[1], bytes.toString('base64'))
  await click('Save or share')
  await check(await download(() => page.locator('button').filter({ hasText: 'Stereo WAV' }).first().click()))
  await video()
  await exercise('video')
  await click('Save or share')
  await click('WAV')
  await check(await download(() => click('Export WAV')))
  assert.deepEqual(errors, [])
  console.log('Shared spectral repair, UI comparison, original media and both exported mixes passed.')
} catch (e) {
  console.log(
    await page
      .locator('body')
      .innerText()
      .then((s) => s.slice(-680)),
  )
  await page.screenshot({ path: process.env.TEST_SHOTS || '/tmp/repair-fail.png' })
  throw e
} finally {
  await browser.close()
}
