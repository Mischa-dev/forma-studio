import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { readFile } from 'node:fs/promises'
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate'
import { blank, item, nano, type Doc } from '../src/suite/model'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const errors: string[] = [],
  workers: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('worker', (w) => workers.push(w.url().split('/').pop() || ''))
page.setDefaultTimeout(12000)
const click = (name: string) => page.getByRole('button', { name, exact: true }).first().click()
const field = (s: string) => page.getByLabel(s, { exact: true }).first()
const clip = (s: string) => page.locator('.vt-clip').filter({ hasText: s }).first()
async function download(name: string) {
  const [f] = await Promise.all([page.waitForEvent('download', { timeout: 50000 }), click(name)])
  return readFile(await f.path())
}
async function archive() {
  await click('File menu')
  return JSON.parse(strFromU8(unzipSync(await download('Download project'))['project.json'])) as Doc
}
try {
  const d = blank('video', 320, 180)
  d.name = 'Pinned frame'
  d.fps = 24
  const id = nano(),
    media = await readFile('public/art/drift.webm')
  d.sources = [
    {
      id,
      name: 'Walk.webm',
      mime: 'video/webm',
      bytes: media.length,
      width: 1280,
      height: 720,
      duration: 160 / 24,
      hasAudio: false,
    },
  ]
  d.items = [
    item('video', 'Walk', {
      source: id,
      lane: d.lanes[2].id,
      w: 320,
      h: 180,
      x: 160,
      y: 90,
      duration: 1,
      speed: 0.5,
    }),
    item('text', 'Heading', {
      text: 'Clouds over water',
      lane: d.lanes[0].id,
      w: 280,
      h: 60,
      x: 160,
      y: 40,
      duration: 1,
      size: 22,
      transitionIn: 'doors',
      fadeIn: 0.5,
      transitionOut: 'blinds',
      fadeOut: 0.5,
    }),
  ]
  await page.goto((process.env.STUDIO_URL || 'http://127.0.0.1:34678') + '/?video&new')
  await click('Create project')
  await page.locator('.suite>input[type=file]').setInputFiles({
    name: 'Tracking.forma.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(
      zipSync({ 'project.json': strToU8(JSON.stringify(d)), ['media/' + id]: media }, { level: 0 }),
    ),
  })
  await clip('Heading').waitFor()
  const imported = await archive()
  await clip('Heading').click()
  await field('Title reveal').selectOption('Words')
  await clip('Walk').click()
  await click('Optical flow')
  await page.keyboard.press('Home')
  await click('Masks & tracking')
  await page.locator('.wm-preview-area').waitFor()
  await field('Effect').selectOption('Track only')
  await click('Track')
  await field('Frames').fill('8')
  await field('Frames').press('Enter')
  await click('Track forward')
  await page.locator('.wm-notice').waitFor()
  await field('Stabilize').selectOption('Pin')
  await click('Apply effects')
  const updated = await archive()
  const i = updated.items[0]
  assert.equal(updated.items[1].titleReveal, 'Words')
  assert.equal(i.flow, true)
  assert.ok((i.keys?.length || 0) >= 3)
  assert.equal(i.scale, 1.05)
  assert.equal(i.speed, 0.5)
  assert.equal(i.source, imported.items[0].source)
  assert.equal(updated.sources[0].bytes, media.length)
  assert.ok(i.keys!.every((k) => Number.isFinite(k.values.x) && Number.isFinite(k.values.y)))
  await click('Save or share')
  await click('WebM')
  await field('Frame size').selectOption('Source')
  const video = await download('Export WebM')
  assert.ok(video.length > 2000)
  assert.ok(
    workers.some((s) => s.includes('flow.worker')),
    workers.join(','),
  )
  const decoded = await page.evaluate(async (s) => {
    const v = document.createElement('video')
    v.muted = true
    v.src = 'data:video/webm;base64,' + s
    await new Promise<void>((res, rej) => {
      v.onloadeddata = () => res()
      v.onerror = rej
    })
    const c = document.createElement('canvas')
    c.width = 320
    c.height = 180
    const g = c.getContext('2d')!
    const values: number[] = []
    for (const t of [0.01, 0.055, 0.09]) {
      // The seek can finish before its picture is ready to draw. Wait for the picture itself.
      await new Promise<void>((res, rej) => {
        v.requestVideoFrameCallback(() => res())
        v.onerror = rej
        v.currentTime = t
      })
      g.drawImage(v, 0, 0)
      values.push(g.getImageData(0, 40, 320, 120).data.reduce((a, b) => a + b, 0))
    }
    return { values, duration: v.duration }
  }, video.toString('base64'))
  assert.ok(Math.abs(decoded.duration - 1) < 0.04)
  assert.equal(new Set(decoded.values).size, 3)
  await page.keyboard.press('Control+z')
  const restored = (await archive()).items[0]
  assert.equal(restored.keys, undefined)
  assert.equal(restored.scale, 1)
  assert.equal(restored.flow, true)
  assert.equal(restored.windows, undefined)
  assert.deepEqual(errors, [])
  console.log(
    'PASS · browser worker interpolation, native title reveal, tracked stabilization, WebM decode and isolated Undo',
    decoded,
  )
} catch (e) {
  console.log((await page.locator('body').innerText()).slice(-860))
  throw e
} finally {
  await browser.close()
}
