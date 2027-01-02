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
import { zipSync, strToU8 } from 'fflate'
import { blank, nano, item } from '../src/suite/model'
const clip = page.locator('.vt-clip').filter({ hasText: 'Kinetic' }).first()
async function fixture() {
  const d = blank('video', 640, 360)
  d.name = 'Surface test'
  d.fps = 24
  const id = nano(),
    media = await readFile('public/art/drift.webm')
  d.sources = [
    {
      id,
      name: 'Kinetic.webm',
      mime: 'video/webm',
      bytes: media.length,
      width: 1280,
      height: 720,
      duration: 160 / 24,
      hasAudio: false,
    },
  ]
  d.items = [
    item('video', 'Kinetic', {
      lane: d.lanes[2].id,
      x: 320,
      y: 180,
      w: 640,
      h: 360,
      source: id,
      duration: 1,
    }),
    item('text', 'Floating label', {
      text: 'Title',
      lane: d.lanes[0].id,
      x: 60,
      y: 40,
      w: 110,
      h: 60,
      size: 20,
      duration: 1,
    }),
  ]
  return {
    name: 'Surface.forma.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(
      zipSync({ 'project.json': strToU8(JSON.stringify(d)), ['media/' + id]: media }, { level: 0 }),
    ),
  }
}
async function output(format: 'WebM' | 'Frame') {
  await click('Save or share')
  await click(format)
  const [file] = await Promise.all([
    page.waitForEvent('download', { timeout: 70000 }),
    click('Export ' + format),
  ])
  if (process.env.TEST_SHOTS) await file.saveAs('/tmp/trace.' + (format === 'Frame' ? 'png' : 'webm'))
  const base = (await readFile(await file.path())).toString('base64')
  return page.evaluate(
    async ({ base, movie }) => {
      const c = document.createElement('canvas')
      c.width = 640
      c.height = 360
      const g = c.getContext('2d')!
      if (movie) {
        const v = document.createElement('video')
        v.muted = true
        v.src = 'data:video/webm;base64,' + base
        await new Promise<void>((res, rej) => {
          v.onloadeddata = () => res()
          v.onerror = rej
        })
        await new Promise<void>((res, rej) => {
          v.onseeked = () => res()
          v.onerror = rej
          v.currentTime = 0.125
        })
        await new Promise<void>((res) => requestAnimationFrame(() => res()))
        g.drawImage(v, 0, 0)
      } else {
        const img = new Image()
        img.src = 'data:image/png;base64,' + base
        await img.decode()
        g.drawImage(img, 0, 0)
      }
      return Array.from(g.getImageData(320, 180, 1, 1).data)
    },
    { base, movie: format === 'WebM' },
  )
}
async function ready() {
  await btn('Apply effects').waitFor()
  await page.waitForFunction(
    () => document.querySelector<HTMLButtonElement>('.s-modal .s-action')?.disabled === false,
  )
}
try {
  await page.goto(url + '/?video')
  await page.locator('.vm-frame').waitFor()
  await page.locator('.suite>input[type=file]').setInputFiles(await fixture())
  await clip.click()
  await page.keyboard.press('Home')
  await click('Masks & tracking')
  await ready()
  await shot('mask-open')
  await label('Effect').selectOption('Color')
  await fill('Fill hex', '#ff0099')
  await fill('Amount', '100')
  await click('Track')
  await fill('Frames', '8')
  await click('Track forward')
  await page.locator('.wm-notice').waitFor()
  const count = await page.locator('.wm-keys i').count()
  await shot('mask-track')
  assert.ok(count > 2, 'Tracking should follow more than two consecutive frames.')
  await click('Undo mask edit')
  assert.equal(await page.locator('.wm-keys i').count(), 1)
  await click('Redo mask edit')
  assert.equal(await page.locator('.wm-keys i').count(), count)
  await label('Copy path to').selectOption({ label: 'Floating label' })
  await click('Shape')
  await label('Mask shape').selectOption('Polygon')
  assert.equal(await page.locator('.wm-vertex').count(), 6)
  await page.locator('.wm-mid').first().click()
  assert.equal(await page.locator('.wm-vertex').count(), 7)
  await fill('Mask angle', '12')
  await click('Matte')
  await shot('mask-shape')
  await click('Apply effects')
  await saved()
  const doc = await archive()
  const first = doc.items[0].windows![0]
  assert.ok(doc.items[1].keys!.length >= count)
  assert.equal(first.shape, 'Polygon')
  assert.equal(first.keys.length, count)
  assert.equal(first.color, '#ff0099')
  await page.keyboard.press('Home')
  await page.waitForFunction(() => {
    const el = document.querySelector<HTMLCanvasElement>('.vm-frame')!
    const pixel = el.getContext('2d')!.getImageData(el.width / 2, el.height / 2, 1, 1).data
    return pixel[0] > 247 && pixel[1] < 5 && pixel[2] > 145 && pixel[2] < 161
  })
  const png = await output('Frame')
  const movie = await output('WebM')
  assert.deepEqual(png, [255, 0, 153, 255])
  assert.ok(
    png.every((n, k) => Math.abs(n - movie[k]) < 10),
    'movie pixel ' + movie,
  )
  await click('Color')
  await click('Chroma key')
  await click('Sample on canvas')
  await ready()
  const b = (await page.locator('.wm-preview-area').boundingBox())!
  await page.mouse.click(b.x + b.width * 0.12, b.y + b.height * 0.24)
  await click('Matte')
  assert.notEqual(await label('Sampled color hex').inputValue(), '#00FF00')
  await shot('mask-chroma')
  await page.setViewportSize({ width: 360, height: 765 })
  await shot('mask-phone')
  assert.ok(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <= innerWidth &&
        document.querySelector('dialog')!.scrollWidth <= document.querySelector('dialog')!.clientWidth + 1,
    ),
  )
  await click('Apply effects')
  await saved()
  await page.setViewportSize({ width: 1330, height: 828 })
  assert.equal((await archive()).items[0].grade?.tolerance, 12)
  await page.keyboard.press('Control+z')
  await saved()
  assert.equal((await archive()).items[0].grade?.tolerance, undefined)
  await page.reload()
  await clip.click()
  await page.keyboard.press('Shift+m')
  await ready()
  assert.equal(await page.locator('.wm-keys i').count(), count)
  await click('Cancel')
  assert.deepEqual(errors, [])
  console.log(
    'PASS · tracked ' +
      count +
      ' positions on WebM, mask keys, shape handles, matte, PNG and encoded movie, key sampling, mobile and reopening.',
  )
} catch (e) {
  await page.screenshot({ path: process.env.TEST_SHOTS || '/tmp/windows-fail.png' })
  console.log((await page.locator('body').innerText()).slice(-520))
  throw e
} finally {
  await browser.close()
}
