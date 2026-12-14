import { chromium, type Locator } from 'playwright-core'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { unzipSync, strFromU8, zipSync, strToU8 } from 'fflate'
import { blank, item, lane, type Doc } from '../src/suite/model'

const url = process.env.STUDIO_URL || 'http://127.0.0.1:34678'
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
})
const page = await browser.newPage({ viewport: { width: 1420, height: 920 } })
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(12000)
const button = (name: string) => page.getByRole('button', { name, exact: true }).first()
const selectClip = (name: string) => page.locator('.vt-clip').filter({ hasText: name })
const selected = () => page.locator('.vt-clip[aria-pressed=true] .vt-clip-label > span').allTextContents()
const file = async () => {
  await button('File menu').click()
  const [download] = await Promise.all([page.waitForEvent('download'), button('Download project').click()])
  return JSON.parse(strFromU8(unzipSync(await readFile(await download.path()))['project.json'])) as Doc
}
const saved = () => page.locator('.s-title small').filter({ hasText: 'Saved' }).waitFor({ state: 'attached' })
const rect = async (target: Locator) => {
  const box = await target.boundingBox()
  assert.ok(box)
  return box
}
const drag = async (x: number, y: number, toX: number, toY: number) => {
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(toX, toY, { steps: 8 })
}
const finish = () => page.mouse.up()
const marquee = page.locator('.vt-marquee')
const value = (name: string) => page.getByLabel(name, { exact: true })
const readX = () => value('Position X').inputValue().then(Number)
const sorted = (xs: string[]) => xs.slice().sort()
const pick = (d: Doc, name: string) => d.items.find((i) => i.name === name)!
const canvasPixels = () =>
  page.locator('.vm-frame').evaluate(async (canvas: HTMLCanvasElement) => {
    await new Promise(requestAnimationFrame)
    return canvas.toDataURL()
  })

const doc = blank('video', 640, 360)
doc.name = 'Synthetic Video controls'
const pictures = lane('picture', 'Second picture')
const locked = { ...lane('picture', 'Protected picture'), locked: true }
doc.lanes.splice(1, 0, locked, pictures)
const blocks = [
  item('shape', 'Amber block', {
    start: 1,
    duration: 1,
    lane: doc.lanes[0].id,
    x: 100,
    y: 140,
    w: 80,
    h: 60,
    color: '#ffad45',
  }),
  item('shape', 'Blue block', {
    start: 1.25,
    duration: 1,
    lane: pictures.id,
    x: 220,
    y: 200,
    w: 80,
    h: 60,
    color: '#467bfa',
  }),
  item('shape', 'Locked picture', {
    start: 1.3,
    duration: 0.7,
    lane: locked.id,
    x: 440,
    y: 270,
    w: 40,
    h: 40,
    color: '#aaffaa',
  }),
  item('shape', 'Other title', {
    start: 4.25,
    duration: 1,
    lane: doc.lanes[0].id,
    x: 400,
    y: 150,
    w: 80,
    h: 60,
    color: '#eeeeee',
  }),
]
doc.items = blocks

try {
  await page.goto(url + '/?video')
  await page.locator('.vt-clip').first().waitFor()
  await page.locator('.suite>input[type=file]').setInputFiles({
    name: 'Video-controls.forma.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(zipSync({ 'project.json': strToU8(JSON.stringify(doc)) })),
  })
  await selectClip('Amber block').waitFor()
  await saved()
  const original = await file()
  let a = await rect(selectClip('Amber block'))
  let b = await rect(selectClip('Blue block'))
  const selectTwo = async (reverse = false) => {
    const p = { x: a.x - 12, y: a.y + 8 }
    const q = { x: b.x + b.width + 15, y: b.y + b.height - 10 }
    return reverse ? drag(q.x, q.y, p.x, p.y) : drag(p.x, p.y, q.x, q.y)
  }
  await selectTwo()
  await marquee.waitFor()
  await finish()
  assert.deepEqual(sorted(await selected()), ['Amber block', 'Blue block'])
  await marquee.waitFor({ state: 'detached' })
  // Keep clip selection intact on cancellation, and combine across tracks with Shift.
  await selectClip('Other title').click()
  await selectTwo()
  await marquee.waitFor()
  await page.keyboard.press('Escape')
  await finish()
  assert.deepEqual(await selected(), ['Other title'])
  await page.keyboard.down('Shift')
  await selectTwo(true)
  await finish()
  await page.keyboard.up('Shift')
  assert.deepEqual(sorted(await selected()), ['Amber block', 'Blue block', 'Other title'])
  assert.deepEqual((await file()).items, original.items)

  // Box selection with narrowed viewport, a zoomed ruler, and a scrolled timeline.
  await page.setViewportSize({ width: 1000, height: 840 })
  await button('Zoom timeline in').click()
  await page.locator('.vt-scroll').evaluate((e) => {
    e.scrollLeft = 45
  })
  a = await rect(selectClip('Amber block'))
  b = await rect(selectClip('Blue block'))
  await selectTwo()
  await finish()
  assert.deepEqual(sorted(await selected()), ['Amber block', 'Blue block'])
  await page.mouse.click(a.x - 20, a.y + 9)
  assert.deepEqual(await selected(), [])
  // A drag starting on a clip still moves the clip instead of making a selection box.
  await drag(a.x + a.width / 2, a.y + a.height / 2, a.x + a.width / 2 + 50, a.y + a.height / 2)
  assert.equal(await marquee.count(), 0)
  await finish()
  await saved()
  assert.ok(pick(await file(), 'Amber block').start > pick(original, 'Amber block').start)
  await button('Undo Move clips').click()
  await saved()
  assert.deepEqual((await file()).items, original.items)

  await page.setViewportSize({ width: 1420, height: 920 })
  await selectClip('Amber block').dblclick()
  await button('Transform').click()
  const xField = value('Position X')
  await xField.waitFor()
  const initialX = await readX()
  const oldFrame = await canvasPixels()
  const field = await rect(xField)
  const aim = { x: field.x + field.width / 2, y: field.y + field.height / 2 }
  await drag(aim.x, aim.y, aim.x + 24, aim.y)
  await page.waitForFunction(
    (expected) =>
      Number(document.querySelector<HTMLInputElement>('input[aria-label="Position X"]')?.value) === expected,
    initialX + 24,
  )
  const previewFrame = await canvasPixels()
  assert.notEqual(previewFrame, oldFrame)
  // A paused gesture is still one undo step, rather than a stream of edits.
  await page.waitForTimeout(800)
  assert.equal(await page.locator('.s-title small').filter({ hasText: 'Saved' }).count(), 1)
  await page.mouse.move(aim.x + 40, aim.y, { steps: 4 })
  await finish()
  await saved()
  const changed = await file()
  assert.equal(pick(changed, 'Amber block').x, initialX + 40)
  assert.deepEqual(
    changed.items.filter((i) => i.name !== 'Amber block'),
    original.items.filter((i) => i.name !== 'Amber block'),
  )
  await button('Undo Adjust transform').click()
  await saved()
  assert.equal(pick(await file(), 'Amber block').x, initialX)

  await drag(aim.x, aim.y, aim.x + 34, aim.y)
  assert.equal(await readX(), initialX + 34)
  await page.keyboard.press('Escape')
  await finish()
  assert.equal(await readX(), initialX)
  assert.equal(pick(await file(), 'Amber block').x, initialX)
  await button('Redo Adjust transform').click()
  await saved()
  await page.reload()
  await selectClip('Amber block').dblclick()
  await button('Transform').click()
  assert.equal(await readX(), initialX + 40)

  // Typing and keyboard increments remain available after the scrub survives reload.
  await xField.click()
  await xField.fill('236')
  await xField.press('Enter')
  await saved()
  assert.equal(pick(await file(), 'Amber block').x, 236)
  await xField.focus()
  await xField.press('ArrowUp')
  await saved()
  assert.equal(pick(await file(), 'Amber block').x, 237)
  assert.deepEqual(errors, [])
  console.log(
    'PASS · timeline marquee, locked tracks, modifier/zoom/cancel, clip move, transform preview, Undo/Redo, typing, keyboard and reopen',
  )
} catch (e) {
  console.log((await page.locator('body').innerText()).slice(-1400), errors)
  throw e
} finally {
  await browser.close()
}
