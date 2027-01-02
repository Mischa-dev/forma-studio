import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { zipSync, strToU8 } from 'fflate'
import { blank, nano, item, lane, type Doc } from '../src/suite/model'
import { masterWav } from '../src/mastering'
import { captions } from '../src/video/timedText'
const url = process.env.STUDIO_URL || 'http://127.0.0.1:34678'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const page = await browser.newPage({ viewport: { width: 1400, height: 890 } })
const errors: string[] = []
page.on('pageerror', (e) => {
  errors.push(e.message)
  console.log(e.message)
})
page.setDefaultTimeout(15000)
const btn = (name: string) => page.getByRole('button', { name, exact: true }).last()
const click = (name: string) => btn(name).click()
const shot = async (name: string) => {
  if (process.env.TEST_SHOTS) await page.screenshot({ path: '/tmp/cue-' + name + '.png' })
}
const label = (name: string) => page.getByLabel(name, { exact: true }).last()
const inside = () =>
  page
    .locator('.sub-modal')
    .evaluate((d) =>
      [
        d.scrollWidth - d.clientWidth,
        ...Array.from(
          d.querySelectorAll<HTMLElement>(
            '.sub-layout,.sub-scroll,.sub-right,.sub-fields,.sub-monitor,.sub-selected,.sub-edges',
          ),
        ).map((x) => x.scrollWidth - x.clientWidth),
      ].every((k) => k <= 1),
    )
async function download(name: string) {
  const [file] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), click(name)])
  return readFile(await file.path())
}
const fixture = async () => {
  const d = blank('video', 640, 360)
  d.name = 'Kindred'
  d.fps = 24
  d.background = '#101018'
  const bed = d.lanes.at(-1)!
  bed.name = 'Voice'
  const id = nano()
  const rate = 48000
  const pcm = Float32Array.from({ length: rate * 6 }, (_, k) => {
    const t = k / rate
    if (t < 0.5 || (t >= 1.5 && t < 2.5) || (t >= 3.5 && t < 4.5) || t >= 5.5) return 0
    return Math.sin(2 * Math.PI * t * 440) * 0.28
  })
  const data = await masterWav(
    { numberOfChannels: 2, length: pcm.length, sampleRate: rate, getChannelData: () => pcm },
    { bits: 16 },
  )
  d.sources.push({
    id,
    name: 'Voice.wav',
    width: 0,
    height: 0,
    bytes: data.size,
    duration: 6,
    hasAudio: true,
    mime: 'audio/wav',
  })
  d.items.push(item('audio', 'Voice', { lane: bed.id, duration: 6, source: id }))
  const files = {
    'project.json': strToU8(JSON.stringify(d)),
    ['media/' + id]: new Uint8Array(await data.arrayBuffer()),
  }
  return {
    name: 'Kindred.forma.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(zipSync(files, { level: 0 })),
  }
}
const hide = async () => {
  await page.locator('dialog[open]').waitFor({ state: 'detached' })
}
try {
  await page.goto(url + '/?video')
  await page.locator('.vm-frame').waitFor()
  await page.locator('.suite>input[type=file]').setInputFiles(await fixture())
  await page.locator('.s-title', { hasText: 'Kindred' }).waitFor()
  await page.keyboard.press('Shift+c')
  await label('Paste lyrics').fill('Our time\nOur place\nOur sky')
  await label('Time lines by').selectOption('Pauses')
  await label('Detect pauses on').selectOption({ label: 'Voice' })
  await label('Appearance').selectOption('Pulse')
  await shot('place')
  await click('Place captions')
  await label('Line text').waitFor()
  assert.equal(await label('Line text').inputValue(), 'Our time')
  assert.ok(Math.abs(Number(await label('Start').inputValue()) - 0.5) < 0.001)
  assert.ok(Math.abs(Number(await label('End').inputValue()) - 1.5) < 0.001)
  assert.equal(await page.locator('.sub-list button').count(), 3)
  await shot('lines')
  await click('Style')
  await click('Studio')
  await label('Highlight hex').fill('#ff2233')
  await label('Type size').fill('42')
  await label('Type size').press('Enter')
  await shot('style')
  await click('Lines')
  await label('Find lyrics').fill('Our')
  await label('Replace with').fill('YOUR')
  await click('Replace all')
  assert.equal(await label('Line text').inputValue(), 'YOUR time')
  await click('Split this line')
  assert.equal(await page.locator('.sub-list button').count(), 4)
  await click('Undo caption edit')
  assert.equal(await page.locator('.sub-list button').count(), 3)
  await page.locator('.sub-list button').first().click()
  await click('Timing')
  await click('Words')
  await label('Just this line').check()
  await click('Tap word')
  for (let k = 0; k < 12; k++) await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await shot('taps')
  await click('Apply timing')
  await click('Export this track')
  const file = await download('Download LRC')
  const rows = captions(file.toString(), blank('video'), nano())
  assert.equal(rows.length, 3)
  assert.deepEqual(rows[0].lyrics?.times, [0, 0.5])
  await click('Play captions')
  await btn('Pause captions').waitFor()
  await page.waitForTimeout(280)
  await click('Pause captions')
  await page.setViewportSize({ width: 360, height: 790 })
  await shot('phone')
  assert.ok(await inside())
  for (const tab of ['Timing', 'Style', 'Add text', 'Lines']) {
    await click(tab)
    assert.ok(await inside(), 'overflow on ' + tab)
  }
  await page.setViewportSize({ width: 1390, height: 850 })
  await click('Done')
  await hide()
  await click('Save or share')
  await click('SRT')
  await label('Caption file').selectOption('VTT')
  const vtt = await download('Export VTT')
  assert.match(vtt.toString(), /WEBVTT/)
  assert.match(vtt.toString(), /YOUR <00:00:01.000>time/)
  await click('Save or share')
  await click('WebM')
  await label('Frame size').selectOption('Source')
  const movie = await download('Export WebM')
  const colors = await page.evaluate(async (b) => {
    const el = document.createElement('video')
    el.preload = 'auto'
    el.muted = true
    el.src = URL.createObjectURL(
      new Blob([Uint8Array.from(atob(b), (s) => s.charCodeAt(0))], { type: 'video/webm' }),
    )
    const can = document.createElement('canvas')
    can.width = 640
    can.height = 360
    const ctx = can.getContext('2d', { willReadFrequently: true })!
    await new Promise((ok, fail) => {
      el.onloadeddata = ok
      el.onerror = fail
    })
    const results = []
    for (const t of [0.2, 0.75, 1.25, 1.75]) {
      const ready = new Promise((ok, fail) => {
        el.onseeked = ok
        el.onerror = fail
      })
      el.currentTime = t
      await ready
      ctx.drawImage(el, 0, 0)
      const pixels = ctx.getImageData(0, 0, 640, 360).data
      let red = 0,
        x = 0
      for (let k = 0; k < pixels.length; k += 4) {
        if (pixels[k] > 140 && pixels[k + 1] < 102 && pixels[k + 2] < 102) {
          red++
          x += (k / 4) % 640
        }
      }
      results.push({ count: red, x: red ? x / red : 0 })
    }
    URL.revokeObjectURL(el.src)
    return results
  }, movie.toString('base64'))
  console.log('Active word samples', colors)
  assert.ok(colors[0].count === 0 && colors[3].count === 0)
  assert.ok(colors[1].count > 120 && colors[2].count > 100 && colors[1].x < colors[2].x - 35)
  await click('Lyrics & captions')
  await click('Duplicate caption track')
  await click('Add text')
  await label('Import lyric file').setInputFiles({ name: 'notes.lrc', mimeType: 'text/plain', buffer: file })
  await click('Place captions')
  await label('Line text').waitFor()
  assert.equal(await label('Caption track').locator('option').count(), 3)
  assert.deepEqual(errors, [])
  console.log(
    'PASS · Audio pause matching, text, tap timing, track export/import, WebM decoded pixels and mobile.',
  )
} catch (e) {
  await page.screenshot({ path: '/tmp/captions-fail.png' })
  console.log((await page.locator('body').innerText()).slice(-680))
  throw e
} finally {
  await browser.close()
}
