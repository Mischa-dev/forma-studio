import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { masterWav } from '../src/mastering'
import { chromium } from 'playwright-core'
import { unzipSync, zipSync, strToU8, strFromU8 } from 'fflate'
import { blank, item, nano, type Doc } from '../src/suite/model'

const url = process.env.STUDIO_URL || 'http://127.0.0.1:34678'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const page = await browser.newPage({ viewport: { width: 1280, height: 820 }, hasTouch: true })
const errors: string[] = []
page.setDefaultTimeout(8000)
page.on('pageerror', (e) => errors.push(e.message))
const button = (name: string) => page.getByRole('button', { name, exact: true }).first()
const click = (name: string) => button(name).click()
const contents = async (name: string) => {
  const [result] = await Promise.all([page.waitForEvent('download'), click(name)])
  return { bytes: await readFile(await result.path()), name: result.suggestedFilename() }
}
const panel = page.locator('.ve-montage')
const archive = async () => {
  await click('File menu')
  return JSON.parse(strFromU8(unzipSync((await contents('Download project')).bytes)['project.json'])) as Doc
}
async function width() {
  await click('Save or share')
  await click('Frame')
  const png = await contents('Export Frame')
  return page.evaluate(async (raw) => {
    const image = await createImageBitmap(
      new Blob([Uint8Array.from(atob(raw), (c) => c.charCodeAt(0))], { type: 'image/png' }),
    )
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    const context = canvas.getContext('2d')!
    context.drawImage(image, 0, 0)
    return context.getImageData(0, 180, 640, 1).data.filter((x, j) => j % 4 === 0 && x > 200).length
  }, png.bytes.toString('base64'))
}
const clip = page.locator('.vt-clip[aria-label^="Clip Badge at"]').first()
try {
  const d = blank('video', 640, 360)
  d.name = 'Two accents'
  d.fps = 24
  d.items = [
    item('shape', 'Badge', {
      lane: d.lanes[0].id,
      x: 320,
      y: 180,
      w: 200,
      h: 90,
      color: '#ff2266',
      duration: 2,
    }),
  ]
  d.markers = [0.5, 1.5].map((at) => ({ id: nano(), at, name: 'Hit', color: '#833ff2' }))
  await page.goto(url + '/?video&new')
  await click('Create project')
  await page.locator('.suite>input[type=file]').setInputFiles({
    name: 'Markers.forma.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(zipSync({ 'project.json': strToU8(JSON.stringify(d)) })),
  })
  await clip.waitFor()
  const before = await archive()
  await clip.click()
  await click('Cut to beat')
  await click('Pulse clip')
  await click('Markers')
  await panel.getByText('2 pulses').waitFor()
  for (const [label, v] of [
    ['Zoom', '10'],
    ['Release', '200'],
  ]) {
    const field = panel.getByLabel(label, { exact: true })
    await field.fill(v)
    await field.press('Enter')
  }
  await page.setViewportSize({ width: 360, height: 740 })
  assert.ok(await panel.locator('.s-modal-body').evaluate((e) => e.scrollWidth <= e.clientWidth + 1))
  if (process.env.TEST_SHOTS) await page.screenshot({ path: '/tmp/forma-pulse.png' })
  await button('Add pulses').tap()
  await panel.waitFor({ state: 'detached' })
  await page.setViewportSize({ width: 1280, height: 820 })
  const after = await archive()
  assert.deepEqual(after.markers, before.markers)
  assert.equal(after.items.length, 1)
  assert.deepEqual(
    after.items[0].keys?.filter((k) => k.values.scale! > 1).map((k) => k.at),
    [0.5, 1.5],
  )
  assert.equal(await width(), 220)
  await page.keyboard.press('Home')
  assert.equal(await width(), 200)
  await clip.click()
  await click('Cut to beat')
  await click('Pulse clip')
  assert.ok(await button('Add pulses').isDisabled())
  await panel.getByText(/already has Scale keys/).waitFor()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+z')
  assert.deepEqual((await archive()).items, before.items)
  // In stores a rounded time. A one-frame pulse must appear on that very frame.
  await clip.click()
  await page.keyboard.press('Home')
  for (let j = 0; j < 14; j++) await page.keyboard.press('ArrowRight')
  await page.keyboard.press('i')
  await click('Cut to beat')
  await click('Pulse clip')
  const short = panel.getByLabel('Release', { exact: true })
  await short.fill('50')
  await short.press('Enter')
  await click('Add pulses')
  await panel.waitFor({ state: 'detached' })
  assert.equal(await width(), 216)
  await page.keyboard.press('ArrowRight')
  assert.equal(await width(), 200)
  const entry = (await archive()).items[0].keys!.find((k) => (k.values.scale ?? 1) > 1)!
  assert.equal(Math.round(entry.at * 24), 14)
  // The detector estimates tempo phase from an off-grid pickup. Accents
  // already have absolute times and must not inherit that phase a second time.
  const id = nano()
  const pcm = new Float32Array(6 * 48000)
  for (let k = 0; k < 12; k++)
    for (let j = 0; j < 1600; j++)
      pcm[6720 + 24000 * k + j] = 0.8 * Math.sin((2 * Math.PI * j * 120) / 48000) * Math.exp(-j / 340)
  const wav = await masterWav(
    { numberOfChannels: 1, length: pcm.length, getChannelData: () => pcm, sampleRate: 48000 },
    { bits: 16 },
  )
  d.sources = [
    {
      id,
      name: 'Clicks.wav',
      mime: 'audio/wav',
      duration: 6,
      width: 0,
      height: 0,
      bytes: wav.size,
      hasAudio: true,
    },
  ]
  d.name = 'Pickup'
  d.bpm = 120
  d.items[0].duration = 6
  d.items.push(item('audio', 'Clicks', { lane: d.lanes.at(-1)!.id, source: id, duration: 6 }))
  await page.locator('.suite>input[type=file]').setInputFiles({
    name: 'Clicks.forma.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(
      zipSync({
        'project.json': strToU8(JSON.stringify(d)),
        ['media/' + id]: new Uint8Array(await wav.arrayBuffer()),
      }),
    ),
  })
  await page.locator('.vt-wave').waitFor()
  const loaded = await archive()
  await clip.click()
  await click('Cut to beat')
  await click('Pulse clip')
  await click('Detect beats')
  await panel
    .getByText(/accents$/)
    .first()
    .waitFor({ timeout: 30000 })
  const offset = panel.getByLabel('Offset', { exact: true })
  assert.ok(Math.abs(Number(await offset.inputValue()) - 140) < 30)
  await click('Accents')
  assert.equal(await offset.inputValue(), '0')
  await click('Add pulses')
  const synced = await archive()
  const peaks = synced.items[0].keys!.filter((k) => (k.values.scale ?? 1) > 1)
  assert.ok(peaks.length >= 8)
  for (const { at } of peaks) assert.ok(Math.abs((at % 0.5) - 0.14) < 0.04, 'Late hit at ' + at)
  assert.deepEqual(synced.items[1], loaded.items[1])
  assert.deepEqual(synced.sources, loaded.sources)
  assert.deepEqual(errors, [])
  console.log(
    'PASS · Two markers animated the selected clip. PNG width 200 → 220. Off-grid audio aligned. Touch, existing-key protection and Undo preserved the timeline.',
  )
} finally {
  await browser.close()
}
