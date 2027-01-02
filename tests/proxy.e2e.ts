import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { unzipSync, strFromU8 } from 'fflate'
import type { Doc } from '../src/suite/model'
const url = process.env.STUDIO_URL || 'http://127.0.0.1:34678'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const page = await browser.newPage({ viewport: { width: 1330, height: 828 } })
const errors: string[] = []
page.on('pageerror', (e) => {
  errors.push(e.message)
  console.log(e.message)
})
page.setDefaultTimeout(12000)
const btn = (name: string) => page.getByRole('button', { name, exact: true }).first()
const click = (name: string) => btn(name).click()
const shot = async (name: string) => {
  if (process.env.TEST_SHOTS) await page.screenshot({ path: '/tmp/' + name + '.png' })
}
const label = (name: string) => page.getByLabel(name, { exact: true }).first()
const saved = async () => {
  await page.locator('.s-busy').waitFor({ state: 'detached' })
  await page.locator('.s-title small').filter({ hasText: 'Saved' }).waitFor({ state: 'attached' })
}

async function fill(name: string, value: string) {
  const field = label(name)
  await field.fill(value)
  await field.press('Enter')
}
async function archive() {
  await click('File menu')
  const [dl] = await Promise.all([page.waitForEvent('download'), click('Download project')])
  const buffer = await readFile(await dl.path())
  return JSON.parse(strFromU8(unzipSync(buffer)['project.json'])) as Doc
}

import { execFileSync } from 'node:child_process'
import { zipSync, strToU8 } from 'fflate'
import { blank, nano, item } from '../src/suite/model'
import { createHash } from 'node:crypto'
const fixture = () => {
  const d = blank('video', 1280, 720)
  d.name = 'Originals'
  d.fps = 24
  const id = nano()
  const bytes = execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-i',
      'public/art/drift.webm',
      '-i',
      'public/art/signal.ogg',
      '-t',
      '2.5',
      '-c:v',
      'copy',
      '-c:a',
      'libopus',
      '-f',
      'webm',
      'pipe:1',
    ],
    { maxBuffer: 14 * 1024 ** 2 },
  )
  d.sources = [
    {
      id,
      name: 'Cut.webm',
      mime: 'video/webm',
      bytes: bytes.length,
      width: 1280,
      height: 720,
      duration: 2.5,
      hasAudio: true,
    },
  ]
  d.items = [
    item('video', 'Test picture', {
      lane: d.lanes[2].id,
      x: 640,
      y: 360,
      w: 1280,
      h: 720,
      source: id,
      duration: 2.5,
    }),
  ]
  return {
    name: 'Originals.forma.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(
      zipSync({ 'project.json': strToU8(JSON.stringify(d)), ['media/' + id]: bytes }, { level: 0 }),
    ),
  }
}
async function frame() {
  await click('Save or share')
  await click('Frame')
  const [file] = await Promise.all([page.waitForEvent('download'), click('Export Frame')])
  const bytes = await readFile(await file.path())
  assert.equal(bytes.readUInt32BE(16), 1280)
  return createHash('sha256').update(bytes).digest('hex')
}
async function preview(width: number) {
  await page.keyboard.press('Home')
  await page.evaluate(() => Object.assign(window, { lastFrameWidth: 0 }))
  await page.keyboard.press('Space')
  await page.waitForFunction((w) => (window as any).lastFrameWidth === w, width)
  await page.keyboard.press('Space')
  await page.keyboard.press('Home')
}
const opened = () => page.getByRole('dialog', { name: 'Playback proxies' })
const final = async () => {
  await page.waitForFunction(
    () =>
      /On device|This tab/.test(document.querySelector('.pv-format')?.textContent || '') ||
      document.querySelector('.pv-row [role=alert]'),
    undefined,
    { timeout: 90000 },
  )
  const issue = await page.locator('.pv-row [role=alert]').allTextContents()
  assert.deepEqual(issue, [])
  await page.getByText(/On device/).waitFor()
}
try {
  await page.addInitScript(() => {
    const play = HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play = function () {
      if (this instanceof HTMLVideoElement) Object.assign(window, { lastFrameWidth: this.videoWidth })
      return play.call(this)
    }
  })
  await page.goto(url + '/?video')
  await page.locator('.vm-frame').waitFor()
  await page.locator('.suite>input[type=file]').setInputFiles(fixture())
  await page.locator('.vt-clip').filter({ hasText: 'Test picture' }).waitFor()
  await saved()
  await preview(1280)
  const original = await frame()
  const project = await archive()
  await click('Playback proxies')
  await label('Proxy size').selectOption('426')
  await click('Build Cut.webm')
  await click('Cancel all')
  await btn('Build Cut.webm').waitFor()
  await click('Build missing')
  await final()
  await shot('proxy-built')
  await page.setViewportSize({ width: 360, height: 760 })
  const widths = await opened().evaluate((el) => [el.scrollWidth, el.clientWidth])
  assert.ok(widths[0] <= widths[1] + 1)
  await shot('proxy-phone')
  await click('Close')
  await page.setViewportSize({ width: 1330, height: 828 })
  await preview(426)
  await shot('proxy-active')
  assert.equal(await frame(), original)
  assert.deepEqual(await archive(), project)
  await page.reload()
  await btn('Manage playback proxies').waitFor()
  await preview(426)
  await click('Preview quality')
  await click('Full resolution')
  await preview(1280)
  await page.keyboard.press('Shift+p')
  await click('Proxies')
  await click('Close')
  await preview(426)
  await click('Manage playback proxies')
  await click('Clear proxies')
  await click('Close')
  await preview(1280)
  assert.equal(await frame(), original)
  assert.deepEqual(errors, [])
  console.log(
    'PASS · video proxy with sound, queue cancellation, tab reload, 426/1280 pixel playback, byte identical 720p frame export, workspace intact.',
  )
} catch (e) {
  await page.screenshot({ path: '/tmp/proxy-fail.png' })
  console.log(
    (await page.locator('body').innerText()).slice(-940),
    await page.evaluate(() => (window as any).lastFrameWidth),
  )
  throw e
} finally {
  await browser.close()
}
