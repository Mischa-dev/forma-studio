import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { readFile } from 'node:fs/promises'
import { zipSync, strToU8 } from 'fflate'
import { blank, item, nano } from '../src/suite/model'

// Each picture of the fixture shows its own number as five black or white bars.
// Its sound starts 7 ms before zero, like most files with compressed sound.
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(12000)
const click = (name: string) => page.getByRole('button', { name, exact: true }).first().click()
try {
  const d = blank('video', 160, 90)
  d.name = 'Numbered'
  d.fps = 30
  const id = nano(),
    media = await readFile('tests/fixtures/numbered-frames.webm')
  d.sources = [
    {
      id,
      name: 'Numbers.webm',
      mime: 'video/webm',
      bytes: media.length,
      width: 160,
      height: 90,
      duration: 1,
      hasAudio: true,
    },
  ]
  d.items = [
    item('video', 'Numbers', {
      source: id,
      lane: d.lanes.find((l) => l.type === 'picture' && l.name === 'Video')!.id,
      w: 160,
      h: 90,
      x: 80,
      y: 45,
      duration: 1,
    }),
  ]
  await page.goto((process.env.STUDIO_URL || 'http://127.0.0.1:34678') + '/?video&new')
  await click('Create project')
  await page.locator('.suite>input[type=file]').setInputFiles({
    name: 'Numbers.forma.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(
      zipSync({ 'project.json': strToU8(JSON.stringify(d)), ['media/' + id]: media }, { level: 0 }),
    ),
  })
  await page.locator('.vt-clip').filter({ hasText: 'Numbers' }).first().waitFor()
  await click('Save or share')
  await click('WebM')
  await page.getByLabel('Frame size', { exact: true }).first().selectOption('Source')
  const [file] = await Promise.all([
    page.waitForEvent('download', { timeout: 50000 }),
    click('Export WebM'),
  ])
  const movie = await readFile(await file.path())
  const shown = await page.evaluate(async (s) => {
    const v = document.createElement('video')
    v.muted = true
    v.src = 'data:video/webm;base64,' + s
    await new Promise<void>((res, rej) => {
      v.onloadeddata = () => res()
      v.onerror = rej
    })
    const c = document.createElement('canvas')
    c.width = 160
    c.height = 90
    const g = c.getContext('2d')!
    const numbers: number[] = []
    for (let n = 0; n < 30; n++) {
      await new Promise<void>((res, rej) => {
        v.requestVideoFrameCallback(() => res())
        v.onerror = rej
        v.currentTime = (n + 0.5) / 30
      })
      g.drawImage(v, 0, 0)
      let value = 0
      for (let b = 0; b < 5; b++) if (g.getImageData(b * 32 + 16, 45, 1, 1).data[0] > 127) value |= 1 << b
      numbers.push(value)
    }
    return numbers
  }, movie.toString('base64'))
  assert.deepEqual(
    shown,
    Array.from({ length: 30 }, (_, n) => n),
    'every picture must be exported at its own moment, not one late',
  )
  assert.deepEqual(errors, [])
  console.log('PASS · footage with sound exports each picture on time')
} catch (e) {
  console.log((await page.locator('body').innerText()).slice(-860))
  throw e
} finally {
  await browser.close()
}
